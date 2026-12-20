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
              <button type="button" class="qqCopyBtn" data-copy-qq title="点击复制玩家交流 QQ 群号">💬 QQ群 ${QQ_GROUP}</button>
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
      <button type="button" class="qqCopyBtn" data-copy-qq title="点击复制 QQ 群号进群交流">💬 DDON 玩家交流 QQ 群：${QQ_GROUP}（点击复制）</button>
      <span class="spacer"></span>
      <span>非官方粉丝资料站 · 仅供学习交流，汉化与技能表版权归原作者</span>
    </footer>
  `;
}

async function renderRoute() {
  const version = ++routeVersion;
  try {
    destroyActiveMap();
    if (!cachedMeta) {
      cachedMeta = await loadMeta();
    }
    if (version !== routeVersion) return;
    const meta = cachedMeta;
    const { parts, query } = parseHash();

    let serverKey = null;
    let section = null;
    if (parts[0] === "s" && Object.hasOwn(meta.servers, parts[1])) {
      serverKey = parts[1];
      section = parts[2] || null;
    }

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
    toast(`已复制 QQ 群号 ${QQ_GROUP}，欢迎进群交流！`);
  } catch {
    window.prompt("复制以下 DDON 玩家交流 QQ 群号：", QQ_GROUP);
  }
});
window.addEventListener("hashchange", renderRoute);
renderRoute();
