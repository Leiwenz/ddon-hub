import { esc, toast } from "./ui.js";
import { sections } from "./routes.js";
import { entryCategories } from "./entry-keys.js";

const ROUTE_LABELS = {
  home: "首页", hub: "服务器总览",
  ...Object.fromEntries(Object.entries(sections).map(([key, page]) => [key, page.title])),
};
const SERVER_LABELS = { revival: "DDON Revival", rising: "DDO Rising", legacy: "LegacyDDON" };
const PERIODS = [[0, "累计"], [1, "今日"], [7, "近 7 天"], [14, "近 14 天"]];

export function rankContent(stats, { days = 0, server = "", includeEntry = false } = {}) {
  const { content, today } = stats;
  let sources = [content?.total];
  if (days) {
    // Use calendar days in the Worker's UTC timezone, even on days without traffic.
    const start = Date.parse(today.date) - (days - 1) * 86400000;
    sources = Object.entries(content?.days || {})
      .filter(([date]) => Date.parse(date) >= start && date <= today.date)
      .map(([, pages]) => pages);
  }
  const counts = {};
  let total = 0;
  for (const pages of sources) {
    for (const [key, pv] of Object.entries(pages || {})) {
      const [scope, route] = key.includes("/") ? key.split("/") : ["", key];
      if (server && scope !== server) continue;
      if (!Object.hasOwn(includeEntry ? ROUTE_LABELS : sections, route)) continue;
      if (!Number.isSafeInteger(pv) || pv <= 0) continue;
      counts[route] = (counts[route] || 0) + pv;
      total += pv;
    }
  }
  const rows = Object.keys(ROUTE_LABELS)
    .filter(route => counts[route])
    .map(route => ({ route, pv: counts[route] }))
    .sort((a, b) => b.pv - a.pv);
  let rank = 0;
  for (const [index, row] of rows.entries()) {
    if (row.pv !== rows[index - 1]?.pv) rank = index + 1;
    row.rank = rank;
  }
  return { total, rows };
}

function entryResults({ rankings, since }) {
  const start = since ? `最早记录 ${esc(since.slice(0, 16).replace("T", " "))} UTC · ` : "";
  return `<div class="adminRankNote">${start}各类从启用时开始计数，沿用上方时间和服务器筛选。</div>
    <div class="adminEntryGrid">${Object.entries(entryCategories).map(([category, label]) => {
      const rows = rankings[category] || [];
      let rank = 0;
      return `<section class="adminEntryList">
        <h4>${label}<span>查看次数</span></h4>
        ${rows.length ? `<ol>${rows.map(({ id, name, job, views, detail, scope }, index) => {
          if (views !== rows[index - 1]?.views) rank = index + 1;
          const skill = category === "skills";
          const sameName = skill && rows.some(row => row.id !== id && row.job === job && row.name === name);
          const info = skill ? (sameName ? job + " · " + id.slice(id.indexOf(":") + 1) : job)
            : scope ? SERVER_LABELS[scope] : detail || id;
          const title = name !== id || skill ? name : (category === "enemies" ? "未命名怪物" : "未命名条目");
          return `<li${rank === 1 ? ' class="leader"' : ""}>
            <span class="adminEntryRank">${rank}</span>
            <span class="adminEntryName" title="${esc(skill ? id : title)}">${esc(title)} <small>${esc(info)}</small></span>
            <b>${Number(views).toLocaleString("zh-CN")}</b>
          </li>`;
        }).join("")}</ol>` : '<p class="adminRankEmpty">暂无查看记录</p>'}
      </section>`;
    }).join("")}</div>`;
}

function rankingResults(stats, filters) {
  const { total, rows } = rankContent(stats, filters);
  const since = stats.content?.since?.slice(0, 16).replace("T", " ");
  const format = n => n.toLocaleString("zh-CN");
  const note = since ? `自 ${esc(since)} UTC 起统计，按 UTC 自然日汇总` : "从功能上线后开始统计";
  return `<div class="adminRankNote">
      <span>共 <b>${format(total)}</b> 次浏览</span>
      <span>${note} · 仅计页面打开次数，数据为近似值</span>
    </div>
    ${rows.length ? `
      <table class="adminRankTable">
        <thead><tr><th>排名</th><th colspan="2">内容</th><th>浏览量</th><th>占比</th></tr></thead>
        <tbody>${rows.map(({ route, pv, rank }) => `
          <tr${rank === 1 ? ' class="leader"' : ""}>
            <td>${rank}</td>
            <th scope="row">${esc(ROUTE_LABELS[route])}</th>
            <td><div class="adminRankBar"><i style="width:${100 * pv / rows[0].pv}%"></i></div></td>
            <td>${format(pv)}</td>
            <td>${(100 * pv / total).toFixed(1)}%</td>
          </tr>`).join("")}</tbody>
      </table>` : `<p class="adminRankEmpty">当前范围暂无内容浏览记录</p>`}`;
}

