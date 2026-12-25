import assert from "node:assert/strict";
import test from "node:test";
import { decodeBuild, encodeBuild, packBuildV2, unpackBuildV2, writeSavedBuild } from "../web/js/builder-view.js";

const key = "ddon.builds.v1";
const record = (name, updatedAt = 1) => ({ name, updatedAt, data: { name, job: "fighter", skills: [] } });

function fixture(t, initial = "[]", { locks = true, setError = null, getError = null } = {}) {
  let raw = initial;
  let requests = 0;
  let queue = Promise.resolve();
  const storage = {
    getItem(k) {
      assert.equal(k, key);
      if (getError) throw getError;
      return raw;
    },
    setItem(k, value) {
      assert.equal(k, key);
      if (setError) throw setError;
      raw = value;
    },
  };
  // Node has no browser storage in all supported runtimes; preserve its original descriptor.
  function replaceGlobal(name, value) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  replaceGlobal("localStorage", storage);
  replaceGlobal("navigator", locks ? {
    locks: {
      request(lock, callback) {
        assert.equal(lock, key);
        requests += 1;
        const result = queue.then(callback);
        queue = result.catch(() => {});
        return result;
      },
    },
  } : {});
  return { read: () => JSON.parse(raw), raw: () => raw, requests: () => requests };
}

test("concurrent additions retain both named builds and use the same browser lock", async (t) => {
  const f = fixture(t);
  const a = record("方案甲");
  const b = record("方案乙");
  assert.deepEqual(await Promise.all([writeSavedBuild(null, a), writeSavedBuild(null, b)]), ["ok", "ok"]);
  assert.deepEqual(f.read(), [b, a]);
  assert.equal(f.requests(), 2);
});

test("a stale-confirmed delete or rename never changes the newer version or an unrelated record", async (t) => {
  const a = record("甲");
  const b = record("乙");
  const newerA = record("甲", 2);
  const rename = record("新甲", 3);
  const f = fixture(t, JSON.stringify([b, newerA]));
  assert.equal(await writeSavedBuild(a, record("甲", 3)), "stale");
  assert.equal(await writeSavedBuild(a, null), "stale");
  assert.equal(await writeSavedBuild(a, rename), "stale");
  assert.equal(await writeSavedBuild(newerA, record("乙", 3)), "duplicate");
  assert.deepEqual(f.read(), [b, newerA]);
  assert.equal(await writeSavedBuild(newerA, rename), "ok");
  assert.equal(await writeSavedBuild(b, null), "ok");
  assert.equal(await writeSavedBuild(null, record("新甲", 4)), "stale");
  assert.deepEqual(f.read(), [rename]);
});

test("without Web Locks, each action reads fresh storage and applies only its own change", async (t) => {
  const a = record("甲");
  const b = record("乙");
  const f = fixture(t, "[]", { locks: false });
  assert.equal(await writeSavedBuild(null, a), "ok");
  assert.equal(await writeSavedBuild(null, b), "ok");
  assert.equal(await writeSavedBuild(a, null), "ok");
  assert.deepEqual(f.read(), [b]);
});

test("quota or policy denial rejects the mutation and preserves the saved records", async (t) => {
  const a = record("甲");
  const f = fixture(t, JSON.stringify([a]), { setError: new DOMException("full", "QuotaExceededError") });
  for (const [expected, next] of [[null, record("乙")], [a, record("新甲")], [a, null]]) {
    await assert.rejects(writeSavedBuild(expected, next), { name: "QuotaExceededError" });
  }
  assert.deepEqual(f.read(), [a]);
});

test("unreadable storage is not mistaken for an empty list", async (t) => {
  const stored = JSON.stringify([record("甲")]);
  const f = fixture(t, stored, { getError: new DOMException("blocked", "SecurityError") });
  await assert.rejects(writeSavedBuild(null, record("乙")), { name: "SecurityError" });
  assert.equal(f.raw(), stored);
});

test("damaged stored JSON is not silently erased", async (t) => {
  const f = fixture(t, "{broken json");
  await assert.rejects(writeSavedBuild(null, record("乙")), SyntaxError);
  assert.equal(f.raw(), "{broken json");
});

test("custom zero IR and weight survive local save and compact share, including a tuple ending in zero", () => {
  const gear = (custom) => ({ id: "__custom__", tierId: "__custom__", custom });
  const state = {
    job: "fighter",
    costCap: 63,
    name: "零值测试",
    gear: {
      main: gear({ name: "自訂武器", q: 0, crest: 0, ir: 0, lv: 1, w: 0 }),
      head: gear({ name: "自訂頭盔", q: 0, crest: 0, ir: 0, lv: 1, w: 0 }),
      body: gear({ name: "自訂鎧甲", q: 3, crest: 2, ir: 10, lv: 2, w: 15 }),
    },
    skills: ["8", "", "", "", "12"],
    abilities: ["1"],
  };
  for (const restored of [decodeBuild(encodeBuild(state)), unpackBuildV2(packBuildV2(state))]) {
    assert.equal(restored.name, state.name);
    assert.deepEqual(restored.skills, state.skills);
    assert.deepEqual(restored.abilities, state.abilities);
    for (const [k, { custom }] of Object.entries(state.gear)) {
      const { ir, w, lv, crest, q } = restored.gear[k].custom;
      assert.deepEqual({ ir, w, lv, crest, q }, { ir: custom.ir, w: custom.w, lv: custom.lv, crest: custom.crest, q: custom.q });
    }
  }
});

test("historical share links without explicit IR and weight still use the established defaults", () => {
  const oldWire = { j: "fighter", c: 63, g: { main: ["~", { n: "舊武器", lv: 1 }] } };
  const decoded = decodeBuild(Buffer.from(JSON.stringify(oldWire)).toString("base64url"));
  assert.deepEqual([decoded.gear.main.custom.ir, decoded.gear.main.custom.w], [115, 70]);
});

test("saving beside a damaged record preserves the original data, including unrecognized entries", async t => {
  const damaged = { name: "残缺记录", other: { version: 4 } };
  const old = record("原有方案");
  const f = fixture(t, JSON.stringify([old, null, damaged]));
  const next = record("新增方案");
  assert.equal(await writeSavedBuild(null, next), "ok");
  assert.deepEqual(f.read(), [next, old, null, damaged]);
  assert.equal(await writeSavedBuild(old, null), "ok");
  assert.deepEqual(f.read(), [next, null, damaged]);
  assert.equal(await writeSavedBuild(null, record("残缺记录")), "stale");
  assert.deepEqual(f.read(), [next, null, damaged]);
});

test("an empty deletion cannot remove an unrelated last record", async t => {
  const last = record("最后一条");
  const f = fixture(t, JSON.stringify([last]));
  assert.equal(await writeSavedBuild(null, null), "stale");
  assert.deepEqual(f.read(), [last]);
});
