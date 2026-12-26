import {
  bindCatalogueTable, buildHash, catalogueOption, cataloguePager, catalogueRange, equipmentDisplay, equipmentHash, esc,
  foldText, inCatalogueRange, itemDisplay, loadCraft, loadEquipment, loadMapMeta, loadQuests,
  snapshotIndex, stageDisplayName, valueRange, walletLabel,
} from "./store.js";

const REWARD_LABELS = { Fixed: "固定奖励", Select1: "任选 1 项" };
const NATIVE_TABS = {
  legacy: "📌 本服布告栏与活动 (Legacy)",
  revival: "📌 本服限时活动与专属任务 (Revival)",
  rising: "📌 本服解锁 Flag 与活动 (Rising)",
};
const NATIVE_NOTES = {
  legacy: "LegacyDDON 当前轮换的布告栏任务（奖励来自本服接口）。限时活动未公开独立任务表，请查看官网公告。",
  revival: "DDON Revival 官网当前活动卡片（来自 live.ddon.org）、本服专属限时/联动/自定义任务（来自汉化工作台）与布告栏生成配置。",
  rising: "按赛季查看 Rising 公开的解锁 Flag。限时活动未公开独立任务表，最新活动请查看 Discord Live News。",
};
const CUSTOM_QUEST_CATS = {
  seasonal: "合作／季節性任務",
  seasonal_exm: "季節極限任務",
  collab_exm: "連動極限任務",
  custom: "專屬自訂任務",
};
const QUEST_KINDS = { Hunt: "讨伐", Gather: "采集", Gathering: "采集", Deliver: "交付", Delivery: "交付" };
const CONDITIONS = {
  MinimumLevel: "最低等级", MinimumVocationLevel: "职业最低等级", ItemRank: "最低 IR",
  ClearPersonalQuest: "完成个人任务", MainQuestCompleted: "完成主线任务", ClearExtremeMission: "完成极限任务",
  Solo: "单人", SoloWithPawns: "单人携带隨從", SoloWithPawn: "单人携带隨從",
  AreaRank: "区域等级", ArisenTactics: "覺者戰術", Message: "提示",
};

const questKindLabel = (type) => QUEST_KINDS[type] || type;

export function nativeQuestSearchText(row, charMap) {
  return foldText([...Object.values(row), questKindLabel(row.quest_type ?? row.type)].join(" "), charMap);
}

export function questHash(serverKey, quest) {
  return buildHash(`/s/${serverKey}/quests`, { open: quest.id, group: quest.group });
}

function rewardDisplay(meta, craft, equipment, reward) {
  const id = reward.id;
  if (!id) return { label: reward.name || "—", aliases: [] };
  const item = itemDisplay(meta, craft, id);
  const gear = equipment?.byId.get(id);
  const names = gear ? equipmentDisplay(meta, gear, id) : {};
  const label = names.label || (item.label === id ? reward.name || id : item.label);
  return { gear, label, aliases: [item.zh, item.ja, item.en, names.zh, names.ja, names.en] };
}

export function questSearchText(meta, craft, quest, equipment) {
  const rewards = quest.variants.flatMap((variant) =>
    variant.rewards.flatMap(({ pools }) => pools.flatMap((pool) =>
      pool.flatMap((reward) => {
        const { label, aliases } = rewardDisplay(meta, craft, equipment, reward);
        return [reward.id, reward.name, ...aliases, reward.id ? label : ""];
      }))));
  const npc = quest.npc;
  const stage = npc.stageId ? stageDisplayName(meta, npc.stageId) : {};
  return foldText([
    quest.id, quest.name, quest.nameZh, quest.groupLabel, quest.desc, quest.descZh,
    ...quest.steps, ...(quest.stepsZh || []), npc.name, npc.zh, npc.stageName, stage.zh, stage.ja, ...rewards,
  ].join(" "), meta.charMap);
}

function primaryText(zh, original) {
  return `<b>${esc(zh || original || "—")}</b>${zh && original && zh !== original ? `<small class="catalogueSub">${esc(original)}</small>` : ""}`;
}

function questMapLink(serverKey, label, params) {
  return `<a class="mapBtn" href="${esc(buildHash(`/s/${serverKey}/map`, params))}">${esc(label)}</a>`;
}

