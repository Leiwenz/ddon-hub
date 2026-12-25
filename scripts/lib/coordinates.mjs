import { MANUAL_COORDS, inMapRange } from "./sources.mjs";
import { toPx } from "../../web/js/map-projection.js";

// The original in-game samples are independent of the map viewer's entrance
// positions. Keep the measured values and the original three-cell tolerance.
const GAME_SAMPLES = [
  ["92", "死王の迷宮", 383, 154],
  ["502", "いつわりの遺構", 268, 751],
  ["425", "藤棚の枯井戸", 186, 399],
  ["516", "王家の隠れ道", 241, 729],
  ["511", "ピレモス旅人宿", 361, 873],
];

function uniqueStageNames(stages) {
  const byName = new Map();
  for (const [sid, row] of Object.entries(stages)) {
    const name = row.ja?.trim();
    if (name) byName.set(name, byName.has(name) ? null : sid);
  }
  return byName;
}

function* specialEntrances(data) {
  const rows = data?.connections || data || [];
  if (Array.isArray(rows)) {
    for (const row of rows) yield [row.from_map || row.field || row.map, row];
  } else {
    for (const [field, items] of Object.entries(rows)) {
      if (Array.isArray(items)) for (const row of items) yield [field, row];
    }
  }
}

function gridAt(block, x, z) {
  if (!block?.scale || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const [px, py] = toPx(x, z, block);
  const gx = Math.floor(px / 10), gy = Math.floor(py / 10);
  return inMapRange(gx, gy, block) ? [gx, gy] : null;
}

// Average in map space. A procedural dungeon can have several different
// projection segments, so projecting the average world position is incorrect.
function centerOf(block, points) {
  let x = 0, y = 0, count = 0;
  for (const [wx, wz] of points) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) continue;
    const [px, py] = toPx(wx, wz, block);
    if (!inMapRange(Math.floor(px / 10), Math.floor(py / 10), block)) continue;
    x += px;
    y += py;
    count++;
  }
  return count ? [Math.floor(x / count / 10), Math.floor(y / count / 10)] : null;
}

export function buildCoordsData(map, special, landmarks, spawnPoints, stages, capturedAt) {
  const { blocks, stageToBlock, connections, gatherPoints } = map;
  const byName = uniqueStageNames(stages);
  const coords = {}, kind = {}, continent = {}, sourceBlock = {};
  function record(sid, field, point, source) {
    if (!sid || !point || coords[sid] || !blocks[field]) return;
    coords[sid] = point;
    kind[sid] = source;
    continent[sid] = blocks[field].continent;
    sourceBlock[sid] = field;
  }

  // Use the same target StageId as the map popup. Field entrances take
  // precedence over internal exits. In a tie retain the first source record.
  for (const mainland of [true, false]) {
    for (const [field, rows] of Object.entries(connections)) {
      if (field.startsWith("field") !== mainland) continue;
      for (const [x, z, target, , sid] of rows) {
        if (!sid || target === field || target.startsWith("field")) continue;
        if (stageToBlock[sid]?.block !== target) continue;
        record(sid, field, gridAt(blocks[field], x, z), mainland ? "entrance" : "entrance-block");
      }
    }
  }

  for (const [field, row] of specialEntrances(special)) {
    const target = blocks[row.to_map];
    const key = row.to_stage == null ? "" : "st" + String(row.to_stage).padStart(4, "0");
    const sid = key ? target?.stage_ids?.[key] : byName.get(row.name_jp?.trim());
    if (!sid || (row.to_map && stageToBlock[sid]?.block !== row.to_map)) continue;
    record(sid, field, gridAt(blocks[field], row.x, row.z), "special");
  }
  for (const [field, rows] of Object.entries(landmarks || {})) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const sid = byName.get(row.name_jp?.trim());
      // A warp inside a dungeon can carry the name of its destination.
      // Its position still belongs to the origin, not to that named stage.
      const stage = stageToBlock[sid];
      if (!stage || stage.block !== field || (row.stage_no != null && String(row.stage_no) !== stage.stageNo)) continue;
      record(sid, field, gridAt(blocks[field], row.x, row.z), "landmark");
    }
  }
  for (const [sid, { block: field, stageNo }] of Object.entries(stageToBlock)) {
    const block = blocks[field];
    if (coords[sid] || !block || block.serverOnly) continue;
    // Gathering files use the map stage number. Legacy spawns use the game ID.
    const points = stageNo && gatherPoints[stageNo];
    if (points?.length) {
      record(sid, field, centerOf(block, points.map(p => [p[3], p[4]])), "gather");
    }
    if (!coords[sid] && spawnPoints[sid]?.length) {
      record(sid, field, centerOf(block, spawnPoints[sid].map(p => [p.x, p.z])), "spawn");
    }
  }
  for (const [sid, info] of Object.entries(MANUAL_COORDS)) {
    coords[sid] = [...info.xy];
    kind[sid] = "manual";
    continent[sid] = info.continent;
    sourceBlock[sid] = stageToBlock[sid]?.block || null;
  }

  const benchResults = GAME_SAMPLES.map(([sid, jp, wx, wy]) => {
    const got = coords[sid] || null;
    const ok = Boolean(got && Math.abs(got[0] - wx) <= 3 && Math.abs(got[1] - wy) <= 3);
    return { jp, sid, got, want: [wx, wy], ok };
  });
  const count = type => Object.values(kind).filter(value => value === type).length;
  return {
    payload: {
      capturedAt,
      source: "edelarrow/ddo-map-viewer-normal-channels（map_params / connections / specialConnections / landmarks / gatherPoints）、Legacy 任务及警戒刷点、游戏实测",
      legend: "按游戏 StageId 查询，以 sourceBlock 指定的底图为准。entrance 为大地图入口，entrance-block 为室内入口，多入口取同类首个有效点。special 为特殊入口，landmark 为地标，gather / spawn 分别为采集点和刷点的投影均值，manual 为实测覆写。均值仅供定位参考。",
      unit: "grid",
      coords, kind, continent, sourceBlock,
    },
    stats: {
      total: Object.keys(coords).length,
      landmarkHits: count("landmark"), gatherHits: count("gather"), spawnHits: count("spawn"), benchResults,
    },
  };
}
