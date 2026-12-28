import { matchesShopTarget, shopPinNote, shopPinVisible } from "./shop-offers.js";
import { fromPx, toPx } from "./map-projection.js";
import { mapEntryId } from "./entry-keys.js";
import { gatherNodes } from "./gathering.js";
import { bindSpotList, indexSpots } from "./map-spots.js";
import {
  buildHash,
  channelHref,
  bindPills,
  chanceText,
  dropChip,
  snapshotIndex,
  esc,
  foldText,
  itemDisplay,
  isMapBlockAvailable,
  loadCraft,
  loadEnemyPositions,
  loadMapMeta,
  loadServerPack,
  mapImageUrls,
  monsterDisplayName,
  stageDisplayName,
  syncChannelNav,
  VOID_GUIDE,
  walletLabel,
} from "./store.js";

const LEAFLET_BASE = "https://unpkg.com/leaflet@1.9.4/dist/";
let leafletCss;
let leafletJs;

function loadAsset(element) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 15000);
    function fail() {
      clearTimeout(timer);
      element.remove();
      reject(new Error("地图组件加载失败，请检查网络连接后重试"));
    }
    element.onerror = fail;
    element.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    // Site overrides must stay after Leaflet's default styles.
    document.head.insertBefore(element, document.querySelector('link[href="./styles.css"]'));
  });
}

export async function loadLeaflet() {
  if (!leafletCss) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = LEAFLET_BASE + "leaflet.css";
    link.crossOrigin = "";
    leafletCss = loadAsset(link).catch(err => { leafletCss = null; throw err; });
  }
  if (!window.L && !leafletJs) {
    const script = document.createElement("script");
    script.src = LEAFLET_BASE + "leaflet.js";
    script.crossOrigin = "";
    leafletJs = loadAsset(script).then(() => {
      if (!window.L) throw new Error("地图组件初始化失败，请重试");
    }).catch(err => { leafletJs = null; throw err; });
  }
  await Promise.all([leafletCss, leafletJs]);
  return window.L;
}

const CONTINENT_ORDER = ["雷斯塔尼亞", "魔赤島", "芬達姆", "阿卡謝蘭", "黒咒迷宮", "其他"];

function toLatLng(wx, wz, block, clip = false) {
  const [px, py] = toPx(wx, wz, block);
  if (clip && !(px >= -20 && px <= block.img_width + 20 && py >= -20 && py <= block.img_height + 20)) return null;
  return [block.img_height - py, px, Math.floor(px / 10), Math.floor(py / 10)];
}

function spawnColor(flags) {
  if (flags & 1 || flags & 2) return "#e07070"; // Boss / AreaBoss
  if (flags & 4) return "#d66bff"; // Blood Orb
  if (flags & 8) return "#e0b153"; // High Orb
  return "#7fb2ff"; // Regular
}

function spawnFlagLabels(flags) {
  const arr = [];
  if (flags & 1) arr.push("Boss");
  if (flags & 2) arr.push("目標BOSS");
  if (flags & 4) arr.push(walletLabel(3));
  if (flags & 8) arr.push(walletLabel(9));
  return arr;
}

function gatherTypeLabel(t) {
  const s = String(t || "").toUpperCase();
  if (s.includes("CHEST")) return "宝箱";
  if (s.includes("MINING") || s.includes("ORE") || s.includes("ROCK")) return "矿石/岩石";
  if (s.includes("GRASS") || s.includes("HERB")) return "草药";
  if (s.includes("FLOWER")) return "花卉";
  if (s.includes("TREE") || s.includes("WOOD")) return "木材/树";
  if (s.includes("WATER") || s.includes("FISH")) return "水源";
  if (s.includes("MUSHROOM")) return "蘑菇";
  if (s.includes("CRYSTAL") || s.includes("SPARK")) return "结晶/光点";
  return s.replace(/^OM_GATHER_/, "") || "采集点";
}

