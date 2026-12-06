import {
  buildHash,
  equipmentDisplay,
  equipmentHash,
  equipmentSearchText,
  esc,
  foldText,
  itemDisplay,
  loadCraft,
  loadEquipment,
  loadQuests,
  loadServerPack,
  monsterDisplayName,
} from "./store.js";
import { questHash, questSearchText } from "./quests-view.js";

const SERVER_ORDER = ["revival", "rising", "legacy"];

export async function renderHub(root, meta, serverKey, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft] = await Promise.all([loadServerPack(serverKey), loadCraft()]);
  if (!root.isConnected) return;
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
      id: "weapons",
      icon: "⚔️",
      title: "武器图鉴",
      badge: `${meta.phase2Counts?.weapons || 0} 款武器`,
      desc: "按职业、类别与 IR 查询主副武器，比较星级属性并查阅本服获取来源。",
      foot: "查看武器 →",
      route: `/s/${serverKey}/weapons`,
    },
    {
      id: "armors",
      icon: "🛡️",
      title: "防具与首饰",
      badge: `${meta.phase2Counts?.armors || 0} 款防具`,
      desc: "浏览防具、披风、首饰和时装，比较物防、魔防、耐性与纹章槽。",
      foot: "查看防具与首饰 →",
      route: `/s/${serverKey}/armors`,
    },
    {
      id: "quests",
      icon: "📜",
      title: "任务图鉴",
      badge: `${meta.phase2Counts?.quests || 0} 个任务`,
      desc: "查阅主线、世界和个人任务的接取地点、前后置任务与各等级奖励。",
      foot: "查看任务 →",
      route: `/s/${serverKey}/quests`,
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
        <input class="searchInput" id="hubQuickSearch" aria-label="跨模块快搜" placeholder="跨模块快搜：怪物、素材、武器、防具或任务">
      </div>
      <div id="hubSearchResults"></div>

      <h2>资料图鉴 · 怪物 / 地点 / 物品</h2>
      <div class="moduleGrid">
        ${modules
          .map(
            (m) => `
          <a class="moduleCard" href="${esc(buildHash(m.route))}">
            <div class="moduleTitle">
              <span class="moduleIcon">${m.icon}</span>
              <span>${esc(m.title)}</span>
              <span class="spacer"></span>
              <span class="tag accent">${esc(m.badge)}</span>
            </div>
            <div class="moduleDesc">${esc(m.desc)}</div>
            <div class="moduleFoot">${esc(m.foot)}</div>
          </a>`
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

  // Keep the large catalogue requests off the initial Hub load.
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
  const placeIdx = Object.entries(meta.stages).map(([stage, { zh, ja, en }]) => ({
    label: `📍 ${zh || ja || en || stage}`, href: buildHash(`/s/${serverKey}/map`, { stage }),
    hay: foldText([stage, zh, ja, en].join(" "), meta.charMap),
  }));
  const jobIdx = Object.entries(meta.terms?.jobs || {}).map(([job, zh]) => ({
    label: `📖 ${zh}`, href: buildHash(`/s/${serverKey}/skills`, { job }),
    hay: foldText(`${zh} ${job.replace(/_/g, " ")}`, meta.charMap),
  }));

  const searchInput = root.querySelector("#hubQuickSearch");
  const resultsHost = root.querySelector("#hubSearchResults");
  let phase2Index;
  let searchVersion = 0;
  searchInput.addEventListener("input", async () => {
    const version = ++searchVersion;
    const q = foldText(searchInput.value.trim(), meta.charMap);
    if (!q) {
      resultsHost.innerHTML = "";
      return;
    }
    const eHits = enemyIdx.filter((e) => e.hay.includes(q))
      .sort((a, b) => Number(b.mid.toLowerCase() === q) - Number(a.mid.toLowerCase() === q)).slice(0, 8);
    const iHits = itemIdx.filter((i) => i.hay.includes(q))
      .sort((a, b) => Number(b.iid === q) - Number(a.iid === q)).slice(0, 12);
    const basicHits = [
      ...jobIdx.filter((job) => job.hay.includes(q)),
      ...placeIdx.filter((place) => place.hay.includes(q)).slice(0, 6),
      ...eHits.map((e) => ({ label: `👹 ${e.label}`, href: buildHash(`/s/${serverKey}/enemies`, { q: e.label, open: e.mid }) })),
      ...iHits.map((i) => ({ label: `🧪 ${i.label}`, href: buildHash(`/s/${serverKey}/materials`, { q: i.label, open: i.iid }) })),
    ];
    const draw = (hits, status) => {
      resultsHost.innerHTML = `<div class="card" aria-live="polite">
        ${status ? `<div class="cardSub">${esc(status)}</div>` : ""}
        <div class="chipRow">${hits.map(({ href, label }) => `<a class="chip" href="${esc(href)}">${esc(label)}</a>`).join("")}</div>
      </div>`;
    };
    if (!phase2Index) {
      draw(basicHits, "正在搜索装备和任务…");
      phase2Index = Promise.all([loadEquipment(), loadQuests()]).then(([equipment, quests]) => {
        const gear = equipment.items.map((item) => ({
          item, label: `${item.kind === "weapon" ? "⚔️" : "🛡️"} ${equipmentDisplay(meta, item).label}`,
          ids: new Set([item.id, ...item.tiers.map((tier) => tier.id)]), hay: equipmentSearchText(meta, item),
        }));
        return [
          gear.filter(({ item }) => item.kind === "weapon"),
          gear.filter(({ item }) => item.kind === "armor"),
          quests.quests.map((quest) => ({
            label: `📜 ${quest.nameZh || quest.name} · ${quest.groupLabel}`, href: questHash(serverKey, quest),
            ids: new Set([quest.id]), hay: questSearchText(meta, craft, quest),
          })),
        ];
      }).catch((error) => {
        phase2Index = null;
        throw error;
      });
    }
    try {
      const index = await phase2Index;
      if (version !== searchVersion || !root.isConnected) return;
      const catalogueHits = index.flatMap((group) => group.filter(({ hay }) => hay.includes(q))
        .sort((a, b) => Number(b.ids.has(q)) - Number(a.ids.has(q))).slice(0, 8)
        .map(({ item, href, ids, label }) => ({
          label, href: item ? equipmentHash(serverKey, item, ids.has(q) ? q : item.id) : href,
        })));
      const hits = [...basicHits, ...catalogueHits];
      draw(hits, hits.length ? "" : `在 ${srvInfo.label} 中没有找到匹配结果。`);
    } catch {
      if (version === searchVersion && root.isConnected) draw(basicHits, "装备或任务数据加载失败，继续输入可重试。");
    }
  });
}
