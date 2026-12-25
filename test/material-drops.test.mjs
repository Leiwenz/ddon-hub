import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderMaterialsView } from "../web/js/materials-view.js";
import { clearDataCache } from "../web/js/store.js";

const snapshot = name => JSON.parse(readFileSync(new URL("../dist/site/data/" + name + ".json", import.meta.url)));

test("material details retain each real quantity, rate and table when linking to the map", async t => {
  t.after(clearDataCache);
  const drops = {
    94: { items: [["7790", 1, 20, 0.8]] },
    99: { items: [["7790", 1, 70, 0.7]] },
    104: { items: [["7790", 1, 20, 0.8]] },
    120: { items: [["7790", 0, 3, 0.5], ["7790", 2, 6, 0.5]] },
  };
  const normal = { drops, spots: [["monster", 1, 5, 0, 2, 0, [94, 99, 104, 120, 94]]] };
  const pack = { server: { variants: { normal } } };
  t.mock.method(globalThis, "fetch", async url => Response.json(
    url.includes("server-") ? pack : url.includes("equipment") ? { items: [] } : { craft: [], gradeup: [] }
  ));
  const nodes = new Map();
  const root = { isConnected: true, querySelector(sel) {
    if (!nodes.has(sel)) nodes.set(sel, { addEventListener() {}, querySelector() { return null; } });
    return nodes.get(sel);
  } };
  const meta = { servers: { revival: { label: "Revival", variants: { normal: { label: "普通" } } } } };
  await renderMaterialsView(root, meta, "revival", new URLSearchParams("open=7790&variant=normal"), assert.fail);
  const html = nodes.get("#matTbody").innerHTML;
  assert.doesNotMatch(html, /80%<\/b> ×1-70/);
  const chips = [...html.matchAll(/<b>([\d.]+%)<\/b> ×(\d+-\d+)\s*<a class="mapBtn" href="([^"]+)"/g)];
  const result = chips.map(([, rate, qty, url]) => {
    const params = new URLSearchParams(url.replaceAll("&amp;", "&").split("?")[1]);
    assert.equal(params.get("enemy"), "monster");
    assert.equal(params.get("lv"), "5");
    assert.equal(params.get("stage"), "1");
    assert.equal(params.get("variant"), "normal");
    assert.equal(params.get("dropItem"), "7790");
    return [rate, qty, params.get("dropTable")];
  });
  assert.deepEqual(result, [
    ["80%", "1-20", "94,104"], ["70%", "1-70", "99"],
    ["50%", "0-3", "120"], ["50%", "2-6", "120"],
  ]);
});

test("every material drop in every server variant round-trips to its exact source rows", async () => {
  const { buildMaterialDrops } = await import("../web/js/material-drops.js");
  for (const name of ["revival", "rising", "legacy"]) {
    const { server } = snapshot("server-" + name);
    const order = Object.keys(server.variants);
    const expected = new Set();
    for (const [vk, { spots, drops }] of Object.entries(server.variants)) {
      for (const [monster, stage, level, , , , tables] of spots) {
        for (const id of tables || []) {
          for (const [item, min, max, chance] of drops[id]?.items || []) {
            expected.add([item, monster, vk, stage, level, chance, min, max, id].join("|"));
          }
        }
      }
    }
    const index = buildMaterialDrops(server, order, "all", server.defaultVariant);
    let seen = 0;
    for (const [item, monsters] of index) {
      for (const { m, c, locs } of monsters) {
        assert.equal(c, Math.max(...locs.map(loc => loc.c)));
        const groups = new Set();
        for (const loc of locs) {
          const key = [item, m, loc.vkey, loc.sid, loc.lv, loc.c, loc.min, loc.max].join("|");
          assert.ok(!groups.has(key), key);
          groups.add(key);
          assert.ok(loc.tids.size);
          for (const id of loc.tids) {
            assert.ok(expected.delete(key + "|" + id), key + "|" + id);
            seen++;
          }
        }
      }
    }
    assert.ok(seen > 0);
    assert.equal(expected.size, 0, name + " missing drops");
  }
});
