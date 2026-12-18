import {
  buildHash,
  chanceText,
  esc,
  foldText,
  itemDisplay,
  loadCraft,
  loadServerPack,
  monsterDisplayName,
  renderAnchored,
  scrollToTableRow,
  stageDisplayName,
} from "./store.js";

export async function renderEnemiesView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft] = await Promise.all([loadServerPack(serverKey), loadCraft()]);
  const variants = pack.server?.variants || {};
  const variantEntries = Object.entries(variants);
  const hasVariants = variantEntries.length > 1;
  const variantRank = new Map(variantEntries.map(([vk], idx) => [vk, idx]));

  const deepLinkOpen = query.get("open") || "";
  const state = {
    variant: query.get("variant") || "all",
    q: query.get("q") || "",
    item: query.get("item") || "",
    lvMin: query.get("lvMin") || "",
    lvMax: query.get("lvMax") || "",
    open: deepLinkOpen,
    deepLink: Boolean(deepLinkOpen),
    limit: 200,
  };

  if (state.variant !== "all" && !variants[state.variant]) {
    state.variant = hasVariants ? "all" : Object.keys(variants)[0] || "normal";
  }

  // Build per-monster index grouped strictly by (variant, stageId, exactLv, dropTableContent)
  function buildEnemyIndex() {
    const fallback = { label: "普通", spots: pack.server?.spots || [], drops: pack.server?.drops || {} };
    const selectedVars =
      state.variant === "all" && variantEntries.length > 0
        ? variantEntries
        : [[state.variant === "all" ? "normal" : state.variant, variants[state.variant] || fallback]];

    const byMon = new Map();
    for (const [vkey, vd] of selectedVars) {
      const vlabel = vd.label || vkey;
      const drops = vd.drops || {};
      const tableSigCache = new Map();
      const getTableSig = (tid) => {
        const key = String(tid);
        if (tableSigCache.has(key)) return tableSigCache.get(key);
        const items = drops[key]?.items || [];
        const sig = items
          .map((it) => `${it[0]}:${it[1]}:${it[2]}:${it[3]}`)
          .sort()
          .join("|");
        tableSigCache.set(key, sig);
        return sig;
      };

      for (const sp of vd.spots || []) {
        const mid = sp[0];
        const sid = String(sp[1]);
        const lv = Number(sp[2] || 0);
        const repop = Number(sp[4] || 1);
        const tids = (sp[6] || []).map(String).filter((tid) => drops[tid]);
        const dropSig = tids.map(getTableSig).sort().join(";");

        let entry = byMon.get(mid);
        if (!entry) {
          const disp = monsterDisplayName(meta, mid);
          entry = {
            id: mid,
            disp,
            lvs: new Set(),
            stages: new Set(),
            spotCount: 0,
            groups: new Map(), // "vkey|sid|lv|dropSig" -> group
            dropIds: new Set(),
          };
          byMon.set(mid, entry);
        }
        entry.spotCount += 1;
        entry.stages.add(sid);
        if (lv > 0) entry.lvs.add(lv);

        const gkey = `${vkey}|${sid}|${lv}|${dropSig}`;
        let grp = entry.groups.get(gkey);
        if (!grp) {
          grp = {
            vkey,
            vlabel,
            sid,
            lv,
            count: 0,
            tids: new Set(),
            itemIds: new Set(),
            tables: new Map(),
          };
          entry.groups.set(gkey, grp);
        }
        grp.count += repop > 0 ? repop : 1;
        for (const tid of tids) {
          const table = drops[tid];
          if (!table) continue;
          grp.tids.add(tid);
          if (!grp.tables.has(tid)) {
            grp.tables.set(tid, table.items || []);
          }
          for (const it of table.items || []) {
            const iid = String(it[0]);
            grp.itemIds.add(iid);
            entry.dropIds.add(iid);
          }
        }
      }
    }

    const list = [];
    for (const e of byMon.values()) {
      const lvArr = [...e.lvs].sort((a, b) => a - b);
      const dropLabels = [];
      for (const iid of e.dropIds) {
        const it = itemDisplay(meta, craft, iid);
        dropLabels.push(`${it.zh} ${it.ja} ${it.en}`);
      }
      const stLabels = [];
      for (const sid of e.stages) {
        const st = stageDisplayName(meta, sid);
        stLabels.push(`${st.zh} ${st.ja} ${st.en}`);
      }
      const groupsList = [...e.groups.values()].sort(
        (a, b) =>
          (variantRank.get(a.vkey) ?? 99) - (variantRank.get(b.vkey) ?? 99) ||
          a.lv - b.lv ||
          String(a.sid).localeCompare(String(b.sid)) ||
          b.count - a.count
      );
      // Mark groups that share (vkey, sid, lv) with another distinct drop table.
      const baseCounts = new Map();
      for (const g of groupsList) {
        const bk = `${g.vkey}|${g.sid}|${g.lv}`;
        baseCounts.set(bk, (baseCounts.get(bk) || 0) + 1);
      }
      const baseSeen = new Map();
      for (const g of groupsList) {
        const bk = `${g.vkey}|${g.sid}|${g.lv}`;
        const total = baseCounts.get(bk) || 1;
        g.hasSiblingDropTables = total > 1;
        if (total > 1) {
          const idx = (baseSeen.get(bk) || 0) + 1;
          baseSeen.set(bk, idx);
          g.dropGroupNo = idx;
          g.dropGroupTotal = total;
        }
      }
      list.push({
        ...e,
        lvArr,
        groupsList,
        searchText: foldText(
          `${e.id} ${e.disp.zh} ${e.disp.ja} ${e.disp.en} ${dropLabels.join(" ")} ${stLabels.join(" ")}`,
          meta.charMap
        ),
      });
    }
    list.sort((a, b) => b.spotCount - a.spotCount || a.disp.label.localeCompare(b.disp.label, "zh"));
    return list;
  }

  let index = buildEnemyIndex();

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 敌人图鉴</div>
        <span class="tag accent">按精确等级 & 频道区分 · 点地点直跳互动地图</span>
        <span class="spacer"></span>
        <a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/map`, { variant: state.variant === "all" ? "" : state.variant }))}">🗺️ 打开本服互动地图</a>
      </div>

      ${
        hasVariants
          ? `<div class="pills" id="enVariants">
              <span class="tag">玩法/频道</span>
              <button type="button" class="pill ${state.variant === "all" ? "on" : ""}" data-var="all">全部频道</button>
              ${variantEntries
                .map(
                  ([vk, vd]) =>
                    `<button type="button" class="pill ${state.variant === vk ? "on" : ""}" data-var="${esc(vk)}">${esc(vd.label)} <span class="pillCount">${vd.stats?.spots || 0}</span></button>`
                )
                .join("")}
            </div>`
          : ""
      }

      <div class="searchRow">
        <input class="searchInput" id="enQuery" value="${esc(state.q)}" placeholder="搜索怪物名、编号 (0x…)、地点或掉落物（支持简体）">
        <span class="tag">等级</span>
        <input class="lvInput" id="enLvMin" type="number" min="1" max="200" value="${esc(state.lvMin)}" placeholder="最低">
        <span class="cardSub">~</span>
        <input class="lvInput" id="enLvMax" type="number" min="1" max="200" value="${esc(state.lvMax)}" placeholder="最高">
      </div>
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

    const filtered = index.filter((e) => {
      if (state.deepLink && e.id === deepLinkOpen) return true;
      if (state.item && !e.dropIds.has(state.item)) return false;
      if (q && !e.searchText.includes(q)) return false;
      if (minLv !== null || maxLv !== null) {
        const hitLv = e.lvArr.some(
          (lv) => (minLv === null || lv >= minLv) && (maxLv === null || lv <= maxLv)
        );
        if (!hitLv) return false;
      }
      return true;
    });
    if (state.deepLink && deepLinkOpen) {
      const target = filtered.findIndex((entry) => entry.id === deepLinkOpen);
      if (target > 0) filtered.unshift(...filtered.splice(target, 1));
    }

    const shown = filtered.slice(0, state.limit);
    metaEl.textContent = `筛出 ${filtered.length} / 共 ${index.length} 种怪物（已按频道、地点、精确等级与掉落表严格区分，点击行展开并跳转地图）`;

    if (shown.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">没有匹配的怪物</td></tr>`;
      moreEl.innerHTML = "";
      return;
    }

    let html = "";
    for (const e of shown) {
      const open = state.open === e.id;
      const matchedGroups = e.groupsList.filter(
        (g) =>
          (minLv === null || g.lv >= minLv) &&
          (maxLv === null || g.lv <= maxLv) &&
          (!state.item || g.itemIds.has(state.item))
      );
      const levels = [...new Set(matchedGroups.map((g) => g.lv).filter((lv) => lv > 0))].sort((a, b) => a - b);
      const lvChips = levels.length <= 5
        ? levels.map((lv) => `Lv${lv}`).join(", ")
        : `Lv${levels[0]}～Lv${levels.at(-1)} (${levels.length}个等级)`;
      const stageCount = state.item ? new Set(matchedGroups.map((g) => g.sid)).size : e.stages.size;
      const spotTotal = state.item ? matchedGroups.reduce((s, g) => s + g.count, 0) : e.spotCount;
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
        const visibleGroups = matchedGroups;
        const groupsHtml = visibleGroups
          .map((g) => {
            const st = stageDisplayName(meta, g.sid);
            const dropEntries = [];
            const seenDrops = new Set();
            for (const items of g.tables.values()) {
              for (const it of items) {
                const iid = String(it[0]);
                const sig = `${iid}|${it[1]}|${it[2]}|${it[3]}`;
                if (seenDrops.has(sig)) continue;
                seenDrops.add(sig);
                dropEntries.push({ iid, it, isTarget: Boolean(state.item && iid === state.item) });
              }
            }
            if (state.item) {
              dropEntries.sort((a, b) => Number(b.isTarget) - Number(a.isTarget));
            }
            const dropChips = dropEntries.map(({ iid, it, isTarget }) => {
              const info = itemDisplay(meta, craft, iid);
              const qty = it[1] !== it[2] ? ` ×${it[1]}-${it[2]}` : "";
              const matHref = buildHash(`/s/${serverKey}/materials`, {
                q: info.label,
                open: iid,
                variant: state.variant !== "all" ? state.variant : "",
              });
              return `<a class="chip${isTarget ? " hl" : ""}" href="${esc(matHref)}">${esc(info.label)} <b>${esc(chanceText(it[3]))}</b>${esc(qty)}</a>`;
            });
            const mapParams = {
              stage: g.sid,
              enemy: e.id,
              lv: g.lv,
              variant: g.vkey,
            };
            if (g.hasSiblingDropTables && g.tids.size > 0) {
              mapParams.dropTable = [...g.tids].join(",");
            }
            if (state.item) {
              mapParams.dropItem = state.item;
            }
            const mapHref = buildHash(`/s/${serverKey}/map`, mapParams);
            return `
              <div class="spawnRow">
                <div>
                  <div class="spawnPlace">${esc(st.label)} ${st.sub ? `<span class="spawnSub">${esc(st.sub)}</span>` : ""}</div>
                  <div class="chipRow" style="margin-top:4px">
                    <span class="tag accent">Lv${g.lv}</span>
                    ${hasVariants ? `<span class="tag">${esc(g.vlabel)}</span>` : ""}
                    ${g.hasSiblingDropTables ? `<span class="tag warn">掉落表 ${g.dropGroupNo}/${g.dropGroupTotal}</span>` : ""}
                    <span class="tag">${g.count} 处刷点</span>
                  </div>
                </div>
                <div class="chipRow" style="margin-top:0">${dropChips.length ? dropChips.join("") : `<span class="cardSub">无掉落</span>`}</div>
                <div class="spawnActions">
                  <a class="mapBtn" href="${esc(mapHref)}">📍 地图定位</a>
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
                  <span class="cardSub">共 ${visibleGroups.length} 组精确分布（点击地图定位将仅高亮匹配该掉落表的点位）</span>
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

  root.querySelector("#enVariants")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-var]");
    if (!btn) return;
    state.deepLink = false;
    state.variant = btn.getAttribute("data-var");
    root.querySelectorAll("#enVariants .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-var") === state.variant);
    });
    index = buildEnemyIndex();
    state.limit = 200;
    renderRows();
  });

  root.querySelector("#enQuery")?.addEventListener("input", (ev) => {
    state.deepLink = false;
    state.q = ev.target.value;
    state.limit = 200;
    renderRows();
  });
  root.querySelector("#enLvMin")?.addEventListener("input", (ev) => {
    state.deepLink = false;
    state.lvMin = ev.target.value;
    renderRows();
  });
  root.querySelector("#enLvMax")?.addEventListener("input", (ev) => {
    state.deepLink = false;
    state.lvMax = ev.target.value;
    renderRows();
  });

  tbody.addEventListener("click", (ev) => {
    if (ev.target.closest("a, button")) return;
    const row = ev.target.closest("tr[data-enemy-row]");
    if (row) {
      const mid = row.getAttribute("data-enemy-row");
      state.open = state.open === mid ? "" : mid;
      renderAnchored(row, renderRows);
      return;
    }
    const detail = ev.target.closest(".detailBox");
    if (detail) {
      const anchor = detail.closest("tr").previousElementSibling;
      state.open = "";
      renderAnchored(anchor, renderRows);
    }
  });

  renderItemFilterBar();
  renderRows();
  if (deepLinkOpen) scrollToTableRow(tbody.querySelector("tr.on"));
}
