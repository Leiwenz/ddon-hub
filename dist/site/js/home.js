import { esc } from "./store.js";

const SERVER_CARDS = [
  {
    id: "revival",
    label: "DDON Revival",
    subtitle: "live.ddon.org · 最大私服",
    url: "/api/revival",
    type: "proxy",
    links: (links) => [
      ["官网", links.revival],
      ["排行榜", links.revivalLeaderboard],
      ["官方 Wiki", links.revivalWiki],
      ["怎么玩", links.revivalHowToPlay],
    ],
  },
  {
    id: "rising",
    label: "DDO Rising",
    subtitle: "dogmarising.netlify.app · 新私服",
    url: "/api/rising",
    fallbackUrl: "https://dogmarising.netlify.app/.netlify/functions/status",
    type: "single",
    links: (links) => [
      ["官网", links.rising],
      ["Live News", links.risingNews],
      ["怎么玩", links.risingHowToPlay],
      ["地图", links.risingMap],
      ["Discord", links.risingDiscord],
    ],
  },
  {
    id: "legacy",
    label: "LegacyDDON",
    subtitle: "legacyddon.com · 现代化重制",
    url: "/api/legacy",
    fallbackUrl: "https://legacyddon.com/rpc/status",
    type: "worlds",
    links: (links) => [
      ["官网", links.legacy],
      ["公告", links.legacyNews],
      ["地图", links.legacyMap],
      ["物品检索", links.legacyItemSearch],
      ["板任务", links.legacyBoardQuests],
      ["日文 Wiki", links.legacyJpWiki],
    ],
  },
];

function legacyRows(payload) {
  if (!Array.isArray(payload)) return [];
  return payload.filter((r) => Number.isFinite(onlineCount(r?.LoginNum))).map((r) => ({
    name: String(r.Name || "World"),
    brief: String(r.Brief || "").trim(),
    players: onlineCount(r.LoginNum),
    capacity: Number(r.MaxLoginNum) || 0,
    traffic: String(r.TrafficName || "").trim(),
    address: String(r.Addr || ""),
    port: Number(r.Port) || 0,
  }));
}

function onlineCount(raw) {
  const count = typeof raw === "number" || (typeof raw === "string" && raw.trim()) ? Number(raw) : NaN;
  return count >= 0 && Number.isFinite(count) ? count : NaN;
}

