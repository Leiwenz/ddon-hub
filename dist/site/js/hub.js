import { CRAFT_WEAPON_MAP, recipeSource } from "./recipes.js";
import {
  buildHash,
  channelHref,
  dropTableKeys,
  equipmentDisplay,
  equipmentHash,
  equipmentSearchText,
  esc,
  foldText,
  hasMapPins,
  itemDisplay,
  isMapBlockAvailable,
  loadCraft,
  loadEquipment,
  loadMapMeta,
  loadQuests,
  loadServerPack,
  monsterDisplayName,
  snapshotIndex,
  stageDisplayName,
  VOID_GUIDE,
} from "./store.js";

const SERVER_ORDER = ["revival", "rising", "legacy"];

const channels = {
  revival: [
    {
      vkey: "br", title: "Boss Rush · 首領連戰地下城", accent: "warn", maxVisible: 12,
      desc: "按 Revival 的 Boss Rush 刷怪表列出全部有记录的地点。点击地点查看该频道的敌人和掉落。",
    },
    {
      vkey: "custom", title: "自定义频道（Custom）", accent: "accent", maxVisible: 10, compare: true,
    },
  ],
  rising: [
    {
      vkey: "channel4", title: "Channel 4 · 第 4 频道", accent: "warn", maxVisible: 12, compare: true,
    },
  ],
  legacy: [
    {
      vkey: "quest", title: "任务怪分布（Quest Spawns）", accent: "accent", maxVisible: 10,
      extraLinks: [
        { label: "📜 本服任务怪与奖励", href: buildHash("/s/legacy/quests", { variant: "quest", tab: "spawns" }) },
        { label: "已匹配点位的世界任务", href: buildHash("/s/legacy/quests", { variant: "quest" }) },
      ],
      desc: "收录本服任务怪表中的世界任务、教程、极限任务和支线任务。任务奖励按本服记录展示，另可对照编号与区域都匹配的世界任务。",
    },
    {
      vkey: "caution", title: "警戒怪分布（Caution Spawns）", accent: "warn", maxVisible: 10,
      desc: "按 LegacyDDON 警戒怪表展示敌人和掉落。点击地点查看有坐标的记录。",
    },
  ],
};

