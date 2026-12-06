import { buildHash, esc, foldText, itemDisplay, loadCraft } from "./store.js";

export async function renderCraftView(root, meta, serverKey, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const craft = await loadCraft();
  const catNames = craft.categoryNames || {};
  const hasLegacyCraft =
    serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0;
  const activeCraft = hasLegacyCraft ? craft.legacyCraft : craft.craft || [];
  const craftNote = hasLegacyCraft
    ? `当前显示 <b>LegacyDDON 原生合成配方</b>（${activeCraft.length} 条）；强化链以 Revival 数据作参考。`
    : serverKey === "revival"
      ? `当前显示 <b>DDON Revival 原生合成与强化配方</b>（${activeCraft.length} 条合成 / ${craft.gradeup?.length || 0} 步强化）。`
      : `当前显示 <b>DDON Revival 参考合成与强化配方</b>（${esc(srvInfo.label)} 未公开独立配方表，仅供参考）。`;

  const state = {
    tab: "craft",
    cat: "all",
    q: "",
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
          <button type="button" class="pill on" data-ctab="craft">合成配方 (${activeCraft.length})</button>
          <button type="button" class="pill" data-ctab="gradeup">强化配方 (${craft.gradeup?.length || 0})</button>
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

  function renderCategories(list) {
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
        return `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: it.label, open: mid }))}">${esc(it.label)} <b>×${num}</b></a>`;
      })
      .join(" ");
  }

  function renderTable() {
    const list = state.tab === "craft" ? activeCraft : craft.gradeup || [];
    renderCategories(list);

    const q = foldText(state.q.trim(), meta.charMap);
    const filtered = [];
    for (const r of list) {
      if (state.cat !== "all" && String(r.c) !== state.cat) continue;
      if (q) {
        const parts =
          state.tab === "craft"
            ? [getItem(r.id).label, getItem(r.id).jaLabel]
            : [getItem(r.f).label, getItem(r.t).label, getItem(r.t).jaLabel];
        for (const [mid] of r.m || []) parts.push(getItem(mid).label);
        if (!foldText(parts.join(" "), meta.charMap).includes(q)) continue;
      }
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
                return `
                  <tr>
                    <td><span class="tag">${esc(catNames[r.c] || r.c)}</span></td>
                    <td><a href="${esc(buildHash(`/s/${serverKey}/materials`, { q: it.label, open: r.id }))}"><b>${esc(it.label)}</b></a></td>
                    <td class="num">${r.n || 1}</td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${r.t == null ? "—" : `${r.t}s`}</td>
                    <td class="num">${r.cost == null ? "—" : r.cost}</td>
                    <td class="num">${r.r == null ? "—" : r.r}</td>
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
                return `
                  <tr>
                    <td><span class="tag">${esc(catNames[r.c] || r.c)}</span></td>
                    <td><a href="${esc(buildHash(`/s/${serverKey}/materials`, { q: fromIt.label, open: r.f }))}">${esc(fromIt.label)}</a></td>
                    <td><a href="${esc(buildHash(`/s/${serverKey}/materials`, { q: toIt.label, open: r.t }))}"><b>${esc(toIt.label)}</b></a></td>
                    <td><div class="chipRow" style="margin:0">${matLinks(r.m)}</div></td>
                    <td class="num">${r.cost == null ? "—" : r.cost}</td>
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
    state.cat = btn.getAttribute("data-ccat");
    state.limit = 260;
    renderTable();
  });

  root.querySelector("#crQuery")?.addEventListener("input", (ev) => {
    state.q = ev.target.value;
    state.limit = 260;
    renderTable();
  });

  renderTable();
}
