import {
  buildHash,
  chanceText,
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

function toPx(wx, wz, block) {
  const sc = block.scale;
  const px = block.center_x + wx * sc;
  if (block.pd_pieces?.length) {
    // Piecewise-linear projection for procedural dungeons (stacked deepest=top, entrance=bottom).
    // Tuple: [connect_z, rangeSize, pixel_y_start, pixel_y_entrance, pixel_y_entrance_v]
    const pieces = block.pd_pieces;
    let piece = null;
    for (const p of pieces) {
      if (wz >= p[0] + p[1] && wz <= p[0]) {
        piece = p;
        break;
      }
    }
    if (!piece) {
      piece = wz > pieces[0][0] ? pieces[0] : pieces[pieces.length - 1];
    }
    const localZ = wz - piece[0];
    const py = Math.max(piece[2], Math.min(piece[3], piece[4] + localZ * sc));
    return [px, py];
  }
  const scz = block.scale_z || sc;
  return [px, block.center_y + wz * scz];
}

function fromPx(px, py, block) {
  const sc = block.scale;
  const wx = (px - block.center_x) / sc;
  if (block.pd_pieces?.length) {
    const pieces = block.pd_pieces;
    let piece = pieces[0];
    for (const p of pieces) {
      if (py >= p[2] && py <= p[3]) {
        piece = p;
        break;
      }
    }
    const wz = piece[0] + (py - piece[4]) / sc;
    return [wx, wz];
  }
  const scz = block.scale_z || sc;
  return [wx, (py - block.center_y) / scz];
}

function toLatLng(wx, wz, block) {
  const [px, py] = toPx(wx, wz, block);
  return [block.img_height - py, px, Math.floor(px / 10), Math.floor(py / 10)];
}

function inBlockBounds(px, py, block) {
  return px >= -20 && px <= block.img_width + 20 && py >= -20 && py <= block.img_height + 20;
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

function matchTimeSlot(spawnTime, filter) {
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

export async function renderMapView(root, meta, serverKey, query, navigate, signal) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [mapMeta, pack, craft, L] = await Promise.all([
    loadMapMeta(),
    loadServerPack(serverKey),
    loadCraft(),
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
  const qShop = query.get("shop") || "";
  const qVar = query.get("variant") || "";
  const qQuest = serverKey === "legacy" && qVar === "quest" ? query.get("quest") || "" : "";
  const normalizeArea = (value) => value?.replace("Plataeu", "Plateau").replace("BloodbaneIsland", "BloodbaneIsle");
  const qQuestArea = qQuest ? normalizeArea(query.get("area")) : "";

  const isFieldBlock = (bid) => /^field/i.test(String(bid || ""));
  const tableHasItem = (tid, dropsDict, iid) => {
    if (!tid || !iid) return false;
    const tbl = dropsDict?.[String(tid)];
    return Boolean(tbl?.items?.some((it) => String(it[0]) === String(iid)));
  };

  const initVariant =
    Object.hasOwn(variants, qVar)
      ? qVar
      : srvInfo.defaultVariant || (variantEntries[0] ? variantEntries[0][0] : "normal");

  const availableBlock = (bid) => Object.hasOwn(blocks, bid) && isMapBlockAvailable(blocks[bid], serverKey);
  const stageBlock = (sid) => stageToBlock[sid]?.block;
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
    highlightLv: qLv,
    highlightGatherItem: qGatherItem,
    highlightDropItem: qDropItem,
    highlightDropTables: qDropTables,
    highlightStage: targetStage,
    leftOpen: false,
    rightOpen: false,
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
            <input class="lvInput" id="mapLvMin" type="number" min="1" max="200" value="${esc(state.lvMin)}" placeholder="最低" style="width:70px;padding:3px 6px">
            <span class="cardSub">~</span>
            <input class="lvInput" id="mapLvMax" type="number" min="1" max="200" value="${esc(state.lvMax)}" placeholder="最高" style="width:70px;padding:3px 6px">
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
  let overlayBlockId = "";
  let currentData = { enemies: [], gathers: [], itemDrops: [] };
  const pagerIdx = new Map();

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
      state.highlightStage = state.stageFilter;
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
                  <div class="treeItem ${isActiveBlock && !state.stageFilter ? "on" : ""}" data-select-block="${esc(b.id)}">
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

  function buildDropHtml(dropTableId, dropsDict) {
    if (!dropTableId) return "";
    const table = dropsDict?.[String(dropTableId)];
    if (!table || !table.items?.length) return "";
    const ordered = [...table.items];
    if (state.highlightDropItem) {
      ordered.sort(
        (a, b) =>
          Number(String(b[0]) === String(state.highlightDropItem)) -
          Number(String(a[0]) === String(state.highlightDropItem))
      );
    }
    const chips = ordered
      .slice(0, 14)
      .map((it) => {
        const info = itemDisplay(meta, craft, it[0]);
        const qty = it[1] !== it[2] ? ` ×${it[1]}-${it[2]}` : it[2] > 1 ? ` ×${it[2]}` : "";
        const isHl = Boolean(state.highlightDropItem && String(it[0]) === String(state.highlightDropItem));
        const href = buildHash(`/s/${serverKey}/materials`, {
          q: info.label,
          open: it[0],
          variant: state.variant,
        });
        return `<a class="chip${isHl ? " hl" : ""}" href="${esc(href)}">${esc(info.label)} <b>${esc(chanceText(it[3]))}</b>${esc(qty)}</a>`;
      })
      .join("");
    return `<div style="margin-top:6px"><div class="cardSub" style="margin-bottom:4px">掉落物（点击查素材来源）：</div><div class="chipRow" style="margin:0">${chips}</div></div>`;
  }

  async function loadAndRenderBlock(autoFocusTarget = false) {
    const version = ++renderVersion;
    const block = blocks[state.blockId];
    if (!block) return;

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
    currentData = { enemies: [], gathers: [], itemDrops: [] };
    pagerIdx.clear();
    renderSpotSearch();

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
        if (sh[0] !== state.blockId) continue;
        const [, wx, wz, npc, shopId] = sh;
        const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
        const marker = L.circleMarker([lat, lng], {
          radius: 5,
          color: "#e0b153",
          fillColor: "#e0b153",
          fillOpacity: 0.85,
          weight: 1.5,
        }).addTo(layerGroups.shops);
        marker.bindPopup(
          `<div><b>商店 NPC：${esc(npc)}</b><div class="cardSub">Shop #${esc(String(shopId))} · 坐标 (${gx}, ${gy})</div></div>`
        );
        if (!targetShop && String(shopId) === qShop) targetShop = marker;
      }
      targetShop?.openPopup();
    }

    // 2. Gather points in this block
    const serverGatherAll = pack.mapGather || {};
    const serverGatherVar =
      serverKey === "legacy"
        ? serverGatherAll
        : serverGatherAll[state.variant] || serverGatherAll.normal || {};

    const gatheredPins = [];
    for (const [sid, info] of blockStages.entries()) {
      if (!info.stageNo) continue;
      const pts = mapMeta.gatherPoints?.[info.stageNo] || [];
      const stageData = serverGatherVar[sid];
      for (const pt of pts) {
        const [gtype, gid, posId, wx, wz] = pt;
        let items = [];
        if (serverKey === "legacy") {
          items = Array.isArray(stageData) ? stageData : [];
        } else if (stageData && typeof stageData === "object") {
          items = stageData[`${gid}:${posId}`] || [];
        }
        if (items.length === 0) continue;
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
          const orderedItems = [...items];
          if (state.highlightGatherItem) {
            orderedItems.sort(
              (a, b) =>
                Number(String(b[0]) === String(state.highlightGatherItem)) -
                Number(String(a[0]) === String(state.highlightGatherItem))
            );
          }
          const itemRows = orderedItems
            .slice(0, 16)
            .map((it) => {
              const idisp = itemDisplay(meta, craft, it[0]);
              const qty = serverKey === "legacy" ? `×${it[1]}-${it[2]}` : it[1] !== it[2] ? `×${it[1]}-${it[2]}` : `×${it[1]}`;
              const prob = serverKey !== "legacy" && it[3] != null ? ` <b>${esc(chanceText(it[3]))}</b>` : "";
              const isHl = Boolean(state.highlightGatherItem && String(it[0]) === String(state.highlightGatherItem));
              return `<a class="chip${isHl ? " hl" : ""}" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: idisp.label, open: it[0], variant: state.variant }))}">${esc(idisp.label)} ${qty}${prob}</a>`;
            })
            .join("");

          marker.bindPopup(`
            <div>
              <b>${esc(gatherTypeLabel(gtype))}</b> <span class="tag">${esc(stDisp.label)}</span>
              <div class="cardSub">坐标 (${gx}, ${gy}) · Group ${gid} / Pos ${posId}</div>
              ${serverKey === "legacy" ? `<div class="cardSub">Legacy 本服仅提供本区域采集汇总（共 ${items.length} 项，未细分单点）</div>` : ""}
              <div class="chipRow" style="margin-top:6px">${itemRows}</div>
            </div>
          `);
          marker.__pinMeta = gatheredPins[gatheredPins.length - 1];
          gatheredPins[gatheredPins.length - 1].marker = marker;
        }
      }
    }

    // 3. Enemy spawns in this block
    const mapSpawnVar = pack.mapSpawns?.[state.variant] || pack.mapSpawns?.normal;
    const isDirectCoord = serverKey === "legacy" && (state.variant === "quest" || state.variant === "caution");
    const vDrops = (pack.server?.variants?.[state.variant]?.drops) || pack.server?.drops || {};

    const enemyPins = [];
    let unmappedEnemyCount = 0;
    const matchesDropCriteria = (tid) => {
      if (state.highlightDropTables.size > 0 && !state.highlightDropTables.has(String(tid))) return false;
      if (state.highlightDropItem && !tableHasItem(tid, vDrops, state.highlightDropItem)) return false;
      return true;
    };
    if (mapSpawnVar) {
      if (isDirectCoord) {
        for (const sp of mapSpawnVar.spawns || []) {
          const [mid, sid, lv, tid, wx, wz, flags, label, questId, area] = sp;
          if (!blockStages.has(String(sid))) continue;
          const [px, py] = toPx(wx, wz, block);
          if (!inBlockBounds(px, py, block)) {
            unmappedEnemyCount++;
            continue;
          }
          const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
          const matchesStage = !state.highlightStage || String(sid) === state.highlightStage;
          const matchesQuest = state.highlightQuest && state.variant === "quest" && String(questId) === state.highlightQuest &&
            (!qQuestArea || normalizeArea(area) === qQuestArea);
          const matchesEnemy = state.highlightEnemy && mid === state.highlightEnemy &&
            (state.highlightLv === null || lv === state.highlightLv) &&
            matchesDropCriteria(tid);
          const matchesDropOnly = !state.highlightEnemy && !state.highlightQuest &&
            (state.highlightDropItem || state.highlightDropTables.size > 0) &&
            matchesDropCriteria(tid);
          const matchesHighlight = matchesStage && (matchesQuest || matchesEnemy || matchesDropOnly);
          enemyPins.push({
            mid,
            sid: String(sid),
            lv,
            tid,
            flags,
            spawnTime: "",
            extraLabel: label,
            lat,
            lng,
            gx,
            gy,
            wx,
            wz,
            matchesHighlight,
          });
        }
      } else {
        // Load enemyPositions/<stageNo>.json for all stages in this block
        const stageNosNeeded = new Set();
        const blockRows = [];
        for (const sp of mapSpawnVar.spawns || []) {
          const sid = String(sp[1]);
          const stInfo = blockStages.get(sid);
          if (!stInfo || !stInfo.stageNo) continue;
          if (!matchTimeSlot(sp[8], state.timeFilter)) continue;
          stageNosNeeded.add(stInfo.stageNo);
          blockRows.push({ sp, stageNo: stInfo.stageNo });
        }

        const lookupByStageNo = new Map(await Promise.all(
          [...stageNosNeeded].map(async (sno) => [sno, await loadEnemyPositions(sno)])
        ));
        if (!root.isConnected || signal?.aborted || version !== renderVersion) return;

        for (const { sp, stageNo } of blockRows) {
          const [mid, sid, lv, tid, , groupId, posIdx, flags, spawnTime] = sp;
          const position = lookupByStageNo.get(stageNo)?.get(`${groupId}|${posIdx}`);
          if (!position) {
            unmappedEnemyCount++;
            continue;
          }
          const { x: wx, z: wz } = position;
          const [px, py] = toPx(wx, wz, block);
          if (!inBlockBounds(px, py, block)) {
            unmappedEnemyCount++;
            continue;
          }
          const [lat, lng, gx, gy] = toLatLng(wx, wz, block);
          const matchesStage = !state.highlightStage || String(sid) === state.highlightStage;
          const matchesEnemy = state.highlightEnemy &&
            mid === state.highlightEnemy &&
            (state.highlightLv === null || lv === state.highlightLv) &&
            matchesDropCriteria(tid);
          const matchesDropOnly = !state.highlightEnemy &&
            (state.highlightDropItem || state.highlightDropTables.size > 0) &&
            matchesDropCriteria(tid);
          const matchesHighlight = matchesStage && (matchesEnemy || matchesDropOnly);
          enemyPins.push({
            mid,
            sid: String(sid),
            lv,
            tid,
            flags,
            spawnTime,
            extraLabel: "",
            lat,
            lng,
            gx,
            gy,
            wx,
            wz,
            matchesHighlight,
          });
        }
      }
    }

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
            ${buildDropHtml(pin.tid, vDrops)}
            <div style="margin-top:8px">
              <a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/enemies`, { q: md.label, open: pin.mid, variant: state.variant }))}">在敌人图鉴查看全部地点 →</a>
            </div>
          </div>
        `);
        pin.marker = marker;
      }
    }

    // Build drop-item reverse index for Spot Search "掉落物" tab
    const itemDropMap = new Map();
    for (const pin of enemyPins) {
      if (!pin.tid) continue;
      const table = vDrops[String(pin.tid)];
      const itemIds = new Set((table?.items || []).map(([id]) => String(id)));
      for (const iid of itemIds) {
        let arr = itemDropMap.get(iid);
        if (!arr) {
          arr = [];
          itemDropMap.set(iid, arr);
        }
        arr.push(pin);
      }
    }

    currentData = {
      enemies: enemyPins,
      gathers: gatheredPins,
      itemDrops: [...itemDropMap.entries()].map(([iid, pins]) => ({ iid, pins })),
    };

    summaryEl.textContent = `当前地图：怪物 ${enemyPins.length} 处${unmappedEnemyCount ? `（另有 ${unmappedEnemyCount} 处无坐标）` : ""} · 采集/宝箱 ${gatheredPins.length} 处`;
    renderSpotSearch();

    if (autoFocusTarget) {
      const targetPin =
        enemyPins.find((p) => p.matchesHighlight && p.marker) ||
        gatheredPins.find((p) => p.matchesHighlight && p.marker);
      if (targetPin?.marker) {
        map.setView([targetPin.lat, targetPin.lng], Math.max(map.getZoom(), 0.75), { animate: true });
        targetPin.marker.openPopup();
      }
    }
  }

  function focusMarker(pin) {
    if (!pin?.marker) return;
    map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 0.75), { animate: true });
    pin.marker.openPopup();
  }

  function renderSpotSearch() {
    const host = root.querySelector("#spotListHost");
    const q = foldText(state.spotQuery.trim(), meta.charMap);
    const minLv = state.lvMin !== "" ? Number(state.lvMin) : null;
    const maxLv = state.lvMax !== "" ? Number(state.lvMax) : null;

    if (state.rightTab === "enemies") {
      // Group strictly by (mid, exactLv)
      const groups = new Map();
      for (const pin of currentData.enemies) {
        if (minLv !== null && pin.lv < minLv) continue;
        if (maxLv !== null && pin.lv > maxLv) continue;
        const gk = `${pin.mid}|${pin.lv}`;
        let arr = groups.get(gk);
        if (!arr) {
          arr = [];
          groups.set(gk, arr);
        }
        arr.push(pin);
      }

      const items = [];
      const hasDropFilter = Boolean(state.highlightDropItem || state.highlightDropTables.size > 0);
      for (const [gk, pins] of groups.entries()) {
        const [mid, lvStr] = gk.split("|");
        const md = monsterDisplayName(meta, mid);
        if (q && !foldText(`${mid} ${md.label} ${md.zh} ${md.ja} ${md.en}`, meta.charMap).includes(q)) continue;
        const matchedPins = pins.filter((p) => p.matchesHighlight);
        const displayPins = hasDropFilter && matchedPins.length > 0 ? matchedPins : pins;
        items.push({ gk, mid, lv: Number(lvStr), md, pins: displayPins, highlighted: matchedPins.length > 0 });
      }
      items.sort((a, b) => Number(b.highlighted) - Number(a.highlighted) || a.lv - b.lv || b.pins.length - a.pins.length);

      host.innerHTML =
        items.length === 0
          ? `<div class="empty">当前地图没有匹配的敌人刷点</div>`
          : items
              .slice(0, 120)
              .map((it) => {
                const idx = pagerIdx.get(it.gk) || 0;
                const safeIdx = ((idx % it.pins.length) + it.pins.length) % it.pins.length;
                return `
                  <div class="spotCard ${it.highlighted ? "on" : ""}" data-spot-group="${esc(it.gk)}">
                    <div class="spotCardRow">
                      <b>${esc(it.md.label)}</b>
                      <span class="tag accent">Lv${it.lv}</span>
                    </div>
                    <div class="spotCardRow">
                      <span class="cardSub">${esc(it.md.ja || it.mid)}</span>
                      <span class="spotPager">
                        <button type="button" data-page="-1" data-pg-key="${esc(it.gk)}">◀</button>
                        <span>${safeIdx + 1}/${it.pins.length}</span>
                        <button type="button" data-page="1" data-pg-key="${esc(it.gk)}">▶</button>
                      </span>
                    </div>
                  </div>
                `;
              })
              .join("");

      host.querySelectorAll("[data-spot-group]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          const pgBtn = ev.target.closest("[data-page]");
          const gk = card.getAttribute("data-spot-group");
          const item = items.find((x) => x.gk === gk);
          if (!item) return;
          let cur = pagerIdx.get(gk) || 0;
          if (pgBtn) {
            cur = (cur + Number(pgBtn.getAttribute("data-page")) + item.pins.length) % item.pins.length;
            pagerIdx.set(gk, cur);
            renderSpotSearch();
          }
          focusMarker(item.pins[cur % item.pins.length]);
        });
      });
    } else if (state.rightTab === "gather") {
      const byItem = new Map();
      for (const pin of currentData.gathers) {
        for (const it of pin.items) {
          const iid = String(it[0]);
          let arr = byItem.get(iid);
          if (!arr) {
            arr = [];
            byItem.set(iid, arr);
          }
          arr.push(pin);
        }
      }
      const rows = [];
      for (const [iid, pins] of byItem.entries()) {
        const disp = itemDisplay(meta, craft, iid);
        if (q && !foldText(`${iid} ${disp.zh} ${disp.ja} ${disp.en}`, meta.charMap).includes(q)) continue;
        rows.push({
          gk: `g:${iid}`,
          iid,
          disp,
          pins,
          highlighted: state.highlightGatherItem === iid,
        });
      }
      rows.sort((a, b) => Number(b.highlighted) - Number(a.highlighted) || b.pins.length - a.pins.length);

      host.innerHTML =
        rows.length === 0
          ? `<div class="empty">当前地图没有匹配的采集物品</div>`
          : rows
              .slice(0, 140)
              .map((it) => {
                const idx = pagerIdx.get(it.gk) || 0;
                const safeIdx = ((idx % it.pins.length) + it.pins.length) % it.pins.length;
                return `
                  <div class="spotCard ${it.highlighted ? "on" : ""}" data-spot-group="${esc(it.gk)}">
                    <div class="spotCardRow">
                      <b>${esc(it.disp.label)}</b>
                      <span class="tag ok">${it.pins.length} 处</span>
                    </div>
                    <div class="spotCardRow">
                      <span class="cardSub">${esc(it.disp.jaLabel || `ID ${it.iid}`)}</span>
                      <span class="spotPager">
                        <button type="button" data-page="-1" data-pg-key="${esc(it.gk)}">◀</button>
                        <span>${safeIdx + 1}/${it.pins.length}</span>
                        <button type="button" data-page="1" data-pg-key="${esc(it.gk)}">▶</button>
                      </span>
                    </div>
                  </div>
                `;
              })
              .join("");

      host.querySelectorAll("[data-spot-group]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          const pgBtn = ev.target.closest("[data-page]");
          const gk = card.getAttribute("data-spot-group");
          const item = rows.find((x) => x.gk === gk);
          if (!item) return;
          let cur = pagerIdx.get(gk) || 0;
          if (pgBtn) {
            cur = (cur + Number(pgBtn.getAttribute("data-page")) + item.pins.length) % item.pins.length;
            pagerIdx.set(gk, cur);
            renderSpotSearch();
          }
          focusMarker(item.pins[cur % item.pins.length]);
        });
      });
    } else {
      const rows = [];
      for (const { iid, pins } of currentData.itemDrops) {
        const disp = itemDisplay(meta, craft, iid);
        if (q && !foldText(`${iid} ${disp.zh} ${disp.ja} ${disp.en}`, meta.charMap).includes(q)) continue;
        rows.push({ gk: `d:${iid}`, iid, disp, pins });
      }
      rows.sort((a, b) => b.pins.length - a.pins.length);
      host.innerHTML =
        rows.length === 0
          ? `<div class="empty">当前地图没有匹配的掉落物</div>`
          : rows
              .slice(0, 140)
              .map((it) => {
                const idx = pagerIdx.get(it.gk) || 0;
                const safeIdx = ((idx % it.pins.length) + it.pins.length) % it.pins.length;
                return `
                  <div class="spotCard" data-spot-group="${esc(it.gk)}">
                    <div class="spotCardRow">
                      <b>${esc(it.disp.label)}</b>
                      <span class="tag accent">${it.pins.length} 怪</span>
                    </div>
                    <div class="spotCardRow">
                      <span class="cardSub">${esc(it.disp.jaLabel || `ID ${it.iid}`)}</span>
                      <span class="spotPager">
                        <button type="button" data-page="-1" data-pg-key="${esc(it.gk)}">◀</button>
                        <span>${safeIdx + 1}/${it.pins.length}</span>
                        <button type="button" data-page="1" data-pg-key="${esc(it.gk)}">▶</button>
                      </span>
                    </div>
                  </div>
                `;
              })
              .join("");

      host.querySelectorAll("[data-spot-group]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          const pgBtn = ev.target.closest("[data-page]");
          const gk = card.getAttribute("data-spot-group");
          const item = rows.find((x) => x.gk === gk);
          if (!item) return;
          let cur = pagerIdx.get(gk) || 0;
          if (pgBtn) {
            cur = (cur + Number(pgBtn.getAttribute("data-page")) + item.pins.length) % item.pins.length;
            pagerIdx.set(gk, cur);
            renderSpotSearch();
          }
          focusMarker(item.pins[cur % item.pins.length]);
        });
      });
    }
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
    const [rawWx, rawWz] = fromPx(px, py, block);
    const wx = Math.round(rawWx);
    const wz = Math.round(rawWz);
    cursorGridEl.textContent = `(${gx}, ${gy})`;
    cursorWorldEl.textContent = `(${wx}, ${wz})`;
  });

  // Popup jump-to-block handler
  map.on("popupopen", (ev) => {
    const el = ev.popup.getElement();
    el?.querySelectorAll("[data-jump-block]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetBlk = btn.getAttribute("data-jump-block");
        const targetSid = btn.getAttribute("data-jump-stage") || "";
        state.blockId = targetBlk;
        state.stageFilter = defaultStageFilterForBlock(targetBlk, targetSid);
        state.highlightEnemy = "";
        state.highlightQuest = "";
        state.highlightLv = null;
        state.highlightGatherItem = "";
        state.highlightDropItem = "";
        state.highlightDropTables = new Set();
        state.highlightStage = state.stageFilter;
        renderTree();
        loadAndRenderBlock(false);
      });
    });
  });

  // Bind UI controls
  root.querySelector("#mapServerSel")?.addEventListener("change", (ev) => {
    navigate(`#/s/${ev.target.value}/map`);
  });

  root.querySelector("#mapVarSel")?.addEventListener("change", (ev) => {
    state.variant = ev.target.value;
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
    if (blk) {
      const nextBlock = blk.getAttribute("data-select-block");
      const nextStage = blk.getAttribute("data-select-stage") || "";
      state.blockId = nextBlock;
      state.stageFilter = defaultStageFilterForBlock(nextBlock, nextStage);
      state.highlightEnemy = "";
      state.highlightQuest = "";
      state.highlightLv = null;
      state.highlightGatherItem = "";
      state.highlightDropItem = "";
      state.highlightDropTables = new Set();
      state.highlightStage = state.stageFilter;
      renderTree();
      loadAndRenderBlock(false);
    }
  });

  root.querySelectorAll("[data-layer]").forEach((chk) => {
    chk.addEventListener("change", () => {
      state.layers[chk.getAttribute("data-layer")] = chk.checked;
      loadAndRenderBlock(false);
    });
  });

  root.querySelector("#timePills")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-time]");
    if (!btn) return;
    state.timeFilter = btn.getAttribute("data-time");
    root.querySelectorAll("#timePills .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-time") === state.timeFilter);
    });
    loadAndRenderBlock(false);
  });

  root.querySelector("#rightTabPills")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-rtab]");
    if (!btn) return;
    state.rightTab = btn.getAttribute("data-rtab");
    state.spotQuery = "";
    root.querySelector("#spotQueryInput").value = "";
    root.querySelectorAll("#rightTabPills .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-rtab") === state.rightTab);
    });
    renderSpotSearch();
  });

  root.querySelector("#spotQueryInput")?.addEventListener("input", (ev) => {
    state.spotQuery = ev.target.value;
    renderSpotSearch();
  });
  root.querySelector("#mapLvMin")?.addEventListener("input", (ev) => {
    state.lvMin = ev.target.value;
    renderSpotSearch();
  });
  root.querySelector("#mapLvMax")?.addEventListener("input", (ev) => {
    state.lvMax = ev.target.value;
    renderSpotSearch();
  });
  root.querySelector("#clearHighlightBtn")?.addEventListener("click", (ev) => {
    state.highlightEnemy = "";
    state.highlightQuest = "";
    state.highlightLv = null;
    state.highlightGatherItem = "";
    state.highlightDropItem = "";
    state.highlightDropTables = new Set();
    state.highlightStage = "";
    state.spotQuery = "";
    state.lvMin = "";
    state.lvMax = "";
    ev.target.remove();
    root.querySelector("#spotQueryInput").value = "";
    root.querySelector("#mapLvMin").value = "";
    root.querySelector("#mapLvMax").value = "";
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
