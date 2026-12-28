import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import worker, { EntryViews } from "../worker/index.js";
import { skillEntryId } from "../web/js/skills-view.js";
import { entryCategories, gradeEntryId, questEntryId, recipeEntryId } from "../web/js/entry-keys.js";
import { recipeIndex } from "../web/js/recipes.js";
import { sections } from "../web/js/routes.js";

const read = path => JSON.parse(readFileSync(new URL("../dist/site/" + path, import.meta.url)));
const labels = read("assets/entry-labels.json");
const base = "https://example.test/api/";
const admin = (env, query = "", key = "test") => worker.fetch(new Request(base + "admin/stats?entries=1&" + query,
  { headers: { "x-admin-key": key } }), env);
async function ping(env, route, entry, server = "revival", isNav = false) {
  const request = new Request(base + "metrics/ping", {
    method: "POST", body: JSON.stringify({ route, server, entry, sid: "test-user", isNav, q: "private" }),
  });
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
}

test("the entry allowlist matches the current catalogues, including skill forms and jobs", () => {
  const meta = read("data/meta.json");
  for (const [id, row] of Object.entries(meta.monsters)) assert.equal(labels.enemies[id], row.zh || row.ja || row.en || id);
  for (const server of Object.keys(meta.servers)) {
    const pack = read("data/server-" + server + ".json");
    for (const id of Object.keys(pack.itemSources.items)) assert.ok(labels.materials[id], id);
  }
  for (const job of read("data/skills.json").jobs) for (const row of job.summaryRows) {
    assert.deepEqual(labels.skills[skillEntryId(job, row)], [job.zh, row.zh || row.ja]);
  }
});

test("all modules have a leaderboard, and gear, region-specific quests and alternative recipes stay distinct", () => {
  for (const key of Object.keys(sections)) assert.ok(entryCategories[key]);
  const equipment = read("data/equipment.json");
  for (const item of equipment.items) {
    const category = item.kind === "weapon" ? "weapons" :
      ["accessory", "jewelry"].includes(item.slot) ? "accessories" : "armors";
    assert.ok(labels[category][item.id], item.id);
    assert.equal(["weapons", "armors", "accessories"].filter(k => labels[k][item.id]).length, 1);
  }
  assert.equal(labels.serverOnly["weapons/25778"], "revival");
  const { quests } = read("data/quests.json");
  const keys = new Set(quests.map(questEntryId));
  assert.equal(keys.size, quests.length);
  for (const key of keys) assert.ok(labels.quests[key], key);
  const craft = read("data/craft.json");
  const ids = new Set();
  for (const server of ["revival", "legacy"]) {
    const { legacy, products } = recipeIndex(craft, server);
    for (const rows of products.values()) rows.forEach((row, i) => {
      const key = recipeEntryId(row, rows, legacy);
      assert.equal(labels.craft[key], rows.length > 1 ? i + 1 : 0);
      assert.ok(!ids.has(key), key);
      ids.add(key);
    });
  }
  assert.equal(ids.size, craft.craft.length + craft.legacyCraft.length);
  for (const row of craft.gradeup) assert.ok(labels.gradeup[gradeEntryId(row)]);
});

test("invalid entries are ignored, valid events pass only the catalogue identity and readings require admin", async () => {
  const sent = [];
  const env = { ADMIN_KEY: "test", ENTRY_VIEWS: { getByName: () => ({
    fetch: async (url, { body }) => { sent.push(JSON.parse(body)); return new Response(null, { status: 204 }); },
  }) } };
  assert.equal((await admin(env, "", "")).status, 403);
  assert.equal((await admin(env, "", "wrong")).status, 403);
  for (const q of ["days=2", "server=other"]) assert.equal((await admin(env, q)).status, 400);
  assert.equal((await admin({ ADMIN_KEY: "test" })).status, 503);
  for (const bad of ["", "constructor", "__proto__", "34?q=name", 34, "99999999"]) await ping(env, "materials", bad);
  await ping(env, "materials", "34", "other");
  await ping(env, "map", "34");
  await ping(env, "skills", "hunter:private");
  await ping(env, "materials", "34", "revival", true);
  await ping(env, "materials", "34");
  assert.deepEqual(sent, [{ route: "materials", server: "revival", entry: "34" }]);
});

