import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveRoute } from "../web/js/routes.js";
import { clearDataCache, hasMapPins } from "../web/js/store.js";
import { renderHub } from "../web/js/hub.js";
import { enemyIndex, renderEnemiesView } from "../web/js/enemies-view.js";
import { materialIndex, renderMaterialsView } from "../web/js/materials-view.js";

const read = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));
const meta = read("meta"), craft = read("craft"), map = read("map-meta");
const packs = Object.fromEntries(Object.keys(meta.servers).map(key => [key, read("server-" + key)]));
const reveal = html => Array.from(html.matchAll(/href="(#[^"]+)"/g),
  ([, href]) => resolveRoute(href.replaceAll("&amp;", "&"), meta.servers));
const scope = "variant=normal&stage=4697";

function fixtures(t) {
  clearDataCache();
  t.after(clearDataCache);
  const data = { craft, "map-meta": map, equipment: { items: [] } };
  for (const [key, pack] of Object.entries(packs)) data["server-" + key] = pack;
  t.mock.method(globalThis, "fetch", async url => {
    const value = data[url.slice("./data/".length, -5)];
    assert.ok(value, url);
    return { ok: true, json: async () => value };
  });
}

function page() {
  const nodes = new Map();
  function get(key) {
    if (!nodes.has(key)) nodes.set(key, {
      addEventListener(event, fn) { this[event] = fn; },
      querySelector: () => null,
    });
    return nodes.get(key);
  }
  return { isConnected: true, querySelector: get, querySelectorAll: () => [] };
}

test("all guide buttons and stage chips keep their declared server, channel and destination", async t => {
  fixtures(t);
  for (const [server, variants] of Object.entries({
    revival: ["normal", "br", "custom"], rising: ["channel4"], legacy: ["quest", "caution"],
  })) {
    const root = page();
    await renderHub(root, meta, server, assert.fail);
    const cards = [...root.innerHTML.matchAll(/<section class="channelGuideCard">([\s\S]+?)<\/section>/g)];
    assert.equal(cards.length, variants.length);
    cards.forEach(([, html], i) => {
      const [body, foot] = html.split('<div class="channelGuideFoot">');
      const variant = variants[i];
      const stage = server === "revival" && variant === "normal" ? "4697" : null;
      const links = reveal(foot);
      assert.deepEqual(links.slice(0, 3).map(l => l.name), ["map", "enemies", "materials"]);
      for (const link of links) {
        assert.equal(link.serverKey, server);
        if (link.name === "craft") continue;
        if (link.name === "quests") {
          assert.equal(link.query.get("variant"), "quest");
          continue;
        }
        assert.equal(link.query.get("variant"), variant);
        assert.equal(link.query.get("stage"), stage, server + " " + link.name);
        if (link.name === "materials") assert.equal(link.query.get("kind"), "drop");
      }
      const { spawns, unmapped = [] } = packs[server].mapSpawns[variant];
      const present = new Set(spawns.filter((_, i) => !unmapped.includes(i)).map(r => String(r[1])));
      const chips = reveal(body);
      assert.ok(chips.length > 0);
      assert.deepEqual(new Set(chips.map(l => l.query.get("stage"))), stage ? new Set([stage]) : present);
      for (const chip of chips) {
        const sid = chip.query.get("stage");
        assert.equal(chip.name, "map");
        assert.equal(chip.serverKey, server);
        assert.equal(chip.query.get("variant"), variant);
        assert.ok(present.has(sid), server + " " + variant + " " + sid);
        assert.ok(map.stageToBlock[sid]);
      }
    });
  }
});

test("stage indexes count only matching spawns, enemies and complete drop tuples, even after a broad lookup", t => {
  t.after(clearDataCache);
  const pack = packs.revival;
  const { spots, drops } = pack.server.variants.normal;
  const source = spots.filter(r => String(r[1]) === "4697");
  const byEnemy = new Map(), expected = new Set();
  for (const [mid, sid, lv, , , , ids] of source) {
    byEnemy.set(mid, (byEnemy.get(mid) || 0) + 1);
    for (const tid of ids) for (const [id, min, max, rate] of drops[tid].items) {
      expected.add([id, mid, sid, lv, min, max, rate, tid].join("|"));
    }
  }
  const broad = enemyIndex(meta, craft, pack, "normal");
  const allItems = materialIndex(meta, pack, craft, "revival", "normal")();
  const enemies = enemyIndex(meta, craft, pack, "normal", "4697");
  assert.equal(enemies.length, byEnemy.size);
  for (const e of enemies) {
    assert.equal(e.spotCount, byEnemy.get(e.id));
    assert.deepEqual([...e.stages], ["4697"]);
    assert.ok(e.groupsList.every(g => g.sid === "4697" && g.vkey === "normal"));
  }
  const forStage = materialIndex(meta, pack, craft, "revival", "normal", "4697");
  const items = forStage();
  assert.deepEqual(forStage("not-in-this-stage", "alias"), items);
  for (const row of items) {
    assert.deepEqual(row.kinds, ["drop"]);
    assert.equal(row.totalCount, row.drop.length);
    for (const { m, c, locs } of row.drop) {
      assert.equal(c, Math.max(...locs.map(loc => loc.c)));
      for (const loc of locs) for (const id of loc.tids) {
        assert.equal(loc.vkey, "normal");
        assert.ok(expected.delete([row.id, m, loc.sid, loc.lv, loc.min, loc.max, loc.c, id].join("|")));
      }
    }
  }
  assert.equal(expected.size, 0);
  assert.ok(broad.length > enemies.length && allItems.length > items.length);
  assert.equal(enemyIndex(meta, craft, pack, "normal"), broad);
  assert.equal(materialIndex(meta, pack, craft, "revival", "normal")(), allItems);
  for (const v of ["br", "custom"]) {
    assert.equal(enemyIndex(meta, craft, pack, v, "4697").length, 0);
    assert.equal(materialIndex(meta, pack, craft, "revival", v, "4697")().length, 0);
  }
});

