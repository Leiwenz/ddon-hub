import { REVIVAL_HOME, parseRevivalCard, revivalPage } from "../../src/news-parser.mjs";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export const UA = "Mozilla/5.0 (compatible; ddon-hub-sync/2.0)";

export const REVIVAL_BASE = "https://live.ddon.org/datas/";
export const RISING_BASE =
  "https://raw.githubusercontent.com/edelarrow/map-spawns/refs/heads/main/";
export const LEGACY_BASE = "https://legacyddon.com/api/";
export const LEGACY_BOARD_URL = "https://legacyddon.com/rpc/light-quests";
export const REFERENCE_ARCHIVE = "https://codeload.github.com/pacampbell/ddon-reference/tar.gz/refs/heads/master";
export const MAP_BASE =
  "https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/resources/";
export const MAP_ASSET_TREE =
  "https://api.github.com/repos/edelarrow/ddo-map-viewer-normal-channels/git/trees/main?recursive=1";
const MAP_REPO = "https://github.com/edelarrow/ddo-map-viewer-normal-channels";
const TRANSLATION_BASE = "https://raw.githubusercontent.com/Sapphiratelaemara/DDON-translation/main/";
const WORKBENCH_DIR = "tools/supplement_data";
const WORKBENCH_BASE = `https://raw.githubusercontent.com/Leiwenz/ddon-zh-hant-workbench/main/${WORKBENCH_DIR}/`;
const WORKBENCH_ARCHIVE = "https://codeload.github.com/Leiwenz/ddon-zh-hant-workbench/tar.gz/refs/heads/main";
export const TRANSLATION_SOURCES = {
  english: `${TRANSLATION_BASE}English/gmd.csv`,
  chinese: `${TRANSLATION_BASE}Traditional%20Chinese/gmd.csv`,
  supplement: `${WORKBENCH_BASE}gmd_supplement.csv`,
  glossary: `${WORKBENCH_BASE}glossary.md`,
};
export const ARROWGENE_ITEMLIST =
  "https://raw.githubusercontent.com/sebastian-heinz/Arrowgene.DragonsDogmaOnline/refs/heads/develop/Arrowgene.Ddon.Shared/Files/Assets/itemlist.csv";
export const ARROWGENE_SKILL_DATA =
  "https://raw.githubusercontent.com/sebastian-heinz/Arrowgene.DragonsDogmaOnline/refs/heads/develop/Arrowgene.Ddon.Shared/Files/Assets/SkillData.json";

export const FORMAL_STAGE_ZH = {
  "200": "白龍神殿雷澤",
  "201": "謁見之庁",
  "202": "工房",
  "203": "港洞",
  "307": "民宅",
};

export const MANUAL_COORDS = {
  "374": { xy: [190, 309], continent: "芬達姆" },
};

const BRACKET_RE = /\s*[（(][^）)]*[）)]/g;
const SUFFIX_RE =
  /\s*(?:・|　|\s)(?:軽装|女性|男性|フード付き|異なる骨|ファイター|ソーサラー|ハンター|プリースト|シーカー|ウォリアー)$/;

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function parseCsvObjects(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().replace(/^#+/, ""));
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0 || (r.length === 1 && !r[0].trim())) continue;
    const obj = {};
    for (let j = 0; j < header.length; j++) {
      obj[header[j]] = r[j] ?? "";
    }
    out.push(obj);
  }
  return out;
}

