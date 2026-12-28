import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { legacyQuestRecords } from "../scripts/lib/legacy-quests.mjs";
import { collectEnemyPins } from "../web/js/map-view.js";
import { mountLegacyRecords, serverQuestHits } from "../web/js/quests-view.js";
import { renderHub } from "../web/js/hub.js";
import { resolveRoute } from "../web/js/routes.js";
import { equipmentIndex } from "../web/js/weapons-view.js";
import { materialIndex } from "../web/js/materials-view.js";
import { enemyIndex } from "../web/js/enemies-view.js";
import { clearDataCache, equipmentDisplay, foldText, itemDisplay, loadCraft, loadEquipment, loadMeta, loadServerPack } from "../web/js/store.js";

const file = path => readFileSync(new URL("../dist/site/" + path, import.meta.url));
const data = name => JSON.parse(file("data/" + name + ".json"));

test("Legacy quest 20995011 keeps distinct rewards and map targets even when variant zero is repeated", async () => {
  const base = { questType: "World", questId: 20995011, areaId: "MergodaRuins", StageId: 84,
    questTitle: "The Shadow That Roams the Dead City", variantIndex: 0, baseLevel: 56, Position: { x: 0, z: 0 },
    questRewards: [{ ItemId: 7886, itemName: "A", Num: 1, Rate: 100, rewardType: "select" }] };
  const second = { ...base, baseLevel: 60, questTitle: base.questTitle + " (Nine Calamities)",
    questRewards: [{ ItemId: 11743, itemName: "B", Num: 1, Rate: 60, rewardType: "random" }] };
  const { records, keys } = legacyQuestRecords({ spawns: [base, second, base, { ...base, Position: null }] });
  assert.equal(records.length, 2);
  assert.deepEqual(records[0].stages[84], [3, 2]);
  assert.equal(records[0].rewards.length, 1);
  assert.deepEqual(records[1].rewards, [["11743", "B", 1, 60, "random"]]);
  assert.deepEqual(keys, [records[0].key, records[1].key, records[0].key, records[0].key]);
  assert.deepEqual(legacyQuestRecords({ spawns: [second, base] }).keys, [keys[1], keys[0]]);
  const pins = keys.slice(0, 3).map(k => ["m", "84", 1, 0, 1, 1, 0, "name", base.questId, base.areaId, k]);
  const stages = new Map([["84", {}]]);
  const block = { img_height: 80, img_width: 100, center_x: 20, center_y: 10, scale: 1 };
  const filter = { variant: "quest", highlightQuest: String(base.questId), highlightDropTables: new Set() };
  for (const [key, n] of [[keys[0], 2], [keys[1], 1], ["not-this-record", 0], ["", 3]]) {
    const { enemyPins } = await collectEnemyPins(pins, stages, block, {}, { ...filter, questRecord: key }, true, base.areaId);
    assert.equal(enemyPins.filter(p => p.matchesHighlight).length, n);
    assert.deepEqual(enemyPins.map(p => p.questRecord), keys.slice(0, 3));
  }
});

test("all Legacy records preserve mapped counts; unlocated rows do not get invented points", () => {
  const { spawnQuests } = data("quests").serverData.legacy;
  const pack = data("server-legacy");
  const byRecord = new Map(spawnQuests.map(r => [r.key,r]));
  assert.equal(byRecord.size, spawnQuests.length);
  const actual = new Map();
  for (const [, sid, , , , , , title, id, area, key] of pack.mapSpawns.quest.spawns) {
    const r = byRecord.get(key);
    assert.deepEqual([title,id,area], [r.questTitle,r.questId,r.areaId]);
    const name = key + "/" + sid;
    actual.set(name, (actual.get(name) || 0) + 1);
  }
  let count = 0;
  for (const record of spawnQuests) {
    for (const [sid, [all, mapped]] of Object.entries(record.stages)) {
      assert.ok(all >= mapped && mapped >= 0);
      assert.equal(actual.get(record.key + "/" + sid) || 0, mapped);
      actual.delete(record.key + "/" + sid);
      count += all;
    }
  }
  assert.equal(count, pack.server.variants.quest.spots.length);
  assert.equal(actual.size, 0);
});

