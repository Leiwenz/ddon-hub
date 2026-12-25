import { equipmentDisplay, foldText } from "./store.js";

// Slot and job order are part of the v2 share format. Keep existing indices stable.
export const JOB_ORDER = [
  "fighter", "seeker", "hunter", "priest", "shield_sage", "sorcerer",
  "warrior", "element_archer", "alchemist", "spirit_lancer", "high_scepter",
];

export const GEAR_SLOTS = [
  { key: "main", slot: "main", label: "主武器", short: "主武", group: "left", irCount: true },
  { key: "head", slot: "head", label: "头部防具", short: "頭部", group: "left", irCount: true },
  { key: "body", slot: "body", label: "胴体防具", short: "胴體", group: "left", irCount: true },
  { key: "arms", slot: "arms", label: "腕部防具", short: "腕部", group: "left", irCount: true },
  { key: "legs", slot: "legs", label: "脚部防具", short: "腳部", group: "left", irCount: true },
  { key: "underwear", slot: "underwear", label: "内衣", short: "內衣", group: "left", irCount: true },
  { key: "legwear", slot: "legwear", label: "内裤", short: "內褲", group: "left", irCount: true },
  { key: "mantle", slot: "mantle", label: "披风", short: "披風", group: "left", irCount: true },
  { key: "sub", slot: "sub", label: "副武器", short: "副武", group: "right", irCount: false },
  { key: "jewelry1", slot: "jewelry", label: "首饰 1", short: "首飾1", group: "right", irCount: false },
  { key: "jewelry2", slot: "jewelry", label: "首饰 2", short: "首飾2", group: "right", irCount: false },
  { key: "jewelry3", slot: "jewelry", label: "首饰 3", short: "首飾3", group: "right", irCount: false },
  { key: "jewelry4", slot: "jewelry", label: "首饰 4", short: "首飾4", group: "right", irCount: false },
  { key: "accessory", slot: "accessory", label: "提灯", short: "提燈", group: "top", irCount: false },
];

export const SLOT_BY_KEY = new Map(GEAR_SLOTS.map((s) => [s.key, s]));
const PLUS_UPGRADE_SLOTS = new Set(["main", "sub", "head", "body", "arms", "legs"]);

const JOB_EMBLEM_IDS = {
  fighter: "18143",
  seeker: "18144",
  hunter: "18145",
  priest: "18146",
  shield_sage: "18147",
  sorcerer: "18148",
  warrior: "18149",
  element_archer: "18150",
  alchemist: "18151",
  spirit_lancer: "18152",
  high_scepter: "21354",
};
const EMBLEM_ID_SET = new Set(Object.values(JOB_EMBLEM_IDS));

const INNATE_JEWELRY_MAP = new Map([
  // 無上系 12 件（固有能力，不計 Cost）
  ["18599", { t: "ab", id: "461", lv: 1, innate: true }],
  ["18600", { t: "ab", id: "461", lv: 1, innate: true }],
  ["18601", { t: "ab", id: "461", lv: 1, innate: true }],
  ["18602", { t: "ab", id: "462", lv: 1, innate: true }],
  ["18603", { t: "ab", id: "462", lv: 1, innate: true }],
  ["18604", { t: "ab", id: "462", lv: 1, innate: true }],
  ["18605", { t: "ab", id: "463", lv: 1, innate: true }],
  ["18606", { t: "ab", id: "463", lv: 1, innate: true }],
  ["18607", { t: "ab", id: "463", lv: 1, innate: true }],
  ["18608", { t: "ab", id: "464", lv: 1, innate: true }],
  ["18609", { t: "ab", id: "464", lv: 1, innate: true }],
  ["18610", { t: "ab", id: "464", lv: 1, innate: true }],
  // 極系列四天王 44 件（固有紫色特效）
  ...["21369", "21370", "21371", "21372", "21373", "21374", "21375", "21376", "21377", "21378", "21605"]
    .map((id) => [id, { t: "pur", text: "極限衝刺ST減少消耗", desc: "衝刺時消耗的耐力大幅減少，且移動速度提升", innate: true }]),
  ...["21299", "21300", "21301", "21302", "21303", "21304", "21305", "21306", "21307", "21308", "21570"]
    .map((id) => [id, { t: "pur", text: "極限攀巖速度提昇", desc: "攀爬大型魔物時的移動速度大幅提升", innate: true }]),
  ...["21309", "21310", "21311", "21312", "21313", "21314", "21315", "21316", "21317", "21318", "21569"]
    .map((id) => [id, { t: "pur", text: "極限跳躍力提昇", desc: "跳躍時可跳得更高", innate: true }]),
  ...["21359", "21360", "21361", "21362", "21363", "21364", "21365", "21366", "21367", "21368", "21604"]
    .map((id) => [id, { t: "pur", text: "極限·重量減輕", desc: "大幅減輕裝備武器與防具的負重", innate: true }]),
  // 普通機動手環 & 祝福新手戒指 5 件
  ["11048", { t: "pur", text: "減少衝刺耐力消耗", desc: "衝刺時消耗的耐力減少", innate: true }],
  ["11049", { t: "pur", text: "跳躍力提昇", desc: "跳躍時可跳得更高", innate: true }],
  ["11050", { t: "pur", text: "提升攀爬速度", desc: "攀爬時的移動速度提升", innate: true }],
  ["11652", { t: "pur", text: "減輕重量", desc: "減輕裝備武器與防具的負重", innate: true }],
  ["11718", { t: "pur", text: "低等級時經驗獲取量上升", desc: "低等級時獲得的經驗值上升", innate: true }],
]);

