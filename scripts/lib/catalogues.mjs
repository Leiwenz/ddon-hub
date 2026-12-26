import { CREST_EFFECT_LABELS } from "../../web/js/crest-effects.js";
import { ARROWGENE_SKILL_DATA, LEGACY_BASE, LEGACY_BOARD_URL, MAP_BASE, REFERENCE_ARCHIVE, REVIVAL_BASE, parseCsvObjects } from "./sources.mjs";
import { textKey } from "./translations.mjs";

const SLOT_LABELS = {
  main: "主武器", sub: "副武器", head: "头部", body: "胴体", arms: "腕部", legs: "脚部",
  underwear: "内衣", legwear: "内裤", overwear: "外衣", mantle: "披风",
  accessory: "饰品", jewelry: "首饰", costume: "时装",
};
const CAT_LABELS = {
  ...SLOT_LABELS, sword: "单手剑", shield: "盾牌", dagger: "匕首", bow: "弓", staff: "法杖",
  archistaff: "大杖", greatsword: "双手剑", magic_bow: "魔弓", alchemic_bow: "炼金弓",
  greatshield: "大盾", rod: "法棒", gauntlet: "炼金护手", lance: "灵枪",
  magic_sword: "魔剑", longsword: "长剑", warhammer: "战锤",
};
const REFERENCE_SLOTS = {
  weapon_main: "main", weapon_off: "sub", armor_helm: "head", armor_body: "body",
  armor_arm: "arms", armor_leg: "legs", wear_body: "underwear", wear_leg: "legwear",
  overwear: "overwear", mantle: "mantle", accessory: "mantle", lantern: "accessory",
  jewelry: "jewelry", costume: "costume",
};
const LEGACY_SLOTS = {
  "Main Weapon": "main", "Sub Weapon": "sub", Head: "head", Body: "body", Arms: "arms",
  Legs: "legs", Underwear: "underwear", "Leg Wear": "legwear", Overwear: "overwear",
  Mantle: "mantle", Accessory: "accessory", Jewelry: "jewelry", Costume: "costume",
};
const WEAPON_KEYS = {
  magick_bow: "magic_bow", alchemic_bow: "alchemic_bow",
  magick_gauntlet: "gauntlet", spirit_lance: "lance", magick_sword: "magic_sword",
};
// Upstream ddon-reference weapon_type enum is mis-mapped for 9 job/slot pairs (1,721 weapons).
const JOB_SLOT_WEAPON_CAT = {
  "fighter:main": "sword",
  "fighter:sub": "shield",
  "seeker:main": "dagger",
  "hunter:main": "bow",
  "priest:main": "staff",
  "shield_sage:main": "greatshield",
  "shield_sage:sub": "rod",
  "sorcerer:main": "archistaff",
  "warrior:main": "greatsword",
  "element_archer:main": "magic_bow",
  "alchemist:main": "gauntlet",
  "spirit_lancer:main": "lance",
  "high_scepter:main": "magic_sword",
};
function weaponCategoryFor(kind, jobs, slot, fallback) {
  if (kind === "weapon" && Array.isArray(jobs) && jobs.length === 1) {
    return JOB_SLOT_WEAPON_CAT[`${jobs[0]}:${slot}`] || fallback;
  }
  return fallback;
}
const PARAM_NAMES = {
  BLOW_POWER_SLASHING: "吹飞力（斩击）", BLOW_POWER_BBLUNT: "吹飞力（打击）",
  BLOW_POWER_S: "吹飞力（斩击）", BLOW_POWER_B: "吹飞力（打击）",
  KNOCKOUT_POWER: "气绝力", ENDURANCE: "耐久力", HEALING_POWER: "治疗量",
  MAX_HEALTH: "最大生命值", MAX_STAMINA: "最大耐力", GUARD_POWER: "格挡力",
  MAX_LOADED_ARROWS: "最大装填箭数", MAX_FORCE_STOCK: "最大蓄力储量",
  BLOCKING_STAMINA_REDUCTION: "格挡耐力消耗减免", MAGMA_RESIST: "岩浆耐性",
  FIRE_RESIST: "火属性耐性", ICE_RESIST: "冰属性耐性", THUNDER_RESIST: "雷属性耐性",
  HOLY_RESIST: "圣属性耐性", DARK_RESIST: "暗属性耐性",
};
const AILMENTS = {
  POISON: "中毒", SLEEP: "睡眠", PETRIFICATION: "石化", TORPOR: "减速", ITEM_SEAL: "道具封印",
  SKILL_STIFLING: "技能封印", GOLDEN: "黄金化", KNOCKOUT: "气绝", CURSE: "诅咒", BLIND: "失明",
  FROZEN_SOLID: "冻结", CATCHING_FIRE: "燃烧", SHOCK: "触电", HOLY_DRAIN: "圣吸",
  DRENCHING: "浸水", TARRING: "油污", CORRUPTION: "侵蚀", FRAIL: "衰弱",
  PHYS_ATK_DOWN: "物攻降低", MAG_ATK_DOWN: "魔攻降低", PHYS_DEF_DOWN: "物防降低",
  MAG_DEF_DOWN: "魔防降低", FIRE_RES_DOWN: "火属性耐性降低", ICE_RES_DOWN: "冰属性耐性降低",
  THUNDER_RES_DOWN: "雷属性耐性降低", HOLY_RES_DOWN: "圣属性耐性降低", DARK_RES_DOWN: "暗属性耐性降低",
};
const ENEMY_TYPES = {
  WARREADY: "战甲", DEMON: "魔族", OGRE: "鬼人", SPIRIT: "灵体", HUMAN: "人类", DRAGON: "龙族",
  GIANT: "巨人", SKELETON: "骸骨", DEMIHUMAN: "亚人", CORRUPTED: "侵蚀", WINGED: "有翼",
  GOLEM: "造魔", ALCHEMY: "炼金", UNDEAD: "不死", BEAST: "兽类",
};
const PARAM_LABELS = {
  ...PARAM_NAMES,
  ...Object.fromEntries(Object.entries(AILMENTS).flatMap(([key, label]) => [
    [`RESIST_${key}`, `${label}耐性`], [`INFLICT_${key}`, `${label}积蓄值`],
  ])),
  ...Object.fromEntries(Object.entries(ENEMY_TYPES).map(([key, label]) => [`${key}_SLAYER`, `${label}特攻`])),
};