const hubIndex = snapshotIndex((meta, pack, craft, mapMeta, serverKey) => {
  const { rows: activeCraft } = recipeSource(craft, serverKey);
  const stageToBlock = mapMeta.stageToBlock || {};
  const hasServerMap = (sid) => isMapBlockAvailable(mapMeta.blocks?.[stageToBlock[sid]?.block], serverKey);
  const signatures = new Map();
  function stageStatsForVariant(vd, compare = false) {
    const tableKeys = compare && dropTableKeys(vd?.drops, signatures);
    const byStage = new Map();
    for (const sp of vd?.spots || []) {
      const sid = String(sp[1]);
      if (!hasServerMap(sid)) continue;
      const lv = Number(sp[2] || 0);
      let st = byStage.get(sid);
      if (!st) {
        st = { sid, spots: 0, minLv: Infinity, maxLv: 0, sigs: [] };
        byStage.set(sid, st);
      }
      st.spots++;
      if (lv > 0) {
        if (lv < st.minLv) st.minLv = lv;
        if (lv > st.maxLv) st.maxLv = lv;
      }
      if (compare) {
        const tables = (sp[6] || []).map(id => tableKeys.get(String(id)) || "").sort().join(",");
        st.sigs.push(`${sp[0]}:${lv}:${tables}`);
      }
    }
    for (const st of byStage.values()) {
      if (!Number.isFinite(st.minLv)) st.minLv = 0;
      st.sig = st.sigs.sort().join("|");
      delete st.sigs;
    }
    return byStage;
  }

  function buildChannelGuides() {
    const srvVars = pack.server?.variants || {};
    const normalMap = serverKey !== "legacy" && stageStatsForVariant(srvVars.normal, true);
    const isFieldStage = (sid) => /^field/i.test(stageToBlock[sid]?.block || "");
    const sortDungeonFirst = (list) =>
      list.sort(
        (a, b) =>
          Number(isFieldStage(a.sid)) - Number(isFieldStage(b.sid)) ||
          b.maxLv - a.maxLv ||
          b.spots - a.spots
      );

    const guides = [];
    const voidSt = serverKey === "revival" && normalMap.get(VOID_GUIDE.stage);
    if (voidSt) {
      const rows = srvVars.normal.spots.filter(row => String(row[1]) === voidSt.sid);
      const tables = new Set(rows.flatMap(row => row[6] || []));
      const weapons = new Set(activeCraft.filter(r => CRAFT_WEAPON_MAP[r.c] &&
        r.m?.some(([id]) => String(id) === "25791" || String(id) === "25792")).map(r => r.id));
      guides.push({
        scope: VOID_GUIDE,
        title: "虛空雷斯塔尼亞（Void Lestania）· Revival 專屬終局地圖",
        badge: `${voidSt.spots} 刷怪点 · Lv.${voidSt.minLv}~${voidSt.maxLv}`,
        accent: "warn",
        desc: `普通频道舞台 #${voidSt.sid}，与雷斯塔尼亚大陆共用底图。该舞台有 ${new Set(rows.map(row => row[0])).size} 种敌人，关联 ${tables.size} 张掉落表。虛空結晶和高濃度虛空結晶可用于制作 ${weapons.size} 把武器。`,
        stages: [voidSt],
        maxVisible: 1,
        extraLinks: [
          { label: "💎 查虛空結晶掉落", href: channelHref(serverKey, "materials", VOID_GUIDE, { q: "虛空結晶" }) },
          { label: "⚔️ 查虛空武器配方", href: buildHash("/s/revival/craft", { q: "虛空" }) },
        ],
      });
    }
    for (const guide of channels[serverKey] || []) {
      const { vkey } = guide;
      if (!srvVars[vkey]) continue;
      const feed = srvVars[vkey];
      const all = sortDungeonFirst([...stageStatsForVariant(feed, guide.compare).values()]);
      const stages = [], shared = [];
      let additional = 0;
      for (const st of all) {
        if (guide.compare && normalMap.get(st.sid)?.sig === st.sig) shared.push(st);
        else {
          if (guide.compare && !normalMap.has(st.sid)) additional++;
          stages.push(st);
        }
      }
      let desc = guide.desc;
      if (guide.compare) {
        desc = `按地点核对怪物编号、等级、刷点数和掉落物品、数量、概率。与普通频道相比，${stages.length - additional} 处有变化，${shared.length} 处相同。`;
        if (additional) desc += `另有 ${additional} 处在普通频道没有记录。`;
      }
      const pins = pack.mapSpawns?.[vkey];
      const missing = pins ? feed.spots.length - pins.spawns.length + (pins.unmapped?.length || 0) : 0;
      if (missing > 0) desc += `其中 ${missing} 条刷怪记录缺少坐标，图鉴仍收录。`;
      guides.push({ ...guide, scope: { variant: vkey }, badge: `${all.length} 个地点`, desc, stages, shared });
    }
    return guides;
  }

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
  const itemIdSet = new Set(itemIds);
  const itemIdx = itemIds.map((iid) => {
    const it = itemDisplay(meta, craft, iid);
    return {
      iid,
      label: it.label,
      sub: it.jaLabel,
      hay: foldText(`${iid} ${it.zh} ${it.ja} ${it.en}`, meta.charMap),
    };
  });
  const craftOnlySeen = new Set();
  const craftOnlyIdx = [];
  for (const r of activeCraft) {
    const id = String(r.id);
    if (itemIdSet.has(id) || craftOnlySeen.has(id)) continue;
    craftOnlySeen.add(id);
    const it = itemDisplay(meta, craft, id);
    const isVoid = /void|虛空|虚空/i.test(`${it.label} ${it.en}`);
    craftOnlyIdx.push({
      id,
      c: Number(r.c),
      label: it.label,
      hay: foldText(`${id} ${it.zh} ${it.ja} ${it.en} ${isVoid ? "遗物 relic" : ""}`, meta.charMap),
    });
  }
  const placeIdx = Object.entries(meta.stages)
    .filter(([stage]) => hasServerMap(stage))
    .map(([stage, { zh, ja, en }]) => ({
      label: `📍 ${zh || ja || en || stage}`, href: buildHash(`/s/${serverKey}/map`, { stage }),
      hay: foldText([stage, zh, ja, en].join(" "), meta.charMap),
    }));
  const jobIdx = Object.entries(meta.terms?.jobs || {}).map(([job, zh]) => ({
    label: `📖 ${zh}`, href: buildHash(`/s/${serverKey}/skills`, { job }),
    hay: foldText(`${zh} ${job.replace(/_/g, " ")}`, meta.charMap),
  }));

  return { channelGuides: buildChannelGuides(), itemIdx, enemyIdx, placeIdx, jobIdx, craftOnlyIdx };
});

