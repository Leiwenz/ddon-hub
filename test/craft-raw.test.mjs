import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCraftData, fetchLegacyCraft } from "../scripts/lib/craft.mjs";
import { checkedGrade, recipeIndex } from "../web/js/recipes.js";
import { renderCraftView } from "../web/js/craft-view.js";
import { renderMaterialsView } from "../web/js/materials-view.js";
import { clearDataCache } from "../web/js/store.js";

const control = { recipeId: 2046, itemId: 34, type: "craft", category: 23, num: 5, time: 45, cost: 10,
  needRank: 1, materials: [{ itemId: 7974, num: 1 }, { itemId: 7824, num: 1 }] };
const index = ids => Object.fromEntries(ids.map(itemId => [itemId, { itemId }]));
const opts = cacheKey => ({ cacheKey });

test("Legacy queries its own item index and retains ordered alternatives in a later batch", async () => {
  const ids = [34, ...Array.from({ length: 499 }, (_, i) => i + 1000), 17959];
  const seen = new Set();
  const recipes = await fetchLegacyCraft([{ id: "1000" }], index(ids), opts, async (url, options) => {
    assert.ok(!options.optional);
    const batch = new URL(url).searchParams.get("ids").split(",");
    assert.ok(batch.length <= 500);
    assert.equal(batch.at(-1), "34");
    batch.forEach(id => seen.add(id));
    const rows = { 34: [control] };
    if (batch.includes("17959")) {
      rows[17959] = [32050, 32051].map((recipeId, i) => ({
        ...control, recipeId, itemId: 17959, category: 25, time: 30, num: 1, cost: i ? 0 : 5000,
      }));
    }
    return { count: Object.keys(rows).length, recipes: rows };
  });
  assert.deepEqual(seen, new Set(ids.map(String)));
  assert.deepEqual(recipes.map(({ id, cost }) => [id, cost]), [["34", 10], ["17959", 5000], ["17959", 0]]);
  assert.deepEqual(recipes[0].m, [["7974", 1], ["7824", 1]]);
});

test("Legacy failures and partial or inconsistent responses cannot become successful empty batches", async () => {
  const run = request => fetchLegacyCraft([], index([34, 62]), opts, request);
  await assert.rejects(run(async () => { throw new Error("offline"); }), /offline/);
  for (const payload of [null, { count: 0, recipes: {} }, { count: 2, recipes: { 34: [control] } },
    { count: 1, recipes: { 34: [{ ...control, itemId: 62 }] } }, { count: 1, recipes: { 34: [control, control] } }]) {
    await assert.rejects(run(async () => payload), /Legacy/);
  }
  await assert.rejects(fetchLegacyCraft([], null, opts), /Legacy item index/);
});

test("Revival preserves hidden flags and conversion costs, and rejects lost grade branches", () => {
  const raw = [{ Category: 1, RecipeList: [{ ItemID: 11821, IsHide: true, Cost: 100000, Time: 8280, NeedRank: 20, Num: 1 }] }];
  const conversion = { ItemID: 21707, GradeupItemID: 21709, Cost: 14740 };
  const grade = [{ Category: 19, RecipeList: [conversion] }];
  const result = buildCraftData(raw, grade, "fixture", new Map([["21707", { ja: "A" }], ["21709", { ja: "B" }]]));
  assert.equal(result.craft[0].hidden, true);
  assert.equal(result.gradeup[0].cost, 14740);
  assert.equal(result.starBase[21709], undefined);
  grade[0].RecipeList.push({ ...conversion, GradeupItemID: 21710 });
  assert.throws(() => buildCraftData(raw, grade, "fixture"), /chain mismatch/);
});

function renderFixture(t) {
  clearDataCache();
  t.after(clearDataCache);
  const craft = {
    craft: [{ id: "20", c: 1, n: 1, cost: 10, m: [], hidden: true }],
    legacyCraft: [{ id: "20", c: 1, n: 1, cost: 10, m: [] }, { id: "20", c: 1, n: 1, cost: 0, m: [["80", 3]], unlockId: 77 }],
    gradeup: [{ f: "10", t: "20", c: 1, cost: 10, m: [["80", 1], ["80", 2]] }, { f: "20", t: "30", c: 1, cost: 11, m: [["90", 2]] }],
  };
  const pack = { server: { variants: { normal: { drops: {}, spots: [] } } } };
  t.mock.method(globalThis, "fetch", async url => Response.json(
    url.includes("server-") ? pack : url.includes("equipment") ? { items: [] } : craft
  ));
  const nodes = new Map();
  const root = { isConnected: true, querySelector(key) {
    if (!nodes.has(key)) nodes.set(key, { addEventListener() {}, querySelector() { return null; } });
    return nodes.get(key);
  } };
  const server = { variants: { normal: { label: "普通" } } };
  const meta = { servers: { legacy: server, rising: server, revival: server } };
  async function view(render, key, query) {
    await render(root, meta, key, new URLSearchParams(query), assert.fail);
    return nodes.get(render === renderCraftView ? "#crTbody" : "#matTbody").innerHTML;
  }
  return { view, craft };
}