test("a quest map return pins its exact server record; search can still clear it", () => {
  const nodes = new Map();
  const get = key => {
    if (!nodes.has(key)) nodes.set(key, { elements: { q: { value: "" }, kind: { value: "" } },
      addEventListener(k, cb) { this[k] = cb; } });
    return nodes.get(key);
  };
  const rows = data("quests").serverData.legacy.spawnQuests;
  const target = rows.at(-1);
  const params = new URLSearchParams({ record: target.key });
  const visits = [];
  mountLegacyRecords({querySelector: get}, rows, data("meta"), data("map-meta"), () => "", params,
    undefined, undefined, id => visits.push(id));
  const grid = get(".nativeQuestGrid");
  assert.equal(grid.innerHTML.match(/data-record="([^"]+)"/)[1], target.key);
  assert.equal(grid.innerHTML.match(/data-record="/g).length, Math.min(36, rows.length));
  get("form").elements.q.value = "not-a-task-90000000";
  get("form").input();
  assert.doesNotMatch(grid.innerHTML, /data-record=/);
  assert.deepEqual(visits, ["record:" + target.key]);
});

test("server totals, equipment labels and material stars agree with the selected catalogues", async t => {
  clearDataCache();
  t.after(clearDataCache);
  t.mock.method(globalThis, "fetch", async url => new Response(file(url)));
  const meta = await loadMeta(), equipment = await loadEquipment();
  for (const [key, server] of Object.entries(meta.servers)) {
    const pack = await loadServerPack(key), craft = await loadCraft(key);
    const { catalogue } = server.stats;
    assert.equal(catalogue.monsters, enemyIndex(meta, craft, pack, "all").length);
    assert.equal(catalogue.spots, Object.values(pack.server.variants).reduce((n,v) => n + v.spots.length, 0));
    assert.equal(catalogue.items, materialIndex(meta, pack, craft, key, "all")().length);
    for (const kind of ["weapon", "armor"]) {
      const list = equipmentIndex(meta, equipment, pack, craft, key, kind);
      assert.equal(list.length, catalogue[kind + "s"]);
      for (const { item } of list) {
        for (const tier of item.tiers) {
          const names = itemDisplay(meta, craft, tier.id);
          assert.equal(names.star, tier.q, key + "/" + tier.id);
          const raw = equipment.byId.get(tier.id);
          const gear = equipmentDisplay(meta, raw, tier.id, key);
          assert.equal((gear.label.match(/★/g) || []).length, tier.q, key + "/" + tier.id);
        }
      }
    }
  }
});

test("Hub search routes native quest records to the matching server and stable record, even outside the reference", async t => {
  clearDataCache();
  t.after(clearDataCache);
  t.mock.method(globalThis, "fetch", async url => new Response(file(url)));
  const meta = await loadMeta(), equipment = await loadEquipment(), tasks = data("quests");
  const legacy = tasks.serverData.legacy.spawnQuests;
  const examples = [
    ["legacy", "record", legacy.find(r => !tasks.quests.some(q => q.id === String(r.questId))), "questId", "key"],
    ["revival", "rule", tasks.serverData.revival.lightQuests.at(-1), "name", "name"],
    ["rising", "flag", tasks.serverData.rising.worldFlags.at(-1), "flagNo", "flagNo"],
  ];
  for (const [server, field, row, searchKey, target] of examples) {
    const input = { value: String(row[searchKey]), addEventListener(event, fn) { this[event] = fn; } };
    const box = {};
    const root = { isConnected: true, querySelectorAll: () => [],
      querySelector: id => id === "#hubQuickSearch" ? input : box };
    await renderHub(root, meta, server, assert.fail);
    await input.input();
    const links = [...box.innerHTML.matchAll(/href="(#[^"]+)"/g)].map(([, url]) =>
      resolveRoute(url.replaceAll("&amp;", "&"), meta.servers));
    assert.ok(links.every(l => l.serverKey === server));
    assert.ok(links.some(l => l.name === "quests" && l.query.get(field) === String(row[target])), server);
  }
  const hits = serverQuestHits(meta, await loadCraft("legacy"), equipment, tasks, "legacy");
  assert.equal(hits.length, legacy.length);
  for (const [i, record] of legacy.entries()) {
    for (const [id] of record.rewards) {
      const gear = equipment.byId.get(id);
      if (!gear) continue;
      const label = equipmentDisplay(meta, gear, id, "legacy").label;
      assert.ok(hits[i].hay.includes(foldText(label, meta.charMap)), id);
    }
  }
});
