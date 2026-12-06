const RAW_ASSET_BASE =
  "https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/";

const cache = {
  meta: null,
  mapMeta: null,
  craft: null,
  skills: null,
  servers: new Map(),
  enemyPos: new Map(),
};

const inflight = new Map();

async function fetchJsonOnce(key, url) {
  if (inflight.has(key)) return inflight.get(key);
  const p = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res.json();
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function loadMeta() {
  if (!cache.meta) {
    cache.meta = await fetchJsonOnce("meta", "./data/meta.json");
  }
  return cache.meta;
}

export async function loadMapMeta() {
  if (!cache.mapMeta) {
    cache.mapMeta = await fetchJsonOnce("map-meta", "./data/map-meta.json");
  }
  return cache.mapMeta;
}

export async function loadServerPack(serverKey) {
  if (!cache.servers.has(serverKey)) {
    const data = await fetchJsonOnce(`server:${serverKey}`, `./data/server-${serverKey}.json`);
    cache.servers.set(serverKey, data);
  }
  return cache.servers.get(serverKey);
}

export async function loadCraft() {
  if (!cache.craft) {
    cache.craft = await fetchJsonOnce("craft", "./data/craft.json");
  }
  return cache.craft;
}

export async function loadSkills() {
  if (!cache.skills) {
    cache.skills = await fetchJsonOnce("skills", "./data/skills.json");
  }
  return cache.skills;
}

export async function loadEnemyPositions(stageNo) {
  const key = String(stageNo);
  if (cache.enemyPos.has(key)) return cache.enemyPos.get(key);
  const subPath = `resources/enemyPositions/${encodeURIComponent(key)}.json`;
  let data = null;
  try {
    const res = await fetch(`/api/map-asset/${subPath}`);
    if (res.ok) data = await res.json();
  } catch {
    // fallback below
  }
  if (!data) {
    try {
      const res2 = await fetch(`${RAW_ASSET_BASE}${subPath}`);
      if (res2.ok) data = await res2.json();
    } catch {
      data = null;
    }
  }
  if (data) cache.enemyPos.set(key, data);
  return data;
}

export function mapImageUrls(imgFile) {
  const subPath = `images/maps/${imgFile}`;
  return {
    primary: `/api/map-asset/${subPath}`,
    fallback: `${RAW_ASSET_BASE}${subPath}`,
  };
}

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function foldText(text, charMap) {
  if (!text) return "";
  const s = String(text);
  if (!charMap) return s.toLowerCase();
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    out += charMap[ch] || ch;
  }
  return out.toLowerCase();
}

export function starMarks(n) {
  return n > 0 ? "★".repeat(Math.min(n, 4)) : "";
}

export function monsterDisplayName(meta, mid) {
  const row = meta?.monsters?.[mid];
  if (!row) return { zh: mid, ja: "", en: "", label: mid };
  const main = row.zh || row.ja || row.en || mid;
  const sub = row.zh && row.ja && row.ja !== row.zh ? row.ja : row.en || "";
  return { zh: row.zh || "", ja: row.ja || "", en: row.en || "", label: main, sub };
}

export function stageDisplayName(meta, sid) {
  const row = meta?.stages?.[String(sid)];
  if (!row) return { zh: String(sid), ja: "", en: "", label: String(sid) };
  const main = row.zh || row.ja || row.en || String(sid);
  const sub = row.ja && row.ja !== main ? row.ja : "";
  return { zh: row.zh || "", ja: row.ja || "", en: row.en || "", label: main, sub };
}

export function itemDisplay(meta, craft, iid) {
  const key = String(iid);
  const starBase = craft?.starBase || {};
  const starOf = craft?.starOf || {};
  const baseId = starBase[key] || key;
  const star = starOf[key] || 0;
  const stars = starMarks(star);
  const row = meta?.itemNames?.[baseId] || meta?.itemNames?.[key] || {};
  const name = row.zh || row.ja || row.en || key;
  const ja = row.ja ? row.ja + stars : "";
  return {
    id: key,
    label: name + stars,
    jaLabel: ja,
    zh: row.zh ? row.zh + stars : "",
    ja,
    en: row.en ? row.en + stars : "",
    star,
  };
}

export function chanceText(value) {
  const chance = Number(value);
  if (!Number.isFinite(chance) || chance <= 0) return "0%";
  const pct =
    chance <= 1 ? Math.round(chance * 1000) / 10 : Math.min(100, Math.round(chance * 10) / 10);
  return `${pct}%`;
}

const WALLET_LABELS = {
  1: "金币",
  2: "裂隙点数 (RP)",
  3: "血晶 (BO)",
  9: "高阶血晶 (HO)",
  15: "银龙印",
  16: "红龙印",
};

export function walletLabel(w) {
  return WALLET_LABELS[w] || (w != null ? `货币 #${w}` : "金币");
}

export function toast(msg, isError = false) {
  const host = document.getElementById("toast");
  if (!host) return;
  const el = document.createElement("div");
  if (isError) el.className = "err";
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

export function buildHash(route, query = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && String(v) !== "") {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return `#${route}${qs ? `?${qs}` : ""}`;
}

function scrollBoxOf(row) {
  return row.closest(".tableWrap") || document.scrollingElement;
}

function scrollBack(row, anchorTop) {
  if (row) scrollBoxOf(row).scrollTop += row.getBoundingClientRect().top - anchorTop;
}

export function renderAnchored(row, render) {
  const parent = row.parentElement;
  const index = Array.from(parent.rows).filter((entry) => !entry.classList.contains("detailRow")).indexOf(row);
  const anchorTop = row.getBoundingClientRect().top;
  render();
  const fresh = Array.from(parent.rows).filter((entry) => !entry.classList.contains("detailRow"))[index];
  scrollBack(fresh, anchorTop);
}
