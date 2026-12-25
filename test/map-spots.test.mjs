import assert from "node:assert/strict";
import test from "node:test";
import { bindSpotList, indexSpots } from "../web/js/map-spots.js";

const meta = { itemNames: { 7: { zh: "白龍" } }, charMap: { 龍: "龙" } };
const settings = () => ({
  rightTab: "enemies", lvMin: "", lvMax: "", spotQuery: "",
  highlightDropTables: new Set(), highlightDropItem: "7", highlightGatherItem: "7",
});

test("equal-level enemies preserve drop-filter matches and repeated item rows count each pin once", () => {
  const state = settings();
  const pins = [
    { mid: "A", lv: 50, tid: 2 }, { mid: "A", lv: 50, tid: 1, matchesHighlight: true },
    { mid: "A", lv: 51, tid: 1 }, { mid: "B", lv: 0 },
  ];
  const result = indexSpots(meta, {}, state, pins, [{ items: [[7], [7], [8]] }], { 1: { items: [[7], [7]] } });
  assert.equal(result.enemies.length, 3);
  assert.deepEqual(result.enemies[0].pins, [pins[1]]);
  assert.equal(result.enemies[1].badge, "—");
  assert.deepEqual(result.items[0].pins, [pins[1], pins[2]]);
  assert.ok(result.items[0].highlighted);
  assert.ok(result.items[0].search.includes("白龙"));
  assert.equal(result.gather[0].pins.length, 1);
  assert.equal(result.gather.length, 2);
});

test("spot batches reach the last results, and marker paging preserves the current list", () => {
  let focus;
  const state = settings();
  const host = {
    addEventListener(type, handler) { this[type] = handler; },
    insertAdjacentHTML(where, html) { assert.equal(where, "beforeend"); this.innerHTML += html; },
  };
  const list = bindSpotList(host, state, meta, value => { focus = value; });
  const pins = Array.from({ length: 361 }, (_, i) => ({ mid: String(i), lv: i + 1, tid: 1 }));
  pins.push({ ...pins[0], second: true });
  const result = indexSpots(meta, {}, state, pins, [], { 1: { items: [[7]] } });
  list.reset(result);
  const count = () => host.innerHTML.match(/data-spot-group=/g)?.length || 0;
  assert.equal(count(), 120);
  const more = { remove() { host.innerHTML = host.innerHTML.replace(/<button [^>]*data-spot-more[^>]*>.*?<\/button>/, ""); } };
  for (const expected of [240, 360, 361]) {
    assert.match(host.innerHTML, /data-spot-more/);
    host.click({ target: { closest: key => key === "[data-spot-more]" ? more : null } });
    assert.equal(count(), expected);
  }
  assert.doesNotMatch(host.innerHTML, /data-spot-more/);
  const html = host.innerHTML;
  const page = {};
  const item = { dataset: { row: 0 }, querySelector: () => page };
  for (const [step, target] of [[-1, pins.at(-1)], [1, pins[0]]]) {
    host.click({ target: { closest: key => ({
      "[data-page]": { dataset: { page: String(step) } }, "[data-spot-group]": item,
    })[key] } });
    assert.equal(focus, target);
    assert.equal(host.innerHTML, html);
  }
  assert.equal(page.textContent, "1/2");
  state.lvMin = "361";
  list.render();
  assert.equal(count(), 1);
  state.rightTab = "items";
  state.spotQuery = "白龙";
  list.render();
  assert.equal(count(), 1);
  list.reset();
  assert.equal(count(), 0);
});
