import fs from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { packedNames, readSnapshot, packSnapshots, exportSnapshots } from "../build/snapshots.js";

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "hub-snapshots-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("an independent export reconstructs the same deployed data without any local source cache", t => {
  const out = scratch(t);
  exportSnapshots(out);
  exportSnapshots(out);
  const load = name => JSON.parse(readFileSync(join(out, name + ".json")));
  const deployed = name => readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url));
  for (const name of ["craft", "builder", "map-meta", "equipment", "quests"]) {
    assert.deepEqual(readFileSync(join(out, name + ".json")), deployed(name));
  }
  const index = load("index");
  const spawns = load("map-spawns");
  const sources = load("item-sources");
  for (const server of ["revival", "rising", "legacy"]) {
    const { variants, gather } = spawns.servers[server];
    const projected = { server: index.servers[server], itemSources: sources.servers[server],
      mapSpawns: variants, mapGather: gather };
    assert.ok(deployed("server-" + server).equals(Buffer.from(JSON.stringify(projected))), server);
  }
  const meta = JSON.parse(deployed("meta"));
  for (const key of ["capturedAt", "defaultServer", "charMap", "terms", "monsters", "stages", "itemNames"]) {
    assert.deepEqual(meta[key], index[key], key);
  }
  assert.deepEqual(load("coords"), JSON.parse(readSnapshot("coords.json")));
  assert.equal(readdirSync(out).length, 9);
});

test("lossless packing, validation before publishing and no overwrite of unrelated local edits", t => {
  const dir = scratch(t);
  const expected = new Map();
  for (const name of [...packedNames, "coords.json", "map-meta.json"]) {
    const data = Buffer.from(JSON.stringify({ name, utf8: "漢字🙂", rows: [0, null, "01", false] }) + "\n");
    expected.set(name, data);
    writeFileSync(join(dir, name), data);
  }
  const first = packedNames[0];
  const last = packedNames.at(-1);
  writeFileSync(join(dir, last), "{");
  assert.throws(() => packSnapshots(dir));
  assert.equal(existsSync(join(dir, first + ".br")), false);
  writeFileSync(join(dir, last), expected.get(last));
  packSnapshots(dir);
  for (const [name, data] of expected) assert.deepEqual(readSnapshot(name, dir), data);
  writeFileSync(join(dir, last), "local edit");
  assert.throws(() => exportSnapshots(dir, dir), /different/);
  assert.equal(readFileSync(join(dir, last), "utf8"), "local edit");
  writeFileSync(join(dir, first + ".br"), new Uint8Array([1, 2]));
  assert.throws(() => readSnapshot(first, dir));
  assert.throws(() => readSnapshot("../package.json", dir));
});

test("a failed stage or rename restores both raw and packed generations, including missing files", t => {
  const names = [...packedNames, "coords.json", "map-meta.json"];
  const batch = v => Object.fromEntries(names.map(name => [name, { name, v }]));
  const dir = scratch(t);
  packSnapshots(dir, batch(1));
  const absent = join(dir, packedNames[0]);
  rmSync(absent);
  const baseline = () => readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name))]);
  const original = baseline();
  for (const [method, counts] of [["writeFileSync", [1, 16]], ["renameSync", [1, 2, 8, 15, 16]]]) {
    const real = fs[method];
    for (const failAt of counts) {
      let call = 0;
      const patched = t.mock.method(fs, method, (...args) => {
        if (++call === failAt) throw Error("simulated interruption");
        return real(...args);
      });
      try {
        assert.throws(() => packSnapshots(dir, batch(2)), /simulated interruption/);
      } finally {
        patched.mock.restore();
      }
      assert.deepEqual(baseline(), original);
      assert.equal(existsSync(absent), false);
    }
  }
  packSnapshots(dir, batch(3));
  for (const name of names) {
    const bytes = Buffer.from(JSON.stringify({ name, v: 3 }));
    assert.deepEqual(readSnapshot(name, dir), bytes);
    assert.deepEqual(readFileSync(join(dir, name)), bytes);
  }
  assert.equal(readdirSync(dir).length, 16);
});

test("a raw file above the decoder limit cannot replace a valid generation", t => {
  const dir = scratch(t);
  const name = packedNames[0];
  const file = join(dir, name);
  writeFileSync(file, Buffer.alloc(32 * 1024 * 1024 + 1, 32));
  assert.throws(() => packSnapshots(dir), /32 MiB/);
  assert.equal(existsSync(file + ".br"), false);
});
