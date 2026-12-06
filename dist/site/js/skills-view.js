import { esc, foldText, jobIconHtml, loadSkills, renderAnchored, toast } from "./store.js";

const STORAGE_KEY = "ddon.notes.v1";

function parseNotes(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
    Object.values(parsed).some((value) => typeof value !== "string")) {
    throw new Error("备注文件应为键值均为文本的 JSON 对象");
  }
  return parsed;
}

function loadNotes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseNotes(raw) : {};
  } catch {
    return {};
  }
}

function saveNotes(notes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // ignore quota errors
  }
}

function parsePct(value) {
  if (!value || value === "-") return -Infinity;
  const m = String(value).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : -Infinity;
}

export async function renderSkillsView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const skillsData = await loadSkills();
  if (!root.isConnected) return;
  const jobs = skillsData.jobs || [];
  let notes = loadNotes();

  const requested = foldText(query.get("job"), meta.charMap);
  const defaultJob = jobs.find((job) => job.key === requested || foldText(job.zh, meta.charMap) === requested)
    || jobs.find((job) => job.key === "hunter") || jobs[0];
  const state = {
    job: defaultJob?.key || "",
    q: "",
    sortKey: "default",
    sortDir: -1,
    selectedJa: null,
  };

  root.innerHTML = `
    <div class="wrap">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:17px;font-weight:700">职业技能表 · ${esc(srvInfo.label)}</div>
        <span class="tag">${jobs.length} 职业 · 抓取于 ${esc(skillsData.capturedAt || "")}</span>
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

  function noteFor(job, row) {
    const key = `${job.noteJob || job.zh}::${row.ja}`;
    if (Object.prototype.hasOwnProperty.call(notes, key)) return notes[key];
    return row.zhNote || row.note || "";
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
    let rows = (job.summaryRows || []).slice();
    if (q) {
      rows = rows.filter((r) => {
        const n = noteFor(job, r);
        return foldText(`${job.zh} ${job.ja} ${r.ja} ${r.zh} ${n}`, meta.charMap).includes(q);
      });
    }
    if (state.sortKey !== "default") {
      rows.sort((a, b) => {
        const av = parsePct(a[state.sortKey]);
        const bv = parsePct(b[state.sortKey]);
        return (av - bv) * state.sortDir;
      });
    }

    metaEl.textContent = `${job.zh} (${job.ja}) · 筛出 ${rows.length} / 共 ${job.summaryRows?.length || 0} 个技能（点击任意行展开详表，点击备注列可直接编辑保存）`;
    const customCount = Object.keys(notes).length;
    noteStatsEl.textContent = `你的本地自定义备注：${customCount} 条（仅保存在当前浏览器 localStorage）`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty">没有匹配的技能</td></tr>`;
      return;
    }

    let html = "";
    for (const r of rows) {
      const open = state.selectedJa === r.ja;
      const nText = noteFor(job, r);
      html += `
        <tr class="${open ? "on" : ""}" data-skill-ja="${esc(r.ja)}">
          <td>${esc(r.ja)}</td>
          <td><b>${esc(r.zh)}</b></td>
          <td class="num">${esc(r.mult || "—")}</td>
          <td class="num">${esc(r.cast || "—")}</td>
          <td class="num"><b>${esc(r.dps || "—")}</b></td>
          <td data-edit-note="${esc(r.ja)}" title="点击编辑备注">${nText ? esc(nText) : `<span class="cardSub">点击添加…</span>`}</td>
        </tr>
      `;
      if (open) {
        const det = (job.details || []).find(
          (d) => d.zh === r.zh || d.ja === r.ja || r.ja.startsWith(d.ja)
        );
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
    state.selectedJa = null;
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
      const ja = noteCell.getAttribute("data-edit-note");
      const job = currentJobObj();
      const row = (job.summaryRows || []).find((x) => x.ja === ja);
      if (!row) return;
      const cur = noteFor(job, row);
      const next = window.prompt(`修改「${row.zh}」备注（留空清除自定义备注）：`, cur);
      if (next === null) return;
      const key = `${job.noteJob || job.zh}::${ja}`;
      if (next.trim() === "") delete notes[key];
      else notes[key] = next.trim();
      saveNotes(notes);
      toast("备注已保存");
      renderRows();
      return;
    }
    const rowEl = ev.target.closest("tr[data-skill-ja]");
    if (rowEl) {
      const ja = rowEl.getAttribute("data-skill-ja");
      state.selectedJa = state.selectedJa === ja ? null : ja;
      renderAnchored(rowEl, renderRows);
      return;
    }
    const detail = ev.target.closest(".detailBox");
    if (detail) {
      const anchor = detail.closest("tr").previousElementSibling;
      state.selectedJa = null;
      renderAnchored(anchor, renderRows);
    }
  });

  root.querySelector("#skExportBtn")?.addEventListener("click", () => {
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
      notes = { ...notes, ...parsed };
      saveNotes(notes);
      toast(`已导入 ${Object.keys(parsed).length} 条备注`);
      renderRows();
    } catch (err) {
      toast(`导入失败：${err.message}`, true);
    }
  });

  renderJobs();
  renderRows();
}
