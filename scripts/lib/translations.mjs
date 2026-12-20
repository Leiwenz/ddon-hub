import { parseCsv, TRANSLATION_SOURCES } from "./sources.mjs";

const NAME_FILES = /\/(enemy_name|spot_name|area\d+_spot_name|stage_list|area_list|field_area_name|land_name|item_name|npc_name|custom_skill_name_\d+|normal_skill_name_\d+|ability_name)\.gmd$/;
const BUILDER_INFO_FILES = /\/(ability_info|custom_skill_info_\d+)\.gmd$/;
const QUEST_FILE = /\/quest_info\/q(\d{8})_(\d+)\.gmd$/;
const WORD_TABLES = {
  enemy: ["enemy_name"], spot: ["spot_name", "area_spot_name"],
  stage: ["stage_list", "area_list", "land_name", "field_area_name"], item: ["item_name"], npc: ["npc_name"],
  skill: ["custom_skill_name", "normal_skill_name", "ability_name"],
};
const SYSTEM_TERMS = {
  temple: "White Dragon Temple", lestania: "Lestania", mysree: "Mysree Forest", volden: "Volden",
  bloodbane: "Bloodbane Isle", epitaphRoad: "Epitaph Road", bitterblack: "Bitterblack Maze",
  arisen: "Arisen", pawn: "Pawn", crest: "Crest", relic: "Relic", bloodOrb: "Blood Orb",
  goldenGemstones: "Golden Gemstones", riftstone: "Riftstone", clan: "Clan", transmog: "Transmog",
  worldQuest: "World Quest", grandMission: "Grand Mission", extremeMission: "Extreme Mission",
};
const SPELLING_RULES = [
  [/白[龙龍]神殿[·・\s]?[雷蕾][泽澤]/g, "temple"],
  [/雷斯塔尼[亞亚]/g, "lestania"], [/密[蘇苏]里森林/g, "mysree"],
  [/[波博][爾尔][徳德]([礦矿]|大[礦矿]|小[礦矿]|$)/g, "volden"],
  [/魔赤[島岛]/g, "bloodbane"],
  [/英[靈霊灵](?:深眠|沉眠)之路/g, "epitaphRoad"],
  [/(?:苦[澀涩][黒黑]|[黒黑]咒)迷[宮宫]/g, "bitterblack"],
  [/黃金石/g, "goldenGemstones"], [/外[觀观]幻化/g, "transmog"],
  [/世界任[務务]/g, "worldQuest"], [/大型任[務务]/g, "grandMission"], [/[極极]限任[務务]/g, "extremeMission"],
  [/覺者|觉者/g, "arisen"], [/隨從|随从/g, "pawn"], [/紋章|纹章/g, "crest"], [/[遺遗]物/g, "relic"],
];
const LOCAL_GEAR = {
  6022: ["Conflux Talisman", "汇流护符"], 6024: ["Conflux Talisman", "汇流护符"],
  6025: ["Conflux Talisman", "汇流护符"], 6026: ["Acrean Cloak Fix", "阿克雷安披风（修正版）"],
  6027: ["Angelic Ring", "天使戒指"], 6028: ["Demonic Ring", "恶魔戒指"],
};
const ITEM_ZH_OVERRIDES = {
  "プレイポイント": "Play Points (PP)",
};
const COMMON_SIMPLIFIED = {
  與: "与", 爲: "为", 為: "为", 徴: "征", 參: "参", 敘: "叙", 衆: "众", 繫: "系",
  裏: "里", 應: "应", 喫: "吃", 衝: "冲", 牀: "床", 藉: "借",
  衞: "卫", 啓: "启", 啟: "启", 佈: "布", 託: "托", 氣: "气", 於: "于", 曆: "历",
  幷: "并", 説: "说", 麵: "面", 臺: "台", 祕: "秘", 稱: "称", 閤: "合", 製: "制",
};

function clean(value = "") {
  return String(value).replace(/<\/?COL(?:\s+[^>]*)?>/gi, "").replace(/\r\n?/g, "\n").trim();
}

