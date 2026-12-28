import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";

test("analytics retry uncommitted visits without double-counting a successful site write", async t => {
  let now = Date.parse("2026-12-25T23:59:50Z");
  t.mock.method(Date, "now", () => now);
  const store = new Map();
  let fail = "stat:site";
  const kv = {
    async get(key) { return store.get(key) ?? null; },
    async put(key, value) {
      if (key === fail) throw new Error("KV unavailable");
      store.set(key, value);
    },
  };
  const env = { BUILDS: kv, ADMIN_KEY: "fixture" };
  const ping = async (isNav, route = "hub", sid = "real-user1") => {
    const req = new Request("https://example.test/api/metrics/ping", {
      method: "POST", body: JSON.stringify({ sid, route, isNav }),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 204);
    assert.equal(await res.text(), "");
  };
  const stats = async () => {
    const req = new Request("https://example.test/api/admin/stats", { headers: { "x-admin-key": env.ADMIN_KEY } });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    return res.json();
  };

  await ping(true);
  assert.equal((await stats()).totalPv, 1);
  await ping(true, "map");
  assert.deepEqual((await stats()).today, { date: "2026-12-25", pv: 2, uv: 1 });
  now += 20000;
  fail = "stat:live";
  await ping(true, "skills");
  fail = "";
  await ping(false, "builder");
  await ping(true, "admin");
  await ping(true, "hub", "bad");
  const actual = await stats();
  assert.equal(actual.totalPv, 3);
  assert.deepEqual(actual.content, {
    since: "2026-12-25T23:59:50.000Z",
    total: { hub: 1, map: 1, skills: 1 },
    days: { "2026-12-26": { skills: 1 }, "2026-12-25": { hub: 1, map: 1 } },
  });
  assert.deepEqual(actual.recentDays, [
    { date: "2026-12-26", pv: 1, uv: 1 },
    { date: "2026-12-25", pv: 2, uv: 1 },
  ]);
  assert.equal(JSON.parse(store.get("stat:site")).totalPv, 3);
  assert.equal(actual.onlineNow, 1);
  assert.deepEqual(actual.onlineByRoute, { builder: 1 });
  now += 301000;
  assert.equal((await stats()).onlineNow, 0);
});

test("page totals survive older site records, pending writes and the 14-day cutoff", async t => {
  const { handleMetricsPing, handleAdminStats } = await import("../worker/metrics.js?pages");
  let now = Date.parse("2026-12-01T23:55:00Z");
  t.mock.method(Date, "now", () => now);
  const store = new Map([["stat:site", JSON.stringify({
    totalPv: 110, days: { "2026-12-01": { pv: 10, uv: 3 } },
  })]]);
  const env = {
    ADMIN_KEY: "fixture",
    BUILDS: {
      async get(key) { return store.get(key) ?? null; },
      async put(key, value) { store.set(key, value); },
    },
  };
  async function ping(route, server, isNav = true, ctx) {
    const request = new Request("https://example.test/api/metrics/ping", {
      method: "POST", body: JSON.stringify({ sid: "test-user", route, server, isNav }),
    });
    assert.equal((await handleMetricsPing(request, env, ctx)).status, 204);
  }
  async function stats() {
    const request = new Request("https://example.test/api/admin/stats", { headers: { "X-Admin-Key": env.ADMIN_KEY } });
    return (await handleAdminStats(request, env)).json();
  }
  assert.deepEqual((await stats()).content, { since: null, total: {}, days: { "2026-12-01": {} } });
  await ping("map", "revival");
  const ctx = { waitUntil() { assert.fail("a single pending view does not need another KV write"); } };
  await ping("map", "rising", true, ctx);
  await ping("map", "legacy", false, ctx);
  await ping("unknown", "revival");
  await ping("map", "unknown");
  await ping("map?q=text", "revival");
  const first = await stats();
  assert.equal(first.totalPv, 112);
  assert.deepEqual(first.today, { date: "2026-12-01", pv: 12, uv: 4 });
  assert.deepEqual(first.content.total, { "revival/map": 1, "rising/map": 1 });
  assert.deepEqual(first.content.days[first.today.date], first.content.total);
  assert.deepEqual((await stats()).content, first.content);
  assert.equal(JSON.parse(store.get("stat:site")).totalPv, 111);

  for (let day = 2; day <= 15; day++) {
    now += 86400000;
    await ping("skills", "legacy");
  }
  const { content, totalPv } = await stats();
  assert.equal(totalPv, 126);
  assert.equal(content.since, first.content.since);
  assert.equal(Object.keys(content.days).length, 14);
  assert.equal(content.days[first.today.date], undefined);
  assert.deepEqual(content.total, { "revival/map": 1, "rising/map": 1, "legacy/skills": 14 });
  assert.deepEqual(JSON.parse(store.get("stat:site")).pages, content.total);
});