function getInnateJewelryBonus(item) {
  if (!item || item.slot !== "jewelry") return null;
  return INNATE_JEWELRY_MAP.get(String(item.id)) || null;
}

export const EMBLEM_STAT_DEFS = [
  ["atk", "物理攻擊力", 20],
  ["matk", "魔法攻擊力", 20],
  ["blow", "擊飛強度", 60],
  ["crit", "暴擊", 20],
  ["fat", "疲勞攻擊力", 20],
  ["ko", "眩暈攻擊力", 20],
  ["end", "耐久力", 100],
  ["heal", "生命治癒力", 100],
  ["hp", "最大體力", 200],
  ["st", "最大耐力", 150],
];

const EXTRA_ROLL_STAT_DEFS = [
  ["STAT_ATK", "物理攻擊力", 15],
  ["STAT_MATK", "魔法攻擊力", 15],
  ["STAT_DEF", "物理防禦力", 15],
  ["STAT_MDEF", "魔法防禦力", 15],
  ["STAT_BLOW", "擊飛強度", 20],
  ["STAT_CRIT", "暴擊", 5],
  ["STAT_FATIGUE", "疲勞攻擊力", 10],
  ["KNOCKOUT_POWER", "眩暈攻擊力", 10],
  ["ENDURANCE", "耐久力", 20],
  ["HEALING_POWER", "生命治癒力", 20],
  ["MAX_HEALTH", "最大體力", 100],
  ["MAX_STAMINA", "最大耐力", 60],
];

export const ELEMENT_RESISTS = [
  ["FIRE_RESIST", "火"],
  ["ICE_RESIST", "冰"],
  ["THUNDER_RESIST", "雷"],
  ["HOLY_RESIST", "圣"],
  ["DARK_RESIST", "暗"],
];

const CREST_TO_STAT = {
  ATTACK_UP_ELEMENT: "atk",
  MAGICATTACK_UP_ELEMENT: "matk",
  POWERREV_UP_ELEMENT: "blow",
  StanSav_UP_ELEMENT: "knockout",
  WEIGHT_DOWN_ELEMENT: "weightDown",
  DEFENCE_UP_ELEMENT: "def",
  MAGICDEFENSE_UP_ELEMENT: "mdef",
  DURABILITY_UP_ELEMENT: "endurance",
  SPIRIT_UP_ELEMENT: "healing",
  HP_UP_ELEMENT: "maxHp",
  ST_UP_ELEMENT: "maxSt",
};

const CREST_SLAYER_MAP = {
  VsEm00_DEMIHUMAN_UP_ELEMENT: "DEMIHUMAN_SLAYER",
  VsEm01_BEAST_UP_ELEMENT: "BEAST_SLAYER",
  VsEm02_KIZIN_UP_ELEMENT: "OGRE_SLAYER",
  VsEm03_ZOMBIE_UP_ELEMENT: "UNDEAD_SLAYER",
  VsEm04_SKELETON_UP_ELEMENT: "SKELETON_SLAYER",
  VsEm05_WINGED_UP_ELEMENT: "WINGED_SLAYER",
  VsEm06_GIANT_UP_ELEMENT: "GIANT_SLAYER",
  VsEm08_GHOST_UP_ELEMENT: "SPIRIT_SLAYER",
  VsEm09_CURSE_UP_ELEMENT: "DEMON_SLAYER",
  VsEm10_ART_EVIL_UP_ELEMENT: "GOLEM_SLAYER",
  VsEm11_HUMAN_UP_ELEMENT: "HUMAN_SLAYER",
  VsEm12_ALCHEMY_UP_ELEMENT: "ALCHEMY_SLAYER",
  VsEm13_DRAGON_UP_ELEMENT: "DRAGON_SLAYER",
  VsEm15_EROSION_UP_ELEMENT: "CORRUPTED_SLAYER",
  VsEm16_ARMORED_UP_ELEMENT: "WARREADY_SLAYER",
};