export function textKey(value) {
  return clean(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function chineseText(value, japanese) {
  const text = clean(value);
  if (!/\p{Script=Han}/u.test(text) || (textKey(text) === textKey(japanese) && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text))) return "";
  return text;
}

function localizedName(value, japanese) {
  const text = clean(value);
  if (!text || /^[-\s]+$|^#(?:NAME\?|N\/A)$/i.test(text)) return "";
  if (/\p{Script=Han}/u.test(text)) return chineseText(text, japanese);
  if (/^[？?]+$/u.test(text)) return text;
  // The Chinese CSV retains Latin names and symbols for some named game entries.
  return /[a-z0-9]/i.test(text) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? text : "";
}

function readGlossary(glossary) {
  const jobLine = glossary.split(/\r?\n/).find((line) => line.includes("11 職業")) || "";
  const pairs = (text) => [...text.matchAll(/`([^`]+)`(?:\/`[^`]+`)?\s*\(([^()]+)\)/g)].map(([, zh, en]) => [en.trim(), zh]);
  const jobs = Object.fromEntries(pairs(jobLine).map(([en, zh]) => [en.toLowerCase().replace(/ /g, "_"), zh]));
  const glossaryNames = new Map(pairs(glossary));
  const system = Object.fromEntries(Object.entries(SYSTEM_TERMS).map(([key, en]) =>
    [key, glossaryNames.get(en) || [...glossaryNames].find(([name]) => name.startsWith(`${en}，`) || name.startsWith(`${en} /`))?.[1]]));
  if (Object.keys(jobs).length !== 11 || Object.values(system).some((label) => !label)) throw new Error("Incomplete Workbench glossary");
  const preferred = new Map([...glossaryNames].map(([en, zh]) => [textKey(en.split(/[，/]/)[0]), zh]));
  return { jobs, system, preferred };
}

export function localizeTerms(text, terms) {
  let localized = text || "";
  for (const [pattern, key] of SPELLING_RULES) {
    const label = terms?.system[key];
    if (label) localized = localized.replace(pattern, (_match, suffix) => label + (key === "volden" ? suffix : ""));
  }
  return localized.replace(/[遊游][戲戏]要[點点]/g, "Play Points (PP)");
}

function parseGmd(csv) {
  if (!csv) return [];
  const [header, ...rows] = parseCsv(csv);
  const fields = ["Key", "MsgJp", "MsgEn", "GmdPath", "ReadIndex", "ArcPath"].map((name) => header?.indexOf(name) ?? -1);
  if (fields.some((index) => index < 0)) throw new Error("Invalid GMD CSV header");
  return rows.map((row) => fields.map((index) => row[index]));
}

function matchingRow(rows = [], key, jp, arc) {
  const candidates = rows.filter((row) => (!key || !row.key || key === row.key) &&
    (!jp || !row.jp || textKey(jp) === textKey(row.jp)));
  return candidates.find((row) => row.arc === arc && row.key === key) ||
    candidates.find((row) => row.key === key) || candidates[0];
}

function collectRows(raw) {
  const slots = new Map();
  const add = ([key, jp, text, file, readIndex, arc], source, en) => {
    const path = file?.replace(/\\/g, "/").toLowerCase();
    const slot = Number(readIndex);
    if (!path || !readIndex?.toString().trim() || !Number.isSafeInteger(slot) || slot < 0) return;
    const rawNameMatch = path.match(NAME_FILES)?.[1];
    const nameType = rawNameMatch
      ?.replace(/^area\d+_/, "area_")
      .replace(/^(custom_skill_name|normal_skill_name)_\d+$/, "$1");
    const builderInfoType = path.match(BUILDER_INFO_FILES)?.[1] || null;
    const quest = path.match(QUEST_FILE);
    if (!nameType && !builderInfoType && !quest) return;
    const id = `${path}:${slot}`;
    const rows = slots.get(id) || [];
    arc = arc?.replace(/\\/g, "/").toLowerCase();
    const existing = matchingRow(rows, key, jp, arc);
    const zh = source && (nameType ? localizedName : chineseText)(text, jp || existing?.jp);
    if (source && !zh) return;
    const entry = existing || { path, slot, key, jp, arc, nameType, rawNameMatch, builderInfoType, quest };
    if (!existing) rows.push(entry);
    entry.jp ||= jp;
    if (source) {
      if (source >= (entry.priority || 0)) Object.assign(entry, { zh, priority: source });
      if (en && !/\p{Script=Han}/u.test(en)) entry.en ||= clean(en);
    } else {
      entry.en ||= clean(text);
    }
    slots.set(id, rows);
  };
  for (const row of parseGmd(raw.english)) add(row, 0);
  for (const row of parseGmd(raw.chinese)) add(row, 1);
  for (const batch of raw.batches) {
    for (const row of batch) {
      const refs = row.refs || row.arcs?.map((arc) => ({ ...row, ...arc })) || [row];
      for (const ref of refs) {
        add([ref.key, row.jp_text, row.zh_text, row.gmd_path, ref.read_index, ref.arc_path], 2, row.source_text);
      }
    }
  }
  for (const row of parseGmd(raw.supplement)) add(row, 3);
  return slots;
}

