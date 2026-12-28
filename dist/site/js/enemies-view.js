import {
  buildHash,
  bindPills,
  channelHref,
  compareNames,
  dropChip,
  dropRateNote,
  dropTableKeys,
  esc,
  foldText,
  hasMapPins,
  itemDisplay,
  loadCraft,
  loadServerPack,
  monsterDisplayName,
  toggleDetail,
  scrollToTableRow,
  snapshotIndex,
  stageDisplayName,
  stageNotice,
  syncChannelNav,
} from "./store.js";

// Build per-monster index grouped strictly by (variant, stageId, exactLv, dropTableContent)
export const enemyIndex = snapshotIndex((meta, craft, pack, variant, stage = "") => {
  const variants = pack.server?.variants || {};
  const variantEntries = Object.entries(variants);
  const variantRank = new Map(variantEntries.map(([vk], idx) => [vk, idx]));
  const fallback = { label: "普通", spots: pack.server?.spots || [], drops: pack.server?.drops || {} };
  const selectedVars =
    variant === "all" && variantEntries.length > 0
      ? variantEntries
      : [[variant === "all" ? "normal" : variant, variants[variant] || fallback]];

  const byMon = new Map();
  for (const [vkey, vd] of selectedVars) {
    const vlabel = vd.label || vkey;
    const drops = vd.drops || {};
    // Equal item multisets get the same short key. An empty table and a
    // missing table still share the empty key, with separate map IDs below.
    const tableKeys = dropTableKeys(drops);

    for (const sp of vd.spots || []) {
      const mid = sp[0];
      const sid = String(sp[1]);
      if (stage && sid !== stage) continue;
      const lv = Number(sp[2] || 0);
      const tids = (sp[6] || []).map(String).filter(tid => tableKeys.has(tid));
      const dropSig = tids.length === 1 ? tableKeys.get(tids[0]) : tids.map(id => tableKeys.get(id)).sort().join(";");

      let entry = byMon.get(mid);
      if (!entry) {
        const disp = monsterDisplayName(meta, mid);
        entry = {
          id: mid,
          disp,
          stages: new Set(),
          spotCount: 0,
          groups: new Map(), // "vkey|sid|lv|dropSig" -> group
          dropIds: new Set(),
        };
        byMon.set(mid, entry);
      }
      entry.spotCount += 1;
      entry.stages.add(sid);

      const gkey = `${vkey}|${sid}|${lv}|${dropSig}`;
      let grp = entry.groups.get(gkey);
      if (!grp) {
        grp = {
          vkey,
          vlabel,
          sid,
          lv,
          spotCount: 0,
          itemIds: new Set(),
          tables: new Map(),
        };
        entry.groups.set(gkey, grp);
      }
      grp.spotCount += 1;
      // Both a missing table and a real empty one have the empty signature.
      // Preserve their distinct map IDs even when they form a single group.
      if (!tids.length) grp.tables.set("0", []);
      for (const tid of tids) {
        if (grp.tables.has(tid)) continue;
        const items = drops[tid].items || [];
        grp.tables.set(tid, items);
        for (const [id] of items) {
          grp.itemIds.add(String(id));
          entry.dropIds.add(String(id));
        }
      }
    }
  }

  const list = [];
  for (const e of byMon.values()) {
    const groupsList = [...e.groups.values()].sort(
      (a, b) =>
        (variantRank.get(a.vkey) ?? 99) - (variantRank.get(b.vkey) ?? 99) ||
        a.lv - b.lv ||
        String(a.sid).localeCompare(String(b.sid)) ||
        b.spotCount - a.spotCount
    );
    // Siblings are consecutive because channel, level and stage lead the sort.
    for (let i = 0; i < groupsList.length;) {
      const { vkey, sid, lv } = groupsList[i];
      let end = i + 1;
      while (end < groupsList.length && groupsList[end].vkey === vkey &&
             groupsList[end].sid === sid && groupsList[end].lv === lv) end++;
      for (let j = i; j < end; j++) {
        const group = groupsList[j];
        group.hasSiblingDropTables = end - i > 1;
        group.dropGroupNo = j - i + 1;
        group.dropGroupTotal = end - i;
      }
      i = end;
    }
    list.push({
      id: e.id, disp: e.disp, spotCount: e.spotCount, stages: e.stages, dropIds: e.dropIds, groupsList,
      searchText: null,
    });
  }
  list.sort((a, b) => b.spotCount - a.spotCount || compareNames(a.disp.label, b.disp.label));
  return list;
}, 2);