const extendedIndex = snapshotIndex((meta, craft, equipment, quests, craftOnlyIdx, serverKey, questHash, questIndex, serverQuestHits) => {
  const gear = equipment.items.filter(item => serverKey === "legacy" || !item.legacyOnly).map((item) => ({
    item, label: `${item.kind === "weapon" ? "⚔️" : "🛡️"} ${equipmentDisplay(meta, item).label}`,
    ids: new Set([item.id, ...item.tiers.map((tier) => tier.id)]), hay: equipmentSearchText(meta, item),
  }));
  const customQuests = serverKey === "revival"
    ? (quests.serverData?.revival?.customQuests || []).map((row) => ({
        label: `🎄 ${row.titleZh || row.titleOrig} · Revival 专属`,
        href: buildHash(`/s/${serverKey}/quests`, { custom: row.id }),
        ids: new Set([row.id]),
        hay: foldText([row.id, row.titleZh, row.titleOrig, row.descZh, ...(row.stepsZh || [])].join(" "), meta.charMap),
      }))
    : [];
  return [
    gear.filter(({ item }) => item.kind === "weapon"),
    gear.filter(({ item }) => item.kind === "armor"),
    craftOnlyIdx
      .filter(({ id }) => !equipment.byId.has(id))
      .map(({ id, c, label, hay }) => {
        const weapon = serverKey === "revival" && Object.hasOwn(CRAFT_WEAPON_MAP, c);
        return {
          label: weapon ? `⚔️ ${label} · 制作` : `⚒️ ${label} · 合成`,
          href: buildHash(`/s/${serverKey}/${weapon ? "weapons" : "craft"}`, { q: label, open: id }),
          ids: new Set([id]), hay, limit: 16,
        };
      }),
    customQuests,
    serverQuestHits(meta, craft, equipment, quests, serverKey),
    questIndex(meta, craft, quests, equipment).entries.map(({ quest, hay }) => ({
      label: `📜 ${quest.nameZh || quest.name} · ${quest.groupLabel}`, href: questHash(serverKey, quest),
      ids: new Set([quest.id]), hay,
    })),
  ];
});

// Stable primary key (exact ID first), with bounded space even for "1".
export function searchHits(rows, q, limit, exact) {
  const first = [], rest = [];
  for (const row of rows) {
    if (!row.hay.includes(q)) continue;
    if (exact(row)) first.push(row);
    else if (rest.length < limit) rest.push(row);
    if (first.length === limit) break;
  }
  return first.concat(rest).slice(0, limit);
}