function nameIndex(rows) {
  const names = new Map();
  for (const row of rows) {
    for (const name of [row.jp, row.en]) {
      const key = textKey(name);
      if (!key) continue;
      const previous = names.get(key);
      if (!previous || row.priority > previous.priority) names.set(key, row);
      else if (row.priority === previous.priority && row.zh !== previous.zh) {
        names.set(key, { priority: row.priority });
      }
    }
  }
  return names;
}

function questInfo(groups, quest) {
  const files = groups.get(String(quest.id)) || [];
  const sorted = [...files].sort((a, b) =>
    Number(textKey(b.get(0)?.en) === textKey(quest.name)) - Number(textKey(a.get(0)?.en) === textKey(quest.name)) ||
    a.get(0).path.localeCompare(b.get(0).path));
  const file = sorted[0];
  if (!file) return {};
  const title = file.get(0);
  const stepKeys = new Set(quest.steps.map(textKey));
  const objectives = [...file.values()].filter((row) => row.slot > 1 &&
    (stepKeys.has(textKey(row.en)) || (row.key && row.key !== title.key &&
      (row.zh || row.en) && !/^\([a-z|]+\)/i.test(row.en || ""))));
  objectives.sort((a, b) => a.slot - b.slot);
  const stepsZh = objectives.map(({ zh, en }) => zh || en);
  return { titleZh: title.zh || "", descZh: file.get(1)?.zh || "", stepsZh };
}

function compactAliases(raw, zhDict, translations) {
  const used = new Set(JSON.stringify([zhDict.enemy, zhDict.item, zhDict.npc, zhDict.spot, zhDict.stage, zhDict.skill, zhDict.terms, translations]));
  const aliasByTarget = new Map();
  const simplified = new Set();
  for (const { target, alias } of raw?.aliases || []) {
    if (Array.from(target || "").length !== 1 || Array.from(alias || "").length !== 1 || target === alias) continue;
    simplified.add(alias);
    aliasByTarget.set(target, aliasByTarget.has(target) && aliasByTarget.get(target) !== alias ? null : alias);
  }
  const aliases = Object.fromEntries([...aliasByTarget].filter(([target, alias]) =>
    alias && used.has(target) && !simplified.has(target) && !zhDict.charMap?.[target] && !zhDict.charMap?.[alias]));
  for (const [target, alias] of Object.entries(COMMON_SIMPLIFIED)) {
    if (used.has(target) && target !== alias && !zhDict.charMap?.[target]) aliases[target] = alias;
  }
  return aliases;
}

