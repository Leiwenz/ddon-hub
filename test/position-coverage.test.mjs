import assert from "node:assert/strict";
import test from "node:test";
import { refreshPositionCoverage } from "../scripts/lib/position-coverage.mjs";

const asset = (stageNo, sha = "a".repeat(40)) => ({
  path: `resources/enemyPositions/${stageNo}.json`, type: "blob", sha,
});
const spawn = (sid, index) => ["0x010100", sid, 10, 0, 91, 7, index];
const point = { Position: { x: 0, z: 0 } };
const meta = { stageToBlock: { 1: { stageNo: "100" }, 4697: { stageNo: "100" }, 70: { stageNo: "404" } } };

test("shared stage numbers use the union of requested keys and keep channel row indices independent", async () => {
  const normal = { spawns: [spawn("1", 3), spawn("70", 2), spawn("1", 0), spawn("1", 3)] };
  const channel4 = { spawns: [spawn("1", 3), spawn("1", 1)] };
  const custom = { spawns: [spawn("4697", 9)], unmapped: [0] };
  const direct = { spawns: [spawn("1", 123)] };
  const data = { servers: {
    revival: { variants: { normal, custom } }, rising: { variants: { channel4 } },
    legacy: { variants: { quest: direct, caution: structuredClone(direct) } },
  } };
  const tree = { tree: [asset(100), asset(404)] };
  const calls = [];
  const run = () => refreshPositionCoverage(data, meta, tree, data.positionCoverage, async id => {
    calls.push(id);
    return id === "100" ? { 7: { spawns: [{ ...point, posIdx: 9 }, point] } } : { 7: [{ ...point, posIdx: 2 }] };
  });
  const original = structuredClone(normal.spawns);
  assert.deepEqual(await run(), { stages: 2, checked: 2, reused: 0, unavailable: 0, unmapped: 4 });
  assert.deepEqual(normal.spawns, original);
  assert.deepEqual(normal.unmapped, [0, 2, 3]);
  assert.deepEqual(channel4.unmapped, [0]);
  assert.ok(!("unmapped" in custom));
  for (const v of Object.values(data.servers.legacy.variants)) assert.ok(!("unmapped" in v));
  assert.deepEqual(calls.sort(), ["100", "404"]);

  calls.length = 0;
  normal.spawns.reverse();
  normal.spawns.push(spawn("1", 3));
  assert.equal((await run()).reused, 2);
  assert.deepEqual(calls, []);
  assert.deepEqual(normal.unmapped, [0, 1, 3, 4]);
  tree.tree[1].sha = "b".repeat(40);
  await run();
  assert.deepEqual(calls, ["404"]);
  calls.length = 0;
  channel4.spawns.push(spawn("1", 5));
  await run();
  assert.deepEqual(calls, ["100"]);
  assert.deepEqual(channel4.unmapped, [0, 2]);
});

test("absent versions, failed reads and empty position files cannot carry forward stale misses", async () => {
  const normal = { spawns: [spawn("1", 1)] };
  const data = { servers: { revival: { variants: { normal } } } };
  const tree = { tree: [asset(100)] };
  const run = read => refreshPositionCoverage(data, meta, tree, data.positionCoverage, read);
  await run(async () => ({ 7: [point] }));
  assert.deepEqual(normal.unmapped, [0]);
  const previous = data.positionCoverage;
  tree.tree[0].sha = "c".repeat(40);
  for (const read of [async () => null, async () => ({}), async () => ({ 7: [] }), async () => { throw Error("offline"); }]) {
    data.positionCoverage = previous;
    normal.unmapped = [0];
    assert.equal((await run(read)).unavailable, 1);
    assert.deepEqual(data.positionCoverage, {});
    assert.ok(!("unmapped" in normal));
  }
  data.positionCoverage = previous;
  delete tree.tree[0].sha;
  assert.equal((await run(async () => ({ 7: [point, point] }))).checked, 1);
  assert.deepEqual(data.positionCoverage, {});
  assert.ok(!("unmapped" in normal));
});
