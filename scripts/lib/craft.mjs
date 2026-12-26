import { createHash } from "node:crypto";
import { LEGACY_BASE, REVIVAL_BASE, fetchJson, mapConcurrent } from "./sources.mjs";

const CRAFT_CATEGORY_NAMES = {
  "1": "单手剑", "2": "盾牌", "3": "弓", "4": "法杖", "5": "大盾", "6": "法棒",
  "7": "匕首", "8": "大杖", "9": "魔弓", "10": "双手剑", "11": "炼金护手", "12": "灵枪",
  "13": "头部防具", "14": "胴部防具", "15": "腕部防具", "16": "脚部防具",
  "17": "胴部内衬", "18": "脚部内衬", "19": "披风", "20": "饰品", "21": "提灯",
  "22": "套装外观", "23": "消耗品", "24": "特殊箭矢", "25": "加工素材", "26": "特殊制作",
  "27": "家具与家居", "28": "魔剑",
};

export function buildCraftData(craftRaw, gradeRaw, capturedAt, allItems = new Map()) {
  const craft = [];
  const craftMade = new Set();
  const craftMats = new Set();
  for (const cat of craftRaw || []) {
    const cid = cat.Category;
    for (const r of cat.RecipeList || []) {
      const iid = String(r.ItemID);
      const mats = (r.CraftMaterialList || []).map((m) => [String(m.ItemId), m.Num ?? 1]);
      craft.push({
        c: cid,
        id: iid,
        n: r.Num ?? 1,
        ...(r.IsHide ? { hidden: true } : {}),
        t: r.Time,
        cost: r.Cost,
        r: r.NeedRank,
        m: mats,
      });
      craftMade.add(iid);
      for (const m of mats) craftMats.add(m[0]);
    }
  }

  const gradeup = [];
  const baseOf = {};
  const starOf = {};
  let chains = 0;

  for (const cat of gradeRaw || []) {
    const cid = cat.Category;
    const rl = cat.RecipeList || [];
    const byItem = new Map();
    const targets = new Set();
    for (const r of rl) {
      byItem.set(String(r.ItemID), r);
      targets.add(String(r.GradeupItemID));
    }
    for (const start of byItem.keys()) {
      if (targets.has(start)) continue;
      const chain = [];
      const seen = new Set();
      let cur = start;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        chain.push(cur);
        const nxt = byItem.get(cur);
        cur = nxt ? String(nxt.GradeupItemID) : null;
      }
      chains++;
      // Only treat steps sharing the same base Japanese item name (or unnamed upgrade tiers)
      // as star-upgrade chains; cross-item conversions (e.g. color swaps) keep independent names/groups.
      const jaOf = (id) => allItems.get(id)?.ja || "";
      let curBase = chain[0];
      let curStar = 0;
      for (let i = 0; i < chain.length; i++) {
        if (i > 0) {
          const prevJa = jaOf(chain[i - 1]);
          const nextJa = jaOf(chain[i]);
          if (prevJa && nextJa && prevJa !== nextJa) {
            curBase = chain[i];
            curStar = 0;
          } else {
            curStar++;
          }
        }
        baseOf[chain[i]] = curBase;
        starOf[chain[i]] = curStar;
      }
      for (let i = 0; i < chain.length - 1; i++) {
        const src = chain[i];
        const dst = chain[i + 1];
        const r = byItem.get(src);
        const mats = (r.CraftMaterialList || []).map((m) => [String(m.ItemId), m.Num ?? 1]);
        gradeup.push({
          c: cid,
          f: src,
          t: dst,
          star: starOf[dst] || 0,
          cost: r.Cost,
          m: mats,
        });
      }
    }
  }

  const steps = gradeRaw.reduce((sum, cat) => sum + cat.RecipeList.length, 0);
  if (gradeup.length !== steps) throw new Error(`Revival gradeup chain mismatch: ${gradeup.length}/${steps}`);

  const starBaseOut = {};
  const starOfOut = {};
  for (const [k, v] of Object.entries(starOf)) {
    if (v > 0) {
      starOfOut[k] = v;
      starBaseOut[k] = baseOf[k];
    }
  }

  return {
    capturedAt,
    source: {
      craft: `${REVIVAL_BASE}CraftingRecipes.json`,
      gradeup: `${REVIVAL_BASE}CraftingRecipesGradeUp.json`,
      legacyCraft: `${LEGACY_BASE}recipes`,
    },
    legend:
      "Revival 合成与强化来自 Revival 官方 Wiki，Legacy 原生合成来自 LegacyDDON 配方接口。强化的星级按 Revival 强化链位置推导（基础 → ★ → ★★ → ★★★ → ★★★★）。Rising 合成与强化及 Legacy 强化使用 Revival 参考表。",
    categoryNames: CRAFT_CATEGORY_NAMES,
    craft,
    gradeup,
    starBase: starBaseOut,
    starOf: starOfOut,
    stats: {
      craftCategories: (craftRaw || []).length,
      recipes: craft.length,
      madeItems: craftMade.size,
      materialItems: craftMats.size,
      gradeupCategories: (gradeRaw || []).length,
      chains,
      gradeupSteps: gradeup.length,
    },
  };
}

