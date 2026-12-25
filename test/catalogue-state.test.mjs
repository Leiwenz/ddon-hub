import test from "node:test";
import assert from "node:assert/strict";
import { renderAnchored, toggleDetail, variantsFor, clearDataCache } from "../web/js/store.js";
import { materialIndex } from "../web/js/materials-view.js";

test("row anchors survive detail insertion and removal above or below, in either scroller", t => {
  const original = Object.fromEntries(["window", "document", "requestAnimationFrame"]
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  t.after(() => {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const scroll = { scrollTop: 0 };
  let next;
  globalThis.requestAnimationFrame = callback => { next = callback; };
  globalThis.window = { innerHeight: 800 };
  globalThis.document = { scrollingElement: scroll, querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 48 }) }) };
  const table = { tHead: { offsetHeight: 10 } };
  const wrap = { clientHeight: 520, getBoundingClientRect: () => ({ top: 80, bottom: 600 }) };
  const parent = {};
  const row = (top, detail = false) => ({
    parentElement: parent, classList: { contains: key => key === "detailRow" && detail },
    closest: key => key === "table" ? table : wrap, getAttribute: () => "0",
    getBoundingClientRect: () => ({ top, bottom: top + 20 }),
  });
  const layout = (mask, delta) => {
    const rows = Array.from({ length: 5 }, (_, i) => row(120 + i * 30 + delta));
    parent.rows = rows.flatMap((r, i) => mask & (1 << i) ? [r, row(-700, true)] : [r]);
    return rows;
  };
  for (const internal of [true, false]) {
    wrap.scrollHeight = internal ? 900 : 520;
    for (let old = 0; old < 32; old++) for (let fresh = 0; fresh < 32; fresh++) {
      const delta = 3 * (fresh - old);
      const index = (old + fresh) % 5;
      scroll.scrollTop = wrap.scrollTop = 100;
      renderAnchored(layout(old, 0)[index], () => layout(fresh, delta));
      assert.equal(scroll.scrollTop, 100 + (internal ? 0 : delta));
      assert.equal(wrap.scrollTop, 100 + (internal ? delta : 0));
      assert.equal(next, undefined);
    }
  }
  scroll.scrollTop = 0;
  renderAnchored(layout(1, 700)[2], () => layout(2, 730));
  assert.equal(scroll.scrollTop, 910 - 62);
  parent.rows = [];
  next(); // A navigation can remove the selected row before the next frame.
  assert.equal(scroll.scrollTop, 910 - 62);
  const first = layout(0, 0)[0];
  const target = { closest: selector => selector === "tr[data-skill-row]" ? first : null };
  toggleDetail(target, "data-skill-row", "", id => assert.equal(id, "0"));
  toggleDetail(target, "data-skill-row", "0", id => assert.equal(id, ""));
});

test("a missing or aliased deep link cannot leak into later catalogue visits", t => {
  t.after(clearDataCache);
  const meta = { servers: { revival: { variants: { normal: {}, br: {} }, defaultVariant: "normal" } } };
  const pack = { server: {}, itemSources: { items: { 7: [{ k: "shop", v: ["br"] }], 8: [{ k: "exchange" }] } } };
  const craft = { craft: [], gradeup: [] };
  const index = key => materialIndex(meta, pack, craft, "revival", key);
  const only = index("normal");
  const base = only();
  assert.deepEqual(base.map(e => e.id), ["8"]);
  assert.equal(only("8", "alias")[0].disp.label, "alias");
  assert.equal(only("7", "absent").at(-1).disp.label, "absent");
  assert.equal(only("constructor", "unknown").at(-1).id, "constructor");
  assert.equal(only(), base);
  assert.deepEqual(base.map(e => e.disp.label), ["8"]);
  assert.equal(index("br")().find(e => e.id === "7").counts.shop, 1);
  assert.equal(index("normal"), only);
  clearDataCache();
  assert.notEqual(index("normal"), only);
});

test("channel order is stable, de-duplicated and local to each server", () => {
  const { pickVariant, orderVariants } = variantsFor({ variants: { normal: {}, br: {}, custom: {} }, defaultVariant: "br" });
  const input = ["custom", "bad", "br", "br", "normal", "other"];
  assert.deepEqual(orderVariants(input), ["normal", "br", "custom", "bad", "other"]);
  assert.equal(pickVariant(input), "br");
  assert.equal(pickVariant(["custom", "normal"]), "normal");
  assert.equal(pickVariant([]), "br");
});
