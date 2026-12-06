import { LEGACY_BASE, LEGACY_BOARD_URL, MAP_BASE, REFERENCE_ARCHIVE, REVIVAL_BASE, parseCsvObjects } from "./sources.mjs";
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
    // The archive's jewelry crest_slots values encode other data (e.g. 32 on item 8928).
    if (slot === "jewelry") tier.crest = record?.attributes.crestSlot ?? null;
    if (record) {
      const changed = Object.entries(legacyStats(record)).filter(([key, value]) => value != null && tier[key] !== value);
      if (changed.length) tier.legacy = Object.fromEntries(changed);
    }
    const icon = [item.icon.icon_id, item.icon.color_id];
    const sameIcon = base?.icon.iconNo === icon[0] && base?.icon.iconColNo === icon[1];
    const row = {
      kind, slot, cat: WEAPON_KEYS[cat] || cat, jobs: item.jobs.map(keyOf),
      genders: item.genders || [], sell: item.sell_price, bazaar: item.can_bazaar,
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
    rows.set(id, {
      kind: record.type === "Weapon" ? "weapon" : "armor", slot,
      cat: peer?.cat || WEAPON_KEYS[keyOf(info.category)] || keyOf(info.category) || slot,
      jobs: peer?.jobs || (record.type === "Jewelry" ? Object.keys(jobLabels) : []),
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
  WhiteDragonTemple: [1, 200, "白龍神殿雷澤"], GrittenFort: [8, 400, "格里顿要塞"],
  Tel: [1, 100, "特尔"], Rotes: [2, 103, "罗特斯"], Kinoza: [4, 100, "基诺扎"],
  Jingen: [5, 100, "金根"], Lynwood: [3, 100, "林伍德"], HobolicCave: [4, 510, "霍博利克洞穴"],
  Drawan: [9, 100, "德拉万"], Zoma: [11, 100, "索玛"],
  MysreeGroveShrine: [6, 552, "密苏里森林深处的祠堂"], PawnCathedral: [3, 412, "随从大教堂"],
  Mergoda: [12, 410, "亡都梅尔戈达"], DeenanWoods: [7, 404, "艾尔特·迪南"],
  ZandoraWastelandShrine: [10, 554, "赞德拉禁区的祠堂"],
  BloodbaneExpeditionSouth: [13, 801, "魔赤岛南部调查队"], BloodbaneExpeditionNorth: [13, 110, "魔赤岛北部调查队"],
  ElanWaterGrove: [14, 910, "守护者的小屋"], Dana: [15, 930, "达纳"], Morfaul: [16, 920, "莫尔法尔"],
  Glyndwr: [17, 921, "格林迪亚"], ManunVillage: [15, 810, "马努恩的村落"],
  TowerOfIvanos: [17, 905, "伊瓦诺斯之塔"], RathniteFoothills: [18, 130, "拉斯尼特山麓"],
};
const FLAG_ZH = {
  Season3Warp: ["第 3 季传送", "启用商业区的传送水晶，可前往隐秘村落皮雷莫斯与梅尔戈达黄金宫殿。"],
  BitterblackMazeEntrance: ["黑咒迷宫入口", "开放港洞通往黑咒迷宫的传送门。"],
  BloodbaneIslePrecipice: ["魔赤岛悬崖", "开放港洞通往魔赤岛悬崖的传送。"],
  GardnoxFortress: ["加德诺克斯要塞", "开放加德诺克斯要塞入口。"],
  DreedCastle: ["德雷德城", "开放德雷德城入口。"],
  MergodaSecurityDistrict: ["梅尔戈达警戒区", "开放梅尔戈达警戒区入口。"],
  KnightsDepotRuins: ["骑士团仓库遗迹", "开放骑士团仓库遗迹入口。"],
  TempleOfPurificationSouthChamber: ["净化神殿南室", "开放净化神殿南室入口。"],
  BloodbaneIsleSummit: ["魔赤岛山顶", "解锁通往魔赤岛山顶的门，并开启对应闸门。"],
  PathToMorrow: ["通往莫罗的小路", "开放通往莫罗的小路。"],
  DanaGate: ["达纳闸门", "开启达纳周边的闸门。"],
  KingalCanyonBorderCheckpoint: ["金加尔峡谷边境检查站", "开放达纳到格林迪亚方向的金加尔峡谷边境检查站。"],
  VegasaCorridorSouth: ["贝加萨回廊南口", "开放贝加萨回廊南侧入口。"],
  VegasaCorridorWest: ["贝加萨回廊西口", "开放莫罗树林的贝加萨回廊西侧入口。"],
  VegasaCorridorEast: ["贝加萨回廊东口", "开放金加尔峡谷的贝加萨回廊东侧入口。"],
  MorfaulWestGate: ["莫尔法尔西门", "开启莫尔法尔西门。"],
  GlyndwrGates: ["格林迪亚闸门", "开启格林迪亚周边的闸门。"],
  ShadoleanGreatTemple: ["夏多雷安大神殿", "开放夏多雷安大神殿（st0439）。"],
  QuestBoard: ["布告栏", "开放此地点的任务布告栏。"],
  HollowOfBeginningsGatheringArea: ["起始洞窟采集区", "开放起始洞窟的采集区。"],
  ValtableHall: ["瓦尔塔布尔大厅", "开放起始洞窟内的瓦尔塔布尔大厅。"],
  ValtableHallUpperArea: ["瓦尔塔布尔大厅上层", "开放瓦尔塔布尔大厅上层。"],
  OrcEncampmentInnerGate: ["兽人营地内门", "开启第 3.0 章第二场主线战斗所用堡垒的后门。"],
  OrcEncampmentGate: ["兽人营地大门", "营地商店入驻后，可控制兽人营地大门。"],
  FortThinesGate: ["提涅斯要塞闸门", "开启提涅斯要塞前的闸门。"],
  CaveOfHellsDescent: ["地狱下行洞窟", "开启地狱下行洞窟入口。"],
  EpitaphRoadRathniteFoothills: ["拉斯尼特山麓英灵沉眠之路", "开启拉斯尼特山麓的英灵沉眠之路。"],
  RothgillFrontGate: ["罗斯吉尔正门", "开启罗斯吉尔正门。"],
  GateToBandGroupHide: ["贝尔塔盗贼团藏身处闸门", "开启通往贝尔塔盗贼团藏身处的闸门。"],
  DarkPathToTheSecretSpring: ["通往秘泉的暗道", "开启通往秘泉的暗道入口。"],
  WestFeryanaGate: ["费尔亚那西部闸门", "开启费尔亚那荒原西部传送点附近的闸门。"],
  ActivateLookoutCastleWarp: ["瞭望城入口", "启用通往瞭望城的门。"],
  EpitaphRoadFeryanaWilderness: ["费尔亚那荒原英灵沉眠之路", "开启费尔亚那荒原的英灵沉眠之路。"],
  ArisensRoom: ["觉者房间", "解锁觉者的房间。"],
  AreaInformation: ["区域情报", "为多位 NPC 开放区域情报选项。"],
  GrandMission: ["大型任务", "为特拉弗斯、洛根、汉考克和科妮莉亚开放大型任务功能。"],
  PlayPointShop: ["PP 兑换商店", "为倫滕开放 PP 兑换商店。"],
  ClanManagement: ["氏族管理", "为奇比扎开放氏族管理选项。"],
  CraftOfficer: ["制作管理", "为索尼娅开放制作选项。"],
  VocationArts: ["职业与战技支援", "为阿奇博尔德开放职业与战技支援选项。"],
  PawnContracts: ["随从契约", "为第二随从开放随从契约选项。"],
  LestaniaNews: ["雷斯塔尼亚新闻", "为塞内加开放雷斯塔尼亚新闻。"],
  DragonForceAugmentation: ["龙力强化", "为白龙开放龙力强化功能。"],
  SpecialSkillAugmentation: ["特殊技能强化", "在白龙处开启第 3 季 BO／HO 强化树菜单。"],
  PartyCreation: ["组建队伍", "为多位 NPC 开放组队选项。"],
  MyrmidonsPledge: ["战士誓约", "为白龙开放战士誓约功能。"],
  VocationEmblem: ["职业紋章", "为倫滕开放职业紋章选项。"],
  CustomMadeArmsAndEquipmentDissaembly: ["定制武装与装备分解", "为克雷格开放定制武装和装备分解选项。"],
  SynthesisOfDragonAbilities: ["龙之能力合成", "为克雷格开放龙之能力合成选项。"],
  DragonArmorAppraisal: ["龙装鉴定", "为克雷格开放龙装鉴定选项。"],
  SenekaExm: ["塞内加的极限任务", "为塞内加开放极限任务选项。"],
  IsaacExm: ["艾萨克的极限任务", "为艾萨克开放极限任务选项。"],
  DorisExm: ["多丽丝的极限任务", "为多丽丝开放极限任务选项。"],
  EndaleExm: ["恩代尔的极限任务", "为恩代尔开放极限任务选项。上游注明此 QuestNo 尚缺封包验证。"],
  NayajikuExm: ["纳亚吉库的极限任务", "为纳亚吉库开放极限任务选项。"],
};
const FLAG_AREA_ZH = {
  HollowOfBeginnings: "起始洞窟", ValtableHall: "瓦尔塔布尔大厅", NpcFunctions: "NPC 功能",
};
const LEGACY_TARGET_ZH = {
  undead: "不死者", skeletonmage: "骷髅法师", skeletonsorcerer: "骷髅巫师", orcsoldier: "兽人士兵",
  chimera: "奇美拉", megadoguard: "梅加德卫兵", behemoth: "贝希摩斯", griffin: "狮鹫",
  captainorc: "兽人队长", ghoul: "食尸鬼", whitegriffin: "白狮鹫", wight: "尸妖",
  moletroll: "鼹鼠巨魔", gorecyclops: "凶暴独眼巨人", severelyinfectedstymphalídes: "重度侵蚀斯廷法利德斯",
  warreadygoremanticore: "战甲凶恶蝎狮", warreadygrimwarg: "战甲凶狼",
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
      season, questNo, flagNo, stageNo, name, description, nameZh: canonicalize(nameZh), descZh: canonicalize(descZh), stageId, block,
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
      variant_id, quest_id, quest_name, quest_type, board_name, area_id, area_name, target,
      target_name, level, count, reward_xp, reward_g, reward_r, reward_ap, distribution_end,
    } = row;
    const targetKey = textKey(target_name);
    const targetZh = quest_type === "Hunt" ? translations.enemyAliases?.[targetKey] || enemyZh(target_name) || targetTitles[targetKey]
      : names.items[target]?.zh || itemZh(target_name);
    return {
      variant_id, quest_id, quest_name, quest_type, board_name, area_id, area_name, target,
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
    revival: { source: `${REVIVAL_BASE}LightQuests.json`, lightQuests },
    rising: { source: `${MAP_BASE}worldQuestFlags.json`, worldFlags },
    legacy: {
      source: LEGACY_BOARD_URL, capturedAt, boardQuests, areaNames,
      targetTitles,
      titles: translations.boardTitles,
    },
  };
}
