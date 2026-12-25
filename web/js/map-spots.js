import { esc, foldText, itemDisplay, monsterDisplayName } from "./store.js";

function addPin(groups, key, pin) {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(pin);
}

// The caller already filtered the block, stage, channel and time. Keep every
// remaining pin, grouping only enemies with the same ID and exact level.
export function indexSpots(meta, craft, state, enemies, gathers, drops) {
  const groups = new Map();
  const byDrop = new Map();
  const byGather = new Map();
  const dropIds = new Map();
  for (const pin of enemies) {
    addPin(groups, `${pin.mid}|${pin.lv}`, pin);
    if (pin.tid == null) continue;
    const tid = String(pin.tid);
    if (!dropIds.has(tid)) {
      dropIds.set(tid, new Set((drops[tid]?.items || []).map(([id]) => String(id))));
    }
    for (const id of dropIds.get(tid)) addPin(byDrop, id, pin);
  }
  for (const pin of gathers) {
    for (const id of new Set(pin.items.map(([id]) => String(id)))) addPin(byGather, id, pin);
  }

  const hasDropFilter = state.highlightDropItem || state.highlightDropTables.size > 0;
  const enemyRows = [...groups].map(([key, pins]) => {
    const { mid, lv } = pins[0];
    const name = monsterDisplayName(meta, mid);
    const matched = pins.filter(pin => pin.matchesHighlight);
    return {
      key, lv, title: name.label, subtitle: name.ja || mid, badge: lv > 0 ? `Lv${lv}` : "—",
      highlighted: matched.length > 0,
      pins: hasDropFilter && matched.length ? matched : pins,
      search: foldText([mid, name.label, name.zh, name.ja, name.en].join(" "), meta.charMap),
    };
  });
  const byPriority = (a, b) => Number(b.highlighted) - Number(a.highlighted) ||
    (a.lv ?? 0) - (b.lv ?? 0) || b.pins.length - a.pins.length;

  function items(groups, gathering) {
    const target = gathering ? state.highlightGatherItem : state.highlightDropItem;
    return [...groups].map(([id, pins]) => {
      const disp = itemDisplay(meta, craft, id);
      return {
        key: `${gathering ? "g" : "d"}:${id}`, title: disp.label, subtitle: disp.jaLabel || `ID ${id}`,
        badge: `${pins.length} ${gathering ? "处" : "怪"}`, highlighted: target === id, pins,
        search: foldText([id, disp.zh, disp.ja, disp.en].join(" "), meta.charMap),
      };
    }).sort(byPriority);
  }

  return {
    enemies: enemyRows.sort(byPriority),
    gather: items(byGather, true),
    items: items(byDrop, false),
  };
}

const EMPTY = { enemies: "敌人刷点", gather: "采集物品", items: "掉落物" };

export function bindSpotList(host, state, meta, focusMarker) {
  const pages = new Map();
  let data = {};
  let rows = [];
  let shown = 0;

  function card(row, index) {
    const page = pages.get(row.key) || 0;
    return `<div class="spotCard ${row.highlighted ? "on" : ""}" data-spot-group="${esc(row.key)}" data-row="${index}">
      <div class="spotCardRow">
        <b>${esc(row.title)}</b>
        <span class="tag ${state.rightTab === "gather" ? "ok" : "accent"}">${esc(row.badge)}</span>
      </div>
      <div class="spotCardRow">
        <span class="cardSub">${esc(row.subtitle)}</span>
        <span class="spotPager">
          <button type="button" data-page="-1" aria-label="上一个点位">◀</button>
          <span data-position>${page + 1}/${row.pins.length}</span>
          <button type="button" data-page="1" aria-label="下一个点位">▶</button>
        </span>
      </div>
    </div>`;
  }

  function nextBatch() {
    const start = shown;
    const count = state.rightTab === "enemies" ? 120 : 140;
    shown = Math.min(rows.length, start + count);
    const html = rows.slice(start, shown).map((row, i) => card(row, start + i)).join("");
    const more = shown < rows.length
      ? `<button type="button" data-spot-more>显示更多（${shown} / ${rows.length}）</button>` : "";
    host.insertAdjacentHTML("beforeend", html + more);
  }

  function render() {
    const { rightTab, spotQuery, lvMin, lvMax } = state;
    const query = foldText(spotQuery.trim(), meta.charMap);
    rows = (data[rightTab] || []).filter(row =>
      (!query || row.search.includes(query)) &&
      (rightTab !== "enemies" || ((lvMin === "" || row.lv >= Number(lvMin)) && (lvMax === "" || row.lv <= Number(lvMax))))
    );
    shown = 0;
    host.scrollTop = 0;
    host.innerHTML = rows.length ? "" : `<div class="empty">当前地图没有匹配的${EMPTY[rightTab]}</div>`;
    if (rows.length) nextBatch();
  }

  host.addEventListener("click", event => {
    const more = event.target.closest("[data-spot-more]");
    if (more) {
      more.remove();
      nextBatch();
      return;
    }
    const item = event.target.closest("[data-spot-group]");
    if (!item) return;
    const row = rows[Number(item.dataset.row)];
    if (!row) return;
    const size = row.pins.length;
    const step = event.target.closest("[data-page]");
    let pos = pages.get(row.key) || 0;
    if (step) {
      pos = (pos + Number(step.dataset.page) + size) % size;
      pages.set(row.key, pos);
      item.querySelector("[data-position]").textContent = `${pos + 1}/${size}`;
    }
    focusMarker(row.pins[pos]);
  });

  function reset(index = {}) {
    data = index;
    pages.clear();
    render();
  }
  return { render, reset };
}
