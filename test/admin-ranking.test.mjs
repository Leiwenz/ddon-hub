import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { rankContent, renderAdminView } from "../web/js/admin-view.js";

function fixture() {
  return {
    today: { date: "2027-01-03" },
    generatedAt: "2027-01-03T00:01:00Z",
    content: {
      since: "2026-12-10T00:00:00Z",
      total: { home: 60, "revival/hub": 22, "legacy/map": 10, "revival/map": 3,
        "revival/skills": 8, skills: 5, "rising/quests": 2 },
      days: {
        "2027-01-03": { home: 10, "revival/hub": 4, "revival/skills": 3, "legacy/map": 1 },
        "2026-12-28": { "revival/map": 2 },
        "2026-12-27": { "legacy/map": 3 },
        "2026-12-21": { "rising/quests": 1 },
        "2026-12-20": { "legacy/map": 6 },
      },
    },
  };
}

test("content ranks combine servers, handle ties and keep entrances and unscoped views separate", () => {
  const stats = fixture();
  assert.deepEqual(rankContent(stats), { total: 28, rows: [
    { route: "map", pv: 13, rank: 1 },
    { route: "skills", pv: 13, rank: 1 },
    { route: "quests", pv: 2, rank: 3 },
  ] });
  assert.equal(rankContent(stats, { includeEntry: true }).total, 110);
  assert.equal(rankContent(stats, { server: "revival" }).total, 11);
  const revival = rankContent(stats, { server: "revival", includeEntry: true });
  assert.equal(revival.total, 33);
  assert.equal(revival.rows[0].route, "hub");
  assert.deepEqual(rankContent({ today: stats.today }), { total: 0, rows: [] });
});

test("UTC ranges include today and skip missing dates, even across years", () => {
  const stats = fixture();
  assert.equal(rankContent(stats, { days: 1 }).total, 4);
  assert.equal(rankContent(stats, { days: 7 }).total, 6);
  assert.equal(rankContent(stats, { days: 14 }).total, 10);
  assert.equal(rankContent(stats, { days: 7, server: "rising" }).total, 0);
  stats.today.date = "2027-01-04";
  assert.equal(rankContent(stats, { days: 1 }).total, 0);
  assert.equal(rankContent(stats, { days: 7 }).total, 4);
});

test("admin filters recalculate shares locally and survive a dashboard refresh", async t => {
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: () => "test-key" } });
  t.after(() => oldStorage ? Object.defineProperty(globalThis, "sessionStorage", oldStorage) : delete globalThis.sessionStorage);
  const stats = fixture();
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(stats));
  const controller = new AbortController();
  t.after(() => controller.abort());
  const control = () => ({
    addEventListener(type, fn) { this[type] = fn; },
    setAttribute(name, value) { this[name] = value; },
  });
  const nodes = new Map();
  const root = {
    isConnected: true,
    set innerHTML(html) {
      this.markup = html;
      nodes.clear();
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) nodes.set("#" + id, control());
      this.periods = [...html.matchAll(/data-rank-days="(\d+)"/g)].map(([, rankDays]) =>
        ({ ...control(), dataset: { rankDays } }));
    },
    querySelector: key => nodes.get(key),
    querySelectorAll(key) { return key === "[data-rank-days]" ? this.periods : []; },
  };
  renderAdminView(root, {}, controller.signal);
  await flush();
  assert.equal((root.markup.match(/class="leader"/g) || []).length, 2);
  assert.match(root.markup, /内容浏览排行/);
  const results = nodes.get("#adminRankResults");
  root.periods.find(p => p.dataset.rankDays === "1").click();
  assert.match(results.innerHTML, /职业技能表[\s\S]+75\.0%[\s\S]+互动地图/);
  nodes.get("#adminRankServer").change({ target: { value: "rising" } });
  assert.match(results.innerHTML, /暂无内容浏览记录/);
  nodes.get("#adminRankServer").change({ target: { value: "revival" } });
  assert.match(results.innerHTML, /100\.0%/);
  nodes.get("#adminRankEntry").change({ target: { checked: true } });
  assert.match(results.innerHTML, /服务器总览[\s\S]+57\.1%/);
  assert.equal(fetch.mock.callCount(), 1);
  stats.content.days["2027-01-03"]["revival/skills"] = 6;
  await nodes.get("#adminRefreshBtn").click();
  assert.match(root.markup, /data-rank-days="1" aria-pressed="true"/);
  assert.match(root.markup, /value="revival" selected/);
  assert.match(root.markup, /id="adminRankEntry" checked/);
  assert.match(root.markup, /职业技能表[\s\S]+60\.0%[\s\S]+服务器总览/);
  assert.equal(fetch.mock.callCount(), 2);
});
