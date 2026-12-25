import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createBuildModel } from "../web/js/builder-model.js";
import { buildBuilderData } from "../scripts/lib/catalogues.mjs";

const load = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));
const builder = load("builder");
builder.crestById = new Map(builder.crests.map(c => [c.id, c]));
const item = { id: "main", slot: "main", jobs: ["fighter"], tiers: [{ id: "main", crest: 4 }] };
const equipment = { items: [item], byId: new Map([[item.id, item]]), paramLabels: load("equipment").paramLabels };
const meta = { itemNames: {} };

test("the sync catalogue and the checked-in crest labels agree", () => {
  const fresh = buildBuilderData({}, {}, {}, {}, "", {});
  assert.deepEqual(fresh.crestParamLabels, builder.crestParamLabels);
});

function model(crestIds) {
  const state = { job: "fighter", abilities: [], gear: { main: { id: item.id, crests: crestIds } } };
  return createBuildModel(state, meta, "revival", equipment, builder);
}

test("soft body, evil and softening appear in the correct lists without adding new roll choices", () => {
  const build = model(["13669", "14185", "25706", "13669"]);
  const totals = build.computeTotals();
  const labels = map => Object.fromEntries([...map].map(([key, value]) => [build.paramLabels[key], value]));
  assert.deepEqual(labels(totals.slayers), { "軟體特攻": 32, "惡魔特攻": 16 });
  assert.deepEqual(labels(totals.inflicts), { "軟體化積蓄值": 35 });
  assert.equal(totals.extraEffects.size, 0);
  for (const k of [...totals.slayers.keys(), ...totals.inflicts.keys()]) {
    assert.ok(!build.rollOptionByKey.has(k));
  }
});

test("all typed weapon crests are classified once and preserve equipment stacking keys", () => {
  const tested = new Set();
  for (const crest of builder.crests) {
    const typed = crest.params.filter(([key]) => /^VsEm|Sav_UP_ELEMENT$/.test(key) && key !== "StanSav_UP_ELEMENT");
    if (!typed.length) continue;
    const build = model([crest.id]);
    const totals = build.computeTotals();
    for (const [key, value] of typed) {
      const effects = key.startsWith("VsEm") ? totals.slayers : totals.inflicts;
      assert.ok([...effects.values()].includes(value), crest.id + " " + key);
      assert.ok(!totals.extraEffects.has(builder.crestParamLabels[key]));
      for (const k of effects.keys()) assert.ok(build.paramLabels[k], k);
      if (key === "VsEm09_CURSE_UP_ELEMENT") assert.equal(effects.get("DEMON_SLAYER"), value);
      if (key === "PoisonSav_UP_ELEMENT") assert.equal(effects.get("INFLICT_POISON"), value);
      tested.add(key);
    }
  }
  for (const key of ["VsEm07_SOFT_BODY_UP_ELEMENT", "VsEm14_EVIL_UP_ELEMENT", "SoftBodySav_UP_ELEMENT"]) {
    assert.ok(tested.has(key), key);
  }
});
