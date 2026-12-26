import { toPx } from "./map-projection.js";

// Legacy's public map uses case-sensitive item types for area references.
// https://legacyddon.com/map/map.js (_gatherItemsPromise)
const types = new Map();
function allow(names, nodes) {
  for (const name of names.split(" ")) {
    if (!types.has(name)) types.set(name, new Set());
    for (const node of nodes) types.get(name).add(node);
  }
}
const levels = (prefix, count = 4) => Array.from({ length: count }, (_, i) => "OM_GATHER_" + prefix + "_LV" + (i + 1));
allow("lumber", levels("TREE"));
allow("ore gemstones", levels("CRST"));
allow("gemstones", [...levels("JWL", 3), "OM_GATHER_TWINKLE"]);
allow("sand", ["OM_GATHER_SAND"]);
allow("shell", ["OM_GATHER_SHELL"]);
allow("liquids", ["OM_GATHER_WATER"]);
allow("plants", ["OM_GATHER_GRASS", "OM_GATHER_FLOWER"]);
allow("mushrooms", ["OM_GATHER_MUSHROOM"]);
allow("fabric thread", ["OM_GATHER_CLOTH"]);
const animal = "furs claws bones feathers hides horns leather meat";
allow(animal, ["OM_GATHER_CORPSE"]);
allow("scrolls", ["OM_GATHER_ANTIQUE", "OM_GATHER_BOOK", "OM_GATHER_ALCHEMY"]);
allow("ingots", ["OM_GATHER_ALCHEMY"]);
allow("other", ["OM_GATHER_ONE_OFF", "OM_GATHER_SHIP", "OM_GATHER_DRAGON"]);
allow(animal + " fabric thread consumable scrolls ingots regional unappraised other", [
  "OM_GATHER_BOX", "CHEST_IRON", "CHEST_BROWN", "CHEST_TREASURE", "CHEST_BRONZE",
  "CHEST_SILVER", "CHEST_GOLD", "CHEST_PURPLE", "CHEST_PEARL", "CHEST_ROUND",
  "CHEST_SEALED_BROWN", "CHEST_SEALED_ORANGE", "CHEST_SEALED_PEARL", "CHEST_SEALED_PURPLE",
  "CHEST_SEALED_TEAL", "OM_GATHER_TREA_IRON", "OM_GATHER_TREA_OLD", "OM_GATHER_TREA_TREE",
  "OM_GATHER_TREA_SILVER", "OM_GATHER_TREA_GOLD", ...levels("KEY"),
]);

function legacyMatches([, , , type, spot, key, pos], node, group, position, area) {
  if (spot) return key === group && pos === position;
  return types.get(type)?.has(node) && (area == null || key == null || key === area);
}

// Used by both the source builder and the map. A missing channel, stage,
// group or position never falls back to an unrelated point.
export function* gatherNodes(map, gather, sid, legacy) {
  const stage = map.stageToBlock[sid];
  const block = map.blocks[stage?.block];
  const rows = gather?.[sid];
  if (!block || !rows) return;
  for (const pt of map.gatherPoints[stage.stageNo] || []) {
    const [node, group, pos, x, z] = pt;
    const area = legacy && String(sid) === "1" ? gather.lestaniaGatheringGroupToArea?.[group] : null;
    const items = legacy
      ? rows.filter(row => legacyMatches(row, node, group, pos, area))
      : rows[group + ":" + pos];
    if (!items?.length) continue;
    const [px, py] = toPx(x, z, block);
    if (px >= -20 && px <= block.img_width + 20 && py >= -20 && py <= block.img_height + 20) {
      yield { pt, items };
    }
  }
}