test("ingredient links target exactly one upgrade step and keep Legacy costs explicitly external", async t => {
  const { view, craft } = renderFixture(t);
  const index = recipeIndex(craft, "legacy");
  assert.deepEqual(index.gradeUses.get("80"), [{ row: craft.gradeup[0], qty: 3 }]);
  const html = await view(renderMaterialsView, "legacy", "open=80");
  assert.match(html, /用途：可强化 \(1\) ［Revival 参考］/);
  const match = html.match(/href="#\/s\/legacy\/craft\?(tab=gradeup[^"]+)">20（需×3）/);
  assert.ok(match);
  const step = await view(renderCraftView, "legacy", match[1].replaceAll("&amp;", "&"));
  assert.match(step, /legacyddon\.com\/itemsearch\/10"/);
  assert.match(step, /open=80/);
  assert.doesNotMatch(step, /open=90/);
  const normal = await view(renderCraftView, "legacy", "tab=gradeup&open=20");
  assert.match(normal, /open=90/);
});

test("reference tags, filtered previews, alternate numbers, zero cost, unlock and hidden flags remain visible", async t => {
  const { view } = renderFixture(t);
  const rows = await view(renderMaterialsView, "rising", "open=20&kind=gradeup");
  assert.match(rows, /强化升级 ［Revival 参考］/);
  assert.doesNotMatch(rows, /合成配方|legacyddon\.com/);
  const legacy = await view(renderMaterialsView, "legacy", "open=20&kind=craft");
  assert.match(legacy, /open=20&amp;recipe=2/);
  assert.match(legacy, /产出×1，0 /);
  assert.match(legacy, /解锁编号 77/);
  assert.match(await view(renderCraftView, "revival", "open=20"), /原表标记隐藏/);
});

test("Legacy dated grade costs match both item-detail directions and never leak into the common table", async t => {
  const { view, craft } = renderFixture(t);
  const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const live = load("../dist/site/data/craft.json");
  const checks = load("../src/legacy-gradeup.json");
  assert.deepEqual(live.legacyGradeChecks, checks);
  craft.legacyGradeChecks = checks;
  craft.gradeup = live.gradeup.filter(row => checks[row.f + ":" + row.t]);
  for (const [from, to, price, source, material, qty] of [
    ["62", "1674", 5, 62, "7858", 1], ["21814", "21815", 2000, 21815, "21623", 600],
  ]) {
    const row = craft.gradeup.find(r => r.f === from && r.t === to);
    const evidence = checkedGrade(craft, "legacy", row);
    assert.equal(evidence.cost, price);
    assert.equal(evidence.sourceItem, source);
    assert.deepEqual(evidence.m, [[material, qty]]);
    assert.equal(checkedGrade(craft, "legacy", { ...row, m: [[material, qty + 1]] }), null);
    assert.equal(checkedGrade(craft, "legacy", { ...row, t: "999999" }), null);
    const query = `tab=gradeup&from=${from}&open=${to}`;
    const page = await view(renderCraftView, "legacy", query);
    assert.ok(page.includes(`<td class="num">${price}<div class="cardSub"> ［Legacy 核对 ${evidence.checkedAt}］`));
    assert.ok(page.includes("itemsearch/" + source + '"'));
    const detail = await view(renderMaterialsView, "legacy", "kind=gradeup&open=" + to);
    assert.ok(detail.includes("（" + price + " "));
    assert.ok(detail.includes("Legacy 核对 " + evidence.checkedAt));
    for (const server of ["revival", "rising"]) {
      assert.equal(checkedGrade(craft, server, row), null);
      const other = await view(renderCraftView, server, query);
      assert.ok(other.includes(`<td class="num">${row.cost}<`));
      assert.doesNotMatch(other, /Legacy 核对/);
    }
  }
});