export function matchTimeSlot(spawnTime, filter) {
  const time = String(spawnTime ?? "").trim();
  if (filter === "all" || !spawnTime || !time || time === "00:00,23:59") return true;
  const parts = /^([01]\d|2[0-3]):([0-5]\d)\s*,\s*([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!parts) return false;
  const [, startHour, startMinute, endHour, endMinute] = parts.map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const overlaps = (from, to) => start <= end
    ? start <= to && end >= from
    : start <= to || end >= from;
  if (filter === "day") return overlaps(6 * 60, 18 * 60 - 1);
  if (filter === "night") return overlaps(0, 6 * 60 - 1) || overlaps(18 * 60, 24 * 60 - 1);
  return true;
}

const normalizeArea = (value) => value?.replace("Plataeu", "Plateau").replace("BloodbaneIsland", "BloodbaneIsle");
const tableHasItem = (tid, dropsDict, iid) => {
  if (!tid || !iid) return false;
  const tbl = dropsDict?.[String(tid)];
  return Boolean(tbl?.items?.some((it) => String(it[0]) === String(iid)));
};

// Keep order even when a field spans several stages. The common single-stage
// case uses an index of references, never copies of spawn data.
const spawnsByStage = snapshotIndex(rows => {
  const byStage = new Map();
  for (const row of rows) {
    const id = String(row[1]);
    if (!byStage.has(id)) byStage.set(id, []);
    byStage.get(id).push(row);
  }
  return byStage;
}, 2);

export function stageRows(rows, stages) {
  if (stages.size !== 1) return rows.filter(r => stages.has(String(r[1])));
  return spawnsByStage(rows).get(stages.keys().next().value) || [];
}

export async function collectEnemyPins(rows, stages, block, drops, state, direct, area, load = loadEnemyPositions) {
  const { highlightStage, highlightQuest, highlightEnemy, highlightLv, highlightDropItem: item,
    highlightDropTables: tables, timeFilter, variant } = state;
  const selected = stageRows(rows, stages);
  const positions = new Map();
  if (!direct) {
    for (const row of selected) {
      const id = stages.get(String(row[1])).stageNo;
      if (id && !positions.has(id) && matchTimeSlot(row[8], timeFilter)) positions.set(id, load(id));
    }
    await Promise.all([...positions].map(async ([id, request]) => positions.set(id, await request)));
  }
  const enemyPins = [];
  let unmappedEnemyCount = 0;
  for (const row of selected) {
    const [mid, rawStage, lv, tid] = row;
    const sid = String(rawStage);
    const spawnTime = direct ? "" : row[8];
    let wx, wz;
    if (direct) {
      [wx, wz] = [row[4], row[5]];
    } else {
      const id = stages.get(sid).stageNo;
      if (!id || !matchTimeSlot(spawnTime, timeFilter)) continue;
      const position = positions.get(id)?.get(`${row[5]}|${row[6]}`);
      if (!position) { unmappedEnemyCount++; continue; }
      ({ x: wx, z: wz } = position);
    }
    const point = toLatLng(wx, wz, block, true);
    if (!point) { unmappedEnemyCount++; continue; }
    const [lat, lng, gx, gy] = point;
    const quest = direct && highlightQuest && variant === "quest" && String(row[8]) === highlightQuest &&
      (!area || normalizeArea(row[9]) === area) &&
      (!state.questRecord || row[10] === state.questRecord);
    const enemy = highlightEnemy ? mid === highlightEnemy && (highlightLv === null || lv === highlightLv)
      : (!direct || !highlightQuest) && (item || tables.size);
    const matchesHighlight = (!highlightStage || sid === highlightStage) &&
      (quest || (enemy && (!tables.size || tables.has(String(tid))) && (!item || tableHasItem(tid, drops, item))));
    enemyPins.push({ mid, sid, lv, tid, flags: row[direct ? 6 : 7], spawnTime, extraLabel: direct ? row[7] : "",
      questRecord: direct && variant === "quest" ? row[10] : undefined,
      lat, lng, gx, gy, wx, wz, matchesHighlight: Boolean(matchesHighlight) });
  }
  return { enemyPins, unmappedEnemyCount };
}

export async function renderMapView(root, meta, serverKey, query, navigate, signal, onEntry) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [mapMeta, pack, craft, L] = await Promise.all([
    loadMapMeta(),
    loadServerPack(serverKey),
    loadCraft(serverKey),
    loadLeaflet(),
  ]);
  if (!root.isConnected || signal?.aborted) return;

  const variants = srvInfo.variants || {};
  const continentOptions = (mapMeta.continentTree || [])
    .filter((grp) => grp.blocks?.length > 0)
    .map((grp) => grp.continent);
  const variantEntries = Object.entries(variants);
  const blocks = mapMeta.blocks || {};
  const stageToBlock = mapMeta.stageToBlock || {};

  // Parse deep-link parameters
  const qStage = query.get("stage") || "";
  const qEnemy = query.get("enemy") || "";
  const qLv = query.get("lv") ? Number(query.get("lv")) : null;
  const qGatherItem = query.get("gatherItem") || "";
  const qDropItem = query.get("dropItem") || "";
  const qDropTables = new Set(
    (query.get("dropTable") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const qBlock = query.get("block") || "";
  let targetOffer = query.has("shop") || query.has("exchange");
  const qVar = query.get("variant") || "";
  const qQuest = serverKey === "legacy" && qVar === "quest" ? query.get("quest") || "" : "";
  const qQuestArea = qQuest ? normalizeArea(query.get("area")) : "";

  const isFieldBlock = (bid) => /^field/i.test(String(bid || ""));
  const initVariant =
    Object.hasOwn(variants, qVar)
      ? qVar
      : srvInfo.defaultVariant || (variantEntries[0] ? variantEntries[0][0] : "normal");

  const availableBlock = (bid) => Object.hasOwn(blocks, bid) && isMapBlockAvailable(blocks[bid], serverKey);
  const stageBlock = (sid) => stageToBlock[sid]?.block;
  const voidBlock = serverKey === "revival" ? stageBlock(VOID_GUIDE.stage) : null;
  const requestedStageUnavailable = qStage && !availableBlock(stageBlock(qStage));
  const requestedBlockUnavailable = qBlock && !availableBlock(qBlock);
  if (requestedStageUnavailable || requestedBlockUnavailable) {
    const target = blocks[requestedStageUnavailable ? stageBlock(qStage) : qBlock];
    const title = requestedStageUnavailable
      ? stageDisplayName(meta, qStage).label
      : target?.name_zh || target?.name_jp || target?.name_en || qBlock;
    const owner = target?.serverOnly;
    const ownerLabel = owner && meta.servers?.[owner]?.label;
    const fallbackHref = buildHash(`/s/${serverKey}/map`, { variant: initVariant });
    const ownerLink = ownerLabel ? buildHash(
      `/s/${owner}/map`, requestedStageUnavailable ? { stage: qStage } : { block: qBlock }
    ) : "";
    root.innerHTML = `
      <div class="wrap">
        <div class="card" id="mapUnavailable">
          <b>无法打开「${esc(title)}」</b>
          <p class="cardSub">${ownerLabel ? `此地图仅在 ${esc(ownerLabel)} 开放。` : "本服没有此区域的可用地图。"}</p>
          <div class="chipRow">
            ${ownerLink ? `<a class="mapBtn" href="${esc(ownerLink)}">前往 ${esc(ownerLabel)} 查看此地图</a>` : ""}
            <a class="chip" href="${esc(fallbackHref)}">打开本服互动地图</a>
          </div>
        </div>
      </div>`;
    return;
  }

  const initDrops = pack.server?.variants?.[initVariant]?.drops || pack.server?.drops || {};
  const initSpawns = pack.mapSpawns?.[initVariant]?.spawns || [];
  const spawnStage = qEnemy && !qStage
    ? initSpawns.find(([mid, sid, lv, tid]) =>
        mid === qEnemy &&
        availableBlock(stageBlock(sid)) &&
        (qLv === null || lv === qLv) &&
        (!qDropTables.size || qDropTables.has(String(tid))) &&
        (!qDropItem || tableHasItem(tid, initDrops, qDropItem))
      )?.[1] ||
      initSpawns.find(([mid, sid]) => mid === qEnemy && availableBlock(stageBlock(sid)))?.[1]
    : "";
  const targetStage = qStage || spawnStage || "";
  const initBlock = qBlock || stageBlock(targetStage) ||
    (availableBlock("field000_m00") ? "field000_m00" : Object.keys(blocks).find(availableBlock));
  const hasVoid = variant => pack.mapSpawns?.[variant]?.spawns?.some(row => String(row[1]) === VOID_GUIDE.stage);
  if (initBlock === voidBlock && !hasVoid(initVariant)) {
    const label = variants[initVariant]?.label || initVariant;
    root.innerHTML = `<div class="wrap"><div class="card" id="mapUnavailable">
      <b>${esc(label)} 没有虛空雷斯塔尼亞的刷怪记录</b>
      <div class="chipRow"><a class="mapBtn" href="${esc(channelHref(serverKey, "map", VOID_GUIDE))}">查看普通频道的虚空地图</a>
      <a class="chip" href="${esc(channelHref(serverKey, "map", { variant: initVariant }))}">返回当前频道地图</a></div>
    </div></div>`;
    return;
  }

  function defaultStageFilterForBlock(bid, preferredSid = "") {
    const blk = blocks[bid];
    if (!blk) return "";
    const sids = Object.values(blk.stage_ids || {}).map(String);
    if (sids.length <= 1) return sids[0] || "";
    if (preferredSid && sids.includes(String(preferredSid))) {
      return String(preferredSid);
    }
    // Shared non-field templates (dungeons/rooms/towers) must always isolate one stage so different dungeons never mix.
    return isFieldBlock(bid) ? "" : sids[0];
  }

  const state = {
    variant: initVariant,
    blockId: initBlock,
    stageFilter: defaultStageFilterForBlock(initBlock, targetStage),
    continentFilter: "all",
    treeSearch: "",
    timeFilter: "all",
    layers: { enemies: true, gather: true, connections: true, shops: true },
    rightTab: qGatherItem ? "gather" : "enemies",
    spotQuery: qEnemy ? monsterDisplayName(meta, qEnemy).label : qGatherItem ? itemDisplay(meta, craft, qGatherItem).label : "",
    lvMin: qLv !== null && Number.isFinite(qLv) ? String(qLv) : "",
    lvMax: qLv !== null && Number.isFinite(qLv) ? String(qLv) : "",
    highlightEnemy: qEnemy,
    highlightQuest: qQuest,
    questRecord: qQuest ? query.get("record") || "" : "",
    highlightLv: qLv,
    highlightGatherItem: qGatherItem,
    highlightDropItem: qDropItem,
    highlightDropTables: qDropTables,
    highlightStage: targetStage,
  };

  root.innerHTML = `
    <div class="mapMobileBar">
      <button type="button" id="toggleLeftBtn">🗺️ 区域与图层</button>
      <button type="button" id="toggleRightBtn">🔍 刷点检索</button>
      <span class="spacer"></span>
      <span class="tag" id="mobBlockTag">${esc(blocks[state.blockId]?.name_zh || blocks[state.blockId]?.name_jp || state.blockId)}</span>
    </div>
    <div class="mapShell">
      <aside class="mapPane left" id="mapLeftPane">
        <div class="mapPaneHeader">
          <div style="display:flex;align-items:center;gap:6px">
            <b style="font-size:13.5px">${esc(srvInfo.label)}</b>
            <span class="spacer"></span>
            <select id="mapServerSel" style="padding:3px 6px;font-size:12px">
              ${["revival", "rising", "legacy"]
                .filter((sk) => meta.servers?.[sk])
                .map(
                  (sk) =>
                    `<option value="${esc(sk)}" ${sk === serverKey ? "selected" : ""}>${esc(meta.servers[sk].label)}</option>`
                )
                .join("")}
            </select>
          </div>
          ${
            variantEntries.length > 1
              ? `<select id="mapVarSel" style="padding:4px 7px;font-size:12px">
                  ${variantEntries
                    .map(
                      ([vk, vd]) =>
                        `<option value="${esc(vk)}" ${vk === state.variant ? "selected" : ""}>玩法：${esc(vd.label)} (${vd.stats?.spots || 0})</option>`
                    )
                    .join("")}
                </select>`
              : ""
          }
          <div id="mapStageSelHost"></div>
          <input id="treeSearchInput" value="" placeholder="搜索地图 / 副本 / 大陆…">
          <select id="continentSel" style="padding:4px 7px;font-size:12px">
            <option value="all">全部大陆</option>
            ${(continentOptions.length ? continentOptions : CONTINENT_ORDER).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
          </select>
          <div class="layerGrid">
            <label class="layerCheck"><input type="checkbox" data-layer="enemies" checked> 怪物刷点</label>
            <label class="layerCheck"><input type="checkbox" data-layer="gather" checked> 采集/宝箱</label>
            <label class="layerCheck"><input type="checkbox" data-layer="connections" checked> 区域入口</label>
            <label class="layerCheck"><input type="checkbox" data-layer="shops" checked> 商店 NPC</label>
          </div>
          <div class="pills" style="margin:2px 0 0" id="timePills">
            <span class="tag">时段</span>
            <button type="button" class="pill on" data-time="all" style="padding:2px 8px;font-size:11.5px">全天</button>
            <button type="button" class="pill" data-time="day" style="padding:2px 8px;font-size:11.5px">☀ 白天</button>
            <button type="button" class="pill" data-time="night" style="padding:2px 8px;font-size:11.5px">🌙 夜晚</button>
          </div>
        </div>
        <div class="mapPaneBody" id="continentTreeHost"></div>
      </aside>

      <main class="mapCenter">
        <div class="mapFloatHeader" id="mapTitleBadge"></div>
        <div id="leafletMap"></div>
        <div class="mapStatusBar">
          <span>坐标：<b id="cursorGrid">(—, —)</b></span>
          <span>世界坐标：<span id="cursorWorld">—</span></span>
          <span class="spacer"></span>
          <span id="mapRenderSummary">正在加载地图…</span>
        </div>
      </main>

      <aside class="mapPane right" id="mapRightPane">
        <div class="mapPaneHeader">
          <div style="display:flex;align-items:center;gap:6px">
            <b style="font-size:13.5px">刷点检索 (Spot Search)</b>
            <span class="spacer"></span>
            ${
              state.highlightEnemy || state.highlightQuest || state.highlightGatherItem || state.highlightDropItem || state.highlightDropTables.size
                ? `<button type="button" id="clearHighlightBtn" style="padding:2px 7px;font-size:11px">清除高亮</button>`
                : ""
            }
          </div>
          <div id="mapFilterNoteHost"></div>
          <div class="pills" style="margin:0" id="rightTabPills">
            <button type="button" class="pill ${state.rightTab === "enemies" ? "on" : ""}" data-rtab="enemies" style="padding:3px 9px;font-size:12px">敌人</button>
            <button type="button" class="pill ${state.rightTab === "gather" ? "on" : ""}" data-rtab="gather" style="padding:3px 9px;font-size:12px">采集</button>
            <button type="button" class="pill ${state.rightTab === "items" ? "on" : ""}" data-rtab="items" style="padding:3px 9px;font-size:12px">掉落物</button>
          </div>
          <input id="spotQueryInput" value="${esc(state.spotQuery)}" placeholder="在本图搜怪物 / 素材…">
          <div style="display:flex;align-items:center;gap:6px">
            <span class="tag">等级</span>
            <input class="lvInput" id="mapLvMin" type="number" min="1" value="${esc(state.lvMin)}" placeholder="最低" style="width:70px;padding:3px 6px">
            <span class="cardSub">~</span>
            <input class="lvInput" id="mapLvMax" type="number" min="1" value="${esc(state.lvMax)}" placeholder="最高" style="width:70px;padding:3px 6px">
          </div>
        </div>
        <div class="mapPaneBody" id="spotListHost"></div>
      </aside>
    </div>
  `;

  // Initialize Leaflet map
  const map = L.map(root.querySelector("#leafletMap"), {
    crs: L.CRS.Simple,
    minZoom: -3,
    maxZoom: 3,
    zoomSnap: 0.25,
    attributionControl: false,
  });
  signal?.addEventListener("abort", () => map.remove(), { once: true });

  const layerGroups = {
    image: L.layerGroup().addTo(map),
    enemies: L.layerGroup().addTo(map),
    gather: L.layerGroup().addTo(map),
    connections: L.layerGroup().addTo(map),
    shops: L.layerGroup().addTo(map),
  };

  let renderVersion = 0;
  // Opening the map without a destination should not favor the default region.
  let lastPlace = qBlock || targetStage ? "" : mapEntryId(initBlock, state.stageFilter);
  let overlayBlockId = "";
  const spots = bindSpotList(root.querySelector("#spotListHost"), state, meta, focusMarker);

  function renderStageSelector() {
    const host = root.querySelector("#mapStageSelHost");
    const block = blocks[state.blockId];
    if (!host || !block) return;
    const entries = Object.entries(block.stage_ids || {});
    if (entries.length <= 1) {
      host.innerHTML = "";
      return;
    }
    const field = isFieldBlock(state.blockId);
    const options = [];
    if (field) {
      options.push(`<option value="" ${state.stageFilter === "" ? "selected" : ""}>本图全部区域 (${entries.length})</option>`);
    }
    for (const [stKey, rawSid] of entries) {
      const sid = String(rawSid);
      const sd = stageDisplayName(meta, sid);
      const label = `${sd.label} (${stKey} · #${sid})`;
      options.push(`<option value="${esc(sid)}" ${state.stageFilter === sid ? "selected" : ""}>${esc(label)}</option>`);
    }
    host.innerHTML = `
      <select id="mapStageSel" style="width:100%;padding:4px 7px;font-size:12px" title="切换共用底图下的具体副本/区域">
        ${options.join("")}
      </select>`;
    host.querySelector("#mapStageSel")?.addEventListener("change", (ev) => {
      state.stageFilter = ev.target.value;
      clearHighlights(state.stageFilter);
      renderTree();
      loadAndRenderBlock(false);
    });
  }

  function renderFilterNote() {
    const host = root.querySelector("#mapFilterNoteHost");
    if (!host) return;
    const bits = [];
    if (state.highlightDropItem) {
      const it = itemDisplay(meta, craft, state.highlightDropItem);
      bits.push(`仅高亮掉落「<b>${esc(it.label)}</b>」的刷点`);
    } else if (state.highlightDropTables.size > 0) {
      bits.push(`仅高亮匹配目标掉落表的刷点`);
    }
    if (state.highlightGatherItem) {
      const it = itemDisplay(meta, craft, state.highlightGatherItem);
      bits.push(`高亮采集物「<b>${esc(it.label)}</b>」`);
    }
    host.innerHTML = bits.length
      ? `<div class="cardSub" style="color:var(--warn)">${bits.join(" · ")}</div>`
      : "";
  }

  function renderTree() {
    const host = root.querySelector("#continentTreeHost");
    const q = foldText(state.treeSearch.trim(), meta.charMap);
    const tree = mapMeta.continentTree || [];
    let html = "";
    for (const grp of tree) {
      if (state.continentFilter !== "all" && grp.continent !== state.continentFilter) continue;
      const matchedBlocks = [];
      for (const b of grp.blocks || []) {
        if (!isMapBlockAvailable(b, serverKey)) continue;
        const stages = b.stages || [];
        const stageNames = stages.map((st) => {
          const sd = stageDisplayName(meta, st.sid);
          return `${sd.zh} ${sd.ja} ${st.stageKey} ${st.sid}`;
        });
        const hay = foldText(`${grp.continent} ${b.id} ${b.name_zh} ${b.name_jp} ${b.name_en} ${stageNames.join(" ")}`, meta.charMap);
        if (q && !hay.includes(q)) continue;
        matchedBlocks.push(b);
      }
      if (matchedBlocks.length === 0) continue;

      const expanded = Boolean(q || state.continentFilter !== "all" || matchedBlocks.some((b) => b.id === state.blockId));
      html += `
        <div class="treeGroup">
          <button type="button" class="treeToggle" data-tree-toggle="${esc(grp.continent)}">
            <span>${esc(grp.continent)}</span>
            <span class="pillCount">${matchedBlocks.length}</span>
          </button>
          <div class="treeList" style="display:${expanded ? "flex" : "none"}">
            ${matchedBlocks
              .map((b) => {
                const title = b.name_zh || b.name_jp || b.name_en || b.id;
                const stages = b.stages || [];
                const isActiveBlock = b.id === state.blockId;
                const showSubStages =
                  stages.length > 1 && (isActiveBlock || Boolean(q));
                const subHtml = showSubStages
                  ? `<div class="treeSubList">${stages
                      .filter((st) => {
                        if (!q || isActiveBlock) return true;
                        const sd = stageDisplayName(meta, st.sid);
                        const shay = foldText(`${sd.zh} ${sd.ja} ${st.stageKey} ${st.sid}`, meta.charMap);
                        return shay.includes(q);
                      })
                      .map((st) => {
                        const sd = stageDisplayName(meta, st.sid);
                        const activeSub = isActiveBlock && state.stageFilter === String(st.sid);
                        return `
                          <div class="treeSubItem ${activeSub ? "on" : ""}" data-select-block="${esc(b.id)}" data-select-stage="${esc(st.sid)}">
                            <span>${esc(sd.label)}</span>
                            <span class="treeItemSub">${esc(st.stageKey)}</span>
                          </div>`;
                      })
                      .join("")}</div>`
                  : "";
                return `
                  <div class="treeItem ${isActiveBlock && (!showSubStages || !state.stageFilter) ? "on" : ""}" data-select-block="${esc(b.id)}">
                    <span>${esc(title)}${b.serverOnly === serverKey ? ` <span class="tag accent" style="font-size:10px;padding:0 5px">專屬</span>` : ""}</span>
                    <span class="treeItemSub">${esc(b.name_en || b.id)} (${stages.length} ${isFieldBlock(b.id) ? "区域" : "独立副本"})</span>
                  </div>
                  ${subHtml}
                `;
              })
              .join("")}
          </div>
        </div>
      `;
    }
    host.innerHTML = html || `<div class="empty">没有匹配的地图</div>`;
  }

  function priorityItems(items, target) {
    return target ? [...items].sort((a, b) =>
      Number(String(b[0]) === target) - Number(String(a[0]) === target)) : items;
  }

  function buildDropHtml(dropTableId, dropsDict, stage) {
    if (!dropTableId) return "";
    const table = dropsDict?.[String(dropTableId)];
    if (!table || !table.items?.length) return "";
    const target = state.highlightDropItem;
    const chips = priorityItems(table.items, target).slice(0, 14)
      .map(it => dropChip(meta, craft, serverKey, state.variant, it, String(it[0]) === target, stage)).join("");
    return `<div style="margin-top:6px"><div class="cardSub" style="margin-bottom:4px">掉落物（点击查素材来源）：</div><div class="chipRow" style="margin:0">${chips}</div></div>`;
  }

  async function loadAndRenderBlock(autoFocusTarget = false) {
    const version = ++renderVersion;
    const block = blocks[state.blockId];
    if (!block) return;

    const scope = { variant: state.variant, stage: state.blockId === voidBlock ? VOID_GUIDE.stage : "" };
    syncChannelNav(root, serverKey, scope);
    renderStageSelector();
    renderFilterNote();

    const blockTitle = block.name_zh || block.name_jp || block.name_en || state.blockId;
    const stageCount = Object.keys(block.stage_ids || {}).length;
    let displayTitle = blockTitle;
    if (state.stageFilter && stageCount > 1) {
      const sd = stageDisplayName(meta, state.stageFilter);
      const stEntry = Object.entries(block.stage_ids || {}).find(([, sid]) => String(sid) === state.stageFilter);
      const stKey = stEntry ? stEntry[0] : "";
      displayTitle = sd.label + (stKey ? ` · ${stKey}` : "");
      if (sd.label !== blockTitle) displayTitle += `（共用底图：${blockTitle}）`;
    }
    root.querySelector("#mobBlockTag").textContent = displayTitle;
    root.querySelector("#mapTitleBadge").textContent = displayTitle;
    const summaryEl = root.querySelector("#mapRenderSummary");
    summaryEl.textContent = "正在加载地图与刷点坐标…";

    for (const [name, group] of Object.entries(layerGroups)) {
      if (name !== "image") group.clearLayers();
    }
    spots.reset();

    if (overlayBlockId !== state.blockId) {
      overlayBlockId = state.blockId;
      layerGroups.image.clearLayers();
      const bounds = [[0, 0], [block.img_height, block.img_width]];
      const urls = mapImageUrls(block.img_file);
      const overlay = L.imageOverlay(urls.primary, bounds).addTo(layerGroups.image);
      overlay.once("error", () => {
        if (root.isConnected && !signal?.aborted && layerGroups.image.hasLayer(overlay)) overlay.setUrl(urls.fallback);
      });
      map.setMaxBounds([
        [-block.img_height * 0.25, -block.img_width * 0.25],
        [block.img_height * 1.25, block.img_width * 1.25],
      ]);
      map.fitBounds(bounds);
    }

    // Stage mappings in this block — strictly isolated by state.stageFilter when set
    const blockStages = new Map(); // sid -> { stageKey, stageNo }
    for (const [stKey, sid] of Object.entries(block.stage_ids || {})) {
      const sidStr = String(sid);
      if (state.stageFilter && sidStr !== state.stageFilter) continue;
      const stageNo = /^st\d+$/i.test(stKey) ? String(Number.parseInt(stKey.slice(2), 10)) : null;
      blockStages.set(sidStr, { stageKey: stKey, stageNo });
    }

    // 1. Connections & Shops
    if (state.layers.connections) {
      for (const c of mapMeta.connections?.[state.blockId] || []) {
        const [wx, wz, toMap, jp, sid] = c;
        const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
        const destination = sid ? stageDisplayName(meta, sid) : {};
        const stName = destination.zh || blocks[toMap]?.name_zh || jp || destination.label || toMap;
        const marker = L.circleMarker([lat, lng], {
          radius: 5,
          color: "#57c08a",
          fillColor: "#57c08a",
          fillOpacity: 0.75,
          weight: 1.5,
        }).addTo(layerGroups.connections);
        const targetBlock = sid && stageToBlock[String(sid)]?.block;
        marker.bindPopup(
          `<div><b>入口：${esc(stName)}</b><div class="cardSub">坐标 (${gx}, ${gy}) · ${esc(toMap)}</div>${
            availableBlock(targetBlock) && (targetBlock !== state.blockId || (sid && String(sid) !== state.stageFilter))
              ? `<button type="button" class="mapBtn" data-jump-block="${esc(targetBlock)}" data-jump-stage="${esc(sid || "")}" style="margin-top:6px">进入该区域地图 →</button>`
              : ""
          }</div>`
        );
      }
    }

    if (state.layers.shops) {
      let targetShop;
      for (const sh of mapMeta.shops || []) {
        if (sh[0] !== state.blockId || !blockStages.has(sh[5]) || !shopPinVisible(sh, serverKey, state.variant)) continue;
        const [, wx, wz, npc, shopId] = sh;
        const special = sh[8] === "exchange";
        const color = special ? "#c084fc" : "#e0b153";
        const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
        const marker = L.circleMarker([lat, lng], {
          radius: 5,
          color,
          fillColor: color,
          fillOpacity: 0.85,
          weight: 1.5,
        }).addTo(layerGroups.shops);
        marker.bindPopup(
          `<div><b>${special ? "兑换" : "商店"} NPC：${esc(npc)}</b><div class="cardSub">${special ? "兑换类型 " : "Shop #"}${esc(String(shopId))} · 坐标 (${gx}, ${gy})${shopPinNote(sh)}</div></div>`
        );
        if (targetOffer && !targetShop && matchesShopTarget(sh, query)) targetShop = marker;
      }
      if (targetShop) {
        map.setView(targetShop.getLatLng(), Math.max(map.getZoom(), 0.75), { animate: false });
        targetShop.openPopup();
        targetOffer = false;
      }
    }

    // 2. Gather points in this block
    const legacy = serverKey === "legacy";
    const gather = legacy ? pack.mapGather : pack.mapGather?.[state.variant];
    const gatheredPins = [];
    for (const sid of blockStages.keys()) {
      for (const { pt, items } of gatherNodes(mapMeta, gather, sid, legacy)) {
        const [gtype, gid, posId, wx, wz] = pt;
        const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
        const matchesHighlight =
          state.highlightGatherItem &&
          (!state.highlightStage || state.highlightStage === sid) &&
          items.some((it) => String(it[0]) === String(state.highlightGatherItem));

        gatheredPins.push({ sid, gtype, gid, posId, lat, lng, gx, gy, wx, wz, items, matchesHighlight });

        if (state.layers.gather) {
          const marker = L.circleMarker([lat, lng], {
            radius: matchesHighlight ? 9 : 4.5,
            color: matchesHighlight ? "#fff3a6" : "#57c08a",
            fillColor: matchesHighlight ? "#e0b153" : "#2f8f63",
            fillOpacity: matchesHighlight ? 0.95 : 0.8,
            weight: matchesHighlight ? 2.5 : 1.2,
          }).addTo(layerGroups.gather);

          const stDisp = stageDisplayName(meta, sid);
          const itemRows = priorityItems(items, state.highlightGatherItem)
            .map((it) => {
              const idisp = itemDisplay(meta, craft, it[0]);
              const qty = it[1] !== it[2] ? `×${it[1]}-${it[2]}` : `×${it[1]}`;
              const origin = legacy ? (it[4] ? " · 指定点" : " · 区域参考") : "";
              const rank = legacy && it[7] ? ` · 区域等级 ≥ ${esc(it[7])}` : "";
              const quality = legacy ? it[8] : it[4];
              const flags = (quality ? ` · Quality ${esc(quality)}` : "") +
                (!legacy && it[5] ? " · 原表标记隐藏" : "");
              const prob = serverKey !== "legacy" && it[3] != null ? ` <b>${esc(chanceText(it[3]))}</b>` : "";
              const isHl = Boolean(state.highlightGatherItem && String(it[0]) === String(state.highlightGatherItem));
              return `<a class="chip${isHl ? " hl" : ""}" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: idisp.label, open: it[0], variant: state.variant }))}">${esc(idisp.label)} ${qty}${prob}${origin}${rank}${flags}</a>`;
            })
            .join("");

          marker.bindPopup(`
            <div>
              <b>${esc(gatherTypeLabel(gtype))}</b> <span class="tag">${esc(stDisp.label)}</span>
              <div class="cardSub">坐标 (${gx}, ${gy}) · Group ${gid} / Pos ${posId}</div>
              ${legacy && items.some(row => !row[4]) ? '<div class="cardSub">区域参考按 Legacy 地图的采集类型和区域筛选，未指定单点。</div>' : ""}
              <div class="chipRow" style="margin-top:6px;max-height:40vh;overflow:auto">${itemRows}</div>
            </div>
          `);
          gatheredPins[gatheredPins.length - 1].marker = marker;
        }
      }
    }

    // 3. Enemy spawns in this block
    const mapSpawnVar = pack.mapSpawns?.[state.variant] || pack.mapSpawns?.normal;
    const isDirectCoord = serverKey === "legacy" && (state.variant === "quest" || state.variant === "caution");
    const vDrops = (pack.server?.variants?.[state.variant]?.drops) || pack.server?.drops || {};

    const { enemyPins, unmappedEnemyCount } = await collectEnemyPins(
      mapSpawnVar?.spawns || [], blockStages, block, vDrops, state, isDirectCoord, qQuestArea);
    if (!root.isConnected || signal?.aborted || version !== renderVersion) return;

    if (state.layers.enemies) {
      for (const pin of enemyPins) {
        const baseColor = spawnColor(pin.flags);
        const marker = L.circleMarker([pin.lat, pin.lng], {
          radius: pin.matchesHighlight ? 10 : pin.flags & 1 ? 7 : 5.5,
          color: pin.matchesHighlight ? "#fff3a6" : "#14161a",
          fillColor: baseColor,
          fillOpacity: 0.92,
          weight: pin.matchesHighlight ? 3 : 1.5,
        }).addTo(layerGroups.enemies);

        const md = monsterDisplayName(meta, pin.mid);
        const sd = stageDisplayName(meta, pin.sid);
        const fLabels = spawnFlagLabels(pin.flags);
        marker.bindPopup(`
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <b>${esc(md.label)}</b>
              <span class="tag accent">Lv${pin.lv}</span>
              ${fLabels.map((fl) => `<span class="tag warn">${esc(fl)}</span>`).join("")}
            </div>
            <div class="cardSub">${esc(md.ja || md.en || "")} · ${esc(pin.mid)}</div>
            <div class="cardSub" style="margin-top:3px">区域：${esc(sd.label)} · 坐标 (${pin.gx}, ${pin.gy})${pin.spawnTime ? ` · 时段 ${esc(pin.spawnTime)}` : ""}</div>
            ${pin.extraLabel ? `<div class="cardSub">任务/点位：${esc(pin.extraLabel)}</div>` : ""}
            ${pin.questRecord ? `<a class="chip" href="${esc(buildHash("/s/legacy/quests", { tab: "spawns", record: pin.questRecord }))}">查看本服任务与奖励</a>` : ""}
            ${buildDropHtml(pin.tid, vDrops, scope.stage)}
            <div style="margin-top:8px">
              <a class="mapBtn" href="${esc(channelHref(serverKey, "enemies", scope, { q: md.label, open: pin.mid }))}">${scope.stage ? "查看虚空敌人详情" : "在敌人图鉴查看全部地点"} →</a>
            </div>
          </div>
        `);
        pin.marker = marker;
      }
    }

    spots.reset(indexSpots(meta, craft, state, enemyPins, gatheredPins, vDrops));
    const place = mapEntryId(state.blockId, state.stageFilter);
    if (lastPlace !== place) {
      lastPlace = place;
      onEntry?.(place);
    }
    summaryEl.textContent = `当前地图：怪物 ${enemyPins.length} 处${unmappedEnemyCount ? `（另有 ${unmappedEnemyCount} 处无坐标）` : ""} · 采集/宝箱 ${gatheredPins.length} 处${legacy && gatheredPins.some(pin => pin.items.some(row => !row[4])) ? "（含区域参考）" : ""}`;

    if (autoFocusTarget) {
      const targetPin =
        enemyPins.find((p) => p.matchesHighlight && p.marker) ||
        gatheredPins.find((p) => p.matchesHighlight && p.marker);
      focusMarker(targetPin);
    }
  }

  function focusMarker(pin) {
    if (!pin?.marker) return;
    map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 0.75), { animate: true });
    pin.marker.openPopup();
  }

  // Live cursor grid XY & world coords
  const cursorGridEl = root.querySelector("#cursorGrid");
  const cursorWorldEl = root.querySelector("#cursorWorld");
  map.on("mousemove", (ev) => {
    const block = blocks[state.blockId];
    if (!block) return;
    const px = ev.latlng.lng;
    const py = block.img_height - ev.latlng.lat;
    const gx = Math.floor(px / 10);
    const gy = Math.floor(py / 10);
    const world = fromPx(px, py, block);
    cursorGridEl.textContent = `(${gx}, ${gy})`;
    cursorWorldEl.textContent = world ? `(${Math.round(world[0])}, ${Math.round(world[1])})` : "—";
  });

  const filters = { spotQueryInput: "spotQuery", mapLvMin: "lvMin", mapLvMax: "lvMax" };
  const preset = new Set(Object.values(filters).filter(key => state[key]));
  let autoGatherTab = Boolean(qGatherItem);

  function clearHighlights(stage = "", clearAll = false) {
    targetOffer = false;
    // Drop only values supplied by the previous link, not manual searches.
    for (const [id, key] of Object.entries(filters)) {
      if (clearAll || preset.has(key)) state[key] = root.querySelector("#" + id).value = "";
    }
    preset.clear();
    if (autoGatherTab && !clearAll) {
      state.rightTab = "enemies";
      for (const tab of root.querySelectorAll("#rightTabPills [data-rtab]")) {
        tab.classList.toggle("on", tab.dataset.rtab === state.rightTab);
      }
    }
    autoGatherTab = false;
    root.querySelector("#clearHighlightBtn")?.remove();
    state.highlightEnemy = state.highlightQuest = state.questRecord = "";
    state.highlightLv = null;
    state.highlightGatherItem = state.highlightDropItem = "";
    state.highlightDropTables = new Set();
    state.highlightStage = stage;
  }

  function selectBlock(block, stage) {
    if (block === voidBlock && !hasVoid(state.variant)) {
      return navigate(channelHref(serverKey, "map", VOID_GUIDE));
    }
    state.blockId = block;
    state.stageFilter = defaultStageFilterForBlock(block, stage || "");
    clearHighlights(state.stageFilter);
    renderTree();
    loadAndRenderBlock(false);
  }

  map.on("popupopen", ev => {
    ev.popup.getElement()?.querySelectorAll("[data-jump-block]").forEach(btn => {
      btn.onclick = () => selectBlock(btn.getAttribute("data-jump-block"), btn.getAttribute("data-jump-stage"));
    });
  });

  // Bind UI controls
  root.querySelector("#mapServerSel")?.addEventListener("change", (ev) => {
    navigate(`#/s/${ev.target.value}/map`);
  });

  root.querySelector("#mapVarSel")?.addEventListener("change", (ev) => {
    if (state.blockId === voidBlock && !hasVoid(ev.target.value)) {
      return navigate(channelHref(serverKey, "map", { variant: ev.target.value }));
    }
    state.variant = ev.target.value;
    clearHighlights(state.stageFilter);
    loadAndRenderBlock(false);
  });

  root.querySelector("#treeSearchInput")?.addEventListener("input", (ev) => {
    state.treeSearch = ev.target.value;
    renderTree();
  });

  root.querySelector("#continentSel")?.addEventListener("change", (ev) => {
    state.continentFilter = ev.target.value;
    renderTree();
  });

  root.querySelector("#continentTreeHost")?.addEventListener("click", (ev) => {
    const toggle = ev.target.closest("[data-tree-toggle]");
    if (toggle) {
      const list = toggle.nextElementSibling;
      if (list) list.style.display = list.style.display === "none" ? "flex" : "none";
      return;
    }
    const blk = ev.target.closest("[data-select-block]");
    if (blk) selectBlock(blk.getAttribute("data-select-block"), blk.getAttribute("data-select-stage"));
  });

  root.querySelectorAll("[data-layer]").forEach((chk) => {
    chk.addEventListener("change", () => {
      state.layers[chk.getAttribute("data-layer")] = chk.checked;
      loadAndRenderBlock(false);
    });
  });

  bindPills(root, "#timePills", "data-time", value => {
    state.timeFilter = value;
    loadAndRenderBlock(false);
  });
  bindPills(root, "#rightTabPills", "data-rtab", value => {
    autoGatherTab = false;
    state.rightTab = value;
    state.spotQuery = root.querySelector("#spotQueryInput").value = "";
    spots.render();
  });
  for (const [id, key] of Object.entries(filters)) {
    root.querySelector("#" + id)?.addEventListener("input", ev => {
      preset.delete(key);
      state[key] = ev.target.value;
      spots.render();
    });
  }
  root.querySelector("#clearHighlightBtn")?.addEventListener("click", () => {
    clearHighlights("", true);
    loadAndRenderBlock(false);
  });

  // Mobile drawer toggles
  const leftPane = root.querySelector("#mapLeftPane");
  const rightPane = root.querySelector("#mapRightPane");
  root.querySelector("#toggleLeftBtn")?.addEventListener("click", () => {
    rightPane.classList.remove("open");
    leftPane.classList.toggle("open");
  });
  root.querySelector("#toggleRightBtn")?.addEventListener("click", () => {
    leftPane.classList.remove("open");
    rightPane.classList.toggle("open");
  });

  renderTree();
  await loadAndRenderBlock(Boolean(state.highlightEnemy || state.highlightQuest || state.highlightGatherItem || state.highlightDropItem || state.highlightDropTables.size));
}
