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

async function fetchSource(
  url,
  { cacheDir = null, cacheKey = null, retries = 3, timeoutMs = 60000, optional = false, headers = {} } = {},
  decode
) {
  const cachePath =
    cacheDir && cacheKey ? path.join(cacheDir, cacheKey.replace(/[^a-zA-Z0-9._-]/g, "_")) : null;
  if (cachePath && fs.existsSync(cachePath) && fs.statSync(cachePath).size > 16) {
    return decode(fs.readFileSync(cachePath));
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": UA, accept: "*/*", ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      const result = decode(bytes);
      if (cachePath) {
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(cachePath, bytes);
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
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

export async function fetchTranslations(fetchOpts) {
  const opts = (name, timeoutMs = 25000) => fetchOpts(name, { optional: true, timeoutMs, retries: 2 });
  const fetchGmd = (url, options) => fetchSource(url, options, (bytes) => {
    const csv = bytes.toString("utf8").replace(/^\uFEFF/, "");
    if (!/^#?Index,Key,MsgJp,MsgEn,GmdPath,.*\bReadIndex\b/.test(csv)) {
      throw new Error("Invalid GMD CSV header");
    }
    return csv;
  });
  const [english, chinese, supplement, archive, aliases, glossary] = await Promise.all([
    fetchGmd(TRANSLATION_SOURCES.english, opts("gmd-en.csv", 45000)),
    fetchGmd(TRANSLATION_SOURCES.chinese, opts("gmd-zh-hant.csv", 45000)),
    fetchGmd(TRANSLATION_SOURCES.supplement, opts("gmd-supplement.csv")),
    fetchSource(WORKBENCH_ARCHIVE, opts("workbench.tar.gz", 45000), (bytes) => {
      const batches = new Map();
      for (const [filename, entry] of readTar(bytes)) {
        const relative = filename.slice(filename.indexOf("/") + 1);
        if (!/^tools\/supplement_data\/batch_[\w-]+\.json$/.test(relative)) continue;
        const rows = JSON.parse(entry.toString("utf8").replace(/^\uFEFF/, ""));
        if (relative.endsWith("_audit.json") && !Array.isArray(rows)) continue;
        if (!Array.isArray(rows)) throw new Error(`Invalid batch ${relative}`);
        batches.set(relative, rows);
      }
      if (!batches.size) throw new Error("Workbench archive contains no batches");
      const sortedNames = [...batches.keys()].sort();
      return {
        list: sortedNames.map((name) => batches.get(name)),
        serverArchives: batches.get("tools/supplement_data/batch_e_server_archives.json") || [],
      };
    }),
    fetchJson(`${WORKBENCH_BASE}fonts/simplified_alias_map.json`, opts("workbench-aliases.json")),
    fetchText(TRANSLATION_SOURCES.glossary, opts("workbench-glossary.md")),
  ]);
  return {
    english, chinese, supplement, batches: archive?.list || [], serverArchives: archive?.serverArchives || [],
    aliases, glossary,
    complete: Boolean(english && chinese && supplement && archive?.list?.length && Array.isArray(aliases?.aliases) &&
      glossary?.includes("11 職業")),
  };
}

function extractBalancedJsonObject(text, fromIndex) {
  const start = text.indexOf("{", fromIndex);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === inStr) inStr = false;
    } else if (ch === "\"" || ch === "'") {
      inStr = ch;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export async function fetchRevivalEvents(fetchOpts) {
  const origin = "https://live.ddon.org/";
  const html = await fetchText(origin, fetchOpts("revival-home.html", { optional: true, timeoutMs: 20000, retries: 2 }));
  if (!html) return [];
  const hrefs = [...new Set([...html.matchAll(/href="(news[^"]*\.html)"/gi)].map((m) => m[1]))];
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const hrefByKey = new Map(hrefs.map((href) => [norm(href.replace(/^news-?/i, "").replace(/\.html$/i, "")), href]));
  const cardScripts = [...new Set(html.match(/news\/[A-Za-z0-9_/-]+\/card\.js/g) || [])];
  const cards = await mapConcurrent(cardScripts, 4, async (scriptPath) => {
    const slug = scriptPath.replace(/^news\//, "").replace(/\/card\.js$/, "");
    const raw = await fetchText(
      `${origin}${scriptPath}`,
      fetchOpts(`revival-card-${slug.replace(/\//g, "-")}.js`, { optional: true, timeoutMs: 15000, retries: 1 })
    );
    if (!raw) return null;
    const cardIdx = raw.indexOf("CARD:");
    if (cardIdx < 0) return null;
    const objText = extractBalancedJsonObject(raw, cardIdx);
    if (!objText) return null;
    let parsed;
    try {
      parsed = JSON.parse(objText);
    } catch {
      return null;
    }
    const lang = parsed.zh || parsed.en;
    if (!lang?.title) return null;
    const start = raw.match(/START:\s*new Date\(['"]([^'"]+)['"]\)/)?.[1] || null;
    const end = raw.match(/END:\s*new Date\(['"]([^'"]+)['"]\)/)?.[1] || null;
    const matchedHref = hrefByKey.get(norm(slug));
    return {
      id: slug,
      tag: String(lang.tag || "").trim(),
      title: String(lang.title || "").trim(),
      titleEn: String(parsed.en?.title || "").trim(),
      summary: String(lang.text || "").trim(),
      start,
      end,
      url: matchedHref ? `${origin}${matchedHref}` : origin,
    };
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
