import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  collectDropsForServer, legacyDropChance, mergeVariantMaps, parseGatherCsv, parseLegacyGatherJson, parseShopsJson, parseSpecialShopsJson,
} from "../scripts/lib/item-sources.mjs";

test("Legacy ordinary DropChance is a fraction and extra spawn Rate is percent even at the unit boundary", () => {
  for (const [raw, fraction, percent] of [[0.25, .25, .0025], [1, 1, .01], [2, 1, .02],
    [100, 1, 1], [200, 1, 1], [10000, 1, 1], [-1, 0, 0], [undefined, 0, 0]]) {
    assert.equal(legacyDropChance(raw), fraction);
    assert.equal(legacyDropChance(raw, "Rate"), percent);
  }
});

test("the sync pipeline reproduces every published drop tuple in channel order", () => {
  for (const serverKey of ["revival", "rising", "legacy"]) {
    const pack = new URL("../dist/site/data/server-" + serverKey + ".json", import.meta.url);
    const { server, itemSources } = JSON.parse(readFileSync(pack));
    const drops = collectDropsForServer(server);
    for (const [item, sources] of Object.entries(itemSources.items)) {
      assert.deepEqual(drops.get(item) || [], sources.filter(s => s.k === "drop"), serverKey + " " + item);
    }
  }
});

test("repeated tables count each stage once and never spread probability across channels", () => {
  const data = rate => ({
    spots: [1, "1", 2].map(sid => ["A", sid, 1, 1, 1, 1, [7, 8, 9]]),
    drops: { 7: { items: [[1, 1, 1, 0.005]] }, 8: { items: [[1, 1, 1, rate]] } },
  });
  const normal = data(15), br = data(1);
  const row = { k: "drop", m: "A", n: 2, c: 0.15 };
  assert.deepEqual(collectDropsForServer(normal).get("1"), [row]);
  assert.deepEqual(collectDropsForServer({ variants: { normal, br } }).get("1"), [
    { ...row, v: ["normal"] }, { ...row, c: 1, v: ["br"] },
  ]);
});

test("gathering preserves every position, counts CSV groups once across all quantities, and counts all Legacy rows", () => {
  const csv = "#ItemId,StageId,GroupId,PosId,ItemNum,MaxItemNum,DropChance\n" +
    "7,2,1,4,1,99,0.851\n7,2,1,5,3,4,0.111\n7,2,2,5,2,5,0.233";
  const { sources, gather } = parseGatherCsv(csv);
  assert.deepEqual(Object.keys(gather["2"]), ["1:4", "1:5", "2:5"]);
  assert.deepEqual(gather["2"]["1:4"], [["7", 1, 99, 0.85]]);
  assert.deepEqual(sources.get("7"), [{ k: "gather", s: "2", n: 2, q: [1, 99] }]);
  const legacy = parseLegacyGatherJson({ byStage: { 2: [
    { item_id: 7, min_amount: 2, max_amount: 1 }, { item_id: 7, min_amount: 0, max_amount: 5 },
  ] } });
  assert.deepEqual(legacy.sources.get("7"), [{ k: "gather", s: "2", n: 2, q: [1, 5] }]);
  assert.deepEqual(legacy.gather["2"][0], ["7", 2, 2, "", 0]);
});

test("shops preserve cost, bound visible owners, and merge only identical rows in declaration order", () => {
  const shop = { ShopId: 1, Data: { WalletType: 2, GoodsParamList: [{ ItemId: 7, Price: 20, Stock: 0 }] } };
  const owners = Array.from({ length: 7 }, (_, npc) => ({ npc, xy: [0, 0] }));
  const offers = parseShopsJson([shop], new Map([[1, owners]]));
  const special = parseSpecialShopsJson({ shops: [{ shop_type: "a", categories: [{ label: "b", appraisals: [
    { label: "c", base_items: [{ item_id: 8, amount: 3 }], pool: [{ item_id: 7 }] },
  ] }] }] });
  const rows = mergeVariantMaps([["normal", offers], ["br", special], ["custom", offers]]);
  assert.deepEqual(rows.get("7"), [
    { k: "shop", id: 1, w: 2, p: 20, st: 0, sn: 1, o: owners.slice(0, 4), on: 7, v: ["normal", "custom"] },
    { k: "exchange", t: "a", c: "b", r: "c", cost: [{ id: "8", n: 3 }], v: ["br"] },
  ]);
  assert.equal(offers.get("7")[0].v, undefined);
});