const nameKey = (name) => String(name || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function lookupEnglish(table) {
  const exact = new Map();
  const loose = new Map();
  const add = (names, key, zh) => names.set(key, names.has(key) && names.get(key) !== zh ? "" : zh);
  for (const { en, zh } of Object.values(table)) {
    if (!en || !zh) continue;
    add(exact, nameKey(en), zh);
    add(loose, nameKey(en.replace(/\s*\([^()]*\)$/, "")), zh);
  }
  return (key) => exact.get(key) || loose.get(key);
}

function mountNativeQuests(panel, meta, serverKey, data, query) {
  const native = data.serverData[serverKey];
  const legacy = serverKey === "legacy";
  const revival = serverKey === "revival";
  const rising = serverKey === "rising";
  const requestedCustom = revival ? query.get("custom") || "" : "";

  const formatDate = (value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value || "" : new Date(value).toLocaleString("zh-CN", { hour12: false });

  function eventStatusTag(ev) {
    if (!ev.start && !ev.end) return "";
    const now = Date.now();
    const s = ev.start ? Date.parse(ev.start) : -Infinity;
    const e = ev.end ? Date.parse(ev.end) : Infinity;
    if (Number.isFinite(s) && now < s) return '<span class="tag accent">⏳ 即将开始</span>';
    if (Number.isFinite(e) && now > e) return '<span class="tag">已结束</span>';
    if (Number.isFinite(e)) return '<span class="tag ok">🔥 进行中</span>';
    return '<span class="tag accent">📢 近期更新</span>';
  }

  if (revival) {
    const events = native.events || [];
    const customQuests = native.customQuests || [];
    const boards = native.lightQuests || [];
    let subTab = query.get("tab") === "boards" && !requestedCustom ? "boards" : "events";
    let customCat = "all";
    let boardShown = 36;

    const renderEventCardsHtml = (list) => list.map((ev) => {
      const range = ev.start && ev.end
        ? `${formatDate(ev.start)} ～ ${formatDate(ev.end)}`
        : ev.start ? `发布/开启：${formatDate(ev.start)}` : "";
      return `<article class="serverQuestCard">
        <header>${primaryText(ev.title, ev.titleEn && ev.titleEn !== ev.title ? ev.titleEn : "")}</header>
        <div class="chipRow">
          ${ev.tag ? `<span class="tag warn">${esc(ev.tag)}</span>` : ""}
          ${eventStatusTag(ev)}
        </div>
        ${range ? `<div class="cardSub">${esc(range)}</div>` : ""}
        <p>${esc(ev.summary)}</p>
        <a class="mapBtn" href="${esc(ev.url)}" target="_blank" rel="noreferrer">查看官网详情 ↗</a>
      </article>`;
    }).join("");

    panel.innerHTML = `
      <p class="cardSub">${NATIVE_NOTES.revival}</p>
      <div class="pills" data-revival-subtabs style="margin-bottom:10px">
        <button type="button" class="pill ${subTab === "events" ? "on" : ""}" data-sub="events">🎄 限时活动与专属任务 <span class="pillCount">${events.length + customQuests.length}</span></button>
        <button type="button" class="pill ${subTab === "boards" ? "on" : ""}" data-sub="boards">📋 布告栏生成配置 <span class="pillCount">${boards.length}</span></button>
      </div>
      <div data-revival-events>
        <div data-revival-live-events>
          ${events.length ? `
            <h3 style="margin:6px 0 8px;font-size:13.5px">官网当前活动与更新公告（live.ddon.org）</h3>
            <div class="nativeQuestGrid" style="margin-bottom:16px">${renderEventCardsHtml(events)}</div>` : ""}
        </div>
        <h3 style="margin:8px 0 8px;font-size:13.5px">Revival 专属限时／联动／自定义任务（${customQuests.length}）</h3>
        <div class="pills" data-custom-cats>
          <button type="button" class="pill on" data-ccat="all">全部 <span class="pillCount">${customQuests.length}</span></button>
          ${Object.entries(CUSTOM_QUEST_CATS).map(([k, label]) => {
            const cnt = customQuests.filter((q) => q.category === k).length;
            return cnt ? `<button type="button" class="pill" data-ccat="${esc(k)}">${esc(label)} <span class="pillCount">${cnt}</span></button>` : "";
          }).join("")}
        </div>
        <form class="catalogueFilters nativeQuestFilters" data-custom-form>
          <label class="catalogueQuery">关键词<input type="search" name="q" value="${esc(requestedCustom)}" placeholder="搜索专属任务名、概述、步骤或 ID（支持简体）"></label>
        </form>
        <p class="cardSub" data-custom-status aria-live="polite"></p>
        <div class="nativeQuestGrid" data-custom-grid></div>
      </div>
      <div data-revival-boards hidden>
        <p class="cardSub">显示 Revival 各布告栏的任务生成配置。节点数取自配置公开的雷斯塔尼亞区域表。</p>
        <form class="catalogueFilters nativeQuestFilters" data-board-form>
          <label class="catalogueQuery">关键词<input type="search" name="q" placeholder="布告栏 / 区域 / 类型"></label>
        </form>
        <p class="cardSub" data-board-status aria-live="polite"></p>
        <div class="nativeQuestGrid" data-board-grid></div>
        <button type="button" class="nativeQuestMore" data-board-more hidden>显示更多</button>
      </div>`;

    const eventsBox = panel.querySelector("[data-revival-events]");
    const liveEventsHost = panel.querySelector("[data-revival-live-events]");
    const boardsBox = panel.querySelector("[data-revival-boards]");
    fetch("/api/news", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (!liveEventsHost?.isConnected || payload?.ok !== true || !Array.isArray(payload.entries)) return;
        const liveRevival = payload.entries.filter((e) => e.source === "revival" && e.title);
        if (!liveRevival.length) return;
        liveEventsHost.innerHTML = `
          <h3 style="margin:6px 0 8px;font-size:13.5px">官网当前活动与更新公告（live.ddon.org · 准实时）</h3>
          <div class="nativeQuestGrid" style="margin-bottom:16px">${renderEventCardsHtml(liveRevival)}</div>`;
      })
      .catch(() => {});
    const customForm = panel.querySelector("[data-custom-form]");
    const customStatus = panel.querySelector("[data-custom-status]");
    const customGrid = panel.querySelector("[data-custom-grid]");
    const boardForm = panel.querySelector("[data-board-form]");
    const boardStatus = panel.querySelector("[data-board-status]");
    const boardGrid = panel.querySelector("[data-board-grid]");
    const boardMore = panel.querySelector("[data-board-more]");

    function renderCustomQuests() {
      const q = foldText(customForm.elements.q.value.trim(), meta.charMap);
      const matches = customQuests.filter((row) => {
        if (customCat !== "all" && row.category !== customCat) return false;
        if (!q) return true;
        const hay = foldText([row.id, row.titleZh, row.titleOrig, row.descZh, ...(row.stepsZh || [])].join(" "), meta.charMap);
        return hay.includes(q);
      });
      customStatus.textContent = `筛出 ${matches.length} / ${customQuests.length} 个 Revival 专属任务（仅在 DDON Revival 生效，不混入其他私服）`;
      customGrid.innerHTML = matches.map((row) => {
        const isTarget = requestedCustom && row.id === requestedCustom;
        const stepsHtml = row.stepsZh?.length
          ? `<details class="questOriginal"${isTarget ? " open" : ""}><summary>任务步骤（${row.stepsZh.length} 步）</summary><ol style="margin:6px 0 0;padding-left:18px">${row.stepsZh.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details>`
          : "";
        return `<article class="serverQuestCard"${isTarget ? ' style="border-color:var(--warn)"' : ""}>
          <header>${primaryText(row.titleZh, row.titleOrig && row.titleOrig !== row.titleZh ? row.titleOrig : "")}</header>
          <div class="chipRow">
            <span class="tag ${row.category === "seasonal" || row.category === "seasonal_exm" ? "warn" : "accent"}">${esc(CUSTOM_QUEST_CATS[row.category] || row.category)}</span>
            <span class="tag">#${esc(row.id)}</span>
          </div>
          ${row.descZh ? `<p>${esc(row.descZh)}</p>` : ""}
          ${stepsHtml}
        </article>`;
      }).join("") || '<p class="cardSub">没有匹配的 Revival 专属任务</p>';
    }

    function renderBoards() {
      const q = foldText(boardForm.elements.q.value.trim(), meta.charMap);
      const matches = boards.filter((row) => !q || nativeQuestSearchText(row, meta.charMap).includes(q));
      boardStatus.textContent = `${matches.length} / ${boards.length} 条布告栏生成配置`;
      boardGrid.innerHTML = matches.slice(0, boardShown).map((row) => {
        const levels = row.max_level == null ? (row.min_level == null ? "—" : `≥${row.min_level}`)
          : row.min_level == null ? `≤${row.max_level}` : `${row.min_level}–${row.max_level}`;
        return `<article class="serverQuestCard">
          <header>${primaryText(row.boardZh, row.board_id)}</header>
          <div class="serverQuestArea">${primaryText(row.areaZh, row.area)}</div>
          <div class="chipRow"><span class="tag">${esc(questKindLabel(row.type))}</span>
            ${row.allow_area_orders ? '<span class="tag">区域指令</span>' : ""}
            ${row.allow_normal_quests ? '<span class="tag">普通布告栏</span>' : ""}</div>
          <div class="serverQuestRewards">
            <span>等级 <b>${esc(levels)}</b></span>
            <span>生成 <b>${esc(row.min_quests)}–${esc(row.max_quests)}</b></span>
            <span>敌人节点 <b>${esc(row.enemyNodes ?? "—")}</b></span>
            <span>采集节点 <b>${esc(row.gatherNodes ?? "—")}</b></span>
          </div>
          ${row.stageId ? questMapLink(serverKey, "📍 地图", { stage: row.stageId }) : ""}
        </article>`;
      }).join("") || '<p class="cardSub">没有匹配的记录</p>';
      boardMore.hidden = matches.length <= boardShown;
    }

    function syncSubTab() {
      eventsBox.hidden = subTab !== "events";
      boardsBox.hidden = subTab !== "boards";
      panel.querySelectorAll("[data-revival-subtabs] [data-sub]").forEach((b) => {
        b.classList.toggle("on", b.dataset.sub === subTab);
      });
    }

    panel.querySelector("[data-revival-subtabs]")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-sub]");
      if (!btn) return;
      subTab = btn.dataset.sub;
      syncSubTab();
    });
    panel.querySelector("[data-custom-cats]")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-ccat]");
      if (!btn) return;
      customCat = btn.dataset.ccat;
      panel.querySelectorAll("[data-custom-cats] [data-ccat]").forEach((b) => {
        b.classList.toggle("on", b.dataset.ccat === customCat);
      });
      renderCustomQuests();
    });
    customForm.addEventListener("submit", (e) => e.preventDefault());
    customForm.addEventListener("input", renderCustomQuests);
    boardForm.addEventListener("submit", (e) => e.preventDefault());
    boardForm.addEventListener("input", () => { boardShown = 36; renderBoards(); });
    boardMore.addEventListener("click", () => { boardShown += 36; renderBoards(); });
    syncSubTab();
    renderCustomQuests();
    renderBoards();
    return () => {};
  }

  let rows = native.boardQuests || native.worldFlags;
  let shown = 36;
  let sourceTime = native.capturedAt;
  let sourceLabel = "同步快照";
  let fetched = false;
  const seasons = rising ? [...new Set(rows.map(({ season }) => season?.split(".")[0]).filter(Boolean))].sort() : [];
  const extEventLink = legacy && meta.links?.legacyNews
    ? `<a class="chip" href="${esc(meta.links.legacyNews)}" target="_blank" rel="noreferrer">查看 Legacy 官方活动公告 ↗</a>`
    : rising && meta.links?.risingNews
      ? `<a class="chip" href="${esc(meta.links.risingNews)}" target="_blank" rel="noreferrer">查看 Rising Discord Live News ↗</a>`
      : "";
  panel.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <p class="cardSub" style="margin:0">${NATIVE_NOTES[serverKey]}</p>
      ${extEventLink}
    </div>
    <form class="catalogueFilters nativeQuestFilters">
      <label class="catalogueQuery">关键词<input type="search" name="q" placeholder="名称 / 区域 / 编号"></label>
      ${rising ? `<label>赛季<select name="season"><option value="">全部赛季</option>
        ${seasons.map((season) => catalogueOption(season, season)).join("")}</select></label>` : ""}
      ${legacy ? '<button type="button" data-refresh-board>🔄 刷新实时布告栏</button>' : ""}
    </form>
    <p class="cardSub" data-native-status aria-live="polite"></p>
    <div class="nativeQuestGrid"></div>
    <button type="button" class="nativeQuestMore" hidden>显示更多</button>`;
  const form = panel.querySelector("form");
  const status = panel.querySelector("[data-native-status]");
  const grid = panel.querySelector(".nativeQuestGrid");
  const more = panel.querySelector(".nativeQuestMore");
  const refresh = panel.querySelector("[data-refresh-board]");

  function card(row) {
    if (legacy) {
      return `<article class="serverQuestCard">
        <header>${primaryText(row.nameZh, row.quest_name)}</header>
        <div class="serverQuestArea">${primaryText(row.areaZh, row.area_name)}</div>
        <div class="chipRow"><span class="tag">${esc(questKindLabel(row.quest_type))}</span>
          <span class="tag">Lv. ${esc(row.level ?? "—")}</span><span class="tag">#${esc(row.quest_id)}</span></div>
        <div class="serverQuestTarget">${primaryText(row.targetZh, row.target_name)} <span>×${esc(row.count)}</span></div>
        <div class="serverQuestRewards">${[["XP", row.reward_xp], [walletLabel(1), row.reward_g], [walletLabel(2), row.reward_r], ["AP", row.reward_ap]]
          .map(([key, value]) => `<span>${key} <b>${esc(value ?? "—")}</b></span>`).join("")}</div>
      </article>`;
    }
    const related = row.questId
      ? `<a class="chip" href="${esc(questHash(serverKey, { id: row.questId, group: row.questGroup }))}">任务 #${esc(row.questId)}</a>`
      : row.chapter ? `<a class="chip" href="${esc(buildHash(`/s/${serverKey}/quests`, { group: row.chapter }))}">${esc(data.groupLabels[row.chapter])}主线</a>` : "";
    return `<article class="serverQuestCard">
      <header>${primaryText(row.nameZh, row.name)}</header>
      <div class="serverQuestArea">${primaryText(row.areaZh, row.area)}</div>
      <div class="chipRow"><span class="tag">${esc(row.season)}</span><span class="tag">Flag ${esc(row.flagNo)}</span>
        <span class="tag">QuestNo ${esc(row.questNo)}</span></div>
      <p>${esc(row.descZh || row.description)}${row.descZh ? `<small class="catalogueSub">${esc(row.description)}</small>` : ""}</p>
      <div class="chipRow">${related}${row.block ? questMapLink(serverKey, "📍 地图定位", { block: row.block, stage: row.stageId }) : ""}</div>
    </article>`;
  }

  function render() {
    const query = foldText(form.elements.q.value.trim(), meta.charMap);
    const season = form.elements.season?.value;
    const matches = rows.filter((row) => (!season || row.season?.split(".")[0] === season) &&
      (!query || nativeQuestSearchText(row, meta.charMap).includes(query)));
    const expiry = legacy && rows.reduce((first, row) => row.distribution_end &&
      (!first || row.distribution_end < first) ? row.distribution_end : first, "");
    const timing = legacy ? ` · ${sourceLabel} ${formatDate(sourceTime)}${expiry ? ` · 最早到期 ${formatDate(expiry)}` : ""}` : "";
    status.textContent = `${matches.length} / ${rows.length} 条${timing}`;
    grid.innerHTML = matches.slice(0, shown).map(card).join("") || '<p class="cardSub">没有匹配的记录</p>';
    more.hidden = matches.length <= shown;
  }

  async function refreshBoard() {
    fetched = true;
    refresh.disabled = true;
    status.textContent = "正在读取 LegacyDDON 实时布告栏…";
    try {
      const res = await fetch("/api/legacy-boardquests", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      const payload = await res.json();
      if (!res.ok || !payload.ok || !Array.isArray(payload.quests)) throw new Error("Invalid board response");
      if (!panel.isConnected) return;
      const monsters = lookupEnglish(meta.monsters);
      const items = lookupEnglish(meta.itemNames);
      rows = payload.quests.map((row) => {
        const targetKey = nameKey(row.target_name);
        const targetZh = row.quest_type === "Hunt" ? native.targetTitles[targetKey] || monsters(targetKey)
          : meta.itemNames[row.target]?.zh || items(targetKey);
        return { ...row, nameZh: native.titles[row.quest_id], areaZh: native.areaNames[row.area_id], targetZh };
      });
      sourceTime = payload.fetchedAt;
      sourceLabel = "实时读取";
    } catch {
      sourceLabel = "刷新失败，显示上次读取";
    } finally {
      refresh.disabled = false;
      if (panel.isConnected) render();
    }
  }

  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", () => { shown = 36; render(); });
  more.addEventListener("click", () => { shown += 36; render(); });
  refresh?.addEventListener("click", refreshBoard);
  render();
  return () => { if (legacy && !fetched) void refreshBoard(); };
}

