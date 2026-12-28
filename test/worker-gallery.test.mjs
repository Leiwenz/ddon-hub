import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";

function fixture(entryViews) {
  const records = new Map();
  const pending = [];
  const ctx = { waitUntil(p) { pending.push(p); } };
  const kv = {
    async get(key) { return records.get(key)?.value ?? null; },
    async put(key, value, options) { records.set(key, { value, metadata: options?.metadata }); },
    async delete(key) { records.delete(key); },
    async list({ prefix, cursor, limit }) {
      const start = Number(cursor || 0);
      const keys = [...records.keys()].filter(k => k.startsWith(prefix)).sort();
      const page = keys.slice(start, start + limit).map(name => ({ name, metadata: records.get(name).metadata }));
      return { keys: page, list_complete: start + page.length >= keys.length, cursor: String(start + page.length) };
    },
  };
  const env = { BUILDS: kv, ADMIN_KEY: "fixture-admin", ENTRY_VIEWS: entryViews };
  async function call(path, { method = "GET", body, token, admin, status = 200 } = {}) {
    const headers = {};
    if (token) headers["X-Build-Token"] = token;
    if (admin) headers["X-Admin-Key"] = admin;
    const req = new Request("https://example.test/api/" + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = await worker.fetch(req, env, ctx);
    const data = await res.json();
    assert.equal(res.status, status, method + " " + path + ": " + JSON.stringify(data));
    return data;
  }
  return { kv, call, records, flush: () => Promise.all(pending) };
}

const build = { server: "revival", name: "配装甲", job: "fighter", code: "2.abc123" };
const publish = call => call("gallery", { method: "POST", body: build, status: 201 });

test("only successful public views reach the entry ranking and unpublishing clears the entry", async () => {
  const recorded = [];
  const { call, flush } = fixture({ getByName: () => ({
    fetch: async (url, { method, body }) => {
      recorded.push([method, JSON.parse(body)]);
      return new Response(null, { status: 204 });
    },
  }) });
  const { id, editToken } = await publish(call);
  const path = "gallery/revival/" + id;
  await call(path);
  await call(path + "?verify=1&view=1", { token: editToken });
  await call(path + "?view=1");
  await call(path, { method: "DELETE", token: editToken });
  await call(path + "?view=1", { status: 404 });
  await flush();
  const key = { route: "builder", server: "revival", entry: "revival/" + id };
  assert.deepEqual(recorded, [["POST", key], ["DELETE", key]]);
});

test("an older view finishing after an author edit cannot roll back the build", async () => {
  const { kv, call, flush } = fixture();
  const { id, editToken } = await publish(call);
  const path = "gallery/revival/" + id;
  const original = kv.put;
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  kv.put = async (...args) => { await barrier; return original(...args); };
  const viewed = await call(path + "?view=1");
  assert.equal(viewed.meta.v, 1);
  kv.put = original;
  const next = { ...build, code: "2.changed", name: "配装乙" };
  await call(path, { method: "PUT", body: next, token: editToken });
  release();
  await flush();
  const actual = await call(path);
  assert.equal(actual.code, next.code);
  assert.equal(actual.meta.n, next.name);
  assert.equal(actual.meta.v, 1);
  assert.ok(!("tokenHash" in actual || "editToken" in actual));
  assert.deepEqual((await call("gallery?server=revival")).items, [actual.meta]);
});

test("a late view cannot make a deleted publication visible again", async () => {
  const { kv, call, flush } = fixture();
  const { id, editToken } = await publish(call);
  const path = "gallery/revival/" + id;
  const original = kv.put;
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  kv.put = async (...args) => { await barrier; return original(...args); };
  await call(path + "?view=1");
  await call(path, { method: "DELETE", token: editToken });
  release();
  await flush();
  await call(path, { status: 404 });
  assert.deepEqual((await call("gallery?server=revival")).items, []);
});

test("existing counters survive views and edits, with matching list and admin totals", async () => {
  const { kv, call, flush } = fixture();
  const { id, editToken } = await publish(call);
  const key = "pub:revival:" + id;
  const old = JSON.parse(await kv.get(key));
  old.meta.v = 19;
  await kv.put(key, JSON.stringify(old), { metadata: old.meta });
  const path = "gallery/revival/" + id;
  for (const count of [20, 21]) {
    assert.equal((await call(path + "?view=1")).meta.v, count);
    await flush();
  }
  assert.equal((await call(path, { method: "PUT", token: editToken, body: build })).meta.v, 21);
  assert.equal((await call("gallery?server=revival")).items[0].v, 21);
  assert.deepEqual((await call("gallery?server=legacy")).items, []);
  await call("admin/stats", { status: 403 });
  const admin = "fixture-admin";
  const stats = await call("admin/stats", { admin });
  assert.equal(stats.gallery.totalViews, 21);
  assert.equal(stats.gallery.totalBuilds, 1);
  assert.equal(stats.gallery.topBuilds[0].v, 21);
  await call(path, { method: "PUT", token: admin, body: build, status: 403 });
  await call(path, { method: "DELETE", token: admin });
  assert.equal((await call("admin/stats", { admin })).gallery.totalBuilds, 0);
});

test("a counter write error does not fail a valid build read or background task", async () => {
  const { kv, call, flush } = fixture();
  const { id } = await publish(call);
  kv.put = async () => { throw new Error("write throttled"); };
  assert.equal((await call("gallery/revival/" + id + "?view=1")).code, build.code);
  await flush();
});

test("gallery limits results after ordering all pages, including empty intermediate pages", async () => {
  const { kv, call } = fixture();
  for (let i = 1; i <= 1003; i++) {
    const id = String(i).padStart(8, "0");
    const metadata = { id, s: "revival", n: id, j: "fighter", u: i, v: i };
    await kv.put("pub:revival:" + id, "", { metadata });
  }
  const original = kv.list;
  kv.list = opts => opts.cursor ? original({ ...opts, cursor: opts.cursor === "start" ? "" : opts.cursor })
    : { list_complete: false, cursor: "start", keys: [] };
  const { items } = await call("gallery?server=revival");
  assert.equal(items.length, 500);
  assert.equal(items[0].u, 1003);
  assert.equal(items.at(-1).u, 504);
  const { gallery } = await call("admin/stats", { admin: "fixture-admin" });
  assert.equal(gallery.totalBuilds, 1003);
  assert.equal(gallery.totalViews, 1003 * 1004 / 2);
  assert.equal(gallery.topBuilds.length, 20);
  assert.equal(gallery.topBuilds[0].v, 1003);
});

test("short codes are stable, isolated by server and read-only on the detail route", async () => {
  const { call } = fixture();
  const create = body => call("build", { method: "POST", body });
  const { id } = await create(build);
  assert.equal(id.length, 8);
  assert.equal((await create(build)).id, id);
  assert.notEqual((await create({ ...build, server: "legacy" })).id, id);
  assert.deepEqual(await call("build/" + id), { ok: true, code: build.code, server: "revival", id });
  await call("build/" + id, { method: "POST", status: 405 });
});

test("author claims are verified without editing the build or counting a view", async () => {
  const { call, records } = fixture();
  const { id, editToken } = await publish(call);
  const path = "gallery/revival/" + id + "?verify=1";
  const snapshot = structuredClone(records);
  await call(path, { status: 401 });
  await call(path, { token: "fixture-admin", status: 403 });
  await call(path, { token: "not-the-owner", status: 403 });
  assert.deepEqual(await call(path, { token: editToken }), { ok: true, verified: true, id, server: "revival" });
  assert.deepEqual(records, snapshot);
});

test("an adjacent counter is associated across a page boundary and prefix-sharing IDs", async () => {
  const { kv, call } = fixture();
  for (const id of ["123456", "1234567"]) {
    await kv.put("pub:revival:" + id, "", { metadata: { id, s: "revival", u: id.length, v: 0 } });
  }
  await kv.put("pub:revival:123456!views", "7", { metadata: { v: 7 } });
  const original = kv.list;
  kv.list = opts => original({ ...opts, limit: 1 });
  const { items } = await call("gallery?server=revival");
  assert.deepEqual(items.map(row => [row.id, row.v]), [["1234567", 0], ["123456", 7]]);
});

test("invalid bodies and unavailable KV cannot produce successful writes", async () => {
  const { call, kv, records } = fixture();
  const large = await call("gallery", { method: "POST", body: { ...build, note: "配".repeat(3000) }, status: 400 });
  assert.equal(large.error, "payload_too_large");
  await call("build", { method: "POST", body: { code: null, server: "legacy" }, status: 400 });
  assert.equal(records.size, 0);
  const { id, editToken } = await publish(call);
  kv.delete = undefined;
  await call("gallery/revival/" + id, { method: "DELETE", token: editToken, status: 500 });
  assert.equal(records.size, 1);
});
