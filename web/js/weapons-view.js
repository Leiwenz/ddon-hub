import { CRAFT_WEAPON_MAP, recipeIndex } from "./recipes.js";
import {
  bindCatalogueTable, buildHash, catalogueOption, cataloguePager, catalogueRange, chanceText, equipIconHtml, equipmentDisplay, equipmentSearchText, esc, jobIconHtml,
  foldText, hasMapPins, inCatalogueRange, itemDisplay, loadCraft, loadEquipment, loadMapMeta, loadServerPack,
  monsterDisplayName, snapshotIndex, stageDisplayName, variantsFor, starLabel, valueRange, walletLabel,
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

const shopBlocks = snapshotIndex(mapMeta => {
  const blocks = new Map();
  for (const [block, , , , shop] of mapMeta.shops || []) {
    const id = String(shop);
    if (!blocks.has(id)) blocks.set(id, new Set());
    blocks.get(id).add(block);
  }
  return blocks;
});

function byEquipment(sort) {
  const sortKey = { irDesc: "ir", irAsc: "ir", first: "first", second: "second", lv: "lv" }[sort];
  const dir = sort === "irAsc" ? 1 : -1;
  return (a, b) => {
    if (a.item.craftOnly !== b.item.craftOnly && sort === "irAsc") return Number(Boolean(a.item.craftOnly)) - Number(Boolean(b.item.craftOnly));
    return dir * (a.top[sortKey] - b.top[sortKey]) || (b.item.ir ?? -1) - (a.item.ir ?? -1) || Number(a.item.id) - Number(b.item.id);
  };
}

export const equipmentIndex = snapshotIndex((meta, equipment, pack, craft, serverKey, kind) => {
  const weapon = kind === "weapon";
  const statKeys = weapon ? ["atk", "matk"] : ["def", "mdef"];
  const { rows: activeCraft, products, upgrades } = recipeIndex(craft, serverKey);
  const records = pack.itemSources.items;
  const entries = equipment.items.filter((item) => item.kind === kind).map((item) => {
    const ids = new Set([item.id, ...item.tiers.map((tier) => tier.id)]);
    const sources = [...ids].flatMap((id) => (records[id] || []).map((source) => ({ id, ...source })));
    const madeId = [...ids].find((id) => products.has(id));
    const upgradeId = [...ids].find((id) => upgrades.has(id));
    const max = (key) => Math.max(...item.tiers.map((tier) => tier[key] ?? -1));
    return {
      item, sources, madeId, upgradeId,
      names: equipmentDisplay(meta, item), hay: equipmentSearchText(meta, item),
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
      const isVoid = /void|虛空|虚空/i.test(`${disp.label} ${disp.en}`);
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
        isVoid,
      };
      entries.push({
        item,
        sources: [],
        madeId: id,
        upgradeId: undefined,
        names: { label: disp.label, sub: [disp.jaLabel, disp.en].filter(Boolean).join(" / "), zh: disp.zh, ja: disp.ja, en: disp.en },
        hay: foldText([id, disp.label, disp.zh, disp.ja, disp.en, isVoid ? "遗物 relic" : ""].join(" "), meta.charMap),
        top: { ir: -1, lv: -1, first: -1, second: -1 },
      });
    }
  }
  return entries.sort(byEquipment("irDesc"));
}, 2);

export function renderWeaponsView(root, meta, serverKey, query) {
  return renderEquipmentView(root, meta, serverKey, query, "weapon");
}

export async function renderEquipmentView(root, meta, serverKey, query, kind) {
  const [equipment, pack, craft, mapMeta] = await Promise.all([
    loadEquipment(), loadServerPack(serverKey), loadCraft(), loadMapMeta(),
  ]);
  if (!root.isConnected) return;
  const { slotLabels, catLabels, jobLabels, paramLabels } = equipment;
  const weapon = kind === "weapon";
  const title = weapon ? "武器图鉴" : "防具与首饰";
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
    <form class="catalogueFilters">
      <label class="catalogueQuery">关键词<input type="search" name="q" placeholder="简体 / 繁体 / 日文 / 英文 / ID"></label>
      <label>职业<select name="job"><option value="">全部职业</option>${Object.entries(jobLabels).map(([k, v]) => catalogueOption(k, v)).join("")}</select></label>
      <label>${weapon ? "类别" : "部位"}<select name="category"><option value="">全部${weapon ? "类别" : "部位"}</option>${options.map(([k, v]) => catalogueOption(k, v)).join("")}</select></label>
      ${catalogueRange("ir", "IR")}${catalogueRange("lv", "需求等级")}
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
      <th>等级</th><th>${statNames.join(" / ")}</th><th>星级</th><th>获取来源</th></tr></thead><tbody></tbody>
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
    } else if (source.k === "shop") {
      const owners = [...new Set((source.o || []).map((owner) => owner.npc))];
      text = `${owners.join(" / ") || `商店 #${source.id}`} · ${source.p ?? "—"} ${walletLabel(source.w)}`;
      const blocks = shopBlocks(mapMeta).get(String(source.id)) || [];
      links = [...blocks].map((block) => mapLink({ block, shop: source.id, variant })).join("");
    } else if (source.k === "exchange") {
      const price = (source.cost || []).map(({ id, n }) => `${itemDisplay(meta, craft, id).label} ×${n}`).join(" + ");
      text = [source.r || source.c || source.t, price].filter(Boolean).join(" · ");
    } else {
      text = stageDisplayName(meta, source.s).label;
      links = mapLink({ stage: source.s, gatherItem: source.id, variant });
    }
    const channels = orderedVars.map((vk) => server.variants[vk]?.label || vk).join(" / ");
    return `<li><span>${esc(text)} <small>${esc([source.id, channels].filter(Boolean).join(" · "))}</small></span>${links}</li>`;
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
    const showLegacy = serverKey === "legacy" && item.tiers.some((tier) => tier.legacy);
    const gender = item.genders.map((value) => ({ Male: "男", Female: "女" })[value] || value).join(" / ");
    const statsSection = item.craftOnly
      ? `<div class="note" style="margin:8px 0">此武器为 <b>DDON Revival 专属制作武器</b>${item.isVoid ? "（虚空 / 遗物系列）" : ""}，公开装备表暂未收录基础面板数值，且没有传统 1★～4★ 强化链。制作后通过游戏内 <b>遗物菜单（Relic Menu）</b> 提升等级并自选强化属性。</div>`
      : `<h3>星级属性</h3>
      <table class="catalogueStats gearStats"><thead><tr>
        <th>ID</th><th>星级</th><th>IR</th><th>等级</th><th>${statNames[0]}</th><th>${statNames[1]}</th><th>重量</th><th>紋章槽</th><th>额外参数</th>
      </tr></thead><tbody>${item.tiers.map((tier) => {
        const params = tier.params.map(([key, value]) => `<span class="chip">${esc(paramLabels[key] || key)} <b>${esc(value)}</b></span>`).join("");
        const values = [tier.id, starLabel(tier.q), tier.ir, tier.lv, tier[statKeys[0]], tier[statKeys[1]], tier.w, tier.crest];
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
        ${item.ele ? `<span class="tag">属性 ${esc(ELEMENTS[item.ele] || item.ele)}</span>` : ""}
        ${item.phys ? `<span class="tag">${esc(PHYSICAL[item.phys] || item.phys)}</span>` : ""}
        ${item.craftOnly ? `<span class="tag accent">Revival 专属制作</span>` : `<span class="tag">售价 ${esc(item.sell ?? "—")}</span>`}
        ${item.bazaar == null ? "" : `<span class="tag">集市${item.bazaar ? "可交易" : "不可交易"}</span>`}
        <span class="tag">${item.craftOnly ? "Revival Wiki 合成表" : item.legacyOnly ? "LegacyDDON 属性" : "ddon-reference 属性"}</span>
      </div>
      ${statsSection}
      ${showLegacy ? `<h3>LegacyDDON 属性差异</h3><ul>${item.tiers.filter((tier) => tier.legacy).map((tier) =>
        `<li>${starLabel(tier.q)} · ${tier.id} · ${Object.entries(tier.legacy).map(([key, value]) => `${LEGACY_STATS[key]} ${esc(value)}`).join(" / ")}</li>`).join("")}</ul>` : ""}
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
    columns: 7, detailHtml, keyOf: ({ item }) => item.id, emptyLabel: "没有匹配的装备",
    rowHtml({ item, names, sources, madeId, upgradeId, top }, open) {
      const tagNames = [...new Set(sources.map((source) => SOURCE_LABELS[source.k]).filter(Boolean))];
      if (madeId) tagNames.push(craftRefTag ? "制作参考" : "制作");
      if (upgradeId) tagNames.push(serverKey === "revival" ? "强化" : "强化参考");
      if (item.craftOnly) tagNames.push("Revival 专属");
      const jobs = item.jobs.length === Object.keys(jobLabels).length ? "全职业" : item.jobs.map((job) => jobLabels[job]).join(" / ");
      if (item.craftOnly) {
        return `<td><div class="iconLabel"><span>
            <button type="button" class="catalogueToggle" data-catalogue-toggle aria-expanded="${open}">${esc(names.label)}</button>
            ${names.sub ? `<small>${esc(names.sub)}</small>` : ""}</span></div></td>
          <td><b>${esc(catLabels[item.cat])}</b><small>${esc(jobs || "职业未注明")}</small>${jobBadges(item)}</td>
          <td><span class="tag">${item.isVoid ? "遗物成长" : "自定义"}</span></td><td><span title="未收录装备需求等级">—</span></td>
          <td><div>—</div><div>—</div></td>
          <td>${item.isVoid ? "遗物菜单" : "—"}</td>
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
