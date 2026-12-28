import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { recipeIndex, recipeSearch, recipeSource } from "../web/js/recipes.js";
import { clearDataCache, foldText, itemDisplay } from "../web/js/store.js";
import { renderCraftView } from "../web/js/craft-view.js";

const read = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));
const craft = read("craft");
const meta = read("meta");

test("recipe indexes reuse shared references without mixing native recipes and preserve quantities", () => {
  const revival = recipeIndex(craft, "revival");
  const rising = recipeIndex(craft, "rising");
  const legacy = recipeIndex(craft, "legacy");
  assert.equal(revival.rows, craft.craft);
  assert.equal(revival.products, rising.products);
  assert.notEqual(legacy.products, revival.products);
  assert.equal(legacy.rows, craft.legacyCraft);
  assert.equal(legacy.gradeTargets, revival.gradeTargets);
  assert.ok(!revival.craftRefTag && !revival.gradeRefTag);
  assert.ok(rising.craftRefTag && rising.gradeRefTag);
  assert.ok(legacy.gradeRefTag && !legacy.craftRefTag);
  assert.ok(recipeSource({ ...craft, legacyCraft: [] }, "legacy").craftRefTag);
  for (const { rows, products, uses } of [revival, legacy]) {
    const number = new Map();
    let pairs = 0;
    for (const row of rows) {
      const id = String(row.id);
      const n = (number.get(id) || 0) + 1;
      number.set(id, n);
      assert.equal(products.get(id)[n - 1], row);
      const materials = row.m || [];
      for (const item of new Set(materials.map(([mid]) => String(mid)))) {
        const expected = materials.filter(([mid]) => String(mid) === item).reduce((s, [, qty]) => s + Number(qty), 0);
        const entry = uses.get(item).find(u => u.id === id && u.recipe === n);
        assert.equal(entry.qty, expected);
        assert.equal(entry.alternate, products.get(id).length > 1);
        pairs++;
      }
    }
    assert.equal(pairs, [...uses.values()].reduce((sum, entries) => sum + entries.length, 0));
  }
  for (const row of craft.gradeup) {
    assert.ok(legacy.upgrades.has(String(row.f)));
    assert.ok(legacy.gradeTargets.get(String(row.t)).includes(row));
  }
});

test("indexed text agrees with the old full scan for all recipe outputs, tiers and ingredients", () => {
  const searchText = recipeSearch(meta, craft);
  const itemParts = id => {
    const { label, jaLabel, en } = itemDisplay(meta, craft, id);
    return [id, label, jaLabel, en];
  };
  for (const [tab, rows] of [["craft", craft.craft], ["craft", craft.legacyCraft], ["gradeup", craft.gradeup]]) {
    for (const row of rows) {
      const parts = tab === "craft" ? itemParts(row.id) : [...itemParts(row.f), ...itemParts(row.t)];
      for (const [mid] of row.m || []) parts.push(...itemParts(mid));
      const expected = foldText(parts.join(" "), meta.charMap);
      assert.equal(searchText(row, tab), expected);
      assert.equal(searchText(row, tab), expected);
    }
  }
});

test("a link to an alternate recipe shows only the selected source-order entry and clears on input", async t => {
  t.after(clearDataCache);
  const a = { id: "100", c: 15, m: [["200", 1]] };
  const b = { id: "100", c: 15, m: [["300", 2]] };
  const fixture = { craft: [a], legacyCraft: [a, b], gradeup: [], categoryNames: { 15: "材料" } };
  t.mock.method(globalThis, "fetch", async url => Response.json(url.endsWith("craft.json") ? fixture : { items: [] }));
  const nodes = new Map();
  const querySelector = key => {
    if (!nodes.has(key)) nodes.set(key, { addEventListener(type, cb) { this[type] = cb; } });
    return nodes.get(key);
  };
  const root = { querySelector, isConnected: true };
  const viewed = [];
  const open = query => renderCraftView(root, { servers: { legacy: {} } }, "legacy",
    new URLSearchParams(query), assert.fail, undefined, entry => viewed.push(entry));
  await open("open=100");
  assert.deepEqual(viewed, []);
  await open("open=100&recipe=2");
  const table = querySelector("#crTbody");
  assert.match(table.innerHTML, /open=300/);
  assert.doesNotMatch(table.innerHTML, /open=200/);
  querySelector("#crQuery").input({ target: { value: "200" } });
  assert.match(table.innerHTML, /open=200/);
  assert.doesNotMatch(table.innerHTML, /open=300/);
  assert.deepEqual(viewed, ["l:100:300x2:1:0:1"]);
  const row = {
    dataset: { recipeRow: "0" }, closest: () => null, classList: { contains: () => false },
    getBoundingClientRect: () => ({ top: 20, bottom: 30 }),
  };
  globalThis.document = { querySelector: () => null };
  globalThis.window = { innerHeight: 800 };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  row.parentElement = { rows: [row] };
  const click = () => table.click({ target: { closest: key => key === "[data-recipe-row]" ? row : null } });
  click();
  assert.match(table.innerHTML, /材料合计/);
  click();
  assert.doesNotMatch(table.innerHTML, /材料合计/);
  assert.deepEqual(viewed, ["l:100:300x2:1:0:1", "l:100:200x1:1:0:1"]);
});
