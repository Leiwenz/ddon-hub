// These keys identify catalogue entries, independent of sort order or translation.
export const entryCategories = {
  enemies: "怪物", materials: "素材与物品", skills: "职业技能",
  weapons: "武器", armors: "防具", accessories: "首饰",
  quests: "任务", craft: "合成配方", gradeup: "强化配方",
  map: "地图与区域", builder: "公开配装",
};

export const questEntryId = quest => `${quest.type}:${quest.group}:${quest.id}`;
export const mapEntryId = (block, stage) => stage ? block + ":" + stage : block;
export const gradeEntryId = row => row.f + ">" + row.t;

export function equipmentCategory(item) {
  if (item.kind === "weapon") return "weapons";
  return ["accessory", "jewelry"].includes(item.slot) ? "accessories" : "armors";
}

// The source has no recipe ID. Use the actual ingredients and output rather
// than the display number, which may change when another recipe is inserted.
function recipeSignature(row) {
  const inputs = (row.m || []).map(([id, qty]) => id + "x" + qty).sort().join(",");
  return [row.id, inputs, row.n ?? 1, row.unlockId || 0].join(":");
}

export function recipeEntryId(row, siblings, legacy) {
  const signature = recipeSignature(row);
  let ordinal = 1;
  for (const other of siblings) {
    if (other === row) break;
    if (recipeSignature(other) === signature) ordinal++;
  }
  return (legacy ? "l:" : "r:") + signature + ":" + ordinal;
}
