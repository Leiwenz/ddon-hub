// Offline view work only: no network, DOM layout, paint, or mocked clocks.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = resolve(process.argv[2] || ".");
const matrix = process.argv[3] === "--matrix";
const trials = matrix ? 0 : Number(process.argv[3] || 9);
if (!matrix && (!Number.isSafeInteger(trials) || trials < 1)) throw Error("expected positive trial count or --matrix");
const from = name => import(pathToFileURL(resolve(root, "web/js", name + ".js")));
const data = name => JSON.parse(readFileSync(resolve(root, "dist/site/data", name + ".json"), "utf8"));
const store = await from("store");
const pages = {
  materials: (await from("materials-view")).renderMaterialsView,
  enemies: (await from("enemies-view")).renderEnemiesView,
  weapons: (await from("weapons-view")).renderWeaponsView,
  armors: (await from("armors-view")).renderArmorsView,
  quests: (await from("quests-view")).renderQuestsView,
  hub: (await from("hub")).renderHub,
};
globalThis.fetch = async url => {
  const match = /^\.\/data\/([\w-]+)\.json$/.exec(url);
  if (!match) throw new Error("unexpected network request: " + url);
  return { ok: true, json: () => data(match[1]) };
};
globalThis.FormData = class {
  constructor(form) {
    return Object.entries(form.elements).map(([key, el]) => [key, el.value]);
  }
};
function fixture() {
  const nodes = new Map();
  function node(selector) {
    if (selector === "tr.on") return null;
    if (nodes.has(selector)) return nodes.get(selector);
    const el = {
      rows: [], value: "", isConnected: true, handlers: {}, textContent: "", innerHTML: "",
      addEventListener(name, f) { this.handlers[name] = f; },
      querySelector: node, querySelectorAll: () => [],
      elements: Object.fromEntries("q job category irMin irMax lvMin lvMax group legacySpawn sort".split(" ")
        .map(key => [key, { value: key === "sort" ? "irDesc" : "" }])),
    };
    nodes.set(selector, el);
    return el;
  }
  return { node, nodes };
}
async function render(key, sk, query) {
  const { node, nodes } = fixture();
  const target = node("root");
  if (key === "hub") {
    await pages.hub(target, meta, sk, () => {});
    const input = node("#hubQuickSearch");
    input.value = query;
    await input.handlers.input();
    if (!node("#hubSearchResults").innerHTML || node("#hubSearchResults").innerHTML.includes("加载失败")) throw Error("missing results");
  } else {
    await pages[key](target, meta, sk, new URLSearchParams(query), () => {});
  }
  return nodes;
}
function signature(nodes) {
  const hash = createHash("sha256");
  for (const [id, el] of nodes) hash.update(JSON.stringify([id, el.innerHTML, el.textContent, el.hidden, el.disabled, el.href]));
  return hash.digest("hex").slice(0, 16);
}
const meta = await store.loadMeta();
const result = [];
for (const sk of ["revival", "rising", "legacy"]) {
  store.clearDataCache();
  const pack = await store.loadServerPack(sk);
  const eq = await store.loadEquipment();
  await Promise.all([store.loadQuests(), store.loadCraft(), store.loadMapMeta()]);
  const example = kind => Object.keys(pack.itemSources.items).find(id =>
    eq.byId.get(id)?.kind === kind && pack.itemSources.items[id].some(s => s.k === "drop"));
  if (matrix) {
    const variants = ["all", ...Object.keys(pack.server.variants)];
    const channels = cases => variants.flatMap(v => cases.map(q => "variant=" + v + "&" + q));
    const gear = kind => ["", "q=龙", "q=虛空", "q=中文", "q=1", "q=０", "open=0000000007&q=dragon",
      "open=" + (example(kind) || "25778"), "open=25778&q=void", "open=1", "q=弓", "q=高階"];
    const pages = {
      materials: channels(["open=7790", "q=龙&kind=drop", "q=1", "kind=gather", "kind=shop", "q=剑&open=123456789", "q=虛空&kind=craft"]),
      enemies: channels(["open=0x010102&item=7790", "item=7790", "q=龙", "q=0x0", "q=竜&open=0x010102", "q=1", "q=虛空"]),
      weapons: gear("weapon"), armors: gear("armor"),
      quests: ["", "q=1", "q=龙", "type=all", "type=world", "type=main", "q=解放", "q=主线", "open=0000", "group=1&q=村"],
      hub: ["0", "1", "42", "7790", "0x010102", "龙", "龍", "虛空", "武器", "药", "A", "剑", "ré", "xyzzy", "１", "記憶", "<x>"],
    };
    for (const [key, list] of Object.entries(pages)) {
      for (const q of list) result.push([sk, key, q, signature(await render(key, sk, q))]);
    }
    continue;
  }
  for (const [key, query] of Object.entries({
    materials: "open=7790", enemies: "open=0x010102&item=7790",
    weapons: "open=" + (example("weapon") || "25778"),
    armors: "open=" + (example("armor") || "1"), quests: "type=all", hub: "龙",
  })) {
    globalThis.gc?.();
    const elapsed = [];
    let expected;
    for (let i = 0; i <= trials; i++) {
      const start = performance.now();
      const output = await render(key, sk, query);
      elapsed.push(performance.now() - start);
      const digest = signature(output);
      if (i && digest !== expected) throw new Error("non-deterministic view " + sk + " " + key);
      expected = digest;
    }
    const first = elapsed.shift();
    elapsed.sort((a,b) => a-b);
    result.push({ server: sk, key, query, first, median: elapsed[Math.floor(elapsed.length / 2)], digest: expected });
  }
}
console.log(JSON.stringify(matrix ? result : { runtime: process.version, trials, result }, null, 2));
