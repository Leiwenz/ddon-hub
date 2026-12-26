import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mergeVariantMaps, parseGatherCsv, parseLegacyGatherJson } from "../scripts/lib/item-sources.mjs";
import { gatherNodes } from "../web/js/gathering.js";
import { materialIndex, renderMaterialsView } from "../web/js/materials-view.js";
import { clearDataCache } from "../web/js/store.js";

const read = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));

test("a hidden gathering record stays visible as source evidence, with its own quality and zero lower bound", () => {
  const rows = "#StageId,GroupId,PosId,ItemId,ItemNum,MaxItemNum,Quality,IsHidden,DropChance\n" +
    "1,2,3,7789,0,5,1,True,1\n1,2,4,7789,2,4,17,False,0.5";
  const { sources, gather } = parseGatherCsv(rows);
  assert.deepEqual(gather[1]["2:3"], [["7789", 0, 5, 1, 1, true]]);
  assert.deepEqual(gather[1]["2:4"], [["7789", 2, 4, .5, 17, false]]);
  assert.deepEqual(sources.get("7789"), [{ k: "gather", s: "1", n: 1, q: [0,5], hiddenRows: 1 }]);
});
const map = {
  blocks: { field: { img_height: 200, img_width: 200, center_x: 100, center_y: 100, scale: 1, stage_ids: { st0100: 1 } } },
  stageToBlock: { 1: { block: "field", stageNo: "100" } },
  gatherPoints: { 100: [
    ["OM_GATHER_GRASS", 256, 0, 0, 1], ["OM_GATHER_GRASS", 257, 19, 2, 3],
    ["CHEST_BROWN", 207, 4, 4, 5], ["OM_GATHER_GRASS", 258, 1, 999, 999],
  ] },
};

test("Legacy keeps explicit group/position separate from type and area references, including rank and unmapped rows", () => {
  const { sources, gather } = parseLegacyGatherJson({
    lestaniaGatheringGroupToArea: { 256: 2, 257: 1 },
    byStage: { 1: [
      { item_id: 1, type: "plants", area: 1, location: "A", area_rank_minimum: 13, min_amount: 2, max_amount: 0 },
      { item_id: 2, type: "plants", is_spot: true, spot_stage_layout_id: { group_id: 207 }, spot_pos_id: 4 },
      { item_id: 3, type: "plants", is_spot: true, spot_stage_layout_id: { group_id: 0 }, spot_pos_id: 0 },
      { item_id: 4, type: "plants", is_spot: true, spot_stage_layout_id: { group_id: 256 }, spot_pos_id: 0 },
      { item_id: 5, type: "unknown" },
    ] },
  }, map);
  assert.deepEqual([...gatherNodes(map, gather, "1", true)].map(({ pt, items }) =>
    [pt[1], pt[2], items.map(it => it[0])]), [[256, 0, ["4"]], [257, 19, ["1"]], [207, 4, ["2"]]]);
  assert.deepEqual(sources.get("1")[0], {
    k: "gather", s: "1", n: 1, q: [2, 2], pin: "area", locations: [{ name: "A", pin: "area", rank: 13 }],
  });
  assert.equal(gather[1][0][7], 13);
  assert.equal(sources.get("3")[0].pin, "none");
  assert.equal(sources.get("5")[0].pin, "none");
});

