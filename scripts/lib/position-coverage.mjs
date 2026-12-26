import { createHash } from "node:crypto";
import { mapConcurrent } from "./sources.mjs";

// Match store.js indexPositions. The outer key is GroupId, independent of LayerNo.
function positionKeys(data) {
  const keys = new Set();
  for (const [groupId, group] of Object.entries(data || {})) {
    const points = Array.isArray(group) ? group : group?.spawns;
    if (!Array.isArray(points)) continue;
    for (const [index, point] of points.entries()) {
      if (point?.Position) keys.add(`${groupId}|${point.posIdx ?? index}`);
    }
  }
  return keys;
}

export async function refreshPositionCoverage(mapSpawns, mapMeta, assetTree, previous, readPositions) {
  const variants = [];
  const required = new Map();
  const stageNo = row => String(mapMeta.stageToBlock[row[1]]?.stageNo ?? "");
  const key = row => `${row[5]}|${row[6]}`;
  for (const [server, data] of Object.entries(mapSpawns.servers)) {
    for (const [name, variant] of Object.entries(data.variants)) {
      delete variant.unmapped;
      if (server === "legacy" && (name === "quest" || name === "caution")) continue;
      variants.push(variant);
      for (const row of variant.spawns) {
        const id = stageNo(row);
        if (!/^\d+$/.test(id)) continue;
        if (!required.has(id)) required.set(id, new Set());
        required.get(id).add(key(row));
      }
    }
  }

  // GitHub's fallback listing has paths only. Fresh checks still work, but
  // without a blob version we cannot reuse or persist evidence for that file.
  const versions = new Map();
  if (!assetTree?.truncated) {
    for (const { path, sha, type } of assetTree?.tree || []) {
      const id = /^resources\/enemyPositions\/(\d+)\.json$/.exec(path)?.[1];
      if (id && (!type || type === "blob") && /^[a-f0-9]{40}$/i.test(sha)) versions.set(id, sha);
    }
  }
  const coverage = {};
  const missing = new Map();
  const stats = { stages: required.size, reused: 0, checked: 0, unavailable: 0, unmapped: 0 };
  await mapConcurrent([...required], 4, async ([id, keys]) => {
    const sha = versions.get(id);
    const sorted = [...keys].sort();
    const digest = createHash("sha256").update(JSON.stringify(sorted)).digest("base64url");
    const old = previous?.[id];
    let absent;
    if (sha && old?.[0] === sha && old[1] === digest &&
        Array.isArray(old[2]) && old[2].every(k => keys.has(k))) {
      absent = old[2];
      stats.reused++;
    } else {
      let data;
      try {
        data = await readPositions(id);
      } catch {
        data = null;
      }
      const available = positionKeys(data);
      if (!available.size) {
        stats.unavailable++;
        return;
      }
      stats.checked++;
      absent = sorted.filter(k => !available.has(k));
    }
    if (sha) coverage[id] = [sha, digest, absent];
    if (absent.length) missing.set(id, new Set(absent));
  });

  // Cache keys rather than row numbers. Row order and multiplicity can change
  // independently across channels even when the union of requested keys is stable.
  for (const variant of variants) {
    for (const [index, row] of variant.spawns.entries()) {
      if (!missing.get(stageNo(row))?.has(key(row))) continue;
      (variant.unmapped ??= []).push(index);
      stats.unmapped++;
    }
  }
  mapSpawns.positionCoverage = coverage;
  return stats;
}