const CREST_INFLICT_MAP = {
  PoisonSav_UP_ELEMENT: "INFLICT_POISON",
  SlowSav_UP_ELEMENT: "INFLICT_TORPOR",
  SleepSav_UP_ELEMENT: "INFLICT_SLEEP",
  WaterSav_UP_ELEMENT: "INFLICT_DRENCHING",
  OilSav_UP_ELEMENT: "INFLICT_TARRING",
  SealSav_UP_ELEMENT: "INFLICT_SKILL_STIFLING",
  StoneSav_UP_ELEMENT: "INFLICT_PETRIFICATION",
  GoldSav_UP_ELEMENT: "INFLICT_GOLDEN",
  SpredSav_UP_ELEMENT: "INFLICT_CATCHING_FIRE",
  FreezeSav_UP_ELEMENT: "INFLICT_FROZEN_SOLID",
  ShockSav_UP_ELEMENT: "INFLICT_SHOCK",
  CrossSav_UP_ELEMENT: "INFLICT_HOLY_DRAIN",
  BlindSav_UP_ELEMENT: "INFLICT_BLIND",
  FallFireSav_UP_ELEMENT: "INFLICT_FIRE_RES_DOWN",
  FallIceSav_UP_ELEMENT: "INFLICT_ICE_RES_DOWN",
  FallThunderSav_UP_ELEMENT: "INFLICT_THUNDER_RES_DOWN",
  FallSaintSav_UP_ELEMENT: "INFLICT_HOLY_RES_DOWN",
  FallBlindSav_UP_ELEMENT: "INFLICT_DARK_RES_DOWN",
  FallAttackSav_UP_ELEMENT: "INFLICT_PHYS_ATK_DOWN",
  FallDefSav_UP_ELEMENT: "INFLICT_PHYS_DEF_DOWN",
  FallMagicSav_UP_ELEMENT: "INFLICT_MAG_ATK_DOWN",
  FallMagicDefSav_UP_ELEMENT: "INFLICT_MAG_DEF_DOWN",
};

const CREST_ELEM_DEF_MAP = {
  FireEleDef_UP_ELEMENT: "FIRE_RESIST",
  IceEleDef_UP_ELEMENT: "ICE_RESIST",
  ThunderEleDef_UP_ELEMENT: "THUNDER_RESIST",
  SaintEleDef_UP_ELEMENT: "HOLY_RESIST",
  DarkEleDef_UP_ELEMENT: "DARK_RESIST",
};

const CREST_AILMENT_DEF_MAP = {
  SpredDef_UP_ELEMENT: "RESIST_CATCHING_FIRE",
  FreezeDef_UP_ELEMENT: "RESIST_FROZEN_SOLID",
  ShockDef_UP_ELEMENT: "RESIST_SHOCK",
  CrossDef_UP_ELEMENT: "RESIST_HOLY_DRAIN",
  BlindDef_UP_ELEMENT: "RESIST_BLIND",
  PoisonDef_UP_ELEMENT: "RESIST_POISON",
  SlowDef_UP_ELEMENT: "RESIST_TORPOR",
  SleepDef_UP_ELEMENT: "RESIST_SLEEP",
  StanDef_UP_ELEMENT: "RESIST_KNOCKOUT",
  SealDef_UP_ELEMENT: "RESIST_SKILL_STIFLING",
  CurseDef_UP_ELEMENT: "RESIST_CURSE",
  StoneDef_UP_ELEMENT: "RESIST_PETRIFICATION",
  GoldDef_UP_ELEMENT: "RESIST_GOLDEN",
  SoftBodyDef_UP_ELEMENT: "RESIST_FRAIL",
  WaterDef_UP_ELEMENT: "RESIST_DRENCHING",
  OilDef_UP_ELEMENT: "RESIST_TARRING",
  FallFireDef_UP_ELEMENT: "RESIST_FIRE_RES_DOWN",
  FallIceDef_UP_ELEMENT: "RESIST_ICE_RES_DOWN",
  FallThunderDef_UP_ELEMENT: "RESIST_THUNDER_RES_DOWN",
  FallSaintDef_UP_ELEMENT: "RESIST_HOLY_RES_DOWN",
  FallBlindDef_UP_ELEMENT: "RESIST_DARK_RES_DOWN",
  FallAttackDef_UP_ELEMENT: "RESIST_PHYS_ATK_DOWN",
  FallMagicAttackDef_UP_ELEMENT: "RESIST_MAG_ATK_DOWN",
  FallDefenceDef_UP_ELEMENT: "RESIST_PHYS_DEF_DOWN",
  FallMagicDefenceDef_UP_ELEMENT: "RESIST_MAG_DEF_DOWN",
};