test("same table number can mean different drops, new numbers may describe identical repeated rules", async t => {
  const spawn = (stage, id, level = 10) => ["m", stage, level, 0, 0, 0, [id]];
  const raw = (a, b) => ({ items: [a,b] });
  const a = ["1", 1, 2, .5], b = ["2", 1, 1, 1];
  const normal = { spots: [spawn(1, 1), spawn(2, 2), spawn(3, 3), spawn(4, 1), spawn(5, 1)],
    drops: { 1: raw(a,b), 2: raw(a,b), 3: raw(b,b) } };
  const channel4 = { spots: [spawn(1, 9), spawn(2, 2), spawn(3, 3), spawn(4, 9, 11), spawn(5, 9), spawn(5, 9), spawn(6, 9)],
    drops: { 9: raw(b,a), 2: raw(["1",1,2,.7],b), 3: { items: [b] } } };
  const pack = { server: { variants: { normal, channel4 } } };
  clearDataCache();
  t.after(clearDataCache);
  const stageToBlock = Object.fromEntries([1,2,3,4,5,6].map(sid => [sid, { block: "field" }]));
  t.mock.method(globalThis, "fetch", async url => Response.json(url.includes("server-") ? pack :
    url.includes("map-meta") ? { stageToBlock, blocks: {field:{}} } : { craft: [] }));
  const root = page();
  await renderHub(root, { servers: { rising: {} }, stages: {} }, "rising", assert.fail);
  const card = root.innerHTML.split('class="channelGuideCard">')[1].split('class="channelGuideFoot">')[0];
  const [primary, shared] = card.split('<details');
  const stages = input => reveal(input).map(link => link.query.get("stage")).sort();
  assert.deepEqual(stages(primary), ["2","3","4","5","6"]);
  assert.deepEqual(stages(shared), ["1"]);
});

test("monster and material openings are counted once per deep link or explicit expansion", async t => {
  fixtures(t);
  globalThis.window = { innerHeight: 800 };
  globalThis.document = { querySelector: () => null };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  for (const [render, prefix, attr, id] of [
    [renderEnemiesView, "en", "data-enemy-row", "0x010100"],
    [renderMaterialsView, "mat", "data-item-row", "34"],
  ]) {
    const opened = [];
    const row = {
      closest: () => null, getAttribute: () => id, classList: { contains: () => false },
      getBoundingClientRect: () => ({ top: 40, bottom: 60 }),
    };
    row.parentElement = { rows: [row] };
    const mount = async open => {
      const root = page();
      const body = root.querySelector("#" + prefix + "Tbody");
      body.querySelector = sel => sel === "tr.on" && body.innerHTML.includes('class="on"') ? row : null;
      await render(root, meta, "revival", new URLSearchParams({ open, q: "alias" }),
        assert.fail, undefined, entry => opened.push(entry));
      return { body, query: root.querySelector("#" + prefix + "Query") };
    };
    await mount("not-an-id");
    await mount("99999999");
    assert.deepEqual(opened, []);
    const { body, query } = await mount(id);
    assert.deepEqual(opened, [id]);
    query.input({ target: { value: id } });
    const click = () => body.click({ target: { closest: sel => sel === "tr[" + attr + "]" ? row : null } });
    click();
    assert.deepEqual(opened, [id]);
    click();
    assert.deepEqual(opened, [id, id]);
  }
});