function keyOf(value = "") {
  return value.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/ /g, "_").toLowerCase();
}

function tierFor(item) {
  const stats = item.stats;
  return {
    id: String(item.item_id), q: item.quality, ir: item.item_level, lv: item.level,
    atk: stats.attack ?? 0, matk: stats.magic_attack ?? 0,
    def: stats.defense ?? 0, mdef: stats.magic_defense ?? 0,
    w: item.weight, crest: item.crest_slots,
    params: item.params.map(({ name, value }) => [name, value]),
  };
}

function legacyStats(record) {
  const { attack, magicAttack, defense, magicDefense, weight } = record.attributes;
  return { ir: record.rank, atk: attack, matk: magicAttack, def: defense, mdef: magicDefense, w: weight };
}

function legacyParams(record) {
  const aliases = { BLOW_POWER_S: "BLOW_POWER_SLASHING", BLOW_POWER_B: "BLOW_POWER_BBLUNT" };
  return record.equipParams.map(({ KindTypeName, KindType, Parameter }) => [
    aliases[KindTypeName] || KindTypeName || String(KindType), Parameter,
  ]);
}

// Parameter order differs between sources. Compare as multisets, retaining
// duplicates and the source order whenever we store a Legacy override.
function parameterSignature(params) {
  return JSON.stringify(params.map(pair => JSON.stringify(pair)).sort());
}

