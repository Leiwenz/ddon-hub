import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clearDataCache } from "../web/js/store.js";
import { renderEnemiesView, enemyIndex } from "../web/js/enemies-view.js";
import { collectEnemyPins, matchTimeSlot, stageRows } from "../web/js/map-view.js";

const load = key => JSON.parse(readFileSync(new URL("../dist/site/data/" + key + ".json", import.meta.url)));
const format = t => [Math.floor(t / 60), t % 60].map(x => String(x).padStart(2, "0")).join(":");

test("time slot overlap agrees with a minute-by-minute oracle, including midnight", () => {
  for (let t = 0; t < 1440; t++) {
    for (const span of [0, 1, 55, 719, 720, 777, 1439]) {
      const slot = format(t) + "," + format((t + span) % 1440);
      let day = false, night = false;
      for (let i = 0; i <= span; i++) {
        const m = (t + i) % 1440;
        if (m >= 360 && m < 1080) day = true;
        else night = true;
      }
      assert.equal(matchTimeSlot(slot, "day"), day);
      assert.equal(matchTimeSlot(slot, "night"), night);
      assert.ok(matchTimeSlot(slot, "all"));
    }
  }
  assert.equal(matchTimeSlot("99:00,05:00", "day"), false);
});

test("stage index is the same ordered subsequence as the full scan for every map variant", () => {
  for (const sk of ["revival", "rising", "legacy"]) {
    const pack = load("server-" + sk);
    for (const { spawns } of Object.values(pack.mapSpawns)) {
      const sids = new Set(spawns.map(s => String(s[1])));
      for (const id of sids) {
        const actual = stageRows(spawns, new Map([[id, {}]]));
        const expected = spawns.filter(row => String(row[1]) === id);
        assert.equal(actual.length, expected.length);
        assert.ok(actual.every((row, i) => row === expected[i]));
      }
      const map = new Map([...sids].slice(0, 2).map(id => [id, {}]));
      assert.deepEqual(stageRows(spawns, map), spawns.filter(row => map.has(String(row[1]))));
    }
  }
});

const block = { img_height: 300, img_width: 400, center_x: 10, center_y: 20, scale: 1 };
const stages = new Map([["9", {stageNo: "71"}]]);
const drops = { 5: {items: [["17", 1, 2, 0.5]]} };
const state = {
  variant: "normal", timeFilter: "all", highlightStage: "", highlightEnemy: "",
  highlightQuest: "", highlightLv: null, highlightDropItem: "", highlightDropTables: new Set(),
};

test("enemy pins preserve marker identity across direct and indexed channels for all filter combinations", async () => {
  const positions = async id => {
    assert.equal(id, "71");
    return new Map([["22|2", {x: 19, z: 21}]]);
  };
  for (const direct of [true, false]) {
    const rows = direct ? [["A","9",8,5,19,21,4,"boss",23,"BloodbaneIsland"]]
      : [["A","9",8,5,99,22,2,4,"06:00,17:59"]];
    for (const enemy of ["", "A", "B"]) for (const lv of [null, 8, 7]) for (const item of ["", "17", "42"])
      for (const stage of ["", "9", "6"]) for (const table of ["", "5", "7"]) {
        const filters = { ...state, highlightEnemy: enemy, highlightLv: lv, highlightStage: stage,
          highlightDropItem: item, highlightDropTables: new Set(table ? [table] : []), variant: direct ? "quest" : "normal" };
        const { enemyPins, unmappedEnemyCount } = await collectEnemyPins(rows, stages, block, drops, filters, direct, "", positions);
        assert.equal(unmappedEnemyCount, 0);
        assert.equal(enemyPins.length, 1);
        const pin = enemyPins[0];
        const expected = stage !== "6" && table !== "7" && item !== "42" &&
          (enemy ? enemy === "A" && lv !== 7 : Boolean(item || table));
        assert.equal(Boolean(pin.matchesHighlight), expected);
        assert.deepEqual([pin.lat, pin.lng, pin.gx, pin.gy, pin.flags], [259,29,2,4,4]);
      }
  }
});