// Both the global search and the quest catalogue use the same folded rows.
// Duplicate quest IDs keep all candidates, in source order.
export const questIndex = snapshotIndex((meta, craft, data, equipment) => {
  const { quests } = data;
  const entries = quests.map((quest) => ({ quest, hay: questSearchText(meta, craft, quest, equipment) }));
  const questById = new Map();
  for (const quest of quests) {
    if (!questById.has(quest.id)) questById.set(quest.id, []);
    questById.get(quest.id).push(quest);
  }
  return { entries, questById };
});

export async function renderQuestsView(root, meta, serverKey, query) {
  const [data, equipment, craft, mapMeta] = await Promise.all([loadQuests(), loadEquipment(), loadCraft(), loadMapMeta()]);
  if (!root.isConnected) return;
  const { typeLabels, groupLabels, areaLabels, quests } = data;
  const types = { native: NATIVE_TABS[serverKey], ...typeLabels, all: "全部" };
  const { entries, questById } = questIndex(meta, craft, data, equipment);
  const keyOf = ({ quest }) => `${quest.type}:${quest.group}:${quest.id}`;

  const candidates = questById.get(query.get("open")) || [];
  const target = candidates.find((quest) => quest.group === query.get("group")) || candidates[0];
  const startingGroup = query.get("group");
  const withLegacySpawns = serverKey === "legacy" && query.get("variant") === "quest";
  let type = query.get("custom") && serverKey === "revival"
    ? "native"
    : target?.type || quests.find((quest) => quest.group === startingGroup)?.type ||
      (withLegacySpawns ? "world" : query.get("q") ? "all" : "native");
  root.innerHTML = `<div class="wrap catalogue">
    <h2>${esc(meta.servers[serverKey].label)} · 任务图鉴</h2>
    <div class="pills catalogueTabs" role="group" aria-label="任务类型">${Object.entries(types).map(([key, label]) =>
      `<button type="button" class="pill ${key === type ? "on" : ""}" data-type="${key}" aria-pressed="${key === type}">${label}</button>`
    ).join("")}</div>
    <section data-native-quests></section>
    <section data-shared-quests>
    <p class="cardSub">主线、世界与个人任务（含 25 个原版官服历史季节活动）取自全季解包资料，三服共用参考，不代表各服当前实时开放状态；本服专属与限时活动请看上方「${esc(NATIVE_TABS[serverKey])}」。</p>
    <form class="catalogueFilters">
      <label class="catalogueQuery">关键词<input type="search" name="q" placeholder="任务名 / NPC / 奖励 / 描述 / ID"></label>
      <label>章节 / 区域 / 分组<select name="group"></select></label>
      ${catalogueRange("lv", "推荐等级")}
      ${serverKey === "legacy" ? '<label class="questSpawnCheck"><input type="checkbox" name="legacySpawn">仅看本服含任务怪</label>' : ""}
    </form>
    <p class="cardSub" data-catalogue-status aria-live="polite"></p>
    <div class="tableWrap"><table class="catalogueList questList">
      <colgroup><col><col><col><col><col></colgroup>
      <thead><tr><th>任务</th><th>类型与分组</th><th>推荐等级</th><th>接取 NPC 与地点</th><th>标记</th></tr></thead><tbody></tbody>
    </table></div>${cataloguePager()}
    </section>
  </div>`;

  function stageName(npc) {
    const stage = npc.stageId && stageDisplayName(meta, npc.stageId);
    return stage?.zh || stage?.ja || stage?.en || npc.stageName;
  }

  function linkTask(id, quest, label) {
    if (!id) return "";
    const candidates = questById.get(String(id)) || [];
    const target = candidates.find((other) => other.type === quest.type && other.group === quest.group) ||
      candidates.find((other) => other.type === quest.type) || candidates[0];
    return target ? `<a class="chip" href="${esc(questHash(serverKey, target))}">${label} ${esc(target.nameZh || target.name)}</a>`
      : `<span class="tag">${label} #${esc(id)}</span>`;
  }

  function rewardHtml(reward) {
    const { gear, label } = rewardDisplay(meta, craft, equipment, reward);
    const href = gear ? equipmentHash(serverKey, gear, reward.id)
      : reward.id ? buildHash(`/s/${serverKey}/materials`, { q: label, open: reward.id }) : "";
    const content = `${esc(label)}${reward.amount != null ? ` <b>×${esc(reward.amount)}</b>` : ""}`;
    return href ? `<a class="chip" href="${esc(href)}">${content}</a>` : `<span class="chip">${content}</span>`;
  }

  function rewardsHtml(rewards) {
    return rewards.map(({ type: key, pools }) =>
      `<div class="questReward"><b>${esc(REWARD_LABELS[key] || key)}</b>
        ${pools.map((pool) => `<div class="chipRow">${pool.map(rewardHtml).join("")}</div>`).join("")}
      </div>`).join("") || "—";
  }

  function detailHtml({ quest }) {
    const { npc } = quest;
    const mapLink = (label, params) => questMapLink(serverKey, label, params);
    const matches = serverKey === "legacy" ? quest.legacyQuestSpawns : [];
    const npcLocation = npc.stageId && mapMeta.stageToBlock[npc.stageId]
      ? mapLink("📍 地图定位", { stage: npc.stageId }) : "";
    const questLocations = matches.map(([stage, count]) => mapLink(
      matches.length > 1 ? `📍 本服任务怪地图 · ${stageDisplayName(meta, stage).label}（${count}）` : "📍 本服任务怪地图",
      { variant: "quest", stage, quest: quest.id, area: quest.area },
    )).join("");
    const unlocks = [
      ["教程", quest.unlocks.tutorials], ["玩法", quest.unlocks.contents],
    ].map(([label, list]) => list?.length ? `<div><b>${label}</b><ul>${list.map((value) => `<li>${esc(value)}</li>`).join("")}</ul></div>` : "").join("");
    return `<div class="detailBox catalogueDetail">
      <div class="detailHeadBar"><div>${primaryText(quest.nameZh, quest.name)}</div><span class="cardSub">ID ${esc(quest.id)} · ${esc(quest.groupLabel)}</span></div>
      <div class="catalogueLocation">
        <b>接取 NPC</b> ${esc(npc.zh || npc.name || "—")}
        ${npc.zh && npc.name && npc.zh !== npc.name ? `<span class="cardSub">（${esc(npc.name)}）</span>` : ""}
        ${stageName(npc) ? `<span> · ${esc(stageName(npc))}</span>` : ""}
        <div class="chipRow">${npcLocation}${questLocations}</div>
      </div>
      <div class="chipRow">${linkTask(quest.prev, quest, "前置任务")}${linkTask(quest.next, quest, "后续任务")}</div>
      ${quest.minAr || quest.conds.length ? `<h3>接取条件</h3><ul>
        ${quest.minAr ? `<li>${esc(areaLabels[quest.area] || "区域")}等级 ${esc(quest.minAr)}</li>` : ""}
        ${quest.conds.map(({ type: key, ...params }) => `<li>${esc([CONDITIONS[key] || key, ...Object.values(params).map((v) => areaLabels[v] || v)].join(" · "))}</li>`).join("")}
      </ul>` : ""}
      ${quest.descZh || quest.desc ? `<h3>任务描述</h3><p class="questDescription">${esc(quest.descZh || quest.desc)}
        ${quest.descZh && quest.desc ? `<small class="catalogueSub">${esc(quest.desc)}</small>` : ""}</p>` : ""}
      ${quest.stepsZh.length || quest.steps.length ? `<h3>步骤</h3><ol>${(quest.stepsZh.length ? quest.stepsZh : quest.steps)
        .map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
        ${quest.stepsZh.length && quest.steps.length ? `<details class="questOriginal"><summary>英文步骤</summary><ol>${quest.steps
          .map((step) => `<li>${esc(step)}</li>`).join("")}</ol></details>` : ""}` : ""}
      ${unlocks ? `<h3>解锁内容</h3>${unlocks}` : ""}
      <h3>等级变体与奖励</h3>
      <table class="catalogueStats questStats"><thead><tr>
        <th>等级</th><th>最低 IR</th><th>XP</th><th>${walletLabel(1)}</th><th>${walletLabel(2)}</th><th>AP</th><th>JP</th><th>PP</th><th>奖励物品</th>
      </tr></thead><tbody>${quest.variants.map((variant) => `<tr>
        <td>${esc(variant.lv)}${variant.bounty ? "<small>赏金</small>" : ""}</td>
        ${[variant.minIr, variant.xp, variant.gold, variant.rift, variant.ap, variant.jp, variant.pp]
          .map((value) => `<td>${esc(value)}</td>`).join("")}
        <td>${rewardsHtml(variant.rewards)}</td></tr>`).join("")}</tbody></table>
    </div>`;
  }

  const nativePanel = root.querySelector("[data-native-quests]");
  const sharedPanel = root.querySelector("[data-shared-quests]");
  const openNative = mountNativeQuests(nativePanel, meta, serverKey, data, query);
  const form = sharedPanel.querySelector("form");
  const show = bindCatalogueTable(sharedPanel, {
    columns: 5, detailHtml, keyOf, emptyLabel: "没有匹配的任务",
    rowHtml({ quest }, open) {
      const tags = [quest.repeat ? "可重复" : "", quest.variants.some((variant) => variant.bounty) ? "赏金" : ""].filter(Boolean);
      if (serverKey === "legacy" && quest.legacyQuestSpawns.length) tags.push("✓ Legacy 任务怪点位");
      return `<td><button type="button" class="catalogueToggle" data-catalogue-toggle aria-expanded="${open}">${esc(quest.nameZh || quest.name)}</button>
          ${quest.nameZh && quest.name !== quest.nameZh ? `<small>${esc(quest.name)}</small>` : ""}</td>
        <td><b>${esc(typeLabels[quest.type])}</b><small>${esc(quest.groupLabel)}</small></td>
        <td>${valueRange(quest.variants.map((variant) => variant.lv))}</td>
        <td>${esc(quest.npc.zh || quest.npc.name || "—")}<small>${esc(stageName(quest.npc))}</small></td>
        <td>${tags.map((tag) => `<span class="tag">${tag}</span>`).join(" ") || "—"}</td>`;
    },
  });

  function updateGroups() {
    const available = new Set(quests.filter((quest) => type === "all" || quest.type === type).map((quest) => quest.group));
    form.elements.group.innerHTML = '<option value="">全部分组</option>' +
      Object.entries(groupLabels).filter(([key]) => available.has(key)).map(([key, label]) => catalogueOption(key, label)).join("");
  }
  function filter(open = "") {
    const { q, group, lvMin, lvMax, legacySpawn } = Object.fromEntries(new FormData(form));
    const term = foldText(q.trim(), meta.charMap);
    show(entries.filter((entry) => keyOf(entry) === open || (
      (type === "all" || entry.quest.type === type) && (!group || group === entry.quest.group) &&
      (!legacySpawn || entry.quest.legacyQuestSpawns.length > 0) &&
      (!term || entry.hay.includes(term)) && entry.quest.variants.some(({ lv }) => inCatalogueRange(lv, lvMin, lvMax))
    )), open);
  }

  const tabs = root.querySelector(".catalogueTabs");
  function showTab() {
    nativePanel.hidden = type !== "native";
    sharedPanel.hidden = type === "native";
    if (type === "native") openNative();
  }
  tabs.addEventListener("click", (event) => {
    const button = event.target.closest("[data-type]");
    if (!button) return;
    type = button.dataset.type;
    for (const tab of tabs.querySelectorAll("[data-type]")) {
      tab.classList.toggle("on", tab === button);
      tab.setAttribute("aria-pressed", String(tab === button));
    }
    showTab();
    if (type !== "native") {
      updateGroups();
      filter();
    }
  });
  updateGroups();
  if (withLegacySpawns) form.elements.legacySpawn.checked = true;
  if (query.get("group") && Object.hasOwn(groupLabels, query.get("group"))) form.elements.group.value = query.get("group");
  form.elements.q.value = query.get("q") || "";
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", () => filter());
  showTab();
  if (type !== "native") filter(target ? keyOf({ quest: target }) : "");
}
