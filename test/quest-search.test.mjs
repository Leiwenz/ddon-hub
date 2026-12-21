import assert from "node:assert/strict";
import test from "node:test";
import { nativeQuestSearchText, questSearchText } from "../web/js/quests-view.js";
import { foldText } from "../web/js/store.js";

const charMap = { 討: "讨", 龍: "龙", 蠟: "蜡", 製: "制" };

test("Revival and Legacy boards find visible Chinese types and original English types", () => {
  for (const key of ["type", "quest_type"]) {
    const hunt = nativeQuestSearchText({ [key]: "Hunt", boardZh: "白龍神殿" }, charMap);
    const delivery = nativeQuestSearchText({ [key]: "Delivery", boardZh: "白龍神殿" }, charMap);
    for (const term of ["Hunt", "讨伐", "討伐", "白龙神殿"]) {
      assert.ok(hunt.includes(foldText(term, charMap)), `${key} Hunt: ${term}`);
    }
    for (const term of ["Delivery", "交付", "白龙神殿"]) {
      assert.ok(delivery.includes(foldText(term, charMap)), `${key} Delivery: ${term}`);
    }
    assert.ok(!hunt.includes("交付") && !delivery.includes("讨伐"));
  }
});

test("Rising flag search still indexes names and numeric IDs", () => {
  const hay = nativeQuestSearchText({ questNo: 70030001, flagNo: 3239, nameZh: "第 3 季傳送" }, charMap);
  assert.ok(hay.includes("70030001") && hay.includes("3239") && hay.includes("第 3 季傳送"));
});

const quest = (...rewards) => ({
  npc: {},
  steps: [],
  variants: [{ rewards: [{ pools: [rewards] }] }],
});

test("task search uses the displayed equipment name and tier while keeping old aliases", () => {
  const id = "19389";
  const meta = { charMap, itemNames: { [id]: { zh: "舊名", ja: "レアブレード", en: "Old Blade" } } };
  const item = { id, nameZh: "克雷格之刃", nameEn: "Craige Blade", tiers: [{ id, q: 4 }] };
  const equipment = { byId: new Map([[id, item]]) };
  const hay = questSearchText(meta, {}, quest({ id, name: "Some Blade", amount: 1 }), equipment);
  for (const term of ["克雷格之刃★★★★", "克雷格之刃", "Craige Blade★★★★", "レアブレード★★★★", "舊名", "Old Blade", "Some Blade", id]) {
    assert.ok(hay.includes(foldText(term, charMap)), term);
  }
  assert.ok(!hay.includes("克雷格之刃★★★★★"));
});

test("task search retains material names, IDs and unnamed-source reward aliases", () => {
  const id = "11784";
  const meta = { charMap, itemNames: { [id]: { zh: "精製石蠟" } } };
  const hay = questSearchText(meta, {}, quest({ id, name: "Refined Paraffin" }, { name: "Random Rewards" }));
  for (const term of ["精制石蜡", "Refined Paraffin", "Random Rewards", id]) {
    assert.ok(hay.includes(foldText(term, charMap)), term);
  }
});
