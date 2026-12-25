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
