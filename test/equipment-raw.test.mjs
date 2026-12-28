import assert from "node:assert/strict";
import test from "node:test";
import { buildEquipment } from "../scripts/lib/catalogues.mjs";
import { clearDataCache } from "../web/js/store.js";
import { byEquipment, equipmentIndex, renderEquipmentView } from "../web/js/weapons-view.js";

function fixture() {
  const sword = { item_id: 10, jobs: ["Fighter"], name: "Sword", icon: { icon_id: 1, color_id: 1 },
    quality: 4, item_level: 40, level: 60, sell_price: 100000, weight: 60, crest_slots: 4,
    stats: { attack: 1800, magic_attack: 1600 }, params: [{ name: "BLOW_POWER_SLASHING", value: 501 }] };
  const entries = [
    ["data/items/weapon_main/a.json", sword],
    ["data/items/weapon_main/b.json", { ...sword, item_id: 11, item_level: 12, stats: { attack: 200, magic_attack: 100 } }],
    ["data/items/jewelry/c.json", { ...sword, item_id: 20, name: "Ring", stats: {}, params: [] }],
  ];
  const record = { type: "Weapon", price: 34464, rank: 1, attributes: { qualityStars: 1, attack: 0, magicAttack: 0 }, equipParams: [] };
  const ring = { type: "Jewelry", rank: 4, attributes: { attack: 8, magicAttack: 8, defense: 8, magicDefense: 0, crestSlot: 0, weight: 1 }, icon: {} };
  const legacy = {
    10: { instances: [record] },
    11: { instances: [{ type: "Weapon", attributes: {}, equipParams: [{ KindTypeName: "BLOW_POWER_S", Parameter: 511 }] }] },
    20: { instances: [ring] },
    21: { itemName: "Legacy ring", instances: [ring] },
  };
  const craft = { craft: [], legacyCraft: [{ id: "10", m: [] }], gradeup: [], starBase: {} };
  const equipment = buildEquipment(entries, legacy, craft, "fixture", { tree: [{ path: "images/icon-job_fighter.png" }] }, { fighter: "斗士" });
  const pack = { itemSources: { items: {} }, server: { variants: {} } };
  const meta = { itemNames: {}, servers: { legacy: { label: "Legacy", variants: { normal: {} } } } };
  return { equipment, meta, craft, pack };
}

test("Legacy uses the same values for list maxima, ordering and tiers, including zero and empty parameters", () => {
  const { equipment, meta, craft, pack } = fixture();
  const before = JSON.stringify(equipment);
  const rows = (server, kind) => equipmentIndex(meta, equipment, pack, craft, server, kind);
  const weapons = rows("legacy", "weapon");
  assert.deepEqual(weapons.map(e => e.item.id), ["11", "10"]);
  assert.deepEqual([...weapons].sort(byEquipment("first")).map(e => e.top.first), [200, 0]);
  const { item, top, madeId } = weapons[1];
  assert.deepEqual(top, { ir: 1, lv: 60, first: 0, second: 0 });
  assert.deepEqual([madeId, item.ir, item.sell, item.tiers[0].q, item.tiers[0].params], ["10", 1, 34464, 1, []]);
  assert.deepEqual(weapons[0].item.tiers[0].params, [["BLOW_POWER_SLASHING", 511]]);
  assert.deepEqual(rows("legacy", "armor").map(e => e.top.first), [8, 8]);
  for (const server of ["revival", "rising"]) {
    const shared = rows(server, "weapon")[0];
    assert.equal(shared.item.ir, 40);
    assert.equal(shared.top.first, 1800);
    const armor = rows(server, "armor");
    assert.deepEqual(armor.map(e => e.item.id), ["20"]);
    assert.equal(armor[0].item.tiers[0].def, null);
  }
  assert.equal(JSON.stringify(equipment), before);
});

test("the selected tier, IR range, native source links and reference labels agree on the Legacy equipment page", async t => {
  clearDataCache();
  t.after(clearDataCache);
  const { equipment, meta, craft, pack } = fixture();
  const data = { equipment, craft, "server-legacy": pack, "map-meta": {} };
  t.mock.method(globalThis, "fetch", async url => Response.json(data[url.slice(7, -5)]));
  const fields = { q: "", job: "", category: "", irMin: "", irMax: "", lvMin: "", lvMax: "", sort: "irDesc" };
  const original = globalThis.FormData;
  t.after(() => { globalThis.FormData = original; });
  globalThis.FormData = class { [Symbol.iterator]() { return Object.entries(fields).values(); } };
  const nodes = new Map();
  function querySelector(key) {
    if (!nodes.has(key)) nodes.set(key, { rows: [], elements: { q: {} }, querySelector, addEventListener(type, cb) { this[type] = cb; } });
    return nodes.get(key);
  }
  const root = { isConnected: true, querySelector };
  const visits = [];
  await renderEquipmentView(root, meta, "legacy", new URLSearchParams("open=10"), "weapon", id => visits.push(id));
  const table = nodes.get("tbody");
  assert.match(table.innerHTML, /<td>10<\/td><td>★<\/td><td>1<\/td><td>60<\/td><td>0<\/td><td>0<\/td>/);
  assert.match(table.innerHTML, /legacyddon\.com\/itemsearch\/10/);
  assert.match(table.innerHTML, /#\/s\/legacy\/craft\?open=10&amp;tab=craft/);
  assert.doesNotMatch(table.innerHTML, /501|1800/);
  assert.match(root.innerHTML, /参考等级/);
  fields.irMax = "1";
  nodes.get("form").input();
  assert.match(table.innerHTML, /data-catalogue-row="10"/);
  assert.doesNotMatch(table.innerHTML, /data-catalogue-row="11"/);
  assert.deepEqual(visits, ["10"]);
});