test("quest area aliases, missing coordinates, group lookup and masked stages never leak into other pins", async () => {
  const quest = { ...state, variant: "quest", highlightQuest: "23" };
  const a = ["A","9",8,5,19,21,4,"boss",23];
  const rows = [[...a, "BloodbaneIsland"], [...a, "Other"], ["B","8",8,5,19,21,4], ["B","9",8,5,999,21,4]];
  const direct = await collectEnemyPins(rows, stages, block, drops, quest, true, "BloodbaneIsle", assert.fail);
  assert.deepEqual(direct.enemyPins.map(p => Boolean(p.matchesHighlight)), [true, false]);
  assert.equal(direct.unmappedEnemyCount, 1);
  const regular = await collectEnemyPins([["A","9",8,5,99,22,2,4,""]], stages, block, drops, state, false, "", async () => null);
  assert.equal(regular.unmappedEnemyCount, 1);
  assert.deepEqual(regular.enemyPins, []);
});

test("clip original pixels before inversion, including values one ULP outside the margin", async () => {
  const field = { center_x: 0, center_y: 0, scale: 1, img_width: 500, img_height: 1024 };
  const values = [-20.000000000000004, -20, 0, 1044, 1044.0000000000002, NaN];
  const rows = values.map(y => ["A", "9", 8, 5, 0, y, 4]);
  const result = await collectEnemyPins(rows, stages, field, drops, state, true, "", assert.fail);
  assert.deepEqual(result.enemyPins.map(pin => pin.wz), [-20, 0, 1044]);
  assert.equal(result.unmappedEnemyCount, 3);
});

test("a sibling without drops selects its table-zero pins and real empty tables, never the whole stage", async t => {
  clearDataCache();
  t.after(clearDataCache);
  const normal = { spots: [[], [5], [6]].map(ids => ["A", "9", 8, 8, 1, 0, ids]),
    drops: { ...drops, 6: { items: [] } } };
  const pack = { server: { variants: { normal } } };
  t.mock.method(globalThis, "fetch", async url => Response.json(url.includes("server-") ? pack : {}));
  const nodes = new Map();
  const root = { isConnected: true, querySelector(key) {
    if (!nodes.has(key)) nodes.set(key, { addEventListener() {}, querySelector: () => null });
    return nodes.get(key);
  } };
  const meta = { servers: { revival: { label: "Revival" } } };
  await renderEnemiesView(root, meta, "revival", new URLSearchParams("open=A"), assert.fail);
  const html = nodes.get("#enTbody").innerHTML;
  const filters = [...html.matchAll(/dropTable=([0-9A-F%]+)/g)].map(m => decodeURIComponent(m[1]).split(","));
  assert.deepEqual(filters, [["0", "6"], ["5"]]);
  for (const ids of filters) {
    const pins = await collectEnemyPins([0, 5, 6].map(n => ["A", "9", 8, n, 20, 30, 4]), stages, block, normal.drops,
      { ...state, highlightEnemy: "A", highlightLv: 8, highlightDropTables: new Set(ids) }, true, "", assert.fail);
    assert.deepEqual(pins.enemyPins.filter(p => p.matchesHighlight).map(p => p.tid), ids.map(Number));
  }
});

test("every sibling group round-trips to exactly its own map spawn count", t => {
  t.after(clearDataCache);
  const meta = load("meta"), craft = load("craft");
  for (const key of ["revival", "rising", "legacy"]) {
    const pack = load("server-" + key);
    const counts = new Map();
    for (const [vk, { spawns }] of Object.entries(pack.mapSpawns)) {
      for (const [m, sid, lv, tid] of spawns) {
        const k = [vk, m, sid, lv, tid].join("|");
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    for (const { id, groupsList } of enemyIndex(meta, craft, pack, "all")) {
      for (const g of groupsList) {
        if (!g.hasSiblingDropTables) continue;
        const k = [g.vkey, id, g.sid, g.lv].join("|");
        let n = 0;
        for (const tid of g.tables.keys()) n += counts.get(k + "|" + tid) || 0;
        assert.equal(n, g.spotCount, key + " " + k);
      }
    }
  }
});
