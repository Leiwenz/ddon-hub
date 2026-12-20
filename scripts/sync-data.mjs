#!/usr/bin/env node
/**
 * Self-contained three-server data sync pipeline for ddon-hub.
 *
 * Fetches live tables from:
 *   - DDON Revival (live.ddon.org/datas)
 *   - DDO Rising   (edelarrow/map-spawns: Normal Channels + Channel 4)
 *   - LegacyDDON   (legacyddon.com/api: enemyspawn, quest-spawns, caution-spawns, gathering, shops, specialshops, recipes)
 *   - Map coords   (edelarrow/ddo-map-viewer-normal-channels)
 *   - Equipment and quests (pacampbell/ddon-reference, optional Legacy items)
 *
 * Uses repo-local `data/zh-dict.json` (no external ~/Downloads or ~/.dsh paths).
 * Always fetches fresh live data by default. Pass `--cache-dir <dir>` only for local debugging.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildBuilderData, buildEquipment, buildQuests, buildServerQuestData } from "./lib/catalogues.mjs";
import { buildTranslationIndex, extractTranslations, localizeTerms, questWithTranslation } from "./lib/translations.mjs";
import {
  ARROWGENE_ITEMLIST,
  ARROWGENE_SKILL_DATA,
  FORMAL_STAGE_ZH,
  LEGACY_BASE,
  LEGACY_BOARD_URL,
  MANUAL_COORDS,
  MAP_BASE,
  REVIVAL_BASE,
  RISING_BASE,
  continentOfArea,
  fetchJson,
  fetchMapAssetTree,
  fetchReferenceArchive,
  fetchRevivalEvents,
  fetchText,
  fetchTranslations,
  findContainingField,
  formatEnemyId,
  inMapRange,
  lookupNameEntry,
  mapConcurrent,
  parseCsv,
  parseCsvObjects,
  resolveMonsterZh,
  resolveStageZh,
  toGrid,
  writeJsonAtomic,
} from "./lib/sources.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "src", "servers");
const ZH_DICT_PATH = path.join(ROOT, "data", "zh-dict.json");
const ZH_QUESTS_PATH = path.join(ROOT, "data", "zh-quests.json");
const CRAFT_CATEGORY_NAMES = {
  "1": "单手剑", "2": "盾牌", "3": "弓", "4": "法杖", "5": "大盾", "6": "法棒",
  "7": "匕首", "8": "大杖", "9": "魔弓", "10": "双手剑", "11": "炼金护手", "12": "灵枪",
  "13": "头部防具", "14": "胴部防具", "15": "腕部防具", "16": "脚部防具",
  "17": "胴部内衬", "18": "脚部内衬", "19": "披风", "20": "饰品", "21": "提灯",
  "22": "套装外观", "23": "消耗品", "24": "特殊箭矢", "25": "加工素材", "26": "特殊制作",
  "27": "家具与家居", "28": "魔剑",
};

function parseArgs(argv) {
  let cacheDir = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--cache-dir" && argv[i + 1]) {
      cacheDir = path.resolve(argv[i + 1]);
      i++;
    }
  }
  return { cacheDir };
}

function normalizeChance(raw) {
  const num = Number(raw || 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const ratio = num <= 1 ? num : Math.min(1, num / 100);
  return Number(ratio.toFixed(4));
}

function parseSpawn(spawn, ensureMonster, ensureStage, ensureItem) {
  const cols = spawn?.schemas?.enemies;
  if (!Array.isArray(cols) || !Array.isArray(spawn?.enemies)) {
    throw new Error("Invalid EnemySpawn schema");
  }
  const colIdx = Object.fromEntries(cols.map((name, idx) => [name, idx]));
  const tables = new Map();
  for (const t of spawn.dropsTables || []) {
    tables.set(String(t.id), t);
  }

  const spots = [];
  const usedMonsters = new Set();
  const usedStages = new Set();

  for (const row of spawn.enemies) {
    const mid = formatEnemyId(row[colIdx.EnemyId]);
    const sid = String(row[colIdx.StageId]);
    const tid = row[colIdx.DropsTableId];
    const dropIds = tid && tables.has(String(tid)) ? [tid] : [];
    const lv = row[colIdx.Lv];
    spots.push([
      mid,
      sid,
      lv,
      lv,
      row[colIdx.RepopCount] || 1,
      row[colIdx.Experience] || 0,
      dropIds,
    ]);
    usedMonsters.add(mid);
    usedStages.add(sid);
    ensureMonster(mid);
    ensureStage(sid);
  }

  const usedTables = {};
  const usedItems = new Set();
  for (const s of spots) {
    for (const tid of s[6]) {
      const key = String(tid);
      if (usedTables[key] || !tables.has(key)) continue;
      const t = tables.get(key);
      const items = [];
      for (const it of t.items || []) {
        const iid = String(it[0]);
        ensureItem(iid);
        usedItems.add(iid);
        items.push([iid, it[1], it[2], normalizeChance(it[5])]);
      }
      usedTables[key] = { name: t.name || "", items };
    }
  }

  return {
    spots,
    drops: usedTables,
    stats: {
      monsters: usedMonsters.size,
      locations: usedStages.size,
      spots: spots.length,
      drops: Object.keys(usedTables).length,
      items: usedItems.size,
    },
  };
}

function parseLegacyExtraSpawns(payload, dropKey, idPrefix, ensureMonster, ensureStage, ensureItem) {
  if (!Array.isArray(payload?.spawns)) {
    throw new Error(`Invalid Legacy ${idPrefix} spawn schema`);
  }

  const spots = [];
  const drops = {};
  const tableIds = new Map();
  const usedMonsters = new Set();
  const usedStages = new Set();
  const usedItems = new Set();

  for (const spawn of payload.spawns) {
    const mid = formatEnemyId(spawn.EnemyId);
    const sid = String(spawn.StageId);
    const lv = spawn.Lv;
    const items = [];
    for (const d of spawn[dropKey] || []) {
      const iid = String(d.ItemId);
      let min = 1;
      let max = 1;
      if (Number.isFinite(d.Num)) {
        min = max = d.Num;
      } else if (typeof d.Num === "string") {
        const range = d.Num.match(/^\s*(\d+)\s*-\s*(\d+)\s*$/);
        if (range) {
          min = Number(range[1]);
          max = Number(range[2]);
        }
      }
      const rate = Number(Math.min(1, Math.max(0, Number(d.Rate || 0) / 100)).toFixed(4));
      items.push([iid, min, max, rate]);
      usedItems.add(iid);
      ensureItem(iid);
    }

    const dropIds = [];
    if (items.length > 0) {
      const signature = JSON.stringify(items.map((item) => JSON.stringify(item)).sort());
      let tid = tableIds.get(signature);
      if (tid === undefined) {
        tid = `${idPrefix}${tableIds.size + 1}`;
        tableIds.set(signature, tid);
        drops[tid] = { name: "", items };
      }
      dropIds.push(tid);
    }

    spots.push([mid, sid, lv, lv, 1, spawn.Experience || 0, dropIds]);
    usedMonsters.add(mid);
    usedStages.add(sid);
    ensureMonster(mid);
    ensureStage(sid);
  }

  return {
    spots,
    drops,
    stats: {
      monsters: usedMonsters.size,
      locations: usedStages.size,
      spots: spots.length,
      drops: tableIds.size,
      items: usedItems.size,
    },
  };
}

function packMapSpawns(payload, spots) {
  const cols = Object.fromEntries(payload.schemas.enemies.map((name, i) => [name, i]));
  return {
    spawns: payload.enemies.map((row, i) => {
      const [mid, sid, lv, , , , [dropId = 0]] = spots[i];
      const flags = (row[cols.IsBossGauge] ? 1 : 0)
        | (row[cols.IsAreaBoss] ? 2 : 0)
        | (row[cols.IsBloodOrbEnemy] ? 4 : 0)
        | (row[cols.IsHighOrbEnemy] ? 8 : 0);
      return [
        mid, sid, lv, dropId,
        row[cols.LayerNo], row[cols.GroupId], row[cols.PositionIndex],
        flags, row[cols.SpawnTime] || "",
      ];
    }),
  };
}

function packLegacyMapSpawns(payload, spots, labelKey) {
  const spawns = [];
  for (const [i, spawn] of payload.spawns.entries()) {
    const { x, z } = spawn.Position || {};
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const [mid, sid, lv, , , , [dropId = 0]] = spots[i];
    spawns.push([
      mid, sid, lv, dropId, Math.round(x), Math.round(z),
      spawn.IsBossGauge ? 1 : 0, spawn[labelKey] || "",
      ...(labelKey === "questTitle" ? [spawn.questId ?? null, spawn.areaId || ""] : []),
    ]);
  }
  return { spawns };
}

function buildCraftData(craftRaw, gradeRaw, capturedAt, allItems = new Map()) {
  const craft = [];
  const craftMade = new Set();
  const craftMats = new Set();
  for (const cat of craftRaw || []) {
    const cid = cat.Category;
    for (const r of cat.RecipeList || []) {
      const iid = String(r.ItemID);
      const mats = (r.CraftMaterialList || []).map((m) => [String(m.ItemId), m.Num || 1]);
      craft.push({
        c: cid,
        id: iid,
        n: r.Num || 1,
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
        const mats = (r.CraftMaterialList || []).map((m) => [String(m.ItemId), m.Num || 1]);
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

async function fetchLegacyCraft(craft, fetchOpts) {
  const productIds = new Set(craft.map((r) => r.id));
  productIds.add("34");
  const ids = [...productIds];
  const batches = [];
  for (let i = 0; i < ids.length; i += 100) {
    batches.push(ids.slice(i, i + 100));
  }

  const payloads = await mapConcurrent(batches, 4, async (batch, index) => {
    const query = batch.join(",");
    const hash = createHash("sha256").update(query).digest("hex");
    try {
      return await fetchJson(`${LEGACY_BASE}recipes?ids=${query}`, fetchOpts(`legacy-recipes-${hash}.json`, { optional: true }));
    } catch (err) {
      console.warn(`[warn] Legacy recipes batch ${index + 1} failed: ${err.message}`);
      return null;
    }
  });

  const recipes = [];
  const seen = new Set();
  for (const payload of payloads) {
    if (!payload) continue;
    const entries = Object.values(payload.recipes ?? payload.byItem ?? payload.items ?? payload);
    for (const r of entries.flatMap((entry) => entry?.recipes ?? entry)) {
      if (r?.type !== "craft" || r.isHide || r.itemId == null) continue;
      const recipe = {
        c: r.category,
        id: String(r.itemId),
        n: r.num || 1,
        t: r.time,
        cost: r.cost,
        r: r.needRank,
        m: (Array.isArray(r.materials) ? r.materials : []).map((m) => [String(m.itemId), m.num || 1]),
      };
      const key = r.recipeId == null || r.recipeId === "" ? JSON.stringify(recipe) : `id:${r.recipeId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      recipes.push(recipe);
    }
  }
  return recipes;
}

function buildShopOwnership(shopsFunc, npcIdMap, npcEn2Ja, zhNpc, mapParams, blocks) {
  const npcLabel = (nid) => {
    const en = npcIdMap.get(String(nid));
    if (!en) return `NPC #${nid}`;
    const ja = npcEn2Ja.get(en);
    if (!ja) return en;
    return zhNpc[ja] || ja;
  };

  const shopOwner = new Map();
  const shops = [];
  for (const entries of Object.values(shopsFunc || {})) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries) {
      const sid = e.ShopId;
      const nid = String(e.NpcId);
      const pos = e.Position || {};
      const wx = Number(pos.x || 0);
      const wz = Number(pos.z || 0);
      const field = findContainingField(wx, wz, mapParams);
      const v = field ? mapParams[field] : null;
      const item = { npc: npcLabel(nid) };
      if (v) {
        item.xy = toGrid(wx, wz, v);
        item.conti = continentOfArea(v.quest_area_id);
      }
      if (Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
        const block = Object.hasOwn(blocks, field) ? field : findContainingField(wx, wz, blocks);
        if (block) shops.push([block, wx, wz, item.npc, sid]);
      }
      if (!shopOwner.has(sid)) shopOwner.set(sid, []);
      shopOwner.get(sid).push(item);
    }
  }
  return { shopOwner, shops };
}

function collectDropsForServer(serverObj) {
  const variants = [];
  const hasVariants = Boolean(serverObj.variants && Object.keys(serverObj.variants).length > 0);
  if (hasVariants) {
    for (const [vkey, vdata] of Object.entries(serverObj.variants)) {
      if (vdata && Array.isArray(vdata.spots) && vdata.spots.length > 0) {
        variants.push([vkey, vdata]);
      }
    }
  } else {
    variants.push(["default", serverObj]);
  }

  // Keep each variant's drop rate and stage count isolated so single-variant filtering
  // never shows distorted cross-variant rates or alphabetical variant order (e.g. br/channel4 before normal).
  const variantOrder = variants.map(([vkey]) => vkey);
  const variantRank = new Map(variantOrder.map((vkey, idx) => [vkey, idx]));

  // itemId -> Map("mid|vkey", { stages: Set<sid>, chance: number })
  const byItem = new Map();
  for (const [vkey, vdata] of variants) {
    for (const sp of vdata.spots) {
      const mid = sp[0];
      const sid = String(sp[1]);
      for (const tid of sp[6] || []) {
        const table = vdata.drops[String(tid)];
        if (!table) continue;
        for (const it of table.items || []) {
          const iid = String(it[0]);
          const chance = normalizeChance(it[3]);
          let bucket = byItem.get(iid);
          if (!bucket) {
            bucket = new Map();
            byItem.set(iid, bucket);
          }
          const k = `${mid}|${vkey}`;
          let info = bucket.get(k);
          if (!info) {
            info = { mid, vkey, stages: new Set(), chance: 0 };
            bucket.set(k, info);
          }
          info.stages.add(sid);
          if (chance > info.chance) info.chance = chance;
        }
      }
    }
  }

  const out = new Map();
  for (const [iid, bucket] of byItem.entries()) {
    const entries = [...bucket.values()]
      .sort((a, b) => (variantRank.get(a.vkey) ?? 99) - (variantRank.get(b.vkey) ?? 99) || b.chance - a.chance)
      .map((info) => {
        const entry = {
          k: "drop",
          m: info.mid,
          n: info.stages.size,
          c: info.chance,
        };
        if (hasVariants) {
          entry.v = [info.vkey];
        }
        return entry;
      });
    out.set(iid, entries);
  }
  return out;
}

function parseGatherCsv(csvText) {
  const rows = parseCsvObjects(csvText);
  // itemId -> Map("sid|gid", [qmin, qmax])
  const byItem = new Map();
  const gather = {};
  for (const row of rows) {
    const iid = String(row.ItemId || "").trim();
    if (!iid) continue;
    const sid = String(row.StageId || "").trim();
    const gid = String(row.GroupId || "").trim();
    const qmin = Number.parseInt(row.ItemNum || "0", 10) || 0;
    const qmax = Number.parseInt(row.MaxItemNum || "0", 10) || 0;
    const posId = String(row.PosId || "").trim();
    if (sid && gid && posId) {
      const nodes = (gather[sid] ??= {});
      const chance = Math.round(Number(row.DropChance) * 100) / 100;
      (nodes[`${gid}:${posId}`] ??= []).push([iid, qmin, qmax, chance]);
    }
    let m = byItem.get(iid);
    if (!m) {
      m = new Map();
      byItem.set(iid, m);
    }
    m.set(`${sid}|${gid}`, [qmin, qmax]);
  }

  const out = new Map();
  for (const [iid, spots] of byItem.entries()) {
    const byStage = new Map();
    for (const [k, [qmin, qmax]] of spots.entries()) {
      const sid = k.split("|")[0];
      let info = byStage.get(sid);
      if (!info) {
        info = { n: 0, qmin, qmax };
        byStage.set(sid, info);
      }
      info.n++;
      if (qmin < info.qmin) info.qmin = qmin;
      if (qmax > info.qmax) info.qmax = qmax;
    }
    const entries = [];
    for (const [sid, info] of byStage.entries()) {
      entries.push({ k: "gather", s: sid, n: info.n, q: [info.qmin, info.qmax] });
    }
    out.set(iid, entries);
  }
  return { sources: out, gather };
}

function parseLegacyGatherJson(gathJson) {
  const byStageRoot = gathJson?.byStage || {};
  // itemId -> Map(sid, { n, qmin, qmax })
  const byItem = new Map();
  const gather = {};
  for (const [sidKey, rows] of Object.entries(byStageRoot)) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const iid = String(row.item_id ?? "").trim();
      if (!iid) continue;
      const sid = String(row.stage_id ?? sidKey).trim();
      const qmin = Number.parseInt(row.min_amount ?? 1, 10) || 1;
      const qmaxRaw = Number.parseInt(row.max_amount ?? 0, 10) || 0;
      const qmax = qmaxRaw > 0 ? Math.max(qmin, qmaxRaw) : qmin;
      (gather[sid] ??= []).push([iid, qmin, qmax, row.type || "", row.is_spot ? 1 : 0]);
      let sm = byItem.get(iid);
      if (!sm) {
        sm = new Map();
        byItem.set(iid, sm);
      }
      let info = sm.get(sid);
      if (!info) {
        info = { n: 0, qmin, qmax };
        sm.set(sid, info);
      }
      info.n++;
      if (qmin < info.qmin) info.qmin = qmin;
      if (qmax > info.qmax) info.qmax = qmax;
    }
  }
  const out = new Map();
  for (const [iid, sm] of byItem.entries()) {
    const entries = [];
    for (const [sid, info] of sm.entries()) {
      entries.push({ k: "gather", s: sid, n: info.n, q: [info.qmin, info.qmax] });
    }
    out.set(iid, entries);
  }
  return { sources: out, gather };
}

function parseShopsJson(shopsRaw, shopOwner) {
  const shopSize = new Map();
  for (const s of shopsRaw || []) {
    shopSize.set(s.ShopId, (s.Data?.GoodsParamList || []).length);
  }
  const out = new Map();
  for (const shop of shopsRaw || []) {
    const sid = shop.ShopId;
    const data = shop.Data || {};
    const wallet = data.WalletType;
    const owner = shopOwner.get(sid);
    for (const good of data.GoodsParamList || []) {
      const iid = String(good.ItemId);
      const entry = {
        k: "shop",
        id: sid,
        w: wallet,
        p: good.Price,
        st: good.Stock,
        sn: shopSize.get(sid) || 0,
      };
      if (owner && owner.length > 0) {
        entry.o = owner.slice(0, 4).map((o) => {
          const obj = { npc: o.npc };
          if (o.xy) obj.xy = o.xy;
          if (o.conti) obj.conti = o.conti;
          return obj;
        });
        entry.on = owner.length;
      }
      let list = out.get(iid);
      if (!list) {
        list = [];
        out.set(iid, list);
      }
      list.push(entry);
    }
  }
  return out;
}

function parseSpecialShopsJson(specRaw) {
  const out = new Map();
  for (const shop of specRaw?.shops || []) {
    const stype = shop.shop_type;
    for (const cat of shop.categories || []) {
      const clabel = cat.label;
      for (const appr of cat.appraisals || []) {
        const cost = (appr.base_items || []).map((b) => ({
          id: String(b.item_id),
          n: b.amount,
        }));
        for (const p of appr.pool || []) {
          const iid = String(p.item_id);
          const entry = {
            k: "exchange",
            t: stype,
            c: clabel,
            r: appr.label,
            cost,
          };
          let list = out.get(iid);
          if (!list) {
            list = [];
            out.set(iid, list);
          }
          list.push(entry);
        }
      }
    }
  }
  return out;
}

function mergeVariantMaps(variantMaps) {
  // variantMaps: Array<[vkey, Map<iid, entries[]>]>
  // Deduplicates identical entries across variants and attaches `v: [...]` in declared variant order.
  const variantOrder = variantMaps.map(([vkey]) => vkey);
  const out = new Map();
  for (const [vkey, map] of variantMaps) {
    for (const [iid, entries] of map.entries()) {
      let bucket = out.get(iid);
      if (!bucket) {
        bucket = new Map();
        out.set(iid, bucket);
      }
      for (const e of entries) {
        const sig = JSON.stringify(e);
        let existing = bucket.get(sig);
        if (!existing) {
          existing = { entry: { ...e }, variants: new Set() };
          bucket.set(sig, existing);
        }
        existing.variants.add(vkey);
      }
    }
  }

  const finalMap = new Map();
  for (const [iid, bucket] of out.entries()) {
    const arr = [];
    for (const { entry, variants } of bucket.values()) {
      entry.v = variantOrder.filter((vkey) => variants.has(vkey));
      arr.push(entry);
    }
    finalMap.set(iid, arr);
  }
  return finalMap;
}

function mapStageNumber(stageKey) {
  return /^st\d+$/i.test(stageKey) ? String(Number.parseInt(stageKey.slice(2), 10)) : null;
}

function mapStageRank(block, stageKey, stageNo) {
  if (stageNo === null) return 0;
  if (block.toLowerCase() === stageKey.toLowerCase()) return 3;
  return /^(field|st)/i.test(block) ? 2 : 1;
}

function buildMapMeta(mapParams, rawConnections, rawGatherPoints, stageNames, zhDict) {
  const continents = [1, 13, 14, 18, 24].map(continentOfArea).concat("其他");
  const continentTree = continents.map((continent) => ({ continent, blocks: [] }));
  const blocksByContinent = new Map(continentTree.map(({ continent, blocks }) => [continent, blocks]));
  const blocks = {};
  const stageToBlock = {};
  const stageByBlockAndNumber = new Map();
  const uniqueStageByNumber = new Map();
  for (const [id, v] of Object.entries(mapParams)) {
    if (!v.img_file || !(v.img_width > 0 && v.img_height > 0) || !v.scale) continue;
    const {
      name_en = "", name_jp = "", quest_area_id, img_file, img_width, img_height,
      center_x, center_y, scale, stage_ids = {},
    } = v;
    const continent = continentOfArea(quest_area_id);
    const formalName = Object.keys(stage_ids).map(mapStageNumber).map((number) => FORMAL_STAGE_ZH[number]).find(Boolean);
    const titleKey = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const matchedStage = name_en && Object.values(stage_ids).map((sid) => lookupNameEntry(stageNames, sid))
      .find(({ en }) => titleKey(en) === titleKey(name_en));
    const name_zh = formalName || resolveStageZh(matchedStage?.ja || name_jp, zhDict.spot, zhDict.stage);
    const pdPieces = Array.isArray(v.pd_pieces) && v.pd_pieces.length
      ? v.pd_pieces.map((p) => [
          p.connect_z,
          p.full_size ?? p.size ?? 0,
          p.pixel_y_start,
          p.pixel_y_entrance,
          p.pixel_y_entrance_v ?? p.pixel_y_entrance,
        ])
      : undefined;
    blocks[id] = {
      name_en, name_jp, name_zh, continent, quest_area_id, img_file, img_width, img_height,
      center_x, center_y, scale, scale_z: v.scale_z || scale, stage_ids,
      ...(pdPieces ? { pd_pieces: pdPieces } : {}),
    };

    const stages = [];
    const stagesByNumber = new Map();
    stageByBlockAndNumber.set(id, stagesByNumber);
    for (const [stageKey, rawSid] of Object.entries(stage_ids)) {
      const sid = String(rawSid);
      const stageNo = mapStageNumber(stageKey);
      stages.push({ sid, stageKey, stageNo });
      if (stageNo !== null) {
        stagesByNumber.set(stageNo, sid);
        if (!uniqueStageByNumber.has(stageNo)) uniqueStageByNumber.set(stageNo, sid);
        else if (uniqueStageByNumber.get(stageNo) !== sid) uniqueStageByNumber.set(stageNo, null);
      }

      const prev = stageToBlock[sid];
      // Prefer a stage's own map, then a field/stage block with a direct stage key.
      const prevRank = prev ? mapStageRank(prev.block, prev.stageKey, prev.stageNo) : -1;
      const currentRank = mapStageRank(id, stageKey, stageNo);
      const prevMap = prev && mapParams[prev.block];
      const hasImage = Boolean(v.img_exists);
      const prevHasImage = Boolean(prevMap?.img_exists);
      if (currentRank > prevRank || (currentRank === prevRank && (
        hasImage !== prevHasImage ? hasImage : img_width * img_height < prevMap.img_width * prevMap.img_height
      ))) {
        stageToBlock[sid] = { block: id, stageKey, stageNo };
      }
    }
    if (stages.length || name_jp) {
      blocksByContinent.get(continent || "其他").push({ id, name_jp, name_en, name_zh, img_file, stages });
    }
  }

  // Inject Revival-exclusive Void Lestania (#4697) reusing field000_m00 map image & st0100 coordinates.
  if (blocks.field000_m00) {
    const voidStageMeta = lookupNameEntry(stageNames, "4697");
    const voidZh = resolveStageZh(voidStageMeta.ja || "ヴォイドレスタニア", zhDict.spot, zhDict.stage) || "虛空雷斯塔尼亞";
    blocks.field000_void = {
      ...blocks.field000_m00,
      name_en: voidStageMeta.en || "Void Lestania",
      name_jp: voidStageMeta.ja || "ヴォイドレスタニア",
      name_zh: voidZh,
      continent: "雷斯塔尼亞",
      stage_ids: { st0100: 4697 },
      serverOnly: "revival",
    };
    stageToBlock["4697"] = { block: "field000_void", stageKey: "st0100", stageNo: "100" };
    const lestaniaList = blocksByContinent.get("雷斯塔尼亞");
    if (lestaniaList) {
      const voidEntry = {
        id: "field000_void",
        name_jp: blocks.field000_void.name_jp,
        name_en: blocks.field000_void.name_en,
        name_zh: voidZh,
        img_file: blocks.field000_void.img_file,
        serverOnly: "revival",
        stages: [{ sid: "4697", stageKey: "st0100", stageNo: "100" }],
      };
      const idx = lestaniaList.findIndex((b) => b.id === "field000_m00");
      if (idx >= 0) lestaniaList.splice(idx + 1, 0, voidEntry);
      else lestaniaList.unshift(voidEntry);
    }
  }

  const connections = {};
  for (const [id, rows] of Object.entries(rawConnections)) {
    if (!Object.hasOwn(blocks, id) || !Array.isArray(rows)) continue;
    connections[id] = rows.map(({ x, z, to_map, name_jp, to_stage }) => {
      // to_stage is a map stage number, not a game StageId.
      const stageNo = to_stage == null ? mapStageNumber(to_map) : String(to_stage);
      const sid = stageByBlockAndNumber.get(to_map)?.get(stageNo)
        ?? uniqueStageByNumber.get(stageNo)
        ?? null;
      return [x, z, to_map || "", name_jp || "", sid];
    });
  }

  const gatherPoints = {};
  for (const [stageNo, points] of Object.entries(rawGatherPoints)) {
    if (!Array.isArray(points) || !points.length) continue;
    gatherPoints[stageNo] = points.map(({ type, groupId, posId, x, z }) =>
      [type, groupId, posId, Math.round(x), Math.round(z)]
    );
  }
  return { blocks, stageToBlock, continentTree, connections, shops: [], gatherPoints };
}

function checkMapExports(mapMeta, mapSpawns) {
  for (const [key, min] of [["blocks", 100], ["stageToBlock", 200], ["gatherPoints", 150]]) {
    const count = Object.keys(mapMeta[key]).length;
    if (count < min) throw new Error(`Sanity check failed for map-meta ${key}: ${count} < ${min}`);
  }
  for (const [server, { variants, gather }] of Object.entries(mapSpawns.servers)) {
    for (const [variant, { spawns }] of Object.entries(variants)) {
      if (!spawns.length) throw new Error(`Sanity check failed for map spawns ${server}:${variant}: empty`);
    }
    const channels = server === "legacy" ? { legacy: gather } : gather;
    for (const [channel, stages] of Object.entries(channels)) {
      if (!Object.keys(stages).length) {
        throw new Error(`Sanity check failed for map gather ${server}:${channel}: empty`);
      }
    }
  }
  const bytes = Buffer.byteLength(JSON.stringify(mapSpawns));
  if (bytes >= 15_000_000) throw new Error(`Sanity check failed for map-spawns: ${bytes} bytes`);
}

function buildCoordsData(mapParams, conn, specialConn, landmarks, gatherPoints, spawnPoints, stagesDict, capturedAt) {
  const jp2sid = new Map();
  for (const [sid, row] of Object.entries(stagesDict)) {
    const jp = String(row?.ja || "").trim();
    if (jp && !jp2sid.has(jp)) jp2sid.set(jp, sid);
  }

  const stageIdByField = new Map();
  const stageField = new Map();
  for (const [field, v] of Object.entries(mapParams || {})) {
    const m = new Map();
    for (const [st, sid] of Object.entries(v.stage_ids || {})) {
      m.set(st, String(sid));
      if (!stageField.has(String(sid))) stageField.set(String(sid), field);
    }
    stageIdByField.set(field, m);
  }

  const coords = {};
  const kind = {};
  const rank = {};
  const continent = {};

  const setCoord = (sid, gx, gy, v, k, r) => {
    if (!inMapRange(gx, gy, v)) return false;
    if (coords[sid] && (rank[sid] || 0) >= r) return false;
    coords[sid] = [gx, gy];
    kind[sid] = k;
    rank[sid] = r;
    continent[sid] = continentOfArea(v.quest_area_id);
    return true;
  };

  // 1) connections.json
  for (const [field, rows] of Object.entries(conn || {})) {
    const v = mapParams?.[field];
    if (!v || !v.scale || !Array.isArray(rows)) continue;
    for (const it of rows) {
      let sid = null;
      const tmap = String(it.to_map || "").trim();
      if (tmap.startsWith("st")) {
        sid = stageIdByField.get(field)?.get(tmap) || null;
      }
      if (!sid) {
        const jp = String(it.name_jp || "").trim();
        sid = jp ? jp2sid.get(jp) || null : null;
      }
      if (!sid) continue;
      const ownEntrance = tmap.startsWith("st");
      const isHome = stageField.get(sid) === field;
      if (!ownEntrance && !isHome) continue;
      const [gx, gy] = toGrid(it.x, it.z, v);
      setCoord(sid, gx, gy, v, ownEntrance ? "entrance" : "entrance-block", ownEntrance ? 3 : 2);
    }
  }

  // 2) specialConnections.json
  const spList = Array.isArray(specialConn)
    ? specialConn
    : specialConn?.connections && typeof specialConn.connections === "object"
      ? specialConn.connections
      : {};
  if (Array.isArray(spList)) {
    for (const it of spList) {
      const field = it.from_map || it.field;
      const v = field ? mapParams?.[field] : null;
      if (!v || !v.scale || it.x == null || it.z == null) continue;
      const tmap = String(it.to_map || "").trim();
      let sid = tmap.startsWith("st") ? stageIdByField.get(field)?.get(tmap) || null : null;
      if (!sid && it.name_jp) sid = jp2sid.get(String(it.name_jp).trim()) || null;
      if (!sid) continue;
      const [gx, gy] = toGrid(it.x, it.z, v);
      setCoord(sid, gx, gy, v, "special", 1.8);
    }
  } else {
    for (const [field, rows] of Object.entries(spList)) {
      const v = mapParams?.[field];
      if (!v || !v.scale || !Array.isArray(rows)) continue;
      for (const it of rows) {
        if (it.x == null || it.z == null) continue;
        const tmap = String(it.to_map || "").trim();
        let sid = tmap.startsWith("st") ? stageIdByField.get(field)?.get(tmap) || null : null;
        if (!sid && it.name_jp) sid = jp2sid.get(String(it.name_jp).trim()) || null;
        if (!sid) continue;
        const [gx, gy] = toGrid(it.x, it.z, v);
        setCoord(sid, gx, gy, v, "special", 1.8);
      }
    }
  }

  // 3) landmarks.json
  let landmarkHits = 0;
  for (const [field, rows] of Object.entries(landmarks || {})) {
    const v = mapParams?.[field];
    if (!v || !v.scale || !Array.isArray(rows)) continue;
    for (const it of rows) {
      if (it.x == null || it.z == null) continue;
      const jp = String(it.name_jp || "").trim();
      const sid = jp ? jp2sid.get(jp) || null : null;
      if (!sid || coords[sid]) continue;
      const [gx, gy] = toGrid(it.x, it.z, v);
      if (setCoord(sid, gx, gy, v, "landmark", 1.5)) landmarkHits++;
    }
  }

  // 4) gatherPoints.json
  let gatherHits = 0;
  for (const [sid, pts] of Object.entries(gatherPoints || {})) {
    if (coords[sid] || !Array.isArray(pts) || pts.length === 0) continue;
    const field = stageField.get(sid);
    const v = field ? mapParams?.[field] : null;
    if (!v || !v.scale) continue;
    const cx = pts.reduce((acc, p) => acc + Number(p.x || 0), 0) / pts.length;
    const cz = pts.reduce((acc, p) => acc + Number(p.z || 0), 0) / pts.length;
    const [gx, gy] = toGrid(cx, cz, v);
    if (setCoord(sid, gx, gy, v, "gather", 1)) gatherHits++;
  }

  // 4.5) Legacy quest and caution spawn positions
  let spawnHits = 0;
  for (const [sid, pts] of Object.entries(spawnPoints)) {
    if (coords[sid]) continue;
    const v = mapParams?.[stageField.get(sid)];
    if (!v?.scale) continue;
    const cx = pts.reduce((sum, p) => sum + p.x, 0) / pts.length;
    const cz = pts.reduce((sum, p) => sum + p.z, 0) / pts.length;
    const [gx, gy] = toGrid(cx, cz, v);
    if (setCoord(sid, gx, gy, v, "spawn", 0.8)) spawnHits++;
  }

  // 5) Manual verified overrides
  for (const [sid, info] of Object.entries(MANUAL_COORDS)) {
    coords[sid] = [...info.xy];
    kind[sid] = "manual";
    continent[sid] = info.continent;
  }

  // Verify 5 in-game benchmarks
  const benchmarks = [
    ["死王の迷宮", 383, 154],
    ["いつわりの遺構", 268, 751],
    ["藤棚の枯井戸", 186, 399],
    ["王家の隠れ道", 241, 729],
    ["ピレモス旅人宿", 361, 873],
  ];
  const benchResults = benchmarks.map(([jp, wx, wy]) => {
    const sid = jp2sid.get(jp);
    const c = sid ? coords[sid] : null;
    const ok = Boolean(c && Math.abs(c[0] - wx) <= 3 && Math.abs(c[1] - wy) <= 3);
    return { jp, sid, got: c, want: [wx, wy], ok };
  });

  return {
    payload: {
      capturedAt,
      source:
        "edelarrow/ddo-map-viewer-normal-channels（map_params / connections / specialConnections / landmarks / gatherPoints）",
      legend:
        "游戏地图右下角 XY 坐标。gx=floor((center_x+worldX*scale)/10)，gy=floor((center_y+worldZ*scale_z)/10)，各大陆独立换算。kind 标明来源：entrance（入口）/ landmark（地标）/ gather（采集均值）/ manual（游戏实测）。",
      unit: "grid",
      coords,
      kind,
      continent,
    },
    stats: { total: Object.keys(coords).length, landmarkHits, gatherHits, spawnHits, benchResults },
  };
}

const DEFAULT_REVIVAL_CHANNELS = [
  { slug: "normal", label: "普通", spawnFile: "EnemySpawn.json", gatherFile: "GatheringItem.csv", shopFile: "Shop.json" },
  { slug: "br", label: "Boss Rush", spawnFile: "EnemySpawnBR.json", gatherFile: "GatheringItemBR.csv", shopFile: "ShopBR.json" },
  { slug: "custom", label: "自定义", spawnFile: "EnemySpawnCustom.json", gatherFile: "GatheringItemCustom.csv", shopFile: "ShopCustom.json" },
];

function reviveSlugFromKey(key, rawLabel) {
  const s = String(key || "").replace(/^EnemySpawn/i, "");
  if (!s || /^normal$/i.test(s)) return "normal";
  if (/^br$/i.test(s)) return "br";
  if (/^custom$/i.test(s)) return "custom";
  if (/^collab$/i.test(s)) return "collab";
  const cleaned = (s || rawLabel || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "extra";
}

function revivalLabelForSlug(slug, rawLabel) {
  if (slug === "normal") return "普通";
  if (slug === "br") return "Boss Rush";
  if (slug === "custom") return "自定义";
  if (slug === "collab") return "联动";
  return String(rawLabel || slug).replace(/\s*Channel\s*$/i, "").trim() || slug;
}

function discoverRevivalChannels(v2js) {
  if (!v2js || typeof v2js !== "string") return DEFAULT_REVIVAL_CHANNELS;
  const blockMatch = /const\s+SPAWN_CHANNELS\s*=\s*\[([\s\S]*?)\]/.exec(v2js);
  if (!blockMatch) return DEFAULT_REVIVAL_CHANNELS;
  const spawnEntries = [...blockMatch[1].matchAll(/label\s*:\s*["']([^"']+)["']\s*,\s*key\s*:\s*["']([^"']+)["']/g)]
    .map((m) => ({ rawLabel: m[1].trim(), key: m[2].trim() }));
  if (!spawnEntries.length) return DEFAULT_REVIVAL_CHANNELS;

  const fileByKey = new Map();
  for (const m of v2js.matchAll(/load(?:JSON|CSV)\(\s*["']([^"']+)["']\s*,\s*["']\/?datas\/([^"']+)["']/g)) {
    fileByKey.set(m[1].trim(), m[2].trim());
  }

  const out = [];
  const seen = new Set();
  for (const { rawLabel, key } of spawnEntries) {
    const slug = reviveSlugFromKey(key, rawLabel);
    if (seen.has(slug)) continue;
    seen.add(slug);
    const suffix = key.replace(/^EnemySpawn/i, "");
    const isNormal = /^normal$/i.test(suffix) || !suffix;
    const spawnFile = fileByKey.get(key) || (isNormal ? "EnemySpawn.json" : `EnemySpawn${suffix}.json`);
    const gatherFile = fileByKey.get(isNormal ? "GatheringNormal" : `Gathering${suffix}`)
      || (isNormal ? "GatheringItem.csv" : `GatheringItem${suffix}.csv`);
    const shopFile = fileByKey.get(isNormal ? "ShopsNormal" : `Shops${suffix}`)
      || (isNormal ? "Shop.json" : `Shop${suffix}.json`);
    out.push({ slug, label: revivalLabelForSlug(slug, rawLabel), spawnFile, gatherFile, shopFile });
  }
  if (!out.some((c) => c.slug === "normal")) return DEFAULT_REVIVAL_CHANNELS;
  out.sort((a, b) => (a.slug === "normal" ? -1 : b.slug === "normal" ? 1 : 0));
  return out;
}

async function detectRevivalParallelMaps(mapMeta, revMapSpawns, stageNames, zhDict, fetchOpts) {
  const candidates = new Map(); // sid -> Set<groupId>
  const counts = new Map();
  for (const vd of Object.values(revMapSpawns || {})) {
    for (const sp of vd?.spawns || []) {
      const sid = String(sp[1]);
      if (mapMeta.stageToBlock[sid]) continue;
      counts.set(sid, (counts.get(sid) || 0) + 1);
      let gs = candidates.get(sid);
      if (!gs) {
        gs = new Set();
        candidates.set(sid, gs);
      }
      if (sp[5] != null) gs.add(String(sp[5]));
    }
  }
  const toProbe = [...candidates.entries()].filter(([sid, gs]) => (counts.get(sid) || 0) >= 20 && gs.size >= 5);
  if (!toProbe.length) return [];

  const fieldBlocks = ["field000_m00", "field001_m00", "field003_m00", "field004_m00", "field005_m00"]
    .filter((bid) => mapMeta.blocks[bid]);
  const fieldGroupKeys = [];
  for (const bid of fieldBlocks) {
    const blk = mapMeta.blocks[bid];
    const stEntry = Object.entries(blk.stage_ids || {}).find(([k]) => /^st\d+$/i.test(k));
    if (!stEntry) continue;
    const stageKey = stEntry[0];
    const stageNo = String(Number.parseInt(stageKey.slice(2), 10));
    const pos = await fetchJson(`${MAP_BASE}enemyPositions/${stageNo}.json`, fetchOpts(`pos-${stageNo}.json`, { optional: true }));
    if (pos && typeof pos === "object") {
      fieldGroupKeys.push({ bid, stageKey, stageNo, keys: new Set(Object.keys(pos)) });
    }
  }
  if (!fieldGroupKeys.length) return [];

  const added = [];
  for (const [sid, gs] of toProbe) {
    let best = null;
    for (const fg of fieldGroupKeys) {
      let hits = 0;
      for (const g of gs) if (fg.keys.has(g)) hits++;
      const ratio = hits / gs.size;
      if (hits >= 5 && ratio >= 0.85 && (!best || ratio > best.ratio || (ratio === best.ratio && hits > best.hits))) {
        best = { fg, hits, ratio };
      }
    }
    if (!best) continue;
    const baseBlk = mapMeta.blocks[best.fg.bid];
    const newBid = `${best.fg.bid.replace(/_m\d+$/i, "")}_rev_${sid}`;
    const stMeta = lookupNameEntry(stageNames, sid);
    const zh = resolveStageZh(stMeta.ja || "", zhDict.spot, zhDict.stage) || stMeta.ja || stMeta.en || `Stage #${sid}`;
    mapMeta.blocks[newBid] = {
      ...baseBlk,
      name_en: stMeta.en || `Stage #${sid}`,
      name_jp: stMeta.ja || "",
      name_zh: zh,
      stage_ids: { [best.fg.stageKey]: Number(sid) || sid },
      serverOnly: "revival",
    };
    mapMeta.stageToBlock[sid] = { block: newBid, stageKey: best.fg.stageKey, stageNo: best.fg.stageNo };
    const grp = mapMeta.continentTree.find((g) => g.continent === baseBlk.continent);
    if (grp) {
      grp.blocks.push({
        id: newBid,
        name_jp: mapMeta.blocks[newBid].name_jp,
        name_en: mapMeta.blocks[newBid].name_en,
        name_zh: zh,
        img_file: baseBlk.img_file,
        serverOnly: "revival",
        stages: [{ sid, stageKey: best.fg.stageKey, stageNo: best.fg.stageNo }],
      });
    }
    added.push(`${sid}->${newBid}(${(best.ratio * 100).toFixed(0)}%)`);
  }
  return added;
}

async function main() {
  const { cacheDir } = parseArgs(process.argv.slice(2));
  const capturedAt = new Date().toISOString().slice(0, 10);

  if (!fs.existsSync(ZH_DICT_PATH)) {
    throw new Error(`Missing dictionary file: ${ZH_DICT_PATH}`);
  }
  const previousDict = JSON.parse(fs.readFileSync(ZH_DICT_PATH, "utf8"));
  const fetchOpts = (cacheKey, extra = {}) => ({ cacheDir, cacheKey, ...extra });

  console.log(`[sync] Starting 3-server sync (${capturedAt})${cacheDir ? ` [cache=${cacheDir}]` : " [live]"}...`);

  const fetchTasks = [
    // Shared dicts & map data
    ["enemyNames", () => fetchJson(`${REVIVAL_BASE}enemy-names.json`, fetchOpts("revival-enemy-names.json"))],
    ["stageNames", () => fetchJson(`${REVIVAL_BASE}stage-names.json`, fetchOpts("revival-stage-names.json"))],
    ["itemNamesRaw", () => fetchJson(`${REVIVAL_BASE}item_names.json`, fetchOpts("revival-item-names.json"))],
    ["npcNamesCsv", () => fetchText(`${REVIVAL_BASE}npc_names.csv`, fetchOpts("revival-npc-names.csv"))],
    ["shopsFunc", () => fetchJson(`${REVIVAL_BASE}shops_function.json`, fetchOpts("revival-shops-func.json"))],
    ["craftRaw", () => fetchJson(`${REVIVAL_BASE}CraftingRecipes.json`, fetchOpts("revival-craft.json"))],
    ["gradeRaw", () => fetchJson(`${REVIVAL_BASE}CraftingRecipesGradeUp.json`, fetchOpts("revival-gradeup.json"))],

    // Revival dynamic channel discovery & shared dicts
    ["revWikiJs", () => fetchText("https://live.ddon.org/js/v2.js", fetchOpts("revival-v2.js", { optional: true }))],
    ["revSpecShops", () => fetchJson(`${REVIVAL_BASE}SpecialShops.json`, fetchOpts("revival-specshops.json"))],

    // Rising spawns & sources (FIXED URL: no duplicate Normal%20Channels/)
    ["risSpawnNormal", () => fetchJson(`${RISING_BASE}Normal%20Channels/EnemySpawn.json`, fetchOpts("rising-spawn-normal.json"))],
    ["risGatherNormal", () => fetchText(`${RISING_BASE}Normal%20Channels/GatheringItem.csv`, fetchOpts("rising-gather-normal.csv"))],
    ["risShopsNormal", () => fetchJson(`${RISING_BASE}Normal%20Channels/Shop.json`, fetchOpts("rising-shops-normal.json"))],
    ["risSpecNormal", () => fetchJson(`${RISING_BASE}Normal%20Channels/SpecialShops.json`, fetchOpts("rising-spec-normal.json"))],
    ["risSpawnCh4", () => fetchJson(`${RISING_BASE}Channel%204/EnemySpawn.json`, fetchOpts("rising-spawn-ch4.json"))],
    ["risGatherCh4", () => fetchText(`${RISING_BASE}Channel%204/GatheringItem.csv`, fetchOpts("rising-gather-ch4.csv"))],
    ["risShopsCh4", () => fetchJson(`${RISING_BASE}Channel%204/Shop.json`, fetchOpts("rising-shops-ch4.json"))],
    ["risSpecCh4", () => fetchJson(`${RISING_BASE}Channel%204/SpecialShops.json`, fetchOpts("rising-spec-ch4.json"))],

    // Legacy live APIs (real legacyddon.com endpoints!)
    ["legSpawn", () => fetchJson(`${LEGACY_BASE}enemyspawn`, fetchOpts("legacy-spawn.json"))],
    ["legQuestSpawns", () => fetchJson(`${LEGACY_BASE}quest-spawns`, fetchOpts("legacy-quest-spawns.json"))],
    ["legCautionSpawns", () => fetchJson(`${LEGACY_BASE}caution-spawns`, fetchOpts("legacy-caution-spawns.json"))],
    ["legGather", () => fetchJson(`${LEGACY_BASE}gathering`, fetchOpts("legacy-gather.json"))],
    ["legShops", () => fetchJson(`${LEGACY_BASE}shops`, fetchOpts("legacy-shops.json"))],
    ["legSpecShops", () => fetchJson(`${LEGACY_BASE}specialshops`, fetchOpts("legacy-specshops.json"))],
    ["legItems", () => fetchJson(`${LEGACY_BASE}items`, fetchOpts("legacy-items.json", { optional: true }))],
    ["catalogues", () => fetchReferenceArchive(fetchOpts("ddon-reference.tar.gz"))],
    ["translations", () => fetchTranslations(fetchOpts)],
    ["assetTree", () => fetchMapAssetTree(fetchOpts)],
    ["revLightQuests", () => fetchJson(`${REVIVAL_BASE}LightQuests.json`, fetchOpts("revival-light-quests.json"))],
    ["revivalEvents", () => fetchRevivalEvents(fetchOpts)],
    ["risWorldFlags", () => fetchJson(`${MAP_BASE}worldQuestFlags.json`, fetchOpts("rising-world-quest-flags.json"))],
    ["legBoardQuests", () => fetchJson(LEGACY_BOARD_URL, fetchOpts("legacy-board-quests.json"))],

    // Map & NPC resources
    ["mapParams", () => fetchJson(`${MAP_BASE}map_params.json`, fetchOpts("map-params.json"))],
    ["connections", () => fetchJson(`${MAP_BASE}connections.json`, fetchOpts("map-connections.json"))],
    ["specialConnections", () => fetchJson(`${MAP_BASE}specialConnections.json`, fetchOpts("map-special-connections.json", { optional: true }))],
    ["landmarks", () => fetchJson(`${MAP_BASE}landmarks.json`, fetchOpts("map-landmarks.json", { optional: true }))],
    ["gatherPoints", () => fetchJson(`${MAP_BASE}gatherPoints.json`, fetchOpts("map-gather-points.json"))],
    ["npcIdRaw", () => fetchJson(`${MAP_BASE}npc_id.json`, fetchOpts("map-npc-id.json"))],
    ["risingItemNames", () => fetchJson(`${MAP_BASE}itemNames.json`, fetchOpts("map-item-names.json", { optional: true }))],
    ["agItemListCsv", () => fetchText(ARROWGENE_ITEMLIST, fetchOpts("ag-itemlist.csv", { optional: true }))],
    ["agSkillData", () => fetchJson(ARROWGENE_SKILL_DATA, fetchOpts("ag-skill-data.json", { optional: true }))],
  ];

  const fetchedEntries = await mapConcurrent(fetchTasks, 6, async ([name, fn]) => {
    const val = await fn();
    if (val !== null) console.log(`  ✓ ${name}`);
    return [name, val];
  });
  const data = Object.fromEntries(fetchedEntries);
  const translationIndex = data.translations.complete ? buildTranslationIndex(data.translations, previousDict) : null;
  if (!translationIndex) console.warn("[warn] incomplete online translations; using data/zh-dict.json and data/zh-quests.json");
  const zhDict = translationIndex?.dict || previousDict;
  if (!zhDict.terms?.jobs) throw new Error("An online translation sync is required to initialize the glossary snapshot");

  // Build full item master table
  const itemEnFallback = new Map();
  if (data.agItemListCsv) {
    const rows = parseCsv(data.agItemListCsv);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (r.length >= 6 && r[0].trim()) {
        itemEnFallback.set(r[0].trim(), (r[5] || "").trim());
      }
    }
  }
  if (data.risingItemNames && typeof data.risingItemNames === "object") {
    for (const [k, v] of Object.entries(data.risingItemNames)) {
      if (v && typeof v === "object" && v.name) {
        itemEnFallback.set(String(k), String(v.name).trim());
      }
    }
  }

  const allItems = new Map();
  for (const e of data.itemNamesRaw?.item || []) {
    if (e && typeof e === "object" && e.id != null) {
      allItems.set(String(e.id), {
        ja: String(e.old || "").trim(),
        en: String(e.new || "").trim(),
      });
    }
  }

  const monstersDict = {};
  const stagesDict = {};
  const itemsDict = {};

  const ensureMonster = (eid) => {
    if (monstersDict[eid]) return;
    const { ja, en } = lookupNameEntry(data.enemyNames, eid);
    const zh = resolveMonsterZh(ja, zhDict.enemy || {});
    monstersDict[eid] = { ja, en, zh };
  };

  const ensureStage = (sid) => {
    const key = String(sid);
    if (!key || stagesDict[key]) return;
    const { ja, en } = lookupNameEntry(data.stageNames, key);
    const zh = resolveStageZh(ja, zhDict.spot, zhDict.stage);
    stagesDict[key] = { ja, en, zh };
  };

  const ensureItem = (iid) => {
    const key = String(iid);
    if (!key || itemsDict[key]) return;
    const full = allItems.get(key);
    if (full) {
      itemsDict[key] = {
        ja: full.ja,
        zh: (zhDict.item || {})[full.ja] || "",
        en: full.en || itemEnFallback.get(key) || "",
      };
    } else if (itemEnFallback.has(key)) {
      itemsDict[key] = { ja: "", zh: "", en: itemEnFallback.get(key) };
    }
  };

  // Dynamically discover active Revival channels from live.ddon.org/js/v2.js
  const revChannels = discoverRevivalChannels(data.revWikiJs);
  console.log(`[sync] Revival active channels (${revChannels.length}): ${revChannels.map((c) => `${c.slug}(${c.spawnFile})`).join(", ")}`);
  const revFetched = new Map();
  await mapConcurrent(revChannels, 4, async (ch) => {
    const isReq = ch.slug === "normal";
    const [spawn, gatherCsv, shops] = await Promise.all([
      fetchJson(`${REVIVAL_BASE}${ch.spawnFile}`, fetchOpts(`revival-spawn-${ch.slug}.json`, { optional: !isReq })),
      fetchText(`${REVIVAL_BASE}${ch.gatherFile}`, fetchOpts(`revival-gather-${ch.slug}.csv`, { optional: !isReq })),
      fetchJson(`${REVIVAL_BASE}${ch.shopFile}`, fetchOpts(`revival-shops-${ch.slug}.json`, { optional: !isReq })),
    ]);
    if (spawn) revFetched.set(ch.slug, { ch, spawn, gatherCsv, shops });
  });
  const activeRevChannels = revChannels.filter((c) => revFetched.has(c.slug));

  // Parse all 3 servers' spawns
  const revVariants = {};
  for (const ch of activeRevChannels) {
    const rec = revFetched.get(ch.slug);
    revVariants[ch.slug] = {
      slug: ch.slug,
      label: ch.label,
      source: `${REVIVAL_BASE}${ch.spawnFile}`,
      ...parseSpawn(rec.spawn, ensureMonster, ensureStage, ensureItem),
    };
  }

  const risVariants = {
    normal: {
      slug: "normal",
      label: "普通频道",
      source: `${RISING_BASE}Normal%20Channels/EnemySpawn.json`,
      ...parseSpawn(data.risSpawnNormal, ensureMonster, ensureStage, ensureItem),
    },
    channel4: {
      slug: "channel4",
      label: "Channel 4",
      source: `${RISING_BASE}Channel%204/EnemySpawn.json`,
      ...parseSpawn(data.risSpawnCh4, ensureMonster, ensureStage, ensureItem),
    },
  };

  const legVariants = {
    normal: {
      slug: "normal",
      label: "普通",
      source: `${LEGACY_BASE}enemyspawn`,
      ...parseSpawn(data.legSpawn, ensureMonster, ensureStage, ensureItem),
    },
    quest: {
      slug: "quest",
      label: "任务怪",
      source: `${LEGACY_BASE}quest-spawns`,
      ...parseLegacyExtraSpawns(data.legQuestSpawns, "enemyDrops", "quest", ensureMonster, ensureStage, ensureItem),
    },
    caution: {
      slug: "caution",
      label: "警戒怪",
      source: `${LEGACY_BASE}caution-spawns`,
      ...parseLegacyExtraSpawns(data.legCautionSpawns, "drops", "caution", ensureMonster, ensureStage, ensureItem),
    },
  };

  const serversOut = {
    revival: {
      label: "DDON Revival",
      declaredIn: `live.ddon.org/datas/ (${activeRevChannels.map((c) => c.spawnFile).join(", ")})`,
      source: `${REVIVAL_BASE}EnemySpawn.json`,
      variants: revVariants,
      defaultVariant: "normal",
      spots: revVariants.normal.spots,
      drops: revVariants.normal.drops,
      stats: revVariants.normal.stats,
    },
    rising: {
      label: "DDO Rising",
      declaredIn: "edelarrow/map-spawns (Normal Channels & Channel 4)",
      source: `${RISING_BASE}Normal%20Channels/EnemySpawn.json`,
      variants: risVariants,
      defaultVariant: "normal",
      spots: risVariants.normal.spots,
      drops: risVariants.normal.drops,
      stats: risVariants.normal.stats,
    },
    legacy: {
      label: "LegacyDDON",
      declaredIn: "legacyddon.com/api/{enemyspawn,quest-spawns,caution-spawns}",
      source: `${LEGACY_BASE}enemyspawn`,
      variants: legVariants,
      defaultVariant: "normal",
      spots: legVariants.normal.spots,
      drops: legVariants.normal.drops,
      stats: legVariants.normal.stats,
    },
  };

  // Craft & gradeup
  const craftPayload = buildCraftData(data.craftRaw, data.gradeRaw, capturedAt, allItems);
  const legacyCraft = await fetchLegacyCraft(craftPayload.craft, fetchOpts);
  craftPayload.legacyCraft = legacyCraft;
  craftPayload.stats.legacyRecipes = legacyCraft.length;
  const starIds = new Set(Object.keys(craftPayload.starOf));

  // NPC mapping & shop ownership
  const npcIdMap = new Map();
  for (const [nm, id] of Object.entries(data.npcIdRaw || {})) {
    if (nm && nm !== "None" && !npcIdMap.has(String(id))) {
      npcIdMap.set(String(id), nm);
    }
  }
  const npcEn2Ja = new Map();
  for (const row of parseCsvObjects(data.npcNamesCsv)) {
    const en = String(row.en || "").trim();
    const ja = String(row.ja || "").trim();
    if (en && ja && !npcEn2Ja.has(en)) npcEn2Ja.set(en, ja);
  }
  const mapMeta = buildMapMeta(data.mapParams, data.connections, data.gatherPoints, data.stageNames, zhDict);
  const { shopOwner, shops } = buildShopOwnership(
    data.shopsFunc,
    npcIdMap,
    npcEn2Ja,
    zhDict.npc || {},
    data.mapParams,
    mapMeta.blocks
  );
  mapMeta.shops = shops;

  const revGatherParsed = new Map();
  for (const ch of activeRevChannels) {
    const rec = revFetched.get(ch.slug);
    revGatherParsed.set(ch.slug, rec.gatherCsv ? parseGatherCsv(rec.gatherCsv) : { sources: new Map(), gather: {} });
  }
  const risGatherNormal = parseGatherCsv(data.risGatherNormal);
  const risGatherCh4 = parseGatherCsv(data.risGatherCh4);
  const legGather = parseLegacyGatherJson(data.legGather);

  // Build per-server item sources (drop, gather, shop, exchange)
  const assembleServerSources = (label, craftMode, maps) => {
    const items = {};
    const counts = { drop: 0, gather: 0, shop: 0, exchange: 0 };
    for (const map of maps) {
      for (const [iid, entries] of map.entries()) {
        if (!allItems.has(iid) && !itemEnFallback.has(iid) && !starIds.has(iid)) continue;
        if (!items[iid]) items[iid] = [];
        for (const e of entries) {
          items[iid].push(e);
          counts[e.k] = (counts[e.k] || 0) + 1;
          if (e.k === "gather" && e.s) ensureStage(e.s);
        }
        if (!starIds.has(iid)) ensureItem(iid);
      }
    }
    return {
      label,
      craftMode,
      stats: { items: Object.keys(items).length, ...counts },
      items,
    };
  };

  const revGatherMaps = [];
  const revShopMaps = [];
  for (const ch of activeRevChannels) {
    const gp = revGatherParsed.get(ch.slug);
    if (gp?.sources?.size > 0) revGatherMaps.push([ch.slug, gp.sources]);
    const rec = revFetched.get(ch.slug);
    if (rec?.shops) revShopMaps.push([ch.slug, parseShopsJson(rec.shops, shopOwner)]);
  }
  const revSources = assembleServerSources("DDON Revival", "native", [
    collectDropsForServer(serversOut.revival),
    mergeVariantMaps(revGatherMaps),
    mergeVariantMaps(revShopMaps),
    parseSpecialShopsJson(data.revSpecShops),
  ]);

  const risSources = assembleServerSources("DDO Rising", "reference-revival", [
    collectDropsForServer(serversOut.rising),
    mergeVariantMaps([
      ["normal", risGatherNormal.sources],
      ["channel4", risGatherCh4.sources],
    ]),
    mergeVariantMaps([
      ["normal", parseShopsJson(data.risShopsNormal, shopOwner)],
      ["channel4", parseShopsJson(data.risShopsCh4, shopOwner)],
    ]),
    mergeVariantMaps([
      ["normal", parseSpecialShopsJson(data.risSpecNormal)],
      ["channel4", parseSpecialShopsJson(data.risSpecCh4)],
    ]),
  ]);

  const legacyCraftMode = legacyCraft.length >= 500 ? "native-craft-ref-gradeup" : "reference-revival";
  const legSources = assembleServerSources("LegacyDDON", legacyCraftMode, [
    collectDropsForServer(serversOut.legacy),
    legGather.sources,
    parseShopsJson(data.legShops, shopOwner),
    parseSpecialShopsJson(data.legSpecShops),
  ]);

  // Also ensure craft items (non-star) exist in itemsDict
  for (const r of [...craftPayload.craft, ...legacyCraft]) {
    if (!starIds.has(r.id)) ensureItem(r.id);
    for (const [mid] of r.m) {
      if (!starIds.has(mid)) ensureItem(mid);
    }
  }
  for (const r of craftPayload.gradeup) {
    if (!starIds.has(r.f)) ensureItem(r.f);
    if (!starIds.has(r.t)) ensureItem(r.t);
    for (const [mid] of r.m) {
      if (!starIds.has(mid)) ensureItem(mid);
    }
  }

  const equipment = buildEquipment(data.catalogues, data.legItems, craftPayload, capturedAt, data.assetTree, zhDict.terms.jobs);
  const quests = buildQuests(data.catalogues, zhDict, data.npcNamesCsv, capturedAt);
  const gearNames = new Map(allItems);
  for (const item of equipment.items) {
    for (const id of [item.id, ...item.tiers.map((tier) => tier.id)]) {
      const row = gearNames.get(id);
      gearNames.set(id, { ja: row?.ja || "", en: row?.en || item.nameEn });
    }
  }
  const translations = translationIndex
    ? extractTranslations(translationIndex, quests.quests, gearNames, parseCsvObjects(data.npcNamesCsv))
    : JSON.parse(fs.readFileSync(ZH_QUESTS_PATH, "utf8"));
  zhDict.charMap = { ...zhDict.charMap, ...translations.charMap };
  const canonicalize = (value) => localizeTerms(value, zhDict.terms);
  quests.translationSources = translations.sources;
  quests.quests = quests.quests.map((quest) => questWithTranslation(quest, translations));
  for (const [id, row] of Object.entries(translations.items)) {
    const names = gearNames.get(id) || {};
    itemsDict[id] = { ja: names.ja || row.ja || "", en: names.en || itemEnFallback.get(id) || "", zh: row.zh };
  }
  for (const item of equipment.items) {
    ensureItem(item.id);
    for (const tier of item.tiers) {
      if (!craftPayload.starBase[tier.id]) ensureItem(tier.id);
    }
    const nameZh = itemsDict[item.id]?.zh || itemsDict[item.tiers[0].id]?.zh;
    if (nameZh) item.nameZh = nameZh;
  }
  for (const row of data.legBoardQuests) {
    if (row.quest_type !== "Hunt") ensureItem(String(row.target));
  }
  for (const quest of quests.quests) {
    for (const variant of quest.variants) {
      for (const { pools } of variant.rewards) {
        for (const pool of pools) {
          for (const item of pool) {
            if (item.id) ensureItem(craftPayload.starBase[item.id] || item.id);
          }
        }
      }
    }
  }
  for (const [id, item] of Object.entries(data.legItems || {})) {
    if ((item.instances || []).some((row) => row.type === "Material" && (row.icon?.iconNo === 1047 || row.icon?.iconNo === 1048) && row.params?.length && !row.params.some((p) => p.KindTypeName === "ABILITY"))) {
      ensureItem(id);
    }
  }

  // Coords
  const legacySpawnPoints = {};
  for (const payload of [data.legQuestSpawns, data.legCautionSpawns]) {
    for (const { StageId, Position } of payload.spawns) {
      if (!Position || !Number.isFinite(Position.x) || !Number.isFinite(Position.z)) continue;
      (legacySpawnPoints[StageId] ??= []).push({ x: Position.x, z: Position.z });
    }
  }
  const { payload: coordsPayload, stats: coordsStats } = buildCoordsData(
    data.mapParams,
    data.connections,
    data.specialConnections,
    data.landmarks,
    data.gatherPoints,
    legacySpawnPoints,
    stagesDict,
    capturedAt
  );
  for (const { npc } of quests.quests) {
    if (npc.stageId) ensureStage(npc.stageId);
  }
  for (const stage of Object.keys(mapMeta.stageToBlock)) ensureStage(stage);
  for (const [sid, { stageNo }] of Object.entries(mapMeta.stageToBlock)) {
    if (FORMAL_STAGE_ZH[stageNo]) stagesDict[sid].zh = FORMAL_STAGE_ZH[stageNo];
  }

  // Filter empty dict entries
  const refMonsters = Object.fromEntries(
    Object.entries(monstersDict).filter(([, v]) => v.ja || v.zh || v.en)
  );
  const refItems = Object.fromEntries(
    Object.entries(itemsDict).filter(([, v]) => v.ja || v.zh || v.en)
  );

  const indexPayload = {
    capturedAt,
    defaultServer: "revival",
    charMap: zhDict.charMap || {},
    terms: zhDict.terms,
    monsters: refMonsters,
    stages: stagesDict,
    itemNames: refItems,
    servers: serversOut,
  };

  const itemSourcesPayload = {
    capturedAt,
    schemaVersion: 2,
    note: "三服各自独立的掉落、采集、普通商店与特殊兑换来源（Revival 含 3 玩法变体：普通 / Boss Rush / 自定义；Rising 含普通频道与 Channel 4 独立表；Legacy 使用 legacyddon.com 实时接口）。合成与强化由前端合并 craft.json 展示。",
    kinds: [
      { k: "drop", label: "掉落" },
      { k: "gather", label: "采集" },
      { k: "shop", label: "商店" },
      { k: "exchange", label: "兑换" },
      { k: "craft", label: "合成" },
      { k: "gradeup", label: "强化" },
    ],
    servers: {
      revival: revSources,
      rising: risSources,
      legacy: legSources,
    },
  };

  const revMapVariants = {};
  const revMapGather = {};
  for (const ch of activeRevChannels) {
    const rec = revFetched.get(ch.slug);
    revMapVariants[ch.slug] = packMapSpawns(rec.spawn, revVariants[ch.slug].spots);
    const gp = revGatherParsed.get(ch.slug);
    if (gp && Object.keys(gp.gather).length > 0) revMapGather[ch.slug] = gp.gather;
  }
  const autoParallelMaps = await detectRevivalParallelMaps(mapMeta, revMapVariants, data.stageNames, zhDict, fetchOpts);
  if (autoParallelMaps.length) {
    console.log(`[sync] Auto-detected Revival parallel maps: ${autoParallelMaps.join(", ")}`);
  }
  const mapSpawns = {
    servers: {
      revival: {
        variants: revMapVariants,
        gather: revMapGather,
      },
      rising: {
        variants: {
          normal: packMapSpawns(data.risSpawnNormal, risVariants.normal.spots),
          channel4: packMapSpawns(data.risSpawnCh4, risVariants.channel4.spots),
        },
        gather: { normal: risGatherNormal.gather, channel4: risGatherCh4.gather },
      },
      legacy: {
        variants: {
          normal: packMapSpawns(data.legSpawn, legVariants.normal.spots),
          quest: packLegacyMapSpawns(data.legQuestSpawns, legVariants.quest.spots, "questTitle"),
          caution: packLegacyMapSpawns(data.legCautionSpawns, legVariants.caution.spots, "spotName"),
        },
        gather: legGather.gather,
      },
    },
  };
  quests.serverData = buildServerQuestData(
    data, quests, translations, mapMeta, mapSpawns.servers.legacy.variants.quest.spawns,
    { monsters: refMonsters, items: refItems, stages: stagesDict }, canonicalize, capturedAt
  );

  // Sanity checks before writing (cover all servers, all variants, and all source kinds)
  for (const [k, s] of Object.entries(serversOut)) {
    if (s.stats.monsters < 100 || s.stats.spots < 1000) {
      throw new Error(`Sanity check failed for server ${k}: ${JSON.stringify(s.stats)}`);
    }
    if (s.variants) {
      for (const [vk, vd] of Object.entries(s.variants)) {
        const minMonsters = k === "legacy" && vk === "caution" ? 20 : 50;
        if (!vd?.stats || vd.stats.monsters < minMonsters || vd.stats.spots < 100) {
          throw new Error(`Sanity check failed for variant ${k}:${vk}: ${JSON.stringify(vd?.stats)}`);
        }
      }
    }
    const srcStats = itemSourcesPayload.servers[k]?.stats;
    if (!srcStats || srcStats.drop < 100 || srcStats.gather < 100 || srcStats.shop < 100 || srcStats.exchange < 100) {
      throw new Error(`Sanity check failed for item-sources ${k}: ${JSON.stringify(srcStats)}`);
    }
  }
  if (craftPayload.stats.recipes < 1000) {
    throw new Error(`Sanity check failed for craft: ${craftPayload.stats.recipes} recipes`);
  }
  if (coordsStats.total < 180) {
    throw new Error(`Sanity check failed for coords: only ${coordsStats.total} stages`);
  }
  checkMapExports(mapMeta, mapSpawns);

  const weapons = equipment.items.filter((item) => item.kind === "weapon").length;
  const armors = equipment.items.length - weapons;
  const titled = quests.quests.filter((quest) => quest.nameZh).length;
  if (weapons < 1000 || armors < 1500 || quests.quests.length < 819 || titled < quests.quests.length * 0.95 ||
      new Set(quests.quests.map((quest) => quest.type)).size !== 3) {
    throw new Error(`Incomplete catalogues: weapons=${weapons}, armors=${armors}, quests=${quests.quests.length}, titled=${titled}`);
  }
  if (Buffer.byteLength(JSON.stringify(quests)) >= 3.5 * 1024 * 1024) throw new Error("Quest package exceeds 3.5 MiB");
  const builder = buildBuilderData(data.legItems, data.agSkillData, translations, itemsDict, capturedAt, zhDict.terms.jobs);

  const outputs = {
    "index.json": indexPayload, "item-sources.json": itemSourcesPayload, "craft.json": craftPayload,
    "coords.json": coordsPayload, "map-meta.json": mapMeta, "map-spawns.json": mapSpawns,
    "equipment.json": equipment, "quests.json": quests, "builder.json": builder,
  };
  for (const [name, payload] of Object.entries(outputs)) writeJsonAtomic(path.join(OUT_DIR, name), payload);
  if (translationIndex) {
    writeJsonAtomic(ZH_DICT_PATH, zhDict);
    writeJsonAtomic(ZH_QUESTS_PATH, translations);
    console.log("\n=== Online Chinese Dictionary ===");
    for (const type of ["enemy", "spot", "stage", "item", "npc", "skill"]) {
      const before = previousDict[type] || {};
      const after = Object.entries(zhDict[type] || {});
      const added = after.filter(([key]) => !Object.hasOwn(before, key)).length;
      const corrected = after.filter(([key, value]) => Object.hasOwn(before, key) && before[key] !== value).length;
      const removed = Object.keys(before).length - after.length + added;
      console.log(`  ${type.padEnd(6)} added=${added}, corrected=${corrected}, removed=${removed}, total=${after.length}`);
    }
  }

  console.log("\n=== Sync Summary ===");
  for (const f of Object.keys(outputs)) {
    console.log(`  ${f.padEnd(20)} ${fs.statSync(path.join(OUT_DIR, f)).size} bytes`);
  }
  console.log(`  Phase 2: weapons=${weapons}, armors=${armors}, quests=${quests.quests.length}`);
  console.log("\n=== Per-Server Stats ===");
  for (const [k, s] of Object.entries(serversOut)) {
    const srcStats = itemSourcesPayload.servers[k].stats;
    console.log(
      `  ${k.padEnd(8)} monsters=${s.stats.monsters} locs=${s.stats.locations} spots=${s.stats.spots} | sources: items=${srcStats.items} drop=${srcStats.drop} gather=${srcStats.gather} shop=${srcStats.shop} exch=${srcStats.exchange}`
    );
  }
  console.log(`\n=== Craft === legacyCraft=${legacyCraft.length}`);
  console.log(
    `\n=== Coords === total=${coordsStats.total} (landmarks=+${coordsStats.landmarkHits}, gather=+${coordsStats.gatherHits}, spawnHits=+${coordsStats.spawnHits})`
  );
  for (const b of coordsStats.benchResults) {
    console.log(
      `  [${b.ok ? "OK" : "DIFF"}] ${b.jp} (sid=${b.sid || "?"}) got=${JSON.stringify(b.got)} want=${JSON.stringify(b.want)}`
    );
  }
}

main().catch((err) => {
  console.error("[sync] FAILED:", err?.stack || err);
  process.exit(1);
});
