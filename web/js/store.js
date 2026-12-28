import { esc } from "./ui.js";
export { esc, toast } from "./ui.js";

const RAW_ASSET_BASE =
  "https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/";

// Cache the whole operation (download, parsing and indexing). A failed request
// leaves no entry, so navigation or the retry button can try again.
const requests = new Map();
let indexes = new WeakMap();

// Only for immutable, in-memory snapshots. Never pass a DOM root, an open row,
// user input or a pending request. A page may keep at most its two latest tabs.
export function snapshotIndex(build, limit = 1) {
  function lookup(...key) {
    const entries = indexes.get(lookup) || [];
    const hit = entries.findIndex(e => e.key.length === key.length && e.key.every((v, i) => v === key[i]));
    if (hit === 0) return entries[0].value;
    const item = hit < 0 ? { key, value: build(...key) } : entries.splice(hit, 1)[0];
    entries.unshift(item);
    if (entries.length > limit) entries.pop();
    indexes.set(lookup, entries);
    return item.value;
  }
  return lookup;
}

// Invalidate the in-memory data snapshot without interfering with pending callers.
export function clearDataCache() {
  requests.clear();
  indexes = new WeakMap();
}

function cached(key, load) {
  if (!requests.has(key)) {
    const promise = load().catch(error => {
      if (requests.get(key) === promise) requests.delete(key);
      throw error;
    });
    requests.set(key, promise);
  }
  return requests.get(key);
}

async function readJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const data = await res.json();
  if (!data || typeof data !== "object") throw new Error(`数据格式错误：${url}`);
  return data;
}

function loadData(name, index = data => data) {
  return cached(name, async () => index(await readJson(`./data/${name}.json`)));
}

export const loadMeta = () => loadData("meta", prepareMeta);
export const loadMapMeta = () => loadData("map-meta");
const legacyCraftView = snapshotIndex(craft => ({
  ...craft, displayStars: { ...craft.displayStars, ...craft.legacyStars }, localNames: craft.legacyNames,
}));
export async function loadCraft(serverKey) {
  const craft = await loadData("craft");
  return serverKey === "legacy" ? legacyCraftView(craft) : craft;
}
export const loadSkills = () => loadData("skills");
export const loadQuests = () => loadData("quests");
export const loadServerPack = serverKey => loadData(`server-${serverKey}`);

export function loadEquipment() {
  return loadData("equipment", data => {
    const byId = new Map();
    for (const item of data.items) {
      byId.set(item.id, item);
      for (const { id } of item.tiers) byId.set(id, item);
    }
    return { ...data, byId };
  });
}

export function loadBuilder() {
  return loadData("builder", data => ({
    ...data,
    crestById: new Map(data.crests.map(c => [c.id, c])),
    abilityById: new Map(data.abilities.map(a => [a.id, a])),
  }));
}

// Position files are shared across servers. LayerNo is not part of the key.
function indexPositions(data) {
  const positions = new Map();
  for (const [groupId, group] of Object.entries(data)) {
    const points = Array.isArray(group) ? group : group?.spawns;
    if (!Array.isArray(points)) continue;
    for (const [index, point] of points.entries()) {
      if (point?.Position) positions.set(`${groupId}|${point.posIdx ?? index}`, point.Position);
    }
  }
  return positions;
}

export function loadEnemyPositions(stageNo) {
  const key = String(stageNo);
  const { primary, fallback } = assetUrls(`resources/enemyPositions/${encodeURIComponent(key)}.json`);
  return cached(`positions:${key}`, async () => {
    const data = await readJson(primary).catch(() => readJson(fallback));
    return indexPositions(data);
  }).catch(() => null);
}

function assetUrls(subPath) {
  return {
    primary: `/api/map-asset/${subPath}`,
    fallback: `${RAW_ASSET_BASE}${subPath}`,
  };
}