export function buildEquipment(entries, legacy, craft, capturedAt, assetTree, jobLabels) {
  if (assetTree?.truncated || !Array.isArray(assetTree?.tree)) throw new Error("Incomplete map asset tree");
  const paths = new Set(assetTree.tree.map(({ path }) => path));
  const hasIcon = (id, size = "large") => Number.isSafeInteger(id) && id > 0 && id < 1000000 &&
    paths.has(`images/icons/${size}/ii${String(id).padStart(6, "0")}.png`);
  const jobIcons = Object.keys(jobLabels).map((key) => key.replace(/_/g, ""));
  if (jobIcons.some((key) => !paths.has(`images/icon-job_${key}.png`))) throw new Error("Missing game job icons");
  const rows = new Map();
  const peerByBase = new Map();
  for (const [file, item] of entries) {
    const [, directory, category] = file.split("/");
    const slot = directory === "items" && REFERENCE_SLOTS[category];
    if (!slot) continue;

    const id = String(item.item_id);
    const kind = slot === "main" || slot === "sub" ? "weapon" : "armor";
    const cat = keyOf(item.weapon_type) || slot;
    const legacyRows = legacy?.[id]?.instances || [];
    const base = legacyRows.find((row) => row.type === (kind === "weapon" ? "WeaponBase" : "ArmorBase"));
    const record = legacyRows.find((row) => ["Weapon", "Armor", "Jewelry"].includes(row.type));
    const info = base?.equipment;
    const tier = tierFor(item);
    if (!Object.keys(item.stats).length) tier.missingStats = true;
    // The archive's jewelry crest_slots values encode other data (e.g. 32 on item 8928).
    if (slot === "jewelry") tier.crest = record?.attributes.crestSlot ?? null;
    if (record) {
      const values = { ...legacyStats(record), q: record.attributes.qualityStars };
      const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) =>
        value != null && (tier[key] !== value || (tier.missingStats && ["atk", "matk", "def", "mdef"].includes(key)))));
      if (Array.isArray(record.equipParams)) {
        const params = legacyParams(record);
        if (parameterSignature(params) !== parameterSignature(tier.params)) changed.params = params;
      }
      if (Object.keys(changed).length) tier.legacy = changed;
    }
    const icon = [item.icon.icon_id, item.icon.color_id];
    const sameIcon = base?.icon.iconNo === icon[0] && base?.icon.iconColNo === icon[1];
    const jobs = item.jobs.map(keyOf);
    const row = {
      kind, slot, cat: weaponCategoryFor(kind, jobs, slot, WEAPON_KEYS[cat] || cat), jobs,
      genders: item.genders || [], sell: item.sell_price, bazaar: item.can_bazaar,
      ...(record?.price != null && record.price !== item.sell_price ? { legacySell: record.price } : {}),
      ele: sameIcon ? info.elementType ?? null : null,
      phys: kind === "weapon" && sameIcon ? (info.physicalType === "Blunt" ? "Strike" : info.physicalType) : undefined,
      icon, nameEn: item.name, tier,
    };
    rows.set(id, row);
    if (base && sameIcon) peerByBase.set(`${base.type}:${base.itemIndex}`, row);
  }

  for (const [id, item] of Object.entries(legacy || {})) {
    if (rows.has(id)) continue;
    const record = item.instances.find((row) => ["Weapon", "Armor", "Jewelry"].includes(row.type));
    if (!record) continue;
    const base = item.instances.find((row) => row.type === `${record.type}Base`);
    const peer = base && peerByBase.get(`${base.type}:${base.itemIndex}`);
    const info = base?.equipment || {};
    const slot = peer?.slot || LEGACY_SLOTS[info.slot] || (record.type === "Jewelry" ? "jewelry" : null);
    if (!slot) throw new Error(`Unknown Legacy equipment slot for item ${id}`);
    const icon = base?.icon || record.icon;
    const legacyKind = record.type === "Weapon" ? "weapon" : "armor";
    const legacyJobs = peer?.jobs || (record.type === "Jewelry" ? Object.keys(jobLabels) : []);
    rows.set(id, {
      kind: legacyKind, slot,
      cat: weaponCategoryFor(legacyKind, legacyJobs, slot, peer?.cat || WEAPON_KEYS[keyOf(info.category)] || keyOf(info.category) || slot),
      jobs: legacyJobs,
      genders: peer?.genders || (info.sex === "Both" || record.type === "Jewelry" ? ["Male", "Female"] : [info.sex].filter(Boolean)),
      sell: record.price, bazaar: null, ele: info.elementType ?? null,
      phys: record.type === "Weapon" ? (info.physicalType === "Blunt" ? "Strike" : info.physicalType) : undefined,
      icon: [icon.iconNo ?? 0, icon.iconColNo ?? 0], nameEn: item.itemName, legacyOnly: true,
      tier: {
        id, q: record.attributes.qualityStars ?? 0, lv: peer?.tier.lv ?? null,
        ...legacyStats(record), def: record.attributes.defense ?? 0, mdef: record.attributes.magicDefense ?? 0,
        crest: record.attributes.crestSlot ?? peer?.tier.crest ?? null,
        params: (record.equipParams || []).map((param) => [param.KindTypeName || String(param.KindType), param.Parameter]),
      },
    });
  }

  const groups = new Map();
  for (const [id, row] of rows) {
    const baseId = craft.starBase[id] || id;
    if (!groups.has(baseId)) groups.set(baseId, []);
    groups.get(baseId).push(row);
  }
  const items = [];
  for (const [id, group] of groups) {
    group.sort((a, b) => a.tier.q - b.tier.q || Number(a.tier.id) - Number(b.tier.id));
    const { tier, ...entry } = group[0];
    for (const row of group) {
      if (row.sell !== entry.sell) row.tier.sell = row.sell;
      const price = row.legacySell ?? row.sell;
      if (price !== (entry.legacySell ?? entry.sell)) row.tier.legacySell = price;
    }
    const iconId = entry.icon[0];
    items.push({
      id, ...entry, ...(hasIcon(iconId) ? { iconId, ...(hasIcon(iconId, "small") ? { smallIcon: true } : {}) } : {}),
      lv: tier.lv, ir: tier.ir, w: tier.w, crest: tier.crest, tiers: group.map((row) => row.tier),
    });
  }
  items.sort((a, b) => b.ir - a.ir || b.lv - a.lv || Number(a.id) - Number(b.id));
  return {
    capturedAt, source: { reference: REFERENCE_ARCHIVE, legacy: legacy ? `${LEGACY_BASE}items` : null, icons: assetTree.source },
    slotLabels: SLOT_LABELS, catLabels: CAT_LABELS, jobLabels, jobIcons, paramLabels: PARAM_LABELS, items,
  };
}

