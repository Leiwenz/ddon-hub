import { createHash } from "node:crypto";

// The feed repeats questRewards per enemy. Keep copies within a reward list,
// but don't multiply it by the number of spawns. A variant index is not unique.
export function legacyQuestRecords({ spawns }) {
  const groups = new Map();
  const keys = [];
  for (const row of spawns) {
    const { questId, questTitle, questType, areaId, variantIndex, baseLevel } = row;
    const rewards = (row.questRewards || []).map(({ ItemId, itemName, Num, Rate, rewardType }) =>
      [String(ItemId), itemName, Num, Rate, rewardType]);
    const signature = JSON.stringify([questId, questTitle, questType, areaId, variantIndex, baseLevel, rewards]);
    let group = groups.get(signature);
    if (!group) {
      const key = createHash("sha256").update(signature).digest("hex").slice(0, 16);
      group = { key, questId, questTitle, questType, areaId, variantIndex, baseLevel, rewards, stages: {} };
      groups.set(signature, group);
    }
    keys.push(group.key);
    const counts = group.stages[row.StageId] ??= [0, 0];
    counts[0]++;
    if (Number.isFinite(row.Position?.x) && Number.isFinite(row.Position?.z)) counts[1]++;
  }
  const records = [...groups.values()];
  if (new Set(keys).size !== records.length) throw new Error("Ambiguous Legacy quest keys");
  return { keys, records };
}
