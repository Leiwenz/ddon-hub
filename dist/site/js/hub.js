import {
  buildHash,
  equipmentDisplay,
  equipmentHash,
  equipmentSearchText,
  esc,
  foldText,
  itemDisplay,
  isMapBlockAvailable,
  loadCraft,
  loadEquipment,
  loadMapMeta,
  loadQuests,
  loadServerPack,
  monsterDisplayName,
  stageDisplayName,
} from "./store.js";

const SERVER_ORDER = ["revival", "rising", "legacy"];

export async function renderHub(root, meta, serverKey, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [pack, craft, mapMeta] = await Promise.all([loadServerPack(serverKey), loadCraft(), loadMapMeta()]);
  if (!root.isConnected) return;
  const stageToBlock = mapMeta.stageToBlock || {};
  const hasServerMap = (sid) => isMapBlockAvailable(mapMeta.blocks?.[stageToBlock[sid]?.block], serverKey);
  const srcStats = pack.itemSources?.stats || {};
  const variants = srvInfo.variants ? Object.entries(srvInfo.variants) : [];
  const totalSpots = variants.length
    ? variants.reduce((s, [, v]) => s + (v.stats?.spots || 0), 0)
    : srvInfo.stats?.spots || 0;

  const craftCount =
    serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0
      ? craft.legacyCraft.length
      : craft.craft?.length || 0;

  function stageStatsForVariant(vd) {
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
      st.sigs.push(`${sp[0]}:${lv}:${(sp[6] || []).join(",")}`);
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
    const normalMap = stageStatsForVariant(srvVars.normal);
    const diffStages = (vkey) => {
      const vMap = stageStatsForVariant(srvVars[vkey]);
      const out = [];
      for (const st of vMap.values()) {
        const base = normalMap.get(st.sid);
        if (!base || base.sig !== st.sig) out.push(st);
      }
      return out;
    };
    const isFieldStage = (sid) => /^field/i.test(stageToBlock[sid]?.block || "");
    const sortDungeonFirst = (list) =>
      list.sort(
        (a, b) =>
          Number(isFieldStage(a.sid)) - Number(isFieldStage(b.sid)) ||
          b.maxLv - a.maxLv ||
          b.spots - a.spots
      );

    const guides = [];
    if (serverKey === "revival") {
      const voidSt = normalMap.get("4697");
      if (voidSt) {
        guides.push({
          vkey: "normal",
          title: "虛空雷斯塔尼亞（Void Lestania）· Revival 專屬終局地圖",
          badge: `${voidSt.spots} 刷怪点 · Lv.${voidSt.minLv}~${voidSt.maxLv}`,
          accent: "warn",
          desc: "Revival 原创终局平行世界地图（普通频道舞台 #4697），复用雷斯塔尼亚大陆坐标，包含 42 张专属虚空掉落表。掉落的虛空結晶 / 高濃度虛空結晶可在制作室直接合成 13 把虛空（遺物）武器。",
          stages: [voidSt],
          totalStages: 1,
          maxVisible: 1,
          extraLinks: [
            { label: "💎 查虛空結晶掉落", href: buildHash("/s/revival/materials", { q: "虛空結晶" }) },
            { label: "⚔️ 查虛空武器配方", href: buildHash("/s/revival/craft", { q: "虛空" }) },
          ],
        });
      }
      if (srvVars.br) {
        const stages = sortDungeonFirst([...stageStatsForVariant(srvVars.br).values()]);
        const primary = stages.filter((s) => !isFieldStage(s.sid) && s.maxLv >= 90);
        const shown = primary.length > 0 ? primary : stages;
        guides.push({
          vkey: "br",
          title: "Boss Rush · 首領連戰地下城",
          badge: "仅限 Boss Rush 频道",
          accent: "warn",
          desc: "终局连战地下城，仅可通过 Boss Rush 频道进入。以下副本自动同步自本服 EnemySpawnBR.json，点击直达对应副本地图查看 Boss 与掉落。",
          stages: shown,
          totalStages: stages.length,
          maxVisible: 12,
        });
      }
      if (srvVars.custom) {
        const diffs = sortDungeonFirst(diffStages("custom"));
        guides.push({
          vkey: "custom",
          title: "自定义频道专属改动（Custom）",
          badge: `${diffs.length} 处与普通频道不同`,
          accent: "accent",
          desc: "包含服务器自定义刷怪、奖励迷宫等改动配置，仅在自定义频道生效。点击下方按钮直达对应改动副本。",
          stages: diffs,
          totalStages: diffs.length,
          maxVisible: 10,
        });
      }
    } else if (serverKey === "rising") {
      if (srvVars.channel4) {
        const diffs = sortDungeonFirst(diffStages("channel4"));
        guides.push({
          vkey: "channel4",
          title: "Channel 4 · 独立高难频道",
          badge: `${diffs.length} 个区域有独立改动`,
          accent: "warn",
          desc: "DDO Rising 的独立高难改版频道，拥有独立的怪物等级、掉落表、采集点与商店配置。以下按高难副本优先列出部分核心区域。",
          stages: diffs,
          totalStages: diffs.length,
          maxVisible: 12,
        });
      }
    } else if (serverKey === "legacy") {
      if (srvVars.quest) {
        const stages = sortDungeonFirst([...stageStatsForVariant(srvVars.quest).values()]);
        guides.push({
          vkey: "quest",
          title: "任务怪分布（Quest Spawns）",
          badge: `覆盖 ${stages.length} 个副本/区域`,
          accent: "accent",
          desc: "仅在接取对应世界任务后出现的专属任务怪，带独立任务掉落表与实时坐标。也可前往「任务图鉴」按具体任务直跳点位。",
          stages,
          totalStages: stages.length,
          maxVisible: 10,
          extraLink: { label: "📜 任务图鉴", href: buildHash(`/s/${serverKey}/quests`) },
        });
      }
      if (srvVars.caution) {
        const stages = sortDungeonFirst([...stageStatsForVariant(srvVars.caution).values()]);
        guides.push({
          vkey: "caution",
          title: "警戒怪分布（Caution Spawns）",
          badge: `覆盖 ${stages.length} 个副本/区域`,
          accent: "warn",
          desc: "各地图特定点位刷新的强力警戒怪，拥有独立掉落表与坐标。点击下方区域直接查看本服警戒怪点位。",
          stages,
          totalStages: stages.length,
          maxVisible: 10,
        });
      }
    }
    return guides;
  }

  const channelGuides = buildChannelGuides();
  const renderGuideStageBtn = (vkey, st) => {
    const sd = stageDisplayName(meta, st.sid);
    const lvTag = st.maxLv > 0 ? (st.minLv === st.maxLv ? `Lv${st.maxLv}` : `Lv${st.minLv}~${st.maxLv}`) : "";
    const href = buildHash(`/s/${serverKey}/map`, { variant: vkey, stage: st.sid });
    return `<a class="chip" href="${esc(href)}" title="${esc(sd.ja || sd.label)} · ${st.spots} 处刷点">${esc(sd.label)}${lvTag ? ` <b>${esc(lvTag)}</b>` : ""}</a>`;
  };
  const channelGuidesHtml = channelGuides.length
    ? `
      <h2>本服特色频道与专属玩法</h2>
      <div class="channelGuideGrid">
        ${channelGuides
          .map((g) => {
            const visible = g.stages.slice(0, g.maxVisible);
            const rest = g.stages.slice(g.maxVisible);
            const extraHtml = rest.length
              ? `<details class="dropMoreLocs" style="margin-top:4px"><summary>展开其余 ${rest.length} 处副本/区域</summary><div class="chipRow">${rest.map((st) => renderGuideStageBtn(g.vkey, st)).join("")}</div></details>`
              : "";
            return `
              <section class="channelGuideCard">
                <div class="channelGuideHead">
                  <b>${esc(g.title)}</b>
                  <span class="tag ${esc(g.accent)}">${esc(g.badge)}</span>
                </div>
                <p class="channelGuideDesc">${esc(g.desc)}</p>
                <div class="chipRow">${visible.map((st) => renderGuideStageBtn(g.vkey, st)).join("")}</div>
                ${extraHtml}
                <div class="channelGuideFoot">
                  <a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/map`, { variant: g.vkey }))}">🗺️ 打开本频道地图</a>
                  <a class="chip" href="${esc(buildHash(`/s/${serverKey}/enemies`, { variant: g.vkey }))}">👹 本频道敌人</a>
                  <a class="chip" href="${esc(buildHash(`/s/${serverKey}/materials`, { variant: g.vkey, kind: "drop" }))}">🧪 本频道掉落</a>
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
    {
      id: "builder",
      icon: "🧩",
      title: "角色配装器",
      badge: "14 槽 · 紋章 · 能力 Cost",
      desc: "自由搭配 11 职业装备、星级、紋章镶嵌、4 槽自定义技能与 10 槽全职业能力 Cost，实时汇总面板与本服获取来源，支持链接分享。",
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
  const WEAPON_CRAFT_CATS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 28]);
  const activeCraft =
    serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0
      ? craft.legacyCraft
      : craft.craft || [];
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
      phase2Index = Promise.all([loadEquipment(), loadQuests(), import("./quests-view.js")])
        .then(([equipment, quests, { questHash, questSearchText }]) => {
          const gear = equipment.items.map((item) => ({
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
              .map((r) => ({
                label:
                  serverKey === "revival" && WEAPON_CRAFT_CATS.has(r.c)
                    ? `⚔️ ${r.label} · 制作`
                    : `⚒️ ${r.label} · 合成`,
                href:
                  serverKey === "revival" && WEAPON_CRAFT_CATS.has(r.c)
                    ? buildHash(`/s/${serverKey}/weapons`, { q: r.label, open: r.id })
                    : buildHash(`/s/${serverKey}/craft`, { q: r.label, open: r.id }),
                ids: new Set([r.id]),
                hay: r.hay,
                limit: 16,
              })),
            customQuests,
            quests.quests.map((quest) => ({
              label: `📜 ${quest.nameZh || quest.name} · ${quest.groupLabel}`, href: questHash(serverKey, quest),
              ids: new Set([quest.id]), hay: questSearchText(meta, craft, quest, equipment),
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
        .sort((a, b) => Number(b.ids.has(q)) - Number(a.ids.has(q))).slice(0, group[0]?.limit || 8)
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
