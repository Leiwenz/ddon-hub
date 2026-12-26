import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { fetchJson, fetchRisingChannels, fetchTranslations, RISING_BASE, TRANSLATION_SOURCES } from "../scripts/lib/sources.mjs";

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

function archive(entries, prefix = "workbench/tools/supplement_data/") {
  const parts = [];
  for (const [path, text] of Object.entries(entries)) {
    const bytes = Buffer.from(text);
    const header = Buffer.alloc(512);
    header.write(prefix + path);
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

function risingFiles(prefix) {
  const files = {};
  for (const folder of ["Normal Channels", "Channel 4"]) {
    const label = prefix + folder;
    files[folder + "/EnemySpawn.json"] = JSON.stringify({ enemies: [label], dropsTables: [] });
    files[folder + "/Shop.json"] = JSON.stringify([label]);
    files[folder + "/SpecialShops.json"] = JSON.stringify({ shops: [label] });
    files[folder + "/GatheringItem.csv"] = "#StageId,LayerNo,GroupId,ItemId\n" + label;
  }
  return files;
}

function checkVariants(result, prefix) {
  for (const [key, dir] of [["normal", "Normal Channels"], ["channel4", "Channel 4"]]) {
    const entry = result[key];
    assert.deepEqual(entry.spawn.enemies, [prefix + dir]);
    assert.deepEqual(entry.shops, [prefix + dir]);
    assert.deepEqual(entry.spec.shops, [prefix + dir]);
    assert.ok(entry.gather.endsWith(prefix + dir));
  }
}

test("Rising loads both distinct channel folders from a single revision", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => new Response(archive(risingFiles("archive"), "map-main/")));
  checkVariants(await fetchRisingChannels(opts), "archive");
  assert.equal(mock.mock.callCount(), 1);
});

test("an incomplete archive falls back to both complete Raw folders with no cross-channel mixing", async t => {
  t.mock.method(console, "warn", () => {});
  const partial = risingFiles("partial");
  delete partial["Channel 4/Shop.json"];
  const raw = risingFiles("raw");
  const mock = t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("codeload.github.com")) return new Response(archive(partial, "map-main/"));
    assert.ok(url.startsWith(RISING_BASE));
    const path = decodeURIComponent(url.slice(RISING_BASE.length));
    assert.ok(Object.hasOwn(raw, path), path);
    return new Response(raw[path]);
  });
  checkVariants(await fetchRisingChannels(opts), "raw");
  assert.equal(mock.mock.callCount(), 9);
});

test("a failed GitHub Raw file is retried via Contents on the same encoded path and branch", async t => {
  const raw = RISING_BASE + "Normal%20Channels/Shop.json";
  const endpoint = "https://api.github.com/repos/edelarrow/map-spawns/contents/Normal%20Channels/Shop.json?ref=main";
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === raw) return new Response("Unavailable", { status: 503 });
    assert.equal(url, endpoint);
    assert.equal(init.headers.accept, "application/vnd.github.raw+json");
    assert.equal(init.headers["x-custom"], undefined);
    return new Response('[{"ShopId":42}]');
  });
  const options = { retries: 1, headers: { "x-custom": "raw-only" } };
  assert.deepEqual(await fetchJson(raw, options), [{ ShopId: 42 }]);
  assert.equal(mock.mock.callCount(), 2);
});

test("the coordinate fallback cannot switch away from the indexed Git revision", async t => {
  const ref = "b".repeat(40);
  const path = "resources/enemyPositions/100.json";
  const url = `https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/${ref}/${path}`;
  t.mock.method(globalThis, "fetch", async target => {
    if (target === url) return new Response("Unavailable", { status: 503 });
    assert.equal(target, `https://api.github.com/repos/edelarrow/ddo-map-viewer-normal-channels/contents/${path}?ref=${ref}`);
    return Response.json({ group: 12 });
  });
  assert.deepEqual(await fetchJson(url, { retries: 1 }), { group: 12 });
});

test("a missing file or a non-GitHub service cannot silently fall back to unrelated input", async t => {
  const mock = t.mock.method(globalThis, "fetch", async url => new Response("unavailable", {
    status: url.startsWith(RISING_BASE) ? 404 : 503,
  }));
  await assert.rejects(fetchJson(RISING_BASE + "missing.json", { retries: 1 }), /HTTP 404/);
  await assert.rejects(fetchJson("https://example.test/test.json", { retries: 1 }), /HTTP 503/);
  assert.equal(mock.mock.callCount(), 2);
});
