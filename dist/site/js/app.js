import { renderCraftView } from "./craft-view.js";
import { renderArmorsView } from "./armors-view.js";
import { renderBuilderView } from "./builder-view.js";
import { renderEnemiesView } from "./enemies-view.js";
import { renderHome } from "./home.js";
import { renderHub } from "./hub.js";
import { destroyActiveMap, renderMapView } from "./map-view.js";
import { renderMaterialsView } from "./materials-view.js";
import { renderSkillsView } from "./skills-view.js";
import { renderQuestsView } from "./quests-view.js";
import { renderWeaponsView } from "./weapons-view.js";
import { esc, loadMeta, toast } from "./store.js";

const GITHUB_REPO_URL = "https://github.com/Leiwenz/ddon-hub";
const QQ_GROUP = "671957073";

const appEl = document.getElementById("app");
let cachedMeta = null;
let routeVersion = 0;
let activeMetricRoute = "home";
let adminTimer = null;

function clearAdminTimer() {
  if (adminTimer) {
    clearInterval(adminTimer);
    adminTimer = null;
  }
}

function getVisitorSid() {
  try {
    let sid = sessionStorage.getItem("ddon.sid");
    if (!sid || !/^[A-Za-z0-9_-]{8,32}$/.test(sid)) {
      const bytes = new Uint8Array(9);
      crypto.getRandomValues(bytes);
      sid = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      sessionStorage.setItem("ddon.sid", sid);
    }
    return sid;
  } catch {
    return "";
  }
}

