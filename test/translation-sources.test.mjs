import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { fetchTranslations, TRANSLATION_SOURCES } from "../scripts/lib/sources.mjs";

const csv = "#Index,Key,MsgJp,MsgEn,GmdPath,ArcPath,ArcName,ReadIndex\n";
const opts = (name, config) => ({ ...config, retries: 1 });
const files = {
  "batch_e_server_archives.json": '[{"quest":42}]',
  "batch_a.json": '[{"item":43}]',
  "batch_z_audit.json": '{"summary":true}',
  "fonts/simplified_alias_map.json": '{"aliases":[{"target":"黒","alias":"黑"}]}',
  "glossary.md": "# 11 職業",
  "gmd_supplement.csv": "\uFEFF" + csv,
};

function archive(entries) {
  const parts = [];
  for (const [path, text] of Object.entries(entries)) {
    const bytes = Buffer.from(text);
    const header = Buffer.alloc(512);
    header.write("workbench/tools/supplement_data/" + path);
    header.write(bytes.length.toString(8).padStart(11, "0"), 124);
    header.write("0", 156);
    parts.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
}

test("one archive supplies the entire workbench at one revision without extra raw requests", async t => {
  const mock = t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("codeload.github.com")) return new Response(archive(files));
    if ([TRANSLATION_SOURCES.english, TRANSLATION_SOURCES.chinese].includes(url)) return new Response(csv);
    throw new Error("unexpected extra request");
  });
  const result = await fetchTranslations(opts);
  assert.equal(mock.mock.callCount(), 3);
  assert.equal(result.complete, true);
  assert.equal(result.supplement, csv);
  assert.deepEqual(result.batches, [[{ item: 43 }], [{ quest: 42 }]]);
  assert.deepEqual(result.serverArchives, [{ quest: 42 }]);
  assert.equal(result.aliases.aliases[0].target, "黒");
});

test("incomplete archives use Raw only for missing or invalid files", async t => {
  const mock = t.mock.method(globalThis, "fetch", async url => url.includes("codeload.github.com") ?
    new Response(archive({ ...files, "gmd_supplement.csv": "<html>oops</html>" })) : new Response(csv));
  const result = await fetchTranslations(opts);
  assert.equal(mock.mock.callCount(), 4);
  assert.equal(mock.mock.calls.at(-1).arguments[0], TRANSLATION_SOURCES.supplement);
  assert.equal(result.complete, true);
  assert.equal(result.supplement, csv);
});

test("when the archive cannot supply batches, the sync can use the checked-in snapshots", async t => {
  t.mock.method(console, "warn", () => {});
  const mock = t.mock.method(globalThis, "fetch", async url => url.includes("codeload.github.com") ?
    new Response("offline", { status: 503 }) : new Response(csv));
  const result = await fetchTranslations(opts);
  assert.equal(mock.mock.callCount(), 3);
  assert.equal(result.complete, false);
  assert.deepEqual(result.batches, []);
});