export const CUSTOM_GEAR_ID = "__custom__";
export function clampInt(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeCustomGear(raw, isWeapon = true) {
  const r = raw && typeof raw === "object" ? raw : {};
  const name = String(r.n ?? r.name ?? "").trim().slice(0, 40) || "自訂裝備";
  return {
    name,
    ir: clampInt(r.ir, 0, 999, 115),
    lv: clampInt(r.lv, 1, 999, 95),
    q: clampInt(r.q, 0, 5, 4),
    w: clampInt(r.w, 0, 999, isWeapon ? 70 : 30),
    atk: clampInt(r.atk, 0, 99999, 0),
    matk: clampInt(r.matk, 0, 99999, 0),
    def: clampInt(r.def, 0, 99999, 0),
    mdef: clampInt(r.mdef, 0, 99999, 0),
    blow: clampInt(r.blow, 0, 9999, 0),
    ko: clampInt(r.ko, 0, 9999, 0),
    crit: clampInt(r.crit, 0, 999, 0),
    end: clampInt(r.end, 0, 9999, 0),
    hp: clampInt(r.hp, 0, 99999, 0),
    st: clampInt(r.st, 0, 99999, 0),
    crest: clampInt(r.cr ?? r.crest, 0, 4, 4),
    phys: String(r.ph ?? r.phys ?? ""),
    ele: String(r.el ?? r.ele ?? ""),
    iconId: clampInt(r.ic ?? r.iconId, 0, 999999, 0),
  };
}

export function emptyEmblemState() {
  return { stats: {}, gems: [null, null, null, null] };
}

export function normalizeEmblem(raw, legacyNote = "") {
  const out = emptyEmblemState();
  if (raw && typeof raw === "object") {
    const srcStats = raw.s || raw.stats || {};
    for (const [k] of EMBLEM_STAT_DEFS) {
      const n = Number(srcStats[k]);
      if (Number.isFinite(n) && n !== 0) out.stats[k] = Math.max(-999, Math.min(999, Math.round(n)));
    }
    const srcGems = Array.isArray(raw.g) ? raw.g : Array.isArray(raw.gems) ? raw.gems : [];
    for (let i = 0; i < 4; i++) {
      const g = srcGems[i];
      if (!g) continue;
      if (Array.isArray(g)) {
        if (g[0] === "ab" && g[1]) out.gems[i] = { t: "ab", id: String(g[1]), lv: Math.max(1, Math.min(10, Number(g[2] || 6))) };
        else if (g[0] === "red" && g[1]) out.gems[i] = { t: "red", text: String(g[1]).slice(0, 60) };
      } else if (typeof g === "object") {
        if (g.t === "ab" && g.id) out.gems[i] = { t: "ab", id: String(g.id), lv: Math.max(1, Math.min(10, Number(g.lv || 6))) };
        else if (g.t === "red" && g.text) out.gems[i] = { t: "red", text: String(g.text).slice(0, 60) };
      }
    }
  } else if (legacyNote && typeof legacyNote === "string" && legacyNote.trim()) {
    out.gems[0] = { t: "red", text: legacyNote.trim().slice(0, 60) };
  }
  return out;
}

// The catalogue is immutable for the session. No server, player or draft
// state belongs in this cache.
let lastCatalogue;

function catalogueFor(meta, equipment, builder) {
  if (lastCatalogue?.meta === meta && lastCatalogue.equipment === equipment && lastCatalogue.builder === builder) {
    return lastCatalogue;
  }
  const jobLabels = builder.jobLabels || equipment.jobLabels || {};
  const paramLabels = equipment.paramLabels || {};
  const crestParamLabels = builder.crestParamLabels || {};

  // Pre-index equipment by slot for instant modal filtering (keep 11 Job Emblem Stones out of jewelry picker)
  const equipBySlot = new Map();
  for (const item of equipment.items) {
    if (EMBLEM_ID_SET.has(item.id)) continue;
    if (!equipBySlot.has(item.slot)) equipBySlot.set(item.slot, []);
    const names = equipmentDisplay(meta, item);
    const maxTier = item.tiers[item.tiers.length - 1];
    equipBySlot.get(item.slot).push({
      item,
      names,
      maxTier,
      hay: foldText(
        [item.id, ...item.tiers.map((t) => t.id), names.zh, names.ja, names.en, item.nameEn].join(" "),
        meta.charMap
      ),
    });
  }

  // Build searchable catalog for Blackshatter Lantern / Jewelry random rolls
  const rollOptions = [
    ...Object.entries(paramLabels)
      .filter(([k]) => k.startsWith("INFLICT_"))
      .map(([k, lbl]) => ({ key: k, label: `附加【${lbl.replace(/积蓄值$/, "")}】積累值`, group: "異常積蓄", defVal: 50 })),
    ...Object.entries(paramLabels)
      .filter(([k]) => k.endsWith("_SLAYER"))
      .map(([k, lbl]) => ({ key: k, label: `對敵特攻【${lbl.replace(/特攻$/, "")}】`, group: "對敵特攻", defVal: 20 })),
    ...ELEMENT_RESISTS.map(([k, lbl]) => ({ key: k, label: `${lbl}屬性耐性`, group: "屬性耐性", defVal: 15 })),
    ...EXTRA_ROLL_STAT_DEFS.map(([k, lbl, defVal]) => ({ key: k, label: lbl, group: "基礎屬性", defVal })),
    ...Object.entries(paramLabels)
      .filter(([k]) => k.startsWith("RESIST_"))
      .map(([k, lbl]) => ({ key: k, label: lbl, group: "異常耐性", defVal: 20 })),
  ].map((o) => ({ ...o, hay: foldText(`${o.key} ${o.label} ${o.group}`, meta.charMap) }));
  const rollOptionByKey = new Map(rollOptions.map((o) => [o.key, o]));

  // Check which jobs have sub weapons
  const jobsWithSub = new Set();
  for (const row of equipBySlot.get("sub") || []) {
    for (const j of row.item.jobs) jobsWithSub.add(j);
  }

  // Pre-index crests & abilities for fast search
  const crestIndex = (builder.crests || []).map((c) => {
    const label = c.zh || c.ja || c.en || c.id;
    const paramText = (c.params || [])
      .map(([k, v]) => `${crestParamLabels[k] || k}${v ? ` +${v}${k === "WEIGHT_DOWN_ELEMENT" ? "%" : ""}` : ""}`)
      .join(" / ");
    return {
      ...c,
      label,
      paramText,
      hay: foldText(`${c.id} ${c.zh} ${c.ja} ${c.en} ${paramText}`, meta.charMap),
    };
  });

  const abilityIndex = (builder.abilities || []).map((a) => {
    const jobText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
    return {
      ...a,
      label: a.zh || a.ja || a.en || a.id,
      jobText,
      hay: foldText(`${a.id} ${a.zh} ${a.ja} ${a.en} ${a.descZh} ${jobText}`, meta.charMap),
    };
  });

  lastCatalogue = {
    meta, equipment, builder, jobLabels, paramLabels, crestParamLabels,
    equipBySlot, jobsWithSub, rollOptions, rollOptionByKey, crestIndex, abilityIndex,
  };
  return lastCatalogue;
}

export function createBuildModel(state, meta, serverKey, equipment, builder) {
  const catalogue = catalogueFor(meta, equipment, builder);
  const { equipBySlot, jobsWithSub, jobLabels, paramLabels, crestParamLabels } = catalogue;

  function currentEmblemItem() {
    return equipment.byId.get(JOB_EMBLEM_IDS[state.job]) || null;
  }

  function defaultIconForSlot(slotDef) {
    const list = equipBySlot.get(slotDef.slot) || [];
    const hit = list.find((e) => e.item.jobs.includes(state.job) && e.item.iconId) || list.find((e) => e.item.iconId);
    return hit ? hit.item.iconId : 0;
  }

  function slotItemDisplay(item, tier) {
    if (item?.id === CUSTOM_GEAR_ID) {
      const q = Number(tier?.q || 0);
      const stars = q === 5 ? "★★★★+" : q > 0 ? "★".repeat(Math.min(q, 4)) : "";
      return { label: `${item.nameZh || "自訂裝備"}${stars}`, sub: "自訂 / 私服裝備", zh: item.nameZh || "自訂裝備", ja: "", en: "" };
    }
    return equipmentDisplay(meta, item, tier?.id);
  }

  function tierStats(tier, item) {
    if (!tier?.legacy) return tier;
    if (serverKey === "legacy") {
      return { ...tier, ...tier.legacy };
    }
    if (item?.slot === "jewelry") {
      const merged = { ...tier };
      if (!merged.atk && tier.legacy.atk) merged.atk = tier.legacy.atk;
      if (!merged.matk && tier.legacy.matk) merged.matk = tier.legacy.matk;
      if (!merged.def && tier.legacy.def) merged.def = tier.legacy.def;
      if (!merged.mdef && tier.legacy.mdef) merged.mdef = tier.legacy.mdef;
      return merged;
    }
    return tier;
  }

  function resolveSlot(slotKey) {
    const g = state.gear[slotKey];
    if (!g?.id) return null;
    if (g.id === CUSTOM_GEAR_ID && g.custom) {
      const slotDef = SLOT_BY_KEY.get(slotKey);
      if (!slotDef) return null;
      const isWeapon = slotDef.slot === "main" || slotDef.slot === "sub";
      const c = normalizeCustomGear(g.custom, isWeapon);
      const params = [];
      if (c.blow) {
        params.push(["BLOW_POWER_SLASHING", c.blow]);
        params.push(["BLOW_POWER_BBLUNT", c.blow]);
      }
      if (c.ko) params.push(["KNOCKOUT_POWER", c.ko]);
      if (c.crit) params.push(["STAT_CRIT", c.crit]);
      if (c.end) params.push(["ENDURANCE", c.end]);
      if (c.hp) params.push(["MAX_HEALTH", c.hp]);
      if (c.st) params.push(["MAX_STAMINA", c.st]);
      const tier = {
        id: CUSTOM_GEAR_ID,
        q: c.q,
        ir: c.ir,
        lv: c.lv,
        atk: c.atk,
        matk: c.matk,
        def: c.def,
        mdef: c.mdef,
        w: c.w,
        crest: c.crest,
        params,
      };
      const item = {
        id: CUSTOM_GEAR_ID,
        kind: isWeapon ? "weapon" : "armor",
        slot: slotDef.slot,
        jobs: [state.job],
        nameZh: c.name,
        iconId: c.iconId || defaultIconForSlot(slotDef),
        phys: c.phys || "",
        ele: c.ele || "",
        bazaar: false,
        sell: 0,
        tiers: [tier],
      };
      const crestCount = Math.max(0, Math.min(4, Number(c.crest || 0)));
      const crests = Array.from({ length: crestCount }, (_, i) => g.crests?.[i] || "");
      const rolls = Array.isArray(g.rolls) ? g.rolls : [];
      const bonuses = Array.isArray(g.bonuses) ? g.bonuses : [];
      return { item, tier, stats: tier, crestCount, baseCrest: crestCount, plus: 0, maxPlus: 0, crests, rolls, bonuses, innate: null, isCustom: true, custom: c };
    }
    const item = equipment.byId.get(g.id);
    if (!item) return null;
    const tier = item.tiers.find((t) => t.id === g.tierId) || item.tiers[item.tiers.length - 1];
    const stats = tierStats(tier, item);
    const canSocketCrest = item.slot !== "jewelry" && item.slot !== "accessory";
    const baseCrest = canSocketCrest ? Math.max(0, Number(tier.crest || 0)) : 0;
    const maxPlus = PLUS_UPGRADE_SLOTS.has(item.slot) && baseCrest < 4 ? Math.min(3, 4 - baseCrest) : 0;
    const plus = Math.min(maxPlus, clampInt(g.plus, 0, 3, 0));
    const crestCount = canSocketCrest ? Math.min(4, baseCrest + plus) : 0;
    const crests = Array.from({ length: crestCount }, (_, i) => g.crests?.[i] || "");
    const rolls = Array.isArray(g.rolls) ? g.rolls : [];
    const bonuses = Array.isArray(g.bonuses) ? g.bonuses : [];
    const innate = getInnateJewelryBonus(item);
    return { item, tier, stats, crestCount, baseCrest, plus, maxPlus, crests, rolls, bonuses, innate, isCustom: false };
  }

  function computeTotals() {
    let equipAtk = 0, equipMatk = 0, equipDef = 0, equipMdef = 0;
    let crestAtk = 0, crestMatk = 0, crestDef = 0, crestMdef = 0, crestBlow = 0, crestKo = 0, crestWeightDown = 0;
    let blowSlash = 0, blowBlunt = 0, knockout = 0, endurance = 0, healing = 0, guard = 0;
    let crit = 0, fatigue = 0;
    let maxHp = 0, maxSt = 0, weight = 0;
    let irSum = 0;
    let irCount = 0;
    const elemResists = Object.fromEntries(ELEMENT_RESISTS.map(([k]) => [k, 0]));
    const ailmentResists = new Map();
    const slayers = new Map();
    const inflicts = new Map();
    const extraEffects = new Map();
    const usedGearList = [];
    const usedCrestCounts = new Map();
    const bonusAbilities = [];
    const emblemRedGems = [];

    const applyParam = (pk, pv) => {
      if (!Number.isFinite(pv) || pv === 0) return;
      if (pk === "STAT_ATK") equipAtk += pv;
      else if (pk === "STAT_MATK") equipMatk += pv;
      else if (pk === "STAT_DEF") equipDef += pv;
      else if (pk === "STAT_MDEF") equipMdef += pv;
      else if (pk === "STAT_BLOW") { blowSlash += pv; blowBlunt += pv; }
      else if (pk === "STAT_CRIT") crit += pv;
      else if (pk === "STAT_FATIGUE") fatigue += pv;
      else if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S") blowSlash += pv;
      else if (pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") blowBlunt += pv;
      else if (pk === "KNOCKOUT_POWER") knockout += pv;
      else if (pk === "ENDURANCE") endurance += pv;
      else if (pk === "HEALING_POWER") healing += pv;
      else if (pk === "GUARD_POWER") guard += pv;
      else if (pk === "MAX_HEALTH") maxHp += pv;
      else if (pk === "MAX_STAMINA") maxSt += pv;
      else if (Object.hasOwn(elemResists, pk)) elemResists[pk] += pv;
      else if (pk.startsWith("RESIST_")) ailmentResists.set(pk, (ailmentResists.get(pk) || 0) + pv);
      else if (pk.endsWith("_SLAYER")) slayers.set(pk, (slayers.get(pk) || 0) + pv);
      else if (pk.startsWith("INFLICT_")) inflicts.set(pk, (inflicts.get(pk) || 0) + pv);
      else extraEffects.set(paramLabels[pk] || pk, (extraEffects.get(paramLabels[pk] || pk) || 0) + pv);
    };

    for (const def of GEAR_SLOTS) {
      if (def.key === "sub" && !jobsWithSub.has(state.job)) continue;
      const eq = resolveSlot(def.key);
      if (!eq) continue;
      const { item, tier, stats, crests, rolls, bonuses, innate, isCustom, plus } = eq;
      const disp = slotItemDisplay(item, tier);
      usedGearList.push({ slotLabel: def.label, item, tier, stats, isCustom, plus });
      if (def.irCount) {
        irSum += Number(stats.ir || 0);
        irCount++;
      }
      equipAtk += Number(stats.atk || 0);
      equipMatk += Number(stats.matk || 0);
      equipDef += Number(stats.def || 0);
      equipMdef += Number(stats.mdef || 0);
      const rawW = Number(stats.w || 0);
      let itemWeightPct = 0;

      for (const [pk, pvRaw] of tier.params || []) {
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        applyParam(pk, pv);
      }

      for (const [pk, pvRaw] of rolls) {
        applyParam(pk, Number(pvRaw || 0));
      }

      if (innate) {
        if (innate.t === "ab" && innate.id) {
          bonusAbilities.push({ id: innate.id, lv: Number(innate.lv || 1), source: `${def.short} · ${disp.label}（固有）` });
        } else if (innate.t === "pur" && innate.text) {
          emblemRedGems.push({ t: "pur", text: innate.text, source: `${def.short} · ${disp.label}（固有）` });
        }
      }

      for (const b of bonuses) {
        if (!b) continue;
        if (b.t === "red" || b.t === "pur") {
          if (innate?.t === "pur" && b.text === innate.text) continue;
          if (b.text) emblemRedGems.push({ t: b.t, text: b.text, source: `${def.short} · ${disp.label}` });
        } else if (b.id) {
          if (innate?.t === "ab" && String(b.id) === String(innate.id)) continue;
          bonusAbilities.push({ id: b.id, lv: Number(b.lv || 6), source: `${def.short} · ${disp.label}` });
        }
      }

      for (const cid of crests) {
        if (!cid) continue;
        const crest = builder.crestById.get(cid);
        if (!crest) continue;
        usedCrestCounts.set(cid, (usedCrestCounts.get(cid) || 0) + 1);
        for (const [ck, cvRaw] of crest.params || []) {
          const cv = Number(cvRaw || 0);
          const statKey = CREST_TO_STAT[ck];
          if (statKey === "atk") crestAtk += cv;
          else if (statKey === "matk") crestMatk += cv;
          else if (statKey === "def") crestDef += cv;
          else if (statKey === "mdef") crestMdef += cv;
          else if (statKey === "blow") crestBlow += cv;
          else if (statKey === "knockout") crestKo += cv;
          else if (statKey === "weightDown") itemWeightPct += cv;
          else if (statKey === "endurance") endurance += cv;
          else if (statKey === "healing") healing += cv;
          else if (statKey === "maxHp") maxHp += cv;
          else if (statKey === "maxSt") maxSt += cv;
          else if (CREST_ELEM_DEF_MAP[ck]) {
            elemResists[CREST_ELEM_DEF_MAP[ck]] += cv;
          } else if (CREST_AILMENT_DEF_MAP[ck]) {
            const ak = CREST_AILMENT_DEF_MAP[ck];
            ailmentResists.set(ak, (ailmentResists.get(ak) || 0) + cv);
          } else if (CREST_SLAYER_MAP[ck]) {
            const sk = CREST_SLAYER_MAP[ck];
            slayers.set(sk, (slayers.get(sk) || 0) + cv);
          } else if (CREST_INFLICT_MAP[ck]) {
            const ik = CREST_INFLICT_MAP[ck];
            inflicts.set(ik, (inflicts.get(ik) || 0) + cv);
          } else {
            const lbl = crestParamLabels[ck] || ck;
            extraEffects.set(lbl, (extraEffects.get(lbl) || 0) + (cv || 1));
          }
        }
      }
      const netW = itemWeightPct > 0 ? Math.max(0, Math.round(rawW * (100 - Math.min(99, itemWeightPct)) / 100)) : rawW;
      weight += rawW;
      crestWeightDown += rawW - netW;
    }

    // Apply Job Emblem Stone self-allocated EP stats & 4 gem slots
    const emS = state.emblem?.stats || {};
    equipAtk += Number(emS.atk || 0);
    equipMatk += Number(emS.matk || 0);
    blowSlash += Number(emS.blow || 0);
    blowBlunt += Number(emS.blow || 0);
    crit += Number(emS.crit || 0);
    fatigue += Number(emS.fat || 0);
    knockout += Number(emS.ko || 0);
    endurance += Number(emS.end || 0);
    healing += Number(emS.heal || 0);
    maxHp += Number(emS.hp || 0);
    maxSt += Number(emS.st || 0);

    const embItem = currentEmblemItem();
    const embName = embItem ? equipmentDisplay(meta, embItem).label : `${jobLabels[state.job] || state.job} 徽章石`;
    for (const g of state.emblem?.gems || []) {
      if (!g) continue;
      if (g.t === "ab" && g.id) {
        bonusAbilities.push({ id: g.id, lv: Number(g.lv || 6), source: `徽章石 · ${embName}` });
      } else if (g.t === "red" && g.text) {
        emblemRedGems.push({ t: "red", text: g.text, source: `徽章石 · ${embName}` });
      }
    }

    const avgIr = irCount > 0 ? Math.floor(irSum / 8) : 0;
    const netWeight = Math.max(0, weight - crestWeightDown);
    const totalCost = state.abilities.reduce((sum, id) => sum + Number(builder.abilityById.get(id)?.cost || 0), 0);

    return {
      avgIr,
      irSum,
      irCount,
      equipAtk, crestAtk, totalAtk: equipAtk + crestAtk,
      equipMatk, crestMatk, totalMatk: equipMatk + crestMatk,
      equipDef, crestDef, totalDef: equipDef + crestDef,
      equipMdef, crestMdef, totalMdef: equipMdef + crestMdef,
      blowSlash, blowBlunt, crestBlow,
      knockout: knockout + crestKo,
      crestKo,
      crit, fatigue,
      endurance, healing, guard, maxHp, maxSt,
      weight, crestWeightDown, netWeight,
      elemResists, ailmentResists, slayers, inflicts, extraEffects,
      usedGearList, usedCrestCounts, totalCost,
      bonusAbilities, emblemRedGems,
    };
  }

  return {
    ...catalogue, currentEmblemItem, defaultIconForSlot, slotItemDisplay, tierStats, resolveSlot, computeTotals,
  };
}