const TYPE_LABELS = { main: "主线任务", world: "世界任務", personal: "个人任务" };
const PERSONAL_GROUPS = {
  area_trials: "区域试炼", job: "职业任务", useful_for_adventure: "冒险实用", season_events: "季节活动",
};
const WORLD_AREAS_JA = [
  "ハイデル平原", "ブリア海岸", "ミスリウ森林", "ボルド鉱山", "ダウ渓谷", "ミスリウ森林深部",
  "ディナン深層林", "バートランド平原", "バートランド平原北部", "ザンドラ禁域", "ザンドラ東部",
  "亡都メルゴダ", "魔赤島", "エラン水林", "ファーラナ平原", "モロー樹林", "キンガル峡谷",
  "ラスニテ山麓", "フェルヤナ荒原", "メガドシス高地", "ウルテカ山岳",
];
const AREA_KEYS = [
  "HidellPlains", "BreyaCoast", "MysreeForest", "VoldenMines", "DoweValley", "MysreeGrove",
  "DeenanWoods", "BetlandPlains", "NorthernBetlandPlains", "ZandoraWastelands", "EasternZandora",
  "MergodaRuins", "BloodbaneIsle", "ElanWaterGrove", "FaranaPlains", "MorrowForest", "KingalCanyon",
  "RathniteFoothills", "FeryanaWilderness", "MegadosysPlateau", "UrtecaMountains",
];
// Board-to-area mapping follows the server's LightQuestId table. Stage numbers follow map_params.
const REVIVAL_BOARDS = {
  WhiteDragonTemple: [1, 200, "白龍神殿雷澤"], GrittenFort: [8, 400, "格里頓要塞"],
  Tel: [1, 100, "特爾"], Rotes: [2, 103, "洛特斯"], Kinoza: [4, 100, "基諾扎"],
  Jingen: [5, 100, "精靈"], Lynwood: [3, 100, "林伍徳"], HobolicCave: [4, 510, "霍博利克洞穴"],
  Drawan: [9, 100, "徳拉旺"], Zoma: [11, 100, "索馬"],
  MysreeGroveShrine: [6, 552, "密蘇里森林深處的祠堂"], PawnCathedral: [3, 412, "隨從郷"],
  Mergoda: [12, 410, "亡都梅爾戈達"], DeenanWoods: [7, 404, "艾爾特·迪南"],
  ZandoraWastelandShrine: [10, 554, "贊徳拉禁區的祠堂"],
  BloodbaneExpeditionSouth: [13, 801, "魔赤島南部調查隊"], BloodbaneExpeditionNorth: [13, 110, "魔赤島北部調查隊"],
  ElanWaterGrove: [14, 910, "守護者的小屋"], Dana: [15, 930, "達娜"], Morfaul: [16, 920, "莫爾福"],
  Glyndwr: [17, 921, "格林迪亞"], ManunVillage: [15, 810, "馬努的聚落"],
  TowerOfIvanos: [17, 905, "伊瓦諾斯之塔"], RathniteFoothills: [18, 130, "拉斯尼特山麓"],
};
const FLAG_ZH = {
  Season3Warp: ["第 3 季傳送", "啟用商業區的異界石，可前往隱秘村落皮雷莫斯與亡都梅爾戈達黄金宮。"],
  BitterblackMazeEntrance: ["黒咒迷宮入口", "開放港洞通往黒咒迷宮的傳送門。"],
  BloodbaneIslePrecipice: ["魔赤島·絶崖", "開放港洞通往魔赤島·絶崖的傳送。"],
  GardnoxFortress: ["加爾多諾克要塞", "開放加爾多諾克要塞入口。"],
  DreedCastle: ["徳里徳城堡", "開放徳里徳城堡入口。"],
  MergodaSecurityDistrict: ["梅爾戈達護政區", "開放梅爾戈達護政區入口。"],
  KnightsDepotRuins: ["騎士團補給站遺蹟", "開放騎士團補給站遺蹟入口。"],
  TempleOfPurificationSouthChamber: ["淨化神殿南室", "開放淨化神殿南室入口。"],
  BloodbaneIsleSummit: ["魔赤島·山頂", "解鎖通往魔赤島·山頂的門，並開啟對應閘門。"],
  PathToMorrow: ["通往莫羅樹林的小路", "開放通往莫羅樹林的小路。"],
  DanaGate: ["達娜閘門", "開啟達娜周邊的閘門。"],
  KingalCanyonBorderCheckpoint: ["金加爾峽谷邊境關卡", "開放達娜至格林迪亞方向的金加爾峽谷邊境關卡。"],
  VegasaCorridorSouth: ["貝加薩迴廊南口", "開放貝加薩迴廊南側入口。"],
  VegasaCorridorWest: ["貝加薩迴廊西口", "開放莫羅樹林的貝加薩迴廊西側入口。"],
  VegasaCorridorEast: ["貝加薩迴廊東口", "開放金加爾峽谷的貝加薩迴廊東側入口。"],
  MorfaulWestGate: ["莫爾福西門", "開啟莫爾福西門。"],
  GlyndwrGates: ["格林迪亞閘門", "開啟格林迪亞周邊的閘門。"],
  ShadoleanGreatTemple: ["謝徳林大神殿", "開放謝徳林大神殿（st0439）。"],
  QuestBoard: ["布告欄", "開放此地點的任務布告欄。"],
  HollowOfBeginningsGatheringArea: ["起始洞窟採集區", "開放起始洞窟的採集區。"],
  ValtableHall: ["瓦爾塔布爾大廳", "開放起始洞窟內的瓦爾塔布爾大廳。"],
  ValtableHallUpperArea: ["瓦爾塔布爾大廳上層", "開放瓦爾塔布爾大廳上層。"],
  OrcEncampmentInnerGate: ["獸人營地內門", "開啟第 3.0 章第二場主線戰鬥所用堡壘的後門。"],
  OrcEncampmentGate: ["獸人營地大門", "營地商店入駐後，可控制獸人營地大門。"],
  FortThinesGate: ["提涅斯要塞閘門", "開啟提涅斯要塞前的閘門。"],
  CaveOfHellsDescent: ["地獄下行洞窟", "開啟地獄下行洞窟入口。"],
  EpitaphRoadRathniteFoothills: ["拉斯尼特山麓英靈深眠之路", "開啟拉斯尼特山麓的英靈深眠之路。"],
  RothgillFrontGate: ["洛斯吉爾正門", "開啟洛斯吉爾正門。"],
  GateToBandGroupHide: ["貝爾塔盜賊團藏身處閘門", "開啟通往貝爾塔盜賊團藏身處的閘門。"],
  DarkPathToTheSecretSpring: ["通往祕泉的暗道", "開啟通往祕泉的暗道入口。"],
  WestFeryanaGate: ["費爾亞那荒原西部閘門", "開啟費爾亞那荒原西部傳送點附近的閘門。"],
  ActivateLookoutCastleWarp: ["展望城入口", "啟用通往展望城的門。"],
  EpitaphRoadFeryanaWilderness: ["費爾亞那荒原英靈深眠之路", "開啟費爾亞那荒原的英靈深眠之路。"],
  ArisensRoom: ["覺者的房間", "解鎖覺者的房間。"],
  AreaInformation: ["區域情報", "為多位 NPC 開放區域情報選項。"],
  GrandMission: ["大型任務", "為特拉弗斯、羅根、漢考克和珂尼莉亞開放大型任務功能。"],
  PlayPointShop: ["Play Points (PP) 兌換商店", "為倫滕開放 Play Points (PP) 兌換商店。"],
  ClanManagement: ["氏族管理", "為奇比扎開放氏族管理選項。"],
  CraftOfficer: ["製作管理", "為索尼亞開放製作選項。"],
  VocationArts: ["職業與戰技支援", "為阿奇博爾徳開放職業與戰技支援選項。"],
  PawnContracts: ["隨從契約", "為第二隨從開放隨從契約選項。"],
  LestaniaNews: ["雷斯塔尼亞新聞", "為塞内加開放雷斯塔尼亞新聞。"],
  DragonForceAugmentation: ["龍力繼承", "為白龍開放龍力繼承功能。"],
  SpecialSkillAugmentation: ["特殊技能強化", "在白龍處開啟第 3 季血珠 (BO)／高階血珠 (HO) 強化樹選單。"],
  PartyCreation: ["組建隊伍", "為多位 NPC 開放組隊選項。"],
  MyrmidonsPledge: ["戰士誓約", "為白龍開放戰士誓約功能。"],
  VocationEmblem: ["職業紋章", "為倫滕開放職業紋章選項。"],
  CustomMadeArmsAndEquipmentDissaembly: ["客製武裝與裝備分解", "為克雷格開放客製武裝和裝備分解選項。"],
  SynthesisOfDragonAbilities: ["龍之能力合成", "為克雷格開放龍之能力合成選項。"],
  DragonArmorAppraisal: ["龍裝鑑定", "為克雷格開放龍裝鑑定選項。"],
  SenekaExm: ["塞内加的極限任務", "為塞内加開放極限任務選項。"],
  IsaacExm: ["艾薩克的極限任務", "為艾薩克開放極限任務選項。"],
  DorisExm: ["多麗絲的極限任務", "為多麗絲開放極限任務選項。"],
  EndaleExm: ["恩徳爾的極限任務", "為恩徳爾開放極限任務選項。上游註明此 QuestNo 尚缺封包驗證。"],
  NayajikuExm: ["納亞吉庫的極限任務", "為納亞吉庫開放極限任務選項。"],
};
const FLAG_AREA_ZH = {
  HollowOfBeginnings: "起始洞窟", ValtableHall: "瓦爾塔布爾大廳", NpcFunctions: "NPC 功能",
};
const LEGACY_TARGET_ZH = {
  undead: "不死亡靈", skeletonmage: "骷髏法師", skeletonsorcerer: "骷髏巫師", orcsoldier: "獸人士兵",
  chimera: "奇美拉", megadoguard: "梅加徳衛兵", behemoth: "貝希摩斯", griffin: "獅鷲",
  captainorc: "獸人隊長", ghoul: "食屍鬼", whitegriffin: "白獅鷲", wight: "巫妖",
  moletroll: "鼴鼠巨魔", gorecyclops: "血暴獨眼巨人", severelyinfectedstymphalídes: "狂侵斯廷法利德斯",
  warreadygoremanticore: "戰甲血暴蝎尾獅", warreadygrimwarg: "戰甲恐怖座狼",
};

