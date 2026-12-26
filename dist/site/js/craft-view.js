import { checkedGrade, gradeStamp, legacyUpgradeLink, recipeFlags, recipeSearch, recipeSource } from "./recipes.js";
import { buildHash, equipIconHtml, equipmentAttributeLink, esc, foldText, itemDisplay, loadCraft, loadEquipment } from "./store.js";

export async function renderCraftView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [craft, equipment] = await Promise.all([loadCraft(serverKey), loadEquipment()]);
  if (!root.isConnected) return;
  const gearIcon = (id) => equipment.byId.has(String(id)) ? equipIconHtml(equipment.byId.get(String(id)), 24) : "";
  const catNames = craft.categoryNames || {};
  const { rows: activeCraft, legacy: hasLegacyCraft, craftRefTag, gradeRefTag } = recipeSource(craft, serverKey);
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

  function renderTable() {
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

    const shown = filtered.slice(0, state.limit);
    metaEl.textContent = `筛出 ${filtered.length} / 共 ${list.length} 条记录（点击成品或材料可跳回素材来源定位地图）`;

    if (state.tab === "craft") {
      thead.innerHTML = `<tr><th>分类</th><th>成品</th><th class="num">产出</th><th>材料</th><th class="num">耗时</th><th class="num">花费</th><th class="num">需等级</th></tr>`;
      tbody.innerHTML =
        shown.length === 0
          ? `<tr><td colspan="7" class="empty">没有匹配的合成配方</td></tr>`
          : shown
              .map((r) => {
                const it = getItem(r.id);
                const flags = recipeFlags(r);
                return `
                  <tr>
                    <td><span class="tag">${esc(catNames[r.c] || r.c)}</span></td>
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: it.label, open: r.id }))}">${gearIcon(r.id)}<b>${esc(it.label)}</b></a>${gearLink(r.id)}</td>
                    <td class="num">${r.n ?? 1}</td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${r.t == null ? "—" : `${r.t}s`}</td>
                    <td class="num">${r.cost == null ? "—" : r.cost}</td>
                    <td class="num">${r.r == null ? "—" : r.r}${flags ? `<div class="cardSub">${esc(flags)}</div>` : ""}</td>
                  </tr>`;
              })
              .join("");
    } else {
      thead.innerHTML = `<tr><th>分类</th><th>起始物品</th><th>强化目标</th><th>材料</th><th class="num">花费</th></tr>`;
      tbody.innerHTML =
        shown.length === 0
          ? `<tr><td colspan="5" class="empty">没有匹配的强化配方</td></tr>`
          : shown
              .map((r) => {
                const fromIt = getItem(r.f);
                const toIt = getItem(r.t);
                const check = checkedGrade(craft, serverKey, r);
                const tag = check ? gradeStamp(check) : gradeRefTag;
                return `
                  <tr>
                    <td><span class="tag">${esc(catNames[r.c] || r.c)}</span></td>
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: fromIt.label, open: r.f }))}">${gearIcon(r.f)}<span>${esc(fromIt.label)}</span></a>${legacyUpgradeLink(serverKey, check?.sourceItem ?? r.f)}</td>
                    <td><a class="iconLabel" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: toIt.label, open: r.t }))}">${gearIcon(r.t)}<b>${esc(toIt.label)}</b></a>${gearLink(r.t)}</td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${check?.cost ?? r.cost ?? "—"}${tag ? `<div class="cardSub">${esc(tag)}</div>` : ""}</td>
                  </tr>`;
              })
              .join("");
    }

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

  renderTable();
}
