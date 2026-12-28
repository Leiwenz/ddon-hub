import { esc, foldText, jobIconHtml, loadSkills, toggleDetail, toast } from "./store.js";

const STORAGE_KEY = "ddon.notes.v1";

function parseNotes(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
    Object.values(parsed).some((value) => typeof value !== "string")) {
    throw new Error("备注文件应为键值均为文本的 JSON 对象");
  }
  return parsed;
}

function readNotes() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw === null ? {} : parseNotes(raw);
}

function parsePct(value) {
  if (!value || value === "-") return -Infinity;
  const m = String(value).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : -Infinity;
}

const DETAIL_STATS = [
  ["dps", "スキル倍率DPS", "%"], ["mult", "合計スキル倍率", "%"], ["cast", "技時間", "s"],
];

function pickDetail(candidates, row, requireStats = false) {
  if (candidates.length === 1 && !requireStats) return candidates[0];
  let best;
  let bestScore = 1;
  for (const detail of candidates) {
    const score = DETAIL_STATS.filter(([field, label, unit]) => {
      const text = (detail.cells?.find((cell) => cell.label === label)?.value || "")
        .normalize("NFKC").replace(/,/g, "").replace(/\.{2,}/g, " ");
      const tokens = text.matchAll(new RegExp(`(?<![\\d.])(-?\\d+(?:\\.\\d+)?)\\s*${unit}`, "g"));
      return [...tokens].some(([, value]) => Number(value) === parsePct(row[field]));
    }).length;
    if (score === bestScore) best = undefined;
    if (score > bestScore) {
      best = detail;
      bestScore = score;
    }
  }
  return best;
}

const skillName = (name) => (name || "").normalize("NFKC").trim().replace(/\s*New$/, "").trim();
// The source occasionally inserts spaces beside a form marker. Keep this
// exact comparison separate from annotations, derived forms and note keys.
const formTitle = (name) => (name || "").replace(/\s*(【[技剛]】)\s*/g, "$1");
const hasAnnotation = (name, base) => Boolean(base && name.startsWith(base) &&
  /^(?:\([^()]+\)|[近中遠]距離|\s)+$/.test(name.slice(base.length).trim()));

export function skillDetailFor(job, row) {
  const details = job.details || [];
  const exact = details.filter((detail) => detail.ja === row.ja);
  if (exact.length) return pickDetail(exact, row);

  const title = formTitle(row.ja);
  const spaced = details.filter(detail => title && formTitle(detail.ja) === title);
  if (spaced.length) return pickDetail(spaced, row);

  const name = skillName(row.ja);
  const sameName = details.filter((detail) => name && skillName(detail.ja) === name);
  if (sameName.length) return pickDetail(sameName, row);

  // A prefix is only a reference when followed by an annotation, not part of a different skill name.
  // Keep special forms (技/剛) and combos distinct; don't prefer a coincidental Chinese name.
  const annotated = details.filter((detail) => hasAnnotation(name, skillName(detail.ja)));
  if (annotated.length) {
    const longest = Math.max(...annotated.map((detail) => skillName(detail.ja).length));
    return pickDetail(annotated.filter((detail) => skillName(detail.ja).length === longest), row);
  }
  // Some detailed tables omit +紅蓮 or split one skill into two subsections with the same
  // translation. Only use those records when the stats distinguish one matching table.
  return pickDetail(details.filter((detail) => {
    const base = skillName(detail.ja);
    return base && (name === `${base}+紅蓮` || (
      row.zh && detail.zh === row.zh && hasAnnotation(base, name)
    ));
  }), row, true);
}

function skillRows(job) {
  const counts = new Map();
  const seen = new Map();
  for (const row of job.summaryRows || []) counts.set(row.ja, (counts.get(row.ja) || 0) + 1);
  return (job.summaryRows || []).map((row, id) => {
    const legacyKey = `${job.noteJob || job.zh}::${row.ja}`;
    if (counts.get(row.ja) === 1) return { row, id, legacyKey, noteKey: legacyKey };
    // Actual duplicate measurements get separate keys. The signature is independent of
    // translation, filtering and sorting; the ordinal only distinguishes identical source rows.
    const signature = JSON.stringify([job.key, row.ja, row.mult, row.cast, row.dps, row.note]);
    const ordinal = seen.get(signature) || 0;
    seen.set(signature, ordinal + 1);
    return { row, id, legacyKey, noteKey: `@row:${signature}:${ordinal}` };
  });
}

// Measurements sharing the same original skill name count together within a job.
export const skillEntryId = (job, row) => job.key + ":" + row.ja;