function sendMetricPing(route, isNav) {
  if (!route || route === "admin") return;
  const sid = getVisitorSid();
  if (!sid) return;
  const body = JSON.stringify({ sid, route, isNav: Boolean(isNav) });
  fetch("/api/metrics/ping", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}

const ROUTE_LABELS = {
  home: "首页", hub: "服务器总览", map: "互动地图", enemies: "敌人图鉴",
  materials: "素材与物品", craft: "合成强化", skills: "职业技能",
  weapons: "武器图鉴", armors: "防具与首饰", quests: "任务图鉴", builder: "配装器",
};

function renderAdminView(root, meta) {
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
      if (!val) return;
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
        const res = await fetch(`/api/gallery/${encodeURIComponent(srv)}/${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: { "x-build-token": adminKey },
        });
        if (res.ok) {
          toast(`已下架「${name}」`);
          fetchStats();
        } else {
          toast(`下架失败（HTTP ${res.status}）`, true);
        }
      });
    });
  };

  async function fetchStats() {
    if (!adminKey) { paintAuth(); return; }
    loading = true;
    errorMsg = "";
    try {
      const res = await fetch("/api/admin/stats", {
        headers: { "x-admin-key": adminKey },
        cache: "no-store",
      });
      if (!root.isConnected) return;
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
      stats = await res.json();
      loading = false;
      paintDashboard();
      if (!adminTimer) {
        adminTimer = setInterval(() => {
          if (root.isConnected && !document.hidden) fetchStats();
        }, 15000);
      }
    } catch (err) {
      if (!root.isConnected) return;
      errorMsg = `网络错误：${err?.message || err}`;
      paintAuth();
    } finally {
      loading = false;
    }
  }

  fetchStats();
}

function parseHash() {
  const raw = location.hash || "#/";
  const stripped = raw.startsWith("#") ? raw.slice(1) : raw;
  const qIdx = stripped.indexOf("?");
  const routePath = (qIdx >= 0 ? stripped.slice(0, qIdx) : stripped) || "/";
  const query = new URLSearchParams(qIdx >= 0 ? stripped.slice(qIdx + 1) : "");
  const parts = routePath.split("/").filter(Boolean);
  return { parts, query };
}

function navigate(hash) {
  if (location.hash === hash) {
    renderRoute();
  } else {
    location.hash = hash;
  }
}

const SECTION_NAMES = {
  map: "互动地图",
  enemies: "敌人图鉴",
  materials: "素材与物品",
  craft: "合成与强化",
  skills: "职业技能表",
  weapons: "武器图鉴",
  armors: "防具与首饰",
  quests: "任务图鉴",
  builder: "角色配装器",
};

function renderTopbar(meta, serverKey, section) {
  const srv = serverKey ? meta.servers?.[serverKey] : null;
  return `
    <div class="topbar">
      <a class="brand" href="#/">
        <img class="crest" src="./assets/crest.png" alt="">
        <span>DDON 资料站</span>
      </a>
      <div class="crumbs">
        ${srv ? `<span>/</span><a href="#/s/${esc(serverKey)}">${esc(srv.label)}</a>` : ""}
        ${section && SECTION_NAMES[section] ? `<span>/</span><span style="color:var(--fg)">${esc(SECTION_NAMES[section])}</span>` : ""}
      </div>
      <div class="spacer"></div>
      ${
        srv
          ? `<div class="pills" style="margin:0">
              <a class="pill ${!section ? "on" : ""}" href="#/s/${esc(serverKey)}">总览</a>
              <a class="pill ${section === "map" ? "on" : ""}" href="#/s/${esc(serverKey)}/map">地图</a>
              <a class="pill ${section === "enemies" ? "on" : ""}" href="#/s/${esc(serverKey)}/enemies">敌人</a>
              <a class="pill ${section === "materials" ? "on" : ""}" href="#/s/${esc(serverKey)}/materials">素材</a>
              <a class="pill ${section === "craft" ? "on" : ""}" href="#/s/${esc(serverKey)}/craft">合成强化</a>
              <a class="pill ${section === "skills" ? "on" : ""}" href="#/s/${esc(serverKey)}/skills">技能</a>
              <a class="pill ${section === "weapons" ? "on" : ""}" href="#/s/${esc(serverKey)}/weapons">武器</a>
              <a class="pill ${section === "armors" ? "on" : ""}" href="#/s/${esc(serverKey)}/armors">防具</a>
              <a class="pill ${section === "quests" ? "on" : ""}" href="#/s/${esc(serverKey)}/quests">任务</a>
              <a class="pill ${section === "builder" ? "on" : ""}" href="#/s/${esc(serverKey)}/builder">配装器</a>
            </div>`
          : `<div class="pills" style="margin:0;align-items:center">
              <button type="button" class="qqCopyBtn" data-copy-qq title="点击复制群号">Q群：${QQ_GROUP}</button>
              <a class="pill" href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">GitHub ↗</a>
              <span class="tag">三服自动同步 · 网页版</span>
            </div>`
      }
    </div>
  `;
}

function renderSiteFooter() {
  return `
    <footer class="siteFooter">
      <span>开源出处：<a href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">GitHub · Leiwenz/ddon-hub ↗</a></span>
      <button type="button" class="qqCopyBtn" data-copy-qq title="点击复制群号">Q群：${QQ_GROUP}</button>
      <span class="spacer"></span>
      <span>非官方粉丝资料站 · 仅供学习交流，汉化与技能表版权归原作者</span>
    </footer>
  `;
}

async function renderRoute() {
  const version = ++routeVersion;
  try {
    destroyActiveMap();
    clearAdminTimer();
    if (!cachedMeta) {
      cachedMeta = await loadMeta();
    }
    if (version !== routeVersion) return;
    const meta = cachedMeta;
    const { parts, query } = parseHash();

    if (parts[0] === "admin") {
      activeMetricRoute = "admin";
      document.body.classList.remove("mapRoute");
      appEl.innerHTML = `${renderTopbar(meta, null, null)}<div id="viewRoot"></div>`;
      renderAdminView(document.getElementById("viewRoot"), meta);
      return;
    }

    let serverKey = null;
    let section = null;
    if (parts[0] === "s" && Object.hasOwn(meta.servers, parts[1])) {
      serverKey = parts[1];
      section = parts[2] || null;
    }

    activeMetricRoute = !serverKey ? "home" : (section || "hub");
    sendMetricPing(activeMetricRoute, true);

    document.body.classList.toggle("mapRoute", section === "map");
    appEl.innerHTML = `${renderTopbar(meta, serverKey, section)}<div id="viewRoot"><div class="loadingShell">正在加载模块数据…</div></div>${section === "map" ? "" : renderSiteFooter()}`;
    const viewRoot = document.getElementById("viewRoot");

    if (!serverKey) {
      renderHome(viewRoot, meta, navigate);
      return;
    }
    if (!section) {
      await renderHub(viewRoot, meta, serverKey, navigate);
      return;
    }
    if (section === "map") {
      await renderMapView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    if (section === "enemies") {
      await renderEnemiesView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    if (section === "materials") {
      await renderMaterialsView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    if (section === "craft") {
      await renderCraftView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    if (section === "skills") {
      await renderSkillsView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    if (section === "builder") {
      await renderBuilderView(viewRoot, meta, serverKey, query, navigate);
      return;
    }
    const catalogue = { weapons: renderWeaponsView, armors: renderArmorsView, quests: renderQuestsView };
    if (Object.hasOwn(catalogue, section)) {
      await catalogue[section](viewRoot, meta, serverKey, query);
      return;
    }
    navigate(`#/s/${serverKey}`);
  } catch (err) {
    if (version !== routeVersion) return;
    console.error(err);
    toast(`加载失败：${err?.message || err}`, true);
    appEl.innerHTML = `<div class="wrap"><div class="card"><div class="tag err">页面加载出错</div><p>${esc(err?.message || String(err))}</p><a class="pill" href="#/">返回首页</a></div></div>`;
  }
}

function bindWidthGrip(grip, direction) {
  const style = document.documentElement.style;
  let drag = null;
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const wrap = appEl.querySelector(".wrap");
    if (!wrap) return;
    drag = { x: event.clientX, width: wrap.getBoundingClientRect().width };
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const width = drag.width + (event.clientX - drag.x) * direction * 2;
    style.setProperty("--content-width", `${Math.round(Math.max(760, Math.min(innerWidth - 24, width)))}px`);
  });
  grip.addEventListener("lostpointercapture", () => { drag = null; });
  grip.addEventListener("dblclick", () => style.removeProperty("--content-width"));
}

bindWidthGrip(document.getElementById("widthGripL"), -1);
bindWidthGrip(document.getElementById("widthGripR"), 1);
document.addEventListener("click", async (ev) => {
  if (!ev.target.closest("[data-copy-qq]")) return;
  try {
    await navigator.clipboard.writeText(QQ_GROUP);
    toast(`已复制 Q群：${QQ_GROUP}`);
  } catch {
    window.prompt("复制群号：", QQ_GROUP);
  }
});
window.addEventListener("hashchange", renderRoute);
setInterval(() => {
  if (!document.hidden && activeMetricRoute !== "admin") sendMetricPing(activeMetricRoute, false);
}, 120000);
renderRoute();
