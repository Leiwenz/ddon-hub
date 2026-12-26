import assert from "node:assert/strict";
import test from "node:test";
import { createBuildModel } from "../web/js/builder-model.js";
import { encodeBuild, decodeBuild, packBuildV2, unpackBuildV2 } from "../web/js/builder-codec.js";
import { renderBuilderView } from "../web/js/builder-view.js";
import { clearDataCache } from "../web/js/store.js";

const job = "fighter";
const meta = { itemNames: {}, servers: { revival: {}, rising: {}, legacy: {} } };
const items = [
  { id: "24741", slot: "jewelry", jobs: [job], nameEn: "Ring of Order", tiers: [
    { id: "24741", q: 0, missingStats: true, atk: 0, matk: 0, def: 0, mdef: 0, params: [["MAX_HEALTH", 350]],
      legacy: { atk: 8, matk: 8, def: 8, mdef: 8 } },
  ] },
  { id: "6026", slot: "mantle", jobs: [job], nameEn: "Acrean Cloak Fix", legacyOnly: true, tiers: [
    { id: "6026", q: 4, atk: 4, def: 143, ir: 90, params: [["MAX_HEALTH", 40]] },
  ] },
  { id: "10", slot: "main", kind: "weapon", jobs: [job], nameEn: "A", sell: 1, legacySell: 2, tiers: [
    { id: "10", q: 2, params: [["BLOW_POWER_SLASHING", 501]], legacy: { q: 4, params: [["BLOW_POWER_SLASHING", 511]] } },
    { id: "11", q: 3, sell: 3, legacySell: 0, params: [["MAX_HEALTH", 10]], legacy: { q: 0, params: [] } },
  ] },
];
const equipment = { items, byId: new Map(items.map(i => [i.id, i])) };
const builder = { abilities: [], crests: [], customSkills: {} };
const build = () => ({ job, abilities: [], gear: {
  jewelry1: { id: "24741" }, mantle: { id: "6026", rolls: [["STAT_ATK", 1]] },
  main: { id: "10", tierId: "11" }, body: { id: "__custom__", custom: { atk: 12, def: 0, ir: 0, w: 0 } },
} });

test("server selection isolates gear, stars and effects while retaining the original saved IDs", () => {
  const state = build();
  const before = packBuildV2(state);
  const create = server => createBuildModel(state, meta, server, equipment, builder);
  const legacy = create("legacy");
  for (const server of ["revival", "rising"]) {
    const shared = create(server);
    assert.equal(shared.equipBySlot.get("mantle").length, 0);
    assert.equal(shared.equipBySlot.get("main")[0].maxTier.id, "11");
    assert.equal(shared.resolveSlot("mantle").unavailable, true);
    assert.equal(shared.resolveSlot("jewelry1").stats.missingStats, true);
    const totals = shared.computeTotals();
    assert.deepEqual([totals.totalAtk, totals.totalDef, totals.maxHp], [12, 0, 360]);
    assert.deepEqual(totals.unavailableGear.map(e => e.id), ["6026"]);
    assert.equal(totals.irSum, 0);
    assert.equal(legacy.equipBySlot.get("mantle").length, 1);
    assert.equal(legacy.equipBySlot.get("main")[0].maxTier.id, "10");
    assert.equal(legacy.resolveSlot("jewelry1").stats.missingStats, false);
    const applied = legacy.computeTotals();
    assert.deepEqual([applied.totalAtk, applied.totalDef, applied.maxHp], [25, 151, 390]);
    assert.equal(legacy.resolveSlot("main").stats.q, 0);
    assert.deepEqual(packBuildV2(state), before);
  }
  const restored = unpackBuildV2(before);
  assert.equal(restored.gear.mantle.id, "6026");
  assert.equal(restored.gear.body.custom.ir, 0);
  state.gear.main.tierId = "10";
  assert.equal(legacy.computeTotals().blowSlash, 511);
  assert.equal(create("revival").computeTotals().blowSlash, 501);
});

test("a stored Legacy item remains visible, recoverable and removable on another server", async t => {
  clearDataCache();
  t.after(clearDataCache);
  const data = { equipment, builder, "server-rising": {}, "server-legacy": {}, craft: {} };
  const globals = {
    MutationObserver: class {},
    window: { scrollY: 0, addEventListener() {} },
    document: { addEventListener() {}, removeEventListener() {}, getElementById: () => null },
    localStorage: { getItem: () => null },
    fetch: async url => Response.json(data[url.slice(7, -5)]),
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const body = { addEventListener(type, fn) { this[type] = fn; } };
  const root = { isConnected: true, querySelector: s => s === "#bSheetBody" ? body : null, querySelectorAll: () => [] };
  const state = build();
  await renderBuilderView(root, meta, "rising", new URLSearchParams({ b: encodeBuild(state) }));
  const click = (attr, dataset) => body.click({ target: { closest: s => s === attr ? { dataset } : null } });
  assert.match(root.innerHTML, /首饰基础攻防缺数据，未计入/);
  assert.match(root.innerHTML, /出售 <b>3 G/);
  assert.match(root.innerHTML, /A★★★/);
  click("[data-doll-slot]", { dollSlot: "mantle" });
  assert.match(root.innerHTML, /data-clear-gear="mantle"/);
  const code = root.innerHTML.match(/href="#\/s\/legacy\/builder\?b=([^"]+)"/)[1];
  assert.deepEqual(decodeBuild(code).gear.mantle, decodeBuild(encodeBuild(state)).gear.mantle);
  click("[data-clear-gear]", { clearGear: "mantle" });
  assert.doesNotMatch(root.innerHTML, /#6026/);
  await renderBuilderView(root, meta, "legacy", new URLSearchParams({ b: code }));
  assert.doesNotMatch(root.innerHTML, /仅有 Legacy 数据|基础攻防缺数据|A★★★/);
  assert.match(root.innerHTML, /出售 <b>0 G/);
  click("[data-doll-slot]", { dollSlot: "mantle" });
  assert.match(root.innerHTML, /Acrean Cloak Fix/);
});
