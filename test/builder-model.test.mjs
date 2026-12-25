import assert from "node:assert/strict";
import test from "node:test";
import { createBuildModel, GEAR_SLOTS, JOB_ORDER, EMBLEM_STAT_DEFS, normalizeEmblem, repeatsInnate } from "../web/js/builder-model.js";
import { readFileSync } from "node:fs";
import { clearDataCache, loadMeta, loadEquipment, loadBuilder } from "../web/js/store.js";
import { decodeBuild, decodeBuildAny, encodeBuild, encodeBuildCompressed, packBuildV2, unpackBuildV2 } from "../web/js/builder-codec.js";
import { writePublishedEntry, loadPublishedMap } from "../web/js/builder-storage.js";

test("legacy, compact and compressed share formats preserve their wire data and sparse slots", async () => {
  const state = {
    job: "fighter", costCap: 63, name: "复核★",
    gear: {
      main: { id: "100", tierId: "102", crests: ["12", "", "34"], rolls: [["INFLICT_POISON", 10]], plus: 3 },
      jewelry1: { id: "234", tierId: "234", bonuses: [{ t: "pur", text: "特效" }, { t: "ab", id: "10", lv: 5 }] },
      body: { id: "__custom__", tierId: "__custom__", custom: { name: "自訂", q: 5, ir: 0, lv: 1, w: 0, crest: 4, def: 15, st: 11 } },
    },
    skills: ["8", "", "", "", "8", "", "", "12"],
    abilities: ["1", "88"],
    emblem: { stats: { atk: 19 }, gems: [null, { t: "ab", id: "18", lv: 6 }, null, { t: "red", text: "紅" }] },
  };
  const v1 = {"j":"fighter","c":63,"g":{"main":["100","102",["12","","34"],[["INFLICT_POISON",10]],[],3],"jewelry1":["234","234",[],[],[["pur","特效"],["10",5]]],"body":["~",{"n":"自訂","q":5,"cr":4,"ir":0,"w":0,"lv":1,"def":15,"st":11}]},"s":["8","","","","8","","","12"],"a":["1","88"],"n":"复核★","em":{"s":{"atk":19},"g":[null,["ab","18",6],null,["red","紅"]]}};
  const v2 = [2,0,63,"复核★",[[0,100,2,[12,0,34],[["I:POISON",10]],[],3],[2,"~",["自訂",5,4,0,1,0,0,0,15,0,0,0,0,0,0,11]],[9,234,0,[],[],[["p","特效"],[10,5]]]],[8,0,0,0,8,0,0,12],[1,88],[{"atk":19},[0,[18,6],0,["r","紅"]]]];
  const asCode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  assert.equal(encodeBuild(state), asCode(v1));
  assert.deepEqual(packBuildV2(state), v2);
  const expected = decodeBuild(asCode(v1));
  assert.deepEqual(unpackBuildV2(v2), expected);
  for (const code of [asCode(v1), "2." + asCode(v2), await encodeBuildCompressed(state)]) {
    assert.deepEqual(await decodeBuildAny(code), expected);
  }
  for (const bad of ["z.invalid", "2.invalid", "invalid", asCode([]), ""]) {
    assert.equal(await decodeBuildAny(bad), null);
  }
  assert.deepEqual(GEAR_SLOTS.map(s => s.key), [
    "main", "head", "body", "arms", "legs", "underwear", "legwear", "mantle", "sub",
    "jewelry1", "jewelry2", "jewelry3", "jewelry4", "accessory",
  ]);
  assert.deepEqual(JOB_ORDER, ["fighter", "seeker", "hunter", "priest", "shield_sage", "sorcerer",
    "warrior", "element_archer", "alchemist", "spirit_lancer", "high_scepter"]);
});