function stageIdForNumber(mapMeta, number) {
  return number == null ? null : Object.entries(mapMeta.stageToBlock)
    .find(([, map]) => map.stageNo === String(number))?.[0] || null;
}

function spaced(value) {
  return String(value || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

function uniqueNameLookup(dict) {
  const exact = new Map();
  const loose = new Map();
  const add = (names, key, zh) => names.set(key, names.has(key) && names.get(key) !== zh ? "" : zh);
  for (const { en, zh } of Object.values(dict)) {
    if (!en || !zh) continue;
    add(exact, textKey(en), zh);
    add(loose, textKey(en.replace(/\s*\([^()]*\)$/, "")), zh);
  }
  return (name) => exact.get(textKey(name)) || loose.get(textKey(name));
}

export function buildQuests(entries, zhDict, npcNamesCsv, capturedAt) {
  const groupLabels = {};
  const areaLabels = {};
  const npcs = parseCsvObjects(npcNamesCsv);
  const npcNameKey = (name) => name.normalize("NFKD").replace(/\p{Mark}/gu, "").trim().toLowerCase();
  const npcByEn = new Map(npcs.map(({ en, ja }) => [npcNameKey(en), ja.trim()]));
  const npcById = new Map(npcs.map(({ keys, en, ja }) => [keys.replace(/^NPC_NAME_/, ""), { en, ja }]));
  const quests = [];

  for (const [file, quest] of entries) {
    const [, directory, group] = file.split("/");
    const type = directory.replace(/_quest$/, "");
    if (!Object.hasOwn(TYPE_LABELS, type)) continue;
    const season = group.match(/^season_(\d+)_(\d+)$/);
    const areaJa = WORLD_AREAS_JA[Number.parseInt(group, 10) - 1];
    const areaZh = areaJa && (zhDict.spot?.[areaJa] || zhDict.stage?.[areaJa]);
    const groupLabel = groupLabels[group] ??= type === "world" ? areaZh || areaJa || group
      : season ? `第${season[1]}季 ${season[1]}.${season[2]}` : PERSONAL_GROUPS[group] || group;
    const area = quest.area_id ?? null;
    if (type === "world" && area) areaLabels[area] = groupLabel;

    const npc = quest.starting_npc;
    const npcName = npc?.name || "";
    const npcMatch = npcById.get(String(npc?.id));
    const npcKey = npcNameKey(npcName);
    const idMatches = npcMatch && npcNameKey(npcMatch.en) === npcKey.replace(/\d+$/, "");
    const npcJa = (idMatches && npcMatch.ja) || npcByEn.get(npcKey) || npcName;
    quests.push({
      id: String(quest.quest_id), type, group, groupLabel, name: quest.name, area, guide: quest.guide_type ?? null,
      minAr: quest.minimum_area_rank ?? 0, repeat: Boolean(quest.repeatable),
      prev: quest.quest_chain?.previous_quest_id || null, next: quest.quest_chain?.next_quest_id || null,
      npc: {
        id: npc?.id ?? null, name: npcName, zh: zhDict.npc?.[npcJa] || "",
        stageId: npc?.stage?.id ?? null, stageName: npc?.stage?.name || "",
      },
      conds: quest.order_conditions || [], unlocks: quest.unlocks || {}, desc: quest.description || "",
      steps: quest.steps || [],
      variants: (quest.variants || []).map((variant) => ({
        lv: variant.level, minIr: variant.minimum_item_rank ?? 0,
        xp: variant.xp ?? 0, gold: variant.gold ?? 0, rift: variant.rift ?? 0,
        ap: variant.ap ?? 0, jp: variant.jp ?? 0, pp: variant.pp ?? 0, bounty: Boolean(variant.is_bounty),
        rewards: (variant.rewards || []).map(({ type, pools }) => ({
          type, pools: pools.map((pool) => pool.map((item) => ({
            id: item.item_id ? String(item.item_id) : null, name: item.name ?? "", amount: item.amount ?? null,
          }))),
        })),
      })).sort((a, b) => a.lv - b.lv || a.minIr - b.minIr),
    });
  }
  quests.sort((a, b) => Object.keys(TYPE_LABELS).indexOf(a.type) - Object.keys(TYPE_LABELS).indexOf(b.type)
    || a.group.localeCompare(b.group) || Number(a.id) - Number(b.id));
  if (areaLabels.MegadosysPlateau) areaLabels.MegadosysPlataeu = areaLabels.MegadosysPlateau;
  return { capturedAt, source: REFERENCE_ARCHIVE, typeLabels: TYPE_LABELS, groupLabels, areaLabels, quests };
}

export function buildServerQuestData(data, quests, translations, mapMeta, legacySpawns, names, canonicalize, capturedAt) {
  const { revLightQuests, risWorldFlags, legBoardQuests } = data;
  if (!revLightQuests?.quest_generating_groups?.length || !risWorldFlags?.length || !legBoardQuests?.length) {
    throw new Error("Missing server-specific quest data");
  }
  const areaNames = Object.fromEntries(AREA_KEYS.map((key, index) => [index + 1, quests.areaLabels[key]]));
  const enemyNodes = new Map(revLightQuests.lestania_enemy_nodes.map(({ quest_area_id, nodes }) => [quest_area_id, nodes.length]));
  const gatherNodes = new Map(revLightQuests.lestania_gathering_nodes.map(({ quest_area_id, nodes }) => [quest_area_id, nodes.length]));
  const lightQuests = revLightQuests.quest_generating_groups.map((group) => {
    const [areaId, stageNo, boardZh] = REVIVAL_BOARDS[group.board_id] || [];
    const area = AREA_KEYS[areaId - 1];
    return {
      ...group, max_level: group.max_level ?? null, boardZh: canonicalize(boardZh), area: spaced(area), areaZh: areaNames[areaId] || "",
      stageId: stageIdForNumber(mapMeta, stageNo),
      enemyNodes: enemyNodes.get(area) ?? null, gatherNodes: gatherNodes.get(area) ?? null,
    };
  });

  const worldFlags = risWorldFlags.map((row) => {
    const { season, questNo, flagNo, stageNo, name, description, className } = row;
    const stageId = stageIdForNumber(mapMeta, stageNo);
    const block = mapMeta.stageToBlock[stageId]?.block || null;
    const location = mapMeta.blocks[block];
    const group = season?.match(/^S(\d+)\.(\d+)$/)?.slice(1).join("_");
    const chapter = group && `season_${group}`;
    const quest = quests.quests.find((entry) => entry.id === String(questNo));
    const [nameZh, descZh] = FLAG_ZH[name] ||
      (name.endsWith("AreaInfo") ? ["区域情报", "开放对应 NPC 的区域情报选项。"] : []);
    return {
      season, questNo, flagNo, stageNo, className, name, description, nameZh: canonicalize(nameZh), descZh: canonicalize(descZh), stageId, block,
      area: className === "NpcFunctions" ? "NPC functions" : spaced(className),
      areaZh: FLAG_AREA_ZH[className] || areaNames[AREA_KEYS.indexOf(className) + 1] ||
        names.stages[stageId]?.zh || areaNames[location?.quest_area_id] || "",
      ...(quest ? { questId: quest.id, questGroup: quest.group }
        : chapter && quests.groupLabels[chapter] ? { chapter } : {}),
    };
  });

  const enemyZh = uniqueNameLookup(names.monsters);
  const itemZh = uniqueNameLookup(names.items);
  const targetTitles = { ...LEGACY_TARGET_ZH, ...translations.enemyAliases };
  const boardQuests = legBoardQuests.map((row) => {
    const {
      variant_id, quest_schedule_id, quest_id, quest_name, quest_type, board_id, board_name, area_id, area_name, target,
      target_name, level, count, reward_xp, reward_g, reward_r, reward_ap, distribution_end,
    } = row;
    const targetKey = textKey(target_name);
    const targetZh = quest_type === "Hunt" ? translations.enemyAliases?.[targetKey] || enemyZh(target_name) || targetTitles[targetKey]
      : names.items[target]?.zh || itemZh(target_name);
    return {
      variant_id, quest_schedule_id, quest_id, quest_name, quest_type, board_id, board_name, area_id, area_name, target,
      target_name, level, count, reward_xp, reward_g, reward_r, reward_ap, distribution_end,
      nameZh: translations.boardTitles[quest_id] || "", areaZh: areaNames[area_id] || "",
      targetZh: targetZh || "",
    };
  });

  const normalizedArea = { MegadosysPlataeu: "MegadosysPlateau", BloodbaneIsland: "BloodbaneIsle" };
  const spawnsByQuest = new Map();
  for (const [, stage, , , , , , , questId, area] of legacySpawns) {
    if (!questId || !mapMeta.stageToBlock[stage]) continue;
    const key = `${questId}:${normalizedArea[area] || area}`;
    if (!spawnsByQuest.has(key)) spawnsByQuest.set(key, new Map());
    const stages = spawnsByQuest.get(key);
    stages.set(stage, (stages.get(stage) || 0) + 1);
  }
  for (const quest of quests.quests) {
    const questArea = normalizedArea[quest.area] || quest.area;
    const stages = quest.type === "world" && spawnsByQuest.get(`${quest.id}:${questArea}`);
    quest.legacyQuestSpawns = stages ? [...stages].sort(([a], [b]) => Number(a) - Number(b)) : [];
  }

  return {
    revival: {
      source: `${REVIVAL_BASE}LightQuests.json`,
      eventsSource: "https://live.ddon.org/",
      events: Array.isArray(data.revivalEvents) ? data.revivalEvents : [],
      customQuests: Array.isArray(translations.customQuests) ? translations.customQuests : [],
      lightQuests,
    },
    rising: { source: `${MAP_BASE}worldQuestFlags.json`, worldFlags },
    legacy: {
      source: LEGACY_BOARD_URL, capturedAt, boardQuests, areaNames,
      targetTitles,
      titles: translations.boardTitles,
    },
  };
}

const JOB_ID_TO_KEY = {
  0: "all",
  1: "fighter",
  2: "seeker",
  3: "hunter",
  4: "priest",
  5: "shield_sage",
  6: "sorcerer",
  7: "warrior",
  8: "element_archer",
  9: "alchemist",
  10: "spirit_lancer",
  11: "high_scepter",
};

const CREST_PARAM_LABELS = {
  ATTACK_UP_ELEMENT: "物理攻擊力",
  MAGICATTACK_UP_ELEMENT: "魔法攻擊力",
  POWERREV_UP_ELEMENT: "吹飛力",
  StanSav_UP_ELEMENT: "氣絕力",
  WEIGHT_DOWN_ELEMENT: "重量減輕",
  AWAKENING_WEIGHT_LIGHTRY: "裝備輕量化",
  ALL_WEIGHT_REDUCTION_EX: "全裝備重量減輕",
  LOW_LV_EXP_UP: "低等級經驗加成",
  DASH_ST_UP: "衝刺耐力減免",
  REDUCE_DASH_ST_COST_EX: "衝刺耐力減免 EX",
  JUMP_UP: "跳躍高度提升",
  INCREASE_JUMP_HEIGHT_EX: "跳躍高度提升 EX",
  CLIME_SPD_UP: "攀爬速度提升",
  INCREASE_CLIMB_SPEED_EX: "攀爬速度提升 EX",
  BB_JOB_PHYS_UP: "黒咒迷宮物攻強化",
  BB_JOB_ELE_UP: "黒咒迷宮屬性強化",
  ...CREST_EFFECT_LABELS,
  DEFENCE_UP_ELEMENT: "物理防禦力",
  MAGICDEFENSE_UP_ELEMENT: "魔法防禦力",
  DURABILITY_UP_ELEMENT: "耐久力",
  SPIRIT_UP_ELEMENT: "生命治癒力",
  HP_UP_ELEMENT: "最大體力",
  ST_UP_ELEMENT: "最大耐力",
  FireEleDef_UP_ELEMENT: "火屬性耐性",
  IceEleDef_UP_ELEMENT: "冰屬性耐性",
  ThunderEleDef_UP_ELEMENT: "雷屬性耐性",
  SaintEleDef_UP_ELEMENT: "聖屬性耐性",
  DarkEleDef_UP_ELEMENT: "暗屬性耐性",
  SpredDef_UP_ELEMENT: "延燒耐性",
  FreezeDef_UP_ELEMENT: "凍結耐性",
  ShockDef_UP_ELEMENT: "感電耐性",
  CrossDef_UP_ELEMENT: "聖吸耐性",
  BlindDef_UP_ELEMENT: "暗霧耐性",
  PoisonDef_UP_ELEMENT: "中毒耐性",
  SlowDef_UP_ELEMENT: "遲緩耐性",
  SleepDef_UP_ELEMENT: "睡眠耐性",
  StanDef_UP_ELEMENT: "氣絕耐性",
  SealDef_UP_ELEMENT: "技能封印耐性",
  CurseDef_UP_ELEMENT: "詛咒耐性",
  StoneDef_UP_ELEMENT: "石化耐性",
  GoldDef_UP_ELEMENT: "黃金化耐性",
  SoftBodyDef_UP_ELEMENT: "軟化耐性",
  WaterDef_UP_ELEMENT: "浸濕耐性",
  OilDef_UP_ELEMENT: "油污耐性",
  FallFireDef_UP_ELEMENT: "炎防降低耐性",
  FallIceDef_UP_ELEMENT: "冰防降低耐性",
  FallThunderDef_UP_ELEMENT: "雷防降低耐性",
  FallSaintDef_UP_ELEMENT: "聖防降低耐性",
  FallBlindDef_UP_ELEMENT: "暗防降低耐性",
  FallAttackDef_UP_ELEMENT: "物攻降低耐性",
  FallMagicAttackDef_UP_ELEMENT: "魔攻降低耐性",
  FallDefenceDef_UP_ELEMENT: "物防降低耐性",
  FallMagicDefenceDef_UP_ELEMENT: "魔防降低耐性",
};

export function buildBuilderData(legItems, skillData, translations, itemsDict, capturedAt, jobLabels) {
  const crests = [];
  for (const [id, item] of Object.entries(legItems || {})) {
    const inst = (item.instances || []).find(
      (row) => row.type === "Material" && (row.icon?.iconNo === 1047 || row.icon?.iconNo === 1048)
    );
    if (!inst || !Array.isArray(inst.params) || inst.params.length === 0) continue;
    const isArmor = inst.icon?.iconNo === 1048;
    // Skip ability gems (KindTypeName === "ABILITY") and Bitterblack red job-element gems (BB_JOB_*)
    if (inst.params.some((p) => p.KindTypeName === "ABILITY" || /^BB_JOB_/.test(p.KindTypeName || ""))) continue;
    const params = inst.params
      .map((p) => [p.KindTypeName || String(p.KindType), Number(p.Parameters?.Param0 ?? 0)])
      .filter(([kind]) => Boolean(kind));
    if (!params.length) continue;
    const names = itemsDict[id] || {};
    const zh = names.zh || "";
    const ja = names.ja || "";
    const en = names.en || item.itemName || "";
    if (!zh && !ja && !en) continue;
    crests.push({
      id: String(id),
      slot: isArmor ? "armor" : "weapon",
      zh,
      ja,
      en,
      rank: Number(inst.rank || 0),
      color: Number(inst.icon?.iconColNo || 0),
      params,
    });
  }
  crests.sort((a, b) => b.rank - a.rank || Number(b.id) - Number(a.id));

  const abTexts = translations.builderTexts?.abilities || {};
  const abilities = [];
  const seenAbility = new Set();
  const rawAbilities = [
    ...(Array.isArray(skillData?.ability_data) ? skillData.ability_data : []),
    ...(Array.isArray(skillData?.secret_ability_data) ? skillData.secret_ability_data : []),
  ];
  for (const row of rawAbilities) {
    const id = String(row.AbilityNo);
    if (!id || seenAbility.has(id)) continue;
    const txt = abTexts[id];
    if (!txt || (!txt.zh && !txt.ja && !txt.en)) continue;
    seenAbility.add(id);
    const job = JOB_ID_TO_KEY[row.Job] || "all";
    abilities.push({
      id,
      job,
      cost: Number(row.Cost || 0),
      maxLv: Array.isArray(row.Params) && row.Params.length ? row.Params.length : 6,
      zh: txt.zh || txt.ja || txt.en,
      ja: txt.ja || "",
      en: txt.en || "",
      descZh: txt.descZh || "",
    });
  }
  abilities.sort((a, b) => Number(a.id) - Number(b.id));

  const customSkills = {};
  const rawCustomSkills = translations.builderTexts?.customSkills || {};
  for (let j = 1; j <= 11; j++) {
    const key = JOB_ID_TO_KEY[j];
    const pad = String(j).padStart(2, "0");
    customSkills[key] = (rawCustomSkills[pad] || []).map((sk) => ({
      id: String(sk.id),
      zh: sk.zh,
      ja: sk.ja,
      en: sk.en,
      descZh: sk.descZh || "",
    }));
  }

  return {
    capturedAt,
    source: {
      crests: `${LEGACY_BASE}items`,
      abilities: ARROWGENE_SKILL_DATA,
    },
    jobLabels,
    crestParamLabels: CREST_PARAM_LABELS,
    crests,
    abilities,
    customSkills,
  };
}
