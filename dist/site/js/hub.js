import {
  buildHash,
  esc,
  foldText,
  itemDisplay,
  loadCraft,
  loadServerPack,
  monsterDisplayName,
} from "./store.js";

const SERVER_ORDER = ["revival", "rising", "legacy"];

export async function renderHub(root, meta, serverKey, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft] = await Promise.all([loadServerPack(serverKey), loadCraft()]);
  const srcStats = pack.itemSources?.stats || {};
  const variants = srvInfo.variants ? Object.entries(srvInfo.variants) : [];
  const totalSpots = variants.length
    ? variants.reduce((s, [, v]) => s + (v.stats?.spots || 0), 0)
    : srvInfo.stats?.spots || 0;

  const craftCount =
    serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0
      ? craft.legacyCraft.length
      : craft.craft?.length || 0;

  const modules = [
    {
      id: "map",
      icon: "🗺️",
      title: "互动地图",
      badge: `${srvInfo.stats?.locations || 0} 地点`,
      desc: "基于本服数据渲染 Leaflet 高清地图，悬停实时查看 (X, Y) 网格坐标，支持按敌人、等级区间、采集点与时间筛选定位。",
      foot: "打开交互式地图 →",
      route: `/s/${serverKey}/map`,
    },
    {
      id: "enemies",
      icon: "👹",
      title: "敌人图鉴",
      badge: `${srvInfo.stats?.monsters || 0} 种怪物`,
      desc: "按频道玩法与等级段严格区分怪物分布与掉落表，点击任意刷新点即可直接跳转到互动地图高亮定位。",
      foot: "查看敌人与掉落 →",
      route: `/s/${serverKey}/enemies`,
    },
    {
      id: "materials",
      icon: "🧪",
      title: "素材与物品",
      badge: `${srcStats.items || 0} 种来源`,
      desc: "整合本服独立掉落、采集、商店 NPC、特殊兑换与制作强化来源；点击掉落怪或采集点直接跳转地图定位。",
      foot: "检索素材来源 →",
      route: `/s/${serverKey}/materials`,
    },
    {
      id: "craft",
      icon: "⚒️",
      title: "合成与强化",
      badge: serverKey === "legacy" ? `${craftCount} 原生配方` : `${craftCount} 配方`,
      desc:
        serverKey === "legacy"
          ? "使用 LegacyDDON 原生合成配方，按 28 个中文装备与道具分类筛选，强化链以 Revival 数据作参考。"
          : "按 28 个中文分类浏览合成配方与材料消耗，以及 ★～★★★★ 完整星级强化路线。",
      foot: "浏览配方与强化 →",
      route: `/s/${serverKey}/craft`,
    },
    {
      id: "skills",
      icon: "⚡",
      title: "职业技能表",
      badge: "11 职业 · 275 详表",
      desc: "查询全职业技能倍率、技时间、DPS 性能与详表参数，支持本地自定义备注与 JSON 导入导出。",
      foot: "查阅职业技能 →",
      route: `/s/${serverKey}/skills`,
    },
    {
      id: "gear-upcoming",
      icon: "🛡️",
      title: "武器 / 防具 / 任务图鉴",
      badge: "Phase 2 规划中",
      desc: "将在第二期补全：全职业武器与防具 IR/物攻魔攻属性表、游戏图标、以及各季任务线与奖励详情跳转。",
      foot: "Phase 1 已先打通地图与图鉴核心闭环",
      disabled: true,
    },
  ];

  root.innerHTML = `
    <div class="wrap">
      <div class="card">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div>
            <div style="font-size:18px;font-weight:700">${esc(srvInfo.label)} · 资料中心</div>
            <div class="cardSub">数据源：${esc(srvInfo.declaredIn || "")} · 同步于 ${esc(meta.capturedAt || "")}</div>
          </div>
          <div class="spacer"></div>
          <div class="pills" style="margin:0">
            ${SERVER_ORDER.map((sk) => {
              const s = meta.servers?.[sk];
              if (!s) return "";
              return `<button type="button" class="pill ${sk === serverKey ? "on" : ""}" data-switch-server="${esc(sk)}">${esc(s.label)}</button>`;
            }).join("")}
          </div>
        </div>
        ${
          variants.length > 0
            ? `<div class="chipRow" style="margin-top:10px">
                <span class="tag">包含玩法/频道（总刷新点 ${totalSpots}）：</span>
                ${variants
                  .map(
                    ([vk, vd]) =>
                      `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/map`, { variant: vk }))}">${esc(vd.label)} <b>${vd.stats?.spots || 0}</b></a>`
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>

      <div class="searchRow" style="margin-top:14px">
        <input class="searchInput" id="hubQuickSearch" placeholder="跨模块快搜当前服：输入怪物或素材关键词（支持简体 / 繁体 / 日文 / 英文 / 0x…）">
      </div>
      <div id="hubSearchResults"></div>

      <h2>资料图鉴 · 怪物 / 地点 / 物品</h2>
      <div class="moduleGrid">
        ${modules
          .map(
            (m) => `
          <div class="moduleCard ${m.disabled ? "disabled" : ""}" ${m.route ? `data-nav="${esc(m.route)}"` : ""}>
            <div class="moduleTitle">
              <span class="moduleIcon">${m.icon}</span>
              <span>${esc(m.title)}</span>
              <span class="spacer"></span>
              <span class="tag ${m.disabled ? "warn" : "accent"}">${esc(m.badge)}</span>
            </div>
            <div class="moduleDesc">${esc(m.desc)}</div>
            <div class="moduleFoot">${esc(m.foot)}</div>
          </div>`
          )
          .join("")}
      </div>
    </div>
  `;

  root.querySelectorAll("[data-switch-server]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigate(`#/s/${btn.getAttribute("data-switch-server")}`);
    });
  });

  root.querySelectorAll(".moduleCard[data-nav]").forEach((card) => {
    card.addEventListener("click", () => {
      navigate(`#${card.getAttribute("data-nav")}`);
    });
  });

  // Quick cross-module search index (enemies + items)
  const monIds = new Set();
  const vList = pack.server.variants
    ? Object.values(pack.server.variants)
    : [{ spots: pack.server?.spots || [] }];
  for (const vd of vList) {
    for (const sp of vd.spots || []) monIds.add(sp[0]);
  }
  const enemyIdx = [...monIds].map((mid) => {
    const d = monsterDisplayName(meta, mid);
    return {
      mid,
      label: d.label,
      sub: d.sub,
      hay: foldText(`${mid} ${d.zh} ${d.ja} ${d.en}`, meta.charMap),
    };
  });

  const itemIds = Object.keys(pack.itemSources?.items || {});
  const itemIdx = itemIds.map((iid) => {
    const it = itemDisplay(meta, craft, iid);
    return {
      iid,
      label: it.label,
      sub: it.jaLabel,
      hay: foldText(`${iid} ${it.zh} ${it.ja} ${it.en}`, meta.charMap),
    };
  });

  const searchInput = root.querySelector("#hubQuickSearch");
  const resultsHost = root.querySelector("#hubSearchResults");
  searchInput?.addEventListener("input", () => {
    const q = foldText(searchInput.value.trim(), meta.charMap);
    if (!q) {
      resultsHost.innerHTML = "";
      return;
    }
    const eHits = enemyIdx.filter((e) => e.hay.includes(q)).slice(0, 8);
    const iHits = itemIdx.filter((i) => i.hay.includes(q)).slice(0, 12);
    if (eHits.length === 0 && iHits.length === 0) {
      resultsHost.innerHTML = `<div class="card"><div class="cardSub">在 ${esc(srvInfo.label)} 中没有找到匹配的怪物或物品。</div></div>`;
      return;
    }
    resultsHost.innerHTML = `
      <div class="card">
        <div class="cardSub">快速直达（怪物命中 ${eHits.length} 项 · 物品命中 ${iHits.length} 项）</div>
        <div class="chipRow">
          ${eHits
            .map(
              (e) =>
                `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/enemies`, { q: e.label, open: e.mid }))}">👹 ${esc(e.label)}</a>`
            )
            .join("")}
          ${iHits
            .map(
              (i) =>
                `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/materials`, { q: i.label, open: i.iid }))}">🧪 ${esc(i.label)}</a>`
            )
            .join("")}
        </div>
      </div>
    `;
  });
}
