import {
  buildHash,
  chanceText,
  equipIconHtml,
  equipmentAttributeLink,
  esc,
  foldText,
  itemDisplay,
  loadCraft,
  loadEquipment,
  loadServerPack,
  monsterDisplayName,
  renderAnchored,
  scrollToTableRow,
  stageDisplayName,
  walletLabel,
} from "./store.js";

const KIND_LABELS = {
  all: "全部来源",
  drop: "掉落",
  gather: "采集",
  shop: "商店",
  exchange: "兑换",
  craft: "合成",
  gradeup: "强化",
};

export async function renderMaterialsView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft, equipment] = await Promise.all([loadServerPack(serverKey), loadCraft(), loadEquipment()]);
  if (!root.isConnected) return;
  const gearIcon = (id) => equipment.byId.has(id) ? equipIconHtml(equipment.byId.get(id), 24) : "";
  const variants = srvInfo.variants || {};
  const variantEntries = Object.entries(variants);
  const hasVariants = variantEntries.length > 1;

  const variant = query.get("variant");
  const kind = query.get("kind");
  const deepLinkId = query.get("open") || "";
  const state = {
    variant: Object.hasOwn(variants, variant) ? variant : "all",
    kind: Object.hasOwn(KIND_LABELS, kind) ? kind : "all",
    q: query.get("q") || "",
    open: deepLinkId,
    deepLink: Boolean(deepLinkId),
    limit: 240,
  };

  function variantLabel(vk) {
    return variants[vk]?.label || vk;
  }

  function formatVariantTags(vArr) {
    if (!hasVariants || !Array.isArray(vArr) || vArr.length === 0) return "";
    if (vArr.length >= variantEntries.length) return "";
    return vArr.map((v) => variantLabel(v)).join("/");
  }

  function buildItemsIndex() {
    const srvItems = pack.itemSources?.items || {};
    const craftList =
      serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0
        ? craft.legacyCraft
        : craft.craft || [];
    const craftRefTag = serverKey === "revival" || serverKey === "legacy" ? "" : " ［Revival 参考］";
    const gradeRefTag = serverKey === "revival" ? "" : " ［Revival 参考］";

    const craftByItem = new Map();
    const gradeByItem = new Map();
    const allIds = new Set(Object.keys(srvItems));

    for (const r of craftList) {
      if (!craftByItem.has(r.id)) craftByItem.set(r.id, []);
      craftByItem.get(r.id).push(r);
      allIds.add(r.id);
    }
    for (const r of craft.gradeup || []) {
      if (!gradeByItem.has(r.t)) gradeByItem.set(r.t, []);
      gradeByItem.get(r.t).push(r);
      allIds.add(r.t);
    }
    if (deepLinkId) allIds.add(deepLinkId);

    const list = [];
    for (const iid of allIds) {
      const disp = itemDisplay(meta, craft, iid);
      if (iid === deepLinkId && disp.label === iid && query.get("q")) disp.label = query.get("q");
      const raw = srvItems[iid] || [];
      const rec = {
        drop: [],
        gather: [],
        shop: [],
        exchange: [],
        craft: craftByItem.get(iid) || [],
        gradeup: gradeByItem.get(iid) || [],
      };

      for (const src of raw) {
        if (state.variant !== "all" && Array.isArray(src.v) && src.v.length > 0) {
          if (!src.v.includes(state.variant)) continue;
        }
        if (rec[src.k]) rec[src.k].push(src);
      }

      // Deduplicate drop per monster + chance summary
      const dropByMon = new Map();
      for (const d of rec.drop) {
        let m = dropByMon.get(d.m);
        if (!m) {
          m = { m: d.m, n: 0, c: 0, vs: new Set() };
          dropByMon.set(d.m, m);
        }
        m.n += d.n || 1;
        if ((d.c || 0) > m.c) m.c = d.c;
        for (const vk of d.v || []) m.vs.add(vk);
      }
      const dropEntries = [...dropByMon.values()].sort((a, b) => b.c - a.c);

      const counts = {
        drop: dropEntries.length,
        gather: rec.gather.length,
        shop: rec.shop.length,
        exchange: rec.exchange.length,
        craft: rec.craft.length,
        gradeup: rec.gradeup.length,
      };
      const kinds = Object.keys(counts).filter((k) => counts[k] > 0);
      if (kinds.length === 0 && iid !== deepLinkId) continue;

      const textBits = [iid, disp.label, disp.zh, disp.ja, disp.en];
      for (const d of dropEntries) {
        const md = monsterDisplayName(meta, d.m);
        textBits.push(md.zh, md.ja, md.en);
      }
      for (const g of rec.gather) {
        const sd = stageDisplayName(meta, g.s);
        textBits.push(sd.zh, sd.ja, sd.en);
      }
      for (const sh of rec.shop) {
        textBits.push(walletLabel(sh.w));
        for (const o of sh.o || []) textBits.push(o.npc);
      }
      for (const ex of rec.exchange) {
        textBits.push(ex.t || "", ex.r || "");
      }

      list.push({
        id: iid,
        disp,
        kinds,
        counts,
        totalCount: kinds.reduce((s, k) => s + counts[k], 0),
        dropEntries,
        gatherEntries: rec.gather,
        shopEntries: rec.shop,
        exchangeEntries: rec.exchange,
        craftEntries: rec.craft,
        gradeEntries: rec.gradeup,
        craftRefTag,
        gradeRefTag,
        searchText: foldText(textBits.join(" "), meta.charMap),
      });
    }

    list.sort((a, b) => b.totalCount - a.totalCount || a.disp.label.localeCompare(b.disp.label, "zh"));
    return list;
  }

  let index = buildItemsIndex();

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 素材与物品来源</div>
        <span class="tag accent">掉落与采集点可直跳互动地图</span>
        <span class="spacer"></span>
        <a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/map`))}">🗺️ 打开本服互动地图</a>
      </div>

      ${
        hasVariants
          ? `<div class="pills" id="matVariants">
              <span class="tag">玩法/频道</span>
              <button type="button" class="pill ${state.variant === "all" ? "on" : ""}" data-var="all">全部频道</button>
              ${variantEntries
                .map(
                  ([vk, vd]) =>
                    `<button type="button" class="pill ${state.variant === vk ? "on" : ""}" data-var="${esc(vk)}">${esc(vd.label)}</button>`
                )
                .join("")}
            </div>`
          : ""
      }

      <div class="pills" id="matKinds">
        <span class="tag">来源类型</span>
        ${Object.entries(KIND_LABELS)
          .map(
            ([k, lbl]) =>
              `<button type="button" class="pill ${state.kind === k ? "on" : ""}" data-kind="${esc(k)}">${esc(lbl)}</button>`
          )
          .join("")}
      </div>

      <div class="searchRow">
        <input class="searchInput" id="matQuery" value="${esc(state.q)}" placeholder="搜索物品名、日文名、ID、怪物名、采集地或 NPC（支持简体）">
      </div>
      <div style="margin-bottom:8px"><span class="tag" id="matMeta"></span></div>

      <div class="tableWrap">
        <table>
          <thead>
            <tr>
              <th>物品名称</th>
              <th>日文原名</th>
              <th class="num">来源数</th>
              <th>来源分布</th>
              <th>主要途径</th>
            </tr>
          </thead>
          <tbody id="matTbody"></tbody>
        </table>
      </div>
      <div id="matMoreRow" style="margin-top:10px;text-align:center"></div>
    </div>
  `;

  const tbody = root.querySelector("#matTbody");
  const metaEl = root.querySelector("#matMeta");
  const moreEl = root.querySelector("#matMoreRow");

  function renderDetailHtml(entry) {
    const want = state.kind;
    const sections = [];

    if ((want === "all" || want === "drop") && entry.dropEntries.length > 0) {
      const chips = entry.dropEntries
        .slice(0, 40)
        .map((d) => {
          const md = monsterDisplayName(meta, d.m);
          const vs = [...d.vs];
          const vtag = formatVariantTags(vs);
          const enemyHref = buildHash(`/s/${serverKey}/enemies`, {
            q: md.label,
            open: d.m,
            variant: state.variant !== "all" ? state.variant : vs[0] || "",
          });
          const mapHref = buildHash(`/s/${serverKey}/map`, {
            enemy: d.m,
            variant: state.variant !== "all" ? state.variant : vs[0] || "",
          });
          return `
            <span class="chip">
              <a href="${esc(enemyHref)}">${esc(md.label)}</a>
              <b>${esc(chanceText(d.c))}</b>
              ${vtag ? `<span class="cardSub">${esc(vtag)}</span>` : ""}
              <a class="mapBtn" href="${esc(mapHref)}" style="padding:1px 6px;font-size:11px">📍 地图</a>
            </span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">掉落 (${entry.dropEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    if ((want === "all" || want === "gather") && entry.gatherEntries.length > 0) {
      const chips = entry.gatherEntries
        .slice(0, 50)
        .map((g) => {
          const sd = stageDisplayName(meta, g.s);
          const qty = g.q ? (g.q[0] === g.q[1] ? `×${g.q[0]}` : `×${g.q[0]}-${g.q[1]}`) : "";
          const vtag = formatVariantTags(g.v);
          const mapHref = buildHash(`/s/${serverKey}/map`, {
            stage: g.s,
            gatherItem: entry.id,
            variant: state.variant !== "all" ? state.variant : (g.v && g.v[0]) || "",
          });
          return `
            <span class="chip">
              <span>${esc(sd.label)} ${qty ? `<b>${esc(qty)}</b>` : ""} (${g.n || 1}组)</span>
              ${vtag ? `<span class="cardSub">${esc(vtag)}</span>` : ""}
              <a class="mapBtn" href="${esc(mapHref)}" style="padding:1px 6px;font-size:11px">📍 地图</a>
            </span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">采集 (${entry.gatherEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    if ((want === "all" || want === "shop") && entry.shopEntries.length > 0) {
      const chips = entry.shopEntries
        .slice(0, 40)
        .map((sh) => {
          const owners = [...new Set((sh.o || []).map((o) => o.npc).filter(Boolean))];
          const where = owners.length
            ? owners.join(" / ") + (sh.on && sh.on > owners.length ? ` 等 ${sh.on} 处` : "")
            : `商店 #${sh.id}`;
          const vtag = formatVariantTags(sh.v);
          return `<span class="chip" data-shop-id="${esc(sh.id)}">${esc(where)}：<b>${esc(String(sh.p ?? "?"))} ${esc(walletLabel(sh.w))}</b> · 库存 ${sh.st == null ? "不限" : esc(sh.st)}${vtag ? ` (${esc(vtag)})` : ""}</span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">商店 (${entry.shopEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    if ((want === "all" || want === "exchange") && entry.exchangeEntries.length > 0) {
      const chips = entry.exchangeEntries
        .slice(0, 40)
        .map((ex) => {
          const cost = (ex.cost || [])
            .map((c) => `${itemDisplay(meta, craft, c.id).label}×${c.n}`)
            .join(" + ");
          const vtag = formatVariantTags(ex.v);
          return `<span class="chip">【${esc(ex.t || "")}】${esc(ex.r || "")}${cost ? ` ← ${esc(cost)}` : ""}${vtag ? ` (${esc(vtag)})` : ""}</span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">兑换 (${entry.exchangeEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    if ((want === "all" || want === "craft") && entry.craftEntries.length > 0) {
      const chips = entry.craftEntries
        .map((rc) => {
          const mats = (rc.m || [])
            .map((m) => `${itemDisplay(meta, craft, m[0]).label}×${m[1]}`)
            .join(" + ");
          return `<span class="chip">${esc(mats || "无材料")}（产出×${rc.n || 1}${rc.cost ? `，${rc.cost} ${walletLabel(1)}` : ""}）${esc(entry.craftRefTag)}</span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">合成 (${entry.craftEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    if ((want === "all" || want === "gradeup") && entry.gradeEntries.length > 0) {
      const chips = entry.gradeEntries
        .map((rg) => {
          const mats = (rg.m || [])
            .map((m) => `${itemDisplay(meta, craft, m[0]).label}×${m[1]}`)
            .join(" + ");
          const from = itemDisplay(meta, craft, rg.f).label;
          return `<span class="chip">由 ${esc(from)} 强化而来${mats ? ` ← ${esc(mats)}` : ""}${rg.cost ? `（${rg.cost} ${walletLabel(1)}）` : ""}${esc(entry.gradeRefTag)}</span>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">强化 (${entry.gradeEntries.length})</span><span class="itemSourceList">${chips}</span></div>`
      );
    }

    return `
      <div class="detailBox">
        <div class="detailHeadBar">
          <span class="iconLabel">${gearIcon(entry.id)}<b>${esc(entry.disp.label)}</b></span>
          <span class="cardSub">${esc(entry.disp.jaLabel || entry.disp.en || "")} · ID ${esc(entry.id)}</span>
          ${equipmentAttributeLink(equipment, serverKey, entry.id)}
        </div>
        ${sections.join("") || `<div class="empty">当前筛选条件下无来源记录</div>`}
      </div>
    `;
  }

  function renderRows() {
    const q = foldText(state.q.trim(), meta.charMap);
    const want = state.kind;

    const filtered = index.filter((e) => {
      if (state.deepLink && e.id === deepLinkId) return true;
      if (!e.kinds.length) return false;
      if (want !== "all" && !e.kinds.includes(want)) return false;
      if (q && !e.searchText.includes(q)) return false;
      return true;
    });
    if (state.deepLink) {
      const target = filtered.findIndex((entry) => entry.id === deepLinkId);
      if (target > 0) filtered.unshift(...filtered.splice(target, 1));
    }

    const shown = filtered.slice(0, state.limit);
    metaEl.textContent = `筛出 ${filtered.length} / 共 ${index.length} 种物品（点击展开查看本服来源并跳转互动地图）`;

    if (shown.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty">没有匹配的物品</td></tr>`;
      moreEl.innerHTML = "";
      return;
    }

    let html = "";
    for (const e of shown) {
      const open = state.open === e.id;
      const activeCount = want === "all" ? e.totalCount : e.counts[want] || 0;
      const kindTags = (want === "all" ? e.kinds : [want])
        .map((k) => `${KIND_LABELS[k]} ${e.counts[k]}`)
        .join(" · ");

      let preview = "";
      if ((want === "all" || want === "drop") && e.dropEntries[0]) {
        preview = `掉落：${monsterDisplayName(meta, e.dropEntries[0].m).label}`;
      } else if ((want === "all" || want === "gather") && e.gatherEntries[0]) {
        preview = `采集：${stageDisplayName(meta, e.gatherEntries[0].s).label}`;
      } else if ((want === "all" || want === "shop") && e.shopEntries[0]) {
        const sh = e.shopEntries[0];
        preview = `商店：${sh.o?.[0]?.npc || `#${sh.id}`} (${sh.p} ${walletLabel(sh.w)})`;
      } else if ((want === "all" || want === "exchange") && e.exchangeEntries[0]) {
        preview = `兑换：${e.exchangeEntries[0].r || e.exchangeEntries[0].t}`;
      } else if (e.craftEntries[0]) {
        preview = `合成配方`;
      } else if (e.gradeEntries[0]) {
        preview = `强化升级`;
      }

      html += `
        <tr class="${open ? "on" : ""}" data-item-row="${esc(e.id)}">
          <td><span class="iconLabel">${gearIcon(e.id)}<b>${esc(e.disp.label)}</b></span></td>
          <td>${esc(e.disp.jaLabel)}</td>
          <td class="num">${activeCount}</td>
          <td>${esc(kindTags)}</td>
          <td>${esc(preview)}</td>
        </tr>
      `;
      if (open) {
        html += `<tr class="detailRow"><td colspan="5">${renderDetailHtml(e)}</td></tr>`;
      }
    }
    tbody.innerHTML = html;

    if (filtered.length > state.limit) {
      moreEl.innerHTML = `<button type="button" id="matShowMore">显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`;
      moreEl.querySelector("#matShowMore")?.addEventListener("click", () => {
        state.limit += 240;
        renderRows();
      });
    } else {
      moreEl.innerHTML = "";
    }
  }

  root.querySelector("#matVariants")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-var]");
    if (!btn) return;
    state.deepLink = false;
    state.variant = btn.getAttribute("data-var");
    root.querySelectorAll("#matVariants .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-var") === state.variant);
    });
    index = buildItemsIndex();
    state.limit = 240;
    renderRows();
  });

  root.querySelector("#matKinds")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-kind]");
    if (!btn) return;
    state.deepLink = false;
    state.kind = btn.getAttribute("data-kind");
    root.querySelectorAll("#matKinds .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-kind") === state.kind);
    });
    state.limit = 240;
    renderRows();
  });

  root.querySelector("#matQuery")?.addEventListener("input", (ev) => {
    state.deepLink = false;
    state.q = ev.target.value;
    state.limit = 240;
    renderRows();
  });

  tbody.addEventListener("click", (ev) => {
    if (ev.target.closest("a, button, input, select")) return;
    const row = ev.target.closest("tr[data-item-row]");
    if (row) {
      const iid = row.getAttribute("data-item-row");
      state.open = state.open === iid ? "" : iid;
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

  renderRows();
  if (deepLinkId) scrollToTableRow(tbody.querySelector("tr.on"));
}