export function isMapBlockAvailable(block, serverKey) {
  return Boolean(block && (!block.serverOnly || block.serverOnly === serverKey));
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

const EXTRA_CHAR_MAP = {
  虛: "虚", 傑: "杰", 撃: "击", 擊: "击", 劍: "剑", 剣: "剑", 彎: "弯", 斬: "斩",
  閃: "闪", 鬥: "斗", 闘: "斗", 勢: "势", 滅: "灭", 聖: "圣", 闇: "暗", 紋: "纹",
  剛: "刚", 氣: "气", 気: "气", 絕: "绝", 絶: "绝", 飛: "飞", 護: "护", 盾: "盾",
  圓: "圆", 円: "圆", 遊: "游", 獵: "猎", 煉: "炼", 鍊: "炼", 術: "术", 師: "师",
  槍: "枪", 靈: "灵", 霊: "灵", 蝕: "蚀", 殘: "残", 戰: "战", 戦: "战",
  黒: "黑", 呪: "咒", 環: "环", 飾: "饰", 燈: "灯", 無: "无", 極: "极", 衝: "冲",
  節: "节", 傷: "伤", 害: "害", 屬: "属", 積: "积", 累: "累", 觸: "触", 電: "电",
};

const foldPatterns = new WeakMap();
function prepareMeta(meta) {
  const map = meta.charMap;
  if (map && typeof map === "object") {
    // Use code point escapes so a dictionary entry cannot become regex syntax.
    const keys = new Set([...Object.keys(EXTRA_CHAR_MAP), ...Object.keys(map)]);
    const chars = [...keys].filter(k => [...k].length === 1)
      .map(k => "\\u{" + k.codePointAt(0).toString(16) + "}").join("");
    foldPatterns.set(Object.freeze(map), new RegExp("[" + chars + "]", "gu"));
  }
  return meta;
}

export function simplifyText(text, charMap) {
  if (!text) return "";
  const s = String(text).normalize("NFKC");
  const pattern = foldPatterns.get(charMap);
  if (pattern) return s.replace(pattern, ch => charMap[ch] || EXTRA_CHAR_MAP[ch] || ch);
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
  const star = craft?.displayStars?.[key] ?? starOf[key] ?? 0;
  const stars = starMarks(star);
  const row = meta?.itemNames?.[baseId] || meta?.itemNames?.[key] || {};
  const en = row.en || craft?.localNames?.[key] || "";
  const name = row.zh || row.ja || en || key;
  const ja = row.ja ? row.ja + stars : "";
  return {
    id: key,
    label: name + stars,
    jaLabel: ja,
    zh: row.zh ? row.zh + stars : "",
    ja,
    en: en ? en + stars : "",
    star,
  };
}

export function equipmentDisplay(meta, item, id, serverKey) {
  const tier = id == null ? null : item.tiers.find((entry) => entry.id === String(id));
  const row = meta.itemNames[item.id] || meta.itemNames[id] || meta.itemNames[item.tiers[0].id] || {};
  const stars = starMarks(serverKey === "legacy" ? tier?.legacy?.q ?? tier?.q : tier?.q);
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
  if (!item || (item.legacyOnly && serverKey !== "legacy")) return "";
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
  4: "Silver Tickets",
  6: "Rental Points (RP)",
  9: "高階血珠 (HO)",
  11: "Adventure Pass Points (BP)",
  14: "金龍印",
  15: "銀龍印",
  16: "紅龍印",
};

export function walletLabel(w) {
  return WALLET_LABELS[w] || (w != null ? `货币 #${w}` : WALLET_LABELS[1]);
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

export const VOID_GUIDE = Object.freeze({ variant: "normal", stage: "4697" });

// Table numbers are local to a feed. Compare the item multisets, including
// repeated entries, but keep the original table IDs for map links.
export function dropTableKeys(drops, signatures = new Map()) {
  const keys = new Map();
  for (const [tid, table] of Object.entries(drops || {})) {
    const sig = (table.items || []).map(([id, lo, hi, c]) => `${id}:${lo}:${hi}:${c}`).sort().join("|");
    if (sig && !signatures.has(sig)) signatures.set(sig, String(signatures.size + 1));
    keys.set(tid, signatures.get(sig) || "");
  }
  return keys;
}

// A stage-specific guide is a subset of a channel. Never forward a page's
// unrelated search, open row or highlighted enemy into another catalogue.
export function channelHref(serverKey, page, { variant, stage }, params) {
  return buildHash(`/s/${serverKey}/${page}`, {
    variant: variant === "all" ? "" : variant, stage,
    kind: stage && page === "materials" ? "drop" : "", ...params,
  });
}

export function syncChannelNav(root, serverKey, scope) {
  const nav = root.closest?.("#app")?.querySelector(".topbar");
  if (!nav) return;
  for (const page of ["map", "enemies", "materials"]) {
    const link = nav.querySelector(`[data-section="${page}"]`);
    if (link) link.href = channelHref(serverKey, page, scope);
  }
}

export function stageNotice(meta, serverKey, page, { variant, stage }) {
  if (!stage) return "";
  const target = channelHref(serverKey, page, { variant }, page === "materials" ? { kind: "drop" } : {});
  return `<div class="filterNotice">
    <span>仅显示 <b>${esc(stageDisplayName(meta, stage).label)}</b> 的${page === "materials" ? "掉落" : "敌人"}</span>
    <a class="chip" href="${esc(target)}">取消地点限制</a>
  </div>`;
}

// Legacy omits rows with no direct location. Indexed maps can also lack the
// referenced group or position. Never substitute another level or table.
const mappedPins = snapshotIndex(({ spawns, unmapped }) => {
  const stages = new Map();
  const skip = new Set(unmapped);
  for (const [index, [mid, sid, lv, tid]] of spawns.entries()) {
    if (skip.has(index)) continue;
    const stage = String(sid);
    if (!stages.has(stage)) stages.set(stage, new Set());
    stages.get(stage).add(`${mid}|${lv}|${tid}`);
  }
  return stages;
}, 2);

export function hasMapPins(pack, variant, sid, mid, lv, tids) {
  const feed = pack.mapSpawns?.[variant];
  if (!feed?.spawns || (!feed.unmapped?.length && variant !== "quest" && variant !== "caution")) return true;
  const pins = mappedPins(feed).get(String(sid));
  if (!pins || mid == null) return Boolean(pins);
  for (const tid of tids) if (pins.has(`${mid}|${lv}|${tid}`)) return true;
  return false;
}

export function dropRateNote(serverKey) {
  return serverKey === "legacy"
    ? '<p class="cardSub">Legacy 普通表按比例、任务怪和警戒怪表按百分数读取。超过 100% 的原值按上限展示，实际掉率未验证。</p>'
    : "";
}

// These controls share one contract across the map and catalogues.
export function bindPills(root, selector, attribute, select) {
  root.querySelector(selector)?.addEventListener("click", ({ target }) => {
    const btn = target.closest('[' + attribute + ']');
    if (!btn) return;
    const value = btn.getAttribute(attribute);
    for (const pill of root.querySelectorAll(selector + " .pill")) {
      pill.classList.toggle("on", pill.getAttribute(attribute) === value);
    }
    select(value);
  });
}

export function toggleDetail(target, attribute, open, render) {
  const row = target.closest('tr[' + attribute + ']');
  const anchor = row || target.closest(".detailBox")?.closest("tr")?.previousElementSibling;
  if (!anchor) return;
  const key = row?.getAttribute(attribute);
  renderAnchored(anchor, () => render(row && key !== open ? key : ""));
}

export const compareNames = new Intl.Collator("zh").compare;

export function variantsFor(server) {
  const variants = server.variants || {};
  const variantOrder = Object.keys(variants);
  const rank = new Map(variantOrder.map((key, i) => [key, i]));
  const fallback = server.defaultVariant || variantOrder[0] || "normal";
  const orderVariants = keys => [...new Set(keys || [])].sort((a, b) => (rank.get(a) ?? 99) - (rank.get(b) ?? 99));
  const pickVariant = keys => keys?.includes(fallback) ? fallback : orderVariants(keys)[0] || fallback;
  return { variants, variantOrder, orderVariants, pickVariant };
}

export function dropQuantity(min, max) {
  return min !== max ? ` ×${min}-${max}` : max !== 1 ? ` ×${max}` : "";
}

export function dropChip(meta, craft, serverKey, variant, [id, min, max, rate], highlight, stage) {
  const info = itemDisplay(meta, craft, id);
  const href = channelHref(serverKey, "materials", { variant, stage }, { q: info.label, open: id });
  return `<a class="chip${highlight ? " hl" : ""}" href="${esc(href)}">${esc(info.label)} <b>${esc(chanceText(rate))}</b>${esc(dropQuantity(min, max))}</a>`;
}

// Walk just the required prefix. Detail rows are not part of the stable
// ordinal, and a render (or the next frame) may replace all row objects.
function tableAnchor(rows, anchor) {
  let index = 0;
  for (const row of rows) {
    if (row.classList.contains("detailRow")) continue;
    if (row === anchor) return index;
    if (index++ === anchor) return row;
  }
}

export function renderAnchored(row, render) {
  const parent = row.parentElement;
  const index = tableAnchor(parent.rows, row);
  const wrap = row.closest(".tableWrap");
  const rect = row.getBoundingClientRect();
  const bounds = wrap?.getBoundingClientRect();
  const header = row.closest("table")?.tHead?.offsetHeight || 0;
  const bar = document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0;
  const top = Math.max((bounds?.top || 0) + header, bar, 0);
  const bottom = Math.min(bounds?.bottom ?? window.innerHeight, window.innerHeight);
  const visible = rect.top >= top - 1 && rect.bottom <= bottom + 1;
  render();
  const align = () => {
    const target = tableAnchor(parent.rows, index);
    if (!target) return;
    if (visible) {
      const box = wrap && wrap.scrollHeight > wrap.clientHeight + 1 ? wrap : document.scrollingElement;
      if (box) box.scrollTop += target.getBoundingClientRect().top - rect.top;
    } else scrollToTableRow(target);
    return target;
  };
  if (align() && !visible && typeof requestAnimationFrame === "function") requestAnimationFrame(align);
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

export function bindCatalogueTable(root, { columns, rowHtml, detailHtml, keyOf, emptyLabel, onEntry }) {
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
    if (openKey) onEntry?.(openKey);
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
    if (index >= 0) {
      onEntry?.(initialOpen);
      scrollToTableRow(tbody.rows[index % pageSize]);
    }
  };
}
