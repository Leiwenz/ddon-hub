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

async function mountDashboard(t, fetchStats) {
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: { getItem: () => "test-key" } });
  t.after(() => oldStorage ? Object.defineProperty(globalThis, "sessionStorage", oldStorage) : delete globalThis.sessionStorage);
  const fetch = t.mock.method(globalThis, "fetch", fetchStats);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const control = () => ({
    addEventListener(type, fn) { this[type] = fn; },
    setAttribute(name, value) { this[name] = value; },
    classList: { toggle(name, value) { this[name] = value; } },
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
  return { root, nodes, fetch };
}

test("admin filters recalculate shares locally and survive a dashboard refresh", async t => {
  const stats = fixture();
  const { root, nodes, fetch } = await mountDashboard(t, async () => Response.json(stats));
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

test("entry charts show names, jobs and ties, isolate failures and ignore delayed server changes", async t => {
  let release;
  const queries = [];
  const { root, nodes } = await mountDashboard(t, async (url, options) => {
    if (url === "/api/admin/stats") return Response.json({ ...fixture(), entryRanking: true });
    assert.equal(options.headers["x-admin-key"], "test-key");
    const params = new URL(url, "https://example.test").searchParams;
    const server = params.get("server");
    queries.push([params.get("days"), server]);
    if (server === "legacy") return new Response("", { status: 503 });
    if (server === "rising") await new Promise(resolve => { release = resolve; });
    return Response.json({ since: "2026-12-28T12:00:00Z", rankings: {
      enemies: [{ id: "0x010100", name: server + "哥布林", views: 9 }, { id: "0x010101", name: "<另一个>", views: 9 }],
      materials: [], skills: [{ id: "fighter:一閃突き", name: "瞬光突刺", job: "戰士", views: 3 }],
    } });
  });
  const chart = nodes.get("#adminEntryResults");
  assert.match(root.markup, /id="adminLeadersOnly" checked/);
  assert.match(chart.innerHTML, /武器[\s\S]+防具[\s\S]+首饰[\s\S]+任务[\s\S]+合成配方[\s\S]+强化配方/);
  nodes.get("#adminLeadersOnly").change({ target: { checked: false } });
  assert.equal(chart.classList.leadersOnly, false);
  assert.match(chart.innerHTML, /哥布林[\s\S]+0x010100/);
  assert.match(chart.innerHTML, /&lt;另一个&gt;/);
  assert.equal((chart.innerHTML.match(/class="leader"/g) || []).length, 3);
  assert.match(chart.innerHTML, /暂无查看记录/);
  assert.match(chart.innerHTML, /瞬光突刺[\s\S]+戰士/);
  const select = value => nodes.get("#adminRankServer").change({ target: { value } });
  root.periods.find(p => p.dataset.rankDays === "7").click();
  select("rising");
  select("revival");
  await flush();
  release();
  await flush();
  assert.match(chart.innerHTML, /revival哥布林/);
  assert.deepEqual(queries, [["0", ""], ["7", ""], ["7", "rising"], ["7", "revival"]]);
  select("legacy");
  await flush();
  assert.match(chart.innerHTML, /暂时无法读取/);
  assert.match(nodes.get("#adminRankResults").innerHTML, /互动地图/);
});