export async function renderHub(root, meta, serverKey, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft, mapMeta] = await Promise.all([loadServerPack(serverKey), loadCraft(serverKey), loadMapMeta()]);
  if (!root.isConnected) return;
  const srcStats = pack.itemSources?.stats || {};
  const counts = srvInfo.stats?.catalogue || {};
  const variants = srvInfo.variants ? Object.entries(srvInfo.variants) : [];
  const totalSpots = variants.length
    ? variants.reduce((s, [, v]) => s + (v.stats?.spots || 0), 0)
    : srvInfo.stats?.spots || 0;

  const { rows: activeCraft, craftRefTag } = recipeSource(craft, serverKey);
  const craftCount = activeCraft.length;

  const { channelGuides, itemIdx, enemyIdx, placeIdx, jobIdx, craftOnlyIdx } =
    hubIndex(meta, pack, craft, mapMeta, serverKey);
  const renderGuideStageBtn = (vkey, st) => {
    const sd = stageDisplayName(meta, st.sid);
    const lvTag = st.maxLv > 0 ? (st.minLv === st.maxLv ? `Lv${st.maxLv}` : `Lv${st.minLv}~${st.maxLv}`) : "";
    if (!hasMapPins(pack, vkey, st.sid)) return `<span class="chip">${esc(sd.label)} ${lvTag} · 暂无坐标</span>`;
    const href = channelHref(serverKey, "map", { variant: vkey, stage: st.sid });
    return `<a class="chip" href="${esc(href)}" title="${esc(sd.ja || sd.label)} · ${st.spots} 处刷点">${esc(sd.label)}${lvTag ? ` <b>${esc(lvTag)}</b>` : ""}</a>`;
  };
  const channelGuidesHtml = channelGuides.length
    ? `
      <h2>本服特色频道与专属玩法</h2>
      <div class="channelGuideGrid">
        ${channelGuides
          .map((g) => {
            const stageButton = st => renderGuideStageBtn(g.scope.variant, st);
            const visible = g.stages.slice(0, g.maxVisible);
            const rest = g.stages.slice(g.maxVisible);
            const more = (items, title) => items?.length
              ? `<details class="dropMoreLocs" style="margin-top:4px"><summary>${title}（${items.length}）</summary><div class="chipRow">${items.map(stageButton).join("")}</div></details>`
              : "";
            return `
              <section class="channelGuideCard">
                <div class="channelGuideHead">
                  <b>${esc(g.title)}</b>
                  <span class="tag ${esc(g.accent)}">${esc(g.badge)}</span>
                </div>
                <p class="channelGuideDesc">${esc(g.desc)}</p>
                <div class="chipRow">${visible.map(stageButton).join("")}</div>
                ${more(rest, "展开其余地点")}
                ${more(g.shared, "与普通频道刷怪和掉落相同的地点")}
                <div class="channelGuideFoot">
                  <a class="mapBtn" href="${esc(channelHref(serverKey, "map", g.scope))}">🗺️ 打开本频道地图</a>
                  <a class="chip" href="${esc(channelHref(serverKey, "enemies", g.scope))}">👹 本频道敌人</a>
                  <a class="chip" href="${esc(channelHref(serverKey, "materials", g.scope, { kind: "drop" }))}">🧪 本频道掉落</a>
                  ${g.extraLink ? `<a class="chip" href="${esc(g.extraLink.href)}">${esc(g.extraLink.label)}</a>` : ""}
                  ${(g.extraLinks || []).map((lk) => `<a class="chip" href="${esc(lk.href)}">${esc(lk.label)}</a>`).join("")}
                </div>
              </section>`;
          })
          .join("")}
      </div>`
    : "";

  const modules = [
    {
      id: "map",
      icon: "🗺️",
      title: "互动地图",
      badge: `${counts.locations ?? srvInfo.stats?.locations ?? 0} 地点`,
      desc: "基于本服数据渲染 Leaflet 高清地图，悬停实时查看 (X, Y) 网格坐标，支持按敌人、等级区间、采集点与时间筛选定位。",
      foot: "打开交互式地图 →",
      route: `/s/${serverKey}/map`,
    },
    {
      id: "enemies",
      icon: "👹",
      title: "敌人图鉴",
      badge: `${counts.monsters ?? enemyIdx.length} 种怪物`,
      desc: "按频道、舞台与等级区分怪物和掉落表，有可用位置的记录可跳转到互动地图。",
      foot: "查看敌人与掉落 →",
      route: `/s/${serverKey}/enemies`,
    },
    {
      id: "materials",
      icon: "🧪",
      title: "素材与物品",
      badge: `${counts.items ?? srcStats.items ?? 0} 种物品`,
      desc: "整合本服独立掉落、采集、商店 NPC、特殊兑换与制作强化来源；点击掉落怪或采集点直接跳转地图定位。",
      foot: "检索素材来源 →",
      route: `/s/${serverKey}/materials`,
    },
    {
      id: "craft",
      icon: "⚒️",
      title: "合成与强化",
      badge: `${craftCount} 配方${craftRefTag}`,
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
      badge: `${counts.weapons ?? meta.phase2Counts?.weapons ?? 0} 款武器`,
      desc: "按职业、类别与 IR 查询主副武器，比较星级属性并查阅本服获取来源。",
      foot: "查看武器 →",
      route: `/s/${serverKey}/weapons`,
    },
    {
      id: "armors",
      icon: "🛡️",
      title: "防具与首饰",
      badge: `${counts.armors ?? meta.phase2Counts?.armors ?? 0} 款防具`,
      desc: "浏览防具、披风、首饰和时装，比较物防、魔防、耐性与纹章槽。",
      foot: "查看防具与首饰 →",
      route: `/s/${serverKey}/armors`,
    },
    {
      id: "quests",
      icon: "📜",
      title: "任务图鉴",
      badge: `${meta.phase2Counts?.quests || 0} 个共用参考任务`,
      desc: "分开查阅本服公开记录与共用参考中的主线、世界和个人任务。",
      foot: "查看任务 →",
      route: `/s/${serverKey}/quests`,
    },
    {
      id: "builder",
      icon: "🧩",
      title: "角色配装器",
      badge: "14 槽 · 紋章 · 能力 Cost",
      desc: "自由搭配 11 职业装备、星级、紋章镶嵌、主次面板共 8 槽自定义技能与 10 槽全职业能力 Cost，实时汇总面板与本服获取来源，支持链接分享。",
      foot: "开始配装 →",
      route: `/s/${serverKey}/builder`,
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

      ${channelGuidesHtml}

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
    const eHits = searchHits(enemyIdx, q, 8, e => e.mid.toLowerCase() === q);
    const iHits = searchHits(itemIdx, q, 12, i => i.iid === q);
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
      phase2Index = Promise.all([loadEquipment(), loadQuests(), import("./quests-view.js")])
        .then(([equipment, quests, { questHash, questIndex, serverQuestHits }]) => {
          return extendedIndex(meta, craft, equipment, quests, craftOnlyIdx, serverKey, questHash, questIndex, serverQuestHits);
        }).catch((error) => {
          phase2Index = null;
          throw error;
        });
    }
    try {
      const index = await phase2Index;
      if (version !== searchVersion || !root.isConnected) return;
      const catalogueHits = index.flatMap(group => searchHits(group, q, group[0]?.limit || 8, row => row.ids.has(q))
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
