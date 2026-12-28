import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderSkillsView, skillDetailFor } from "../web/js/skills-view.js";

const skills = JSON.parse(readFileSync(new URL("../dist/site/data/skills.json", import.meta.url)));
const job = (key) => skills.jobs.find((j) => j.key === key);
const skill = (j, name) => j.summaryRows.find((row) => row.ja === name);
const cell = (detail, label) => detail.cells.find((c) => c.label === label).value;

test("skill details prefer the original skill, not another skill's prefix or Chinese alias", () => {
  const alchemist = job("alchemist");
  const fuga = skill(alchemist, "アルケム・フーガ");
  const exact = skillDetailFor(alchemist, fuga);
  assert.equal(exact.ja, fuga.ja);
  assert.equal(cell(exact, "スキル倍率DPS"), "466.7%");
  assert.equal(cell(exact, "合計スキル倍率"), "280%");
  assert.equal(cell(exact, "技時間"), "0.6s");
  assert.equal(skillDetailFor({ details: alchemist.details.filter((d) => d !== exact) }, fuga), undefined);

  const sage = job("shield_sage");
  assert.equal(skillDetailFor(sage, skill(sage, "アースシェイク【剛】(ゲージ有)")).ja, "アースシェイク【剛】");
  const hunter = job("hunter");
  assert.equal(skillDetailFor(hunter, skill(hunter, "渦巻き射ち【剛】New")).ja, "渦巻き射ち 【剛】New");
  assert.equal(skillDetailFor(hunter, skill(hunter, "渦巻き射ち【剛】+紅蓮New")), undefined);
});

test("source spaces beside 技 and 剛 markers do not alter skill identities or combine variants", () => {
  const before = JSON.stringify(skills.jobs);
  const matched = [];
  for (const j of skills.jobs) for (const row of j.summaryRows) {
    const sameLetters = j.details.filter(d => d.ja.replace(/\s/g, "") === row.ja.replace(/\s/g, ""));
    if (sameLetters.length !== 1 || row.ja === sameLetters[0].ja) continue;
    assert.equal(skillDetailFor(j, row), sameLetters[0], row.ja);
    matched.push(row.ja);
  }
  assert.equal(matched.length, 9);
  assert.equal(JSON.stringify(skills.jobs), before);
  const row = { ja: "爆炎刃【技】New", zh: "A" };
  for (const ja of ["爆炎刃 【剛】New", "爆炎刃", "爆炎刃 【技】+紅蓮New", "爆 炎刃【技】New"]) {
    assert.equal(skillDetailFor({ details: [{ ja, zh: "A" }] }, row), undefined, ja);
  }
  const spaced = { ja: "爆炎刃　【技】 New" };
  const exact = { ja: row.ja };
  assert.equal(skillDetailFor({ details: [spaced, exact] }, row), exact);
  assert.equal(skillDetailFor({ details: [spaced, { ...spaced }] }, row), undefined);
});

test("same-name detail tables stay distinct when their measured stats identify the source", () => {
  const hunter = job("hunter");
  for (const [name, multiplier] of [["穿ち接射", "8262%"], ["穿ち接射+紅蓮", "8804%"]]) {
    assert.ok(cell(skillDetailFor(hunter, skill(hunter, name)), "合計スキル倍率").includes(multiplier));
  }
  const row = skill(hunter, "穿ち接射");
  assert.equal(skillDetailFor(hunter, { ...row, mult: "", dps: "" }), undefined);
});

