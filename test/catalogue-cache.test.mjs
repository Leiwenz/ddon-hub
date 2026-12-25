import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchHits } from "../web/js/hub.js";
import { equipmentDropSpots } from "../web/js/weapons-view.js";
import * as store from "../web/js/store.js";

test("snapshot indexes use identity and argument order, evict LRU, and skip failed constructors", t => {
  t.after(store.clearDataCache);
  const objects = [{ v: 1 }, { v: 1 }, { v: 2 }];
  let count = 0;
  const make = store.snapshotIndex((...args) => {
    if (args.includes("fail")) throw Error("fixture");
    return { id: count++, args };
  }, 2);
  const reference = [];
  for (let n = 0; n < 500; n++) {
    if (n % 37 === 0) {
      store.clearDataCache();
      reference.length = 0;
    }
    if (n % 13 === 0) assert.throws(() => make("fail"));
    const key = [objects[Math.floor(n / 7) % objects.length], (n % 7) % 2 ? "br" : "all"];
    const found = reference.findIndex(row => row.args.every((x, i) => key[i] === x));
    const expected = found === -1 ? count : reference.splice(found, 1)[0].id;
    const actual = make(...key);
    assert.equal(actual.id, expected);
    reference.unshift(actual);
    reference.length = Math.min(2, reference.length);
  }
  assert.notEqual(make(objects[0], objects[1]), make(objects[1], objects[0]));
  assert.notEqual(make(objects[0]), make(objects[0], undefined));
});

test("compiled folding equals scalar NFKC substitution, including metacharacters and astral code points", async t => {
  t.after(store.clearDataCache);
  const meta = JSON.parse(readFileSync(new URL("../dist/site/data/meta.json", import.meta.url)));
  const extra = { "😀": "⭐", "]": "$&", "[": "\\", "^": "$1", "-": "", "x": "z", "z": "YX", " ": " " };
  const map = { ...meta.charMap, ...extra };
  t.mock.method(globalThis, "fetch", async () => Response.json({ charMap: map }));
  const loaded = await store.loadMeta();
  const corpus = [null, "", "黒霊獣呪徳実戦剣恵悪竜", "Ａ１か\u3099각", "a😀[]^-$ xz", "\udfff",
    Object.keys(map).join(""), Object.values(map).join(""), ...Object.values(meta.itemNames).map(x => x.zh)];
  for (const text of corpus) {
    assert.equal(store.foldText(text, loaded.charMap), store.foldText(text, map), text);
  }
  // A caller-owned mutable map must not retain an obsolete matcher.
  const mutable = { a: "b" };
  store.foldText("a", mutable);
  mutable.b = "c";
  assert.equal(store.foldText("aBbc", mutable), "bbcc");
});

test("bounded search preserves the stable order for all 3^7 classes of hits and all cutoffs", () => {
  for (let code = 0; code < 3 ** 7; code++) {
    const rows = Array.from({ length: 7 }, (_, i) => {
      const kind = Math.floor(code / 3 ** i) % 3;
      return { i, hay: ["none", "a1", "1"][kind] };
    });
    const exact = row => row.hay === "1";
    const sorted = rows.filter(r => r.hay.includes("1")).sort((a, b) => exact(b) - exact(a));
    for (let n = 1; n <= 8; n++) {
      assert.deepEqual(searchHits(rows, "1", n, exact), sorted.slice(0, n));
    }
  }
});

test("equipment drop links choose the first maximum in source order for every mapped tier and server", async t => {
  store.clearDataCache();
  t.after(store.clearDataCache);
  t.mock.method(globalThis, "fetch", async url => new Response(readFileSync(new URL("../dist/site/" + url, import.meta.url))));
  const equipment = await store.loadEquipment();
  const map = await store.loadMapMeta();
  for (const sk of ["legacy", "revival", "rising"]) {
    const { server } = await store.loadServerPack(sk);
    const actual = equipmentDropSpots(server, equipment, map);
    const expected = new Map();
    for (const [variant, data] of Object.entries(server.variants)) {
      for (const [monster, stage, lv, , , , ids] of data.spots) {
        if (!map.stageToBlock[stage]) continue;
        for (const id of ids || []) {
          for (const [item, , , raw] of data.drops[id]?.items || []) {
            if (!equipment.byId.has(String(item))) continue;
            const key = [variant, monster, item].join("|");
            const candidate = { variant, stage, lv, chance: Number(raw || 0) };
            if (!expected.has(key)) expected.set(key, []);
            expected.get(key).push(candidate);
          }
        }
      }
    }
    assert.equal(actual.size, expected.size);
    for (const [key, choices] of expected) {
      assert.deepEqual(actual.get(key), choices.sort((a, b) => b.chance - a.chance)[0], sk + " " + key);
    }
  }
});
