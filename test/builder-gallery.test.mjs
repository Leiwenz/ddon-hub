import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { renderBuilderView } from "../web/js/builder-view.js";
import { clearDataCache } from "../web/js/store.js";

// Replacing the sheet invalidates all controls, as it would in the browser.
class Control {
  constructor(id) {
    this.id = id;
    this.handlers = {};
    this.innerHTML = "";
    this.appended = [];
  }
  closest(selector) { return selector === "#" + this.id ? this : null; }
  set textContent(value) { this.innerHTML = value; }
  get textContent() { return this.innerHTML; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  emit(type, target = this, props = {}) {
    for (const fn of this.handlers[type] || []) fn({ target, ...props });
  }
  insertAdjacentHTML(position, html) {
    assert.equal(position, "beforeend");
    this.appended.push(html);
    this.innerHTML += html;
  }
}

async function setup(t, items, owned = {}) {
  t.after(clearDataCache);
  const controls = new Map();
  const get = selector => controls.get(selector);
  const root = {
    isConnected: true, writes: 0, querySelector: get,
    set innerHTML(html) {
      this.writes++;
      this.markup = html;
      controls.clear();
      for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) controls.set("#" + id, new Control(id));
    },
  };
  function replace(name, value) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  const copied = [];
  const removed = [];
  replace("window", { scrollY: 0, addEventListener() {}, confirm: () => true });
  replace("document", { getElementById: () => null });
  replace("location", { origin: "https://example.test", pathname: "/" });
  replace("navigator", { clipboard: { writeText: value => copied.push(value) } });
  replace("MutationObserver", class {});
  replace("localStorage", {
    getItem: key => key === "ddon.published.v1" ? JSON.stringify(owned) : null,
    setItem: (key, raw) => { owned = JSON.parse(raw); },
  });
  const data = {
    "./data/equipment.json": { items: [] },
    "./data/builder.json": { crests: [], abilities: [], jobLabels: { fighter: "戰士", hunter: "獵人" } },
    "./data/craft.json": {}, "./data/server-revival.json": {},
    "/api/gallery?server=revival": { ok: true, items },
  };
  replace("fetch", async (url, options) => {
    if (options.method === "DELETE") {
      removed.push([url, options.headers["x-build-token"]]);
      return { ok: true, json: async () => ({ ok: true }) };
    }
    assert.ok(Object.hasOwn(data, url), url);
    return { ok: true, json: async () => data[url] };
  });
  const meta = { servers: { revival: { label: "Revival" } }, charMap: { 龍: "龙" } };
  const route = new AbortController();
  await renderBuilderView(root, meta, "revival", new URLSearchParams(), undefined, route.signal);
  const tab = mtab => get("#bMainTabs").emit("click", { closest: () => ({ dataset: { mtab } }) });
  const send = (id, type, props, event) => {
    const el = Object.assign(get("#" + id), props);
    el.emit(type, el, event);
    get("#bSheetBody").emit(type, el, event);
  };
  const ids = () => Array.from(get("#bGalGrid").innerHTML.matchAll(/data-gal-load="([^"]+)"/g), m => m[1]);
  const action = (attr, dataset) => get("#bSheetBody").emit("click", {
    closest: selector => selector === "[data-gal-" + attr + "]" ? { dataset } : null,
  });
  tab("gallery");
  await flush();
  return { root, get, tab, ids, send, action, copied, removed, data, route };
}

test("gallery input and IME preserve the builder, controls and selection, even during refresh", async t => {
  const { root, get, send, ids } = await setup(t, [
    { id: "1", j: "fighter", n: "白龍" }, { id: "2", j: "hunter", n: "黄金" },
  ]);
  const writes = root.writes;
  const input = get("#bGalQ");
  send("bGalQ", "input", { value: "bai", selectionStart: 2 }, { isComposing: true });
  assert.equal(root.writes, writes);
  assert.deepEqual(ids(), ["1", "2"]);
  send("bGalQ", "compositionend", { value: "白龙", selectionStart: 1, selectionEnd: 2 });
  assert.deepEqual(ids(), ["1"]);
  send("bGalRefresh", "click");
  send("bGalQ", "input", { value: "黄", selectionStart: 0, selectionEnd: 1 });
  await flush();
  assert.equal(root.writes, writes);
  assert.equal(get("#bGalQ"), input);
  assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 1]);
  assert.deepEqual(ids(), ["2"]);
});

