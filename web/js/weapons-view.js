import { exchangeText, offerConditions, shopLinks, shopText } from "./shop-offers.js";
import { CRAFT_WEAPON_MAP, recipeFlags, recipeIndex } from "./recipes.js";
import {
  bindCatalogueTable, buildHash, catalogueOption, cataloguePager, catalogueRange, chanceText, equipIconHtml, equipmentDisplay, equipmentSearchText, esc, jobIconHtml,
  foldText, hasMapPins, inCatalogueRange, itemDisplay, loadCraft, loadEquipment, loadMapMeta, loadServerPack,
  monsterDisplayName, snapshotIndex, stageDisplayName, variantsFor, starLabel, valueRange,
} from "./store.js";

const SOURCE_LABELS = { drop: "掉落", shop: "商店", exchange: "兑换", gather: "采集" };
const ELEMENTS = { None: "无", Fire: "火", Ice: "冰", Thunder: "雷", Holy: "圣", Dark: "暗" };
const PHYSICAL = { Slash: "斩击", Strike: "打击", Pierce: "突刺" };
const LEGACY_STATS = { ir: "IR", atk: "物攻", matk: "魔攻", def: "物防", mdef: "魔防", w: "重量" };

// A drop detail uses the first mapped spot with maximum probability per
// (channel, monster, item). Build once on demand and retain only equipment.
export const equipmentDropSpots = snapshotIndex((server, equipment, mapMeta, pack) => {
  const spots = new Map();
  for (const [variant, data] of Object.entries(server.variants || {})) {
    const tables = new Map();
    for (const [id, table] of Object.entries(data.drops)) {
      const found = table.items.filter(([item]) => equipment.byId.has(String(item)));
      if (found.length) tables.set(id, found);
    }
    if (!tables.size) continue;
    for (const [monster, stage, lv, , , , ids] of data.spots) {
      if (!mapMeta.stageToBlock[stage]) continue;
      for (const id of ids || []) {
        const items = tables.get(String(id));
        if (!items || (pack && !hasMapPins(pack, variant, stage, monster, lv, [id]))) continue;
        for (const [item, , , rate] of items) {
          const key = [variant, monster, item].join("|");
          const chance = Number(rate || 0);
          const prev = spots.get(key);
          if (!prev || chance > prev.chance) spots.set(key, { variant, stage, lv, chance });
        }
      }
    }
  }
  return spots;
});

export function byEquipment(sort) {
  const sortKey = { irDesc: "ir", irAsc: "ir", first: "first", second: "second", lv: "lv" }[sort];
  const dir = sort === "irAsc" ? 1 : -1;
  return (a, b) => {
    if (a.item.craftOnly !== b.item.craftOnly && sort === "irAsc") return Number(Boolean(a.item.craftOnly)) - Number(Boolean(b.item.craftOnly));
    return dir * (a.top[sortKey] - b.top[sortKey]) || (b.item.ir ?? -1) - (a.item.ir ?? -1) || Number(a.item.id) - Number(b.item.id);
  };
}

// Build a server-local projection once. Keep the shared tiers intact for other
// servers and make the table, filters, sort keys and details read the same data.
function equipmentForServer(item, serverKey) {
  const legacy = serverKey === "legacy";
  if (!item.tiers.some(t => t.missingStats || (legacy && (t.legacy || t.sell != null || t.legacySell != null))) &&
      (!legacy || item.legacySell == null)) return item;
  const sell = legacy ? item.legacySell ?? item.sell : item.sell;
  const tiers = item.tiers.map(tier => {
    const stats = legacy ? tier.legacy : undefined;
    const values = { ...tier, ...stats, sell: legacy ? tier.legacySell ?? sell : tier.sell ?? sell };
    if (tier.missingStats) {
      for (const key of ["atk", "matk", "def", "mdef"]) values[key] = stats?.[key] ?? null;
      if (!legacy) values.crest = null;
    }
    return values;
  });
  if (legacy) tiers.sort((a, b) => a.q - b.q || Number(a.id) - Number(b.id));
  return { ...item, tiers, sell, ir: tiers[0].ir };
}

