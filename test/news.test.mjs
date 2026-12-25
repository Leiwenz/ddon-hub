import assert from "node:assert/strict";
import test from "node:test";
import { collectNews, parseRevivalCard, revivalPage, REVIVAL_HOME } from "../src/news-parser.mjs";
import { fetchRevivalEvents } from "../scripts/lib/sources.mjs";
import { withNewsFallback } from "../web/js/news-feed.js";
import worker from "../worker/index.js";

const home = `
  <a class="card news-feature" href="/news-s31-patch.html"><h3>English title</h3><p>English summary</p></a>
  <a href="news-winter.html" class="news-feature"><h3>Winter</h3></a>
  <script src="news/s31/patch/card.js?v=2"></script>
  <script src="news/s31/patch/card.js?v=2"></script>
  <script src="news/winter/card.js"></script>
  <script src="news/other/card.js"></script>
  <script src="news/second/card.js"></script>
`;
const legacy = `
  <a href="#news">2026-12-25 News</a>
  <a class="news-clipping" href="/news/today"><h3 class="news-headline">Structured &amp; dated</h3>
    <p class="news-body">Not part of the headline.</p><time datetime="2026-12-24"></time></a>
  <a href="/news/today">2026-12-24 Duplicate text that should not replace a structured card</a>
  <a href="/news/other">17/12/2026 Generic story</a>
`;
const patchCard = `const entry = { CARD : ${JSON.stringify({
  zh: { title: "更新 {内容}", text: '奖励 "}"', tag: "更新" }, en: { title: "Patch" },
})}, START: new Date("2026-12-25T00:00:00Z"), END: new Date('2026-12-26T12:00:00Z') };`;
const getText = async url => {
  if (url === REVIVAL_HOME) return home;
  if (url === "https://legacyddon.com/") return legacy;
  if (url.endsWith("s31/patch/card.js?v=2")) return patchCard;
  if (url.endsWith("other/card.js")) return 'CARD: {"en":{"title":"Other"}}';
  if (url.endsWith("second/card.js")) return 'CARD: {"en":{"title":"Second"}}';
  if (url.endsWith("winter/card.js")) return 'CARD: {invalid}';
  throw new Error("optional source offline");
};

test("versioned Revival scripts, nested slugs, escaped braces and time windows are shared with quest sync", async t => {
  const { scripts } = revivalPage(home);
  assert.equal(scripts.length, 4);
  const [patch] = scripts;
  assert.equal(patch.id, "s31/patch");
  assert.equal(patch.url, REVIVAL_HOME + "news-s31-patch.html");
  const parsed = parseRevivalCard(patchCard, patch);
  assert.equal(parsed.title, "更新 {内容}");
  assert.equal(parsed.summary, '奖励 "}"');
  assert.equal(parsed.start, "2026-12-25T00:00:00Z");
  assert.equal(parsed.end, "2026-12-26T12:00:00Z");
  assert.equal(parseRevivalCard("CARD: {", patch), null);
  t.mock.method(globalThis, "fetch", async url => new Response(await getText(url)));
  const synced = await fetchRevivalEvents((_, opts) => opts);
  assert.deepEqual(synced[0], parsed);
  assert.equal(synced.length, 3);
});

test("snapshot and Worker agree on dates, fallback titles and distinct script-only cards", async t => {
  const result = await collectNews(getText);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.entries.map(e => e.title),
    ["更新 {内容}", "Structured & dated", "Generic story", "Winter", "Other", "Second"]);
  assert.equal(result.entries[2].date, "2026-12-17");
  assert.equal(result.entries[1].summary, "Not part of the headline.");
  t.mock.method(globalThis, "fetch", async url => new Response(await getText(url)));
  const res = await worker.fetch(new Request("https://example.test/api/news"));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).entries, result.entries);
});

test("failed or empty feeds retain only that source's old entries with their original timestamp", async t => {
  const snapshot = await collectNews(getText);
  snapshot.fetchedAt = "2026-12-01T00:00:00Z";
  const latest = await collectNews(async url => url === REVIVAL_HOME ? "" : '<a href="/news/item">December 26, 2026 New story</a>');
  assert.equal(latest.errors.length, 1);
  const merged = withNewsFallback(latest, withNewsFallback(latest, snapshot));
  assert.equal(merged.entries[0].title, "New story");
  assert.equal(merged.entries[0].cachedAt, undefined);
  assert.equal(merged.entries.filter(e => e.source === "legacy").length, 1);
  assert.ok(merged.entries.slice(1).every(e => e.cachedAt === snapshot.fetchedAt));
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  const res = await worker.fetch(new Request("https://example.test/api/news"));
  assert.equal(res.status, 502);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal((await res.json()).errors.length, 2);
});