test("materials preserve channel quantities, skip missing points and open the correct map popup and return link", async t => {
  const csv = "#StageId,LayerNo,GroupId,PosId,ItemId,ItemNum,MaxItemNum,Quality,IsHidden,DropChance\n";
  const channel = max => parseGatherCsv(csv + [
    "1,0,257,19,7961,0," + max + ",0,False,0.25",
    "1,0,257,99,7961,1,3,0,False,1",
    "1,0,81,0,7860,1,1,0,False,1",
  ].join("\n"), map);
  const normal = channel(4), channel4 = channel(20);
  const merged = mergeVariantMaps([["normal", normal.sources], ["channel4", channel4.sources]]);
  assert.deepEqual(merged.get("7961").map(r => [r.v, r.q, r.n]), [[["normal"], [0, 4], 1], [["channel4"], [0, 20], 1]]);
  const pack = { server: { variants: { normal: {}, channel4: {} } }, itemSources: { items: Object.fromEntries(merged) },
    mapGather: { normal: normal.gather, channel4: channel4.gather } };
  const data = { "server-rising": pack, "map-meta": map, craft: { craft: [], gradeup: [] }, equipment: { items: [] } };
  const meta = { servers: { rising: { variants: { normal: { label: "普通" }, channel4: { label: "第 4 频道" } } } } };
  const nodes = new Map(), popups = [];
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, { addEventListener() {}, querySelector: () => null,
      insertAdjacentHTML(_, html) { this.innerHTML += html; } });
    return nodes.get(key);
  };
  const root = { isConnected: true, querySelector: get, querySelectorAll: () => [] };
  const layer = () => ({ addTo() { return this; }, clearLayers() {}, on() {}, once() {},
    setMaxBounds() {}, fitBounds() {}, bindPopup(html) { this.html = html; }, openPopup() { popups.push(this.html); },
    getZoom() { return 0; }, setView() {} });
  clearDataCache();
  t.after(() => { clearDataCache(); delete globalThis.window; delete globalThis.document; });
  globalThis.window = { L: { map: layer, CRS: {}, layerGroup: layer, circleMarker: layer, imageOverlay: layer } };
  globalThis.document = { createElement: layer, querySelector: () => null, head: { insertBefore: el => el.onload() } };
  t.mock.method(globalThis, "fetch", async url => Response.json(data[url.slice(7, -5)]));
  const { renderMapView } = await import("../web/js/map-view.js?gather-navigation");
  const open = async id => {
    await renderMaterialsView(root, meta, "rising", new URLSearchParams("open=" + id + "&variant=channel4&kind=gather"), assert.fail);
    return get("#matTbody").innerHTML;
  };
  const missing = await open(7860);
  assert.match(missing, /暂无可定位点/);
  assert.doesNotMatch(missing, /gatherItem=/);
  const linked = await open(7961);
  assert.match(linked, /×0-20/);
  const href = linked.match(/href="([^"]+gatherItem=[^"]+)"/)[1].replaceAll("&amp;", "&");
  const query = new URLSearchParams(href.split("?")[1]);
  assert.deepEqual(Object.fromEntries(query), { stage: "1", gatherItem: "7961", variant: "channel4" });
  await renderMapView(root, meta, "rising", query, assert.fail);
  assert.equal(popups.length, 1);
  assert.match(popups[0], /Group 257 \/ Pos 19/);
  assert.match(popups[0], /×0-20 <b>25%<\/b>/);
  assert.match(popups[0], /open=7961&amp;variant=channel4/);
});

test("each published material quantity, count and map link matches the selected channel's complete gathering rows", t => {
  clearDataCache();
  t.after(clearDataCache);
  const meta = read("meta"), craft = read("craft"), mapMeta = read("map-meta");
  for (const server of Object.keys(meta.servers)) {
    const pack = read("server-" + server);
    const legacy = server === "legacy";
    for (const variant of Object.keys(meta.servers[server].variants)) {
      const rows = materialIndex(meta, pack, craft, server, variant)();
      const expected = new Map(), actual = new Map();
      const gather = legacy ? pack.mapGather : pack.mapGather[variant];
      for (const [stage, data] of Object.entries(gather || {})) {
        if (stage === "lestaniaGatheringGroupToArea") continue;
        const groups = legacy ? data.map((row, i) => [i, [row]]) : Object.entries(data);
        for (const [key, items] of groups) {
          for (const [id, lo, hi] of items) {
            const k = stage + "/" + id;
            if (!expected.has(k)) expected.set(k, { ids: new Set(), q: [lo, hi], pin: "none" });
            const r = expected.get(k);
            r.ids.add(legacy ? key : key.split(":")[0]);
            r.q = [Math.min(r.q[0], lo), Math.max(r.q[1], hi)];
          }
        }
        for (const { items } of gatherNodes(mapMeta, gather, stage, legacy)) {
          for (const [id, , , , spot] of items) {
            const r = expected.get(stage + "/" + id);
            if (r.pin !== "exact") r.pin = legacy && !spot ? "area" : "exact";
          }
        }
      }
      for (const row of rows) {
        for (const g of row.gather) {
          const key = g.s + "/" + row.id;
          assert.ok(!actual.has(key), "duplicate " + key);
          actual.set(key, [g.n, ...g.q, g.pin ?? "exact"]);
        }
      }
      assert.equal(actual.size, expected.size, server + "/" + variant);
      for (const [key, { ids, q, pin }] of expected) {
        assert.deepEqual(actual.get(key), [ids.size, ...q, pin], [server, variant, key].join("/"));
      }
    }
  }
});
