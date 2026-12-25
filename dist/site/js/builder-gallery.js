import { buildHash, esc, foldText, jobIconHtml } from "./store.js";
import { JOB_ORDER } from "./builder-model.js";

const BATCH_SIZE = 40;

function formatPubTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  const d = new Date(n);
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function byTime(a, b) {
  return Number(b.u || 0) - Number(a.u || 0);
}

const order = {
  time: byTime,
  views: (a, b) => Number(b.v || 0) - Number(a.v || 0) || byTime(a, b),
  ir: (a, b) => Number(b.ir || 0) - Number(a.ir || 0),
};

// Filters belong to this builder session. Only bind() holds references to a mounted tab.
export function createGallery({ serverKey, serverLabel, charMap, jobLabels, owns }) {
  let job = "all";
  let query = "";
  let sort = "time";
  let mineOnly = false;
  let limit = BATCH_SIZE;

  function card(it) {
    const isMine = owns(it.id);
    const href = buildHash(`/s/${serverKey}/builder`, { pub: it.id });
    return `
      <div class="ddonGalleryCard${isMine ? " mine" : ""}">
        <div class="ddonGalleryHead">
          <span class="ddonJobBadge">${jobIconHtml(it.j)} ${esc(jobLabels[it.j] || it.j)}</span>
          <span class="ddonIrReadout" style="font-size:12px">IR. <b>${Number(it.ir || 0) || "—"}</b></span>
          ${isMine ? `<span class="tag ok" style="font-size:10.5px">我的发布</span>` : ""}
          <span class="spacer"></span>
          <span class="cardSub" style="font-size:11px">${esc(formatPubTime(it.u || it.t))}</span>
        </div>
        <div class="ddonGalleryTitle">${esc(it.n || "未命名方案")}</div>
        <div class="ddonGalleryMeta">
          <span>作者：<b>${esc(it.a || "匿名")}</b></span>
          ${it.m ? `<span>主武：${esc(it.m)}</span>` : ""}
        </div>
        <div class="ddonGalleryStats">
          <span class="tag">${Number(it.g || 0)} 件装备</span>
          <span class="tag">${Number(it.sk || 0)} 技能</span>
          <span class="tag">${Number(it.ab || 0)} 能力</span>
          <span class="tag" title="累计查看次数">👁️ ${Number(it.v || 0)}</span>
        </div>
        ${it.d ? `<div class="ddonGalleryNote">${esc(it.d)}</div>` : ""}
        <div class="ddonGalleryActions">
          <a class="chip" href="${esc(href)}" data-gal-load="${esc(it.id)}">👀 载入查看</a>
          <button type="button" class="chip" data-gal-copy="${esc(it.id)}">🔗 复制链接</button>
          ${isMine ? `<button type="button" class="chip" data-gal-key="${esc(it.id)}">🔑 密钥</button>` : ""}
          ${isMine ? `<button type="button" class="chip" data-gal-del="${esc(it.id)}" data-gal-name="${esc(it.n || it.id)}" style="color:var(--err)">🗑️ 下架</button>` : ""}
        </div>
      </div>`;
  }

  function html() {
    return `
      <div class="ddonSubPane">
        <div class="ddonGalleryBar">
          <select id="bGalJob" aria-label="筛选职业">
            <option value="all" ${job === "all" ? "selected" : ""}>全部职业</option>
            ${JOB_ORDER.map((jk) => `<option value="${esc(jk)}" ${job === jk ? "selected" : ""}>${esc(jobLabels[jk] || jk)}</option>`).join("")}
          </select>
          <input class="searchInput" id="bGalQ" value="${esc(query)}" placeholder="搜索方案标题 / 作者 / 主武 / 玩法说明" style="max-width:260px">
          <select id="bGalSort" aria-label="排序方式">
            <option value="time" ${sort === "time" ? "selected" : ""}>最新更新</option>
            <option value="views" ${sort === "views" ? "selected" : ""}>浏览最多</option>
            <option value="ir" ${sort === "ir" ? "selected" : ""}>平均 IR 降序</option>
          </select>
          <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="bGalMine" ${mineOnly ? "checked" : ""}>
            仅看我的发布
          </label>
          <span class="spacer"></span>
          <button type="button" id="bGalRefresh">🔄 刷新</button>
          <button type="button" class="primary" id="bGalPublish">☁️ 发布当前配装</button>
        </div>
        <div class="cardSub" style="margin:6px 0 10px">
          ${esc(serverLabel)} 配装广场 · 共 <b id="bGalCount" aria-live="polite"></b> 套线上方案（每套方案受原作者密钥保护，他人仅可查看或另存副本）
        </div>
        <div id="bGalGrid"></div>
        <div style="text-align:center"><button type="button" style="margin-top:10px" id="bGalMore" hidden></button></div>
      </div>`;
  }

  function bind(root) {
    const grid = root.querySelector("#bGalGrid");
    const count = root.querySelector("#bGalCount");
    const more = root.querySelector("#bGalMore");
    const input = root.querySelector("#bGalQ");
    let source = null;
    let rows = [];
    let sorted = [];
    let matches = [];
    let status = "";

    function append(start) {
      const end = Math.min(limit, matches.length);
      grid.insertAdjacentHTML("beforeend", matches.slice(start, end).map(row => card(row.item)).join(""));
      more.hidden = end >= matches.length;
      more.textContent = `加载更多（${end} / ${matches.length}）`;
    }

    function draw() {
      const term = foldText(query.trim(), charMap);
      matches = sorted.filter(({ item, search }) =>
        (job === "all" || item.j === job) &&
        (!mineOnly || owns(item.id)) &&
        (!term || search.includes(term))
      );
      count.textContent = matches.length === rows.length ? String(rows.length) : `${matches.length} / ${rows.length}`;
      if (status || !matches.length) {
        grid.className = "empty";
        grid.textContent = status || "暂无符合条件的线上配装。点击右上「☁️ 发布当前配装」成为第一个分享者！";
        more.hidden = true;
        return;
      }
      grid.className = "ddonGalleryGrid";
      grid.innerHTML = "";
      append(0);
    }

    function sortRows() {
      // Start from API order each time, so ties never inherit the previous sort.
      sorted = rows.slice().sort((a, b) => order[sort](a.item, b.item));
    }

    function applyFilters() {
      limit = BATCH_SIZE;
      draw();
    }

    function search(event) {
      if (event.isComposing || query === input.value) return;
      query = input.value;
      applyFilters();
    }
    input.addEventListener("input", search);
    input.addEventListener("compositionend", search);
    root.querySelector("#bGalJob").addEventListener("change", event => {
      job = event.target.value;
      applyFilters();
    });
    root.querySelector("#bGalSort").addEventListener("change", event => {
      sort = event.target.value;
      sortRows();
      applyFilters();
    });
    root.querySelector("#bGalMine").addEventListener("change", event => {
      mineOnly = event.target.checked;
      applyFilters();
    });
    more.addEventListener("click", () => {
      const start = limit;
      limit += BATCH_SIZE;
      append(start);
    });

    return function update(items, loading, error) {
      status = loading ? "正在加载线上配装广场…" : error;
      if (loading) limit = BATCH_SIZE;
      if (items !== source) {
        source = items;
        rows = (items || []).map(item => ({
          item,
          search: foldText(`${item.n || ""} ${item.a || ""} ${item.m || ""} ${item.d || ""} ${jobLabels[item.j] || item.j}`, charMap),
        }));
        sortRows();
      }
      draw();
    };
  }

  return { html, bind };
}