// A batch with no matches returns HTTP 404. Include a known product last so
// truncated queries or a failed batch cannot masquerade as a successful scan.
const CONTROL = "34";
export async function fetchLegacyCraft(craft, items, fetchOpts, request = fetchJson) {
  if (!items?.[CONTROL]) throw new Error("Missing Legacy item index or recipe control");
  const products = new Set(craft.map(r => String(r.id)));
  for (const [id, item] of Object.entries(items)) {
    if (!/^\d+$/.test(id) || String(item?.itemId) !== id) throw new Error("Invalid Legacy item index");
    products.add(id);
  }
  products.delete(CONTROL);
  const ids = [...products];
  const batches = [];
  for (let i = 0; i < ids.length; i += 499) batches.push([...ids.slice(i, i + 499), CONTROL]);

  const payloads = await mapConcurrent(batches, 2, async (batch, index) => {
    const query = batch.join(",");
    const hash = createHash("sha256").update(query).digest("hex");
    const payload = await request(`${LEGACY_BASE}recipes?ids=${query}`, fetchOpts(`legacy-recipes-${hash}.json`));
    const rows = payload?.recipes;
    // The count is for matched products, including those with multiple recipes.
    if (!Array.isArray(rows?.[CONTROL]) || !rows[CONTROL].length ||
        payload.count !== Object.keys(rows).length || Object.keys(rows).some(id => !batch.includes(id))) {
      throw new Error(`Incomplete Legacy recipe batch ${index + 1}`);
    }
    return rows;
  });

  const recipes = [];
  const seen = new Set();
  const control = JSON.stringify(payloads[0]?.[CONTROL]);
  for (const rows of payloads) {
    if (JSON.stringify(rows[CONTROL]) !== control) throw new Error("Inconsistent Legacy recipe control");
    for (const [id, entries] of Object.entries(rows)) {
      if (!Array.isArray(entries) || !entries.length) throw new Error(`Invalid Legacy recipe group ${id}`);
      if (id === CONTROL && rows !== payloads[0]) continue;
      for (const r of entries) {
        if (String(r?.itemId) !== id || r.type !== "craft" || !Array.isArray(r.materials) ||
            !Number.isSafeInteger(r.recipeId) || seen.has(r.recipeId)) {
          throw new Error(`Invalid or duplicate Legacy recipe for ${id}`);
        }
        seen.add(r.recipeId);
        recipes.push({
          c: r.category, id, n: r.num ?? 1, t: r.time, cost: r.cost, r: r.needRank,
          ...(r.isHide ? { hidden: true } : {}),
          ...(r.unlockId ? { unlockId: r.unlockId } : {}),
          m: r.materials.map(m => [String(m.itemId), m.num ?? 1]),
        });
      }
    }
  }
  return recipes;
}
