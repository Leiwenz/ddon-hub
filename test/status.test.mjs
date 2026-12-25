import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { renderHome } from "../web/js/home.js";

async function proxy(t, server, upstream) {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json(upstream));
  try {
    const res = await worker.fetch(new Request("https://example.test/api/" + server));
    return { status: res.status, cache: res.headers.get("cache-control"), data: await res.json() };
  } finally {
    mock.mock.restore();
  }
}

test("real zeroes, padded decimals and multiple channels are handled consistently", async t => {
  const { data, status } = await proxy(t, "revival", [
    { server_id: 10, players: "0" }, { server_id: "20", players: " 014 " },
  ]);
  assert.equal(status, 200);
  assert.equal(data.online, 14);
  assert.deepEqual(data.channels, [{ channel: 10, players: 0 }, { channel: 20, players: 14 }]);
  const legacy = await proxy(t, "legacy", [
    { Id: 1, LoginNum: 0, MaxLoginNum: 50 }, { Id: "2", LoginNum: "2", MaxLoginNum: "50" },
  ]);
  assert.equal(legacy.data.online, 2);
  assert.equal(legacy.data.capacity, 100);
  assert.equal((await proxy(t, "rising", { online: 0 })).data.online, 0);
});

test("bad player values, mixed partial records, duplicates and unsafe totals cannot be reported as live", async t => {
  const bad = [null, false, [], {}, "", " ", -1, "0x10", "2e3", 1.5, "3人", "9007199254740992"];
  for (const [server, payload] of Object.entries({
    revival: n => [{ server_id: 10, players: 3 }, { server_id: 20, players: n }],
    legacy: n => [{ Id: 1, LoginNum: 3 }, { Id: 2, LoginNum: n }],
    rising: n => ({ online: n }),
  })) {
    for (const n of bad) {
      const response = await proxy(t, server, payload(n));
      assert.equal(response.status, 502, server + " " + JSON.stringify(n));
      assert.equal(response.data.ok, false);
      assert.equal(response.cache, "no-store");
    }
    if (server !== "rising") {
      const duplicate = payload(1)[0];
      for (const value of [null, [], [duplicate, duplicate], payload(Number.MAX_SAFE_INTEGER)]) {
        assert.equal((await proxy(t, server, value)).status, 502);
      }
    }
  }
});

function home(t, fetch) {
  t.mock.method(globalThis, "fetch", fetch);
  const nodes = new Map();
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, { addEventListener(name, callback) { this[name] = callback; } });
    return nodes.get(key);
  };
  renderHome({ isConnected: true, querySelector: get, querySelectorAll: () => [] }, {}, () => {});
  return get;
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test("home validates the proxy total and the direct fallback, including missing capacity", async t => {
  const get = home(t, async url => {
    if (url === "/api/revival") return Response.json({ ok: true, online: 123, channels: [{ channel: 1, players: 1 }] });
    if (url.startsWith("/api/")) return new Response("", { status: 502 });
    if (url.includes("legacyddon.com")) return Response.json([{ Id: 10, Name: "<World>", LoginNum: 4 }]);
    return Response.json({ online: "2.5" });
  });
  await tick();
  assert.equal(get("#status-tag-revival").className, "tag err");
  assert.equal(get("#status-tag-rising").className, "tag err");
  assert.equal(get("#status-tag-legacy").className, "tag ok");
  assert.match(get("#status-body-legacy").innerHTML, /&lt;World&gt;.*4\/—/);
});

test("late success and late failure cannot replace a more recent refresh", async t => {
  let finish;
  let first = true;
  const paused = new Promise(resolve => { finish = resolve; });
  const get = home(t, async url => {
    if (url === "/api/news") return Response.json({ entries: [] });
    if (first) {
      await paused;
      if (url === "/api/revival") throw new Error("slow first request");
      return Response.json({ ok: true, online: 1, worlds: [{ id: 10, players: 1 }] });
    }
    return Response.json({ ok: true, online: 29, channels: [{ channel: 10, players: 29 }], worlds: [{ id: 10, players: 29 }] });
  });
  first = false;
  get("#refreshLiveBtn").click();
  await tick();
  finish();
  await tick();
  for (const server of ["revival", "legacy", "rising"]) {
    assert.equal(get("#status-tag-" + server).className, "tag ok");
    assert.match(get("#status-body-" + server).innerHTML, /bigNum">29</);
  }
});