function githubContentsUrl(url) {
  const raw = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+\/[\w.-]+)\/(?:refs\/heads\/)?(main|master|develop|[a-f0-9]{40})\/([^?#]+)$/.exec(url);
  if (!raw) return null;
  return `https://api.github.com/repos/${raw[1]}/contents/${raw[3]}?ref=${raw[2]}`;
}

async function fetchSource(
  url,
  { cacheDir = null, cacheKey = null, retries = 3, timeoutMs = 60000, optional = false, headers = {} } = {},
  decode
) {
  const cachePath =
    cacheDir && cacheKey ? path.join(cacheDir, cacheKey.replace(/[^a-zA-Z0-9._-]/g, "_")) : null;
  if (cachePath && fs.existsSync(cachePath) && fs.statSync(cachePath).size > 16) {
    try {
      return decode(fs.readFileSync(cachePath));
    } catch {
      console.warn(`[warn] invalid debug cache for ${cacheKey}, fetching again`);
    }
  }

  async function download(target, requestHeaders) {
    const res = await fetch(target, {
      headers: { "user-agent": UA, ...requestHeaders },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw Object.assign(new Error(`HTTP ${res.status} for ${target}`), { status: res.status });
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const result = decode(bytes);
    if (cachePath) {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, bytes);
    }
    return result;
  }

  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await download(url, { accept: "*/*", ...headers });
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }

  // Raw occasionally returns 5xx for an otherwise available file. Keep the
  // repository, branch and encoded path unchanged and reuse the same decoder.
  const contentsUrl = githubContentsUrl(url);
  if (contentsUrl && (lastErr?.status >= 500 || lastErr?.name === "TimeoutError" || lastErr?.cause?.code)) {
    try {
      const result = await download(contentsUrl, { accept: "application/vnd.github.raw+json" });
      console.log(`  ✓ GitHub Contents fallback for ${cacheKey || url}`);
      return result;
    } catch (err) {
      lastErr = new Error(`${lastErr.message}; Contents API: ${err.message}`, { cause: err });
    }
  }
  if (optional) {
    console.warn(`[warn] optional fetch failed: ${url} (${lastErr?.message || lastErr})`);
    return null;
  }
  throw new Error(`Failed to fetch ${url} after ${retries} attempts: ${lastErr?.message || lastErr}`);
}

export function fetchText(url, opts) {
  return fetchSource(url, opts, (bytes) => bytes.toString("utf8").replace(/^\uFEFF/, ""));
}

export function fetchJson(url, opts) {
  return fetchSource(url, opts, (bytes) => JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")));
}

export async function fetchMapAssetTree(fetchOpts) {
  const tree = await fetchJson(MAP_ASSET_TREE, fetchOpts("map-asset-tree.json", { optional: true, retries: 1, timeoutMs: 12000 }));
  if (Array.isArray(tree?.tree) && !tree.truncated) return { ...tree, source: MAP_ASSET_TREE };
  const page = await fetchText(`${MAP_REPO}/tree/main`, fetchOpts("map-asset-main.html", { timeoutMs: 20000 }));
  const revision = page.match(/"currentOid":"([a-f0-9]{40})"/)?.[1];
  if (!revision) throw new Error("Cannot resolve current map asset revision");
  const source = `${MAP_REPO}/tree-list/${revision}`;
  const listing = await fetchJson(source, fetchOpts(`map-asset-${revision}.json`, {
    timeoutMs: 20000, headers: { accept: "application/json", "x-requested-with": "XMLHttpRequest" },
  }));
  if (!Array.isArray(listing?.paths) || listing.paths.filter((name) => name.startsWith("images/icons/large/")).length < 2000) {
    throw new Error("Incomplete map asset file list");
  }
  return { source, tree: listing.paths.map((path) => ({ path })) };
}

const RISING_ARCHIVE = "https://codeload.github.com/edelarrow/map-spawns/tar.gz/refs/heads/main";
const RISING_CHANNELS = [
  ["normal", "Normal Channels", "normal"],
  ["channel4", "Channel 4", "ch4"],
];
const RISING_FILES = {
  spawn: "EnemySpawn.json",
  gather: "GatheringItem.csv",
  shops: "Shop.json",
  spec: "SpecialShops.json",
};

function decodeRisingFile(kind, bytes) {
  const text = textEntry(bytes);
  if (kind === "gather") {
    if (!/^#?StageId,LayerNo,GroupId,/.test(text)) throw new Error("Invalid Rising gathering header");
    return text;
  }
  const data = JSON.parse(text);
  const rows = kind === "spawn" ? data?.enemies : kind === "spec" ? data?.shops : data;
  if (!Array.isArray(rows) || !rows.length || (kind === "spawn" && !Array.isArray(data.dropsTables))) {
    throw new Error("Incomplete Rising file: " + RISING_FILES[kind]);
  }
  return data;
}

function readRisingArchive(bytes) {
  const files = new Map();
  for (const [path, entry] of readTar(bytes)) {
    files.set(path.slice(path.indexOf("/") + 1), entry);
  }
  const channels = {};
  for (const [key, folder] of RISING_CHANNELS) {
    channels[key] = {};
    for (const [kind, file] of Object.entries(RISING_FILES)) {
      const path = folder + "/" + file;
      const entry = files.get(path);
      if (!entry?.length) throw new Error("Missing Rising file: " + path);
      channels[key][kind] = decodeRisingFile(kind, entry);
    }
  }
  return channels;
}

export async function fetchRisingChannels(fetchOpts) {
  // Fetch both variants at one revision. If the archive fails, use the
  // existing per-file URLs for all eight files, never a mix of both sources.
  const archive = await fetchSource(RISING_ARCHIVE,
    fetchOpts("rising-channels.tar.gz", { optional: true, retries: 2 }), readRisingArchive);
  if (archive) return archive;
  const result = {};
  for (const [key, folder, suffix] of RISING_CHANNELS) {
    const entries = await Promise.all(Object.entries(RISING_FILES).map(async ([kind, file]) => {
      const raw = RISING_BASE + encodeURIComponent(folder) + "/" + file;
      const extension = kind === "gather" ? "csv" : "json";
      const opts = fetchOpts(`rising-${kind}-${suffix}.${extension}`);
      return [kind, await fetchSource(raw, opts, bytes => decodeRisingFile(kind, bytes))];
    }));
    result[key] = Object.fromEntries(entries);
  }
  return result;
}

function textEntry(bytes) {
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}

function decodeGmd(bytes) {
  const csv = textEntry(bytes);
  const header = csv.split("\n", 1)[0].trim();
  if (!/^#?Index,Key,MsgJp,MsgEn,GmdPath,/.test(header) ||
      !header.split(",").includes("ArcPath") || !header.split(",").includes("ReadIndex")) {
    throw new Error("Invalid GMD CSV header");
  }
  return csv;
}

function readWorkbenchArchive(bytes) {
  const batches = new Map();
  let supplement, aliases, glossary;
  for (const [filename, entry] of readTar(bytes)) {
    const relative = filename.slice(filename.indexOf("/") + 1);
    if (!relative.startsWith(WORKBENCH_DIR + "/")) continue;
    const path = relative.slice(WORKBENCH_DIR.length + 1);
    if (/^batch_[\w-]+\.json$/.test(path)) {
      const rows = JSON.parse(textEntry(entry));
      if (path.endsWith("_audit.json") && !Array.isArray(rows)) continue;
      if (!Array.isArray(rows)) throw new Error("Invalid batch " + relative);
      batches.set(path, rows);
    } else if (path === "gmd_supplement.csv") {
      try { supplement = decodeGmd(entry); } catch { /* retry via Raw below */ }
    } else if (path === "fonts/simplified_alias_map.json") {
      try { aliases = JSON.parse(textEntry(entry)); } catch { /* retry via Raw below */ }
    } else if (path === "glossary.md") {
      glossary = textEntry(entry);
    }
  }
  if (!batches.size) throw new Error("Workbench archive contains no batches");
  return {
    supplement, aliases, glossary,
    list: [...batches.keys()].sort().map(name => batches.get(name)),
    serverArchives: batches.get("batch_e_server_archives.json") || [],
  };
}

export async function fetchTranslations(fetchOpts) {
  const opts = (name, timeoutMs = 25000) => fetchOpts(name, { optional: true, timeoutMs, retries: 2 });
  const [english, chinese, archive] = await Promise.all([
    fetchSource(TRANSLATION_SOURCES.english, opts("gmd-en.csv", 45000), decodeGmd),
    fetchSource(TRANSLATION_SOURCES.chinese, opts("gmd-zh-hant.csv", 45000), decodeGmd),
    fetchSource(WORKBENCH_ARCHIVE, opts("workbench.tar.gz", 45000), readWorkbenchArchive),
  ]);
  // Use one workbench revision for batches, supplemental CSV, aliases and glossary.
  // Older archives may lack an auxiliary file. Fetch only the missing pieces.
  const [supplement, aliases, glossary] = archive ? await Promise.all([
    archive.supplement || fetchSource(TRANSLATION_SOURCES.supplement, opts("gmd-supplement.csv"), decodeGmd),
    Array.isArray(archive.aliases?.aliases) ? archive.aliases :
      fetchJson(WORKBENCH_BASE + "fonts/simplified_alias_map.json", opts("workbench-aliases.json")),
    archive.glossary?.includes("11 職業") ? archive.glossary :
      fetchText(TRANSLATION_SOURCES.glossary, opts("workbench-glossary.md")),
  ]) : [];
  return {
    english, chinese, supplement, batches: archive?.list || [], serverArchives: archive?.serverArchives || [],
    aliases, glossary,
    complete: Boolean(english && chinese && supplement && archive?.list?.length && Array.isArray(aliases?.aliases) &&
      glossary?.includes("11 職業")),
  };
}

export async function fetchRevivalEvents(fetchOpts) {
  const html = await fetchText(REVIVAL_HOME, fetchOpts("revival-home.html", { optional: true, timeoutMs: 20000, retries: 2 }));
  if (!html) return [];
  const { scripts } = revivalPage(html);
  const cards = await mapConcurrent(scripts, 4, async (item) => {
    const file = "revival-card-" + item.id.replaceAll("/", "-") + ".js";
    const raw = await fetchText(item.script, fetchOpts(file, { optional: true, timeoutMs: 15000, retries: 1 }));
    return parseRevivalCard(raw, item);
  });
  return cards.filter(Boolean);
}

function tarText(bytes) {
  return bytes.toString("utf8").replace(/\0.*$/s, "");
}

function paxPath(bytes) {
  let result;
  for (let offset = 0; offset < bytes.length;) {
    const space = bytes.indexOf(32, offset);
    const length = Number(bytes.toString("ascii", offset, space));
    if (space < 0 || !Number.isSafeInteger(length) || offset + length <= space || offset + length > bytes.length) {
      throw new Error("Invalid PAX record in reference archive");
    }
    const record = bytes.toString("utf8", space + 1, offset + length - 1);
    if (record.startsWith("path=")) result = record.slice(5);
    offset += length;
  }
  return result;
}

function* readTar(compressed) {
  const tar = gunzipSync(compressed, { maxOutputLength: 96 * 1024 * 1024 });
  let longName;
  let extendedName;
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const sizeField = tarText(header.subarray(124, 136)).trim();
    const size = /^[0-7]+$/.test(sizeField) ? Number.parseInt(sizeField, 8) : NaN;
    const start = offset + 512;
    if (!Number.isSafeInteger(size) || start + size > tar.length) throw new Error("Invalid reference tar member size");
    const content = tar.subarray(start, start + size);
    offset = start + Math.ceil(size / 512) * 512;
    const type = header[156];
    if (type === 76) {
      longName = tarText(content);
      continue;
    }
    if (type === 120) {
      extendedName = paxPath(content);
      continue;
    }
    const prefix = header.toString("ascii", 257, 263) === "ustar\0" ? tarText(header.subarray(345, 500)) : "";
    const name = extendedName ?? longName ?? [prefix, tarText(header.subarray(0, 100))].filter(Boolean).join("/");
    longName = extendedName = undefined;
    if (type === 0 || type === 48) yield [name, content];
  }
}

export function readReferenceArchive(compressed) {
  const entries = new Map();
  for (const [name, content] of readTar(compressed)) {
    const match = name.match(/^(?:[^/]+\/)?(data\/(?:items|main_quest|world_quest|personal_quest)\/.+\.json)$/);
    if (!match) continue;
    try {
      entries.set(match[1], JSON.parse(content.toString("utf8").replace(/^\uFEFF/, "")));
    } catch (error) {
      throw new Error(`Invalid reference JSON: ${name}`, { cause: error });
    }
  }
  if (!entries.size) throw new Error("Reference archive contains no catalogue records");
  return entries;
}

export function fetchReferenceArchive(opts) {
  return fetchSource(REFERENCE_ARCHIVE, opts, readReferenceArchive);
}

export async function mapConcurrent(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

export function formatEnemyId(value) {
  if (typeof value === "string" && value.startsWith("0x")) {
    return "0x" + value.slice(2).toUpperCase().padStart(6, "0");
  }
  const num = Number(value);
  return "0x" + (num >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

export function lookupNameEntry(mapping, key) {
  const row = mapping?.[key];
  if (row && typeof row === "object") {
    return {
      ja: String(row.jp || row.ja || "").trim(),
      en: String(row.en || "").trim(),
    };
  }
  if (typeof row === "string") {
    return { ja: row.trim(), en: "" };
  }
  return { ja: "", en: "" };
}

export function resolveMonsterZh(jp, zhEnemy) {
  if (!jp) return "";
  if (zhEnemy[jp]) return zhEnemy[jp];
  let cand = jp.replace(BRACKET_RE, "").trim();
  if (zhEnemy[cand]) return zhEnemy[cand];
  for (let i = 0; i < 3; i++) {
    const stripped = cand.replace(SUFFIX_RE, "").trim();
    if (stripped === cand) break;
    cand = stripped;
    if (zhEnemy[cand]) return zhEnemy[cand];
  }
  const head = cand.split(/[・\s　]/)[0];
  return zhEnemy[head] || "";
}

export function resolveStageZh(jp, zhSpot, zhStage) {
  if (!jp) return "";
  return zhSpot[jp] || zhStage[jp] || "";
}

export function continentOfArea(areaId) {
  const a = Number.parseInt(String(areaId ?? ""), 10);
  if (!Number.isFinite(a)) return "";
  if (a === 13) return "魔赤島";
  if (a === 24) return "黒咒迷宮";
  if (a >= 14 && a <= 17) return "芬達姆";
  if (a >= 18 && a <= 23) return "阿卡謝蘭";
  if (a >= 1 && a <= 13) return "雷斯塔尼亞";
  return "";
}

export function toGrid(wx, wz, v) {
  const sc = v.scale;
  const scz = v.scale_z || sc;
  return [
    Math.floor((v.center_x + wx * sc) / 10),
    Math.floor((v.center_y + wz * scz) / 10),
  ];
}

export function inMapRange(gx, gy, v) {
  return (
    gx >= 0 &&
    gx <= Math.floor(v.img_width / 10) &&
    gy >= 0 &&
    gy <= Math.floor(v.img_height / 10)
  );
}

export function findContainingField(wx, wz, mapParams) {
  let best = null;
  let bestArea = Infinity;
  for (const [field, v] of Object.entries(mapParams || {})) {
    if (!v || !v.scale || v.center_x == null || v.center_y == null) continue;
    const sc = v.scale;
    const scz = v.scale_z || sc;
    const x0 = (0 - v.center_x) / sc;
    const x1 = (v.img_width - v.center_x) / sc;
    const z0 = (0 - v.center_y) / scz;
    const z1 = (v.img_height - v.center_y) / scz;
    if (
      wx < Math.min(x0, x1) ||
      wx > Math.max(x0, x1) ||
      wz < Math.min(z0, z1) ||
      wz > Math.max(z0, z1)
    ) {
      continue;
    }
    const area = (v.img_width || 0) * (v.img_height || 0);
    if (area < bestArea) {
      bestArea = area;
      best = field;
    }
  }
  return best;
}

export function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data), "utf8");
    fs.renameSync(tmpPath, filePath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}