export async function renderSkillsView(root, meta, serverKey, query, navigate, signal, onEntry) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const skillsData = await loadSkills();
  if (!root.isConnected) return;
  const jobs = skillsData.jobs || [];
  const rowsByJob = new Map(jobs.map((job) => [job.key, skillRows(job)]));
  let notes = {};
  let readFailed = false;

  function reloadNotes() {
    try {
      notes = readNotes();
      readFailed = false;
    } catch {
      readFailed = true;
    }
  }
  reloadNotes();

  async function saveNotes(update, success) {
    const commit = () => {
      const current = readNotes();
      const next = update(current);
      if (!next) {
        notes = current;
        readFailed = false;
        if (root.isConnected) {
          toast("这条备注已在其他标签页更改，请核对后重试", true);
          renderRows();
        }
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      notes = next;
      readFailed = false;
      if (root.isConnected) {
        toast(success);
        renderRows();
      }
    };
    try {
      const locks = window.navigator?.locks;
      if (locks?.request) await locks.request(STORAGE_KEY, commit);
      else commit();
    } catch (err) {
      if (!root.isConnected) return;
      const reason = err?.name === "QuotaExceededError" ? "浏览器存储空间不足" : "本地备注无法读写";
      toast(`${reason}，改动未保存`, true);
    }
  }

  if (signal) {
    const onStorage = event => {
      if (event.key !== null && event.key !== STORAGE_KEY) return;
      reloadNotes();
      if (root.isConnected) renderRows();
    };
    window.addEventListener("storage", onStorage);
    signal.addEventListener("abort", () => window.removeEventListener("storage", onStorage), { once: true });
  }

  const requested = foldText(query.get("job"), meta.charMap);
  const defaultJob = jobs.find((job) => job.key === requested || foldText(job.zh, meta.charMap) === requested)
    || jobs.find((job) => job.key === "hunter") || jobs[0];
  const state = {
    job: defaultJob?.key || "",
    q: "",
    sortKey: "default",
    sortDir: -1,
    selectedId: null,
  };

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">职业技能表 · ${esc(srvInfo.label)}</div>
        <span class="tag">${jobs.length} 职业 · 抓取于 ${esc(skillsData.capturedAt || "")}</span>
        <a class="chip" href="${esc(skillsData.source)}" target="_blank" rel="noreferrer">技能研究 Wiki · 三服共用参考</a>
        <span class="spacer"></span>
        <button type="button" id="skExportBtn">导出本地备注</button>
        <label class="pill" style="margin:0;cursor:pointer">
          导入备注
          <input type="file" id="skImportFile" accept="application/json,.json" style="display:none">
        </label>
      </div>

      <div class="pills" id="skJobs" style="margin-top:10px"></div>
      <div class="searchRow">
        <input class="searchInput" id="skQuery" placeholder="搜索技能日文名、中文名或备注">
        <div class="pills" id="skSorts" style="margin:0">
          <button type="button" class="pill on" data-ssort="default">原序</button>
          <button type="button" class="pill" data-ssort="dps">按 DPS</button>
          <button type="button" class="pill" data-ssort="mult">按倍率</button>
          <button type="button" class="pill" data-ssort="cast">按耗时</button>
        </div>
      </div>
      <div style="margin-bottom:8px"><span class="tag" id="skMeta"></span></div>

      <div class="tableWrap">
        <table>
          <thead>
            <tr>
              <th>技能名</th>
              <th>中文名</th>
              <th class="num">合计倍率</th>
              <th class="num">技时间</th>
              <th class="num">DPS 性能</th>
              <th>备注（可点击修改）</th>
            </tr>
          </thead>
          <tbody id="skTbody"></tbody>
        </table>
      </div>
      <div class="cardSub" id="skNoteStats" style="margin-top:8px"></div>
    </div>
  `;

  const jobsHost = root.querySelector("#skJobs");
  const tbody = root.querySelector("#skTbody");
  const metaEl = root.querySelector("#skMeta");
  const noteStatsEl = root.querySelector("#skNoteStats");

  function currentJobObj() {
    return jobs.find((j) => j.key === state.job) || jobs[0];
  }

  function noteFor({ row, noteKey, legacyKey }) {
    const original = row.zhNote || row.note || "";
    if (Object.hasOwn(notes, noteKey)) {
      // An empty per-row override clears an inherited note only for this row.
      return noteKey !== legacyKey && notes[noteKey] === "" ? original : notes[noteKey];
    }
    return Object.hasOwn(notes, legacyKey) ? notes[legacyKey] : original;
  }

  function renderJobs() {
    jobsHost.innerHTML = jobs
      .map(
        (j) =>
          `<button type="button" class="pill iconLabel ${j.key === state.job ? "on" : ""}" data-job="${esc(j.key)}">${jobIconHtml(j.key)}${esc(j.zh)} <span class="pillCount">${j.summaryRows?.length || 0}</span></button>`
      )
      .join("");
  }

  function renderRows() {
    const job = currentJobObj();
    if (!job) return;
    const q = foldText(state.q.trim(), meta.charMap);
    let rows = rowsByJob.get(job.key).slice();
    if (q) {
      rows = rows.filter((entry) => {
        const { row } = entry;
        return foldText(`${job.zh} ${job.ja} ${row.ja} ${row.zh} ${noteFor(entry)}`, meta.charMap).includes(q);
      });
    }
    if (state.sortKey !== "default") {
      rows.sort((a, b) => {
        const av = parsePct(a.row[state.sortKey]);
        const bv = parsePct(b.row[state.sortKey]);
        return (av - bv) * state.sortDir;
      });
    }

    metaEl.textContent = `${job.zh} (${job.ja}) · 筛出 ${rows.length} / 共 ${job.summaryRows?.length || 0} 个技能（点击任意行展开详表，点击备注列可直接编辑保存）`;
    const customCount = Object.values(notes).filter(Boolean).length;
    noteStatsEl.textContent = readFailed ? "浏览器无法读取本地备注，原数据未被覆盖" : `你的本地自定义备注：${customCount} 条（仅保存在当前浏览器 localStorage）`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">没有匹配的技能</td></tr>`;
      return;
    }

    let html = "";
    for (const entry of rows) {
      const { row: r, id } = entry;
      const open = state.selectedId === id;
      const nText = noteFor(entry);
      html += `
        <tr class="${open ? "on" : ""}" data-skill-row="${id}" data-skill-ja="${esc(r.ja)}">
          <td>${esc(r.ja)}</td>
          <td><b>${esc(r.zh)}</b></td>
          <td class="num">${esc(r.mult || "—")}</td>
          <td class="num">${esc(r.cast || "—")}</td>
          <td class="num"><b>${esc(r.dps || "—")}</b></td>
          <td data-edit-note="${id}" title="点击编辑备注">${nText ? esc(nText) : `<span class="cardSub">点击添加…</span>`}</td>
        </tr>
      `;
      if (open) {
        const det = skillDetailFor(job, r);
        const sections = [];
        if (det) {
          for (const group of [det.cells || [], det.attributes || [], det.detail || []]) {
            for (const c of group) {
              sections.push(
                `<div class="chip"><b>${esc(c.zhLabel || c.label)}：</b><span>${esc(c.zhValue || c.value || "—")}</span></div>`
              );
            }
          }
        }
        html += `
          <tr class="detailRow">
            <td colspan="6">
              <div class="detailBox">
                <div class="detailHeadBar">
                  <b>${esc(r.zh)}</b> <span class="cardSub">${esc(r.ja)}</span>
                </div>
                ${det && det.ja !== r.ja ? `<div class="cardSub">关联详表：${esc(det.zh || det.ja)}（${esc(det.ja)}）</div>` : ""}
                <div class="chipRow" style="margin-top:0">${sections.length ? sections.join("") : `<span class="cardSub">该技能暂无额外详表数据</span>`}</div>
              </div>
            </td>
          </tr>
        `;
      }
    }
    tbody.innerHTML = html;
  }

  jobsHost.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-job]");
    if (!btn) return;
    state.job = btn.getAttribute("data-job");
    state.selectedId = null;
    renderJobs();
    renderRows();
  });

  root.querySelector("#skSorts")?.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-ssort]");
    if (!btn) return;
    const k = btn.getAttribute("data-ssort");
    if (state.sortKey === k && k !== "default") {
      state.sortDir *= -1;
    } else {
      state.sortKey = k;
      state.sortDir = k === "cast" ? 1 : -1;
    }
    root.querySelectorAll("#skSorts .pill").forEach((b) => {
      b.classList.toggle("on", b.getAttribute("data-ssort") === state.sortKey);
    });
    renderRows();
  });

  root.querySelector("#skQuery")?.addEventListener("input", (ev) => {
    state.q = ev.target.value;
    renderRows();
  });

  tbody.addEventListener("click", (ev) => {
    const noteCell = ev.target.closest("[data-edit-note]");
    if (noteCell) {
      const job = currentJobObj();
      const entry = rowsByJob.get(job?.key)?.[Number(noteCell.getAttribute("data-edit-note"))];
      if (!entry) return;
      const { row, noteKey, legacyKey } = entry;
      const before = notes;
      const next = window.prompt(`修改「${row.zh}」备注（留空清除自定义备注）：`, noteFor(entry));
      if (next === null) return;
      const value = next.trim();
      return saveNotes(current => {
        if (current[noteKey] !== before[noteKey] ||
            (!Object.hasOwn(before, noteKey) && current[legacyKey] !== before[legacyKey])) return null;
        if (value || (noteKey !== legacyKey && Object.hasOwn(current, legacyKey))) current[noteKey] = value;
        else delete current[noteKey];
        return current;
      }, "备注已保存");
    }
    toggleDetail(ev.target, "data-skill-row", String(state.selectedId), renderId => {
      state.selectedId = renderId === "" ? null : Number(renderId);
      renderRows();
      if (state.selectedId !== null) {
        const job = currentJobObj();
        const entry = rowsByJob.get(job.key)[state.selectedId];
        if (entry) onEntry?.(skillEntryId(job, entry.row));
      }
    });
  });

  root.querySelector("#skExportBtn")?.addEventListener("click", () => {
    reloadNotes();
    if (readFailed) {
      toast("本地备注无法读取，已取消导出", true);
      return;
    }
    const blob = new Blob([JSON.stringify(notes, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ddon-skill-notes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  root.querySelector("#skImportFile")?.addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const parsed = parseNotes(await file.text());
      if (!root.isConnected) return;
      await saveNotes(current => ({ ...current, ...parsed }), `已导入${Object.keys(parsed).length} 条备注`);
    } catch (err) {
      toast(`导入失败：${err.message}`, true);
    }
  });

  renderJobs();
  renderRows();
}
