import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolveRoute, sections } from "../web/js/routes.js";
import { clearDataCache, loadBuilder, loadEnemyPositions, loadEquipment, loadServerPack } from "../web/js/store.js";
import { loadLeaflet } from "../web/js/map-view.js";

const data = name => readFileSync(new URL("../dist/site/" + name, import.meta.url), "utf8");
const servers = { revival: {}, rising: {}, legacy: {} };

test("all three hubs and nine lazy views keep server IDs and deep-link parameters", async () => {
  assert.deepEqual(Object.keys(sections), ["map", "enemies", "materials", "craft", "skills", "weapons", "armors", "quests", "builder"]);
  for (const key of Object.keys(servers)) {
    assert.equal(resolveRoute("#/s/" + key, servers).name, "hub");
    for (const [name, section] of Object.entries(sections)) {
      const route = resolveRoute(`#/s/${key}/${name}?open=1&q=稀有%20素材?&variant=normal`, servers);
      assert.equal(route.serverKey, key);
      assert.equal(route.name, name);
      assert.equal(route.query.get("q"), "稀有 素材?");
      assert.equal(route.query.get("variant"), "normal");
      assert.equal(typeof await section.load(), "function", name);
    }
  }
  assert.equal(resolveRoute("#/s/unknown/map", servers).name, "home");
  assert.equal(resolveRoute("#/s/revival/unknown", servers).redirect, true);
  assert.equal(resolveRoute("#/admin", servers).name, "admin");
  assert.equal(resolveRoute("#/", servers).name, "home");
});

test("homepage has only its small snapshot and no eager views, Leaflet or dictionary fetch", () => {
  const html = data("index.html");
  const meta = JSON.parse(data("data/meta.json"));
  const home = JSON.parse(html.match(/<script type="application\/json" id="home-data">([^<]+)<\/script>/)[1]);
  assert.deepEqual(home, {
    capturedAt: meta.capturedAt, skillsCapturedAt: meta.skillsCapturedAt,
    servers: meta.servers, links: meta.links, news: meta.news, terms: { jobs: meta.terms.jobs },
  });
  assert.doesNotMatch(html, /leaflet|\.\/data\/meta\.json/i);
  const visited = new Set();
  function walk(name) {
    if (visited.has(name)) return;
    visited.add(name);
    for (const [, file] of data("js/" + name).matchAll(/\b(?:from|import)\s+["']\.\/([^"']+\.js)["']/g)) walk(file);
  }
  walk("app.js");
  for (const name of visited) assert.doesNotMatch(name, /-view\.js|^builder-|^hub\.js|^store\.js/);
});

test("concurrent downloads and derived indexes are shared, rejected loads are retryable", async t => {
  t.after(clearDataCache);
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("equipment")) return Response.json({ items: [{ id: "10", tiers: [{ id: "11" }] }] });
    if (url.includes("builder")) return Response.json({ crests: [{ id: "c" }], abilities: [{ id: "a" }] });
    return Response.json({ url });
  });
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 502 }));
  const failed = await Promise.allSettled([loadEquipment(), loadEquipment()]);
  assert.ok(failed.every(x => x.status === "rejected"));
  assert.equal(fetch.mock.callCount(), 1);
  const [a, b] = await Promise.all([loadEquipment(), loadEquipment()]);
  assert.equal(a, b);
  assert.equal(a.byId.get("11"), a.items[0]);
  assert.equal(await loadEquipment(), b);
  const [x, y] = await Promise.all([loadBuilder(), loadBuilder()]);
  assert.equal(x.crestById.get("c"), y.crests[0]);
  assert.equal(x.abilityById.get("a"), y.abilities[0]);
  const packs = await Promise.all(Object.keys(servers).map(loadServerPack));
  assert.equal(new Set(packs.map(p => p.url)).size, 3);
  assert.equal(fetch.mock.callCount(), 6);
});

test("an older rejected request cannot evict a replacement after cache invalidation", async t => {
  t.after(clearDataCache);
  let rejectOld;
  const oldResponse = new Promise((_, reject) => { rejectOld = reject; });
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ items: [] }));
  fetch.mock.mockImplementationOnce(() => oldResponse);
  const first = loadEquipment();
  clearDataCache();
  const current = await loadEquipment();
  rejectOld(new Error("stale request"));
  await assert.rejects(first, /stale request/);
  assert.equal(await loadEquipment(), current);
  assert.equal(fetch.mock.callCount(), 2);
});

test("map coordinates share one fallback and index by stage, group and position", async t => {
  t.after(clearDataCache);
  let offline = false;
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    if (offline) throw new Error("offline");
    if (url.startsWith("/api/")) return new Response(null, { status: 503 });
    return Response.json({
      3: { spawns: [{ posIdx: 8, Position: { x: 77, z: 99 } }] },
      5: [{ Position: { x: 0, z: 1 } }],
    });
  });
  const [x, y] = await Promise.all([loadEnemyPositions(100), loadEnemyPositions("100")]);
  assert.equal(x, y);
  assert.deepEqual(x.get("3|8"), { x: 77, z: 99 });
  assert.deepEqual(x.get("5|0"), { x: 0, z: 1 });
  assert.equal(await loadEnemyPositions(100), x);
  assert.equal(fetch.mock.callCount(), 2);
  offline = true;
  assert.equal(await loadEnemyPositions(200), null);
  offline = false;
  assert.deepEqual((await loadEnemyPositions(200)).get("5|0"), { x: 0, z: 1 });
  assert.equal(fetch.mock.callCount(), 6);
});

test("a failed map asset can be retried without duplicating the stylesheet or script", async t => {
  const elements = [];
  globalThis.window = {};
  globalThis.document = {
    createElement: type => ({ type, remove() { this.removed = true; } }),
    querySelector: () => null,
    head: { insertBefore: el => elements.push(el) },
  };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const requests = [loadLeaflet(), loadLeaflet()];
  assert.equal(elements.length, 2);
  elements[0].onload();
  elements[1].onerror();
  assert.ok((await Promise.allSettled(requests)).every(r => r.status === "rejected"));
  assert.equal(elements[1].removed, true);
  const retry = loadLeaflet();
  assert.equal(elements.length, 3);
  assert.equal(elements[2].type, "script");
  window.L = {};
  elements[2].onload();
  assert.equal(await retry, window.L);
  assert.equal(await loadLeaflet(), window.L);
  assert.equal(elements.length, 3);
});