export function buildTranslationIndex(raw, previous) {
  const { preferred, ...terms } = readGlossary(raw.glossary);
  const byType = new Map();
  const questFiles = new Map();
  const builderSlots = new Map();
  for (const rows of collectRows(raw).values()) {
    const row = rows.reduce((best, candidate) => (candidate.priority || 0) > (best.priority || 0) ? candidate : best);
    if (row.zh) row.zh = preferred.get(textKey(row.en)) || localizeTerms(row.zh, terms);
    if (row.rawNameMatch === "ability_name" || /^custom_skill_name_\d+$/.test(row.rawNameMatch || "")) {
      const groupKey = row.rawNameMatch;
      if (!builderSlots.has(groupKey)) builderSlots.set(groupKey, new Map());
      builderSlots.get(groupKey).set(row.slot, row);
    }
    if (row.builderInfoType) {
      if (!builderSlots.has(row.builderInfoType)) builderSlots.set(row.builderInfoType, new Map());
      builderSlots.get(row.builderInfoType).set(row.slot, row);
      continue;
    }
    if (row.nameType) {
      if (!row.zh) continue;
      if (!byType.has(row.nameType)) byType.set(row.nameType, []);
      byType.get(row.nameType).push(row);
    } else if (row.quest) {
      if (!questFiles.has(row.path)) questFiles.set(row.path, new Map());
      questFiles.get(row.path).set(row.slot, row);
    }
  }
  const questGroups = new Map();
  const boardTitles = {};
  for (const file of questFiles.values()) {
    const title = file.get(0);
    if (!title) continue;
    const id = String(Number(title.quest[1]));
    if (!questGroups.has(id)) questGroups.set(id, []);
    questGroups.get(id).push(file);
    if (title.quest[1].startsWith("4") && title.zh && (title.quest[2] === "00" || !boardTitles[id])) boardTitles[id] = title.zh;
  }
  const dict = { terms, sources: TRANSLATION_SOURCES, charMap: previous.charMap };
  const lookup = {};
  for (const [name, tables] of Object.entries(WORD_TABLES)) {
    const rows = tables.flatMap((table) => byType.get(table) || []);
    const unique = new Map();
    for (const row of rows) {
      const ja = clean(row.jp);
      if (ja && (row.priority > (unique.get(ja)?.priority || 0))) unique.set(ja, row);
    }
    const sorted = [...unique].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    dict[name] = Object.fromEntries(sorted.map(([ja, { zh }]) => [ja, zh]));
    if (name === "item") Object.assign(dict[name], ITEM_ZH_OVERRIDES);
    if (sorted.length < Object.keys(previous[name] || {}).length * 0.8) throw new Error(`Incomplete online translation dictionary: ${name}`);
    lookup[name] = nameIndex(rows);
  }
  const serverArchiveQuestIds = new Set();
  for (const row of raw.serverArchives || []) {
    const p = row.gmd_path?.replace(/\\/g, "/").toLowerCase();
    const m = p?.match(QUEST_FILE);
    if (m) serverArchiveQuestIds.add(String(Number(m[1])));
  }
  const builderTexts = { abilities: {}, customSkills: {} };
  const abNames = builderSlots.get("ability_name") || new Map();
  const abInfos = builderSlots.get("ability_info") || new Map();
  for (const [slot, row] of abNames.entries()) {
    const m = /^ABILITY_NAME_(\d+)$/i.exec(row.key || "");
    if (!m) continue;
    const id = String(Number(m[1]));
    const info = abInfos.get(slot);
    builderTexts.abilities[id] = {
      zh: row.zh || "",
      ja: clean(row.jp || ""),
      en: clean(row.en || ""),
      descZh: info?.zh || "",
    };
  }
  for (let j = 1; j <= 11; j++) {
    const pad = String(j).padStart(2, "0");
    const names = builderSlots.get(`custom_skill_name_${pad}`) || new Map();
    const infos = builderSlots.get(`custom_skill_info_${pad}`) || new Map();
    const list = [];
    for (const [slot, row] of [...names.entries()].sort(([a], [b]) => a - b)) {
      const zh = row.zh || "";
      const ja = clean(row.jp || "");
      const en = clean(row.en || "");
      if (!zh && !ja && !en) continue;
      if (/^(?:ダミー|テスト|dummy|test|none|-+)$/i.test(ja || en || zh)) continue;
      const keyMatch = /^CUSTOM_SKILL_NAME_\d+_(\d+)$/i.exec(row.key || "");
      const info = infos.get(slot);
      list.push({
        id: keyMatch ? String(Number(keyMatch[1])) : `${pad}_${slot}`,
        slot,
        zh: zh || ja || en,
        ja,
        en,
        descZh: info?.zh || "",
      });
    }
    builderTexts.customSkills[pad] = list;
  }

  return { dict, lookup, questGroups, boardTitles, serverArchiveQuestIds, builderTexts, aliases: raw.aliases };
}