export const equipmentIndex = snapshotIndex((meta, equipment, pack, craft, serverKey, kind) => {
  const weapon = kind === "weapon";
  const statKeys = weapon ? ["atk", "matk"] : ["def", "mdef"];
  const { rows: activeCraft, products, upgrades } = recipeIndex(craft, serverKey);
  const records = pack.itemSources.items;
  const entries = equipment.items.filter(item => item.kind === kind && (!item.legacyOnly || serverKey === "legacy")).map(raw => {
    const item = equipmentForServer(raw, serverKey);
    const ids = new Set([item.id, ...item.tiers.map((tier) => tier.id)]);
    const sources = [...ids].flatMap((id) => (records[id] || []).map((source) => ({ id, ...source, itemId: id })));
    const madeId = [...ids].find((id) => products.has(id));
    const upgradeId = [...ids].find((id) => upgrades.has(id));
    const max = (key) => Math.max(...item.tiers.map((tier) => tier[key] ?? -1));
    return {
      item, sources, madeId, upgradeId,
      names: equipmentDisplay(meta, item, undefined, serverKey), hay: equipmentSearchText(meta, item),
      top: { ir: max("ir"), lv: max("lv"), first: max(statKeys[0]), second: max(statKeys[1]) },
    };
  });
  if (weapon && serverKey === "revival") {
    const seenCraftWeapons = new Set();
    for (const row of activeCraft) {
      const id = String(row.id);
      const spec = CRAFT_WEAPON_MAP[row.c];
      if (!spec || equipment.byId.has(id) || seenCraftWeapons.has(id)) continue;
      seenCraftWeapons.add(id);
      const disp = itemDisplay(meta, craft, id);
      const item = {
        id,
        kind: "weapon",
        slot: spec.slot,
        cat: spec.cat,
        jobs: spec.jobs,
        genders: [],
        tiers: [],
        ir: null,
        craftOnly: true,
      };
      entries.push({
        item,
        sources: (records[id] || []).filter(s => s.k === "shop" || s.k === "exchange")
          .map(source => ({ id, ...source, itemId: id })),
        madeId: id,
        upgradeId: undefined,
        names: { label: disp.label, sub: [disp.jaLabel, disp.en].filter(Boolean).join(" / "), zh: disp.zh, ja: disp.ja, en: disp.en },
        hay: foldText([id, disp.label, disp.zh, disp.ja, disp.en].join(" "), meta.charMap),
        top: { ir: -1, lv: -1, first: -1, second: -1 },
      });
    }
  }
  return entries.sort(byEquipment("irDesc"));
}, 2);

export function renderWeaponsView(root, meta, serverKey, query, navigate, signal, onEntry) {
  return renderEquipmentView(root, meta, serverKey, query, "weapon", onEntry);
}

