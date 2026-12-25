import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildCoordsData } from "../scripts/lib/coordinates.mjs";
import { fromPx, toPx } from "../web/js/map-projection.js";

const load = name => JSON.parse(readFileSync(new URL("../src/servers/" + name + ".json", import.meta.url)));
const map = load("map-meta");
const snapshot = load("coords");

test("all coordinate sources use the recorded map and every entrance points to its actual stage ID", () => {
  const { coords, sourceBlock, kind, continent } = snapshot;
  const stages = load("index").stages;
  assert.deepEqual(Object.keys(sourceBlock), Object.keys(coords));
  assert.deepEqual(Object.keys(kind), Object.keys(coords));
  assert.deepEqual(Object.keys(continent), Object.keys(coords));
  for (const [id, [gx, gy]] of Object.entries(coords)) {
    const field = sourceBlock[id];
    const block = map.blocks[field];
    assert.ok(block && stages[id], id);
    assert.ok(Number.isInteger(gx) && gx >= 0 && gx <= Math.floor(block.img_width / 10), id);
    assert.ok(Number.isInteger(gy) && gy >= 0 && gy <= Math.floor(block.img_height / 10), id);
    if (kind[id].startsWith("entrance")) {
      const match = map.connections[field].some(([x, z, target, , sid]) => {
        if (String(sid) !== id || target !== map.stageToBlock[id].block) return false;
        const [px, py] = toPx(x, z, block);
        return Math.floor(px / 10) === gx && Math.floor(py / 10) === gy;
      });
      assert.ok(match, "unmatched entrance for " + id);
    } else if (kind[id] === "gather") {
      const stage = map.stageToBlock[id];
      assert.equal(stage.block, field);
      assert.ok(map.gatherPoints[stage.stageNo]?.length, "unmatched gathering stage " + id);
    }
  }
});

test("the inn uses st0630 and the field entrance, independently of the historical in-game sample", () => {
  const { payload, stats } = buildCoordsData(map, null, null, {}, {}, snapshot.capturedAt);
  assert.equal(map.stageToBlock["511"].stageNo, "630");
  assert.equal(payload.sourceBlock["511"], "field005_m00");
  assert.deepEqual(payload.coords["511"], [357, 875]);
  assert.deepEqual(snapshot.coords["511"], [357, 875]);
  const sample = stats.benchResults.find(row => row.sid === "511");
  assert.deepEqual(sample.want, [361, 873]);
  assert.equal(sample.ok, false);
  for (const [sid, kind] of Object.entries(snapshot.kind)) {
    if (kind === "gather") assert.deepEqual(payload.coords[sid], snapshot.coords[sid], sid);
  }
});

test("stage numbers never alias game IDs or cross maps when matching points and warp labels", () => {
  const block = { scale: 1, center_x: 0, center_y: 0, img_width: 1000, img_height: 1000, stage_ids: { st0630: 511 } };
  const fixture = {
    blocks: { room: block, other: block },
    stageToBlock: { 511: { block: "room", stageNo: "630" } }, connections: {},
    gatherPoints: { 511: [[0, 0, 0, 990, 990]], 630: [[0, 0, 0, 30, 40], [0, 0, 0, 50, 60]] },
  };
  const warp = { other: [{ name_jp: "宿", stage_no: 511, x: 10, z: 15 }] };
  const spawns = { 511: [{ x: 60, z: 60 }], 630: [{ x: 90, z: 90 }] };
  const run = () => buildCoordsData(fixture, null, warp, spawns, { 511: { ja: "宿" } }, "test").payload;
  assert.deepEqual(run().coords["511"], [4, 5]);
  delete fixture.gatherPoints["630"];
  assert.deepEqual(run().coords["511"], [6, 6]);
  assert.equal(run().kind["511"], "spawn");
});

test("all piecewise dungeon segments keep their forward projection and invert their centers", () => {
  for (const [id, block] of Object.entries(map.blocks)) {
    if (!block.pd_pieces) continue;
    for (const [i, [z, size, start, entrance, virtual]] of block.pd_pieces.entries()) {
      const py = (start + entrance) / 2;
      const world = fromPx(block.center_x, py, block);
      assert.ok(world, id + " piece " + i);
      assert.ok(Math.abs(toPx(...world, block)[1] - py) < 1e-6);
      for (const fraction of [0.01, 0.1, 0.5, 0.9, 0.99]) {
        const wz = z + size * fraction;
        const expected = Math.max(start, Math.min(entrance, virtual + (wz - z) * block.scale));
        assert.equal(toPx(0, wz, block)[1], expected, id + " piece " + i);
      }
      const next = block.pd_pieces[i + 1];
      if (next && z + size > next[0]) {
        const [, y] = toPx(0, (z + size + next[0]) / 2, block);
        assert.ok(y >= start && y <= entrance, id + " connector " + i);
      }
    }
  }
  assert.equal(fromPx(512, -1, map.blocks.st0873), null);
});
