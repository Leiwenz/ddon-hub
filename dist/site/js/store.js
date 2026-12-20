const RAW_ASSET_BASE =
  "https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/";

const cache = {
  meta: null,
  mapMeta: null,
  craft: null,
  skills: null,
  equipment: null,
  quests: null,
  builder: null,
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

export async function loadEquipment() {
  if (!cache.equipment) {
    const data = await fetchJsonOnce("equipment", "./data/equipment.json");
    if (cache.equipment) return cache.equipment;
    const byId = new Map();
    for (const item of data.items) {
      byId.set(item.id, item);
      for (const { id } of item.tiers) byId.set(id, item);
    }
    cache.equipment = { ...data, byId };
  }
  return cache.equipment;
}

export async function loadQuests() {
  if (!cache.quests) cache.quests = await fetchJsonOnce("quests", "./data/quests.json");
  return cache.quests;
}

export async function loadBuilder() {
  if (!cache.builder) {
    const data = await fetchJsonOnce("builder", "./data/builder.json");
    if (cache.builder) return cache.builder;
    const crestById = new Map((data.crests || []).map((c) => [c.id, c]));
    const abilityById = new Map((data.abilities || []).map((a) => [a.id, a]));
    cache.builder = { ...data, crestById, abilityById };
  }
  return cache.builder;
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

function assetUrls(subPath) {
  return {
    primary: `/api/map-asset/${subPath}`,
    fallback: `${RAW_ASSET_BASE}${subPath}`,
  };
}

export function mapImageUrls(imgFile) {
  return assetUrls(`images/maps/${imgFile}`);
}

export function equipIconUrls(iconId, size = "large") {
  const id = Number(iconId);
  if (!Number.isSafeInteger(id) || id <= 0 || id >= 1000000) return null;
  const directory = size === "small" ? "small" : "large";
  return assetUrls(`images/icons/${directory}/ii${String(id).padStart(6, "0")}.png`);
}

const JOB_ICON_KEYS = new Set([
  "fighter", "warrior", "hunter", "priest", "shieldsage", "sorcerer", "seeker", "elementarcher",
  "alchemist", "spiritlancer", "highscepter",
]);

export function jobIconUrls(jobKey) {
  const slug = String(jobKey || "").replace(/_/g, "").toLowerCase();
  return JOB_ICON_KEYS.has(slug) ? assetUrls(`images/icon-job_${slug}.png`) : null;
}

// Error events on images are captured so lazily created rows share one fallback handler.
if (typeof document !== "undefined") {
  document.addEventListener("error", (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.hasAttribute("data-game-icon")) return;
    const fallback = img.dataset.fallback;
    if (fallback) {
      delete img.dataset.fallback;
      img.src = fallback;
    } else {
      img.hidden = true;
      img.parentElement.classList.add("iconUnavailable");
    }
  }, true);
}

function gameIcon(urls, className, size, label = "") {
  const accessible = label ? ` role="img" aria-label="${esc(label)}" title="${esc(label)}"` : ' aria-hidden="true"';
  return `<span class="${className}${urls ? "" : " iconUnavailable"}"${accessible}>${urls ?
    `<img data-game-icon data-fallback="${esc(urls.fallback)}" src="${esc(urls.primary)}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async">` : ""}</span>`;
}

export function equipIconHtml(item, size = 36) {
  const urls = equipIconUrls(item?.iconId, size === 24 && item?.smallIcon ? "small" : "large");
  const classes = size === 48 ? "itemIcon itemIconLg" : size === 24 ? "itemIcon itemIconSm" : "itemIcon";
  return gameIcon(urls, classes, size);
}

export function jobIconHtml(key, label) {
  return gameIcon(jobIconUrls(key), "jobIcon", 18, label);
}

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const EXTRA_CHAR_MAP = {
  虛: "虚", 傑: "杰", 撃: "击", 擊: "击", 劍: "剑", 剣: "剑", 彎: "弯", 斬: "斩",
  閃: "闪", 鬥: "斗", 闘: "斗", 勢: "势", 滅: "灭", 聖: "圣", 闇: "暗", 紋: "纹",
  剛: "刚", 氣: "气", 気: "气", 絕: "绝", 絶: "绝", 飛: "飞", 護: "护", 盾: "盾",
  圓: "圆", 円: "圆", 遊: "游", 獵: "猎", 煉: "炼", 鍊: "炼", 術: "术", 師: "师",
  槍: "枪", 靈: "灵", 霊: "灵", 蝕: "蚀", 殘: "残", 戰: "战", 戦: "战",
  黒: "黑", 呪: "咒", 環: "环", 飾: "饰", 燈: "灯", 無: "无", 極: "极", 衝: "冲",
  節: "节", 傷: "伤", 害: "害", 屬: "属", 積: "积", 累: "累", 觸: "触", 電: "电",
};

export function simplifyText(text, charMap) {
  if (!text) return "";
  const s = String(text).normalize("NFKC");
  let out = "";
  for (const ch of s) out += (charMap && charMap[ch]) || EXTRA_CHAR_MAP[ch] || ch;
  return out;
}

export function foldText(text, charMap) {
  return simplifyText(text, charMap).toLowerCase();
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

export function equipmentDisplay(meta, item, id) {
  const tier = id == null ? null : item.tiers.find((entry) => entry.id === String(id));
  const row = meta.itemNames[item.id] || meta.itemNames[id] || meta.itemNames[item.tiers[0].id] || {};
  const stars = starMarks(tier?.q);
  const nameZh = item.nameZh || row.zh;
  const zh = nameZh ? nameZh + stars : "";
  const ja = row.ja ? row.ja + stars : "";
  const en = (item.nameEn || row.en || "") + stars;
  const label = zh || ja || en || String(id ?? item.id);
  const sub = [ja, en].filter((name) => name && name !== label).join(" / ");
  return { label, sub, zh, ja, en };
}

export function equipmentSearchText(meta, item) {
  const { zh, ja, en } = equipmentDisplay(meta, item);
  const jobs = item.jobs.map((key) => `${meta.terms?.jobs[key] || ""} ${key.replace(/_/g, " ")}`);
  return foldText([item.id, ...item.tiers.map((tier) => tier.id), zh, ja, en, meta.itemNames[item.id]?.en, ...jobs].join(" "), meta.charMap);
}

export function equipmentHash(serverKey, item, id = item.id) {
  return buildHash(`/s/${serverKey}/${item.kind === "weapon" ? "weapons" : "armors"}`, { open: id });
}

export function equipmentAttributeLink(equipment, serverKey, id) {
  const item = equipment?.byId.get(String(id));
  if (!item) return "";
  const label = item.kind === "weapon" ? "⚔️ 武器属性" : "🛡️ 防具属性";
  return `<a class="chip" href="${esc(equipmentHash(serverKey, item, id))}">${label}</a>`;
}

export function starLabel(q) {
  return starMarks(q) || "0★";
}

export function valueRange(values, format = String) {
  const known = values.filter(Number.isFinite);
  if (!known.length) return "—";
  const min = Math.min(...known);
  const max = Math.max(...known);
  return min === max ? format(min) : `${format(min)}～${format(max)}`;
}

export function catalogueRange(name, label) {
  return `<fieldset class="catalogueRange"><legend>${label}</legend>
    <input type="number" name="${name}Min" min="0" placeholder="最低" aria-label="${label}最低值">
    <span aria-hidden="true">～</span>
    <input type="number" name="${name}Max" min="0" placeholder="最高" aria-label="${label}最高值">
  </fieldset>`;
}

export function catalogueOption(key, label) {
  return `<option value="${esc(key)}">${esc(label)}</option>`;
}

export function cataloguePager() {
  return `<nav class="cataloguePager" data-catalogue-pager aria-label="翻页">
    <button type="button" data-prev>上一页</button><span data-page-count></span>
    <button type="button" data-next>下一页</button>
  </nav>`;
}

export function inCatalogueRange(value, min, max) {
  if (min === "" && max === "") return true;
  return Number.isFinite(value) && (min === "" || value >= Number(min)) && (max === "" || value <= Number(max));
}

export function chanceText(value) {
  const chance = Number(value);
  if (!Number.isFinite(chance) || chance <= 0) return "0%";
  const pct =
    chance <= 1 ? Math.round(chance * 1000) / 10 : Math.min(100, Math.round(chance * 10) / 10);
  return `${pct}%`;
}

const WALLET_LABELS = {
  1: "金幣",
  2: "R點 (RP)",
  3: "血珠 (BO)",
  9: "高階血珠 (HO)",
  15: "銀龍印",
  16: "紅龍印",
};

export function walletLabel(w) {
  return WALLET_LABELS[w] || (w != null ? `货币 #${w}` : WALLET_LABELS[1]);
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
  const wrap = row?.closest(".tableWrap");
  if (wrap && wrap.scrollHeight > wrap.clientHeight + 1) return wrap;
  return document.scrollingElement;
}

function visibleBoundsOf(row, wrap) {
  const headerHeight = row.closest("table")?.tHead?.offsetHeight || 0;
  const topbarHeight = document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0;
  const wrapRect = wrap?.getBoundingClientRect();
  const top = Math.max((wrapRect ? wrapRect.top : 0) + headerHeight, Math.max(topbarHeight, 0));
  const bottom = Math.min(wrapRect ? wrapRect.bottom : window.innerHeight, window.innerHeight);
  return { top, bottom, headerHeight, topbarHeight };
}

function scrollBack(row, anchorTop) {
  if (!row) return;
  const box = scrollBoxOf(row);
  if (box) box.scrollTop += row.getBoundingClientRect().top - anchorTop;
}

export function renderAnchored(row, render) {
  const parent = row.parentElement;
  const rowsBefore = Array.from(parent.rows).filter((entry) => !entry.classList.contains("detailRow"));
  const index = rowsBefore.indexOf(row);
  const wrap = row.closest(".tableWrap");
  const rowRect = row.getBoundingClientRect();
  const bounds = visibleBoundsOf(row, wrap);
  const wasVisible = rowRect.top >= bounds.top - 1 && rowRect.bottom <= bounds.bottom + 1;

  render();

  const fresh = Array.from(parent.rows).filter((entry) => !entry.classList.contains("detailRow"))[index];
  if (!fresh) return;
  const align = () => {
    const target = Array.from(parent.rows).filter((entry) => !entry.classList.contains("detailRow"))[index];
    if (!target) return;
    if (wasVisible) scrollBack(target, rowRect.top);
    else scrollToTableRow(target);
  };
  align();
  if (!wasVisible && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(align);
  }
}

export function scrollToTableRow(row) {
  if (!row) return;
  const wrap = row.closest(".tableWrap");
  const headerHeight = row.closest("table")?.tHead?.offsetHeight || 0;
  if (wrap && wrap.scrollHeight > wrap.clientHeight + 1) {
    wrap.scrollTop += row.getBoundingClientRect().top - wrap.getBoundingClientRect().top - headerHeight - 2;
  }
  const after = row.getBoundingClientRect();
  const topbarBottom = Math.max(document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0, 0);
  const minVisibleTop = topbarBottom + headerHeight + 4;
  if (after.top < minVisibleTop || after.bottom > window.innerHeight) {
    document.scrollingElement.scrollTop += after.top - minVisibleTop;
  }
}

export function bindCatalogueTable(root, { columns, rowHtml, detailHtml, keyOf, emptyLabel }) {
  const pageSize = 45;
  const wrap = root.querySelector(".tableWrap");
  const tbody = wrap.querySelector("tbody");
  const status = root.querySelector("[data-catalogue-status]");
  const pager = root.querySelector("[data-catalogue-pager]");
  let entries = [];
  let page = 0;
  let openKey = "";

  function render() {
    const pages = Math.max(1, Math.ceil(entries.length / pageSize));
    const shown = entries.slice(page * pageSize, (page + 1) * pageSize);
    status.textContent = `${entries.length} 条结果`;
    tbody.innerHTML = shown.map((entry) => {
      const key = keyOf(entry);
      const open = key === openKey;
      return `<tr data-catalogue-row="${esc(key)}" class="${open ? "on" : ""}">${rowHtml(entry, open)}</tr>
        ${open ? `<tr class="detailRow"><td colspan="${columns}">${detailHtml(entry)}</td></tr>` : ""}`;
    }).join("") || `<tr><td colspan="${columns}" class="empty">${esc(emptyLabel)}</td></tr>`;
    pager.hidden = pages === 1;
    pager.querySelector("[data-page-count]").textContent = `${page + 1} / ${pages}`;
    pager.querySelector("[data-prev]").disabled = page === 0;
    pager.querySelector("[data-next]").disabled = page >= pages - 1;
  }

  tbody.addEventListener("click", (event) => {
    const control = event.target.closest("a, button, input, select, summary");
    if (control && !control.matches("[data-catalogue-toggle]")) return;
    const detail = event.target.closest(".detailBox");
    const row = detail ? detail.closest(".detailRow").previousElementSibling : event.target.closest("[data-catalogue-row]");
    if (!row) return;
    const key = row.dataset.catalogueRow;
    const restoreFocus = control === document.activeElement;
    openKey = openKey === key ? "" : key;
    renderAnchored(row, render);
    if (restoreFocus) {
      [...tbody.rows].find((entry) => entry.dataset.catalogueRow === key)
        ?.querySelector("[data-catalogue-toggle]")?.focus({ preventScroll: true });
    }
  });
  pager.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    page += button.hasAttribute("data-next") ? 1 : -1;
    openKey = "";
    render();
    wrap.scrollTop = 0;
  });

  return (rows, initialOpen = "") => {
    entries = rows;
    openKey = initialOpen;
    const index = rows.findIndex((entry) => keyOf(entry) === initialOpen);
    page = index < 0 ? 0 : Math.floor(index / pageSize);
    render();
    wrap.scrollTop = 0;
    if (index >= 0) scrollToTableRow(tbody.rows[index % pageSize]);
  };
}
