import {
  buildHash,
  equipIconHtml,
  equipmentDisplay,
  equipmentHash,
  esc,
  foldText,
  itemDisplay,
  jobIconHtml,
  loadBuilder,
  loadCraft,
  loadEquipment,
  loadServerPack,
  starLabel,
  toast,
} from "./store.js";

const STORAGE_KEY = "ddon.builds.v1";
const PUBLISHED_KEY = "ddon.published.v1";
const AUTHOR_KEY = "ddon.author.v1";

const JOB_ORDER = [
  "fighter", "seeker", "hunter", "priest", "shield_sage", "sorcerer",
  "warrior", "element_archer", "alchemist", "spirit_lancer", "high_scepter",
];

const GEAR_SLOTS = [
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

const LEFT_SLOT_KEYS = ["main", "head", "body", "arms", "legs", "underwear", "legwear", "mantle"];
const RIGHT_SLOT_TRACK = ["sub", null, null, "jewelry1", "jewelry2", "jewelry3", "jewelry4", "emblem"];
const SLOT_BY_KEY = new Map(GEAR_SLOTS.map((s) => [s.key, s]));
const ROLLABLE_SLOTS = new Set(["accessory", "jewelry1", "jewelry2", "jewelry3", "jewelry4"]);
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

const EMBLEM_STAT_DEFS = [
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

const PHYS_LABELS = { Slash: "斬", Strike: "打", Pierce: "突", Blunt: "打", Shot: "射" };
const ELEM_LABELS = { Fire: "火", Ice: "冰", Thunder: "雷", Holy: "聖", Dark: "暗" };

function weightTierLabel(w) {
  if (w <= 0) return "無負重";
  if (w < 250) return "非常輕";
  if (w < 420) return "輕";
  if (w < 620) return "普通";
  if (w < 820) return "稍重";
  return "重";
}

const ELEMENT_RESISTS = [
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

const CREST_COLORS = [
  "#9aa1ad", "#e6e8ec", "#e07070", "#7fb2ff", "#57c08a",
  "#e0b153", "#c886ff", "#ff9d66", "#5bd3d3", "#ff7db8",
];

const CUSTOM_GEAR_ID = "__custom__";
const CUSTOM_PARAM_LABELS = { STAT_CRIT: "暴擊" };

function clampInt(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeCustomGear(raw, isWeapon = true) {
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

function packCustomGear(c) {
  // Missing IR and weight use nonzero defaults, so explicit zeroes must be stored.
  const out = { n: c.name, q: c.q, cr: c.crest, ir: c.ir, w: c.w };
  for (const k of ["lv", "atk", "matk", "def", "mdef", "blow", "ko", "crit", "end", "hp", "st"]) {
    if (c[k]) out[k] = c[k];
  }
  if (c.phys) out.ph = c.phys;
  if (c.ele) out.el = c.ele;
  if (c.iconId) out.ic = c.iconId;
  return out;
}

function starText(q) {
  if (q === 5) return "★★★★+";
  return starLabel(q);
}

function readSavedBuilds() {
  const raw = localStorage.getItem(STORAGE_KEY);
  const list = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error("Invalid saved builds");
  return list.filter((b) => b && typeof b.name === "string" && b.name && b.data);
}

function loadSavedBuilds() {
  try {
    return readSavedBuilds();
  } catch {
    return [];
  }
}

// Compare the record the user chose with the latest version, not the position
// in a previously rendered list. In secure contexts, serialize writers across tabs.
function sameSavedBuild(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function writeSavedBuild(expected, replacement) {
  const update = () => {
    const list = readSavedBuilds();
    const name = expected?.name ?? replacement?.name;
    if (!name) return "stale";
    const index = list.findIndex((b) => b.name === name);
    if (!sameSavedBuild(list[index], expected)) return "stale";
    if (replacement && replacement.name !== name && list.some((b) => b.name === replacement.name)) {
      return "duplicate";
    }
    if (!replacement) list.splice(index, 1);
    else if (index >= 0) list[index] = replacement;
    else list.unshift(replacement);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return "ok";
  };
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(STORAGE_KEY, update) : update();
}

function loadPublishedMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PUBLISHED_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function savePublishedMap(map) {
  try {
    localStorage.setItem(PUBLISHED_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function loadLastAuthor() {
  try {
    return String(localStorage.getItem(AUTHOR_KEY) || "").slice(0, 24);
  } catch {
    return "";
  }
}

function saveLastAuthor(name) {
  try {
    localStorage.setItem(AUTHOR_KEY, String(name || "").trim().slice(0, 24));
  } catch {
    // ignore storage quota errors
  }
}

function formatPubTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  const d = new Date(n);
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function emptyEmblemState() {
  return { stats: {}, gems: [null, null, null, null] };
}

function normalizeEmblem(raw, legacyNote = "") {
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

export function encodeBuild(state) {
  const packedSkills = Array.from({ length: 8 }, (_, i) => String(state.skills[i] || ""));
  while (packedSkills.length && !packedSkills[packedSkills.length - 1]) packedSkills.pop();
  const compact = {
    j: state.job,
    c: state.costCap,
    g: {},
    s: packedSkills,
    a: state.abilities.slice(0, 10),
  };
  if (state.name?.trim()) compact.n = state.name.trim().slice(0, 40);
  const emStats = {};
  for (const [k, v] of Object.entries(state.emblem?.stats || {})) {
    const n = Number(v);
    if (Number.isFinite(n) && n !== 0) emStats[k] = Math.round(n);
  }
  const emGems = (state.emblem?.gems || []).slice(0, 4).map((g) => {
    if (!g) return null;
    if (g.t === "ab" && g.id) return ["ab", String(g.id), Number(g.lv || 6)];
    if (g.t === "red" && g.text) return ["red", String(g.text).slice(0, 60)];
    return null;
  });
  if (Object.keys(emStats).length || emGems.some(Boolean)) {
    compact.em = {};
    if (Object.keys(emStats).length) compact.em.s = emStats;
    if (emGems.some(Boolean)) compact.em.g = emGems;
  }
  for (const [k, v] of Object.entries(state.gear)) {
    if (!v?.id) continue;
    const isCustom = v.id === CUSTOM_GEAR_ID && v.custom;
    const maxRolls = isCustom ? 5 : 3;
    const plus = isCustom ? 0 : clampInt(v.plus, 0, 3, 0);
    const crests = (v.crests || []).map((x) => x || "");
    const rolls = (v.rolls || [])
      .filter((r) => Array.isArray(r) && r[0] && Number.isFinite(Number(r[1])) && Number(r[1]) !== 0)
      .slice(0, maxRolls)
      .map(([pk, pv]) => [String(pk), Math.round(Number(pv))]);
    const bonuses = (v.bonuses || [])
      .filter((b) => b && (b.id || b.text))
      .slice(0, 2)
      .map((b) => {
        if (b.t === "red" || b.t === "pur") return [b.t, String(b.text || "").slice(0, 60)];
        return [String(b.id), Math.max(1, Math.min(10, Number(b.lv || 6)))];
      });
    const entry = isCustom ? ["~", packCustomGear(v.custom)] : [v.id, v.tierId];
    if (crests.some(Boolean) || rolls.length || bonuses.length || plus > 0) entry.push(crests);
    if (rolls.length || bonuses.length || plus > 0) entry.push(rolls);
    if (bonuses.length || plus > 0) entry.push(bonuses);
    if (plus > 0) entry.push(plus);
    compact.g[k] = entry;
  }
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeBuild(raw) {
  if (!raw) return null;
  try {
    const pad = raw.length % 4 === 0 ? "" : "=".repeat(4 - (raw.length % 4));
    const bin = atob(raw.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj !== "object") return null;
    const gear = {};
    for (const [k, val] of Object.entries(obj.g || {})) {
      if (Array.isArray(val) && val[0]) {
        const isCustom = val[0] === "~" && val[1] && typeof val[1] === "object";
        const maxRolls = isCustom ? 5 : 3;
        const rolls = Array.isArray(val[3])
          ? val[3].filter((r) => Array.isArray(r) && r[0]).slice(0, maxRolls).map(([pk, pv]) => [String(pk), Number(pv || 0)])
          : [];
        const bonuses = Array.isArray(val[4])
          ? val[4].filter((b) => Array.isArray(b) && b[0]).slice(0, 2).map(([a, b]) => {
              if (a === "red" || a === "pur") return { t: a, text: String(b || "").slice(0, 60) };
              return { t: "ab", id: String(a), lv: Math.max(1, Math.min(10, Number(b || 6))) };
            })
          : [];
        if (isCustom) {
          gear[k] = {
            id: CUSTOM_GEAR_ID,
            tierId: CUSTOM_GEAR_ID,
            custom: normalizeCustomGear(val[1], k === "main" || k === "sub"),
            crests: Array.isArray(val[2]) ? val[2].map((x) => String(x || "")) : [],
            rolls,
            bonuses,
          };
        } else {
          gear[k] = {
            id: String(val[0]),
            tierId: String(val[1] || val[0]),
            crests: Array.isArray(val[2]) ? val[2].map((x) => String(x || "")) : [],
            rolls,
            bonuses,
            plus: clampInt(val[5], 0, 3, 0),
          };
        }
      }
    }
    return {
      name: typeof obj.n === "string" ? obj.n.slice(0, 40) : "",
      job: JOB_ORDER.includes(obj.j) ? obj.j : "high_scepter",
      costCap: Number.isFinite(Number(obj.c)) ? Math.max(20, Math.min(99, Number(obj.c))) : 63,
      gear,
      skills: Array.isArray(obj.s) ? obj.s.slice(0, 8).map((x) => String(x || "")) : [],
      abilities: Array.isArray(obj.a) ? obj.a.slice(0, 10).map(String) : [],
      emblem: normalizeEmblem(obj.em, typeof obj.e === "string" ? obj.e : ""),
    };
  } catch {
    return null;
  }
}

function shortenRollKey(k) {
  const s = String(k || "");
  if (s.startsWith("INFLICT_")) return `I:${s.slice(8)}`;
  if (s.endsWith("_SLAYER")) return `S:${s.slice(0, -7)}`;
  if (s.startsWith("RESIST_")) return `R:${s.slice(7)}`;
  if (s.endsWith("_RESIST")) return `E:${s.slice(0, -7)}`;
  if (s.startsWith("STAT_")) return `T:${s.slice(5)}`;
  return s;
}

function expandRollKey(k) {
  const s = String(k || "");
  if (s.startsWith("I:")) return `INFLICT_${s.slice(2)}`;
  if (s.startsWith("S:")) return `${s.slice(2)}_SLAYER`;
  if (s.startsWith("R:")) return `RESIST_${s.slice(2)}`;
  if (s.startsWith("E:")) return `${s.slice(2)}_RESIST`;
  if (s.startsWith("T:")) return `STAT_${s.slice(2)}`;
  return s;
}

function trimArrayEnd(arr) {
  while (arr.length && (arr[arr.length - 1] === 0 || arr[arr.length - 1] === "" || arr[arr.length - 1] == null)) {
    arr.pop();
  }
  return arr;
}

function numOrStr(val) {
  const s = String(val || "");
  return /^[1-9]\d*$/.test(s) ? Number(s) : s;
}

function bytesToB64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64UrlToBytes(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

export function packBuildV2(state) {
  const jobIdx = Math.max(0, JOB_ORDER.indexOf(state.job));
  const costCap = Number.isFinite(Number(state.costCap)) ? Math.max(20, Math.min(99, Math.round(Number(state.costCap)))) : 63;
  const name = state.name?.trim() ? state.name.trim().slice(0, 40) : "";

  const gearEntries = [];
  for (let slotIdx = 0; slotIdx < GEAR_SLOTS.length; slotIdx++) {
    const def = GEAR_SLOTS[slotIdx];
    const v = state.gear?.[def.key];
    if (!v?.id) continue;
    const isCustom = v.id === CUSTOM_GEAR_ID && v.custom;
    const maxRolls = isCustom ? 5 : 3;
    const plus = isCustom ? 0 : clampInt(v.plus, 0, 3, 0);
    const crests = trimArrayEnd((v.crests || []).map((x) => (x ? numOrStr(x) : 0)));
    const rolls = (v.rolls || [])
      .filter((r) => Array.isArray(r) && r[0] && Number.isFinite(Number(r[1])) && Number(r[1]) !== 0)
      .slice(0, maxRolls)
      .map(([pk, pv]) => [shortenRollKey(pk), Math.round(Number(pv))]);
    const bonuses = (v.bonuses || [])
      .filter((b) => b && (b.id || b.text))
      .slice(0, 2)
      .map((b) => {
        if (b.t === "red") return ["r", String(b.text || "").slice(0, 60)];
        if (b.t === "pur") return ["p", String(b.text || "").slice(0, 60)];
        return [numOrStr(b.id), Math.max(1, Math.min(10, Number(b.lv || 6)))];
      });

    let entry;
    if (isCustom) {
      const c = normalizeCustomGear(v.custom, def.key === "main" || def.key === "sub");
      const customTuple = [c.name, c.q, c.crest, c.ir, c.lv, c.w, ...trimArrayEnd([
        c.atk, c.matk, c.def, c.mdef, c.blow, c.ko, c.crit, c.end, c.hp, c.st,
        c.phys, c.ele, c.iconId,
      ])];
      entry = [slotIdx, "~", customTuple];
    } else {
      const idVal = numOrStr(v.id);
      const tidVal = numOrStr(v.tierId || v.id);
      const tidDiff = typeof idVal === "number" && typeof tidVal === "number" ? tidVal - idVal : tidVal;
      entry = [slotIdx, idVal, tidDiff];
    }
    if (crests.length || rolls.length || bonuses.length || plus > 0) entry.push(crests);
    if (rolls.length || bonuses.length || plus > 0) entry.push(rolls);
    if (bonuses.length || plus > 0) entry.push(bonuses);
    if (plus > 0) entry.push(plus);
    gearEntries.push(entry);
  }

  const skillsArr = trimArrayEnd(Array.from({ length: 8 }, (_, i) => (state.skills?.[i] ? numOrStr(state.skills[i]) : 0)));
  const abilitiesArr = (state.abilities || []).slice(0, 10).map((id) => numOrStr(id));

  const emStats = {};
  for (const [k, v] of Object.entries(state.emblem?.stats || {})) {
    const n = Number(v);
    if (Number.isFinite(n) && n !== 0) emStats[k] = Math.round(n);
  }
  const emGems = trimArrayEnd((state.emblem?.gems || []).slice(0, 4).map((g) => {
    if (!g) return 0;
    if (g.t === "ab" && g.id) return [numOrStr(g.id), Math.max(1, Math.min(10, Number(g.lv || 6)))];
    if (g.t === "red" && g.text) return ["r", String(g.text).slice(0, 60)];
    return 0;
  }));

  const out = [2, jobIdx, costCap, name, gearEntries, skillsArr, abilitiesArr];
  if (Object.keys(emStats).length || emGems.length) {
    out.push(trimArrayEnd([Object.keys(emStats).length ? emStats : 0, emGems.length ? emGems : 0]));
  }
  return out;
}

export function unpackBuildV2(arr) {
  if (!Array.isArray(arr) || arr[0] !== 2) return null;
  const job = JOB_ORDER[Number(arr[1])] || "high_scepter";
  const costCap = Number.isFinite(Number(arr[2])) ? Math.max(20, Math.min(99, Number(arr[2]))) : 63;
  const name = typeof arr[3] === "string" ? arr[3].slice(0, 40) : "";
  const gear = {};

  for (const entry of Array.isArray(arr[4]) ? arr[4] : []) {
    if (!Array.isArray(entry) || entry.length < 3) continue;
    const def = GEAR_SLOTS[Number(entry[0])];
    if (!def) continue;
    const key = def.key;
    const isCustom = entry[1] === "~" && Array.isArray(entry[2]);
    const maxRolls = isCustom ? 5 : 3;
    const crests = Array.isArray(entry[3]) ? entry[3].map((x) => (x && x !== 0 ? String(x) : "")) : [];
    const rolls = Array.isArray(entry[4])
      ? entry[4]
          .filter((r) => Array.isArray(r) && r[0])
          .slice(0, maxRolls)
          .map(([pk, pv]) => [expandRollKey(pk), Number(pv || 0)])
      : [];
    const bonuses = Array.isArray(entry[5])
      ? entry[5]
          .filter((b) => Array.isArray(b) && b[0] != null && b[0] !== "")
          .slice(0, 2)
          .map(([a, b]) => {
            if (a === "r" || a === "red") return { t: "red", text: String(b || "").slice(0, 60) };
            if (a === "p" || a === "pur") return { t: "pur", text: String(b || "").slice(0, 60) };
            return { t: "ab", id: String(a), lv: Math.max(1, Math.min(10, Number(b || 6))) };
          })
      : [];

    if (isCustom) {
      const t = entry[2];
      gear[key] = {
        id: CUSTOM_GEAR_ID,
        tierId: CUSTOM_GEAR_ID,
        custom: normalizeCustomGear({
          name: t[0], q: t[1], crest: t[2], ir: t[3], lv: t[4], w: t[5],
          atk: t[6], matk: t[7], def: t[8], mdef: t[9], blow: t[10], ko: t[11],
          crit: t[12], end: t[13], hp: t[14], st: t[15],
          phys: t[16] || "", ele: t[17] || "", iconId: t[18] || 0,
        }, key === "main" || key === "sub"),
        crests,
        rolls,
        bonuses,
      };
    } else {
      const baseId = String(entry[1]);
      const tierId = typeof entry[1] === "number" && typeof entry[2] === "number"
        ? String(entry[1] + entry[2])
        : String(entry[2] || baseId);
      gear[key] = {
        id: baseId,
        tierId,
        crests,
        rolls,
        bonuses,
        plus: clampInt(entry[6], 0, 3, 0),
      };
    }
  }

  const skills = Array.isArray(arr[5]) ? arr[5].slice(0, 8).map((x) => (x && x !== 0 ? String(x) : "")) : [];
  const abilities = Array.isArray(arr[6]) ? arr[6].slice(0, 10).map((x) => String(x)) : [];

  const emblem = emptyEmblemState();
  const emRaw = Array.isArray(arr[7]) ? arr[7] : null;
  if (emRaw) {
    if (emRaw[0] && typeof emRaw[0] === "object") {
      for (const [k] of EMBLEM_STAT_DEFS) {
        const n = Number(emRaw[0][k]);
        if (Number.isFinite(n) && n !== 0) emblem.stats[k] = Math.max(-999, Math.min(999, Math.round(n)));
      }
    }
    const gems = Array.isArray(emRaw[1]) ? emRaw[1] : [];
    for (let i = 0; i < 4; i++) {
      const g = gems[i];
      if (!Array.isArray(g)) continue;
      if ((g[0] === "r" || g[0] === "red") && g[1]) {
        emblem.gems[i] = { t: "red", text: String(g[1]).slice(0, 60) };
      } else if (g[0] != null && g[0] !== "" && g[0] !== 0) {
        emblem.gems[i] = { t: "ab", id: String(g[0]), lv: Math.max(1, Math.min(10, Number(g[1] || 6))) };
      }
    }
  }

  return { name, job, costCap, gear, skills, abilities, emblem };
}

async function encodeBuildCompressed(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(packBuildV2(state)));
  if (typeof CompressionStream === "function") {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const buf = new Uint8Array(await new Response(stream).arrayBuffer());
      return `z.${bytesToB64Url(buf)}`;
    } catch {
      // fallback to uncompressed v2
    }
  }
  return `2.${bytesToB64Url(bytes)}`;
}

async function decodeBuildAny(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    if (raw.startsWith("z.")) {
      if (typeof DecompressionStream !== "function") return null;
      const bytes = b64UrlToBytes(raw.slice(2));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const text = new TextDecoder().decode(await new Response(stream).arrayBuffer());
      return unpackBuildV2(JSON.parse(text));
    }
    if (raw.startsWith("2.")) {
      const text = new TextDecoder().decode(b64UrlToBytes(raw.slice(2)));
      return unpackBuildV2(JSON.parse(text));
    }
  } catch {
    return null;
  }
  return decodeBuild(raw);
}

export async function renderBuilderView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [equipment, builder, pack, craft] = await Promise.all([
    loadEquipment(),
    loadBuilder(),
    loadServerPack(serverKey),
    loadCraft(),
  ]);
  if (!root.isConnected) return;

  const jobLabels = builder.jobLabels || equipment.jobLabels || {};
  const paramLabels = equipment.paramLabels || {};
  const crestParamLabels = builder.crestParamLabels || {};
  const activeCraft = serverKey === "legacy" && craft.legacyCraft?.length ? craft.legacyCraft : craft.craft || [];
  const craftSet = new Set(activeCraft.map((r) => String(r.id)));
  const gradeSet = new Set((craft.gradeup || []).flatMap((r) => [String(r.f), String(r.t)]));
  const srvItemSources = pack.itemSources?.items || {};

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

  let decoded = null;
  let activePublished = null;
  const pubId = query.get("pub");
  const shortId = query.get("id");
  if (pubId) {
    const viewKey = `ddon.pubview.${serverKey}:${pubId}`;
    let shouldCountView = false;
    try {
      shouldCountView = !sessionStorage.getItem(viewKey);
    } catch {
      shouldCountView = false;
    }
    try {
      const url = `/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(pubId)}${shouldCountView ? "?view=1" : ""}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(5000),
      });
      if (!root.isConnected) return;
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && payload.code) {
          decoded = await decodeBuildAny(payload.code);
          if (decoded) {
            if (shouldCountView) {
              try { sessionStorage.setItem(viewKey, "1"); } catch {}
            }
            activePublished = {
              id: String(payload.id || pubId),
              server: serverKey,
              meta: payload.meta || null,
            };
          }
        }
      }
    } catch {
      // fall through to toast below
    }
    if (!root.isConnected) return;
    if (!decoded) {
      toast("线上配装不存在或已被作者下架，已打开空白配装", true);
    }
  } else if (shortId) {
    try {
      const res = await fetch(`/api/build/${encodeURIComponent(shortId)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!root.isConnected) return;
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && payload.code) {
          decoded = await decodeBuildAny(payload.code);
        }
      }
    } catch {
      // fall through to toast below
    }
    if (!root.isConnected) return;
    if (!decoded) {
      toast("短链接不存在或暂不可用，已打开空白配装", true);
    }
  } else if (query.get("b")) {
    decoded = await decodeBuildAny(query.get("b"));
    if (!root.isConnected) return;
  }
  const state = decoded || {
    name: "",
    job: JOB_ORDER.includes(query.get("job")) ? query.get("job") : "high_scepter",
    costCap: 63,
    gear: {},
    skills: [],
    abilities: [],
    emblem: emptyEmblemState(),
  };
  if (!state.emblem) state.emblem = emptyEmblemState();
  if (typeof state.name !== "string") state.name = "";
  let mainTab = "equip"; // "equip" | "resist" | "skills" | "sources" | "gallery"
  let selectedSlot = "main";
  let activeLocalBuild = null;
  let publishedMap = loadPublishedMap();
  let activeModal = null;
  const jobDrafts = new Map();
  const cloneDraft = (v) => JSON.parse(JSON.stringify(v));

  let galleryItems = null; // null = not loaded yet
  let galleryLoading = false;
  let galleryError = "";
  let galleryJobFilter = "all";
  let galleryQuery = "";
  let gallerySort = "time"; // "time" | "ir"
  let galleryMineOnly = false;

  function savedOptions(list) {
    return '<option value="">读取本地方案 (' + list.length + ')…</option>' + list.map((b) =>
      `<option value="${esc(b.name)}" ${b.name === activeLocalBuild?.name && sameSavedBuild(b, activeLocalBuild) ? "selected" : ""}>${esc(b.name)} (${esc(jobLabels[b.data.job] || b.data.job)})</option>`
    ).join("");
  }

  function refreshSavedBuildControls() {
    const select = root.querySelector("#bLoadSel");
    const deleteButton = root.querySelector("#bDelSavedBtn");
    if (!select || !deleteButton) return;
    const list = loadSavedBuilds();
    select.innerHTML = savedOptions(list);
    deleteButton.hidden = !list.length;
  }

  function showStorageError(action, error) {
    const reason = error?.name === "QuotaExceededError" ? "浏览器本地存储空间不足" : "无法读写浏览器本地存储";
    toast(`${action}方案失败：${reason}，当前配装仍保留`, true);
  }

  async function persistSavedBuild(action, expected, replacement) {
    try {
      const status = await writeSavedBuild(expected, replacement);
      if (status === "ok") return true;
      if (!root.isConnected) return false;
      if (status === "duplicate") {
        toast(`已存在同名方案「${replacement.name}」，请换一个名字`, true);
      } else {
        toast(`无法${action}：方案已在另一标签页改动，请重新读取或另存为新方案`, true);
      }
    } catch (error) {
      if (root.isConnected) showStorageError(action, error);
    }
    refreshSavedBuildControls();
    return false;
  }

  const pubKey = (srv, id) => `${srv}:${id}`;
  const getPublishedToken = (srv, id) => publishedMap[pubKey(srv, id)]?.editToken || "";
  const setPublishedEntry = (srv, id, entry) => {
    publishedMap = { ...loadPublishedMap(), [pubKey(srv, id)]: entry };
    savePublishedMap(publishedMap);
  };
  const removePublishedEntry = (srv, id) => {
    const next = loadPublishedMap();
    delete next[pubKey(srv, id)];
    publishedMap = next;
    savePublishedMap(publishedMap);
  };

  async function fetchGalleryList(force = false) {
    if (galleryLoading) return;
    if (!force && galleryItems !== null) return;
    galleryLoading = true;
    galleryError = "";
    render();
    try {
      const res = await fetch(`/api/gallery?server=${encodeURIComponent(serverKey)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const payload = await res.json().catch(() => null);
      if (!root.isConnected) return;
      if (res.status === 503 || payload?.configured === false) {
        galleryError = "线上配装广场暂未绑定云端 KV（BUILDS）。";
        galleryItems = [];
      } else if (!res.ok || !payload?.ok) {
        galleryError = payload?.error ? `加载失败：${payload.error}` : `加载失败（HTTP ${res.status}）`;
        galleryItems = [];
      } else {
        galleryItems = Array.isArray(payload.items) ? payload.items : [];
      }
    } catch (err) {
      if (!root.isConnected) return;
      galleryError = `网络错误：${err?.message || err}`;
      galleryItems = [];
    } finally {
      galleryLoading = false;
      if (root.isConnected) render();
    }
  }

  function buildPublicUrl(id) {
    return `${location.origin}${location.pathname}${buildHash(`/s/${serverKey}/builder`, { pub: id })}`;
  }

  async function copyTextWithPrompt(text, okMsg, promptLabel) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch {
      window.prompt(promptLabel, text);
    }
  }

  function openTokenRevealModal(title, id, token, isNew = false) {
    const pubUrl = buildPublicUrl(id);
    openModal(
      title,
      `<div style="display:flex;flex-direction:column;gap:10px">
        ${isNew
          ? `<div class="tag ok" style="align-self:flex-start">✅ 发布成功！仅你凭下方「作者管理密钥」可更新或下架此方案，其他玩家无法篡改</div>`
          : `<div class="cardSub">凭此密钥可在其他设备认领并更新/下架该方案，请勿泄露给他人。</div>`}
        <label class="customGearField full">
          <span>🌐 广场直达分享链接</span>
          <div class="searchRow" style="margin:0">
            <input class="searchInput" readonly value="${esc(pubUrl)}" data-rev-url>
            <button type="button" class="primary" data-copy-rev-url>复制链接</button>
          </div>
        </label>
        <label class="customGearField full">
          <span>🔑 作者管理密钥（已自动保存在当前浏览器）</span>
          <div class="searchRow" style="margin:0">
            <input class="searchInput" readonly value="${esc(token)}" data-rev-tok style="font-family:monospace">
            <button type="button" data-copy-rev-tok>复制密钥</button>
          </div>
        </label>
        <div class="cardSub">提示：换电脑或清理浏览器缓存后，打开该链接点「我是作者（认领）」并粘贴此密钥即可恢复编辑/下架权限。</div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
          <button type="button" data-goto-gallery>前往配装广场</button>
          <button type="button" class="primary" data-close-modal>完成</button>
        </div>
      </div>`,
      (body) => {
        body.querySelector("[data-copy-rev-url]")?.addEventListener("click", () => {
          copyTextWithPrompt(pubUrl, "已复制广场分享链接", "复制以下广场分享链接：");
        });
        body.querySelector("[data-copy-rev-tok]")?.addEventListener("click", () => {
          copyTextWithPrompt(token, "已复制作者管理密钥，请妥善保管", "复制以下作者管理密钥：");
        });
        body.querySelector("[data-goto-gallery]")?.addEventListener("click", () => {
          closeModal();
          mainTab = "gallery";
          fetchGalleryList(true);
        });
      }
    );
  }

  function openClaimTokenModal(id) {
    openModal(
      "🔑 认领线上方案（验证作者管理密钥）",
      `<form class="customGearForm" data-claim-form>
        <div class="cardSub" style="margin-bottom:8px">如果你是该方案的原作者（在另一台设备或清理过缓存），请粘贴发布时保存的 32 位作者管理密钥：</div>
        <label class="customGearField full">
          <span>作者管理密钥（editToken）</span>
          <input name="token" required maxlength="80" placeholder="粘贴发布时获取的密钥…" style="font-family:monospace">
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary">保存并认领</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-claim-form]");
        const inp = form.querySelector('input[name="token"]');
        form.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const token = String(new FormData(form).get("token") || "").trim();
          if (token.length < 16) {
            toast("密钥格式不正确（长度过短）", true);
            return;
          }
          setPublishedEntry(serverKey, id, {
            id,
            server: serverKey,
            editToken: token,
            name: activePublished?.meta?.n || state.name || "",
            author: activePublished?.meta?.a || "",
            note: activePublished?.meta?.d || "",
          });
          closeModal();
          toast("已保存作者密钥到本地（将在下次更新或下架时由云端强校验）");
          render();
        });
        inp?.focus();
      }
    );
  }

  async function unpublishBuild(id, name) {
    const token = getPublishedToken(serverKey, id);
    if (!token) {
      toast("本机没有该方案的作者密钥，无法下架", true);
      return;
    }
    if (!window.confirm(`确定要从「${srvInfo.label}」配装广场下架「${name || id}」吗？下架后其他玩家将无法通过广场访问。`)) {
      return;
    }
    try {
      const res = await fetch(`/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "x-build-token": token },
        signal: AbortSignal.timeout(8000),
      });
      const payload = await res.json().catch(() => null);
      if (res.status === 403 || res.status === 401) {
        toast("作者密钥校验失败，无权下架该方案", true);
        return;
      }
      if (!res.ok && res.status !== 404) {
        toast(`下架失败：${payload?.error || `HTTP ${res.status}`}`, true);
        return;
      }
      removePublishedEntry(serverKey, id);
      if (activePublished?.id === id) {
        activePublished = null;
        history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`));
      }
      galleryItems = (galleryItems || []).filter((it) => it.id !== id);
      toast(`已下架「${name || id}」`);
      render();
    } catch (err) {
      toast(`下架失败：${err?.message || err}`, true);
    }
  }

  function openPublishModal(defaultUpdate = false) {
    const totals = computeTotals();
    const jobName = jobLabels[state.job] || state.job;
    const myPubId = activePublished?.server === serverKey ? activePublished.id : "";
    const myToken = myPubId ? getPublishedToken(serverKey, myPubId) : "";
    const canUpdate = Boolean(myPubId && myToken);
    const localRec = canUpdate ? publishedMap[pubKey(serverKey, myPubId)] : null;
    const defName = (canUpdate && (activePublished?.meta?.n || localRec?.name)) || state.name || `${jobName} IR${totals.avgIr || 0}`;
    const defAuthor = (canUpdate && (activePublished?.meta?.a || localRec?.author)) || loadLastAuthor();
    const defNote = (canUpdate && (activePublished?.meta?.d || localRec?.note)) || "";
    const mainEq = resolveSlot("main");
    const mainName = mainEq ? slotItemDisplay(mainEq.item, mainEq.tier).label : "";
    const skillCount = state.skills.slice(0, 8).filter(Boolean).length;
    const gearCount = totals.usedGearList.length;

    openModal(
      canUpdate && defaultUpdate ? "☁️ 更新已发布的线上方案" : "☁️ 发布配装到线上广场",
      `<form class="customGearForm" data-pub-form>
        ${canUpdate
          ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border:1px solid #2e4a3d;border-radius:8px;background:#13201b;font-size:12.5px">
              <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                <input type="radio" name="pubMode" value="update" ${defaultUpdate ? "checked" : ""}>
                <span>更新原方案（保留原链接 <code>${esc(myPubId)}</code>）</span>
              </label>
              <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                <input type="radio" name="pubMode" value="new" ${defaultUpdate ? "" : "checked"}>
                <span>另发布为一套全新方案</span>
              </label>
            </div>`
          : activePublished
            ? `<div style="margin-bottom:10px;padding:8px 10px;border:1px solid #5c4b2c;border-radius:8px;background:#201b12;font-size:12px;color:#f3d296">
                🔒 你正在参考他人发布的方案「${esc(activePublished.meta?.n || activePublished.id)}」，本次发布将创建属于你的全新方案，<b>不会修改原作者的发布</b>。
              </div>`
            : `<div class="cardSub" style="margin-bottom:8px">发布至「${esc(srvInfo.label)}」配装广场后，系统会生成专属作者管理密钥；其他玩家只能查看或另存副本，绝无法修改/删除你的方案。</div>`}
        <div class="customGearGrid">
          <label class="customGearField full">
            <span>方案标题（必填，1~40 字）</span>
            <input name="name" maxlength="40" required value="${esc(defName)}" placeholder="如：魔法劍士·聖屬終局配裝">
          </label>
          <label class="customGearField">
            <span>作者昵称（选填）</span>
            <input name="author" maxlength="24" value="${esc(defAuthor)}" placeholder="留空显示匿名">
          </label>
          <div class="customGearField">
            <span>当前摘要（自动生成）</span>
            <div style="padding:6px 8px;border:1px solid #2b303c;border-radius:7px;background:#11141b;font-size:12px;color:var(--fg)">
              ${esc(jobName)} · IR.${totals.avgIr || 0} · ${gearCount}件 · ${skillCount}技 · ${state.abilities.length}能力
            </div>
          </div>
          <label class="customGearField full">
            <span>玩法说明 / 配装备注（选填，最多 120 字）</span>
            <input name="note" maxlength="120" value="${esc(defNote)}" placeholder="如：主堆聖吸與龍族特攻，適合黑咒/極限副本">
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary" data-pub-submit>${canUpdate && defaultUpdate ? "保存并更新" : "确认发布"}</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-pub-form]");
        const submitBtn = form.querySelector("[data-pub-submit]");
        form.addEventListener("change", () => {
          const mode = form.querySelector('input[name="pubMode"]:checked')?.value || "new";
          if (submitBtn) submitBtn.textContent = mode === "update" ? "保存并更新" : "确认发布";
        });
        form.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const fd = new FormData(form);
          const name = String(fd.get("name") || "").trim().slice(0, 40);
          const author = String(fd.get("author") || "").trim().slice(0, 24);
          const note = String(fd.get("note") || "").trim().slice(0, 120);
          const mode = canUpdate ? String(fd.get("pubMode") || "new") : "new";
          if (!name) {
            toast("请填写方案标题", true);
            return;
          }
          if (submitBtn) submitBtn.disabled = true;
          try {
            state.name = name;
            saveLastAuthor(author);
            const code = await encodeBuildCompressed(state);
            const bodyObj = {
              server: serverKey,
              code,
              name,
              author,
              note,
              job: state.job,
              ir: totals.avgIr || 0,
              gearCount,
              skillCount,
              abilityCount: state.abilities.length,
              mainName: mainName.slice(0, 30),
            };
            if (mode === "update" && canUpdate) {
              const res = await fetch(`/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(myPubId)}`, {
                method: "PUT",
                headers: {
                  "content-type": "application/json",
                  "x-build-token": myToken,
                },
                body: JSON.stringify(bodyObj),
                signal: AbortSignal.timeout(8000),
              });
              const payload = await res.json().catch(() => null);
              if (res.status === 403 || res.status === 401) {
                toast("作者密钥校验失败，无法更新原方案（可选择另发为新方案）", true);
                return;
              }
              if (!res.ok || !payload?.ok) {
                toast(`更新失败：${payload?.error || `HTTP ${res.status}`}`, true);
                return;
              }
              activePublished = { id: myPubId, server: serverKey, meta: payload.meta };
              setPublishedEntry(serverKey, myPubId, { id: myPubId, server: serverKey, editToken: myToken, name, author, note });
              galleryItems = null;
              closeModal();
              toast(`已同步更新线上方案「${name}」`);
              render();
              return;
            }
            const res = await fetch("/api/gallery", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(bodyObj),
              signal: AbortSignal.timeout(8000),
            });
            const payload = await res.json().catch(() => null);
            if (res.status === 503 || payload?.configured === false) {
              toast("线上配装广场暂未绑定云端 KV，请先使用「复制分享链接」", true);
              return;
            }
            if (!res.ok || !payload?.ok || !payload.id || !payload.editToken) {
              toast(`发布失败：${payload?.error || `HTTP ${res.status}`}`, true);
              return;
            }
            const newId = String(payload.id);
            setPublishedEntry(serverKey, newId, { id: newId, server: serverKey, editToken: payload.editToken, name, author, note });
            activePublished = { id: newId, server: serverKey, meta: payload.meta };
            galleryItems = null;
            history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`, { pub: newId }));
            render();
            openTokenRevealModal("🎉 配装已发布到线上广场", newId, payload.editToken, true);
          } catch (err) {
            toast(`发布失败：${err?.message || err}`, true);
          } finally {
            if (submitBtn) submitBtn.disabled = false;
          }
        });
      }
    );
  }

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

  function itemSourcesSummary(itemId) {
    const id = String(itemId);
    const srcs = srvItemSources[id] || [];
    const tags = new Set();
    for (const s of srcs) {
      if (s.k === "drop") tags.add("掉落");
      else if (s.k === "gather") tags.add("采集");
      else if (s.k === "shop") tags.add("商店");
      else if (s.k === "exchange") tags.add("兑换");
    }
    if (craftSet.has(id)) tags.add("合成");
    if (gradeSet.has(id)) tags.add("强化");
    return [...tags];
  }

  function switchJob(nextJob) {
    if (state.job === nextJob) return;
    const prevJob = state.job;
    const prevLabel = jobLabels[prevJob] || prevJob;
    const nextLabel = jobLabels[nextJob] || nextJob;
    const hasGear = Object.values(state.gear).some((g) => g?.id);
    const hasSkills = state.skills.slice(0, 8).some(Boolean);
    const hasEmblem = Object.keys(state.emblem?.stats || {}).length > 0 || (state.emblem?.gems || []).some(Boolean);
    if (hasGear || hasSkills || hasEmblem) {
      jobDrafts.set(prevJob, {
        gear: cloneDraft(state.gear),
        skills: state.skills.slice(0, 8),
        emblem: cloneDraft(state.emblem),
      });
    } else {
      jobDrafts.delete(prevJob);
    }

    state.job = nextJob;
    selectedSlot = "main";
    const restored = jobDrafts.get(nextJob);
    if (restored) {
      state.gear = cloneDraft(restored.gear || {});
      state.skills = Array.isArray(restored.skills) ? restored.skills.slice(0, 8) : [];
      state.emblem = restored.emblem ? normalizeEmblem(restored.emblem) : emptyEmblemState();
      const gCnt = Object.values(state.gear).filter((g) => g?.id).length;
      const sCnt = state.skills.slice(0, 8).filter(Boolean).length;
      if (gCnt || sCnt) {
        toast(`已切換至「${nextLabel}」，已自動恢復 ${gCnt} 件裝備與 ${sCnt} 個技能`);
      } else {
        toast(`已切換至「${nextLabel}」，已自動恢復徽章石配置`);
      }
    } else {
      state.gear = {};
      state.skills = [];
      state.emblem = emptyEmblemState();
      if (hasGear || hasSkills || hasEmblem) {
        toast(`已切換至「${nextLabel}」並清空裝備與技能（已暫存「${prevLabel}」，切回即可自動恢復）`);
      }
    }
    render();
  }

  function openModal(title, bodyHtml, onMount) {
    closeModal();
    const overlay = document.createElement("div");
    overlay.className = "builderModalOverlay";
    overlay.innerHTML = `
      <div class="builderModal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="builderModalHead">
          <b>${esc(title)}</b>
          <span class="spacer"></span>
          <button type="button" data-close-modal>关闭 (Esc)</button>
        </div>
        <div class="builderModalBody">${bodyHtml}</div>
      </div>`;
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay || ev.target.closest("[data-close-modal]")) closeModal();
    });
    const onKey = (ev) => {
      if (ev.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", onKey);
    activeModal = { overlay, onKey };
    document.body.appendChild(overlay);
    onMount(overlay.querySelector(".builderModalBody"));
  }

  function closeModal() {
    if (!activeModal) return;
    document.removeEventListener("keydown", activeModal.onKey);
    activeModal.overlay.remove();
    activeModal = null;
  }

  function openGearPicker(slotDef) {
    const pool = (equipBySlot.get(slotDef.slot) || []).filter((e) => e.item.jobs.includes(state.job));
    let sortKey = "ir";
    let q = "";
    let limit = 80;

    openModal(
      `选择${slotDef.label}（${jobLabels[state.job] || state.job} · 共 ${pool.length} 件可用）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索装备名（支持简体 / 日文 / 英文 / ID）">
        <select data-m-sort>
          <option value="ir">按最高 IR</option>
          <option value="atk">按最高物攻</option>
          <option value="matk">按最高魔攻</option>
          <option value="def">按最高物防</option>
          <option value="mdef">按最高魔防</option>
        </select>
        <button type="button" class="primary" data-open-custom>✨ 自訂裝備</button>
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const sortSel = body.querySelector("[data-m-sort]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = pool.filter((e) => !term || e.hay.includes(term));
          filtered.sort((a, b) => {
            const sa = tierStats(a.maxTier, a.item);
            const sb = tierStats(b.maxTier, b.item);
            return (Number(sb[sortKey] || 0) - Number(sa[sortKey] || 0)) || (sb.ir - sa.ir) || (Number(b.item.id) - Number(a.item.id));
          });
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `匹配 ${filtered.length} / ${pool.length} 件（默认按最高星级装备，可在主界面随时切星级）`;
          listEl.innerHTML = shown.map(({ item, names, maxTier }) => {
            const st = tierStats(maxTier, item);
            const statLine = item.kind === "weapon"
              ? `IR ${st.ir} · 物攻 ${st.atk} · 魔攻 ${st.matk} · 槽 ${maxTier.crest ?? 0}`
              : item.slot === "jewelry"
                ? `IR ${st.ir}${st.atk ? ` · 物攻 +${st.atk}` : ""}${st.matk ? ` · 魔攻 +${st.matk}` : ""} · 物防 ${st.def} · 魔防 ${st.mdef} · 重 ${st.w}`
                : `IR ${st.ir} · 物防 ${st.def} · 魔防 ${st.mdef} · 槽 ${maxTier.crest ?? 0} · 重 ${st.w}`;
            const curEq = state.gear[slotDef.key]?.id === item.id;
            return `
              <button type="button" class="builderPickItem${curEq ? " on" : ""}" data-pick-item="${esc(item.id)}" data-pick-tier="${esc(maxTier.id)}">
                ${equipIconHtml(item, 36)}
                <span class="builderPickMain">
                  <b>${esc(names.label)} <span class="tag accent">${esc(starLabel(maxTier.q))}</span></b>
                  <span class="cardSub">${esc(statLine)}</span>
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有找到匹配的装备</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 80; draw(); });
        sortSel.addEventListener("change", () => { sortKey = sortSel.value; draw(); });
        body.querySelector("[data-open-custom]")?.addEventListener("click", () => {
          const prefill = qInput.value.trim();
          openCustomGearEditor(slotDef, null, prefill);
        });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-item]");
          if (!btn) return;
          const id = btn.dataset.pickItem;
          const tierId = btn.dataset.pickTier;
          const prev = state.gear[slotDef.key];
          const sameItem = prev?.id === id;
          state.gear[slotDef.key] = {
            id,
            tierId,
            crests: sameItem ? (prev.crests || []) : [],
            rolls: sameItem ? (prev.rolls || []) : [],
            bonuses: sameItem ? (prev.bonuses || []) : [],
            plus: sameItem ? clampInt(prev.plus, 0, 3, 0) : 0,
          };
          selectedSlot = slotDef.key;
          closeModal();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 80; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openCustomGearEditor(slotDef, existingGear = null, prefillName = "") {
    const isWeapon = slotDef.slot === "main" || slotDef.slot === "sub";
    const base = existingGear?.custom
      ? normalizeCustomGear(existingGear.custom, isWeapon)
      : normalizeCustomGear({
          n: prefillName || "",
          ir: 115,
          lv: 95,
          q: 4,
          w: isWeapon ? 70 : 30,
          cr: 4,
        }, isWeapon);
    const title = existingGear ? `編輯自訂${slotDef.label}` : `新增自訂${slotDef.label}（私服 / 改版裝備）`;

    openModal(
      title,
      `<form class="customGearForm" data-custom-form>
        <div class="customGearGrid">
          <label class="customGearField full">
            <span>裝備名稱（必填）</span>
            <input name="name" maxlength="40" required value="${esc(base.name === "自訂裝備" && !existingGear ? prefillName : base.name)}" placeholder="${isWeapon ? "如：虛空彎刀" : "如：自訂終局鎧甲"}">
          </label>
          <label class="customGearField">
            <span>星級</span>
            <select name="q">
              ${[
                [0, "0★"], [1, "★"], [2, "★★"], [3, "★★★"], [4, "★★★★"], [5, "★★★★+ (極限金星)"],
              ].map(([qv, ql]) => `<option value="${qv}" ${Number(base.q) === qv ? "selected" : ""}>${ql}</option>`).join("")}
            </select>
          </label>
          <label class="customGearField">
            <span>紋章槽數 (0~4)</span>
            <select name="crest">
              ${[4, 3, 2, 1, 0].map((n) => `<option value="${n}" ${Number(base.crest) === n ? "selected" : ""}>${n} 槽</option>`).join("")}
            </select>
          </label>
          <label class="customGearField">
            <span>IR (道具等級)</span>
            <input type="number" name="ir" min="0" max="999" value="${base.ir}">
          </label>
          <label class="customGearField">
            <span>需求等級 LV</span>
            <input type="number" name="lv" min="1" max="999" value="${base.lv}">
          </label>
          <label class="customGearField">
            <span>重量</span>
            <input type="number" name="w" min="0" max="999" value="${base.w}">
          </label>
          ${isWeapon ? `
            <label class="customGearField">
              <span>物理攻擊力</span>
              <input type="number" name="atk" min="0" max="99999" value="${base.atk}">
            </label>
            <label class="customGearField">
              <span>魔法攻擊力</span>
              <input type="number" name="matk" min="0" max="99999" value="${base.matk}">
            </label>
            <label class="customGearField">
              <span>物理屬性</span>
              <select name="phys">
                <option value="">無</option>
                ${Object.entries(PHYS_LABELS).map(([k, v]) => `<option value="${k}" ${base.phys === k ? "selected" : ""}>${v}</option>`).join("")}
              </select>
            </label>
            <label class="customGearField">
              <span>附加元素屬性</span>
              <select name="ele">
                <option value="">無</option>
                ${Object.entries(ELEM_LABELS).map(([k, v]) => `<option value="${k}" ${base.ele === k ? "selected" : ""}>${v}</option>`).join("")}
              </select>
            </label>
          ` : `
            <label class="customGearField">
              <span>物理防禦力</span>
              <input type="number" name="def" min="0" max="99999" value="${base.def}">
            </label>
            <label class="customGearField">
              <span>魔法防禦力</span>
              <input type="number" name="mdef" min="0" max="99999" value="${base.mdef}">
            </label>
          `}
          <label class="customGearField">
            <span>擊飛強度</span>
            <input type="number" name="blow" min="0" max="9999" value="${base.blow}">
          </label>
          <label class="customGearField">
            <span>眩暈攻擊力</span>
            <input type="number" name="ko" min="0" max="9999" value="${base.ko}">
          </label>
          <label class="customGearField">
            <span>暴擊</span>
            <input type="number" name="crit" min="0" max="999" value="${base.crit}">
          </label>
          <label class="customGearField">
            <span>耐久力</span>
            <input type="number" name="end" min="0" max="9999" value="${base.end}">
          </label>
          <label class="customGearField">
            <span>最大體力 (HP)</span>
            <input type="number" name="hp" min="0" max="99999" value="${base.hp}">
          </label>
          <label class="customGearField">
            <span>最大耐力 (ST)</span>
            <input type="number" name="st" min="0" max="99999" value="${base.st}">
          </label>
        </div>
        <div class="cardSub" style="margin-top:8px">
          保存後可在右側詳情卡鑲嵌紋章，並自由添加特攻（如人類 / 龍族特攻）、異常積蓄（如聖吸）與附帶能力。
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary">${existingGear ? "保存修改" : "裝備到當前槽位"}</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-custom-form]");
        const nameInp = form.querySelector('input[name="name"]');
        form.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const fd = new FormData(form);
          const custom = normalizeCustomGear({
            name: fd.get("name"),
            q: fd.get("q"),
            crest: fd.get("crest"),
            ir: fd.get("ir"),
            lv: fd.get("lv"),
            w: fd.get("w"),
            atk: fd.get("atk"),
            matk: fd.get("matk"),
            def: fd.get("def"),
            mdef: fd.get("mdef"),
            blow: fd.get("blow"),
            ko: fd.get("ko"),
            crit: fd.get("crit"),
            end: fd.get("end"),
            hp: fd.get("hp"),
            st: fd.get("st"),
            phys: fd.get("phys") || "",
            ele: fd.get("ele") || "",
            iconId: base.iconId || defaultIconForSlot(slotDef),
          }, isWeapon);
          const keep = existingGear || {};
          const prevCrests = Array.isArray(keep.crests) ? keep.crests.slice(0, custom.crest) : [];
          state.gear[slotDef.key] = {
            id: CUSTOM_GEAR_ID,
            tierId: CUSTOM_GEAR_ID,
            custom,
            crests: prevCrests,
            rolls: Array.isArray(keep.rolls) ? keep.rolls : [],
            bonuses: Array.isArray(keep.bonuses) ? keep.bonuses : [],
          };
          selectedSlot = slotDef.key;
          closeModal();
          toast(`${existingGear ? "已更新" : "已裝備"}自訂${slotDef.label}「${custom.name}」`);
          render();
        });
        nameInp?.focus();
      }
    );
  }

  function openCrestPicker(slotKey, crestIdx) {
    let q = "";
    let limit = 80;
    const eq = resolveSlot(slotKey);
    if (!eq) return;
    const wantSlot = eq.item.kind === "weapon" ? "weapon" : "armor";
    const slotCrests = crestIndex.filter((c) => (c.slot || "weapon") === wantSlot);
    const kindLabel = wantSlot === "weapon" ? "武器紋章" : "防具紋章";
    const placeholder = wantSlot === "weapon"
      ? "搜武器紋章名或效果（如：物理、魔法、吹飛、聖吸、龍族、減重）"
      : "搜防具紋章名或效果（如：物理防禦、魔法防禦、耐久、治癒、體力、火耐、石化、減重）";

    openModal(
      `選擇${kindLabel}（槽位 #${crestIdx + 1} · 共 ${slotCrests.length} 枚）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="${placeholder}">
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = slotCrests.filter((c) => !term || c.hay.includes(term));
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `匹配 ${filtered.length} / ${slotCrests.length} 枚${kindLabel}`;
          listEl.innerHTML = shown.map((c) => {
            const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#7fb2ff";
            const active = eq.crests[crestIdx] === c.id;
            return `
              <button type="button" class="builderPickItem${active ? " on" : ""}" data-pick-crest="${esc(c.id)}">
                <span class="crestDot" style="background:${dotColor}"></span>
                <span class="builderPickMain">
                  <b>${esc(c.label)} <span class="tag">R${c.rank}</span></b>
                  <span class="cardSub">${esc(c.paramText || c.en || "")}</span>
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的紋章</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 80; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-crest]");
          if (!btn) return;
          const g = state.gear[slotKey];
          if (!g) return;
          const next = Array.from({ length: eq.crestCount }, (_, i) => g.crests?.[i] || "");
          next[crestIdx] = btn.dataset.pickCrest;
          g.crests = next;
          closeModal();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 80; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openCustomGearEditor(slotDef, existingGear = null, prefillName = "") {
    const isWeapon = slotDef.slot === "main" || slotDef.slot === "sub";
    const base = existingGear?.custom
      ? normalizeCustomGear(existingGear.custom, isWeapon)
      : normalizeCustomGear({
          n: prefillName || "",
          ir: 115,
          lv: 95,
          q: 4,
          w: isWeapon ? 70 : 30,
          cr: 4,
        }, isWeapon);
    const title = existingGear ? `編輯自訂${slotDef.label}` : `新增自訂${slotDef.label}（私服 / 改版裝備）`;

    openModal(
      title,
      `<form class="customGearForm" data-custom-form>
        <div class="customGearGrid">
          <label class="customGearField full">
            <span>裝備名稱（必填）</span>
            <input name="name" maxlength="40" required value="${esc(base.name === "自訂裝備" && !existingGear ? prefillName : base.name)}" placeholder="${isWeapon ? "如：虛空彎刀" : "如：自訂終局鎧甲"}">
          </label>
          <label class="customGearField">
            <span>星級</span>
            <select name="q">
              ${[
                [0, "0★"], [1, "★"], [2, "★★"], [3, "★★★"], [4, "★★★★"], [5, "★★★★+ (極限金星)"],
              ].map(([qv, ql]) => `<option value="${qv}" ${Number(base.q) === qv ? "selected" : ""}>${ql}</option>`).join("")}
            </select>
          </label>
          <label class="customGearField">
            <span>紋章槽數 (0~4)</span>
            <select name="crest">
              ${[4, 3, 2, 1, 0].map((n) => `<option value="${n}" ${Number(base.crest) === n ? "selected" : ""}>${n} 槽</option>`).join("")}
            </select>
          </label>
          <label class="customGearField">
            <span>IR (道具等級)</span>
            <input type="number" name="ir" min="0" max="999" value="${base.ir}">
          </label>
          <label class="customGearField">
            <span>需求等級 LV</span>
            <input type="number" name="lv" min="1" max="999" value="${base.lv}">
          </label>
          <label class="customGearField">
            <span>重量</span>
            <input type="number" name="w" min="0" max="999" value="${base.w}">
          </label>
          ${isWeapon ? `
            <label class="customGearField">
              <span>物理攻擊力</span>
              <input type="number" name="atk" min="0" max="99999" value="${base.atk}">
            </label>
            <label class="customGearField">
              <span>魔法攻擊力</span>
              <input type="number" name="matk" min="0" max="99999" value="${base.matk}">
            </label>
            <label class="customGearField">
              <span>物理屬性</span>
              <select name="phys">
                <option value="">無</option>
                ${Object.entries(PHYS_LABELS).map(([k, v]) => `<option value="${k}" ${base.phys === k ? "selected" : ""}>${v}</option>`).join("")}
              </select>
            </label>
            <label class="customGearField">
              <span>附加元素屬性</span>
              <select name="ele">
                <option value="">無</option>
                ${Object.entries(ELEM_LABELS).map(([k, v]) => `<option value="${k}" ${base.ele === k ? "selected" : ""}>${v}</option>`).join("")}
              </select>
            </label>
          ` : `
            <label class="customGearField">
              <span>物理防禦力</span>
              <input type="number" name="def" min="0" max="99999" value="${base.def}">
            </label>
            <label class="customGearField">
              <span>魔法防禦力</span>
              <input type="number" name="mdef" min="0" max="99999" value="${base.mdef}">
            </label>
          `}
          <label class="customGearField">
            <span>擊飛強度</span>
            <input type="number" name="blow" min="0" max="9999" value="${base.blow}">
          </label>
          <label class="customGearField">
            <span>眩暈攻擊力</span>
            <input type="number" name="ko" min="0" max="9999" value="${base.ko}">
          </label>
          <label class="customGearField">
            <span>暴擊</span>
            <input type="number" name="crit" min="0" max="999" value="${base.crit}">
          </label>
          <label class="customGearField">
            <span>耐久力</span>
            <input type="number" name="end" min="0" max="9999" value="${base.end}">
          </label>
          <label class="customGearField">
            <span>最大體力 (HP)</span>
            <input type="number" name="hp" min="0" max="99999" value="${base.hp}">
          </label>
          <label class="customGearField">
            <span>最大耐力 (ST)</span>
            <input type="number" name="st" min="0" max="99999" value="${base.st}">
          </label>
        </div>
        <div class="cardSub" style="margin-top:8px">
          保存後可在右側詳情卡鑲嵌紋章，並自由添加特攻（如人類 / 龍族特攻）、異常積蓄（如聖吸）與附帶能力。
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary">${existingGear ? "保存修改" : "裝備到當前槽位"}</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-custom-form]");
        const nameInp = form.querySelector('input[name="name"]');
        form.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const fd = new FormData(form);
          const custom = normalizeCustomGear({
            name: fd.get("name"),
            q: fd.get("q"),
            crest: fd.get("crest"),
            ir: fd.get("ir"),
            lv: fd.get("lv"),
            w: fd.get("w"),
            atk: fd.get("atk"),
            matk: fd.get("matk"),
            def: fd.get("def"),
            mdef: fd.get("mdef"),
            blow: fd.get("blow"),
            ko: fd.get("ko"),
            crit: fd.get("crit"),
            end: fd.get("end"),
            hp: fd.get("hp"),
            st: fd.get("st"),
            phys: fd.get("phys") || "",
            ele: fd.get("ele") || "",
            iconId: base.iconId || defaultIconForSlot(slotDef),
          }, isWeapon);
          const keep = existingGear || {};
          const prevCrests = Array.isArray(keep.crests) ? keep.crests.slice(0, custom.crest) : [];
          state.gear[slotDef.key] = {
            id: CUSTOM_GEAR_ID,
            tierId: CUSTOM_GEAR_ID,
            custom,
            crests: prevCrests,
            rolls: Array.isArray(keep.rolls) ? keep.rolls : [],
            bonuses: Array.isArray(keep.bonuses) ? keep.bonuses : [],
          };
          selectedSlot = slotDef.key;
          closeModal();
          toast(`${existingGear ? "已更新" : "已裝備"}自訂${slotDef.label}「${custom.name}」`);
          render();
        });
        nameInp?.focus();
      }
    );
  }

  function openSkillPicker(skillSlotIdx) {
    const isSub = skillSlotIdx >= 4;
    const panelStart = isSub ? 4 : 0;
    const panelLabel = isSub ? "次面板" : "主面板";
    const slotNum = (skillSlotIdx % 4) + 1;
    const list = builder.customSkills?.[state.job] || [];
    let q = "";
    openModal(
      `选择自定义技能 · ${panelLabel} 槽 ${slotNum}（${jobLabels[state.job] || state.job}）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索技能名或中文说明">
      </div>
      <div class="builderPickerList" data-m-list></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const listEl = body.querySelector("[data-m-list]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const mainSlice = state.skills.slice(0, 4);
          const subSlice = state.skills.slice(4, 8);
          const filtered = list.filter((sk) =>
            !term || foldText(`${sk.zh} ${sk.ja} ${sk.en} ${sk.descZh}`, meta.charMap).includes(term)
          );
          listEl.innerHTML = filtered.map((sk) => {
            const inMain = mainSlice.includes(sk.id);
            const inSub = subSlice.includes(sk.id);
            const inCur = isSub ? inSub : inMain;
            return `
              <button type="button" class="builderPickItem${inCur ? " on" : ""}" data-pick-skill="${esc(sk.id)}">
                <span class="builderPickMain">
                  <b>${esc(sk.zh)} ${inMain ? '<span class="tag ok">主面板</span>' : ""}${inSub ? '<span class="tag accent">次面板</span>' : ""}</b>
                  <span class="cardSub">${esc(sk.ja || sk.en || "")}</span>
                  ${sk.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(sk.descZh)}</span>` : ""}
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的技能</div>`;
        }

        qInput.addEventListener("input", () => { q = qInput.value; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-skill]");
          if (!btn) return;
          const sid = btn.dataset.pickSkill;
          const next = Array.from({ length: 8 }, (_, i) => state.skills[i] || "");
          // Avoid duplicate skill within the same palette (allow sharing between main and sub palettes)
          for (let i = panelStart; i < panelStart + 4; i++) {
            if (i !== skillSlotIdx && next[i] === sid) next[i] = "";
          }
          next[skillSlotIdx] = sid;
          state.skills = next;
          closeModal();
          render();
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openAbilityPicker() {
    let q = "";
    let jobFilter = "all";
    let limit = 100;

    openModal(
      `挑选能力（已选 ${state.abilities.length}/10 · 支持跨职业通用搭配）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜能力名或效果（如：鬥勢、空擊、吹飛、魔攻、聖、耐力）">
        <select data-m-job>
          <option value="all">全部职业 + 通用秘傳</option>
          <option value="${esc(state.job)}">当前职业：${esc(jobLabels[state.job] || state.job)}</option>
          <option value="secret">仅通用秘傳</option>
          ${JOB_ORDER.map((jk) => `<option value="${esc(jk)}">${esc(jobLabels[jk] || jk)}</option>`).join("")}
        </select>
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const jobSel = body.querySelector("[data-m-job]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const curCost = state.abilities.reduce((s, id) => s + Number(builder.abilityById.get(id)?.cost || 0), 0);
          const filtered = abilityIndex.filter((a) => {
            if (jobFilter === "secret" && a.job !== "all") return false;
            if (jobFilter !== "all" && jobFilter !== "secret" && a.job !== jobFilter) return false;
            if (term && !a.hay.includes(term)) return false;
            return true;
          });
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `已选 ${state.abilities.length}/10 个能力 · Cost ${curCost}/${state.costCap} · 匹配 ${filtered.length} 条（点击即可装上或卸下）`;
          listEl.innerHTML = shown.map((a) => {
            const active = state.abilities.includes(a.id);
            return `
              <button type="button" class="builderPickItem${active ? " on" : ""}" data-toggle-ab="${esc(a.id)}">
                <span class="builderPickMain">
                  <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <b>${esc(a.label)}</b>
                    <span class="tag ok">Cost ${a.cost}</span>
                    <span class="tag">${esc(a.jobText)}</span>
                    ${active ? '<span class="tag accent">✓ 已选</span>' : ""}
                  </span>
                  ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的能力</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 100; draw(); });
        jobSel.addEventListener("change", () => { jobFilter = jobSel.value; limit = 100; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-toggle-ab]");
          if (!btn) return;
          const id = btn.dataset.toggleAb;
          const idx = state.abilities.indexOf(id);
          if (idx >= 0) {
            state.abilities.splice(idx, 1);
          } else {
            if (state.abilities.length >= 10) {
              toast("最多可装备 10 个能力，请先卸下一个", true);
              return;
            }
            state.abilities.push(id);
          }
          draw();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 100; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openEmblemGemPicker(gemIdx) {
    const jobName = jobLabels[state.job] || state.job;
    const cur = state.emblem.gems[gemIdx];
    let mode = cur?.t === "red" ? "red" : "ab";
    let q = "";
    let abLv = cur?.t === "ab" ? Number(cur.lv || 6) : 6;
    let jobFilter = "all";
    let limit = 80;
    const redPresets = [
      `${jobName}的聖屬性傷害+20%`,
      `${jobName}的聖屬性傷害+17%`,
      `${jobName}的火屬性傷害+20%`,
      `${jobName}的冰屬性傷害+20%`,
      `${jobName}的雷屬性傷害+20%`,
      `${jobName}的暗屬性傷害+20%`,
      `${jobName}的物理傷害+15%`,
      `${jobName}的魔法傷害+15%`,
      `${jobName}的攻擊威力+15%`,
    ];

    openModal(
      `徽章石 · 鑲嵌寶石（槽 ${gemIdx + 1} / 4）`,
      `<div class="pills" data-m-tabs style="margin:0 0 10px">
        <button type="button" class="pill ${mode === "ab" ? "on" : ""}" data-gem-mode="ab">🔵 能力寶石（如 魔充 LV.6）</button>
        <button type="button" class="pill ${mode === "red" ? "on" : ""}" data-gem-mode="red">🔴 特化 / 強化寶石（如 屬性傷害+%）</button>
      </div>
      <div data-m-panel></div>`,
      (body) => {
        const tabsEl = body.querySelector("[data-m-tabs]");
        const panelEl = body.querySelector("[data-m-panel]");

        function drawMode() {
          for (const b of tabsEl.querySelectorAll("[data-gem-mode]")) {
            b.classList.toggle("on", b.dataset.gemMode === mode);
          }
          if (mode === "red") {
            const initText = cur?.t === "red" ? cur.text : "";
            panelEl.innerHTML = `
              <div class="cardSub" style="margin-bottom:6px">選擇常見強化寶石詞條，或直接輸入自訂數值（如「${esc(jobName)}的聖屬性傷害+20%」）：</div>
              <div class="searchRow" style="margin:0 0 10px">
                <input class="searchInput" data-red-input maxlength="60" value="${esc(initText)}" placeholder="輸入強化寶石效果…">
                <button type="button" class="primary" data-red-save>確認鑲嵌</button>
              </div>
              <div class="chipRow" data-red-presets>
                ${redPresets.map((t) => `<button type="button" class="chip" data-red-pick="${esc(t)}">🔴 ${esc(t)}</button>`).join("")}
              </div>`;
            const inp = panelEl.querySelector("[data-red-input]");
            panelEl.querySelector("[data-red-save]")?.addEventListener("click", () => {
              const txt = inp.value.trim();
              if (!txt) return;
              state.emblem.gems[gemIdx] = { t: "red", text: txt.slice(0, 60) };
              closeModal();
              render();
            });
            panelEl.querySelector("[data-red-presets]")?.addEventListener("click", (ev) => {
              const b = ev.target.closest("[data-red-pick]");
              if (!b) return;
              state.emblem.gems[gemIdx] = { t: "red", text: b.dataset.redPick };
              closeModal();
              render();
            });
            inp?.focus();
            return;
          }

          panelEl.innerHTML = `
            <div class="searchRow" style="margin:0 0 8px">
              <input class="searchInput" data-m-q placeholder="搜能力名或效果（如：魔充、攻聖、鬥勢、空擊、節魔）" value="${esc(q)}">
              <select data-m-job style="min-width:120px">
                <option value="all">全部職業 + 秘傳</option>
                <option value="${esc(state.job)}">僅 ${esc(jobName)}</option>
                <option value="secret">僅通用秘傳</option>
              </select>
              <select data-m-lv style="min-width:80px" aria-label="能力等級">
                ${[6, 5, 4, 3, 2, 1].map((lv) => `<option value="${lv}" ${lv === abLv ? "selected" : ""}>LV.${lv}</option>`).join("")}
              </select>
            </div>
            <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
            <div class="builderPickerList" data-m-list></div>
            <div style="margin-top:8px;text-align:center" data-m-more></div>`;
          const qInput = panelEl.querySelector("[data-m-q]");
          const jobSel = panelEl.querySelector("[data-m-job]");
          const lvSel = panelEl.querySelector("[data-m-lv]");
          const statusEl = panelEl.querySelector("[data-m-status]");
          const listEl = panelEl.querySelector("[data-m-list]");
          const moreEl = panelEl.querySelector("[data-m-more]");
          jobSel.value = jobFilter;

          function drawAb() {
            const term = foldText(q.trim(), meta.charMap);
            const filtered = abilityIndex.filter((a) => {
              if (jobFilter === "secret" && a.job !== "all") return false;
              if (jobFilter !== "all" && jobFilter !== "secret" && a.job !== jobFilter) return false;
              return !term || a.hay.includes(term);
            });
            const shown = filtered.slice(0, limit);
            statusEl.textContent = `匹配 ${filtered.length} / ${abilityIndex.length} 條能力（作為徽章石藍寶石鑲嵌，不佔 63 Cost）`;
            listEl.innerHTML = shown.map((a) => `
              <button type="button" class="builderPickItem${cur?.t === "ab" && cur.id === a.id ? " on" : ""}" data-pick-ab="${esc(a.id)}">
                <span class="gemIcon blue"></span>
                <span class="builderPickMain">
                  <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <b>${esc(a.label)} LV.${abLv}</b>
                    <span class="tag">${esc(a.jobText)}</span>
                    <span class="cardSub">原 Cost ${a.cost}</span>
                  </span>
                  ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
                </span>
              </button>`).join("") || `<div class="empty">沒有匹配的能力</div>`;
            moreEl.innerHTML = filtered.length > limit
              ? `<button type="button" data-show-more>顯示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
              : "";
          }
          qInput.addEventListener("input", () => { q = qInput.value; limit = 80; drawAb(); });
          jobSel.addEventListener("change", () => { jobFilter = jobSel.value; limit = 80; drawAb(); });
          lvSel.addEventListener("change", () => { abLv = Number(lvSel.value); drawAb(); });
          listEl.addEventListener("click", (ev) => {
            const b = ev.target.closest("[data-pick-ab]");
            if (!b) return;
            state.emblem.gems[gemIdx] = { t: "ab", id: b.dataset.pickAb, lv: abLv };
            closeModal();
            render();
          });
          moreEl.addEventListener("click", (ev) => {
            if (ev.target.closest("[data-show-more]")) { limit += 80; drawAb(); }
          });
          drawAb();
          qInput.focus();
        }

        tabsEl.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-gem-mode]");
          if (!b) return;
          mode = b.dataset.gemMode;
          drawMode();
        });
        drawMode();
      }
    );
  }

  function openSlotBonusAbilityPicker(slotKey, idx) {
    const g = state.gear[slotKey];
    if (!g) return;
    const def = SLOT_BY_KEY.get(slotKey);
    const jobName = jobLabels[state.job] || state.job;
    const cur = g.bonuses?.[idx];
    let mode = cur?.t === "red" || cur?.t === "pur" ? cur.t : "ab";
    let q = "";
    let abLv = Number(cur?.lv || 6);
    let limit = 80;
    const redPresets = [
      `${jobName}的聖屬性傷害+18%`,
      `${jobName}的聖屬性傷害+20%`,
      "雷之力85", "炎之力85", "冰之力85", "聖之力85", "暗之力85",
      `${jobName}的物理傷害+15%`,
      `${jobName}的魔法傷害+15%`,
    ];
    const purPresets = [
      "極限衝刺ST減少消耗",
      "衝刺移動速度上升",
      "起跳高度上升",
      "受身耐力消耗減少",
      "復活救援速度上升",
      "爬怪耐力消耗減少",
    ];

    openModal(
      `${def?.label || slotKey} · 附帶能力 / 特殊詞條（龍戒・無上之戒・黑咒・快走）`,
      `<div class="pills" data-m-tabs style="margin:0 0 10px">
        <button type="button" class="pill ${mode === "ab" ? "on" : ""}" data-sb-mode="ab">🔵 能力（節魔 / 戰徒等）</button>
        <button type="button" class="pill ${mode === "red" ? "on" : ""}" data-sb-mode="red">🔴 黑咒 / 特化（雷之力・屬傷+%）</button>
        <button type="button" class="pill ${mode === "pur" ? "on" : ""}" data-sb-mode="pur">🟣 特殊效果（極限衝刺ST減少等）</button>
      </div>
      <div data-m-panel></div>`,
      (body) => {
        const tabsEl = body.querySelector("[data-m-tabs]");
        const panelEl = body.querySelector("[data-m-panel]");

        function drawMode() {
          for (const b of tabsEl.querySelectorAll("[data-sb-mode]")) {
            b.classList.toggle("on", b.dataset.sbMode === mode);
          }
          if (mode === "red" || mode === "pur") {
            const isPur = mode === "pur";
            const presets = isPur ? purPresets : redPresets;
            const initText = cur?.t === mode ? (cur.text || "") : "";
            panelEl.innerHTML = `
              <div class="cardSub" style="margin-bottom:6px">點選常見${isPur ? "紫色特殊" : "紅色特化/黑咒"}詞條，或直接輸入自訂效果：</div>
              <div class="searchRow" style="margin:0 0 10px">
                <input class="searchInput" data-txt-input maxlength="60" value="${esc(initText)}" placeholder="${isPur ? "如：極限衝刺ST減少消耗" : `如：${jobName}的聖屬性傷害+18% / 雷之力85`}">
                <button type="button" class="primary" data-txt-save>確認添加</button>
              </div>
              <div class="chipRow" data-txt-presets>
                ${presets.map((t) => `<button type="button" class="chip" data-txt-pick="${esc(t)}">${isPur ? "🟣" : "🔴"} ${esc(t)}</button>`).join("")}
              </div>`;
            const inp = panelEl.querySelector("[data-txt-input]");
            panelEl.querySelector("[data-txt-save]")?.addEventListener("click", () => {
              const txt = inp.value.trim();
              if (!txt) return;
              if (!Array.isArray(g.bonuses)) g.bonuses = [];
              g.bonuses[idx] = { t: mode, text: txt.slice(0, 60) };
              closeModal();
              render();
            });
            panelEl.querySelector("[data-txt-presets]")?.addEventListener("click", (ev) => {
              const b = ev.target.closest("[data-txt-pick]");
              if (!b) return;
              if (!Array.isArray(g.bonuses)) g.bonuses = [];
              g.bonuses[idx] = { t: mode, text: b.dataset.txtPick };
              closeModal();
              render();
            });
            inp?.focus();
            return;
          }

          panelEl.innerHTML = `
            <div class="searchRow" style="margin:0 0 8px">
              <input class="searchInput" data-m-q placeholder="搜能力名或效果（如：節魔、戰徒、魔充、攻聖、鬥勢）" value="${esc(q)}">
              <select data-m-lv style="min-width:80px" aria-label="能力等級">
                ${[6, 5, 4, 3, 2, 1].map((lv) => `<option value="${lv}" ${lv === abLv ? "selected" : ""}>LV.${lv}</option>`).join("")}
              </select>
            </div>
            <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
            <div class="builderPickerList" data-m-list></div>
            <div style="margin-top:8px;text-align:center" data-m-more></div>`;
          const qInput = panelEl.querySelector("[data-m-q]");
          const lvSel = panelEl.querySelector("[data-m-lv]");
          const statusEl = panelEl.querySelector("[data-m-status]");
          const listEl = panelEl.querySelector("[data-m-list]");
          const moreEl = panelEl.querySelector("[data-m-more]");

          function drawAb() {
            const term = foldText(q.trim(), meta.charMap);
            const filtered = abilityIndex.filter((a) => !term || a.hay.includes(term));
            const shown = filtered.slice(0, limit);
            statusEl.textContent = `匹配 ${filtered.length} / ${abilityIndex.length} 條能力（不佔 63 Cost，將自動匯入附帶能力列表）`;
            listEl.innerHTML = shown.map((a) => `
              <button type="button" class="builderPickItem${cur?.id === a.id ? " on" : ""}" data-pick-ab="${esc(a.id)}">
                <span class="gemIcon blue"></span>
                <span class="builderPickMain">
                  <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <b>${esc(a.label)} LV.${abLv}</b>
                    <span class="tag">${esc(a.jobText)}</span>
                  </span>
                  ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
                </span>
              </button>`).join("") || `<div class="empty">沒有匹配的能力</div>`;
            moreEl.innerHTML = filtered.length > limit
              ? `<button type="button" data-show-more>顯示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
              : "";
          }
          qInput.addEventListener("input", () => { q = qInput.value; limit = 80; drawAb(); });
          lvSel.addEventListener("change", () => { abLv = Number(lvSel.value); drawAb(); });
          listEl.addEventListener("click", (ev) => {
            const b = ev.target.closest("[data-pick-ab]");
            if (!b) return;
            if (!Array.isArray(g.bonuses)) g.bonuses = [];
            g.bonuses[idx] = { t: "ab", id: b.dataset.pickAb, lv: abLv };
            closeModal();
            render();
          });
          moreEl.addEventListener("click", (ev) => {
            if (ev.target.closest("[data-show-more]")) { limit += 80; drawAb(); }
          });
          drawAb();
          qInput.focus();
        }

        tabsEl.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-sb-mode]");
          if (!b) return;
          mode = b.dataset.sbMode;
          drawMode();
        });
        drawMode();
      }
    );
  }

  function openSlotRollPicker(slotKey, idx) {
    const g = state.gear[slotKey];
    if (!g) return;
    const def = SLOT_BY_KEY.get(slotKey);
    const cur = g.rolls?.[idx];
    let q = "";
    let customVal = cur ? Number(cur[1] || 50) : 50;

    openModal(
      `${def?.label || slotKey} · 添加隨機鑑定屬性 / 異常積蓄詞條`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜詞條（如：技能封印、聖吸、聖防、物攻、龍族、火耐）">
        <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
          數值
          <input type="number" data-m-val value="${customVal}" min="-500" max="500" style="width:70px;padding:4px 6px;font-size:12.5px">
        </label>
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const valInput = body.querySelector("[data-m-val]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = rollOptions.filter((o) => !term || o.hay.includes(term));
          statusEl.textContent = `共 ${filtered.length} 種詞條（黑碎之燈常用異常積蓄預設 50，可在右側上方調整數值）`;
          listEl.innerHTML = filtered.map((o) => `
            <button type="button" class="builderPickItem${cur?.[0] === o.key ? " on" : ""}" data-pick-roll="${esc(o.key)}" data-def-val="${o.defVal}">
              <span class="tag">${esc(o.group)}</span>
              <span class="builderPickMain"><b>${esc(o.label)}</b></span>
              <span class="tag accent">+${Number(valInput.value) || o.defVal}</span>
            </button>`).join("") || `<div class="empty">沒有匹配的詞條</div>`;
        }
        qInput.addEventListener("input", () => { q = qInput.value; draw(); });
        valInput.addEventListener("input", () => { customVal = Number(valInput.value); draw(); });
        listEl.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-pick-roll]");
          if (!b) return;
          const v = Number(valInput.value);
          const val = Number.isFinite(v) && v !== 0 ? Math.round(v) : Number(b.dataset.defVal || 50);
          if (!Array.isArray(g.rolls)) g.rolls = [];
          g.rolls[idx] = [b.dataset.pickRoll, val];
          closeModal();
          render();
        });
        draw();
        qInput.focus();
      }
    );
  }

  function render() {
    const prevScrollY = window.scrollY;
    const prevEmGridScroll = root.querySelector(".emblemStatGrid")?.scrollTop || 0;
    const activeEmKey = document.activeElement?.matches?.("[data-em-stat]") ? document.activeElement.dataset.emStat : "";
    const totals = computeTotals();
    const hasSub = jobsWithSub.has(state.job);
    if (selectedSlot === "sub" && !hasSub) selectedSlot = "main";
    const jobSkills = builder.customSkills?.[state.job] || [];
    const jobSkillById = new Map(jobSkills.map((s) => [s.id, s]));

    const totalCrestsEquipped = [...totals.usedCrestCounts.values()].reduce((a, b) => a + b, 0);
    const totalGearCount = totals.usedGearList.length;
    const totalGearSlots = hasSub ? 14 : 13;

    const renderDollSlot = (slotKey) => {
      if (!slotKey) {
        return `<div class="dollSlot spacerSlot" aria-hidden="true"><span></span></div>`;
      }
      if (slotKey === "emblem") {
        const isSelected = selectedSlot === "emblem";
        const embItem = currentEmblemItem();
        const embName = embItem ? equipmentDisplay(meta, embItem).label : `${jobLabels[state.job] || state.job} 徽章石`;
        const gemList = state.emblem?.gems || [];
        const hasAnyStat = Object.values(state.emblem?.stats || {}).some((v) => Number(v) !== 0);
        const gemCount = gemList.filter(Boolean).length;
        const gemDots = `<span class="dollCrestDots">${gemList.map((g) => {
          if (!g) return `<i></i>`;
          const col = g.t === "ab" ? "#56b2ff" : "#ee5d76";
          return `<i class="on" style="background:${col}"></i>`;
        }).join("")}</span>`;
        return `
          <button type="button" class="dollSlot filled emblemSlot${isSelected ? " active" : ""}${hasAnyStat || gemCount ? " hasNote" : ""}" data-doll-slot="emblem" title="珠寶:徽章石 · ${esc(embName)}（点击分配屬性與鑲嵌寶石）">
            ${embItem ? equipIconHtml(embItem, 48) : `<span class="emblemShield">${jobIconHtml(state.job)}</span>`}
            ${gemDots}
            <span class="dollStarBar emblemBar"><span>徽章</span>${gemCount ? `<small>+${gemCount}</small>` : ""}</span>
          </button>`;
      }
      const def = SLOT_BY_KEY.get(slotKey);
      const disabled = slotKey === "sub" && !hasSub;
      const isSelected = selectedSlot === slotKey;
      if (disabled) {
        return `
          <div class="dollSlot disabled" title="当前职业无副武器">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotSub">無</span>
          </div>`;
      }
      const eq = resolveSlot(slotKey);
      if (!eq) {
        return `
          <button type="button" class="dollSlot empty${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" data-empty="1" title="点击选择${esc(def.label)}">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotPlus">+</span>
          </button>`;
      }
      const { item, tier, crestCount, plus, crests, rolls, bonuses, innate, isCustom } = eq;
      const disp = slotItemDisplay(item, tier);
      const filledCrests = crests.filter(Boolean);
      const visibleBonuses = bonuses.filter((b) => {
        if (!b || !innate) return Boolean(b);
        if (innate.t === "ab" && b.t !== "red" && b.t !== "pur" && String(b.id) === String(innate.id)) return false;
        if (innate.t === "pur" && b.t === "pur" && b.text === innate.text) return false;
        return true;
      });
      const extraDotCount = (innate ? 1 : 0) + rolls.length + visibleBonuses.length;
      const crestDots = crestCount > 0
        ? `<span class="dollCrestDots">${crests.map((cid) => {
            const c = cid ? builder.crestById.get(cid) : null;
            const col = c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "transparent";
            return `<i class="${c ? "on" : ""}" style="${c ? `background:${col}` : ""}"></i>`;
          }).join("")}</span>`
        : extraDotCount > 0
          ? `<span class="dollCrestDots">${[
              ...(innate ? [`<i class="on" style="background:${innate.t === "pur" ? "#b77dff" : "#56b2ff"}"></i>`] : []),
              ...visibleBonuses.map((b) => {
                const col = b?.t === "red" ? "#ee5d76" : b?.t === "pur" ? "#b77dff" : "#56b2ff";
                return `<i class="on" style="background:${col}"></i>`;
              }),
              ...rolls.map(() => `<i class="on" style="background:#e0b153"></i>`),
            ].join("")}</span>`
          : "";
      const rightTag = plus > 0
        ? `<small class="plusTag">+${plus}</small>`
        : filledCrests.length
          ? `<small>+${filledCrests.length}</small>`
          : extraDotCount
            ? `<small>+${extraDotCount}</small>`
            : "";
      return `
        <button type="button" class="dollSlot filled${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" title="${esc(def.label)}：${esc(disp.label)}${plus > 0 ? `+${plus}` : ""}${isCustom ? "（自訂裝備）" : ""}（单击查看/編輯，双击更换）">
          ${equipIconHtml(item, 48)}
          ${crestDots}
          <span class="dollStarBar">${esc(tier.q === 5 ? "★★★★+" : tier.q > 0 ? "★".repeat(Math.min(4, tier.q)) : "0★")}${rightTag}</span>
        </button>`;
    };

    const renderInspectCard = () => {
      if (selectedSlot === "emblem") {
        const jobName = jobLabels[state.job] || state.job;
        const embItem = currentEmblemItem();
        const embDisp = embItem ? equipmentDisplay(meta, embItem) : { label: `${jobName}紋章石` };
        const emStats = state.emblem?.stats || {};
        const emGems = state.emblem?.gems || [null, null, null, null];
        const jobStripHtml = JOB_ORDER.map((jk) => {
          const ok = jk === state.job;
          return `<span class="inspectJobIcon${ok ? " on" : ""}" title="${esc(jobLabels[jk] || jk)}">${jobIconHtml(jk)}</span>`;
        }).join("");
        const statCount = Object.values(emStats).filter((v) => Number(v) !== 0).length;

        return `
          <div class="ddonInspect">
            <div class="inspectTop">
              ${embItem ? equipIconHtml(embItem, 48) : `<div class="inspectEmblemBadge">${jobIconHtml(state.job)}</div>`}
              <div style="flex:1;min-width:0">
                <div class="inspectTopMeta">
                  <span class="cardSub">珠寶：徽章石</span>
                  <span class="tag accent">EP 自選 + 4 寶石</span>
                </div>
                <div class="inspectTitle">
                  ${embItem ? `<a href="${esc(equipmentHash(serverKey, embItem, embItem.id))}">${esc(embDisp.label)}</a>` : esc(embDisp.label)}
                </div>
              </div>
              <div class="inspectTopBtns">
                ${statCount || emGems.some(Boolean) ? `<button type="button" data-clear-emblem title="重置徽章加點與寶石">重置</button>` : ""}
              </div>
            </div>

            <div class="inspectBigStats">
              <div class="inspectBigStat">
                <div class="cardSub">物理防禦力</div>
                <div class="inspectBigNum">${Number(emStats.def || 0)}</div>
              </div>
              <div class="inspectBigStat">
                <div class="cardSub">魔法防禦力</div>
                <div class="inspectBigNum">${Number(emStats.mdef || 0)}</div>
              </div>
            </div>

            <div class="inspectIrBar">
              <b>IR. ${embItem?.ir || 75}</b>
              <span>LV.1~</span>
              <span class="spacer"></span>
              <span style="font-size:11px;opacity:.9">已分配 ${statCount} 項屬性 · ${emGems.filter(Boolean).length}/4 寶石</span>
            </div>

            <div class="inspectJobStrip">${jobStripHtml}</div>

            <div class="inspectCrestSection">
              <div class="inspectSectionCap">徽章寶石槽（${emGems.filter(Boolean).length} / 4 · 🔵 能力不佔 Cost / 🔴 特化傷害）</div>
              ${Array.from({ length: 4 }, (_, gi) => {
                const g = emGems[gi];
                if (!g) {
                  return `
                    <button type="button" class="inspectCrestRow empty" data-open-emgem="${gi}">
                      <span class="gemIcon empty"></span>
                      <span class="cardSub">寶石槽 ${gi + 1} · 點擊鑲嵌能力 / 強化寶石…</span>
                    </button>`;
                }
                if (g.t === "ab") {
                  const ab = builder.abilityById.get(g.id);
                  const lbl = ab ? (ab.zh || ab.ja || ab.en) : `能力 #${g.id}`;
                  return `
                    <div class="inspectCrestRow filled">
                      <button type="button" class="inspectCrestPick" data-open-emgem="${gi}" title="點擊更換寶石">
                        <span class="gemIcon blue"></span>
                        <span class="inspectCrestName">${esc(lbl)} LV.${g.lv || 6}</span>
                        <span class="inspectCrestStat" style="color:#7cc4ff">能力寶石</span>
                      </button>
                      <button type="button" class="crestMiniBtn" data-del-emgem="${gi}" title="卸下寶石">×</button>
                    </div>`;
                }
                return `
                  <div class="inspectCrestRow filled">
                    <button type="button" class="inspectCrestPick" data-open-emgem="${gi}" title="點擊更換寶石">
                      <span class="gemIcon red"></span>
                      <span class="inspectCrestName">${esc(g.text)}</span>
                      <span class="inspectCrestStat" style="color:#ff94a8">強化寶石</span>
                    </button>
                    <button type="button" class="crestMiniBtn" data-del-emgem="${gi}" title="卸下寶石">×</button>
                  </div>`;
              }).join("")}
            </div>

            <div class="inspectEmblemStats">
              <div class="inspectSectionCap">自選屬性加成（對應遊戲內 EP 分配，即時匯入左欄總面板）</div>
              <div class="emblemStatGrid">
                ${EMBLEM_STAT_DEFS.map(([k, lbl]) => `
                  <label class="emblemStatItem">
                    <span>${esc(lbl)}</span>
                    <input type="number" data-em-stat="${esc(k)}" min="-99" max="999" value="${Number(emStats[k] || 0)}">
                  </label>`).join("")}
              </div>
            </div>

            <div class="inspectFoot">
              <span>集市 <b style="color:var(--err)">NG</b></span>
              <span>出售 <b>100 G</b></span>
              <span class="spacer"></span>
              <span class="cardSub">資料隨分享連結保存</span>
            </div>
          </div>`;
      }
      const def = SLOT_BY_KEY.get(selectedSlot) || SLOT_BY_KEY.get("main");
      const eq = resolveSlot(def.key);
      if (!eq) {
        const availCount = (equipBySlot.get(def.slot) || []).filter((e) => e.item.jobs.includes(state.job)).length;
        return `
          <div class="ddonInspect emptyInspect">
            <div class="inspectTop">
              <div class="inspectEmptyBadge">${esc(def.short)}</div>
              <div style="flex:1;min-width:0">
                <div class="cardSub">${esc(def.label)}</div>
                <div style="font-size:15px;font-weight:700;margin-top:2px">尚未装备</div>
              </div>
            </div>
            <div class="inspectIrBar">
              <span>${esc(jobLabels[state.job] || state.job)} 可选 ${availCount} 件</span>
            </div>
            <div class="inspectEmptyBody">
              <p class="cardSub" style="margin:0 0 12px">点击左侧纸娃娃中的任意装备格，或直接点击下方按钮为「${esc(def.label)}」挑选装备。</p>
              <button type="button" class="primary" data-open-gear="${esc(def.key)}" style="width:100%;padding:8px 12px">+ 选择 ${esc(def.label)}</button>
            </div>
          </div>`;
      }

      const { item, tier, stats, crestCount, baseCrest, plus, maxPlus, crests, rolls, bonuses, innate, isCustom } = eq;
      const disp = slotItemDisplay(item, tier);
      const isWeapon = item.kind === "weapon";

      // Per-item crest bonus preview
      let itemCrestAtk = 0, itemCrestMatk = 0, itemCrestDef = 0, itemCrestMdef = 0, itemWeightPct = 0;
      for (const cid of crests) {
        const c = cid ? builder.crestById.get(cid) : null;
        if (!c) continue;
        for (const [ck, cv] of c.params || []) {
          if (ck === "ATTACK_UP_ELEMENT") itemCrestAtk += Number(cv || 0);
          if (ck === "MAGICATTACK_UP_ELEMENT") itemCrestMatk += Number(cv || 0);
          if (ck === "DEFENCE_UP_ELEMENT") itemCrestDef += Number(cv || 0);
          if (ck === "MAGICDEFENSE_UP_ELEMENT") itemCrestMdef += Number(cv || 0);
          if (ck === "WEIGHT_DOWN_ELEMENT") itemWeightPct += Number(cv || 0);
        }
      }

      const tierControl = item.tiers.length > 1
        ? `<select class="inspectTierSel" data-change-tier="${esc(def.key)}" aria-label="星级">
            ${item.tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === tier.id ? "selected" : ""}>${esc(starLabel(t.q))} (IR${tierStats(t, item).ir})</option>`).join("")}
          </select>`
        : `<span class="inspectStars">${esc(starText(tier.q))}</span>`;
      const plusControl = !isCustom && maxPlus > 0
        ? `<select class="inspectTierSel" data-change-plus="${esc(def.key)}" aria-label="品質強化擴槽" title="品質強化（擴充紋章槽上限至 4 槽）">
            ${Array.from({ length: maxPlus + 1 }, (_, p) => `<option value="${p}" ${p === plus ? "selected" : ""}>+${p} (${baseCrest + p}槽)</option>`).join("")}
          </select>`
        : "";

      const physTag = PHYS_LABELS[item.phys] ? `<span class="inspectMiniTag">${PHYS_LABELS[item.phys]}</span>` : "";
      const eleTag = ELEM_LABELS[item.ele] ? `<span class="inspectMiniTag ele">${ELEM_LABELS[item.ele]}</span>` : "";

      const primaryLeftLabel = isWeapon ? `物理攻擊力 ${physTag}` : "物理防禦力";
      const primaryRightLabel = isWeapon ? `魔法攻擊力 ${eleTag}` : "魔法防禦力";
      const primaryLeftVal = isWeapon ? (Number(stats.atk || 0) + itemCrestAtk) : (Number(stats.def || 0) + itemCrestDef);
      const primaryRightVal = isWeapon ? (Number(stats.matk || 0) + itemCrestMatk) : (Number(stats.mdef || 0) + itemCrestMdef);
      const primaryLeftSub = isWeapon
        ? (itemCrestAtk ? `基礎 ${stats.atk} + 紋章 ${itemCrestAtk}` : "")
        : (itemCrestDef ? `基礎 ${stats.def} + 紋章 ${itemCrestDef}` : "");
      const primaryRightSub = isWeapon
        ? (itemCrestMatk ? `基礎 ${stats.matk} + 紋章 ${itemCrestMatk}` : "")
        : (itemCrestMdef ? `基礎 ${stats.mdef} + 紋章 ${itemCrestMdef}` : "");

      const jobStripHtml = JOB_ORDER.map((jk) => {
        const ok = item.jobs.includes(jk);
        return `<span class="inspectJobIcon${ok ? " on" : ""}" title="${esc(jobLabels[jk] || jk)}">${jobIconHtml(jk)}</span>`;
      }).join("");

      const detailRows = [];
      if (!isWeapon) {
        if (Number(stats.atk || 0) > 0) detailRows.push(["物理攻擊力", `+${stats.atk}`]);
        if (Number(stats.matk || 0) > 0) detailRows.push(["魔法攻擊力", `+${stats.matk}`]);
      }
      const paramList = tier.params || [];
      let blowS = 0, blowB = 0;
      for (const [pk, pvRaw] of paramList) {
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv)) continue;
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S") blowS += pv;
        else if (pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") blowB += pv;
      }
      if (blowS || blowB) {
        const blowVal = blowS && blowB && blowS !== blowB ? `${blowS} / ${blowB}` : String(Math.max(blowS, blowB));
        detailRows.push(["擊飛強度", blowVal]);
      }
      for (const [pk, pvRaw] of paramList) {
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S" || pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") continue;
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv) || pv === 0) continue;
        detailRows.push([CUSTOM_PARAM_LABELS[pk] || paramLabels[pk] || pk, pv > 0 ? `+${pv}` : String(pv)]);
      }
      const rawItemW = Number(stats.w ?? 0);
      const clampedPct = Math.min(99, itemWeightPct);
      const itemNetW = itemWeightPct > 0 ? Math.max(0, Math.round(rawItemW * (100 - clampedPct) / 100)) : rawItemW;
      detailRows.push(["重量", itemWeightPct > 0 ? `${itemNetW}（原 ${rawItemW} · -${clampedPct}%）` : String(rawItemW)]);

      const crestRowsHtml = crestCount > 0
        ? `<div class="inspectCrestSection">
            <div class="inspectSectionCap">紋章槽（${crests.filter(Boolean).length} / ${crestCount}）</div>
            ${crests.map((cid, ci) => {
              const c = cid ? builder.crestById.get(cid) : null;
              if (!c) {
                return `
                  <button type="button" class="inspectCrestRow empty" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}">
                    <span class="crestDot sm emptyDot"></span>
                    <span class="cardSub">紋章槽 ${ci + 1} · 点击镶嵌紋章…</span>
                  </button>`;
              }
              const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070";
              const label = c.zh || c.ja || c.en || c.id;
              const pStr = (c.params || []).map(([k, v]) => `${crestParamLabels[k] || k}${v ? `+${v}${k === "WEIGHT_DOWN_ELEMENT" ? "%" : ""}` : ""}`).join(" ");
              const hasEmpty = crests.some((x) => !x);
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}" title="点击更换紋章">
                    <span class="crestDot sm" style="background:${dotColor}"></span>
                    <span class="inspectCrestName">${esc(label)}</span>
                    ${pStr ? `<span class="inspectCrestStat">${esc(pStr)}</span>` : ""}
                  </button>
                  ${hasEmpty ? `<button type="button" class="crestMiniBtn" data-fill-crest="${esc(def.key)}" data-crest-id="${esc(cid)}" title="用此紋章填满其余空槽">⧉</button>` : ""}
                  <button type="button" class="crestMiniBtn" data-del-crest="${esc(def.key)}" data-crest-idx="${ci}" title="卸下紋章">×</button>
                </div>`;
            }).join("")}
          </div>`
        : "";

      const innateRowHtml = (() => {
        if (!innate) return "";
        if (innate.t === "ab") {
          const ab = builder.abilityById.get(innate.id);
          const lbl = ab ? (ab.zh || ab.ja || ab.en) : `能力 #${innate.id}`;
          return `
            <div class="inspectCrestRow innate blue">
              <div class="inspectCrestPick" style="cursor:default;flex-direction:column;align-items:stretch;gap:3px">
                <div style="display:flex;align-items:center;gap:7px">
                  <span class="gemIcon blue"></span>
                  <span class="inspectCrestName" style="color:#b8deff;font-weight:600">${esc(lbl)} LV.${innate.lv || 1}</span>
                  <span class="inspectCrestStat" style="color:#7cc4ff">首飾固有</span>
                </div>
                ${ab?.descZh ? `<div class="cardSub" style="padding-left:18px;white-space:pre-line;line-height:1.38">${esc(ab.descZh)}</div>` : ""}
              </div>
            </div>`;
        }
        return `
          <div class="inspectCrestRow innate purple">
            <div class="inspectCrestPick" style="cursor:default;flex-direction:column;align-items:stretch;gap:3px">
              <div style="display:flex;align-items:center;gap:7px">
                <span class="gemIcon purple"></span>
                <span class="inspectCrestName" style="color:#e2c6ff;font-weight:600">${esc(innate.text)}</span>
                <span class="inspectCrestStat" style="color:#cfa3ff">首飾固有</span>
              </div>
              ${innate.desc ? `<div class="cardSub" style="padding-left:18px;line-height:1.38">${esc(innate.desc)}</div>` : ""}
            </div>
          </div>`;
      })();

      const visibleBonuses = bonuses
        .map((b, bi) => ({ b, bi }))
        .filter(({ b }) => {
          if (!b || !innate) return Boolean(b);
          if (innate.t === "ab" && b.t !== "red" && b.t !== "pur" && String(b.id) === String(innate.id)) return false;
          if (innate.t === "pur" && b.t === "pur" && b.text === innate.text) return false;
          return true;
        });

      const maxRolls = isCustom ? 5 : 3;
      const rollSectionHtml = ROLLABLE_SLOTS.has(def.key) || isCustom
        ? `<div class="inspectCrestSection">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px">
              <span class="inspectSectionCap" style="margin:0">${
                isCustom
                  ? "自訂附加詞條與附帶能力（特攻 / 積蓄 / 屬性 / 能力）"
                  : innate
                    ? "自有固有能力 / 特效（自動生效 · 可額外補充隨機詞條）"
                    : "隨機鑑定詞條與附帶能力（黑燈 / 龍戒 / 黑咒）"
              }</span>
            </div>
            ${innateRowHtml}
            ${rolls.map(([pk, pv], ri) => {
              const opt = rollOptionByKey.get(pk);
              const lbl = opt ? opt.label : (CUSTOM_PARAM_LABELS[pk] || paramLabels[pk] || pk);
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-roll="${esc(def.key)}" data-roll-idx="${ri}" title="點擊修改詞條">
                    <span class="crestDot sm" style="background:#e0b153"></span>
                    <span class="inspectCrestName" style="color:#f5c27b">${esc(lbl)}</span>
                    <span class="inspectCrestStat">${Number(pv) >= 0 ? `+${pv}` : pv}</span>
                  </button>
                  <button type="button" class="crestMiniBtn" data-del-roll="${esc(def.key)}" data-roll-idx="${ri}" title="移除詞條">×</button>
                </div>`;
            }).join("")}
            ${visibleBonuses.map(({ b, bi }) => {
              if (b.t === "red" || b.t === "pur") {
                const isPur = b.t === "pur";
                return `
                  <div class="inspectCrestRow filled">
                    <button type="button" class="inspectCrestPick" data-open-slotab="${esc(def.key)}" data-slotab-idx="${bi}" title="點擊修改詞條">
                      <span class="gemIcon ${isPur ? "purple" : "red"}"></span>
                      <span class="inspectCrestName">${esc(b.text)}</span>
                      <span class="inspectCrestStat" style="color:${isPur ? "#cfa3ff" : "#ff94a8"}">${isPur ? "特殊效果" : "強化詞條"}</span>
                    </button>
                    <button type="button" class="crestMiniBtn" data-del-slotab="${esc(def.key)}" data-slotab-idx="${bi}" title="移除詞條">×</button>
                  </div>`;
              }
              const ab = builder.abilityById.get(b.id);
              const lbl = ab ? (ab.zh || ab.ja || ab.en) : `能力 #${b.id}`;
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-slotab="${esc(def.key)}" data-slotab-idx="${bi}" title="點擊更換附帶能力">
                    <span class="gemIcon blue"></span>
                    <span class="inspectCrestName">${esc(lbl)} LV.${b.lv || 6}</span>
                    <span class="inspectCrestStat" style="color:#7cc4ff">附帶能力</span>
                  </button>
                  <button type="button" class="crestMiniBtn" data-del-slotab="${esc(def.key)}" data-slotab-idx="${bi}" title="移除附帶能力">×</button>
                </div>`;
            }).join("")}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
              ${rolls.length < maxRolls ? `<button type="button" class="inspectAddChip" data-open-roll="${esc(def.key)}" data-roll-idx="${rolls.length}">+ ${isCustom ? "特攻 / 積蓄 / 屬性" : "隨機屬性 / 積蓄"} (${rolls.length}/${maxRolls})</button>` : ""}
              ${bonuses.length < 2 ? `<button type="button" class="inspectAddChip blue" data-open-slotab="${esc(def.key)}" data-slotab-idx="${bonuses.length}">🔵 + 能力 / 特化 / 紫詞條 (${bonuses.length}/2)</button>` : ""}
            </div>
          </div>`
        : "";

      const srcTags = isCustom ? [] : itemSourcesSummary(tier.id);
      const baseSrcTags = isCustom ? ["自訂裝備"] : (srcTags.length ? srcTags : itemSourcesSummary(item.id));
      const matHref = isCustom ? "" : buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
      const craftHref = isCustom
        ? ""
        : craftSet.has(tier.id)
          ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "craft" })
          : gradeSet.has(tier.id)
            ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "gradeup" })
            : "";

      return `
        <div class="ddonInspect">
          <div class="inspectTop">
            ${equipIconHtml(item, 48)}
            <div style="flex:1;min-width:0">
              <div class="inspectTopMeta">
                <span class="cardSub">${esc(def.label)}</span>
                ${tierControl}
                ${plusControl}
                ${isCustom ? `<span class="tag accent">自訂</span>` : ""}
              </div>
              <div class="inspectTitle">
                ${isCustom
                  ? `<span>${esc(disp.label)}</span>`
                  : `<a href="${esc(equipmentHash(serverKey, item, tier.id))}">${esc(disp.label)}${plus > 0 ? `<span class="plusBadge">+${plus}</span>` : ""}</a>`}
              </div>
            </div>
            <div class="inspectTopBtns">
              ${isCustom ? `<button type="button" data-edit-custom="${esc(def.key)}" title="編輯自訂裝備數值">✏️ 編輯</button>` : ""}
              <button type="button" data-open-gear="${esc(def.key)}">更換</button>
              <button type="button" data-clear-gear="${esc(def.key)}" title="卸下">×</button>
            </div>
          </div>

          <div class="inspectBigStats">
            <div class="inspectBigStat">
              <div class="cardSub">${primaryLeftLabel}</div>
              <div class="inspectBigNum">${primaryLeftVal}</div>
              ${primaryLeftSub ? `<div class="inspectBigSub">${esc(primaryLeftSub)}</div>` : ""}
            </div>
            <div class="inspectBigStat">
              <div class="cardSub">${primaryRightLabel}</div>
              <div class="inspectBigNum">${primaryRightVal}</div>
              ${primaryRightSub ? `<div class="inspectBigSub">${esc(primaryRightSub)}</div>` : ""}
            </div>
          </div>

          <div class="inspectIrBar">
            <b>IR. ${stats.ir || 0}</b>
            <span>LV.${stats.lv || item.lv || 1}~</span>
            <span class="spacer"></span>
            <span style="font-size:11px;opacity:.9">${baseSrcTags.length ? baseSrcTags.join(" / ") : "图鉴装备"}</span>
          </div>

          <div class="inspectJobStrip">${jobStripHtml}</div>

          <div class="inspectDetails">
            ${detailRows.map(([k, v]) => `
              <div class="inspectDetailRow">
                <span>${esc(k)}</span>
                <b>${esc(v)}</b>
              </div>`).join("")}
          </div>

          ${crestRowsHtml}
          ${rollSectionHtml}

          <div class="inspectFoot">
            <span>集市 <b style="color:${item.bazaar ? "var(--ok)" : "var(--err)"}">${item.bazaar ? "OK" : "NG"}</b></span>
            ${item.sell ? `<span>出售 <b>${Number(item.sell).toLocaleString()} G</b></span>` : ""}
            <span class="spacer"></span>
            ${isCustom ? `<span class="cardSub">自訂裝備 · 隨分享連結保存</span>` : `${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}<a class="chip" href="${esc(matHref)}">🧪 来源</a>`}
          </div>
        </div>`;
    };

    const renderEquipTab = () => {
      // Bottom-left 6-cell quick summary (matches game's 6 orb slots)
      const quickHighlights = [];
      for (const [k, v] of [...totals.slayers.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#e0b153", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, v] of [...totals.inflicts.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#c886ff", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, lbl] of ELEMENT_RESISTS) {
        if (quickHighlights.length >= 6) break;
        const v = totals.elemResists[k] || 0;
        quickHighlights.push({ dot: "#57c08a", label: `${lbl}耐性`, val: v >= 0 ? `+${v}` : String(v) });
      }
      while (quickHighlights.length < 6) {
        quickHighlights.push({ dot: "#6f7785", label: "能力 Cost", val: `${totals.totalCost}/${state.costCap}` });
      }
      const sixGrid = quickHighlights.slice(0, 6);

      const hpPct = Math.min(100, totals.maxHp > 0 ? Math.max(18, Math.round((totals.maxHp / 1000) * 100)) : 8);
      const stPct = Math.min(100, totals.maxSt > 0 ? Math.max(18, Math.round((totals.maxSt / 600) * 100)) : 8);

      const irTitle = totals.irCount
        ? `左側 8 格平均 IR：合計 ${totals.irSum} ÷ 8 向下取整（已裝 ${totals.irCount}/8 件，不含副武與首飾）`
        : "左側 8 格平均 IR（合計 ÷ 8 向下取整，不含副武與首飾）";

      return `
        <div class="ddonEquipLayout">
          <!-- Left: Status Panel (aligned with in-game left status table) -->
          <section class="ddonStatusPane">
            <div class="ddonCharHead">
              <div class="ddonCharName">
                <span class="ddonCrestMark">◆</span>
                <button type="button" class="ddonRenameBtn" data-rename-build title="点击修改当前方案名称">
                  <b>${esc(state.name || `${srvInfo.label}`)}</b>
                  <span class="ddonRenameIcon">✏️</span>
                </button>
              </div>
              <div class="ddonCharMeta">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout" title="${esc(irTitle)}">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
            </div>

            <div class="ddonBarsRow">
              <div class="ddonBarItem">
                <div class="ddonBarHead">
                  <span>HP 裝備加成</span>
                  <b>${totals.maxHp ? `+${totals.maxHp}` : "+0"}</b>
                </div>
                <div class="ddonBarTrack"><i class="hp" style="width:${hpPct}%"></i></div>
              </div>
              <div class="ddonBarItem">
                <div class="ddonBarHead">
                  <span>ST 裝備加成</span>
                  <b>${totals.maxSt ? `+${totals.maxSt}` : "+0"}</b>
                </div>
                <div class="ddonBarTrack"><i class="st" style="width:${stPct}%"></i></div>
              </div>
            </div>

            <div class="ddonStatTable">
              <div class="ddonStatRow">
                <span>物理攻擊力</span>
                <b title="${totals.crestAtk ? `裝備 ${totals.equipAtk} + 紋章 ${totals.crestAtk}` : ""}">
                  ${totals.totalAtk}${totals.crestAtk ? `<small class="statCrestTag">+${totals.crestAtk}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>魔法攻擊力</span>
                <b title="${totals.crestMatk ? `裝備 ${totals.equipMatk} + 紋章 ${totals.crestMatk}` : ""}">
                  ${totals.totalMatk}${totals.crestMatk ? `<small class="statCrestTag">+${totals.crestMatk}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>物理防禦力</span>
                <b title="${totals.crestDef ? `裝備 ${totals.equipDef} + 紋章 ${totals.crestDef}` : ""}">
                  ${totals.totalDef}${totals.crestDef ? `<small class="statCrestTag">+${totals.crestDef}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>魔法防禦力</span>
                <b title="${totals.crestMdef ? `裝備 ${totals.equipMdef} + 紋章 ${totals.crestMdef}` : ""}">
                  ${totals.totalMdef}${totals.crestMdef ? `<small class="statCrestTag">+${totals.crestMdef}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>擊飛強度 (斬)</span>
                <b>${totals.blowSlash + totals.crestBlow}${totals.crestBlow ? `<small class="statCrestTag">+${totals.crestBlow}</small>` : ""}</b>
              </div>
              <div class="ddonStatRow">
                <span>擊飛強度 (打)</span>
                <b>${totals.blowBlunt + totals.crestBlow}</b>
              </div>
              <div class="ddonStatRow">
                <span>暴擊</span>
                <b>${totals.crit}</b>
              </div>
              <div class="ddonStatRow">
                <span>耐久力</span>
                <b>${totals.endurance}</b>
              </div>
              <div class="ddonStatRow">
                <span>疲勞攻擊力</span>
                <b>${totals.fatigue}</b>
              </div>
              <div class="ddonStatRow">
                <span>生命治療力</span>
                <b>${totals.healing}</b>
              </div>
              <div class="ddonStatRow">
                <span>眩暈攻擊力</span>
                <b>${totals.knockout}${totals.crestKo ? `<small class="statCrestTag">+${totals.crestKo}</small>` : ""}</b>
              </div>
              <div class="ddonStatRow">
                <span>格擋力</span>
                <b>${totals.guard}</b>
              </div>
            </div>

            <div class="ddonOrbGrid" data-goto-tab="resist" title="点击查看完整抗性与特性面板">
              ${sixGrid.map((g) => `
                <div class="ddonOrbRow">
                  <span class="ddonOrbDot" style="background:${g.dot}"></span>
                  <span class="ddonOrbLbl">${esc(g.label)}</span>
                  <b>${esc(g.val)}</b>
                </div>`).join("")}
            </div>
          </section>

          <!-- Center: Paper-Doll Equipment Slots (Top Lantern above Sub + Left 8 + Center + Right 8 ending in Emblem) -->
          <section class="ddonDollWrap">
            <div class="dollTopRow">
              <div class="dollTopHint">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout" title="${esc(irTitle)}">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
              <div class="dollTopLantern">
                ${renderDollSlot("accessory")}
              </div>
            </div>
            <div class="ddonDollPane">
              <div class="dollCol leftCol">
                ${LEFT_SLOT_KEYS.map(renderDollSlot).join("")}
              </div>
              <div class="dollCenter">
                <div class="dollCanvas">
                  <div class="dollJobEmblem">${jobIconHtml(state.job)}</div>
                  <div class="dollJobName">${esc(jobLabels[state.job] || state.job)}</div>
                  <div class="dollSummaryPills">
                    <span>已裝備 <b>${totalGearCount} / ${totalGearSlots}</b></span>
                    <span>紋章 <b>${totalCrestsEquipped}</b> 枚</span>
                    <span style="${totals.totalCost > state.costCap ? "color:var(--err)" : ""}">Cost <b>${totals.totalCost} / ${state.costCap}</b></span>
                  </div>
                  <div class="dollQuickActions">
                    <button type="button" data-goto-tab="skills">⚡ 技能·能力</button>
                    <button type="button" data-goto-tab="sources">🧪 獲取與配方</button>
                  </div>
                  <div class="dollHint">单击空槽选装备 · 单击已装格在右侧改星/嵌紋章 · 双击更换</div>
                </div>
                <div class="dollWeightBar" title="${totals.crestWeightDown ? `原始重量 ${totals.weight} - 紋章減重 ${totals.crestWeightDown}` : "装备净重量"}">
                  <span class="dollWeightTier">⚖ ${weightTierLabel(totals.netWeight)}</span>
                  <b class="dollWeightNum">${totals.netWeight}</b>
                </div>
              </div>
              <div class="dollCol rightCol">
                ${RIGHT_SLOT_TRACK.map(renderDollSlot).join("")}
              </div>
            </div>
          </section>

          <!-- Right: In-game Dark Gold-Border Inspect & Crest Panel -->
          <section class="ddonInspectPane">
            ${renderInspectCard()}
          </section>
        </div>
      `;
    };

    const renderResistTab = () => {
      const elemHtml = ELEMENT_RESISTS.map(([k, lbl]) => {
        const val = totals.elemResists[k] || 0;
        const barW = Math.min(100, Math.abs(val));
        return `
          <div class="resistBox">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span>${lbl}屬性耐性</span>
              <b style="color:${val > 0 ? "var(--ok)" : val < 0 ? "var(--err)" : "var(--fg)"}">${val >= 0 ? `+${val}` : val}</b>
            </div>
            <div class="ddonBarTrack" style="margin-top:5px"><i class="${val < 0 ? "hp" : "st"}" style="width:${barW}%"></i></div>
          </div>`;
      }).join("");
      const ailmentHtml = [...totals.ailmentResists.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>${v >= 0 ? `+${v}` : v}</b></span>`)
        .join("");
      const slayerHtml = [...totals.slayers.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip hl">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const inflictHtml = [...totals.inflicts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const extraHtml = [...totals.extraEffects.entries()]
        .map(([lbl, v]) => `<span class="chip">${esc(lbl)} <b>+${v}</b></span>`)
        .join("");

      return `
        <div class="ddonSubPane">
          <h3>屬性耐性</h3>
          <div class="resistGrid">${elemHtml}</div>

          <h3>對敵特攻（裝備 + 紋章合計）</h3>
          <div class="chipRow">${slayerHtml || `<span class="cardSub">尚未附加對敵特攻</span>`}</div>

          <h3>異常與弱化積蓄</h3>
          <div class="chipRow">${inflictHtml || `<span class="cardSub">尚未附加異常積蓄</span>`}</div>

          <h3>異常狀態耐性</h3>
          <div class="chipRow">${ailmentHtml || `<span class="cardSub">尚未附加異常耐性</span>`}</div>

          ${totals.emblemRedGems.length ? `<h3>徽章 / 首飾強化與特殊詞條</h3><div class="chipRow">${totals.emblemRedGems.map((g) => `<span class="chip hl" title="${esc(g.source)}">${g.t === "pur" ? "🟣" : "🔴"} ${esc(g.text)} <small class="cardSub">(${esc(g.source)})</small></span>`).join("")}</div>` : ""}

          ${extraHtml ? `<h3>其他特效與增益</h3><div class="chipRow">${extraHtml}</div>` : ""}
        </div>`;
    };

    const renderSkillsTab = () => {
      const overCap = totals.totalCost > state.costCap;
      const pct = Math.min(100, Math.round((totals.totalCost / Math.max(1, state.costCap)) * 100));

      const renderSkillPanelSlots = (offset, isSub) => Array.from({ length: 4 }, (_, i) => {
        const idx = offset + i;
        const sid = state.skills[idx] || "";
        const sk = sid ? jobSkillById.get(sid) : null;
        const slotTag = `${isSub ? "次" : "主"} ${i + 1}`;
        if (!sk) {
          return `
            <div class="ddonSkillRow emptySlot" data-open-skill="${idx}">
              <span class="tag">${slotTag}</span>
              <span class="cardSub">点击选择${isSub ? "次面板" : "主面板"}技能…</span>
            </div>`;
        }
        return `
          <div class="ddonSkillRow filled">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="tag ${isSub ? "" : "accent"}">${slotTag}</span>
              <b>${esc(sk.zh)}</b>
              <span class="cardSub">${esc(sk.ja || "")}</span>
              <span class="spacer"></span>
              <button type="button" data-open-skill="${idx}" style="padding:1px 7px;font-size:11px">更換</button>
              <button type="button" data-del-skill="${idx}" style="padding:1px 6px;font-size:11px">×</button>
            </div>
            ${sk.descZh ? `<div class="cardSub" style="white-space:pre-line;margin-top:4px">${esc(sk.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      const mainCount = state.skills.slice(0, 4).filter(Boolean).length;
      const subCount = state.skills.slice(4, 8).filter(Boolean).length;

      const abilitySlotsHtml = Array.from({ length: 10 }, (_, idx) => {
        const id = state.abilities[idx];
        const a = id ? builder.abilityById.get(id) : null;
        if (!a) {
          return `
            <button type="button" class="ddonAbilityCell empty" data-add-ab>
              <span class="cardSub">+ 能力槽 ${idx + 1}</span>
            </button>`;
        }
        const jText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
        return `
          <div class="ddonAbilityCell filled" title="${esc(a.descZh || "")}">
            <div class="ddonAbilityHead">
              <b>${esc(a.zh || a.ja || a.en)}</b>
              <span class="tag">${esc(jText)}</span>
              <span class="spacer"></span>
              <span class="ddonCostGem">${a.cost}</span>
              <button type="button" data-del-ab="${esc(id)}" style="padding:0 5px;font-size:11px;line-height:1.4" title="卸下">×</button>
            </div>
            ${a.descZh ? `<div class="cardSub ddonAbilityDesc">${esc(a.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      return `
        <div class="ddonSkillsLayout">
          <div class="ddonSkillsLeft">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap">
              <div class="ddonPanelLabel">自定義技能 主面板 <small>${mainCount}/4</small></div>
              <span class="spacer"></span>
              <button type="button" data-swap-skill-panels title="互換主面板與次面板" style="padding:2px 8px;font-size:11.5px">⇅ 互換</button>
              <a class="chip" href="${esc(buildHash(`/s/${serverKey}/skills`, { job: state.job }))}">⚡ 技能倍率表 →</a>
            </div>
            <div class="ddonSkillStack">${renderSkillPanelSlots(0, false)}</div>

            <div style="display:flex;align-items:center;gap:6px;margin:12px 0 6px;flex-wrap:wrap">
              <div class="ddonPanelLabel sub">自定義技能 次面板 <small>${subCount}/4</small></div>
            </div>
            <div class="ddonSkillStack">${renderSkillPanelSlots(4, true)}</div>
          </div>

          <div class="ddonSkillsRight">
            <div class="ddonCostHeader">
              <div class="costBarWrap" style="flex:1">
                <div class="costBarFill${overCap ? " over" : ""}" style="width:${pct}%"></div>
                <span class="costBarText">${totals.totalCost} / ${state.costCap}${overCap ? "（超出上限）" : ""}</span>
              </div>
              <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
                上限
                <input type="number" id="bCostCap" min="20" max="99" value="${state.costCap}" style="width:52px;padding:2px 6px;font-size:12px">
              </label>
              <button type="button" class="primary" id="bAddAbilityBtn" style="padding:4px 10px;font-size:12px">+ 挑選能力</button>
            </div>
            <div class="ddonAbilityMatrix">${abilitySlotsHtml}</div>
            ${totals.bonusAbilities.length ? `
              <div class="ddonBonusAbilityBox">
                <div class="inspectSectionCap" style="margin-bottom:6px">🔵 裝備 / 徽章石附帶能力（不計 Cost · 共 ${totals.bonusAbilities.length} 條）</div>
                <div class="ddonBonusAbilityGrid">
                  ${totals.bonusAbilities.map((b) => {
                    const ab = builder.abilityById.get(b.id);
                    const lbl = ab ? (ab.zh || ab.ja || ab.en) : `能力 #${b.id}`;
                    return `
                      <div class="ddonAbilityCell filled bonus" title="${esc(ab?.descZh || "")}">
                        <div class="ddonAbilityHead">
                          <span class="gemIcon blue"></span>
                          <b>${esc(lbl)} LV.${b.lv}</b>
                          <span class="spacer"></span>
                          <span class="cardSub">${esc(b.source)}</span>
                        </div>
                        ${ab?.descZh ? `<div class="cardSub ddonAbilityDesc">${esc(ab.descZh)}</div>` : ""}
                      </div>`;
                  }).join("")}
                </div>
              </div>` : ""}
          </div>
        </div>`;
    };

    const renderSourcesTab = () => {
      const sourceRows = [];
      for (const { slotLabel, item, tier, isCustom, plus } of totals.usedGearList) {
        const disp = slotItemDisplay(item, tier);
        if (isCustom) {
          sourceRows.push(`
            <div class="builderSourceRow">
              ${equipIconHtml(item, 24)}
              <span class="tag">${esc(slotLabel)}</span>
              <span class="tag accent">自訂</span>
              <b>${esc(disp.label)}</b>
              <span class="cardSub">自訂 / 私服裝備（手動錄入）</span>
            </div>`);
          continue;
        }
        const tags = itemSourcesSummary(tier.id);
        const baseTags = tags.length ? tags : itemSourcesSummary(item.id);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
        const craftHref = craftSet.has(tier.id)
          ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "craft" })
          : gradeSet.has(tier.id)
            ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "gradeup" })
            : "";
        sourceRows.push(`
          <div class="builderSourceRow">
            ${equipIconHtml(item, 24)}
            <span class="tag">${esc(slotLabel)}</span>
            <a href="${esc(equipmentHash(serverKey, item, tier.id))}"><b>${esc(disp.label)}${plus > 0 ? `+${plus}` : ""}</b></a>
            <span class="cardSub">${baseTags.length ? baseTags.join(" / ") : "查看图鉴"}</span>
            <span class="spacer"></span>
            ${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }
      for (const [cid, count] of totals.usedCrestCounts.entries()) {
        const c = builder.crestById.get(cid);
        const label = c ? (c.zh || c.ja || c.en || cid) : itemDisplay(meta, craft, cid).label;
        const tags = itemSourcesSummary(cid);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: label, open: cid });
        sourceRows.push(`
          <div class="builderSourceRow">
            <span class="crestDot sm" style="background:${c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "#7fb2ff"}"></span>
            <span class="tag accent">紋章 ×${count}</span>
            <a href="${esc(matHref)}"><b>${esc(label)}</b></a>
            <span class="cardSub">${tags.length ? tags.join(" / ") : "查看来源"}</span>
            <span class="spacer"></span>
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }

      return `
        <div class="ddonSubPane">
          <h3>本套配裝 · ${esc(srvInfo.label)} 獲取與配方總覽（${sourceRows.length} 項）</h3>
          <div class="builderSourceList" style="max-height:none">
            ${sourceRows.length ? sourceRows.join("") : `<div class="empty">請先在「狀態·裝備」頁簽選擇裝備或紋章，這裡將自動匯總本服獲取途徑與製作配方</div>`}
          </div>
        </div>`;
    };

    const renderGalleryTab = () => {
      const items = Array.isArray(galleryItems) ? galleryItems : [];
      const term = foldText(galleryQuery.trim(), meta.charMap);
      const filtered = items
        .filter((it) => {
          if (galleryJobFilter !== "all" && it.j !== galleryJobFilter) return false;
          if (galleryMineOnly && !getPublishedToken(serverKey, it.id)) return false;
          if (term) {
            const hay = foldText(`${it.n || ""} ${it.a || ""} ${it.m || ""} ${it.d || ""} ${jobLabels[it.j] || it.j}`, meta.charMap);
            if (!hay.includes(term)) return false;
          }
          return true;
        })
        .sort((a, b) => gallerySort === "ir"
          ? (Number(b.ir || 0) - Number(a.ir || 0))
          : gallerySort === "views"
            ? (Number(b.v || 0) - Number(a.v || 0) || Number(b.u || 0) - Number(a.u || 0))
            : (Number(b.u || 0) - Number(a.u || 0)));

      const cardsHtml = filtered.map((it) => {
        const isMine = Boolean(getPublishedToken(serverKey, it.id));
        const href = buildHash(`/s/${serverKey}/builder`, { pub: it.id });
        return `
          <div class="ddonGalleryCard${isMine ? " mine" : ""}">
            <div class="ddonGalleryHead">
              <span class="ddonJobBadge">${jobIconHtml(it.j)} ${esc(jobLabels[it.j] || it.j)}</span>
              <span class="ddonIrReadout" style="font-size:12px">IR. <b>${Number(it.ir || 0) || "—"}</b></span>
              ${isMine ? `<span class="tag ok" style="font-size:10.5px">我的发布</span>` : ""}
              <span class="spacer"></span>
              <span class="cardSub" style="font-size:11px">${esc(formatPubTime(it.u || it.t))}</span>
            </div>
            <div class="ddonGalleryTitle">${esc(it.n || "未命名方案")}</div>
            <div class="ddonGalleryMeta">
              <span>作者：<b>${esc(it.a || "匿名")}</b></span>
              ${it.m ? `<span>主武：${esc(it.m)}</span>` : ""}
            </div>
            <div class="ddonGalleryStats">
              <span class="tag">${Number(it.g || 0)} 件装备</span>
              <span class="tag">${Number(it.sk || 0)} 技能</span>
              <span class="tag">${Number(it.ab || 0)} 能力</span>
              <span class="tag" title="累计查看次数">👁️ ${Number(it.v || 0)}</span>
            </div>
            ${it.d ? `<div class="ddonGalleryNote">${esc(it.d)}</div>` : ""}
            <div class="ddonGalleryActions">
              <a class="chip" href="${esc(href)}" data-gal-load="${esc(it.id)}">👀 载入查看</a>
              <button type="button" class="chip" data-gal-copy="${esc(it.id)}">🔗 复制链接</button>
              ${isMine ? `<button type="button" class="chip" data-gal-key="${esc(it.id)}">🔑 密钥</button>` : ""}
              ${isMine ? `<button type="button" class="chip" data-gal-del="${esc(it.id)}" data-gal-name="${esc(it.n || it.id)}" style="color:var(--err)">🗑️ 下架</button>` : ""}
            </div>
          </div>`;
      }).join("");

      return `
        <div class="ddonSubPane">
          <div class="ddonGalleryBar">
            <select id="bGalJob" aria-label="筛选职业">
              <option value="all" ${galleryJobFilter === "all" ? "selected" : ""}>全部职业</option>
              ${JOB_ORDER.map((jk) => `<option value="${esc(jk)}" ${galleryJobFilter === jk ? "selected" : ""}>${esc(jobLabels[jk] || jk)}</option>`).join("")}
            </select>
            <input class="searchInput" id="bGalQ" value="${esc(galleryQuery)}" placeholder="搜索方案标题 / 作者 / 主武 / 玩法说明" style="max-width:260px">
            <select id="bGalSort" aria-label="排序方式">
              <option value="time" ${gallerySort === "time" ? "selected" : ""}>最新更新</option>
              <option value="views" ${gallerySort === "views" ? "selected" : ""}>浏览最多</option>
              <option value="ir" ${gallerySort === "ir" ? "selected" : ""}>平均 IR 降序</option>
            </select>
            <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
              <input type="checkbox" id="bGalMine" ${galleryMineOnly ? "checked" : ""}>
              仅看我的发布
            </label>
            <span class="spacer"></span>
            <button type="button" id="bGalRefresh">🔄 刷新</button>
            <button type="button" class="primary" id="bGalPublish">☁️ 发布当前配装</button>
          </div>
          <div class="cardSub" style="margin:6px 0 10px">
            ${esc(srvInfo.label)} 配装广场 · 共 <b>${filtered.length}</b>${filtered.length !== items.length ? ` / ${items.length}` : ""} 套线上方案（每套方案受原作者密钥保护，他人仅可查看或另存副本）
          </div>
          ${galleryLoading
            ? `<div class="empty">正在加载线上配装广场…</div>`
            : galleryError
              ? `<div class="empty">${esc(galleryError)}</div>`
              : filtered.length
                ? `<div class="ddonGalleryGrid">${cardsHtml}</div>`
                : `<div class="empty">暂无符合条件的线上配装。点击右上「☁️ 发布当前配装」成为第一个分享者！</div>`}
        </div>`;
    };

    const activePubToken = activePublished ? getPublishedToken(activePublished.server, activePublished.id) : "";
    const pubBannerHtml = activePublished
      ? activePubToken
        ? `<div class="ddonPubBanner mine">
            <span>✅ 你发布的线上方案「<b>${esc(activePublished.meta?.n || state.name || activePublished.id)}</b>」· 👁️ ${Number(activePublished.meta?.v || 0)} 次查看（仅你凭密钥可更新或下架）</span>
            <span class="spacer"></span>
            <button type="button" data-pub-update>☁️ 同步更新</button>
            <button type="button" data-pub-copy>🔗 复制链接</button>
            <button type="button" data-pub-key>🔑 查看密钥</button>
            <button type="button" data-pub-del style="color:var(--err)">🗑️ 下架</button>
          </div>`
        : `<div class="ddonPubBanner readonly">
            <span>🔒 线上只读方案「<b>${esc(activePublished.meta?.n || state.name || activePublished.id)}</b>」· 作者：<b>${esc(activePublished.meta?.a || "匿名")}</b> · 👁️ ${Number(activePublished.meta?.v || 0)} 次查看（可自由试改或另存为自己的新方案，无法修改原发布）</span>
            <span class="spacer"></span>
            <button type="button" data-pub-copy>🔗 复制链接</button>
            <button type="button" data-pub-claim>🔑 我是作者</button>
            <button type="button" data-pub-detach title="脱离线上引用并作为草稿编辑">× 脱离</button>
          </div>`
      : "";

    const equippedSkills = state.skills.slice(0, 8).filter(Boolean).length;
    const sourceItemCount = totals.usedGearList.length + totals.usedCrestCounts.size;
    const savedBuilds = loadSavedBuilds();

    root.innerHTML = `
      <div class="wrap">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 角色配装器</div>
          <span class="tag accent">遊戲介面佈局 · 14 槽紙娃娃 · 短鏈分享 · 線上廣場</span>
          <span class="spacer"></span>
          <button type="button" class="primary" id="bShareBtn">🔗 复制分享链接</button>
          <button type="button" id="bPublishBtn">☁️ 发布到广场</button>
          <button type="button" id="bSaveBtn">💾 保存方案</button>
          <select id="bLoadSel" style="padding:4px 8px;font-size:12px;max-width:210px">
            ${savedOptions(savedBuilds)}
          </select>
          <button type="button" id="bRenameBtn" style="padding:4px 8px;font-size:12px" title="修改当前方案名称">✏️ 改名</button>
          <button type="button" id="bDelSavedBtn" style="padding:4px 8px;font-size:12px" ${savedBuilds.length ? "" : "hidden"}>删方案</button>
          <button type="button" id="bResetBtn" style="padding:4px 9px;font-size:12px">清空</button>
        </div>

        <div class="pills" id="bJobs" style="margin-top:10px">
          ${JOB_ORDER.map((jk) => `
            <button type="button" class="pill iconLabel ${jk === state.job ? "on" : ""}" data-b-job="${esc(jk)}">
              ${jobIconHtml(jk)}${esc(jobLabels[jk] || jk)}
            </button>`).join("")}
        </div>

        ${pubBannerHtml}

        <div class="ddonSheet">
          <div class="ddonTabs" id="bMainTabs" role="tablist">
            <button type="button" class="ddonTab ${mainTab === "equip" ? "on" : ""}" data-mtab="equip">狀態·裝備</button>
            <button type="button" class="ddonTab ${mainTab === "resist" ? "on" : ""}" data-mtab="resist">抗性和特性</button>
            <button type="button" class="ddonTab ${mainTab === "skills" ? "on" : ""}" data-mtab="skills">技能·能力 <small>${equippedSkills}/8 技 · ${state.abilities.length}/10 · ${totals.totalCost}/${state.costCap}</small></button>
            <button type="button" class="ddonTab ${mainTab === "sources" ? "on" : ""}" data-mtab="sources">獲取與配方 <small>${sourceItemCount}</small></button>
            <button type="button" class="ddonTab ${mainTab === "gallery" ? "on" : ""}" data-mtab="gallery">🌐 配裝廣場${Array.isArray(galleryItems) ? ` <small>${galleryItems.length}</small>` : ""}</button>
          </div>

          <div class="ddonSheetBody" id="bSheetBody">
            ${mainTab === "equip"
              ? renderEquipTab()
              : mainTab === "resist"
                ? renderResistTab()
                : mainTab === "skills"
                  ? renderSkillsTab()
                  : mainTab === "sources"
                    ? renderSourcesTab()
                    : renderGalleryTab()}
          </div>
        </div>
      </div>
    `;

    // Bind top toolbar & tabs
    root.querySelector("#bJobs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-b-job]");
      if (btn) switchJob(btn.dataset.bJob);
    });
    root.querySelector("#bMainTabs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-mtab]");
      if (!btn) return;
      mainTab = btn.dataset.mtab;
      if (mainTab === "gallery" && galleryItems === null) {
        fetchGalleryList(false);
        return;
      }
      render();
    });
    root.querySelector("#bPublishBtn")?.addEventListener("click", () => openPublishModal(false));
    root.querySelector("[data-pub-update]")?.addEventListener("click", () => openPublishModal(true));
    root.querySelector("[data-pub-copy]")?.addEventListener("click", () => {
      if (activePublished) copyTextWithPrompt(buildPublicUrl(activePublished.id), "已复制线上广场链接", "复制以下广场分享链接：");
    });
    root.querySelector("[data-pub-key]")?.addEventListener("click", () => {
      if (!activePublished) return;
      const tok = getPublishedToken(activePublished.server, activePublished.id);
      if (tok) openTokenRevealModal("🔑 作者管理密钥", activePublished.id, tok, false);
    });
    root.querySelector("[data-pub-claim]")?.addEventListener("click", () => {
      if (activePublished) openClaimTokenModal(activePublished.id);
    });
    root.querySelector("[data-pub-del]")?.addEventListener("click", () => {
      if (activePublished) unpublishBuild(activePublished.id, activePublished.meta?.n || state.name || activePublished.id);
    });
    root.querySelector("[data-pub-detach]")?.addEventListener("click", () => {
      activePublished = null;
      history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`));
      toast("已脱离线上方案引用，现在是本地草稿");
      render();
    });
    root.querySelector("#bShareBtn")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const code = await encodeBuildCompressed(state);
        let shareHash = buildHash(`/s/${serverKey}/builder`, { b: code });
        let isShort = false;
        try {
          const res = await fetch("/api/build", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code, server: serverKey }),
            signal: AbortSignal.timeout(4000),
          });
          if (res.ok) {
            const payload = await res.json();
            if (payload?.ok && typeof payload.id === "string" && payload.id) {
              shareHash = buildHash(`/s/${serverKey}/builder`, { id: payload.id });
              isShort = true;
            }
          }
        } catch {
          // Worker KV not bound or offline: seamlessly fall back to compact compressed URL
        }
        const url = `${location.origin}${location.pathname}${shareHash}`;
        try {
          await navigator.clipboard.writeText(url);
          toast(isShort
            ? `配装短链接已复制到剪贴板（${url.length} 字符）`
            : `压缩分享链接已复制到剪贴板（${url.length} 字符）`);
        } catch {
          window.prompt(isShort ? "复制以下配装短链接：" : "复制以下压缩分享链接：", url);
        }
        history.replaceState(null, "", shareHash);
      } finally {
        btn.disabled = false;
      }
    });
    async function renameCurrentBuild() {
      const prevName = state.name || "";
      const defName = prevName || `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const raw = window.prompt("修改当前方案名称：", defName);
      if (raw === null) return;
      const nextName = raw.trim().slice(0, 40);
      if (!nextName || nextName === prevName) return;
      if (activeLocalBuild && activeLocalBuild.name === prevName) {
        const current = activeLocalBuild;
        const renamed = {
          ...current,
          name: nextName,
          updatedAt: Date.now(),
          data: { ...current.data, name: nextName },
        };
        if (!await persistSavedBuild("重命名", current, renamed) || !root.isConnected) return;
        activeLocalBuild = renamed;
        state.name = nextName;
        toast(`已重命名为「${nextName}」`);
      } else {
        activeLocalBuild = null;
        state.name = nextName;
        toast(`已设置方案名「${nextName}」（点击「保存方案」即可存至本地）`);
      }
      render();
    }

    root.querySelector("#bRenameBtn")?.addEventListener("click", renameCurrentBuild);
    root.querySelector("#bSaveBtn")?.addEventListener("click", async () => {
      let list;
      try {
        list = readSavedBuilds();
      } catch (error) {
        showStorageError("保存", error);
        return;
      }
      const defName = state.name || `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const name = window.prompt("给当前配装方案起个名字：", defName);
      if (!name || !name.trim()) return;
      const trimmed = name.trim().slice(0, 40);
      const current = activeLocalBuild?.name === trimmed ? activeLocalBuild : list.find((b) => b.name === trimmed);
      if (current && current !== activeLocalBuild && !window.confirm(`用当前配装覆盖「${trimmed}」？`)) return;
      const snap = decodeBuild(encodeBuild({ ...state, name: trimmed }));
      const entry = { name: trimmed, updatedAt: Date.now(), data: snap };
      if (!await persistSavedBuild("保存", current, entry) || !root.isConnected) return;
      activeLocalBuild = entry;
      state.name = trimmed;
      toast(`已保存方案「${trimmed}」`);
      render();
    });
    root.querySelector("#bLoadSel")?.addEventListener("change", (ev) => {
      const name = ev.target.value;
      if (!name) return;
      let entry;
      try {
        entry = readSavedBuilds().find((b) => b.name === name);
      } catch (error) {
        showStorageError("读取", error);
        return;
      }
      if (!entry) {
        toast(`方案「${name}」已不存在，请重新选择`, true);
        refreshSavedBuildControls();
        return;
      }
      const loaded = decodeBuild(encodeBuild(entry.data));
      if (!loaded) return;
      Object.assign(state, loaded);
      state.name = entry.name;
      activeLocalBuild = entry;
      activePublished = null;
      jobDrafts.clear();
      toast(`已读取方案「${entry.name}」`);
      render();
    });
    root.querySelector("#bDelSavedBtn")?.addEventListener("click", async () => {
      let list;
      try {
        list = readSavedBuilds();
      } catch (error) {
        showStorageError("删除", error);
        return;
      }
      if (!list.length) {
        refreshSavedBuildControls();
        return;
      }
      const curIdx = activeLocalBuild ? list.findIndex((b) => b.name === activeLocalBuild.name) : -1;
      const names = list.map((b, i) => `${i + 1}. ${b.name}${i === curIdx ? "（当前）" : ""}`).join("\n");
      const raw = window.prompt(`输入要删除的方案编号（1~${list.length}）：\n${names}`, curIdx >= 0 ? String(curIdx + 1) : "");
      const idx = Number(raw) - 1;
      if (!Number.isInteger(idx) || !list[idx]) return;
      const removed = list[idx];
      if (!await persistSavedBuild("删除", removed, null) || !root.isConnected) return;
      if (activeLocalBuild?.name === removed.name) {
        activeLocalBuild = null;
        if (state.name === removed.name) state.name = "";
      }
      toast(`已删除方案「${removed.name}」`);
      render();
    });
    root.querySelector("#bResetBtn")?.addEventListener("click", () => {
      state.gear = {};
      state.skills = [];
      state.abilities = [];
      state.emblem = emptyEmblemState();
      state.name = "";
      activeLocalBuild = null;
      jobDrafts.delete(state.job);
      toast("已清空当前配装");
      render();
    });

    // Sheet body delegated events
    const bodyEl = root.querySelector("#bSheetBody");
    bodyEl?.addEventListener("click", (ev) => {
      const gotoTab = ev.target.closest("[data-goto-tab]");
      if (gotoTab) {
        mainTab = gotoTab.dataset.gotoTab;
        render();
        return;
      }
      const dollBtn = ev.target.closest("[data-doll-slot]");
      if (dollBtn) {
        const key = dollBtn.dataset.dollSlot;
        selectedSlot = key;
        if (dollBtn.dataset.empty === "1") {
          const def = SLOT_BY_KEY.get(key);
          if (def) openGearPicker(def);
        } else {
          render();
        }
        return;
      }
      const clearBtn = ev.target.closest("[data-clear-gear]");
      if (clearBtn) {
        delete state.gear[clearBtn.dataset.clearGear];
        render();
        return;
      }
      const delCrest = ev.target.closest("[data-del-crest]");
      if (delCrest) {
        const g = state.gear[delCrest.dataset.delCrest];
        if (g?.crests) g.crests[Number(delCrest.dataset.crestIdx)] = "";
        render();
        return;
      }
      const fillCrest = ev.target.closest("[data-fill-crest]");
      if (fillCrest) {
        const key = fillCrest.dataset.fillCrest;
        const cid = fillCrest.dataset.crestId;
        const eq = resolveSlot(key);
        if (eq && state.gear[key]) {
          state.gear[key].crests = eq.crests.map((x) => x || cid);
          render();
        }
        return;
      }
      const openCrest = ev.target.closest("[data-open-crest]");
      if (openCrest) {
        openCrestPicker(openCrest.dataset.openCrest, Number(openCrest.dataset.crestIdx));
        return;
      }
      const openEmGem = ev.target.closest("[data-open-emgem]");
      if (openEmGem) {
        openEmblemGemPicker(Number(openEmGem.dataset.openEmgem));
        return;
      }
      const delEmGem = ev.target.closest("[data-del-emgem]");
      if (delEmGem) {
        state.emblem.gems[Number(delEmGem.dataset.delEmgem)] = null;
        render();
        return;
      }
      if (ev.target.closest("[data-clear-emblem]")) {
        state.emblem = emptyEmblemState();
        render();
        return;
      }
      const openRoll = ev.target.closest("[data-open-roll]");
      if (openRoll) {
        openSlotRollPicker(openRoll.dataset.openRoll, Number(openRoll.dataset.rollIdx));
        return;
      }
      const delRoll = ev.target.closest("[data-del-roll]");
      if (delRoll) {
        const g = state.gear[delRoll.dataset.delRoll];
        if (g?.rolls) g.rolls.splice(Number(delRoll.dataset.rollIdx), 1);
        render();
        return;
      }
      const openSlotAb = ev.target.closest("[data-open-slotab]");
      if (openSlotAb) {
        openSlotBonusAbilityPicker(openSlotAb.dataset.openSlotab, Number(openSlotAb.dataset.slotabIdx));
        return;
      }
      const delSlotAb = ev.target.closest("[data-del-slotab]");
      if (delSlotAb) {
        const g = state.gear[delSlotAb.dataset.delSlotab];
        if (g?.bonuses) g.bonuses.splice(Number(delSlotAb.dataset.slotabIdx), 1);
        render();
        return;
      }
      if (ev.target.closest("[data-rename-build]")) {
        renameCurrentBuild();
        return;
      }
      const editCustom = ev.target.closest("[data-edit-custom]");
      if (editCustom) {
        const key = editCustom.dataset.editCustom;
        const def = SLOT_BY_KEY.get(key);
        const curGear = state.gear[key];
        if (def && curGear?.id === CUSTOM_GEAR_ID) openCustomGearEditor(def, curGear);
        return;
      }
      const openGear = ev.target.closest("[data-open-gear]");
      if (openGear) {
        const def = SLOT_BY_KEY.get(openGear.dataset.openGear);
        if (def) openGearPicker(def);
        return;
      }
      if (ev.target.closest("[data-swap-skill-panels]")) {
        const padded = Array.from({ length: 8 }, (_, i) => state.skills[i] || "");
        state.skills = [...padded.slice(4, 8), ...padded.slice(0, 4)];
        toast("已互換自定義技能主面板與次面板");
        render();
        return;
      }
      const delSk = ev.target.closest("[data-del-skill]");
      if (delSk) {
        const idx = Number(delSk.dataset.delSkill);
        const next = Array.from({ length: 8 }, (_, i) => state.skills[i] || "");
        if (idx >= 0 && idx < 8) next[idx] = "";
        state.skills = next;
        render();
        return;
      }
      const openSk = ev.target.closest("[data-open-skill]");
      if (openSk) {
        openSkillPicker(Number(openSk.dataset.openSkill));
        return;
      }
      const delAb = ev.target.closest("[data-del-ab]");
      if (delAb) {
        state.abilities = state.abilities.filter((id) => id !== delAb.dataset.delAb);
        render();
        return;
      }
      if (ev.target.closest("#bGalRefresh")) {
        fetchGalleryList(true);
        return;
      }
      if (ev.target.closest("#bGalPublish")) {
        openPublishModal(false);
        return;
      }
      const galCopy = ev.target.closest("[data-gal-copy]");
      if (galCopy) {
        copyTextWithPrompt(buildPublicUrl(galCopy.dataset.galCopy), "已复制广场分享链接", "复制以下广场分享链接：");
        return;
      }
      const galKey = ev.target.closest("[data-gal-key]");
      if (galKey) {
        const id = galKey.dataset.galKey;
        const tok = getPublishedToken(serverKey, id);
        if (tok) openTokenRevealModal("🔑 作者管理密钥", id, tok, false);
        return;
      }
      const galDel = ev.target.closest("[data-gal-del]");
      if (galDel) {
        unpublishBuild(galDel.dataset.galDel, galDel.dataset.galName);
        return;
      }
      if (ev.target.closest("#bAddAbilityBtn, [data-add-ab]")) {
        openAbilityPicker();
      }
    });

    bodyEl?.addEventListener("dblclick", (ev) => {
      const dollBtn = ev.target.closest("[data-doll-slot]");
      if (!dollBtn || dollBtn.dataset.empty === "1") return;
      const def = SLOT_BY_KEY.get(dollBtn.dataset.dollSlot);
      if (def) openGearPicker(def);
    });

    bodyEl?.addEventListener("change", (ev) => {
      const tierSel = ev.target.closest("[data-change-tier]");
      if (tierSel) {
        const g = state.gear[tierSel.dataset.changeTier];
        if (!g) return;
        g.tierId = tierSel.value;
        render();
        return;
      }
      const plusSel = ev.target.closest("[data-change-plus]");
      if (plusSel) {
        const key = plusSel.dataset.changePlus;
        const g = state.gear[key];
        if (!g) return;
        g.plus = clampInt(plusSel.value, 0, 3, 0);
        const eqAfter = resolveSlot(key);
        if (eqAfter && Array.isArray(g.crests) && g.crests.length > eqAfter.crestCount) {
          g.crests = g.crests.slice(0, eqAfter.crestCount);
        }
        render();
        return;
      }
      const emStatInp = ev.target.closest("[data-em-stat]");
      if (emStatInp) {
        const k = emStatInp.dataset.emStat;
        const val = Number(emStatInp.value);
        if (Number.isFinite(val) && val !== 0) {
          state.emblem.stats[k] = Math.max(-99, Math.min(999, Math.round(val)));
        } else {
          delete state.emblem.stats[k];
        }
        render();
        return;
      }
      if (ev.target.id === "bGalJob") {
        galleryJobFilter = ev.target.value;
        render();
        return;
      }
      if (ev.target.id === "bGalSort") {
        gallerySort = ev.target.value;
        render();
        return;
      }
      if (ev.target.id === "bGalMine") {
        galleryMineOnly = Boolean(ev.target.checked);
        render();
        return;
      }
      if (ev.target.id === "bCostCap") {
        const val = Number(ev.target.value);
        if (Number.isFinite(val)) {
          state.costCap = Math.max(20, Math.min(99, Math.round(val)));
          render();
        }
      }
    });

    bodyEl?.addEventListener("input", (ev) => {
      if (ev.target.id === "bGalQ") {
        galleryQuery = ev.target.value;
        const prevPos = ev.target.selectionStart;
        render();
        const inp = root.querySelector("#bGalQ");
        if (inp) {
          inp.focus({ preventScroll: true });
          try { inp.setSelectionRange(prevPos, prevPos); } catch {}
        }
        return;
      }
      const emStatInp = ev.target.closest("[data-em-stat]");
      if (emStatInp) {
        const k = emStatInp.dataset.emStat;
        const val = Number(emStatInp.value);
        if (Number.isFinite(val) && val !== 0) {
          state.emblem.stats[k] = Math.max(-99, Math.min(999, Math.round(val)));
        } else {
          delete state.emblem.stats[k];
        }
      }
    });

    const nextEmGrid = root.querySelector(".emblemStatGrid");
    if (nextEmGrid && prevEmGridScroll > 0) nextEmGrid.scrollTop = prevEmGridScroll;
    if (activeEmKey) {
      const targetInp = root.querySelector(`[data-em-stat="${activeEmKey}"]`);
      if (targetInp) targetInp.focus({ preventScroll: true });
    }
    if (prevScrollY > 0 || window.scrollY !== prevScrollY) {
      window.scrollTo({ top: prevScrollY, behavior: "instant" });
    }
  }

  render();

  const onStorage = (ev) => {
    if (ev.key === STORAGE_KEY || ev.key === null) refreshSavedBuildControls();
  };
  window.addEventListener("storage", onStorage);
  const routeObserver = new MutationObserver(() => {
    if (root.isConnected) return;
    window.removeEventListener("storage", onStorage);
    routeObserver.disconnect();
  });
  if (root.parentNode) routeObserver.observe(root.parentNode, { childList: true });
}
