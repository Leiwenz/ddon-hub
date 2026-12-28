import { checkedGrade, gradeStamp, legacyUpgradeLink, recipeFlags, recipeIndex, recipeSearch } from "./recipes.js";
import { gradeEntryId, recipeEntryId } from "./entry-keys.js";
import { buildHash, equipIconHtml, equipmentAttributeLink, esc, foldText, itemDisplay, loadCraft, loadEquipment, renderAnchored } from "./store.js";

export async function renderCraftView(root, meta, serverKey, query, navigate, signal, onEntry) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [craft, equipment] = await Promise.all([loadCraft(serverKey), loadEquipment()]);
  if (!root.isConnected) return;
  const gearIcon = (id) => equipment.byId.has(String(id)) ? equipIconHtml(equipment.byId.get(String(id)), 24) : "";
  const catNames = craft.categoryNames || {};
  const { rows: activeCraft, products, legacy: hasLegacyCraft, craftRefTag, gradeRefTag } = recipeIndex(craft, serverKey);
  const craftNote = hasLegacyCraft
    ? `当前显示 <b>LegacyDDON 原生合成配方</b>（${activeCraft.length} 条）。强化表以 Revival 为参考，带日期的费用和材料已按 Legacy 物品详情核对。可点击官网链接复查。`
    : serverKey === "revival"
      ? `当前显示 <b>DDON Revival 原生合成与强化配方</b>（${activeCraft.length} 条合成 / ${craft.gradeup?.length || 0} 步强化）。`
      : `本站暂未收录 ${esc(srvInfo.label)} 的独立配方表。合成与强化均来自 DDON Revival，仅供参考。`;

  const state = {
    tab: query.get("tab") === "gradeup" ? "gradeup" : "craft",
    cat: "all",
    q: query.get("q") || "",
    open: query.get("open") || "",
    from: query.get("from") || "",
    recipe: Number(query.get("recipe")) || 0,
    limit: 260,
  };

  const nameCache = new Map();
  const getItem = (id) => {
    const k = String(id);
    if (!nameCache.has(k)) nameCache.set(k, itemDisplay(meta, craft, k));
    return nameCache.get(k);
  };

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 合成与强化配方</div>
        <span class="spacer"></span>
        <div class="pills" style="margin:0" id="crTabs">
          <button type="button" class="pill ${state.tab === "craft" ? "on" : ""}" data-ctab="craft">合成配方 (${activeCraft.length})${craftRefTag}</button>
          <button type="button" class="pill ${state.tab === "gradeup" ? "on" : ""}" data-ctab="gradeup">强化配方 (${craft.gradeup?.length || 0})${gradeRefTag}</button>
        </div>
      </div>
      <div class="cardSub" style="margin-top:6px">${craftNote}</div>

      <div class="pills" id="crCats" style="margin-top:10px"></div>
      <div class="searchRow">
        <input class="searchInput" id="crQuery" placeholder="搜索成品或材料名称（支持简体 / 繁体 / 日文 / ★）">
      </div>
      <div style="margin-bottom:8px"><span class="tag" id="crMeta"></span></div>

      <div class="tableWrap">
        <table>
          <thead id="crThead"></thead>
          <tbody id="crTbody"></tbody>
        </table>
      </div>
      <div id="crMoreRow" style="margin-top:10px;text-align:center"></div>
    </div>
  `;

  const catsHost = root.querySelector("#crCats");
  const thead = root.querySelector("#crThead");
  const tbody = root.querySelector("#crTbody");
  const metaEl = root.querySelector("#crMeta");
  const moreEl = root.querySelector("#crMoreRow");
  const input = root.querySelector("#crQuery");
  input.value = state.q || state.open;

  const searchText = recipeSearch(meta, craft);

  function clearRecipeTarget() {
    if (state.open) input.value = state.q;
    state.open = "";
    state.from = "";
    state.recipe = 0;
  }

  let renderedCategory;
  function renderCategories(list) {
    const key = state.tab + "|" + state.cat;
    if (key === renderedCategory) return;
    renderedCategory = key;
    const counts = {};
    for (const r of list) {
      counts[r.c] = (counts[r.c] || 0) + 1;
    }
    const keys = [...new Set([...Object.keys(catNames), ...Object.keys(counts)])]
      .sort((a, b) => Number(a) - Number(b));
    catsHost.innerHTML = `
      <span class="tag">分类</span>
      <button type="button" class="pill ${state.cat === "all" ? "on" : ""}" data-ccat="all">全部 <span class="pillCount">${list.length}</span></button>
      ${keys
        .map(
          (k) =>
            `<button type="button" class="pill ${state.cat === k ? "on" : ""}" data-ccat="${esc(k)}">${esc(catNames[k] || k)} <span class="pillCount">${counts[k] || 0}</span></button>`
        )
        .join("")}
    `;
  }

  function matLinks(mats) {
    if (!mats || mats.length === 0) return "—";
    return mats
      .map(([mid, num]) => {
        const it = getItem(mid);
        return `<a class="chip iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: it.label, open: mid }))}">${gearIcon(mid)}<span>${esc(it.label)} <b>×${num}</b></span></a>`;
      })
      .join(" ");
  }

  function gearLink(id) {
    const link = equipmentAttributeLink(equipment, serverKey, id);
    return link ? `<div class="chipRow">${link}</div>` : "";
  }

  let shown = [];
  let selected = null;
  const siblings = row => products.get(String(row.id));
  const report = row => onEntry?.(state.tab === "craft" ? recipeEntryId(row, siblings(row), hasLegacyCraft) : gradeEntryId(row));

  function categoryCell(row) {
    const list = state.tab === "craft" && siblings(row);
    const number = list?.length > 1 ? " " + (list.indexOf(row) + 1) : "";
    return `<td><span class="tag">${esc(catNames[row.c] || row.c)}</span>
      <div><button type="button" class="catalogueToggle" data-recipe-toggle aria-expanded="${selected === row}">${selected === row ? "收起" : "查看配方"}${number}</button></div></td>`;
  }

  function detail(row) {
    if (row !== selected) return "";
    const grade = state.tab === "gradeup";
    const list = !grade && siblings(row);
    const params = grade ? { tab: "gradeup", open: row.t, from: row.f }
      : { open: row.id, recipe: list.indexOf(row) + 1 };
    const title = grade ? getItem(row.f).label + " → " + getItem(row.t).label
      : getItem(row.id).label + " ×" + (row.n ?? 1);
    const quantities = new Map();
    for (const [id, n] of row.m || []) quantities.set(id, (quantities.get(id) || 0) + Number(n));
    const cost = (grade ? checkedGrade(craft, serverKey, row)?.cost : null) ?? row.cost;
    return `<tr class="detailRow"><td colspan="${grade ? 5 : 7}"><div class="detailBox">
      <div class="detailHeadBar"><b>${esc(title)}</b><span>${cost == null ? "" : Number(cost).toLocaleString() + " G"}</span>
      <a class="chip" href="${esc(buildHash(`/s/${serverKey}/craft`, params))}">此配方链接</a></div>
      <div class="chipRow">材料合计 ${matLinks([...quantities])}</div>
    </div></td></tr>`;
  }

  function renderTable(initial = false) {
    const list = state.tab === "craft" ? activeCraft : craft.gradeup || [];
    renderCategories(list);

    const q = foldText(state.q.trim(), meta.charMap);
    const filtered = [];
    let recipeNumber = 0;
    for (const r of list) {
      if (state.open) {
        if (state.tab === "craft" ? String(r.id) !== state.open : String(r.f) !== state.open && String(r.t) !== state.open) continue;
        // The material detail numbers alternate recipes in source order for each product.
        if (state.tab === "craft" && state.recipe > 0 && ++recipeNumber !== state.recipe) continue;
        if (state.tab === "gradeup" && state.from && (String(r.f) !== state.from || String(r.t) !== state.open)) continue;
      }
      if (state.cat !== "all" && String(r.c) !== state.cat) continue;
      if (q && !searchText(r, state.tab).includes(q)) continue;
      filtered.push(r);
    }

    shown = filtered.slice(0, state.limit);
    // A product with several alternatives is still a list until one is opened.
    selected = initial && state.open && filtered.length === 1 ? shown[0] : null;
    metaEl.textContent = `筛出 ${filtered.length} / 共 ${list.length} 条记录（点击成品或材料可跳回素材来源定位地图）`;

    renderRows();
    if (selected) report(selected);
    if (filtered.length > state.limit) {
      moreEl.innerHTML = `<button type="button" id="crMoreBtn">显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`;
      moreEl.querySelector("#crMoreBtn")?.addEventListener("click", () => {
        state.limit += 260;
        renderTable();
      });
    } else {
      moreEl.innerHTML = "";
    }
  }

  function renderRows() {
    if (state.tab === "craft") {
      thead.innerHTML = `<tr><th>分类</th><th>成品</th><th class="num">产出</th><th>材料</th><th class="num">耗时</th><th class="num">花费</th><th class="num">需等级</th></tr>`;
      tbody.innerHTML =
        shown.length === 0
          ? `<tr><td colspan="7" class="empty">没有匹配的合成配方</td></tr>`
          : shown
              .map((r, index) => {
                const it = getItem(r.id);
                const flags = recipeFlags(r);
                return `
                  <tr data-recipe-row="${index}" class="${r === selected ? "on" : ""}">
                    ${categoryCell(r)}
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: it.label, open: r.id }))}">${gearIcon(r.id)}<b>${esc(it.label)}</b></a>${gearLink(r.id)}</td>
                    <td class="num">${r.n ?? 1}</td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${r.t == null ? "—" : `${r.t}s`}</td>
                    <td class="num">${r.cost == null ? "—" : r.cost}</td>
                    <td class="num">${r.r == null ? "—" : r.r}${flags ? `<div class="cardSub">${esc(flags)}</div>` : ""}</td>
                  </tr>${detail(r)}`;
              })
              .join("");
    } else {
      thead.innerHTML = `<tr><th>分类</th><th>起始物品</th><th>强化目标</th><th>材料</th><th class="num">花费</th></tr>`;
      tbody.innerHTML =
        shown.length === 0
          ? `<tr><td colspan="5" class="empty">没有匹配的强化配方</td></tr>`
          : shown
              .map((r, index) => {
                const fromIt = getItem(r.f);
                const toIt = getItem(r.t);
                const check = checkedGrade(craft, serverKey, r);
                const tag = check ? gradeStamp(check) : gradeRefTag;
                return `
                  <tr data-recipe-row="${index}" class="${r === selected ? "on" : ""}">
                    ${categoryCell(r)}
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: fromIt.label, open: r.f }))}">${gearIcon(r.f)}<span>${esc(fromIt.label)}</span></a>${legacyUpgradeLink(serverKey, check?.sourceItem ?? r.f)}</td>
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: toIt.label, open: r.t }))}">${gearIcon(r.t)}<b>${esc(toIt.label)}</b></a>${gearLink(r.t)}</td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${check?.cost ?? r.cost ?? "—"}${tag ? `<div class="cardSub">${esc(tag)}</div>` : ""}</td>
                  </tr>${detail(r)}`;
              })
              .join("");
    }
  }

  tbody.addEventListener("click", ({ target }) => {
    if (target.closest("a, input, select")) return;
    const tr = target.closest("[data-recipe-row]") || target.closest(".detailRow")?.previousElementSibling;
    if (!tr) return;
    const index = Number(tr.dataset.recipeRow);
    const row = shown[index];
    if (!row) return;
    const restore = target.closest("[data-recipe-toggle]");
    selected = selected === row ? null : row;
    renderAnchored(tr, renderRows);
    if (restore) tbody.querySelector(`[data-recipe-row="${index}"] button`)?.focus({ preventScroll: true });
    if (selected) report(selected);
  });

  root.querySelector("#crTabs")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-ctab]");
    if (!btn) return;
    clearRecipeTarget();
    state.tab = btn.getAttribute("data-ctab");
    state.cat = "all";
    state.limit = 260;
    root.querySelectorAll("#crTabs .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-ctab") === state.tab);
    });
    renderTable();
  });

  catsHost.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-ccat]");
    if (!btn) return;
    clearRecipeTarget();
    state.cat = btn.getAttribute("data-ccat");
    state.limit = 260;
    renderTable();
  });

  input.addEventListener("input", (ev) => {
    state.open = "";
    state.recipe = 0;
    state.q = ev.target.value;
    state.limit = 260;
    renderTable();
  });

  renderTable(true);
}