function searchText(meta, craft, entry) {
  const names = ({ zh, ja, en }) => `${zh} ${ja} ${en}`;
  return foldText([entry.id, names(entry.disp),
    Array.from(entry.dropIds, id => names(itemDisplay(meta, craft, id))).join(" "),
    Array.from(entry.stages, sid => names(stageDisplayName(meta, sid))).join(" "),
  ].join(" "), meta.charMap);
}

export async function renderEnemiesView(root, meta, serverKey, query, navigate, signal, onEntry) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft] = await Promise.all([loadServerPack(serverKey), loadCraft(serverKey)]);
  if (!root.isConnected) return;
  const variants = pack.server?.variants || {};
  const variantEntries = Object.entries(variants);
  const hasVariants = variantEntries.length > 1;
  const deepLinkOpen = query.get("open") || "";
  const state = {
    variant: query.get("variant") || "all",
    stage: query.get("stage") || "",
    q: query.get("q") || "",
    item: query.get("item") || "",
    lvMin: query.get("lvMin") || "",
    lvMax: query.get("lvMax") || "",
    open: deepLinkOpen,
    deepLink: Boolean(deepLinkOpen),
    limit: 200,
  };

  if (state.variant !== "all" && !Object.hasOwn(variants, state.variant)) {
    state.variant = hasVariants ? "all" : Object.keys(variants)[0] || "normal";
  }

  const buildIndex = () => enemyIndex(meta, craft, pack, state.variant, state.stage);
  let index = buildIndex();

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 敌人图鉴</div>
        <span class="tag accent">按精确等级 & 频道区分 · 点地点直跳互动地图</span>
        <span class="spacer"></span>
        <a class="mapBtn" id="enMapLink" href="${esc(channelHref(serverKey, "map", state))}">🗺️ 打开本服互动地图</a>
      </div>

      ${
        hasVariants
          ? `<div class="pills" id="enVariants">
              <span class="tag">玩法/频道</span>
              <button type="button" class="pill ${state.variant === "all" ? "on" : ""}" data-var="all">全部频道</button>
              ${variantEntries
                .map(
                  ([vk, vd]) =>
                    `<button type="button" class="pill ${state.variant === vk ? "on" : ""}" data-var="${esc(vk)}">${esc(vd.label)}${state.stage ? "" : ` <span class="pillCount">${vd.stats?.spots || 0}</span>`}</button>`
                )
                .join("")}
            </div>`
          : ""
      }

      <div class="searchRow">
        <input class="searchInput" id="enQuery" value="${esc(state.q)}" placeholder="搜索怪物名、编号 (0x…)、地点或掉落物（支持简体）">
        <span class="tag">等级</span>
        <input class="lvInput" id="enLvMin" type="number" min="1" value="${esc(state.lvMin)}" placeholder="最低">
        <span class="cardSub">~</span>
        <input class="lvInput" id="enLvMax" type="number" min="1" value="${esc(state.lvMax)}" placeholder="最高">
      </div>
      ${stageNotice(meta, serverKey, "enemies", state)}
      ${dropRateNote(serverKey)}
      <div id="enItemFilterHost"></div>
      <div style="margin-bottom:8px"><span class="tag" id="enMeta"></span></div>

      <div class="tableWrap" id="enTableWrap">
        <table>
          <thead>
            <tr>
              <th>怪物名称</th>
              <th>日文原名</th>
              <th>编号</th>
              <th>分布等级</th>
              <th class="num">出现地点数</th>
              <th class="num">刷新点总数</th>
            </tr>
          </thead>
          <tbody id="enTbody"></tbody>
        </table>
      </div>
      <div id="enMoreRow" style="margin-top:10px;text-align:center"></div>
    </div>
  `;

  const tbody = root.querySelector("#enTbody");
  const metaEl = root.querySelector("#enMeta");
  const moreEl = root.querySelector("#enMoreRow");
  const itemFilterHost = root.querySelector("#enItemFilterHost");
  const mapLink = root.querySelector("#enMapLink");
  syncChannelNav(root, serverKey, state);

  function renderItemFilterBar() {
    if (!state.item) {
      itemFilterHost.innerHTML = "";
      return;
    }
    const it = itemDisplay(meta, craft, state.item);
    itemFilterHost.innerHTML = `
      <div class="filterNotice">
        <span>当前仅显示掉落 <b>${esc(it.label)}</b>（ID ${esc(state.item)}）的敌人与副本</span>
        <button type="button" id="clearEnItemBtn" style="padding:2px 8px;font-size:11.5px">显示全部掉落与刷点</button>
      </div>`;
    itemFilterHost.querySelector("#clearEnItemBtn")?.addEventListener("click", () => {
      state.item = "";
      state.deepLink = false;
      renderItemFilterBar();
      renderRows();
    });
  }

  function renderRows() {
    const q = foldText(state.q.trim(), meta.charMap);
    const minLv = state.lvMin !== "" ? Number(state.lvMin) : null;
    const maxLv = state.lvMax !== "" ? Number(state.lvMax) : null;

    const hasLevelFilter = minLv !== null || maxLv !== null;
    const hasGroupFilter = hasLevelFilter || Boolean(state.item);
    const matchesGroup = (g) =>
      (!state.item || g.itemIds.has(state.item)) &&
      (!hasLevelFilter || (g.lv > 0 && (minLv === null || g.lv >= minLv) && (maxLv === null || g.lv <= maxLv)));

    const filtered = [];
    for (const e of index) {
      const linked = state.deepLink && e.id === deepLinkOpen;
      if (!linked && q && !(e.searchText ??= searchText(meta, craft, e)).includes(q)) continue;
      if (state.item && !e.dropIds.has(state.item)) continue;
      const matchedGroups = hasGroupFilter ? e.groupsList.filter(matchesGroup) : e.groupsList;
      if (!matchedGroups.length) continue;
      const row = { e, matchedGroups };
      if (linked) filtered.unshift(row);
      else filtered.push(row);
    }

    const shown = filtered.slice(0, state.limit);
    metaEl.textContent = `筛出 ${filtered.length} / 共 ${index.length} 种怪物（已按频道、地点、精确等级与掉落表严格区分，点击行展开并跳转地图）`;

    if (shown.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">没有匹配的怪物</td></tr>`;
      moreEl.innerHTML = "";
      return;
    }

    let html = "";
    for (const { e, matchedGroups } of shown) {
      const open = state.open === e.id;
      const levels = [...new Set(matchedGroups.map((g) => g.lv).filter((lv) => lv > 0))].sort((a, b) => a - b);
      const lvChips = levels.length <= 5
        ? levels.map((lv) => `Lv${lv}`).join(", ")
        : `Lv${levels[0]}～Lv${levels.at(-1)} (${levels.length}个等级)`;
      const stageCount = hasGroupFilter ? new Set(matchedGroups.map((g) => g.sid)).size : e.stages.size;
      const spotTotal = hasGroupFilter ? matchedGroups.reduce((s, g) => s + g.spotCount, 0) : e.spotCount;
      html += `
        <tr class="${open ? "on" : ""}" data-enemy-row="${esc(e.id)}">
          <td><b>${esc(e.disp.label)}</b></td>
          <td>${esc(e.disp.ja)}</td>
          <td class="mono">${esc(e.id)}</td>
          <td>${esc(lvChips || "—")}</td>
          <td class="num">${stageCount}</td>
          <td class="num">${spotTotal}</td>
        </tr>
      `;
      if (open) {
        const groupsHtml = matchedGroups
          .map((g) => {
            const st = stageDisplayName(meta, g.sid);
            const seenDrops = new Map();
            for (const items of g.tables.values()) {
              for (const it of items) {
                const iid = String(it[0]);
                const sig = `${iid}|${it[1]}|${it[2]}|${it[3]}`;
                const entry = seenDrops.get(sig);
                if (!entry) seenDrops.set(sig, { it, table: items, isTarget: iid === state.item });
                else if (entry.table === items) entry.repeated = true;
              }
            }
            const dropEntries = [...seenDrops.values()];
            if (state.item) {
              dropEntries.sort((a, b) => Number(b.isTarget) - Number(a.isTarget));
            }
            const dropChips = dropEntries.map(({ it, isTarget, repeated }) =>
              dropChip(meta, craft, serverKey, g.vkey, it, isTarget, state.stage) +
              (repeated ? '<span class="cardSub">同表重复项，合并展示</span>' : ""));
            const mapHref = buildHash(`/s/${serverKey}/map`, {
              stage: g.sid, enemy: e.id, lv: g.lv, variant: g.vkey,
              dropTable: g.hasSiblingDropTables ? [...g.tables.keys()].join(",") : "",
              dropItem: state.item,
            });
            return `
              <div class="spawnRow">
                <div>
                  <div class="spawnPlace">${esc(st.label)} ${st.sub ? `<span class="spawnSub">${esc(st.sub)}</span>` : ""}</div>
                  <div class="chipRow" style="margin-top:4px">
                    <span class="tag accent">Lv${g.lv}</span>
                    ${hasVariants ? `<span class="tag">${esc(g.vlabel)}</span>` : ""}
                    ${g.hasSiblingDropTables ? `<span class="tag warn">掉落表 ${g.dropGroupNo}/${g.dropGroupTotal}</span>` : ""}
                    <span class="tag">${g.spotCount} 处刷点</span>
                  </div>
                </div>
                <div class="chipRow" style="margin-top:0">${dropChips.length ? dropChips.join("") : `<span class="cardSub">无掉落</span>`}</div>
                <div class="spawnActions">
                  ${hasMapPins(pack, g.vkey, g.sid, e.id, g.lv, g.tables.keys())
                    ? `<a class="mapBtn" href="${esc(mapHref)}">📍 地图定位</a>`
                    : '<span class="cardSub">暂无可定位点</span>'}
                </div>
              </div>
            `;
          })
          .join("");

        html += `
          <tr class="detailRow">
            <td colspan="6">
              <div class="detailBox">
                <div class="detailHeadBar">
                  <b>${esc(e.disp.label)}</b>
                  <span class="cardSub">${esc(e.disp.ja || e.disp.en || "")} · ${esc(e.id)}</span>
                  <span class="spacer"></span>
                  <span class="cardSub">共 ${matchedGroups.length} 组精确分布（点击地图定位将仅高亮匹配该掉落表的点位）</span>
                </div>
                ${groupsHtml || `<div class="empty">当前筛选条件下没有刷点</div>`}
              </div>
            </td>
          </tr>
        `;
      }
    }
    tbody.innerHTML = html;

    if (filtered.length > state.limit) {
      moreEl.innerHTML = `<button type="button" id="enShowMore">显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`;
      moreEl.querySelector("#enShowMore")?.addEventListener("click", () => {
        state.limit += 200;
        renderRows();
      });
    } else {
      moreEl.innerHTML = "";
    }
  }

  bindPills(root, "#enVariants", "data-var", variant => {
    if (variant === state.variant) return;
    if (state.stage) return navigate(channelHref(serverKey, "enemies", { variant }));
    state.deepLink = false;
    state.variant = variant;
    mapLink.href = channelHref(serverKey, "map", state);
    syncChannelNav(root, serverKey, state);
    index = buildIndex();
    state.limit = 200;
    renderRows();
  });
  for (const [id, field] of [["#enQuery", "q"], ["#enLvMin", "lvMin"], ["#enLvMax", "lvMax"]]) {
    root.querySelector(id)?.addEventListener("input", ev => {
      state.deepLink = false;
      state[field] = ev.target.value;
      if (field === "q") state.limit = 200;
      renderRows();
    });
  }
  tbody.addEventListener("click", ({ target }) => {
    if (target.closest("a, button")) return;
    toggleDetail(target, "data-enemy-row", state.open, id => {
      state.open = id;
      renderRows();
      if (id) onEntry?.(id);
    });
  });

  renderItemFilterBar();
  renderRows();
  if (deepLinkOpen) {
    const selected = tbody.querySelector("tr.on");
    if (selected) onEntry?.(deepLinkOpen);
    scrollToTableRow(selected);
  }
}
