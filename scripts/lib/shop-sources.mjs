import { parseCsvObjects } from "./sources.mjs";
import { mergeVariantMaps, parseShopsJson, parseSpecialShopsJson } from "./item-sources.mjs";
import { toPx } from "../../web/js/map-projection.js";

// All three public map viewers use the number in stNNNN to select NPCs.
// Resolve it through the canonical map index, never by matching an XY rectangle.
function shopStages(mapMeta) {
  const stages = new Map();
  for (const [stage, { block, stageNo }] of Object.entries(mapMeta.stageToBlock)) {
    if (stageNo == null || mapMeta.blocks[block]?.serverOnly) continue; // Synthetic Void reuses st0100.
    const key = String(stageNo);
    stages.set(key, stages.has(key) ? null : { stage, block });
  }
  return stages;
}

// Rising's map.js isAccessibleShopStage explicitly excludes these stages.
const RISING_HIDDEN = new Set(["3602", "471", "472"]);

export function buildShopSources(mapMeta, zhNpc, data, revChannels) {
  const names = new Map(parseCsvObjects(data.npcNamesCsv).map(row => [row.keys.replace(/^NPC_NAME_/, ""), row]));
  const stages = shopStages(mapMeta);
  const shops = [];
  function owners(server, kind, positions, channels) {
    const result = new Map();
    const available = channels.map(([key, raw]) => [key, new Set(kind === "shop"
      ? raw.filter(s => s.Data?.GoodsParamList?.length).map(s => s.ShopId)
      : raw.shops.filter(s => s.categories?.some(c =>
        c.appraisals?.some(a => a.pool?.length))).map(s => s.shop_type))]);
    for (const [stageNo, rows] of Object.entries(positions)) {
      if (server === "rising" && RISING_HIDDEN.has(stageNo)) continue;
      const place = stages.get(stageNo);
      for (const row of rows) {
        const id = kind === "shop" ? row.ShopId : row.ShopTypeName;
        const active = available.filter(([, ids]) => ids.has(id));
        if (!active.length) continue;
        const variants = active.map(([key]) => key).filter(Boolean);
        const { x, z } = row.Position || {};
        const label = names.get(String(row.NpcId));
        const npc = zhNpc[label?.ja] || label?.ja || row.NpcName || label?.en || `NPC #${row.NpcId}`;
        if (!result.has(id)) result.set(id, []);
        result.get(id).push({ npc });
        if (!place || !Number.isFinite(x) || !Number.isFinite(z)) continue;
        // Revival publishes a separate set of map pins rounded to one decimal.
        // Function entries alone include placeholders with no corresponding pin.
        if (server === "revival" && !data.revShopPins[stageNo]?.some(pin =>
          pin.sid === id && Math.abs(pin.x - x) <= 0.05 && Math.abs(pin.z - z) <= 0.05)) continue;
        const block = mapMeta.blocks[place.block];
        const [px, py] = toPx(x, z, block);
        if (!(px >= 0 && px <= block.img_width && py >= 0 && py <= block.img_height)) continue;
        const pin = [place.block, x, z, npc, id, place.stage, server, variants, kind, row.NpcId];
        if (x === 0 && z === 0 && row.Position.y === 0) pin.push("origin");
        shops.push(pin);
      }
    }
    return result;
  }

  function normal(server, positions, channels) {
    const byId = owners(server, "shop", positions, channels);
    const parsed = channels.map(([key, raw]) => [key, parseShopsJson(raw, byId)]);
    return parsed[0]?.[0] === null ? parsed[0][1] : mergeVariantMaps(parsed);
  }

  const rising = Object.entries(data.rising);
  const risingSpecial = rising.map(([key, raw]) => [key, raw.spec]);
  owners("rising", "exchange", data.risingSpecialPins, risingSpecial);
  owners("legacy", "exchange", data.legacySpecialPins, [[null, data.legSpecShops]]);
  return {
    shops,
    revival: {
      shop: normal("revival", data.shopsFunc, revChannels),
      exchange: parseSpecialShopsJson(data.revSpecShops),
    },
    rising: {
      shop: normal("rising", data.risingShopPins, rising.map(([key, raw]) => [key, raw.shops])),
      exchange: mergeVariantMaps(risingSpecial.map(([key, raw]) => [key, parseSpecialShopsJson(raw)])),
    },
    legacy: {
      shop: normal("legacy", data.legacyShopPins, [[null, data.legShops]]),
      exchange: parseSpecialShopsJson(data.legSpecShops),
    },
  };
}
