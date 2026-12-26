import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildShopSources } from "../scripts/lib/shop-sources.mjs";
import { parseShopsJson, parseSpecialShopsJson, mergeVariantMaps } from "../scripts/lib/item-sources.mjs";
import { exchangeText, matchesShopTarget, offerConditions, shopLinks, shopPinVisible, shopText } from "../web/js/shop-offers.js";
import { renderMaterialsView } from "../web/js/materials-view.js";
import { clearDataCache } from "../web/js/store.js";
import { equipmentIndex } from "../web/js/weapons-view.js";

const goods = (overrides = {}) => [{
  ShopId: 42, Data: { WalletType: 14, GoodsParamList: [
    { ItemId: 21630, Price: 0, Stock: 255, ...overrides },
  ] },
}];
const special = {
  shops: [{ shop_type: "42", categories: [{ label: "Lantern Gambling", appraisals: [{
    label: "Lottery Ticket", base_items: [{ item_id: 16800, amount: 1 }],
    pool: [
      { item_id: 21322, amount: 1 },
      { item_id: 19322, amount: 20, crests: [{ type: "CrestLottery", values: [1, 2] }] },
      { item_id: 21322, amount: 1 },
    ],
  }] }] }],
};

test("shop requirements, sale dates, zero stock and repeated lottery slots survive channel merging", () => {
  const req = [{ Condition: 5, Param1: 0 }];
  const normal = parseShopsJson(goods({ Requirements: req }), new Map());
  const br = parseShopsJson(goods({ SalesPeriodEnd: "2050-01-01T00:00:00", Stock: 0 }), new Map());
  const shop = mergeVariantMaps([["normal", normal], ["br", br]]).get("21630");
  assert.deepEqual(shop.map(s => s.v), [["normal"], ["br"]]);
  assert.deepEqual(shop[0].req, req);
  assert.match(offerConditions(shop[0]), /购买条件 #5/);
  assert.match(offerConditions(shop[1]), /2050-01-01/);
  assert.match(shopText(shop[0], "rising"), /0 金龍印 · 库存 不限（255）/);
  assert.match(shopText(shop[0], "revival"), /库存 255/);
  assert.match(shopText(shop[1], "revival"), /库存 0/);
  const rows = parseSpecialShopsJson(special);
  const exchange = mergeVariantMaps([["normal", rows], ["channel4", rows]]);
  assert.deepEqual(exchange.get("21322").map(x => [x.pool, x.v]), [
    [[1, 3], ["normal", "channel4"]], [[3, 3], ["normal", "channel4"]],
  ]);
  const prize = exchange.get("19322")[0];
  assert.match(exchangeText({}, {}, prize), /Lantern Gambling.*候选池第 2\/3 项.*×20.*16800.*×1/);
  assert.match(offerConditions(prize), /CrestLottery/);
});

function fixture() {
  const block = { center_x: 10, center_y: 10, scale: 1, img_width: 20, img_height: 20 };
  const map = {
    blocks: { plain: block, void: { ...block, serverOnly: "revival" }, hall: block },
    stageToBlock: {
      1: { block: "plain", stageNo: "100" },
      4697: { block: "void", stageNo: "100" },
      2: { block: "hall", stageNo: "200" },
    },
  };
  const pin = (id, x) => ({ ShopId: 42, NpcId: id, Position: { x, z: 0 } });
  const data = {
    npcNamesCsv: "keys,en,ja\nNPC_NAME_12,Fabio,ファビオ\nNPC_NAME_716,Lyka,リュカ",
    shopsFunc: { 100: [pin(12, 1.234)], 200: [pin(716, 0)] },
    revShopPins: { 100: [{ sid: 42, x: 1.2, z: 0 }] },
    revSpecShops: special,
    rising: { normal: { shops: [], spec: special }, channel4: { shops: goods(), spec: special } },
    risingShopPins: { 100: [pin(12, 1), pin(12, 2)], 200: [pin(12, 500)] },
    risingSpecialPins: { 100: [{ ...pin(12, 1), ShopTypeName: "42" }] },
    legShops: goods(), legSpecShops: special,
    legacyShopPins: { 200: [{ ...pin(716, 0), Position: { x: 0, y: 0, z: 0 } }] },
    legacySpecialPins: { 100: [{ ...pin(12, 1), ShopTypeName: "Empty" }] },
  };
  data.legSpecShops = { shops: [...special.shops, { shop_type: "Empty", categories: [] }] };
  const result = buildShopSources(map, {}, data, [["normal", goods()]]);
  map.shops = result.shops;
  return { result, map };
}

test("NPC pins use the server map, stage number and kind, excluding missing or off-map positions", () => {
  const { result, map } = fixture();
  const rev = result.shops.filter(p => p[6] === "revival");
  assert.equal(rev.length, 1);
  assert.deepEqual(rev[0].slice(0, 6), ["plain", 1.234, 0, "ファビオ", 42, "1"]);
  assert.equal(result.revival.shop.get("21630")[0].on, 2);
  const normal = result.shops.filter(pin => shopPinVisible(pin, "rising", "normal"));
  assert.deepEqual(normal.map(pin => pin[8]), ["exchange"]);
  const ch4 = result.shops.filter(pin => shopPinVisible(pin, "rising", "channel4"));
  const offer = result.rising.shop.get("21630")[0];
  const links = shopLinks({}, map, "rising", "channel4", offer);
  const urls = [...links.matchAll(/href="([^"]+)"/g)].map(m => new URLSearchParams(m[1].split("?")[1].replaceAll("&amp;", "&")));
  assert.equal(urls.length, 2);
  assert.deepEqual(urls.map(query => ch4.filter(pin => matchesShopTarget(pin, query)).map(pin => pin[1])), [[1], [2]]);
  assert.ok(urls.every(q => q.get("stage") === "1" && q.get("variant") === "channel4"));
  assert.doesNotMatch(shopLinks({}, map, "legacy", "normal", result.legacy.exchange.get("21322")[0]), /href=/);
  assert.equal(map.shops.some(pin => pin[4] === "Empty"), false);
  const origin = shopLinks({}, map, "legacy", "normal", result.legacy.shop.get("21630")[0]);
  assert.match(origin, /stage=2.*原表 XYZ 全零，实际位置未核实/);
});

test("materials and equipment retain item IDs separately from a shop ID", async t => {
  clearDataCache();
  t.after(clearDataCache);
  const { map, result } = fixture();
  const variants = { normal: { label: "普通" }, channel4: { label: "四" } };
  const meta = { itemNames: {}, servers: { rising: { label: "Rising", variants } } };
  const craft = { craft: [], gradeup: [] };
  const pack = { server: { variants }, itemSources: { items: Object.fromEntries([...result.rising.shop, ...result.rising.exchange]) } };
  const equipment = { items: [{ id: "21630", kind: "weapon", tiers: [{ id: "21630" }], jobs: [] }] };
  const source = equipmentIndex(meta, equipment, pack, craft, "rising", "weapon")[0].sources[0];
  assert.equal(source.itemId, "21630");
  assert.equal(source.id, 42);
  t.mock.method(globalThis, "fetch", async url => Response.json(
    url.includes("map-meta") ? map : url.includes("server-") ? pack : url.includes("equipment") ? { items: [] } : craft
  ));
  const nodes = new Map();
  const root = { isConnected: true, querySelector(sel) {
    if (!nodes.has(sel)) nodes.set(sel, { addEventListener() {}, querySelector() { return null; } });
    return nodes.get(sel);
  } };
  const render = async query => {
    await renderMaterialsView(root, meta, "rising", new URLSearchParams(query), assert.fail);
    return nodes.get("#matTbody").innerHTML;
  };
  const shops = await render("open=21630&kind=shop&variant=channel4");
  assert.match(shops, /stage=1&amp;variant=channel4&amp;shop=42&amp;shopPin=/);
  const offers = await render("open=19322&kind=exchange&variant=normal");
  assert.match(offers, /候选池第 2\/3 项.*×20/);
  assert.match(offers, /stage=1&amp;variant=normal&amp;exchange=42&amp;shopPin=/);
});

test("every published NPC point has a matching offer and a unique stage-specific map link", t => {
  t.after(clearDataCache);
  const snapshot = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));
  const map = snapshot("map-meta");
  const reached = new Set();
  for (const server of ["revival", "rising", "legacy"]) {
    const pack = snapshot("server-" + server);
    const offers = Object.values(pack.itemSources.items).flat().filter(row => row.k === "shop" || row.k === "exchange");
    for (const variant of Object.keys(pack.server.variants)) {
      const points = map.shops.filter(pin => shopPinVisible(pin, server, variant));
      assert.ok(points.length, server + "/" + variant);
      const seen = new Set();
      for (const offer of offers) {
        if (offer.v?.length && !offer.v.includes(variant)) continue;
        const id = offer.k === "shop" ? offer.id : offer.t;
        const key = offer.k + ":" + id;
        if (seen.has(key)) continue;
        seen.add(key);
        const expected = points.filter(pin => pin[8] === offer.k && pin[4] === id);
        const html = shopLinks({}, map, server, variant, offer);
        const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1].replaceAll("&amp;", "&"));
        assert.equal(hrefs.length, expected.length, key);
        for (const href of hrefs) {
          const [route, params] = href.split("?");
          assert.equal(route, `#/s/${server}/map`);
          const query = new URLSearchParams(params);
          assert.equal(query.get("variant"), variant);
          const matches = points.filter(pin => pin[5] === query.get("stage") && matchesShopTarget(pin, query));
          assert.equal(matches.length, 1, href);
          const [pin] = matches;
          assert.equal(map.stageToBlock[pin[5]].block, pin[0]);
          assert.ok(Object.values(map.blocks[pin[0]].stage_ids).map(String).includes(pin[5]));
          reached.add(pin);
        }
      }
    }
  }
  assert.equal(reached.size, map.shops.length);
});