test("500 gallery rows are globally sorted, appended in batches of 40, and reachable by filtering", async t => {
  const items = Array.from({ length: 500 }, (_, i) => ({ id: String(i), j: "fighter", u: i, n: i ? "普通" : "唯一" }));
  const { root, get, ids, send, tab } = await setup(t, items);
  const grid = get("#bGalGrid");
  const writes = root.writes;
  assert.equal(ids().length, 40);
  assert.deepEqual(ids(), items.slice(-40).reverse().map(it => it.id));
  assert.match(get("#bGalCount").textContent, /500/);
  for (let count = 40; count < 500; count += 40) {
    assert.equal(get("#bGalMore").hidden, false);
    send("bGalMore", "click");
    assert.equal(ids().length, Math.min(count + 40, 500));
    assert.equal(grid.appended.at(-1).match(/data-gal-load=/g).length, Math.min(40, 500 - count));
  }
  assert.equal(get("#bGalMore").hidden, true);
  assert.deepEqual(ids(), items.map(it => it.id).reverse());
  send("bGalQ", "input", { value: "唯一" });
  assert.deepEqual(ids(), ["0"]);
  assert.match(get("#bGalCount").textContent, /1 \/ 500/);
  send("bGalQ", "input", { value: "" });
  assert.equal(ids().length, 40);
  assert.equal(root.writes, writes);
  send("bGalQ", "input", { value: "唯一" });
  tab("equip");
  assert.equal(get("#bGalQ"), undefined);
  tab("gallery");
  assert.match(root.markup, /id="bGalQ" value="唯一"/);
  assert.deepEqual(ids(), ["0"]);
});

test("job, ownership, text and stable sorting retain server-specific actions and escaping", async t => {
  const items = [
    { id: "A", j: "fighter", a: "Alice", m: "長劍", n: "<攻>", ir: 10, v: 7, u: 1 },
    { id: "B", j: "hunter", d: "遠程", ir: 30, v: 7, u: 2 },
    { id: "C", j: "fighter", ir: 10, v: 1, u: 3 },
  ];
  const { root, get, ids, send, action, copied, removed } = await setup(t, items, {
    "revival:A": { editToken: "a-secret" }, "legacy:B": { editToken: "b-secret" },
  });
  const writes = root.writes;
  assert.deepEqual(ids(), ["C", "B", "A"]);
  send("bGalSort", "change", { value: "views" });
  assert.deepEqual(ids(), ["B", "A", "C"]);
  send("bGalSort", "change", { value: "ir" });
  assert.deepEqual(ids(), ["B", "A", "C"]);
  for (const [value, expected] of [[" ALICE ", ["A"]], ["劍", ["A"]], ["遠程", ["B"]], ["战士", ["A", "C"]]]) {
    send("bGalQ", "input", { value });
    assert.deepEqual(ids(), expected);
  }
  send("bGalJob", "change", { value: "hunter" });
  assert.deepEqual(ids(), []);
  send("bGalQ", "input", { value: "" });
  assert.deepEqual(ids(), ["B"]);
  assert.doesNotMatch(get("#bGalGrid").innerHTML, /data-gal-(key|del)/);
  send("bGalMine", "change", { checked: true });
  assert.deepEqual(ids(), []);
  send("bGalJob", "change", { value: "all" });
  assert.deepEqual(ids(), ["A"]);
  const html = get("#bGalGrid").innerHTML;
  assert.match(html, /&lt;攻&gt;/);
  assert.match(html, /data-gal-key="A"/);
  assert.match(html, /data-gal-del="A"/);
  assert.doesNotMatch(html, /a-secret/);
  assert.equal(root.writes, writes);
  action("copy", { galCopy: "A" });
  assert.deepEqual(copied, ["https://example.test/#/s/revival/builder?pub=A"]);
  action("del", { galDel: "A" });
  await flush();
  assert.deepEqual(removed, [["/api/gallery/revival/A", "a-secret"]]);
  assert.deepEqual(ids(), []);
});

test("refresh completion leaves other tabs intact and retries use the latest list and current filters", async t => {
  const { root, get, ids, send, tab, data } = await setup(t, [{ id: "A", j: "fighter" }]);
  const url = "/api/gallery?server=revival";
  data[url] = { ok: true, items: [{ id: "B", j: "hunter" }, { id: "C", j: "fighter" }] };
  send("bGalRefresh", "click");
  assert.match(get("#bGalGrid").textContent, /正在加载/);
  tab("equip");
  const writes = root.writes;
  await flush();
  assert.equal(root.writes, writes);
  assert.equal(get("#bGalTotal").textContent, "2");
  assert.equal(get("#bGalGrid"), undefined);
  tab("gallery");
  assert.deepEqual(ids(), ["B", "C"]);
  data[url] = { ok: false, error: "暂时不可用" };
  send("bGalRefresh", "click");
  await flush();
  assert.match(get("#bGalGrid").textContent, /暂时不可用/);
  assert.equal(get("#bGalMore").hidden, true);
  send("bGalQ", "input", { value: "猎人" });
  data[url] = { ok: true, items: [{ id: "D", j: "hunter" }, { id: "E", j: "fighter" }] };
  send("bGalRefresh", "click");
  await flush();
  assert.deepEqual(ids(), ["D"]);
  assert.equal(get("#bGalCount").textContent, "1 / 2");
});

test("a late gallery response cannot change a replacement page after route cancellation", async t => {
  const { root, get, send, route, data } = await setup(t, [{ id: "A" }]);
  let finish;
  data["/api/gallery?server=revival"] = new Promise(resolve => { finish = resolve; });
  send("bGalRefresh", "click");
  route.abort();
  root.innerHTML = '<small id="bGalTotal"></small>';
  get("#bGalTotal").textContent = "new page";
  finish({ ok: true, items: [{ id: "late" }] });
  await flush();
  assert.equal(get("#bGalTotal").textContent, "new page");
});
