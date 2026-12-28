import { renderHome } from "./home.js";
import { resolveRoute, sections } from "./routes.js";
import { esc, toast } from "./ui.js";

const loadMeta = () => import("./store.js").then(m => m.loadMeta());

const GITHUB_REPO_URL = "https://github.com/Leiwenz/ddon-hub";
const QQ_GROUP = "671957073";

const appEl = document.getElementById("app");
let activeMetricRoute = "home";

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

function sendMetricPing(route, isNav, server, entry) {
  if (!route || route === "admin") return;
  const sid = getVisitorSid();
  if (!sid) return;
  const body = JSON.stringify({ sid, route, isNav: Boolean(isNav), server, entry });
  fetch("/api/metrics/ping", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}

function navigate(hash) {
  if (location.hash === hash) {
    renderRoute();
  } else {
    location.hash = hash;
  }
}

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
        ${section && sections[section] ? `<span>/</span><span style="color:var(--fg)">${esc(sections[section].title)}</span>` : ""}
      </div>
      <div class="spacer"></div>
      ${
        srv
          ? `<div class="pills" style="margin:0">
              <a class="pill ${!section ? "on" : ""}" href="#/s/${esc(serverKey)}">总览</a>
              ${Object.entries(sections).map(([key, page]) =>
                `<a class="pill ${section === key ? "on" : ""}" data-section="${key}" href="#/s/${esc(serverKey)}/${key}">${esc(page.label)}</a>`
              ).join("")}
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

// The generated page contains only the small home snapshot. Older index files
// can still boot from meta.json during a deployment.
const homeData = document.getElementById("home-data")?.textContent;
const homeMeta = homeData ? JSON.parse(homeData) : null;
let routeController;

async function renderRoute() {
  routeController?.abort();
  routeController = new AbortController();
  const { signal } = routeController;
  try {
    const snapshot = homeMeta || await loadMeta();
    if (signal.aborted) return;
    const { name, serverKey, section, query, redirect } = resolveRoute(location.hash, snapshot.servers);
    if (redirect) history.replaceState(null, "", `#/s/${serverKey}`);
    activeMetricRoute = name;
    sendMetricPing(name, true, serverKey);

    document.body.classList.toggle("mapRoute", name === "map");
    const footer = name === "map" || name === "admin" ? "" : renderSiteFooter();
    appEl.innerHTML = `${renderTopbar(snapshot, serverKey, section)}<div id="viewRoot"><div class="loadingShell">正在加载模块数据…</div></div>${footer}`;
    const root = document.getElementById("viewRoot");
    if (name === "home") {
      renderHome(root, snapshot, navigate);
      return;
    }
    if (name === "admin") {
      const { renderAdminView } = await import("./admin-view.js");
      if (!signal.aborted) renderAdminView(root, snapshot, signal);
      return;
    }
    const loadView = section ? sections[section].load() : import("./hub.js").then(m => m.renderHub);
    const [render, meta] = await Promise.all([loadView, loadMeta()]);
    if (signal.aborted) return;
    if (!section) await render(root, meta, serverKey, navigate);
    else await render(root, meta, serverKey, query, navigate, signal, entry => {
      if (!signal.aborted && root.isConnected) sendMetricPing(name, false, serverKey, entry);
    });
  } catch (err) {
    if (signal.aborted) return;
    routeController.abort();
    document.body.classList.remove("mapRoute");
    console.error(err);
    toast(`加载失败：${err?.message || err}`, true);
    appEl.innerHTML = `<div class="wrap"><div class="card"><div class="tag err">页面加载出错</div>
      <p>${esc(err?.message || String(err))}</p><button type="button" id="retryRoute">重试</button>
      <a class="pill" href="#/">返回首页</a></div></div>`;
    appEl.querySelector("#retryRoute").addEventListener("click", renderRoute);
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