// Node 20 has no built-in SQLite. The production SQL also runs in CI on Node 22.
const sqlite = await import("node:sqlite").catch(() => null);
test("independent top tens aggregate before limiting, refresh on writes and roll over at UTC midnight",
  { skip: !sqlite }, async t => {
    const db = new sqlite.DatabaseSync(":memory:");
    t.after(() => db.close());
    const sql = { exec(statement, ...args) {
      const rows = db.prepare(statement).all(...args);
      return { toArray: () => rows };
    } };
    const start = Date.parse("2026-12-25T23:59:59Z");
    let now = start;
    t.mock.method(Date, "now", () => now);
    const create = () => new EntryViews({ storage: { sql } });
    let counter = create();
    const env = { ADMIN_KEY: "test", ENTRY_VIEWS: { getByName: () => ({
      fetch: (url, options) => counter.fetch(new Request(url, options)),
    }) } };
    const stats = async query => {
      const res = await admin(env, query);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("cache-control"), "no-store");
      return res.json();
    };
    assert.equal((await stats()).since, null);
    for (let i = 0; i < 12; i++) await ping(env, "enemies", "0x010100");
    for (const id of Object.keys(labels.materials).slice(0, 15)) await ping(env, "materials", id);
    for (const id of Object.keys(labels.skills).slice(0, 15)) await ping(env, "skills", id);
    const first = await stats();
    assert.equal(first.since, new Date(start).toISOString());
    assert.equal(first.rankings.materials.length, 10);
    assert.equal(first.rankings.skills.length, 10);
    assert.equal(first.rankings.enemies[0].views, 12);
    assert.ok(first.rankings.skills[0].job);
    await ping(env, "materials", "34", "legacy");
    assert.equal((await stats()).rankings.materials[0].views, 2);
    assert.equal((await stats("server=legacy")).rankings.materials[0].views, 1);
    const firstId = category => Object.keys(labels[category]).find(key => !labels.serverOnly[category + "/" + key]);
    await ping(env, "armors", firstId("accessories"));
    await ping(env, "armors", firstId("armors"));
    await ping(env, "weapons", "25778");
    await ping(env, "weapons", "25778", "rising");
    await ping(env, "quests", firstId("quests"));
    await ping(env, "map", "field000_void:4697");
    await ping(env, "map", "field000_void:4697", "legacy");
    await ping(env, "craft", "62>1674");
    const recipes = Object.keys(labels.craft).filter(key => key.startsWith("r:358:"));
    for (const key of recipes) await ping(env, "craft", key);
    await ping(env, "craft", recipes[1], "rising");
    await ping(env, "craft", recipes[1], "legacy");
    const { rankings } = await stats();
    assert.equal(rankings.accessories[0].id, firstId("accessories"));
    assert.equal(rankings.armors[0].id, firstId("armors"));
    assert.equal(rankings.weapons[0].views, 1);
    assert.equal(rankings.map[0].views, 1);
    assert.equal(rankings.map[0].name, "虛空雷斯塔尼亞");
    assert.equal(rankings.quests[0].name, labels.quests[firstId("quests")][0]);
    assert.equal(rankings.gradeup[0].detail, "#62 → #1674");
    assert.deepEqual(rankings.craft.map(r => r.views), [2, 1]);
    assert.match(rankings.craft[0].detail, /配方 2/);
    assert.match((await stats("server=rising")).rankings.craft[0].detail, /Revival 参考/);
    assert.deepEqual((await stats("server=legacy")).rankings.craft, []);
    now += 1000;
    assert.deepEqual((await stats("days=1")).rankings.enemies, []);
    await ping(env, "enemies", "0x010100", "rising");
    assert.equal((await stats("days=7")).rankings.enemies[0].views, 13);
    now += 6 * 86400000;
    assert.equal((await stats("days=7")).rankings.enemies[0].views, 1);
    now += 7 * 86400000;
    counter = create();
    assert.equal((await stats("days=14")).rankings.enemies[0].views, 1);
    assert.equal((await stats()).rankings.enemies[0].views, 13);
    assert.equal((await stats()).since, first.since);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entry_views WHERE day > 0").get().n, 1);
  });
