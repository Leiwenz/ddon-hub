import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import worker, { EntryViews } from "../worker/index.js";
import { skillEntryId } from "../web/js/skills-view.js";

const read = path => JSON.parse(readFileSync(new URL("../dist/site/" + path, import.meta.url)));
const labels = read("assets/entry-labels.json");
const base = "https://example.test/api/";
const admin = (env, query = "", key = "test") => worker.fetch(new Request(base + "admin/stats?entries=1&" + query,
  { headers: { "x-admin-key": key } }), env);
async function ping(env, route, entry, server = "revival", isNav = false) {
  const request = new Request(base + "metrics/ping", {
    method: "POST", body: JSON.stringify({ route, server, entry, sid: "test-user", isNav, q: "private" }),
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
}

test("the entry allowlist matches the current catalogues, including skill forms and jobs", () => {
  const meta = read("data/meta.json");
  for (const [id, row] of Object.entries(meta.monsters)) assert.equal(labels.enemies[id], row.zh || row.ja || row.en || id);
  for (const server of Object.keys(meta.servers)) {
    const pack = read("data/server-" + server + ".json");
    for (const id of Object.keys(pack.itemSources.items)) assert.ok(labels.materials[id], id);
  }
  for (const job of read("data/skills.json").jobs) for (const row of job.summaryRows) {
    assert.deepEqual(labels.skills[skillEntryId(job, row)], [job.zh, row.zh || row.ja]);
  }
});

test("invalid entries are ignored, valid events pass only the catalogue identity and readings require admin", async () => {
  const sent = [];
  const env = { ADMIN_KEY: "test", ENTRY_VIEWS: { getByName: () => ({
    fetch: async (url, { body }) => { sent.push(JSON.parse(body)); return new Response(null, { status: 204 }); },
  }) } };
  assert.equal((await admin(env, "", "")).status, 403);
  assert.equal((await admin(env, "", "wrong")).status, 403);
  for (const q of ["days=2", "server=other"]) assert.equal((await admin(env, q)).status, 400);
  assert.equal((await admin({ ADMIN_KEY: "test" })).status, 503);
  for (const bad of ["", "constructor", "__proto__", "34?q=name", 34, "99999999"]) await ping(env, "materials", bad);
  await ping(env, "materials", "34", "other");
  await ping(env, "map", "34");
  await ping(env, "skills", "hunter:private");
  await ping(env, "materials", "34", "revival", true);
  await ping(env, "materials", "34");
  assert.deepEqual(sent, [{ route: "materials", server: "revival", entry: "34" }]);
});

// Node 20 has no built-in SQLite. The production SQL also runs in CI on Node 22.
const sqlite = await import("node:sqlite").catch(() => null);
test("three independent top tens aggregate before limiting, refresh on writes and roll over at UTC midnight",
  { skip: !sqlite }, async t => {
    const db = new sqlite.DatabaseSync(":memory:");
    t.after(() => db.close());
    const sql = { exec(statement, ...args) {
      const rows = db.prepare(statement).all(...args);
      return { toArray: () => rows };
    } };
    const start = Date.parse("2026-12-25T23:59:59Z");
    let now = start;
    t.mock.method(Date, "now", () => now);
    const create = () => new EntryViews({ storage: { sql } });
    let counter = create();
    const env = { ADMIN_KEY: "test", ENTRY_VIEWS: { getByName: () => ({
      fetch: (url, options) => counter.fetch(new Request(url, options)),
    }) } };
    const stats = async query => {
      const res = await admin(env, query);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return res.json();
    };
    assert.equal((await stats()).since, null);
    for (let i = 0; i < 12; i++) await ping(env, "enemies", "0x010100");
    for (const id of Object.keys(labels.materials).slice(0, 15)) await ping(env, "materials", id);
    for (const id of Object.keys(labels.skills).slice(0, 15)) await ping(env, "skills", id);
    const first = await stats();
    assert.equal(first.since, new Date(start).toISOString());
    assert.equal(first.rankings.materials.length, 10);
    assert.equal(first.rankings.skills.length, 10);
    assert.equal(first.rankings.enemies[0].views, 12);
    assert.ok(first.rankings.skills[0].job);
    await ping(env, "materials", "34", "legacy");
    assert.equal((await stats()).rankings.materials[0].views, 2);
    assert.equal((await stats("server=legacy")).rankings.materials[0].views, 1);
    now += 1000;
    assert.deepEqual((await stats("days=1")).rankings.enemies, []);
    await ping(env, "enemies", "0x010100", "rising");
    assert.equal((await stats("days=7")).rankings.enemies[0].views, 13);
    now += 6 * 86400000;
    assert.equal((await stats("days=7")).rankings.enemies[0].views, 1);
    now += 7 * 86400000;
    counter = create();
    assert.equal((await stats("days=14")).rankings.enemies[0].views, 1);
    assert.equal((await stats()).rankings.enemies[0].views, 13);
    assert.equal((await stats()).since, first.since);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entry_views WHERE day > 0").get().n, 1);
  });