export function renderAdminView(root, meta, signal) {
  let adminTimer = null;
  const filters = { days: 0, server: "", includeEntry: false };
  function clearAdminTimer() {
    clearInterval(adminTimer);
    adminTimer = null;
  }
  const KEY_STORE = "ddon.admin.key";
  let adminKey = "";
  try { adminKey = sessionStorage.getItem(KEY_STORE) || ""; } catch {}
  let loading = false;
  let errorMsg = "";
  let stats = null;
  let entryVersion = 0;
  let lastEntries = null;
  let leadersOnly = true;

  const paintAuth = () => {
    entryVersion++;
    lastEntries = null;
    clearAdminTimer();
    root.innerHTML = `
      <div class="wrap" style="max-width:460px;margin-top:42px">
        <div class="card adminCard">
          <h2 style="margin:0 0 8px;font-size:17px">🔒 站长统计面板</h2>
          <p class="cardSub" style="margin:0 0 12px">此页面仅站长凭 <code>ADMIN_KEY</code> 访问，普通访客看不到任何统计数据。</p>
          ${errorMsg ? `<div class="tag err" style="margin-bottom:10px">${esc(errorMsg)}</div>` : ""}
          <form id="adminAuthForm" style="display:flex;gap:8px;flex-wrap:wrap">
            <input type="password" class="searchInput" name="key" placeholder="输入 ADMIN_KEY 口令…" required style="flex:1;min-width:180px">
            <button type="submit" class="primary">验证进入</button>
          </form>
        </div>
      </div>`;
    root.querySelector("#adminAuthForm")?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const val = String(new FormData(ev.currentTarget).get("key") || "").trim();
      if (!val || loading) return;
      adminKey = val;
      try { sessionStorage.setItem(KEY_STORE, adminKey); } catch {}
      fetchStats();
    });
    root.querySelector('input[name="key"]')?.focus();
  };

  async function refreshEntries() {
    const host = root.querySelector("#adminEntryResults");
    if (!host || !adminKey || !stats?.entryRanking) return;
    const version = ++entryVersion;
    const expired = () => signal.aborted || !root.isConnected || version !== entryVersion;
    const query = new URLSearchParams({ entries: "1", server: filters.server, days: filters.days }).toString();
    host.innerHTML = lastEntries?.query === query ? lastEntries.html : '<p class="adminRankEmpty">正在读取条目排行…</p>';
    try {
      const res = await fetch("/api/admin/stats?" + query, {
        headers: { "x-admin-key": adminKey }, cache: "no-store", signal,
      });
      if (!res.ok) throw new Error("entry stats unavailable");
      const data = await res.json();
      if (expired()) return;
      const html = entryResults(data);
      lastEntries = { query, html };
      host.innerHTML = html;
    } catch {
      if (expired()) return;
      lastEntries = null;
      host.innerHTML = '<p class="adminRankEmpty">暂时无法读取条目排行，请稍后刷新。</p>';
    }
  }

  const paintDashboard = () => {
    const s = stats;
    const onlineEntries = Object.entries(s.onlineByRoute || {}).sort((a, b) => b[1] - a[1]);
    const days = s.recentDays || [];
    const maxPv = Math.max(1, ...days.map((d) => Number(d.pv || 0)));
    const gal = s.gallery || {};
    const topBuilds = gal.topBuilds || [];
    const jobLabels = meta.terms?.jobs || {};

    root.innerHTML = `
      <div class="wrap">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <div style="font-size:18px;font-weight:700">🔒 站长实时统计仪表盘</div>
          <span class="tag ok">每 15 秒自动刷新</span>
          <span class="spacer"></span>
          <span class="cardSub">${esc(new Date(s.generatedAt).toLocaleString("zh-CN", { hour12: false }))} 更新</span>
          <button type="button" id="adminRefreshBtn"${loading ? " disabled" : ""}>🔄 刷新</button>
          <button type="button" id="adminLogoutBtn">退出</button>
        </div>

        <div class="adminStatGrid">
          <div class="adminCard">
            <div class="cardSub">实时在线（近 5 分钟）</div>
            <div class="bigNum" style="color:var(--ok)">${Number(s.onlineNow || 0)}</div>
          </div>
          <div class="adminCard">
            <div class="cardSub">今日浏览量（PV）</div>
            <div class="bigNum">${Number(s.today?.pv || 0)}</div>
          </div>
          <div class="adminCard">
            <div class="cardSub">今日访客（UV 近似）</div>
            <div class="bigNum">${Number(s.today?.uv || 0)}</div>
          </div>
          <div class="adminCard">
            <div class="cardSub">累计总浏览（PV）</div>
            <div class="bigNum">${Number(s.totalPv || 0).toLocaleString()}</div>
          </div>
          <div class="adminCard">
            <div class="cardSub">广场配装总数 / 总查看</div>
            <div class="bigNum" style="font-size:24px">${Number(gal.totalBuilds || 0)} <span class="unit">/ 👁️ ${Number(gal.totalViews || 0)}</span></div>
          </div>
        </div>

        <section class="card adminCard adminRanking" aria-labelledby="adminRankTitle">
          <div class="adminRankHead">
            <h3 id="adminRankTitle">内容浏览排行</h3>
            <div role="group" aria-label="统计时间" class="adminPeriods">
              ${PERIODS.map(([days, label]) => `<button type="button" data-rank-days="${days}" aria-pressed="${days === filters.days}">${label}</button>`).join("")}
            </div>
            <select id="adminRankServer" aria-label="按服务器筛选">
              <option value="">全部服务器</option>
              ${Object.entries(SERVER_LABELS).map(([key, label]) => `<option value="${key}"${key === filters.server ? " selected" : ""}>${label}</option>`).join("")}
            </select>
            <label><input type="checkbox" id="adminRankEntry"${filters.includeEntry ? " checked" : ""}> 含首页和总览</label>
          </div>
          <div id="adminRankResults">${rankingResults(s, filters)}</div>
          <div class="adminRankHead adminEntryTitle">
            <h3>条目浏览排行 · 各类前 10</h3>
            <label><input type="checkbox" id="adminLeadersOnly"${leadersOnly ? " checked" : ""}> 只看第一名</label>
          </div>
          <div id="adminEntryResults" class="${leadersOnly ? "leadersOnly" : ""}">${s.entryRanking ? "" : '<p class="adminRankEmpty">条目统计尚未启用</p>'}</div>
        </section>

        <div class="card adminCard" style="margin-top:12px">
          <h3 style="margin:0 0 8px;font-size:14px">当前在线模块分布</h3>
          <div class="chipRow">
            ${onlineEntries.length
              ? onlineEntries.map(([r, n]) => `<span class="chip hl">${esc(ROUTE_LABELS[r] || r)} <b>${n}</b></span>`).join("")
              : `<span class="cardSub">当前暂无其他活跃访客</span>`}
          </div>
        </div>

        <div class="card adminCard" style="margin-top:12px">
          <h3 style="margin:0 0 8px;font-size:14px">近 14 天浏览趋势（UTC）</h3>
          <div class="adminDays">
            ${days.length
              ? days.map((d) => `
                <div class="adminDayRow">
                  <span class="adminDayDate">${esc(d.date)}</span>
                  <div class="adminDayBar"><i style="width:${Math.max(2, Math.round((Number(d.pv || 0) / maxPv) * 100))}%"></i></div>
                  <span class="adminDayNum">PV <b>${Number(d.pv || 0)}</b> · UV ${Number(d.uv || 0)}</span>
                </div>`).join("")
              : `<span class="cardSub">暂无历史记录</span>`}
          </div>
        </div>

        <div class="card adminCard" style="margin-top:12px">
          <h3 style="margin:0 0 8px;font-size:14px">配装广场汇总与浏览 Top 20</h3>
          <div class="chipRow" style="margin-bottom:10px">
            ${Object.keys(SERVER_LABELS).map((sk) => {
              const info = gal.byServer?.[sk] || { count: 0, views: 0 };
              return `<span class="tag">${esc(SERVER_LABELS[sk])}：${info.count} 套 / 👁️ ${info.views}</span>`;
            }).join("")}
          </div>
          <div class="builderSourceList" style="max-height:none">
            ${topBuilds.length
              ? topBuilds.map((b) => `
                <div class="builderSourceRow">
                  <span class="tag">${esc(SERVER_LABELS[b.s] || b.s)}</span>
                  <span class="tag">${esc(jobLabels[b.j] || b.j)}</span>
                  <a href="#/s/${esc(b.s)}/builder?pub=${esc(b.id)}"><b>${esc(b.n || b.id)}</b></a>
                  <span class="cardSub">作者：${esc(b.a || "匿名")} · IR.${Number(b.ir || 0)}</span>
                  <span class="spacer"></span>
                  <span class="tag accent">👁️ ${Number(b.v || 0)}</span>
                  <button type="button" data-admin-del-srv="${esc(b.s)}" data-admin-del-id="${esc(b.id)}" data-admin-del-name="${esc(b.n || b.id)}" style="padding:2px 8px;font-size:11.5px;color:var(--err)">🗑️ 下架</button>
                </div>`).join("")
              : `<span class="cardSub">广场暂无配装</span>`}
          </div>
        </div>
      </div>`;

    refreshEntries();
    root.querySelector("#adminLeadersOnly")?.addEventListener("change", event => {
      leadersOnly = event.target.checked;
      root.querySelector("#adminEntryResults").classList.toggle("leadersOnly", leadersOnly);
    });
    const updateRanking = () => {
      root.querySelector("#adminRankResults").innerHTML = rankingResults(s, filters);
    };
    const periods = root.querySelectorAll("[data-rank-days]");
    periods.forEach(btn => btn.addEventListener("click", () => {
      if (filters.days === Number(btn.dataset.rankDays)) return;
      filters.days = Number(btn.dataset.rankDays);
      periods.forEach(b => b.setAttribute("aria-pressed", String(btn === b)));
      updateRanking();
      refreshEntries();
    }));
    root.querySelector("#adminRankServer")?.addEventListener("change", ev => {
      filters.server = ev.target.value;
      updateRanking();
      refreshEntries();
    });
    root.querySelector("#adminRankEntry")?.addEventListener("change", ev => {
      filters.includeEntry = ev.target.checked;
      updateRanking();
    });
    root.querySelector("#adminRefreshBtn")?.addEventListener("click", () => fetchStats());
    root.querySelector("#adminLogoutBtn")?.addEventListener("click", () => {
      requestVersion++;
      loading = false;
      adminKey = "";
      try { sessionStorage.removeItem(KEY_STORE); } catch {}
      errorMsg = "";
      paintAuth();
    });
    root.querySelectorAll("[data-admin-del-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const srv = btn.dataset.adminDelSrv;
        const id = btn.dataset.adminDelId;
        const name = btn.dataset.adminDelName;
        if (!window.confirm(`确定以站长权限下架「${name}」(${srv}/${id})？`)) return;
        const version = requestVersion;
        btn.disabled = true;
        try {
          const res = await fetch(`/api/gallery/${encodeURIComponent(srv)}/${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: { "x-build-token": adminKey },
          });
          if (signal.aborted || !adminKey) return;
          if (res.ok) {
            toast(`已下架「${name}」`);
            fetchStats();
          } else {
            toast(`下架失败（HTTP ${res.status}）`, true);
          }
        } catch {
          if (!signal.aborted && version === requestVersion) toast("网络错误，下架结果未知，请刷新确认", true);
        } finally {
          btn.disabled = false;
        }
      });
    });
  };

  let requestVersion = 0;

  async function fetchStats() {
    if (loading || !root.isConnected || signal.aborted) return;
    if (!adminKey) { paintAuth(); return; }
    const version = ++requestVersion;
    const expired = () => signal.aborted || !root.isConnected || version !== requestVersion;
    loading = true;
    const refresh = root.querySelector("#adminRefreshBtn");
    if (refresh) refresh.disabled = true;
    errorMsg = "";
    try {
      const res = await fetch("/api/admin/stats", {
        headers: { "x-admin-key": adminKey },
        cache: "no-store",
        signal,
      });
      if (expired()) return;
      if (res.status === 403 || res.status === 401) {
        errorMsg = "口令错误或无权限（HTTP 403）";
        adminKey = "";
        try { sessionStorage.removeItem(KEY_STORE); } catch {}
        paintAuth();
        return;
      }
      if (!res.ok) {
        errorMsg = `获取统计失败（HTTP ${res.status}）`;
        paintAuth();
        return;
      }
      const data = await res.json();
      if (expired()) return;
      stats = data;
      loading = false;
      paintDashboard();
      if (!adminTimer) {
        adminTimer = setInterval(() => {
          if (!document.hidden) fetchStats();
        }, 15000);
      }
    } catch (err) {
      if (expired()) return;
      errorMsg = `网络错误：${err?.message || err}`;
      paintAuth();
    } finally {
      if (!expired()) {
        loading = false;
        if (refresh) refresh.disabled = false;
      }
    }
  }

  signal.addEventListener("abort", clearAdminTimer, { once: true });
  fetchStats();
}