export async function renderEquipmentView(root, meta, serverKey, query, kind, onEntry) {
  const [equipment, pack, craft, mapMeta] = await Promise.all([
    loadEquipment(), loadServerPack(serverKey), loadCraft(serverKey), loadMapMeta(),
  ]);
  if (!root.isConnected) return;
  const { slotLabels, catLabels, jobLabels, paramLabels } = equipment;
  const weapon = kind === "weapon";
  const title = weapon ? "武器图鉴" : "防具与首饰";
  const legacy = serverKey === "legacy";
  const statKeys = weapon ? ["atk", "matk"] : ["def", "mdef"];
  const statNames = statKeys.map((key) => LEGACY_STATS[key]);
  const server = meta.servers[serverKey];
  const { variantOrder, orderVariants, pickVariant } = variantsFor(server);
  const { products, upgrades, craftRefTag } = recipeIndex(craft, serverKey);
  const entries = equipmentIndex(meta, equipment, pack, craft, serverKey, kind);
  const categoryKey = weapon ? "cat" : "slot";
  const labels = weapon ? catLabels : slotLabels;
  const options = Object.entries(labels).filter(([key]) => weapon
    ? entries.some(({ item }) => item.cat === key) : key !== "main" && key !== "sub");

  root.innerHTML = `<div class="wrap catalogue">
    <h2>${esc(server.label)} · ${title}</h2>
    <p class="cardSub">${legacy
      ? "IR、攻防、重量、售价和附加参数按 Legacy 物品表显示，星级优先采用本服记录。需求等级、职业与未提供的属性参考 ddon-reference。"
      : "装备属性来自 ddon-reference，仅供参考。未收录的数值显示为 —。获取途径按本服数据列出。"}</p>
    <form class="catalogueFilters">
      <label class="catalogueQuery">关键词<input type="search" name="q" placeholder="简体 / 繁体 / 日文 / 英文 / ID"></label>
      <label>职业<select name="job"><option value="">全部职业</option>${Object.entries(jobLabels).map(([k, v]) => catalogueOption(k, v)).join("")}</select></label>
      <label>${weapon ? "类别" : "部位"}<select name="category"><option value="">全部${weapon ? "类别" : "部位"}</option>${options.map(([k, v]) => catalogueOption(k, v)).join("")}</select></label>
      ${catalogueRange("ir", "IR")}${catalogueRange("lv", "参考等级")}
      <label>排序<select name="sort">
        <option value="irDesc">IR 降序</option><option value="irAsc">IR 升序</option>
        <option value="first">${statNames[0]}降序</option><option value="second">${statNames[1]}降序</option>
        <option value="lv">等级降序</option>
      </select></label>
    </form>
    <p class="cardSub" data-catalogue-status aria-live="polite"></p>
    <div class="tableWrap"><table class="catalogueList equipmentList">
      <colgroup><col><col><col><col><col><col><col></colgroup>
      <thead><tr><th>${weapon ? "武器" : "防具 / 首饰"}</th><th>类别与职业</th><th>基础 / 最高 IR</th>
      <th>参考等级</th><th>${statNames.join(" / ")}</th><th>星级</th><th>获取来源</th></tr></thead><tbody></tbody>
    </table></div>${cataloguePager()}
  </div>`;

  function mapLink(params) {
    return `<a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/map`, params))}">📍 地图</a>`;
  }

  function jobBadges(item) {
    return `<span class="jobBadges">${item.jobs.map((job) => jobIconHtml(job, jobLabels[job])).join("")}</span>`;
  }

  function sourceHtml(source) {
    const orderedVars = orderVariants(source.v);
    const variant = pickVariant(orderedVars);
    let text;
    let links = "";
    if (source.k === "drop") {
      const dropSpots = equipmentDropSpots(pack.server, equipment, mapMeta, pack);
      const spot = (orderedVars.length ? orderedVars : variantOrder)
        .map((vk) => dropSpots.get(`${vk}|${source.m}|${source.id}`)).find(Boolean);
      const stageLabel = spot ? ` · ${stageDisplayName(meta, spot.stage).label} Lv${spot.lv}` : "";
      text = `${monsterDisplayName(meta, source.m).label} · ${chanceText(spot?.chance ?? source.c)}${stageLabel}`;
      links = spot
        ? mapLink({ stage: spot.stage, enemy: source.m, lv: spot.lv, variant: spot.variant, dropItem: source.id })
        : '<span class="cardSub">暂无可定位点</span>';
    } else if (source.k === "shop" || source.k === "exchange") {
      text = source.k === "shop" ? shopText(source, serverKey) : exchangeText(meta, craft, source);
      links = offerConditions(source) + shopLinks(meta, mapMeta, serverKey, variant, source);
    } else {
      text = stageDisplayName(meta, source.s).label;
      if (source.pin === "area") text += " · 区域参考";
      links = source.pin === "none" ? '<span class="cardSub">暂无可定位点</span>'
        : mapLink({ stage: source.s, gatherItem: source.id, variant });
    }
    const channels = orderedVars.map((vk) => server.variants[vk]?.label || vk).join(" / ") ||
      (source.k === "shop" || source.k === "exchange" ? "本服表未分频道" : "");
    return `<li><span>${esc(text)} <small>${esc([source.itemId, channels].filter(Boolean).join(" · "))}</small></span>${links}</li>`;
  }

  function detailHtml({ item, names, sources, madeId, upgradeId }) {
    const groups = Object.entries(SOURCE_LABELS).map(([k, label]) => {
      let matches = sources.filter((source) => source.k === k);
      if (k === "drop") {
        // Merge per-variant drop rows for the same (item id, monster) while preserving ordered channels.
        const merged = new Map();
        for (const src of matches) {
          const mk = `${src.id}|${src.m}`;
          let entry = merged.get(mk);
          if (!entry) {
            entry = { ...src, v: [...(src.v || [])] };
            merged.set(mk, entry);
          } else {
            entry.v.push(...(src.v || []));
            if ((src.c || 0) > (entry.c || 0)) entry.c = src.c;
          }
        }
        matches = [...merged.values()].map((e) => ({ ...e, v: orderVariants(e.v) }));
      }
      return matches.length ? `<h4>${label}（${matches.length}）</h4><ul class="catalogueSources">${matches.map((source) => sourceHtml(source)).join("")}</ul>` : "";
    }).join("");
    const craftRecipes = madeId ? products.get(String(madeId)) || [] : [];
    const craftHtml = craftRecipes.length
      ? `<h4>制作室配方（${craftRecipes.length}）${craftRefTag}</h4><ul class="catalogueSources">${craftRecipes.map((rc) => {
          const matChips = (rc.m || []).map(([mid, qty]) => {
            const md = itemDisplay(meta, craft, mid);
            return `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: md.label, open: mid }))}">${esc(md.label)} <b>×${esc(qty)}</b></a>`;
          }).join(" ");
          const metaParts = [
            recipeFlags(rc),
            rc.n != null ? `产出 ×${rc.n}` : "",
            rc.cost != null ? `${rc.cost.toLocaleString()} G` : "",
            rc.t != null ? `耗时 ${rc.t}s` : "",
            rc.r != null ? `制作等级 Lv.${rc.r}` : "",
          ].filter(Boolean).join(" · ");
          return `<li><div class="chipRow" style="margin:0">${matChips || "无材料"}${metaParts ? `<small style="margin-left:6px">${esc(metaParts)}</small>` : ""}</div></li>`;
        }).join("")}</ul>`
      : "";
    const requestedUpgrade = item.tiers.some((tier) => tier.id === requestedId) && upgrades.has(requestedId);
    const recipe = (text, id, tab) => id
      ? `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/craft`, { open: id, tab }))}">${text}</a>` : "";
    const priceChanges = item.tiers.some(tier => tier.sell != null && tier.sell !== item.sell);
    const gender = item.genders.map((value) => ({ Male: "男", Female: "女" })[value] || value).join(" / ");
    const statsSection = item.craftOnly
      ? `<div class="note" style="margin:8px 0">Revival 制作表收录了此武器，当前装备属性表未收录其数值。</div>`
      : `<h3>星级属性</h3>
      <table class="catalogueStats gearStats"><thead><tr>
        <th>ID</th><th>星级</th><th>IR</th><th>参考等级</th><th>${statNames[0]}</th><th>${statNames[1]}</th><th>重量</th><th>紋章槽</th>${priceChanges ? "<th>售价</th>" : ""}<th>额外参数</th>
      </tr></thead><tbody>${item.tiers.map((tier) => {
        const extras = weapon ? [] : [["atk", tier.atk], ["matk", tier.matk]].filter(([, v]) => v != null && v !== 0);
        const params = [...extras, ...tier.params].map(([key, value]) => `<span class="chip">${esc(LEGACY_STATS[key] || paramLabels[key] || key)} <b>${esc(value)}</b></span>`).join("");
        const values = [tier.id, starLabel(tier.q), tier.ir, tier.lv, tier[statKeys[0]], tier[statKeys[1]], tier.w, tier.crest];
        if (priceChanges) values.push(tier.sell ?? item.sell);
        return `<tr${requestedId === tier.id ? ' class="on"' : ""}>${values.map((value) => `<td>${esc(value ?? "—")}</td>`).join("")}
          <td><div class="chipRow">${params || "—"}</div></td></tr>`;
      }).join("")}</tbody></table>`;
    return `<div class="detailBox catalogueDetail">
      <div class="detailHeadBar">
        <div class="iconLabel">${item.craftOnly ? "" : equipIconHtml(item, 48)}<span><b>${esc(names.label)}</b><span class="cardSub catalogueSub">${esc(names.sub)}</span></span></div>
        ${jobBadges(item)}
      </div>
      <div class="chipRow catalogueFacts">
        <span class="tag">${esc(slotLabels[item.slot])} · ${esc(catLabels[item.cat])}</span>
        ${gender ? `<span class="tag">性别 ${esc(gender)}</span>` : ""}
        ${legacy && item.ele ? `<span class="tag">属性 ${esc(ELEMENTS[item.ele] || item.ele)}</span>` : ""}
        ${legacy && item.phys ? `<span class="tag">${esc(PHYSICAL[item.phys] || item.phys)}</span>` : ""}
        ${item.craftOnly || priceChanges ? "" : `<span class="tag">售价 ${esc(item.sell ?? "—")}</span>`}
        ${item.bazaar == null ? "" : `<span class="tag">集市参考 · ${item.bazaar ? "可交易" : "不可交易"}</span>`}
        <span class="tag">${item.craftOnly ? "Revival Wiki 合成表" : legacy ? "LegacyDDON 物品表" : "ddon-reference 参考"}</span>
      </div>
      ${statsSection}
      ${legacy ? `<p class="cardSub">零值按原表保留，实际装备效果以游戏内为准。<a href="https://legacyddon.com/itemsearch/${esc(item.tiers.find(t => t.id === requestedId)?.id || item.id)}" target="_blank" rel="noopener noreferrer">核对本服物品页 ↗</a></p>` : ""}
      <h3>本服获取来源</h3>
      ${groups}${craftHtml}
      ${!groups && !craftHtml ? '<p class="cardSub">本服未收录商店、兑换、掉落、采集或制作来源。</p>' : ""}
      <div class="chipRow">
        ${recipe(craftRefTag ? "制作 · Revival 参考" : "制作配方", madeId, "craft")}
        ${recipe(serverKey === "revival" ? "强化配方" : "强化 · Revival 参考", requestedUpgrade ? requestedId : upgradeId, "gradeup")}
      </div>
    </div>`;
  }

  const form = root.querySelector("form");
  const requestedId = query.get("open") || "";
  const selected = equipment.byId.get(requestedId);
  const selectedCraft = !selected ? entries.find((e) => e.item.id === requestedId) : null;
  const show = bindCatalogueTable(root, {
    columns: 7, detailHtml, keyOf: ({ item }) => item.id, emptyLabel: "没有匹配的装备", onEntry,
    rowHtml({ item, names, sources, madeId, upgradeId, top }, open) {
      const tagNames = [...new Set(sources.map((source) => SOURCE_LABELS[source.k]).filter(Boolean))];
      if (madeId) tagNames.push(craftRefTag ? "制作参考" : "制作");
      if (upgradeId) tagNames.push(serverKey === "revival" ? "强化" : "强化参考");
      const jobs = item.jobs.length === Object.keys(jobLabels).length ? "全职业" : item.jobs.map((job) => jobLabels[job]).join(" / ");
      if (item.craftOnly) {
        return `<td><div class="iconLabel"><span>
            <button type="button" class="catalogueToggle" data-catalogue-toggle aria-expanded="${open}">${esc(names.label)}</button>
            ${names.sub ? `<small>${esc(names.sub)}</small>` : ""}</span></div></td>
          <td><b>${esc(catLabels[item.cat])}</b><small>${esc(jobs || "职业未注明")}</small>${jobBadges(item)}</td>
          <td><span class="tag">属性未收录</span></td><td><span title="未收录装备需求等级">—</span></td>
          <td><div>—</div><div>—</div></td>
          <td>—</td>
          <td><div class="chipRow">${tagNames.map((label) => `<span class="tag">${label}</span>`).join("") || "—"}</div></td>`;
      }
      return `<td><div class="iconLabel">${equipIconHtml(item)}<span>
          <button type="button" class="catalogueToggle" data-catalogue-toggle aria-expanded="${open}">${esc(names.label)}</button>
          ${names.sub ? `<small>${esc(names.sub)}</small>` : ""}</span></div></td>
        <td><b>${esc(catLabels[item.cat])}</b><small>${esc(jobs || "职业未注明")}</small>${jobBadges(item)}</td>
        <td>${item.ir === top.ir ? item.ir : `${item.ir} / ${top.ir}`}</td><td>${valueRange(item.tiers.map((tier) => tier.lv))}</td>
        <td>${statKeys.map((key) => `<div>${valueRange(item.tiers.map((tier) => tier[key]))}</div>`).join("")}</td>
        <td>${valueRange(item.tiers.map((tier) => tier.q), starLabel)}</td>
        <td><div class="chipRow">${tagNames.map((label) => `<span class="tag">${label}</span>`).join("") || "—"}</div></td>`;
    },
  });

  function filter(open = "") {
    const { q, job, category, irMin, irMax, lvMin, lvMax, sort } = Object.fromEntries(new FormData(form));
    const term = foldText(q.trim(), meta.charMap);
    const hasRange = Boolean(irMin || irMax || lvMin || lvMax);
    if (!term && !job && !category && !hasRange && sort === "irDesc") return show(entries, open);
    const matching = entries.filter(({ item, hay }) => item.id === open || (
      (!term || hay.includes(term)) && (!job || item.jobs.includes(job)) &&
      (!category || item[categoryKey] === category) &&
      (item.craftOnly ? !hasRange : item.tiers.some((tier) => inCatalogueRange(tier.ir, irMin, irMax) && inCatalogueRange(tier.lv, lvMin, lvMax)))
    ));
    if (sort !== "irDesc") matching.sort(byEquipment(sort));
    show(matching, open);
  }
  form.elements.q.value = query.get("q") || "";
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", () => filter());
  filter(selected?.kind === kind ? selected.id : selectedCraft ? selectedCraft.item.id : "");
}