test("a shared enemy and item retain the Void scope through detail links, filters and the map shortcut", async t => {
  fixtures(t);
  const server = packs.revival.server.variants.normal;
  const common = new Set(server.spots.filter(r => r[1] !== "4697").map(r => r[0]));
  const [mid, , , , , , [tid]] = server.spots.find(r => r[1] === "4697" &&
    common.has(r[0]) && server.drops[r[6][0]]?.items.length);
  const id = server.drops[tid].items[0][0];
  for (const [render, key, selected] of [[renderEnemiesView,"en",mid], [renderMaterialsView,"mat",id]]) {
    const root = page(), nav = new Map();
    root.closest = () => ({ querySelector: () => ({ querySelector: key => {
      if (!nav.has(key)) nav.set(key, {});
      return nav.get(key);
    } }) });
    const changes = [];
    await render(root, meta, "revival", new URLSearchParams(scope + "&open=" + selected), h => changes.push(h));
    assert.match(root.innerHTML, /仅显示 <b>虛空雷斯塔尼亞/);
    const header = reveal(root.innerHTML).find(l => l.name === "map");
    const body = root.querySelector("#" + key + "Tbody");
    const targets = reveal(body.innerHTML).filter(l => ["map","enemies","materials"].includes(l.name));
    assert.ok(targets.some(l => l.name === "map"));
    assert.ok(targets.some(l => l.name === (key === "en" ? "materials" : "enemies")));
    assert.equal(nav.size, 3);
    const top = [...nav.values()].map(l => resolveRoute(l.href, meta.servers));
    for (const link of [header, ...top, ...targets]) {
      assert.equal(link.serverKey, "revival");
      assert.equal(link.query.get("stage"), "4697");
      assert.equal(link.query.get("variant"), "normal");
      if (link.name === "materials") assert.equal(link.query.get("kind"), "drop");
    }
    const click = value => root.querySelector("#" + key + "Variants").click({
      target: { closest: () => ({ getAttribute: () => value }) },
    });
    const before = body.innerHTML;
    click("normal");
    assert.equal(body.innerHTML, before);
    click("br");
    const change = resolveRoute(changes[0], meta.servers);
    assert.equal(change.query.get("variant"), "br");
    assert.equal(change.query.has("stage"), false);
    assert.equal(change.query.has("open"), false);
  }
});

test("no channel borrows a map pin from another stage, level or table", () => {
  for (const pack of Object.values(packs)) {
    for (const [key, { spots }] of Object.entries(pack.server.variants)) {
      const { spawns, unmapped = [] } = pack.mapSpawns[key];
      const skip = new Set(unmapped);
      assert.equal(skip.size, unmapped.length);
      assert.ok(unmapped.every(n => Number.isInteger(n) && n >= 0 && n < spawns.length));
      const available = new Set(spawns.filter((_, i) => !skip.has(i)).map(r => r.slice(0,4).join("|")));
      for (const [mid,sid,lv,,,,ids] of spots) {
        const tids = ids.length ? ids : [0];
        const found = tids.some(id => available.has([mid,sid,lv,id].join("|")));
        assert.equal(hasMapPins(pack, key, sid, mid, lv, tids), found, [key,sid,mid,lv,tids].join("|"));
      }
    }
  }
});

test("switching a map clears only the previous link's filters and refuses empty Void channels", async t => {
  const { renderMapView } = await import("../web/js/map-view.js?channel-navigation");
  const layer = () => ({ addTo() { return this; }, clearLayers() {}, on() {}, once() {},
    setMaxBounds() {}, fitBounds() {}, bindPopup() {}, openPopup() {}, getZoom() { return 0; }, setView() {} });
  globalThis.window = { L: { map: layer, CRS: {}, layerGroup: layer, circleMarker: layer, imageOverlay: layer } };
  globalThis.document = { createElement: layer, querySelector: () => null, head: { insertBefore: el => el.onload() } };
  clearDataCache();
  t.after(() => { clearDataCache(); delete globalThis.window; delete globalThis.document; });
  const data = { craft, "map-meta": map, "server-revival": packs.revival };
  t.mock.method(globalThis, "fetch", async url => {
    if (url.startsWith("/api/")) return Response.json({ 1: [{ Position: { x: 0, z: 0 } }] });
    return { ok: true, json: async () => data[url.slice(7, -5)] };
  });
  const root = page(), get = root.querySelector, jumps = [];
  get("#spotListHost").insertAdjacentHTML = (_, html) => { get("#spotListHost").innerHTML += html; };
  get("#clearHighlightBtn").remove = () => {};
  const start = new URLSearchParams("variant=normal&stage=1&enemy=0x010101&lv=1&dropItem=7750&dropTable=94");
  await renderMapView(root, meta, "revival", start, href => jumps.push(href));
  get("#mapLvMin").input({ target: { value: "5" } });
  get("#mapLvMin").value = "5";
  get("#continentTreeHost").click({ target: { closest: sel => sel === "[data-select-block]" ?
    { getAttribute: key => key === "data-select-block" ? "field000_void" : null } : null } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get("#mapTitleBadge").textContent, "虛空雷斯塔尼亞");
  assert.equal(get("#mapFilterNoteHost").innerHTML, "");
  assert.equal(get("#spotQueryInput").value, "");
  assert.equal(get("#mapLvMax").value, "");
  assert.equal(get("#mapLvMin").value, "5");
  get("#mapVarSel").change({ target: { value: "br" } });
  assert.deepEqual(jumps, ["#/s/revival/map?variant=br"]);
  await renderMapView(root, meta, "revival", new URLSearchParams("variant=br&stage=4697"), assert.fail);
  assert.match(root.innerHTML, /id="mapUnavailable"/);
  assert.deepEqual(reveal(root.innerHTML).map(l => l.query.toString()), [scope,"variant=br"]);
});