async function fetchStatus(card) {
  const fetchOne = async (u) => {
    const res = await fetch(u, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  let payload;
  try {
    payload = await fetchOne(card.url);
  } catch (err) {
    if (!card.fallbackUrl) throw err;
    payload = await fetchOne(card.fallbackUrl);
  }

  if (card.type === "proxy") {
    if (!payload || payload.ok !== true) throw new Error(payload?.error || "代理返回失败");
    const online = onlineCount(payload.online);
    if (!Number.isFinite(online)) throw new Error("缺少有效 online 字段");
    return {
      online,
      chips: (payload.channels || []).map((c) => `CH${c.channel} <b>${c.players}</b>`),
      note: "",
    };
  }
  if (card.type === "worlds") {
    const rows =
      payload?.ok === true && Array.isArray(payload.worlds) ? payload.worlds : legacyRows(payload);
    if (!rows.length) throw new Error("上游没有可用世界");
    const total = rows.reduce((s, r) => s + r.players, 0);
    const chips = rows.map(
      (r) => `${esc(r.name + String(r.brief || "").replace(/^World\s*/i, " "))} <b>${r.players}/${r.capacity}</b>`
    );
    const first = rows[0];
    const note = first?.address ? `${first.address}${first.port ? `:${first.port}` : ""}` : "";
    return { online: total, chips, note };
  }
  const online = onlineCount(payload?.online);
  if (!Number.isFinite(online)) throw new Error("缺少 online 字段");
  return {
    online,
    chips: [],
    note: payload?.updated ? `更新于 ${payload.updated}` : "",
  };
}

export function renderHome(root, meta, navigate) {
  const srvMeta = meta.servers || {};
  const links = meta.links || {};

  const renderNewsHtml = (news) => {
    const entries = news?.entries || [];
    const header = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="serverCardTitle" style="font-size:14px">官方公告</span>
        <span class="spacer"></span>
        <span class="cardSub">${news?.fetchedAt ? `${new Date(news.fetchedAt).toLocaleString()} 更新` : ""}</span>
      </div>`;
    if (entries.length === 0) {
      return `${header}<div class="cardSub" style="margin-top:6px">暂未拉取到公告条目。</div>`;
    }
    const items = entries
      .slice(0, 6)
      .map(
        (e) => `
      <a class="newsItem" href="${esc(e.url)}" target="_blank" rel="noreferrer">
        <span class="newsDate">${esc(e.date || "")}</span>
        <span class="newsSrc">${esc(e.sourceLabel || "")}</span>
        <span class="newsBody2"><b>${esc(e.title || "")}</b>
          ${e.summary && e.summary !== e.title ? `<span class="newsSum">${esc(e.summary)}</span>` : ""}
        </span>
      </a>`
      )
      .join("");
    const risingTip = links.risingNews
      ? `<div class="chipRow"><span class="tag">Dogma Rising 公告托管于 Discord 实时频道</span><a class="chip" href="${esc(links.risingNews)}" target="_blank" rel="noreferrer">查看 Rising Live News ↗</a></div>`
      : "";
    return `${header}<div class="newsList">${items}</div>${risingTip}`;
  };

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:4px">
        <div>
          <div style="font-size:18px;font-weight:700">选择要查阅的 DDON 私服</div>
          <div class="cardSub">点击任意服务器卡片进入该服专属的互动地图、敌人、素材与配方图鉴；下方小链接可直达各服官网与工具</div>
        </div>
        <div class="spacer"></div>
        <button type="button" id="refreshLiveBtn">刷新实时状态</button>
      </div>

      <div class="serverGrid" id="homeServers">
        ${SERVER_CARDS.map((card) => {
          const info = srvMeta[card.id] || {};
          const st = info.stats || {};
          const varCount = info.variants ? Object.keys(info.variants).length : 1;
          const cardLinks = card
            .links(links)
            .filter(([, u]) => Boolean(u))
            .map(
              ([lbl, u]) =>
                `<a class="chip" href="${esc(u)}" target="_blank" rel="noreferrer" data-ext="1">${esc(lbl)} ↗</a>`
            )
            .join("");
          return `
            <div class="serverCard" data-enter-server="${esc(card.id)}">
              <div class="serverCardHead">
                <span class="serverCardTitle">${esc(card.label)}</span>
                <span class="serverCardSub">${esc(card.subtitle)}</span>
                <span class="spacer"></span>
                <span class="tag" id="status-tag-${esc(card.id)}">读取中</span>
              </div>
              <div id="status-body-${esc(card.id)}">
                <span class="bigNum">—</span><span class="unit">人在线</span>
              </div>
              <div class="serverStatsRow">
                <span class="tag accent">${varCount} 个玩法/频道</span>
                <span>怪物 ${st.monsters || 0}</span>
                <span>地点 ${st.locations || 0}</span>
                <span>生成点 ${st.spots || 0}</span>
              </div>
              <div class="chipRow" data-ext-row="1">${cardLinks}</div>
              <div class="serverCardEnter">
                <span class="cardSub">数据源：${esc(info.declaredIn || "")}</span>
                <span class="enterHint">进入资料中心 →</span>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <h2>官方公告</h2>
      <div class="card" id="homeNews">${renderNewsHtml(meta.news)}</div>

      <div class="foot">
        <div class="footRow"><span>三服数据</span><span>同步于 ${esc(meta.capturedAt || "")}，每日由 GitHub Actions 自动更新校验。</span></div>
        <div class="footRow"><span>技能表</span><span>来自 <a href="${esc(links.wiki || "#")}" target="_blank" rel="noreferrer">DDON-DPS研究所 Wiki*</a>（抓取于 ${esc(meta.skillsCapturedAt || "")}）。</span></div>
        <div class="footRow"><span>开源与社区</span><span><a href="https://github.com/Leiwenz/ddon-hub" target="_blank" rel="noreferrer">GitHub · Leiwenz/ddon-hub ↗</a> · <button type="button" class="qqCopyBtn" data-copy-qq style="padding:1px 8px;font-size:11.5px">💬 玩家交流 QQ 群：671957073（点击复制）</button> · <a href="${esc(links.mods || "#")}" target="_blank" rel="noreferrer">Nexus Mods ↗</a></span></div>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-enter-server]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target.closest("a[data-ext]")) return;
      const srv = el.getAttribute("data-enter-server");
      navigate(`#/s/${srv}`);
    });
  });

  const refreshAll = () => {
    for (const card of SERVER_CARDS) {
      const tagEl = root.querySelector(`#status-tag-${card.id}`);
      const bodyEl = root.querySelector(`#status-body-${card.id}`);
      if (tagEl) {
        tagEl.className = "tag";
        tagEl.textContent = "读取中";
      }
      fetchStatus(card)
        .then((res) => {
          if (!root.isConnected) return;
          if (tagEl) {
            tagEl.className = "tag ok";
            tagEl.textContent = "实时";
          }
          if (bodyEl) {
            const chipsHtml = res.chips?.length
              ? `<div class="chipRow">${res.chips.map((c) => `<span class="chip">${c}</span>`).join("")}</div>`
              : "";
            const noteHtml = res.note ? `<div class="cardSub" style="margin-top:6px">${esc(res.note)}</div>` : "";
            bodyEl.innerHTML = `<span class="bigNum">${esc(String(res.online))}</span><span class="unit">人在线</span>${chipsHtml}${noteHtml}`;
          }
        })
        .catch((err) => {
          if (!root.isConnected) return;
          if (tagEl) {
            tagEl.className = "tag err";
            tagEl.textContent = "取不到";
          }
          if (bodyEl) {
            bodyEl.innerHTML = `<div class="cardSub">${esc(err?.message || "读取失败")}</div>`;
          }
        });
    }
  };

  refreshAll();
  root.querySelector("#refreshLiveBtn")?.addEventListener("click", refreshAll);

  fetch("/api/news", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((payload) => {
      if (!root.isConnected) return;
      if (payload?.ok === true && Array.isArray(payload.entries) && payload.entries.length > 0) {
        const box = root.querySelector("#homeNews");
        if (box) box.innerHTML = renderNewsHtml(payload);
      }
    })
    .catch(() => {});
}
