import {
  bindCatalogueTable, buildHash, catalogueOption, cataloguePager, catalogueRange, chanceText, equipIconHtml, equipmentDisplay, equipmentSearchText, esc, jobIconHtml,
  foldText, inCatalogueRange, itemDisplay, loadCraft, loadEquipment, loadMapMeta, loadServerPack,
  monsterDisplayName, stageDisplayName, starLabel, valueRange, walletLabel,
} from "./store.js";

const SOURCE_LABELS = { drop: "掉落", shop: "商店", exchange: "兑换", gather: "采集" };
const ELEMENTS = { None: "无", Fire: "火", Ice: "冰", Thunder: "雷", Holy: "圣", Dark: "暗" };
const PHYSICAL = { Slash: "斩击", Strike: "打击", Pierce: "突刺" };
const LEGACY_STATS = { ir: "IR", atk: "物攻", matk: "魔攻", def: "物防", mdef: "魔防", w: "重量" };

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
  const variantOrder = Object.keys(server.variants || {});
  const variantRank = new Map(variantOrder.map((vk, idx) => [vk, idx]));
  const defaultVar = server.defaultVariant || variantOrder[0] || "normal";
  const orderVariants = (vArr) =>
    [...new Set(vArr || [])].sort((a, b) => (variantRank.get(a) ?? 99) - (variantRank.get(b) ?? 99));
  const pickVariant = (vArr) => {
    const ordered = orderVariants(vArr);
    if (ordered.includes(defaultVar)) return defaultVar;
    return ordered[0] || defaultVar || "";
  };
  const activeCraft = serverKey === "legacy" && craft.legacyCraft?.length ? craft.legacyCraft : craft.craft;
  const products = new Set(activeCraft.map((row) => row.id));
  const upgrades = new Set(craft.gradeup.flatMap(({ f, t }) => [f, t]));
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

  function sourceHtml(source, dropSpots) {
    const orderedVars = orderVariants(source.v);
    const variant = pickVariant(orderedVars);
    let text;
    let links = "";
    if (source.k === "drop") {
      const spot = (orderedVars.length ? orderedVars : variantOrder)
        .map((vk) => dropSpots.get(`${vk}|${source.m}|${source.id}`)).find(Boolean);
      const stageLabel = spot ? ` · ${stageDisplayName(meta, spot.stage).label} Lv${spot.lv}` : "";
      text = `${monsterDisplayName(meta, source.m).label} · ${chanceText(spot?.chance ?? source.c)}${stageLabel}`;
      links = mapLink(spot
        ? { stage: spot.stage, enemy: source.m, lv: spot.lv, variant: spot.variant, dropItem: source.id }
        : { enemy: source.m, variant, dropItem: source.id });
    } else if (source.k === "shop") {
      const owners = [...new Set((source.o || []).map((owner) => owner.npc))];
      text = `${owners.join(" / ") || `商店 #${source.id}`} · ${source.p ?? "—"} ${walletLabel(source.w)}`;
      const blocks = new Set((mapMeta.shops || []).filter((shop) => String(shop[4]) === String(source.id)).map((shop) => shop[0]));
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
    const drops = new Set(sources.filter((source) => source.k === "drop").map((source) => source.id));
    const dropSpots = new Map();
    if (drops.size) {
      for (const variant of variantOrder) {
        const data = pack.server.variants[variant];
        if (!data) continue;
        const tableItems = new Map();
        for (const [id, table] of Object.entries(data.drops)) {
          const found = table.items
            .filter(([itemId]) => drops.has(String(itemId)))
            .map(([itemId, , , chance]) => [String(itemId), Number(chance || 0)]);
          if (found.length) tableItems.set(id, found);
        }
        for (const [mid, stage, lv, , , , tables] of data.spots) {
          if (!mapMeta.stageToBlock[stage]) continue;
          for (const table of tables || []) {
            for (const [id, chance] of tableItems.get(String(table)) || []) {
              const key = `${variant}|${mid}|${id}`;
              const prev = dropSpots.get(key);
              if (!prev || chance > prev.chance) dropSpots.set(key, { variant, stage, lv, chance });
            }
          }
        }
      }
    }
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
      return matches.length ? `<h4>${label}（${matches.length}）</h4><ul class="catalogueSources">${matches.map((source) => sourceHtml(source, dropSpots)).join("")}</ul>` : "";
    }).join("");
    const recipe = (text, id, tab) => id
      ? `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/craft`, { open: id, tab }))}">${text}</a>` : "";
    const showLegacy = serverKey === "legacy" && item.tiers.some((tier) => tier.legacy);
    const gender = item.genders.map((value) => ({ Male: "男", Female: "女" })[value] || value).join(" / ");
    return `<div class="detailBox catalogueDetail">
      <div class="detailHeadBar">
        <div class="iconLabel">${equipIconHtml(item, 48)}<span><b>${esc(names.label)}</b><span class="cardSub catalogueSub">${esc(names.sub)}</span></span></div>
        ${jobBadges(item)}
      </div>
      <div class="chipRow catalogueFacts">
        <span class="tag">${esc(slotLabels[item.slot])} · ${esc(catLabels[item.cat])}</span>
        ${gender ? `<span class="tag">性别 ${esc(gender)}</span>` : ""}
        ${item.ele ? `<span class="tag">属性 ${esc(ELEMENTS[item.ele] || item.ele)}</span>` : ""}
        ${item.phys ? `<span class="tag">${esc(PHYSICAL[item.phys] || item.phys)}</span>` : ""}
        <span class="tag">售价 ${esc(item.sell ?? "—")}</span>
        ${item.bazaar == null ? "" : `<span class="tag">集市${item.bazaar ? "可交易" : "不可交易"}</span>`}
        <span class="tag">${item.legacyOnly ? "LegacyDDON 属性" : "ddon-reference 属性"}</span>
      </div>
      <h3>星级属性</h3>
      <table class="catalogueStats gearStats"><thead><tr>
        <th>ID</th><th>星级</th><th>IR</th><th>等级</th><th>${statNames[0]}</th><th>${statNames[1]}</th><th>重量</th><th>紋章槽</th><th>额外参数</th>
      </tr></thead><tbody>${item.tiers.map((tier) => {
        const params = tier.params.map(([key, value]) => `<span class="chip">${esc(paramLabels[key] || key)} <b>${esc(value)}</b></span>`).join("");
        const values = [tier.id, starLabel(tier.q), tier.ir, tier.lv, tier[statKeys[0]], tier[statKeys[1]], tier.w, tier.crest];
        return `<tr${requestedId === tier.id ? ' class="on"' : ""}>${values.map((value) => `<td>${esc(value ?? "—")}</td>`).join("")}
          <td><div class="chipRow">${params || "—"}</div></td></tr>`;
      }).join("")}</tbody></table>
      ${showLegacy ? `<h3>LegacyDDON 属性差异</h3><ul>${item.tiers.filter((tier) => tier.legacy).map((tier) =>
        `<li>${starLabel(tier.q)} · ${tier.id} · ${Object.entries(tier.legacy).map(([key, value]) => `${LEGACY_STATS[key]} ${esc(value)}`).join(" / ")}</li>`).join("")}</ul>` : ""}
      <h3>本服获取来源</h3>
      ${groups || '<p class="cardSub">本服未收录商店、兑换、掉落或采集来源。</p>'}
      <div class="chipRow">
        ${recipe(serverKey === "rising" ? "制作 · Revival 参考" : "制作配方", madeId, "craft")}
        ${recipe(serverKey === "revival" ? "强化配方" : "强化 · Revival 参考", upgradeId, "gradeup")}
      </div>
    </div>`;
  }

  const form = root.querySelector("form");
  const requestedId = query.get("open") || "";
  const selected = equipment.byId.get(requestedId);
  const show = bindCatalogueTable(root, {
    columns: 7, detailHtml, keyOf: ({ item }) => item.id, emptyLabel: "没有匹配的装备",
    rowHtml({ item, names, sources, madeId, upgradeId, top }, open) {
      const tagNames = [...new Set(sources.map((source) => SOURCE_LABELS[source.k]).filter(Boolean))];
      if (madeId) tagNames.push(serverKey === "rising" ? "制作参考" : "制作");
      if (upgradeId) tagNames.push(serverKey === "revival" ? "强化" : "强化参考");
      const jobs = item.jobs.length === Object.keys(jobLabels).length ? "全职业" : item.jobs.map((job) => jobLabels[job]).join(" / ");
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
    const matching = entries.filter(({ item, hay }) => item.id === open || (
      (!term || hay.includes(term)) && (!job || item.jobs.includes(job)) &&
      (!category || item[categoryKey] === category) &&
      item.tiers.some((tier) => inCatalogueRange(tier.ir, irMin, irMax) && inCatalogueRange(tier.lv, lvMin, lvMax))
    ));
    const sortKey = { irDesc: "ir", irAsc: "ir", first: "first", second: "second", lv: "lv" }[sort];
    const dir = sort === "irAsc" ? 1 : -1;
    matching.sort((a, b) => dir * (a.top[sortKey] - b.top[sortKey]) || b.item.ir - a.item.ir || Number(a.item.id) - Number(b.item.id));
    show(matching, open);
  }
  form.elements.q.value = query.get("q") || "";
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", () => filter());
  filter(selected?.kind === kind ? selected.id : "");
}
