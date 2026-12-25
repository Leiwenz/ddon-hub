import assert from "node:assert/strict";
import test from "node:test";
import { encodeBuild, renderBuilderView } from "../web/js/builder-view.js";
import { clearDataCache } from "../web/js/store.js";

// Only bind controls present in the rendered markup. Replacing a panel drops its listeners.
class Panel {
  controls = new Map();
  handlers = {};
  set innerHTML(html) {
    this.html = html;
    this.controls.clear();
    for (const [, id, attr] of html.matchAll(/\bid="([^"]+)"|\b(data-[a-z-]+)/g)) {
      this.controls.set(id ? "#" + id : "[" + attr + "]", new Panel());
    }
  }
  querySelector(selector) {
    return selector === ".builderModalBody" ? this : this.controls.get(selector);
  }
  querySelectorAll() { return []; }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  click(attr, dataset = {}) {
    this.handlers.click({ target: { closest: s => s === attr ? { dataset } : null } });
  }
  change(value) {
    this.value = value;
    (this.handlers.change || this.handlers.input)({ target: this });
  }
  focus() {}
  remove() {}
}

async function setup(t, gear) {
  clearDataCache();
  t.after(clearDataCache);
  let overlay;
  const root = Object.assign(new Panel(), { isConnected: true });
  const job = "fighter";
  const abilities = Array.from({ length: 122 }, (_, i) => ({
    id: String(i + 1), job: i === 121 ? "all" : job, cost: 4, zh: "龍" + (i + 1),
  }));
  const crests = [
    { id: "1", slot: "weapon", zh: "力", params: [["ATTACK_UP_ELEMENT", 8]] },
    { id: "2", slot: "armor", zh: "守", params: [["DEFENCE_UP_ELEMENT", 8]] },
  ];
  const items = [
    { id: "1", jobs: [job], nameZh: "劍", kind: "weapon", slot: "main", tiers: [{ id: "1", atk: 11, crest: 2 }] },
    { id: "2", jobs: [job], nameZh: "戒", kind: "armor", slot: "jewelry", tiers: [{ id: "2" }] },
    ...Object.values(gear || {}).map(({ id }) => ({ id, jobs: [job], nameZh: "固有戒", kind: "armor", slot: "jewelry", tiers: [{ id }] })),
  ];
  const data = {
    "./data/equipment.json": { items },
    "./data/builder.json": { abilities, crests, customSkills: { fighter: [{ id: "a", zh: "龍斬" }] } },
    "./data/server-revival.json": {}, "./data/craft.json": {},
  };
  const globals = {
    document: {
      body: { appendChild(el) { overlay = el; } }, createElement: () => new Panel(),
      addEventListener() {}, removeEventListener() {}, getElementById: () => null,
    },
    window: { scrollY: 0, addEventListener() {} }, MutationObserver: class {},
    localStorage: { getItem: () => null },
    fetch: async url => ({ ok: true, json: async () => data[url] }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  const meta = { servers: { revival: {} }, charMap: { 龍: "龙" }, itemNames: {} };
  const query = new URLSearchParams({ job });
  if (gear) query.set("b", encodeBuild({ job, gear }));
  await renderBuilderView(root, meta, "revival", query);
  const click = (key, dataset) => root.querySelector("#bSheetBody").click("[data-" + key + "]", dataset);
  const control = key => (overlay.querySelector("[data-m-panel]") || overlay).querySelector("[data-m-" + key + "]");
  const tab = mtab => root.querySelector("#bMainTabs").click("[data-mtab]", { mtab });
  const count = () => control("list").html.match(/class="builderPickItem/g)?.length || 0;
  return { root, click, control, tab, count, overlay: () => overlay };
}

test("saved bonuses matching innate jewelry effects remain editable without counting twice", async t => {
  const other = { t: "red", text: "雷之力85" };
  const { root, click, control, tab } = await setup(t, {
    jewelry1: { id: "18599", bonuses: [{ t: "ab", id: "461", lv: 6 }, other] },
    jewelry2: { id: "21369", bonuses: [other, { t: "pur", text: "極限衝刺ST減少消耗" }] },
  });
  tab("skills");
  assert.match(root.html, /不計 Cost · 共 1 條/);
  assert.match(root.html, /能力 #461 LV\.1/);
  tab("equip");
  for (const [slot, index] of [["jewelry1", "0"], ["jewelry2", "1"]]) {
    click("doll-slot", { dollSlot: slot });
    assert.match(root.html, /與固有效果重複，未計入/);
    assert.match(root.html, new RegExp('data-open-slotab="' + slot + '" data-slotab-idx="' + index + '"'));
    assert.match(root.html, new RegExp('data-del-slotab="' + slot + '" data-slotab-idx="' + index + '"'));
    if (slot === "jewelry1") {
      click("open-slotab", { openSlotab: slot, slotabIdx: index });
      control("list").click("[data-pick-ab]", { pickAb: "1" });
      assert.match(root.html, /龍1 LV\.6/);
    } else {
      click("del-slotab", { delSlotab: slot, slotabIdx: index });
      assert.match(root.html, /能力 \/ 特化 \/ 紫詞條 \(1\/2\)/);
    }
    assert.doesNotMatch(root.html, /與固有效果重複，未計入/);
    assert.match(root.html, /雷之力85/);
    assert.match(root.html, /首飾固有/);
  }
});

test("gem search, level and pagination survive switching tabs without spending ability cost", async t => {
  const { root, click, control, tab, count, overlay } = await setup(t);
  click("doll-slot", { dollSlot: "emblem" });
  click("open-emgem", { openEmgem: "2" });
  control("q").change(" 龙 ");
  control("job").change("fighter");
  assert.equal(count(), 80);
  control("more").click("[data-show-more]");
  control("lv").change("3");
  assert.equal(count(), 121);
  for (const gemMode of ["red", "ab"]) {
    overlay().querySelector("[data-m-tabs]").click("[data-gem-mode]", { gemMode });
  }
  assert.equal(control("job").value, "fighter");
  assert.equal(count(), 121);
  assert.match(control("list").html, /龍121 LV\.3/);
  control("list").click("[data-pick-ab]", { pickAb: "121" });
  assert.match(root.html, /data-open-emgem="2"[^]*?龍121 LV\.3/);
  tab("skills");
  assert.match(root.html, /0\/10 · 0\/63/);
  assert.match(root.html, /龍121 LV\.3/);
});

test("regular abilities page by 100, filter secrets, and enforce ten slots while toggling", async t => {
  const { root, tab, control, count } = await setup(t);
  tab("skills");
  root.querySelector("#bSheetBody").click("#bAddAbilityBtn, [data-add-ab]");
  assert.equal(count(), 100);
  control("more").click("[data-show-more]");
  assert.equal(count(), 122);
  control("job").change("secret");
  assert.equal(count(), 1);
  assert.match(control("list").html, /龍122/);
  control("job").change("all");
  assert.equal(count(), 100);
  const toggle = id => control("list").click("[data-toggle-ab]", { toggleAb: String(id) });
  for (let i = 1; i <= 11; i++) toggle(i);
  assert.match(root.html, /10\/10 · 40\/63/);
  assert.doesNotMatch(root.html, /data-del-ab="11"/);
  toggle(1);
  assert.match(control("status").textContent, /9\/10 个能力 · Cost 36\/63/);
});

test("skills move within a palette and keep the other palette's sparse slot", async t => {
  const { root, tab, click, control } = await setup(t);
  tab("skills");
  for (const index of [0, 6, 3]) {
    click("open-skill", { openSkill: String(index) });
    control("q").change("龙");
    control("list").click("[data-pick-skill]", { pickSkill: "a" });
  }
  const filled = () => [...root.html.matchAll(/data-del-skill="(\d)"/g)].map(m => m[1]);
  assert.deepEqual(filled(), ["3", "6"]);
  click("swap-skill-panels");
  assert.deepEqual(filled(), ["2", "7"]);
});

test("gear, crest and jewelry pickers write only the selected slot and keep distinct filters", async t => {
  const { root, click, control, overlay } = await setup(t);
  function equip(dollSlot, id) {
    click("doll-slot", { dollSlot, empty: "1" });
    assert.match(control("list").html, new RegExp('data-pick-item="' + id + '"'));
    control("list").click("[data-pick-item]", { pickItem: id, pickTier: id });
  }
  equip("main", "1");
  click("open-crest", { openCrest: "main", crestIdx: "1" });
  assert.match(control("list").html, /data-pick-crest="1"/);
  assert.doesNotMatch(control("list").html, /data-pick-crest="2"/);
  control("list").click("[data-pick-crest]", { pickCrest: "1" });
  click("fill-crest", { fillCrest: "main", crestId: "1" });
  assert.match(root.html, /基礎 11 \+ 紋章 16/);
  equip("jewelry2", "2");
  click("open-slotab", { openSlotab: "jewelry2", slotabIdx: "0" });
  assert.equal(control("job"), undefined);
  overlay().querySelector("[data-m-tabs]").click("[data-sb-mode]", { sbMode: "pur" });
  overlay().querySelector("[data-m-panel]").querySelector("[data-txt-presets]").click("[data-txt-pick]", { txtPick: "起跳高度上升" });
  assert.match(root.html, /data-open-slotab="jewelry2" data-slotab-idx="0"[^]*?起跳高度上升/);
  click("open-roll", { openRoll: "jewelry2", rollIdx: "0" });
  control("val").change("13");
  control("list").click("[data-pick-roll]", { pickRoll: "STAT_ATK" });
  assert.match(root.html, /裝備 24 \+ 紋章 16/);
});
