import { esc, toast } from "./ui.js";
import { sections } from "./routes.js";

const ROUTE_LABELS = {
  home: "首页", hub: "服务器总览",
  ...Object.fromEntries(Object.entries(sections).map(([key, page]) => [key, page.title])),
};

export function renderAdminView(root, meta, signal) {
  let adminTimer = null;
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

  const paintAuth = () => {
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

  const paintDashboard = () => {
    const s = stats;
    const onlineEntries = Object.entries(s.onlineByRoute || {}).sort((a, b) => b[1] - a[1]);
    const days = s.recentDays || [];
    const maxPv = Math.max(1, ...days.map((d) => Number(d.pv || 0)));
    const gal = s.gallery || {};
    const topBuilds = gal.topBuilds || [];
    const srvLabels = { revival: "DDON Revival", rising: "DDO Rising", legacy: "LegacyDDON" };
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
            ${["revival", "rising", "legacy"].map((sk) => {
              const info = gal.byServer?.[sk] || { count: 0, views: 0 };
              return `<span class="tag">${esc(srvLabels[sk])}：${info.count} 套 / 👁️ ${info.views}</span>`;
            }).join("")}
          </div>
          <div class="builderSourceList" style="max-height:none">
            ${topBuilds.length
              ? topBuilds.map((b) => `
                <div class="builderSourceRow">
                  <span class="tag">${esc(srvLabels[b.s] || b.s)}</span>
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
