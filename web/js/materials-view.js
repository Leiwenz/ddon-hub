import { exchangeText, offerConditions, shopLinks, shopText } from "./shop-offers.js";
import { buildMaterialDrops } from "./material-drops.js";
import { checkedGrade, gradeStamp, legacyUpgradeLink, recipeFlags, recipeIndex } from "./recipes.js";
import {
  buildHash,
  channelHref,
  chanceText,
  equipIconHtml,
  equipmentAttributeLink,
  esc,
  foldText,
  hasMapPins,
  itemDisplay,
  loadCraft,
  loadEquipment,
  loadMapMeta,
  loadServerPack,
  monsterDisplayName,
  bindPills,
  compareNames,
  dropQuantity,
  dropRateNote,
  toggleDetail,
  variantsFor,
  scrollToTableRow,
  snapshotIndex,
  stageDisplayName,
  stageNotice,
  syncChannelNav,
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

const EMPTY = Object.freeze([]);
const orderItems = (a, b) => b.totalCount - a.totalCount || compareNames(a.disp.label, b.disp.label);

function searchText(meta, { id, disp, drop, gather, shop, exchange }) {
  const parts = [id, disp.label, disp.zh, disp.ja, disp.en];
  const seen = new Set();
  function addStage(sid) {
    if (seen.has(sid)) return;
    seen.add(sid);
    const stage = stageDisplayName(meta, sid);
    parts.push(stage.zh, stage.ja, stage.en);
  }
  for (const row of drop) {
    const m = monsterDisplayName(meta, row.m);
    parts.push(m.zh, m.ja, m.en);
    for (const loc of row.locs) addStage(loc.sid);
  }
  for (const row of gather) {
    addStage(row.s);
    for (const location of row.locations || EMPTY) parts.push(location.name);
  }
  for (const row of shop) {
    parts.push(walletLabel(row.w), "#" + row.id);
    for (const owner of row.o || EMPTY) parts.push(owner.npc);
  }
  for (const row of exchange) {
    parts.push(row.t, row.c, row.r, row.name);
    for (const cost of row.cost || EMPTY) parts.push(cost.id, cost.name);
  }
  return foldText(parts.join(" "), meta.charMap);
}

export const materialIndex = snapshotIndex((meta, pack, craft, serverKey, variant, stage = "") => {
  const server = meta.servers[serverKey];
  const order = Object.keys(server.variants || {});
  // A stage guide describes only what drops here. Unrelated acquisition
  // methods must not affect counts, ranking, search or expanded details.
  const { products, uses, gradeTargets, gradeUses, craftRefTag, gradeRefTag } = stage ? {} : recipeIndex(craft, serverKey);
  const items = stage ? {} : pack.itemSources?.items || {};
  const drops = buildMaterialDrops(pack.server, order, variant, server.defaultVariant || order[0] || "normal", stage);
  const ids = stage ? drops.keys() : new Set([...Object.keys(items), ...drops.keys(), ...products.keys(), ...gradeTargets.keys()]);
  const list = [];
  const byId = new Map();
  function makeEntry(id, fallback) {
    const source = {};
    for (const row of Object.hasOwn(items, id) ? items[id] : EMPTY) {
      if (row.k !== "gather" && row.k !== "shop" && row.k !== "exchange") continue;
      if (variant !== "all" && row.v?.length && !row.v.includes(variant)) continue;
      (source[row.k] ??= []).push(row);
    }
    const drop = drops.get(id) || EMPTY;
    const { gather = EMPTY, shop = EMPTY, exchange = EMPTY } = source;
    const recipes = products?.get(id) || EMPTY;
    const gradeup = gradeTargets?.get(id) || EMPTY;
    const check = gradeup.length === 1 && checkedGrade(craft, serverKey, gradeup[0]);
    const counts = {
      drop: drop.length, gather: gather.length, shop: shop.length, exchange: exchange.length,
      craft: recipes.length, gradeup: gradeup.length,
    };
    const kinds = Object.keys(counts).filter(k => counts[k]);
    if (!kinds.length && fallback === undefined) return null;
    const disp = itemDisplay(meta, craft, id);
    if (fallback && disp.label === id) disp.label = fallback;
    return {
      id, disp, kinds, counts, totalCount: kinds.reduce((sum, k) => sum + counts[k], 0),
      drop, gather, shop, exchange, craft: recipes, usedInCraft: uses?.get(id) || EMPTY,
      gradeup, usedInGrades: gradeUses?.get(id) || EMPTY, craftRefTag, gradeRefTag,
      gradeLabel: check ? gradeStamp(check) : gradeRefTag, searchText: null,
    };
  }
  for (const id of ids) {
    const row = makeEntry(id);
    if (!row) continue;
    list.push(row);
    byId.set(id, row);
  }
  list.sort(orderItems);
  // An alias or an item absent in this channel belongs only to this visit.
  return function rowsFor(open, label) {
    if (!open) return list;
    const row = byId.get(open);
    if (stage && !row) return list;
    if (row && (row.disp.label !== open || !label)) return list;
    const linked = makeEntry(open, label || "");
    if (!row) return [...list, linked];
    return list.map(item => item === row ? linked : item).sort(orderItems);
  };
}, 2);

export async function renderMaterialsView(root, meta, serverKey, query, navigate, signal, onEntry) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft, equipment, mapMeta] = await Promise.all([loadServerPack(serverKey), loadCraft(serverKey), loadEquipment(), loadMapMeta()]);
  if (!root.isConnected) return;
  const gearIcon = (id) => equipment.byId.has(id) ? equipIconHtml(equipment.byId.get(id), 24) : "";
  const { variants, orderVariants, pickVariant } = variantsFor(srvInfo);
  const variantEntries = Object.entries(variants);
  const hasVariants = variantEntries.length > 1;
  const channel = keys => state.variant === "all" ? pickVariant(keys) : state.variant;

  const variant = query.get("variant");
  const kind = query.get("kind");
  const stage = query.get("stage") || "";
  const deepLinkId = query.get("open") || "";
  const state = {
    variant: Object.hasOwn(variants, variant) ? variant : "all",
    stage,
    kind: stage ? "drop" : Object.hasOwn(KIND_LABELS, kind) ? kind : "all",
    q: query.get("q") || "",
    open: deepLinkId,
    deepLink: Boolean(deepLinkId),
    limit: 240,
  };

  function variantLabel(vk) {
    return variants[vk]?.label || vk;
  }

  function formatVariantTags(vArr) {
    const ordered = orderVariants(vArr);
    if (!hasVariants || ordered.length === 0) return "";
    if (ordered.length >= variantEntries.length) return "";
    return ordered.map((v) => variantLabel(v)).join("/");
  }

  const buildItemsIndex = () =>
    materialIndex(meta, pack, craft, serverKey, state.variant, stage)(deepLinkId, query.get("q"));
  let index = buildItemsIndex();
  function reportItem(id) {
    // A deep link can create a placeholder from user-supplied open/q parameters.
    if (!onEntry || !/^[1-9]\d{0,7}$/.test(id)) return;
    if (Object.hasOwn(meta.itemNames || {}, id) || Object.hasOwn(craft.starBase || {}, id) ||
        index.some(row => row.id === id && row.kinds.length)) onEntry(id);
  }

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 素材与物品来源</div>
        <span class="tag accent">掉落与采集点可直跳互动地图</span>
        <span class="spacer"></span>
        <a class="mapBtn" id="matMapLink" href="${esc(channelHref(serverKey, "map", state))}">🗺️ 打开本服互动地图</a>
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

      ${stage ? stageNotice(meta, serverKey, "materials", state) : `<div class="pills" id="matKinds">
        <span class="tag">来源类型</span>
        ${Object.entries(KIND_LABELS)
          .map(
            ([k, lbl]) =>
              `<button type="button" class="pill ${state.kind === k ? "on" : ""}" data-kind="${esc(k)}">${esc(lbl)}</button>`
          )
          .join("")}
      </div>`}

      <div class="searchRow">
        <input class="searchInput" id="matQuery" value="${esc(state.q)}" placeholder="搜索物品名、日文名、ID、怪物名、采集地或 NPC（支持简体）">
      </div>
      ${dropRateNote(serverKey)}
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
  const sourcePages = new Map();
  syncChannelNav(root, serverKey, state);

  function sourcePageLabel({ label, shown, offset, items }) {
    return `显示更多${label}（已显示 ${shown + offset} / ${items.length + offset}）`;
  }

  function pagedSources(items, render, { key, label, step = 40, offset = 0, listClass = "itemSourceList" }) {
    const shown = Math.min(step, items.length);
    const list = `<div class="${listClass}">${items.slice(0, shown).map(render).join("")}</div>`;
    if (shown === items.length) return list;

    const page = { items, render, step, shown, offset, label };
    sourcePages.set(key, page);
    return `<div>${list}<button type="button" data-mat-page="${esc(key)}" style="margin-top:6px">${sourcePageLabel(page)}</button></div>`;
  }

  function renderDetailHtml(entry) {
    const want = state.kind;
    const sections = [];

    if ((want === "all" || want === "drop") && entry.drop.length > 0) {
      const renderLocChip = (mid, loc) => {
        const sd = stageDisplayName(meta, loc.sid);
        const qty = dropQuantity(loc.min, loc.max);
        const mapHref = buildHash(`/s/${serverKey}/map`, {
          stage: loc.sid,
          enemy: mid,
          lv: loc.lv,
          variant: loc.vkey,
          dropItem: entry.id,
          dropTable: [...loc.tids].join(","),
        });
        return `
          <span class="chip">
            <span>${esc(sd.label)}</span>
            <span class="tag accent">Lv${loc.lv}</span>
            <b>${esc(chanceText(loc.c))}</b>${esc(qty)}
            ${hasVariants && state.variant === "all" ? `<span class="cardSub">${esc(variantLabel(loc.vkey))}</span>` : ""}
            ${hasMapPins(pack, loc.vkey, loc.sid, mid, loc.lv, loc.tids)
              ? `<a class="mapBtn" href="${esc(mapHref)}" style="padding:1px 6px;font-size:11px">📍 地图</a>`
              : '<span class="cardSub">暂无可定位点</span>'}
            ${loc.repeated ? '<span class="cardSub">同表重复项，合并展示</span>' : ""}
          </span>`;
      };

      const monBlocks = pagedSources(entry.drop, (d) => {
        const md = monsterDisplayName(meta, d.m);
        const vtag = formatVariantTags(d.vs);
        const targetVar = channel(d.vs);
        const enemyHref = buildHash(`/s/${serverKey}/enemies`, {
          open: d.m,
          item: entry.id,
          variant: targetVar,
          stage,
        });
        const headLocs = d.locs.slice(0, 8).map((loc) => renderLocChip(d.m, loc)).join("");
        const extraLocs = d.locs.length > 8
          ? `<details class="dropMoreLocs"><summary>展开其余 ${d.locs.length - 8} 组掉落记录</summary>
              ${pagedSources(d.locs.slice(8), (loc) => renderLocChip(d.m, loc), {
                key: `location:${d.m}`, label: "掉落位置", step: 52, offset: 8,
              })}
            </details>`
          : "";
        return `
          <div class="dropMonBlock">
            <div class="dropMonHead">
              <a href="${esc(enemyHref)}"><b>${esc(md.label)}</b></a>
              <span class="cardSub">${esc(md.ja || md.en || "")} · ${esc(d.m)}</span>
              <span class="tag accent">最高 ${esc(chanceText(d.c))}</span>
              <span class="tag">${d.locs.length} 组掉落分布</span>
              ${vtag ? `<span class="tag">${esc(vtag)}</span>` : ""}
            </div>
            <div class="itemSourceList">${headLocs}</div>
            ${extraLocs}
          </div>`;
      }, { key: "drop", label: "怪物", listClass: "dropMonList" });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">掉落 (${entry.drop.length})</span>${monBlocks}</div>`
      );
    }

    if ((want === "all" || want === "gather") && entry.gather.length > 0) {
      const chips = pagedSources(entry.gather, (g) => {
        const sd = stageDisplayName(meta, g.s);
        const qty = g.q ? (g.q[0] === g.q[1] ? `×${g.q[0]}` : `×${g.q[0]}-${g.q[1]}`) : "";
        const vtag = formatVariantTags(g.v);
        const locations = (g.locations || EMPTY).map(({ name, pin, rank }) => {
          const qualifier = pin === "none" && g.pin !== "none" ? "（该地点未定位）" : "";
          return name + qualifier + (rank ? `（区域等级 ≥ ${rank}）` : "");
        });
        const mapHref = buildHash(`/s/${serverKey}/map`, {
          stage: g.s,
          gatherItem: entry.id,
          variant: channel(g.v),
        });
        return `
          <span class="chip">
            <span>${esc(sd.label)} ${qty ? `<b>${esc(qty)}</b>` : ""} (${g.n}${serverKey === "legacy" ? "条" : "组"})</span>
            ${g.hiddenRows ? `<span class="tag warn">原表标记隐藏 ${g.hiddenRows} 条</span>` : ""}
            ${locations.length ? `<span class="cardSub">${esc(locations.join(" / "))}</span>` : ""}
            ${vtag ? `<span class="cardSub">${esc(vtag)}</span>` : ""}
            ${g.pin === "none" ? '<span class="cardSub">暂无可定位点</span>' :
              `<a class="mapBtn" href="${esc(mapHref)}" style="padding:1px 6px;font-size:11px">📍 ${g.pin === "area" ? "区域参考" : "地图"}</a>`}
          </span>`;
      }, { key: "gather", label: "采集点", step: 50 });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">采集 (${entry.gather.length})</span>${chips}</div>`
      );
    }

    if ((want === "all" || want === "shop") && entry.shop.length > 0) {
      const chips = pagedSources(entry.shop, (sh) => {
        const vtag = sh.v?.length ? formatVariantTags(sh.v) || "全部频道" : "本服表未分频道";
        return `<div class="chip" style="flex-wrap:wrap" data-shop-id="${esc(sh.id)}">
          <span>${esc(shopText(sh, serverKey))}${vtag ? ` (${esc(vtag)})` : ""}</span>
          ${offerConditions(sh)}${shopLinks(meta, mapMeta, serverKey, channel(sh.v), sh)}</div>`;
      }, { key: "shop", label: "商店" });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">商店 (${entry.shop.length})</span>${chips}</div>`
      );
    }

    if ((want === "all" || want === "exchange") && entry.exchange.length > 0) {
      const chips = pagedSources(entry.exchange, (ex) => {
        const vtag = ex.v?.length ? formatVariantTags(ex.v) || "全部频道" : "本服表未分频道";
        return `<div class="chip" style="flex-wrap:wrap">
          <span>${esc(exchangeText(meta, craft, ex))}${vtag ? ` (${esc(vtag)})` : ""}</span>
          ${offerConditions(ex)}${shopLinks(meta, mapMeta, serverKey, channel(ex.v), ex)}</div>`;
      }, { key: "exchange", label: "兑换记录" });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">兑换 (${entry.exchange.length})</span>${chips}</div>`
      );
    }

    if ((want === "all" || want === "craft") && entry.craft.length > 0) {
      const chips = entry.craft
        .map((rc, index) => {
          const recipe = entry.craft.length > 1 ? index + 1 : undefined;
          const href = buildHash(`/s/${serverKey}/craft`, { open: entry.id, recipe });
          const flags = recipeFlags(rc);
          const mats = (rc.m || [])
            .map((m) => {
              const md = itemDisplay(meta, craft, m[0]);
              return `<a class="chip" href="${esc(channelHref(serverKey, "materials", state, { q: md.label, open: m[0] }))}">${esc(md.label)}×${esc(m[1])}</a>`;
            })
            .join(" ");
          return `<div class="chipRow" style="margin:2px 0;align-items:center"><a class="chip" href="${esc(href)}">配方${recipe ? " " + recipe : ""}</a>${mats || `<span class="chip">无材料</span>`}<span class="cardSub">（产出×${rc.n ?? 1}${rc.cost != null ? `，${rc.cost} ${walletLabel(1)}` : ""}）${esc(flags)}${esc(entry.craftRefTag)}</span></div>`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">合成 (${entry.craft.length})</span><span class="itemSourceList" style="flex-direction:column;align-items:flex-start">${chips}</span></div>`
      );
    }

    if (entry.usedInCraft && entry.usedInCraft.length > 0) {
      const sortedUses = entry.usedInCraft;
      const chips = pagedSources(sortedUses, (use) => {
        const product = itemDisplay(meta, craft, use.id);
        const category = craft.categoryNames?.[use.c];
        const alternative = use.alternate ? ` · ${category ? category + " " : ""}配方 ${use.recipe}` : "";
        const href = buildHash(`/s/${serverKey}/craft`, {
          q: product.label, open: use.id, recipe: use.alternate ? use.recipe : undefined,
        });
        return `<a class="chip" href="${esc(href)}">${esc(product.label + alternative)}（需×${esc(use.qty)}）</a>`;
      }, { key: "used", label: "配方" });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">用途：可合成 (${sortedUses.length})${esc(entry.craftRefTag)}</span>${chips}</div>`
      );
    }

    const gradeHref = row => buildHash(`/s/${serverKey}/craft`, { tab: "gradeup", from: row.f, open: row.t });
    if (entry.usedInGrades.length) {
      const chips = pagedSources(entry.usedInGrades, ({ row, qty }) => {
        const target = itemDisplay(meta, craft, row.t).label;
        const check = checkedGrade(craft, serverKey, row);
        return `<a class="chip" href="${esc(gradeHref(row))}">${esc(target)}（需×${esc(qty)}）${check ? esc(gradeStamp(check)) : ""}</a>`;
      }, { key: "usedInGrades", label: "强化配方" });
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">用途：可强化 (${entry.usedInGrades.length})${esc(entry.gradeRefTag)}</span>${chips}</div>`
      );
    }

    if ((want === "all" || want === "gradeup") && entry.gradeup.length > 0) {
      const chips = entry.gradeup
        .map((rg) => {
          const mats = (rg.m || [])
            .map((m) => `${itemDisplay(meta, craft, m[0]).label}×${m[1]}`)
            .join(" + ");
          const from = itemDisplay(meta, craft, rg.f).label;
          const check = checkedGrade(craft, serverKey, rg);
          const cost = check?.cost ?? rg.cost;
          return `<a class="chip" href="${esc(gradeHref(rg))}">由 ${esc(from)} 强化而来${mats ? ` ← ${esc(mats)}` : ""}${cost != null ? `（${cost} ${walletLabel(1)}）` : ""}${esc(check ? gradeStamp(check) : entry.gradeRefTag)}</a>${legacyUpgradeLink(serverKey, check?.sourceItem ?? rg.f)}`;
        })
        .join("");
      sections.push(
        `<div class="itemSourceGroup"><span class="itemSourceKind">强化 (${entry.gradeup.length})</span><span class="itemSourceList">${chips}</span></div>`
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
    sourcePages.clear();
    const q = foldText(state.q.trim(), meta.charMap);
    const want = state.kind;

    const filtered = !q && want === "all" && (state.deepLink || index.at(-1)?.kinds.length)
      ? index
      : index.filter(e => (state.deepLink && e.id === deepLinkId) ||
        (e.kinds.length && (want === "all" || e.counts[want]) &&
          (!q || (e.searchText ??= searchText(meta, e)).includes(q))));
    const shown = filtered.slice(0, state.limit);
    if (state.deepLink) {
      const target = filtered.find(entry => entry.id === deepLinkId);
      if (target && shown[0] !== target) {
        const at = shown.indexOf(target);
        if (at >= 0) shown.splice(at, 1);
        else shown.pop();
        shown.unshift(target);
      }
    }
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
        .map((k) => `${KIND_LABELS[k]} ${e.counts[k]}${k === "craft" ? e.craftRefTag : k === "gradeup" ? e.gradeLabel : ""}`)
        .join(" · ");

      let preview = "";
      if ((want === "all" || want === "drop") && e.drop[0]) {
        const firstDrop = e.drop[0];
        const firstLoc = firstDrop.locs[0];
        const locHint = firstLoc
          ? `（${stageDisplayName(meta, firstLoc.sid).label} Lv${firstLoc.lv}${firstDrop.locs.length > 1 ? ` 等${firstDrop.locs.length}组` : ""}）`
          : "";
        preview = `掉落：${monsterDisplayName(meta, firstDrop.m).label}${locHint}`;
      } else if ((want === "all" || want === "gather") && e.gather[0]) {
        preview = `采集：${stageDisplayName(meta, e.gather[0].s).label}`;
      } else if ((want === "all" || want === "shop") && e.shop[0]) {
        const sh = e.shop[0];
        preview = `商店：${sh.o?.[0]?.npc || `#${sh.id}`} (${sh.p} ${walletLabel(sh.w)})`;
      } else if ((want === "all" || want === "exchange") && e.exchange[0]) {
        preview = `兑换：${e.exchange[0].r || e.exchange[0].t}`;
      } else if ((want === "all" || want === "craft") && e.craft[0]) {
        preview = "合成配方" + e.craftRefTag;
      } else if ((want === "all" || want === "gradeup") && e.gradeup[0]) {
        preview = "强化升级" + e.gradeLabel;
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

  function filter(key, value) {
    if (key === "variant" && value === state.variant) return;
    if (stage && key === "variant") {
      return navigate(channelHref(serverKey, "materials", { variant: value }, { kind: "drop" }));
    }
    state.deepLink = false;
    state[key] = value;
    if (key === "variant") {
      root.querySelector("#matMapLink").href = channelHref(serverKey, "map", state);
      syncChannelNav(root, serverKey, state);
      index = buildItemsIndex();
    }
    state.limit = 240;
    renderRows();
  }
  bindPills(root, "#matVariants", "data-var", value => filter("variant", value));
  if (!stage) bindPills(root, "#matKinds", "data-kind", value => filter("kind", value));
  root.querySelector("#matQuery")?.addEventListener("input", ev => filter("q", ev.target.value));

  tbody.addEventListener("click", (ev) => {
    const more = ev.target.closest("button[data-mat-page]");
    if (more) {
      const key = more.dataset.matPage;
      const page = sourcePages.get(key);
      if (!page) return;
      const end = Math.min(page.shown + page.step, page.items.length);
      more.previousElementSibling.insertAdjacentHTML("beforeend", page.items.slice(page.shown, end).map(page.render).join(""));
      page.shown = end;
      if (end === page.items.length) {
        sourcePages.delete(key);
        more.remove();
      } else {
        more.textContent = sourcePageLabel(page);
      }
      return;
    }
    if (ev.target.closest("a, button, input, select, summary")) return;
    toggleDetail(ev.target, "data-item-row", state.open, id => {
      state.open = id;
      renderRows();
      if (id) reportItem(id);
    });
  });

  renderRows();
  if (deepLinkId) {
    const selected = tbody.querySelector("tr.on");
    if (selected) reportItem(deepLinkId);
    scrollToTableRow(selected);
  }
}