test("only the eight left slots count for IR, while weight and bonuses apply per piece", () => {
  const meta = { itemNames: {} };
  const items = ["main", "body", "sub", "jewelry"].map((slot, i) => ({
    id: String(i + 1), slot, jobs: ["fighter"], nameZh: slot, tiers: [{
      id: String(i + 1), ir: 95, w: 20, crest: 1, atk: 10, legacy: { atk: 20 },
    }],
  }));
  const equipment = { items, byId: new Map(items.map(item => [item.id, item])) };
  const builder = {
    crestById: new Map([["3", { params: [["WEIGHT_DOWN_ELEMENT", 15], ["ATTACK_UP_ELEMENT", 5]] }]]),
    abilityById: new Map([["1", { cost: 7 }]]),
  };
  const state = {
    job: "fighter",
    gear: {
      main: { id: "1", plus: 1, crests: ["3", "3", "3"] }, body: { id: "2" },
      sub: { id: "3" }, jewelry1: { id: "4", plus: 3, crests: ["3"] },
    },
    abilities: ["1"], emblem: { stats: { atk: 3 }, gems: [{ t: "ab", id: "1", lv: 2 }] },
  };
  const model = createBuildModel(state, meta, "revival", equipment, builder);
  const totals = model.computeTotals();
  assert.equal(totals.avgIr, Math.floor(190 / 8));
  assert.equal(totals.irCount, 2);
  assert.equal(totals.totalAtk, 53);
  assert.equal(totals.totalCost, 7);
  assert.equal(totals.bonusAbilities.length, 1);
  assert.equal(totals.netWeight, 74);
  assert.equal(model.resolveSlot("jewelry1").crestCount, 0);
  const second = createBuildModel(structuredClone(state), meta, "legacy", equipment, builder);
  assert.equal(second.equipBySlot, model.equipBySlot);
  assert.equal(second.computeTotals().totalAtk, 93);
  assert.equal(model.computeTotals().totalAtk, 53);
  state.gear = {};
  assert.equal(model.computeTotals().avgIr, 0);
  assert.equal(second.computeTotals().avgIr, 23);
});

test("damaged author storage is never silently replaced by a new empty map", async t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => old ? Object.defineProperty(globalThis, "localStorage", old) : delete globalThis.localStorage);
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => nav ? Object.defineProperty(globalThis, "navigator", nav) : delete globalThis.navigator);
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    locks: { async request(name, update) { assert.equal(name, "ddon.published.v1"); return update(); } },
  } });
  let raw = "{broken";
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => raw, setItem: (_, value) => { raw = value; },
  } });
  assert.deepEqual(loadPublishedMap(), {});
  await assert.rejects(writePublishedEntry("legacy:new", {}), SyntaxError);
  assert.equal(raw, "{broken");
  raw = '{"revival:old":{"name":"A"}}';
  await writePublishedEntry("legacy:new", { name: "B" });
  assert.deepEqual(loadPublishedMap(), { "revival:old": { name: "A" }, "legacy:new": { name: "B" } });
  await writePublishedEntry("revival:old", null);
  assert.deepEqual(loadPublishedMap(), { "legacy:new": { name: "B" } });
});

test("emblem stats, innate jewelry effects and socket limits agree with the actual catalogue", async t => {
  clearDataCache();
  t.after(clearDataCache);
  t.mock.method(globalThis, "fetch", async url => new Response(readFileSync(new URL("../dist/site/" + url, import.meta.url))));
  const state = { job: "fighter", gear: {}, abilities: [] };
  const [meta, gear, builder] = await Promise.all([loadMeta(), loadEquipment(), loadBuilder()]);
  const model = createBuildModel(state, meta, "revival", gear, builder);
  const fields = { atk: "totalAtk", matk: "totalMatk", blow: "blowSlash", crit: "crit", fat: "fatigue",
    ko: "knockout", end: "endurance", heal: "healing", hp: "maxHp", st: "maxSt" };
  assert.deepEqual(EMBLEM_STAT_DEFS.map(([k]) => k), Object.keys(fields));
  for (const [k, , value] of EMBLEM_STAT_DEFS) {
    state.emblem = normalizeEmblem({ stats: { [k]: value } });
    const totals = model.computeTotals();
    for (const [stat, field] of Object.entries(fields)) assert.equal(totals[field], stat === k ? value : 0);
    assert.equal(totals.blowBlunt, totals.blowSlash);
    assert.equal(totals.totalCost, 0);
  }
  state.emblem = null;
  const native = new Set();
  for (const item of gear.items) {
    const slot = item.slot === "jewelry" ? "jewelry1" : item.slot;
    state.gear = { [slot]: { id: item.id, plus: 3 } };
    const part = model.resolveSlot(slot);
    assert.ok(part.crestCount <= 4);
    if (["jewelry", "accessory"].includes(item.slot)) assert.equal(part.crestCount, 0);
    if (["main", "sub", "head", "body", "arms", "legs"].includes(item.slot)) {
      assert.equal(part.crestCount, Math.min(4, part.baseCrest + 3));
    }
    if (!part.innate) continue;
    native.add(item.id);
    const before = model.computeTotals();
    const duplicate = { ...part.innate, lv: 6 };
    if (duplicate.t === "pur") duplicate.t = "red";
    assert.equal(repeatsInnate(duplicate, part.innate), true);
    state.gear[slot].bonuses = [duplicate];
    assert.deepEqual(model.computeTotals(), before);
  }
  assert.ok(native.size >= 61, "missing innate jewelry effects, got " + native.size);
});