test("same-name skill rows expand and save independently, preserving existing notes", async (t) => {
  const sorcerer = job("sorcerer");
  const name = "アイシクルピアス";
  const ids = sorcerer.summaryRows.flatMap((row, index) => row.ja === name ? [index] : []);
  assert.equal(ids.length, 2);
  const [fast, slow] = ids;
  const legacyKey = `${sorcerer.noteJob || sorcerer.zh}::${name}`;
  const storageKey = "ddon.notes.v1";
  const previous = Object.fromEntries(["fetch", "localStorage", "window", "document"]
    .map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  let raw = JSON.stringify({ [legacyKey]: "历史备注" });
  let writes = 0;
  let nextNote;
  for (const [key, value] of Object.entries({
    fetch: async () => ({ ok: true, json: async () => skills }),
    localStorage: {
      getItem: (key) => key === storageKey ? raw : null,
      setItem(key, value) { assert.equal(key, storageKey); raw = value; writes++; },
    },
    window: { innerHeight: 800, prompt: () => nextNote },
    document: { getElementById: () => null, querySelector: () => null },
  })) Object.defineProperty(globalThis, key, { configurable: true, value });

  const opened = [];
  async function mount() {
    const host = (selector) => {
      if (!elements.has(selector)) elements.set(selector, {
        events: {},
        addEventListener(event, callback) { this.events[event] = callback; },
      });
      return elements.get(selector);
    };
    const elements = new Map();
    const root = { isConnected: true, querySelector: host, querySelectorAll: () => [] };
    await renderSkillsView(root, { servers: { revival: { label: "Revival" } } }, "revival",
      new URLSearchParams("job=sorcerer"), () => assert.fail("unexpected navigation"), undefined,
      entry => opened.push(entry));
    const tbody = host("#skTbody");
    function click(selector, id) {
      const row = {
        parentElement: { rows: [] }, classList: { contains: () => false },
        closest: () => null, getAttribute: () => String(id),
        getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
      };
      row.parentElement.rows.push(row);
      tbody.events.click({ target: { closest: (candidate) => candidate === selector ? row : null } });
    }
    return {
      expand: (id) => click("tr[data-skill-row]", id),
      edit(id, value) { nextNote = value; click("[data-edit-note]", id); },
      sort() { host("#skSorts").events.click({ target: { closest: () => ({ getAttribute: () => "cast" }) } }); },
      note(id) { return tbody.innerHTML.match(new RegExp(`data-edit-note="${id}"[^>]*>(.*?)</td>`))?.[1]; },
      details() { return (tbody.innerHTML.match(/class="detailRow"/g) || []).length; },
      open(id) { return tbody.innerHTML.includes(`class="on" data-skill-row="${id}"`); },
    };
  }

  let view = await mount();
  assert.equal(writes, 0);
  assert.equal(view.note(fast), "历史备注");
  assert.equal(view.note(slow), "历史备注");
  view.expand(fast);
  view.sort();
  assert.equal(view.details(), 1);
  assert.ok(view.open(fast) && !view.open(slow));
  view.expand(slow);
  assert.equal(view.details(), 1);
  assert.ok(view.open(slow) && !view.open(fast));
  view.expand(slow);
  assert.equal(view.details(), 0);
  view.edit(fast, "快速版本");
  assert.equal(view.note(slow), "历史备注");
  view.edit(slow, "唱咒版本");
  view = await mount();
  assert.equal(view.note(fast), "快速版本");
  assert.equal(view.note(slow), "唱咒版本");
  view.edit(fast, "");
  view = await mount();
  assert.equal(view.note(fast), sorcerer.summaryRows[fast].zhNote);
  assert.equal(view.note(slow), "唱咒版本");
  assert.equal(JSON.parse(raw)[legacyKey], "历史备注");
  assert.equal(writes, 3);
  assert.deepEqual(opened, ["sorcerer:" + name, "sorcerer:" + name]);
});

test("note editing and import do not claim success or overwrite data when storage is unavailable", async t => {
  const storageKey = "ddon.notes.v1";
  let raw = '{"other":"已有备注"}';
  let blocked = true;
  const messages = [];
  const elements = new Map();
  const host = selector => {
    if (!elements.has(selector)) elements.set(selector, {
      addEventListener(name, fn) { this[name] = fn; },
    });
    return elements.get(selector);
  };
  const root = { isConnected: true, querySelector: host, querySelectorAll: () => [] };
  const globals = {
    fetch: async () => Response.json(skills),
    window: { prompt: () => "新备注" },
    document: {
      getElementById: () => ({ appendChild: el => messages.push(el) }),
      createElement: () => ({ remove() {} }),
    },
    localStorage: {
      getItem: key => key === storageKey ? raw : null,
      setItem(key, value) {
        if (blocked) throw new DOMException("full", "QuotaExceededError");
        raw = value;
      },
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  t.mock.method(globalThis, "setTimeout", () => 0);
  await renderSkillsView(root, { servers: { revival: { label: "Revival" } } }, "revival",
    new URLSearchParams("job=hunter"), () => assert.fail("unexpected route"));
  const tbody = host("#skTbody");
  const click = () => tbody.click({ target: { closest: () => ({ getAttribute: () => "0" }) } });
  const upload = () => host("#skImportFile").change({
    target: { files: [{ text: async () => '{"upload":"导入值"}' }] },
  });
  await click();
  assert.equal(messages.at(-1).className, "err");
  assert.doesNotMatch(tbody.innerHTML, /新备注/);
  await upload();
  assert.equal(messages.at(-1).className, "err");
  assert.equal(raw, '{"other":"已有备注"}');
  blocked = false;
  raw = "{bad";
  await click();
  await upload();
  assert.equal(raw, "{bad");
  assert.equal(messages.at(-1).className, "err");
  raw = '{"other":"另一标签页的改动"}';
  await click();
  assert.equal(JSON.parse(raw).other, "另一标签页的改动");
  assert.match(tbody.innerHTML, /新备注/);
  await upload();
  assert.equal(JSON.parse(raw).upload, "导入值");
  assert.equal(JSON.parse(raw).other, "另一标签页的改动");
  const updated = JSON.parse(raw);
  const key = Object.keys(updated).find(k => updated[k] === "新备注");
  assert.ok(key);
  updated[key] = "其他标签页的新备注";
  raw = JSON.stringify(updated);
  await click();
  assert.equal(messages.at(-1).className, "err");
  assert.equal(JSON.parse(raw)[key], updated[key]);
  assert.match(tbody.innerHTML, /其他标签页的新备注/);
});