function customQuestCategory(id) {
  if (/^50901/.test(id)) return "seasonal_exm";
  if (/^50902/.test(id)) return "collab_exm";
  if (/^60301/.test(id)) return "seasonal";
  return "custom";
}

export function extractTranslations(index, quests, items, npcNames) {
  const { dict: zhDict, lookup, questGroups, boardTitles, serverArchiveQuestIds, builderTexts, aliases } = index;
  const baseQuestIds = new Set(quests.map((quest) => String(quest.id)));
  const customQuests = [];
  for (const id of [...(serverArchiveQuestIds || [])].sort((a, b) => Number(a) - Number(b))) {
    if (baseQuestIds.has(id)) continue;
    const files = questGroups.get(id) || [];
    const file = [...files].sort((a, b) => a.get(0).path.localeCompare(b.get(0).path))[0];
    if (!file) continue;
    const title = file.get(0);
    if (!title?.zh) continue;
    const desc = file.get(1);
    const stepsZh = [...file.values()]
      .filter((row) => row.slot > 1 && (row.zh || row.en))
      .sort((a, b) => a.slot - b.slot)
      .map((row) => row.zh || row.en);
    customQuests.push({
      id,
      category: customQuestCategory(id),
      titleZh: title.zh,
      titleOrig: clean(title.jp || title.en || ""),
      descZh: desc?.zh || "",
      stepsZh,
    });
  }
  const enemyAliases = Object.fromEntries([...lookup.enemy].filter(([key, row]) => row.zh && textKey(row.en) === key)
    .map(([key, row]) => [key, row.zh]));
  const translations = {
    sources: TRANSLATION_SOURCES,
    quests: Object.fromEntries(quests.map((quest) => [`${quest.id}:${quest.group}`, questInfo(questGroups, quest)])),
    boardTitles, customQuests, builderTexts, enemyAliases, items: {}, npcs: {}, charMap: {},
  };
  const itemNames = lookup.item;
  for (const [id, { ja, en }] of items) {
    if (ITEM_ZH_OVERRIDES[ja]) {
      translations.items[id] = { zh: ITEM_ZH_OVERRIDES[ja] };
      continue;
    }
    const prior = zhDict.item?.[ja];
    const row = itemNames.get(textKey(ja))?.zh ? itemNames.get(textKey(ja)) : itemNames.get(textKey(en));
    if (row?.zh && (!prior || row.priority > 1)) translations.items[id] = { zh: row.zh, ...(!ja && row.jp ? { ja: row.jp } : {}) };
    const [expected, localZh] = LOCAL_GEAR[id] || [];
    if (!prior && !translations.items[id] && en === expected) translations.items[id] = { zh: localZh };
  }
  const npcIndex = lookup.npc;
  const questNpcs = quests.map(({ npc }) => ({ en: npc.name, ja: "" }));
  for (const { en, ja } of [...npcNames, ...questNpcs]) {
    const key = textKey(en);
    const row = npcIndex.get(textKey(ja))?.zh ? npcIndex.get(textKey(ja)) : npcIndex.get(key);
    if (key && row?.zh && (!zhDict.npc?.[ja] || row.priority > 1)) translations.npcs[key] ??= row.zh;
  }
  translations.charMap = compactAliases(aliases, zhDict, translations);
  return translations;
}

export function questWithTranslation(quest, translations) {
  const { titleZh = "", descZh = "", stepsZh = [] } = translations.quests[`${quest.id}:${quest.group}`] || {};
  return {
    ...quest, nameZh: titleZh, descZh, stepsZh,
    npc: { ...quest.npc, zh: translations.npcs[textKey(quest.npc.name)] || quest.npc.zh },
  };
}
