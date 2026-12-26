import { withNewsFallback } from "./news-feed.js";
import { normalizeStatus, STATUS_URLS } from "./status.js";
import { esc } from "./ui.js";

const SERVER_CARDS = [
  {
    id: "revival",
    label: "DDON Revival",
    subtitle: "live.ddon.org · 最大私服",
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

async function fetchStatus(card) {
  async function fetchOne(url, proxy) {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return normalizeStatus(card.id, await res.json(), proxy);
  }
  let status;
  try {
    status = await fetchOne(`/api/${card.id}`, true);
  } catch (err) {
    // Revival disallows direct browser requests.
    if (card.id === "revival") throw err;
    status = await fetchOne(STATUS_URLS[card.id], false);
  }

  const { online, channels, worlds, updated } = status;
  if (channels) {
    return { online, chips: channels.map(c => `CH${c.channel} <b>${c.players}</b>`) };
  }
  if (worlds) {
    const chips = worlds.map(r =>
      `${esc(r.name + r.brief.replace(/^World\s*/i, " "))} <b>${r.players}/${r.capacity ?? "—"}</b>`
    );
    const { address, port } = worlds[0];
    return { online, chips, note: address && port ? `${address}:${port}` : address };
  }
  return { online, note: updated ? `更新于 ${updated}` : "" };
}

export function renderHome(root, meta, navigate) {
  const srvMeta = meta.servers || {};
  const links = meta.links || {};

  const renderNewsHtml = (news, live = false) => {
    const entries = news?.entries || [];
    const header = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="serverCardTitle" style="font-size:14px">官方公告</span>
        <span class="spacer"></span>
        <span class="cardSub">${news?.fetchedAt ? `${live ? "读取于" : "快照于"} ${new Date(news.fetchedAt).toLocaleString()}` : ""}</span>
      </div>`;
    if (entries.length === 0) {
      return `${header}<div class="cardSub" style="margin-top:6px">暂未拉取到公告条目。</div>`;
    }
    const items = entries
      .slice(0, 8)
      .map(
        (e) => `
      <a class="newsItem" href="${esc(e.url)}" target="_blank" rel="noreferrer">
        <span class="newsDate">${esc(e.date || "")}</span>
        <span class="newsSrc">${esc(e.sourceLabel || "")}${e.cachedAt ? `<small> · 快照 ${esc(new Date(e.cachedAt).toLocaleDateString())}</small>` : ""}</span>
        <span class="newsBody2"><b>${esc(e.title || "")}</b>
          ${e.summary && e.summary !== e.title ? `<span class="newsSum">${esc(e.summary)}</span>` : ""}
        </span>
      </a>`
      )
      .join("");
    const risingTip = links.risingNews
      ? `<div class="chipRow"><span class="tag">Dogma Rising 公告托管于 Discord 实时频道</span><a class="chip" href="${esc(links.risingNews)}" target="_blank" rel="noreferrer">查看 Rising Live News ↗</a></div>`
      : "";
    const warning = news?.errors?.length ? '<div class="cardSub">部分公告来源暂不可用，保留的旧公告已标注快照日期。</div>' : "";
    return `${header}${warning}<div class="newsList">${items}</div>${risingTip}`;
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
          const st = info.stats?.catalogue || info.stats || {};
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
                <span>刷怪记录 ${st.spots || 0}</span>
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
        <div class="footRow"><span>三服数据</span><span>同步于 ${esc(meta.capturedAt || "")}，GitHub Actions 每天自动同步并校验一次。</span></div>
        <div class="footRow"><span>技能表</span><span>来自 <a href="${esc(links.wiki || "#")}" target="_blank" rel="noreferrer">DDON-DPS研究所 Wiki*</a>（抓取于 ${esc(meta.skillsCapturedAt || "")}）。</span></div>
        <div class="footRow"><span>开源与社区</span><span><a href="https://github.com/Leiwenz/ddon-hub" target="_blank" rel="noreferrer">GitHub · Leiwenz/ddon-hub ↗</a> · <button type="button" class="qqCopyBtn" data-copy-qq style="padding:1px 8px;font-size:11.5px">Q群：671957073</button> · <a href="${esc(links.mods || "#")}" target="_blank" rel="noreferrer">Nexus Mods ↗</a></span></div>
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

  let refreshVersion = 0;
  const refreshAll = () => {
    const version = ++refreshVersion;
    for (const card of SERVER_CARDS) {
      const tagEl = root.querySelector(`#status-tag-${card.id}`);
      const bodyEl = root.querySelector(`#status-body-${card.id}`);
      if (tagEl) {
        tagEl.className = "tag";
        tagEl.textContent = "读取中";
      }
      fetchStatus(card)
        .then((res) => {
          if (!root.isConnected || version !== refreshVersion) return;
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
          if (!root.isConnected || version !== refreshVersion) return;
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
        if (box) box.innerHTML = renderNewsHtml(withNewsFallback(payload, meta.news), true);
      }
    })
    .catch(() => {});
}
