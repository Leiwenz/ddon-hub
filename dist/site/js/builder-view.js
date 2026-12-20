import {
  buildHash,
  equipIconHtml,
  equipmentDisplay,
  equipmentHash,
  esc,
  foldText,
  itemDisplay,
  jobIconHtml,
  loadBuilder,
  loadCraft,
  loadEquipment,
  loadServerPack,
  starLabel,
  toast,
} from "./store.js";

const STORAGE_KEY = "ddon.builds.v1";

const JOB_ORDER = [
  "fighter", "seeker", "hunter", "priest", "shield_sage", "sorcerer",
  "warrior", "element_archer", "alchemist", "spirit_lancer", "high_scepter",
];

const GEAR_SLOTS = [
  { key: "main", slot: "main", label: "主武器", group: "weapon", irCount: true },
  { key: "sub", slot: "sub", label: "副武器", group: "weapon", irCount: true },
  { key: "head", slot: "head", label: "头部防具", group: "armor", irCount: true },
  { key: "body", slot: "body", label: "胴体防具", group: "armor", irCount: true },
  { key: "arms", slot: "arms", label: "腕部防具", group: "armor", irCount: true },
  { key: "legs", slot: "legs", label: "脚部防具", group: "armor", irCount: true },
  { key: "underwear", slot: "underwear", label: "内衣", group: "armor", irCount: false },
  { key: "legwear", slot: "legwear", label: "内裤", group: "armor", irCount: false },
  { key: "mantle", slot: "mantle", label: "披风", group: "armor", irCount: false },
  { key: "jewelry1", slot: "jewelry", label: "首饰 1", group: "jewelry", irCount: false },
  { key: "jewelry2", slot: "jewelry", label: "首饰 2", group: "jewelry", irCount: false },
  { key: "jewelry3", slot: "jewelry", label: "首饰 3", group: "jewelry", irCount: false },
  { key: "jewelry4", slot: "jewelry", label: "首饰 4", group: "jewelry", irCount: false },
  { key: "accessory", slot: "accessory", label: "饰品 / 提灯", group: "jewelry", irCount: false },
];

const ELEMENT_RESISTS = [
  ["FIRE_RESIST", "火"],
  ["ICE_RESIST", "冰"],
  ["THUNDER_RESIST", "雷"],
  ["HOLY_RESIST", "圣"],
  ["DARK_RESIST", "暗"],
];

const CREST_TO_STAT = {
  ATTACK_UP_ELEMENT: "atk",
  MAGICATTACK_UP_ELEMENT: "matk",
  POWERREV_UP_ELEMENT: "blow",
  StanSav_UP_ELEMENT: "knockout",
  WEIGHT_DOWN_ELEMENT: "weightDown",
};

const CREST_SLAYER_MAP = {
  VsEm00_DEMIHUMAN_UP_ELEMENT: "DEMIHUMAN_SLAYER",
  VsEm01_BEAST_UP_ELEMENT: "BEAST_SLAYER",
  VsEm02_KIZIN_UP_ELEMENT: "OGRE_SLAYER",
  VsEm03_ZOMBIE_UP_ELEMENT: "UNDEAD_SLAYER",
  VsEm04_SKELETON_UP_ELEMENT: "SKELETON_SLAYER",
  VsEm05_WINGED_UP_ELEMENT: "WINGED_SLAYER",
  VsEm06_GIANT_UP_ELEMENT: "GIANT_SLAYER",
  VsEm08_GHOST_UP_ELEMENT: "SPIRIT_SLAYER",
  VsEm09_CURSE_UP_ELEMENT: "DEMON_SLAYER",
  VsEm10_ART_EVIL_UP_ELEMENT: "GOLEM_SLAYER",
  VsEm11_HUMAN_UP_ELEMENT: "HUMAN_SLAYER",
  VsEm12_ALCHEMY_UP_ELEMENT: "ALCHEMY_SLAYER",
  VsEm13_DRAGON_UP_ELEMENT: "DRAGON_SLAYER",
  VsEm15_EROSION_UP_ELEMENT: "CORRUPTED_SLAYER",
  VsEm16_ARMORED_UP_ELEMENT: "WARREADY_SLAYER",
};

const CREST_INFLICT_MAP = {
  PoisonSav_UP_ELEMENT: "INFLICT_POISON",
  SlowSav_UP_ELEMENT: "INFLICT_TORPOR",
  SleepSav_UP_ELEMENT: "INFLICT_SLEEP",
  WaterSav_UP_ELEMENT: "INFLICT_DRENCHING",
  OilSav_UP_ELEMENT: "INFLICT_TARRING",
  SealSav_UP_ELEMENT: "INFLICT_SKILL_STIFLING",
  StoneSav_UP_ELEMENT: "INFLICT_PETRIFICATION",
  GoldSav_UP_ELEMENT: "INFLICT_GOLDEN",
  SpredSav_UP_ELEMENT: "INFLICT_CATCHING_FIRE",
  FreezeSav_UP_ELEMENT: "INFLICT_FROZEN_SOLID",
  ShockSav_UP_ELEMENT: "INFLICT_SHOCK",
  CrossSav_UP_ELEMENT: "INFLICT_HOLY_DRAIN",
  BlindSav_UP_ELEMENT: "INFLICT_BLIND",
  FallFireSav_UP_ELEMENT: "INFLICT_FIRE_RES_DOWN",
  FallIceSav_UP_ELEMENT: "INFLICT_ICE_RES_DOWN",
  FallThunderSav_UP_ELEMENT: "INFLICT_THUNDER_RES_DOWN",
  FallSaintSav_UP_ELEMENT: "INFLICT_HOLY_RES_DOWN",
  FallBlindSav_UP_ELEMENT: "INFLICT_DARK_RES_DOWN",
  FallAttackSav_UP_ELEMENT: "INFLICT_PHYS_ATK_DOWN",
  FallDefSav_UP_ELEMENT: "INFLICT_PHYS_DEF_DOWN",
  FallMagicSav_UP_ELEMENT: "INFLICT_MAG_ATK_DOWN",
  FallMagicDefSav_UP_ELEMENT: "INFLICT_MAG_DEF_DOWN",
};

const CREST_COLORS = [
  "#9aa1ad", "#e6e8ec", "#e07070", "#7fb2ff", "#57c08a",
  "#e0b153", "#c886ff", "#ff9d66", "#5bd3d3", "#ff7db8",
];

function loadSavedBuilds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((b) => b && typeof b === "object" && b.name && b.data) : [];
  } catch {
    return [];
  }
}

function saveSavedBuilds(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function encodeBuild(state) {
  const compact = {
    j: state.job,
    c: state.costCap,
    g: {},
    s: state.skills.filter(Boolean),
    a: state.abilities.slice(0, 10),
  };
  for (const [k, v] of Object.entries(state.gear)) {
    if (!v?.id) continue;
    const crests = (v.crests || []).map((x) => x || "");
    const hasCrest = crests.some(Boolean);
    compact.g[k] = hasCrest ? [v.id, v.tierId, crests] : [v.id, v.tierId];
  }
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBuild(raw) {
  if (!raw) return null;
  try {
    const pad = raw.length % 4 === 0 ? "" : "=".repeat(4 - (raw.length % 4));
    const bin = atob(raw.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj !== "object") return null;
    const gear = {};
    for (const [k, val] of Object.entries(obj.g || {})) {
      if (Array.isArray(val) && val[0]) {
        gear[k] = {
          id: String(val[0]),
          tierId: String(val[1] || val[0]),
          crests: Array.isArray(val[2]) ? val[2].map((x) => String(x || "")) : [],
        };
      }
    }
    return {
      job: JOB_ORDER.includes(obj.j) ? obj.j : "high_scepter",
      costCap: Number.isFinite(Number(obj.c)) ? Math.max(20, Math.min(99, Number(obj.c))) : 63,
      gear,
      skills: Array.isArray(obj.s) ? obj.s.slice(0, 4).map(String) : [],
      abilities: Array.isArray(obj.a) ? obj.a.slice(0, 10).map(String) : [],
    };
  } catch {
    return null;
  }
}

export async function renderBuilderView(root, meta, serverKey, query, navigate) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [equipment, builder, pack, craft] = await Promise.all([
    loadEquipment(),
    loadBuilder(),
    loadServerPack(serverKey),
    loadCraft(),
  ]);
  if (!root.isConnected) return;

  const jobLabels = builder.jobLabels || equipment.jobLabels || {};
  const paramLabels = equipment.paramLabels || {};
  const crestParamLabels = builder.crestParamLabels || {};
  const activeCraft = serverKey === "legacy" && craft.legacyCraft?.length ? craft.legacyCraft : craft.craft || [];
  const craftSet = new Set(activeCraft.map((r) => String(r.id)));
  const gradeSet = new Set((craft.gradeup || []).flatMap((r) => [String(r.f), String(r.t)]));
  const srvItemSources = pack.itemSources?.items || {};

  // Pre-index equipment by slot for instant modal filtering
  const equipBySlot = new Map();
  for (const item of equipment.items) {
    if (!equipBySlot.has(item.slot)) equipBySlot.set(item.slot, []);
    const names = equipmentDisplay(meta, item);
    const maxTier = item.tiers[item.tiers.length - 1];
    equipBySlot.get(item.slot).push({
      item,
      names,
      maxTier,
      hay: foldText(
        [item.id, ...item.tiers.map((t) => t.id), names.zh, names.ja, names.en, item.nameEn].join(" "),
        meta.charMap
      ),
    });
  }

  // Check which jobs have sub weapons
  const jobsWithSub = new Set();
  for (const row of equipBySlot.get("sub") || []) {
    for (const j of row.item.jobs) jobsWithSub.add(j);
  }

  // Pre-index crests & abilities for fast search
  const crestIndex = (builder.crests || []).map((c) => {
    const label = c.zh || c.ja || c.en || c.id;
    const paramText = (c.params || [])
      .map(([k, v]) => `${crestParamLabels[k] || k}${v ? ` +${v}` : ""}`)
      .join(" / ");
    return {
      ...c,
      label,
      paramText,
      hay: foldText(`${c.id} ${c.zh} ${c.ja} ${c.en} ${paramText}`, meta.charMap),
    };
  });

  const abilityIndex = (builder.abilities || []).map((a) => {
    const jobText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
    return {
      ...a,
      label: a.zh || a.ja || a.en || a.id,
      jobText,
      hay: foldText(`${a.id} ${a.zh} ${a.ja} ${a.en} ${a.descZh} ${jobText}`, meta.charMap),
    };
  });

  const decoded = decodeBuild(query.get("b"));
  const state = decoded || {
    job: JOB_ORDER.includes(query.get("job")) ? query.get("job") : "high_scepter",
    costCap: 63,
    gear: {},
    skills: [],
    abilities: [],
  };
  let rightTab = "stats"; // "stats" | "skills"
  let savedBuilds = loadSavedBuilds();
  let activeModal = null;

  function tierStats(tier) {
    if (serverKey === "legacy" && tier?.legacy) {
      return { ...tier, ...tier.legacy };
    }
    return tier;
  }

  function resolveSlot(slotKey) {
    const g = state.gear[slotKey];
    if (!g?.id) return null;
    const item = equipment.byId.get(g.id);
    if (!item) return null;
    const tier = item.tiers.find((t) => t.id === g.tierId) || item.tiers[item.tiers.length - 1];
    const stats = tierStats(tier);
    const crestCount = Math.max(0, Number(tier.crest || 0));
    const crests = Array.from({ length: crestCount }, (_, i) => g.crests?.[i] || "");
    return { item, tier, stats, crestCount, crests };
  }

  function computeTotals() {
    let equipAtk = 0, equipMatk = 0, equipDef = 0, equipMdef = 0;
    let crestAtk = 0, crestMatk = 0, crestBlow = 0, crestKo = 0, crestWeightDown = 0;
    let blowSlash = 0, blowBlunt = 0, knockout = 0, endurance = 0, healing = 0, guard = 0;
    let maxHp = 0, maxSt = 0, weight = 0;
    const irValues = [];
    const elemResists = Object.fromEntries(ELEMENT_RESISTS.map(([k]) => [k, 0]));
    const ailmentResists = new Map();
    const slayers = new Map();
    const inflicts = new Map();
    const extraEffects = new Map();
    const usedGearList = [];
    const usedCrestCounts = new Map();

    for (const def of GEAR_SLOTS) {
      if (def.key === "sub" && !jobsWithSub.has(state.job)) continue;
      const eq = resolveSlot(def.key);
      if (!eq) continue;
      const { item, tier, stats, crests } = eq;
      usedGearList.push({ slotLabel: def.label, item, tier, stats });
      if (def.irCount && Number.isFinite(stats.ir) && stats.ir > 0) irValues.push(stats.ir);
      equipAtk += Number(stats.atk || 0);
      equipMatk += Number(stats.matk || 0);
      equipDef += Number(stats.def || 0);
      equipMdef += Number(stats.mdef || 0);
      weight += Number(stats.w || 0);

      for (const [pk, pvRaw] of tier.params || []) {
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv)) continue;
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S") blowSlash += pv;
        else if (pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") blowBlunt += pv;
        else if (pk === "KNOCKOUT_POWER") knockout += pv;
        else if (pk === "ENDURANCE") endurance += pv;
        else if (pk === "HEALING_POWER") healing += pv;
        else if (pk === "GUARD_POWER") guard += pv;
        else if (pk === "MAX_HEALTH") maxHp += pv;
        else if (pk === "MAX_STAMINA") maxSt += pv;
        else if (Object.hasOwn(elemResists, pk)) elemResists[pk] += pv;
        else if (pk.startsWith("RESIST_")) ailmentResists.set(pk, (ailmentResists.get(pk) || 0) + pv);
        else if (pk.endsWith("_SLAYER")) slayers.set(pk, (slayers.get(pk) || 0) + pv);
        else if (pk.startsWith("INFLICT_")) inflicts.set(pk, (inflicts.get(pk) || 0) + pv);
        else extraEffects.set(paramLabels[pk] || pk, (extraEffects.get(paramLabels[pk] || pk) || 0) + pv);
      }

      for (const cid of crests) {
        if (!cid) continue;
        const crest = builder.crestById.get(cid);
        if (!crest) continue;
        usedCrestCounts.set(cid, (usedCrestCounts.get(cid) || 0) + 1);
        for (const [ck, cvRaw] of crest.params || []) {
          const cv = Number(cvRaw || 0);
          const statKey = CREST_TO_STAT[ck];
          if (statKey === "atk") crestAtk += cv;
          else if (statKey === "matk") crestMatk += cv;
          else if (statKey === "blow") crestBlow += cv;
          else if (statKey === "knockout") crestKo += cv;
          else if (statKey === "weightDown") crestWeightDown += cv;
          else if (CREST_SLAYER_MAP[ck]) {
            const sk = CREST_SLAYER_MAP[ck];
            slayers.set(sk, (slayers.get(sk) || 0) + cv);
          } else if (CREST_INFLICT_MAP[ck]) {
            const ik = CREST_INFLICT_MAP[ck];
            inflicts.set(ik, (inflicts.get(ik) || 0) + cv);
          } else {
            const lbl = crestParamLabels[ck] || ck;
            extraEffects.set(lbl, (extraEffects.get(lbl) || 0) + (cv || 1));
          }
        }
      }
    }

    const avgIr = irValues.length ? Math.floor(irValues.reduce((s, n) => s + n, 0) / irValues.length) : 0;
    const netWeight = Math.max(0, weight - crestWeightDown);
    const totalCost = state.abilities.reduce((sum, id) => sum + Number(builder.abilityById.get(id)?.cost || 0), 0);

    return {
      avgIr,
      irCount: irValues.length,
      equipAtk, crestAtk, totalAtk: equipAtk + crestAtk,
      equipMatk, crestMatk, totalMatk: equipMatk + crestMatk,
      equipDef, equipMdef,
      blowSlash, blowBlunt, crestBlow,
      knockout: knockout + crestKo,
      crestKo,
      endurance, healing, guard, maxHp, maxSt,
      weight, crestWeightDown, netWeight,
      elemResists, ailmentResists, slayers, inflicts, extraEffects,
      usedGearList, usedCrestCounts, totalCost,
    };
  }

  function itemSourcesSummary(itemId) {
    const id = String(itemId);
    const srcs = srvItemSources[id] || [];
    const tags = new Set();
    for (const s of srcs) {
      if (s.k === "drop") tags.add("掉落");
      else if (s.k === "gather") tags.add("采集");
      else if (s.k === "shop") tags.add("商店");
      else if (s.k === "exchange") tags.add("兑换");
    }
    if (craftSet.has(id)) tags.add("合成");
    if (gradeSet.has(id)) tags.add("强化");
    return [...tags];
  }

  function switchJob(nextJob) {
    if (state.job === nextJob) return;
    state.job = nextJob;
    let removed = 0;
    for (const def of GEAR_SLOTS) {
      const g = state.gear[def.key];
      if (!g?.id) continue;
      const item = equipment.byId.get(g.id);
      if (!item || !item.jobs.includes(nextJob) || (def.key === "sub" && !jobsWithSub.has(nextJob))) {
        delete state.gear[def.key];
        removed++;
      }
    }
    state.skills = [];
    if (removed > 0) {
      toast(`已切换职业，自动移除了 ${removed} 件该职业无法穿戴的装备`);
    }
    render();
  }

  function openModal(title, bodyHtml, onMount) {
    closeModal();
    const overlay = document.createElement("div");
    overlay.className = "builderModalOverlay";
    overlay.innerHTML = `
      <div class="builderModal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="builderModalHead">
          <b>${esc(title)}</b>
          <span class="spacer"></span>
          <button type="button" data-close-modal>关闭 (Esc)</button>
        </div>
        <div class="builderModalBody">${bodyHtml}</div>
      </div>`;
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay || ev.target.closest("[data-close-modal]")) closeModal();
    });
    const onKey = (ev) => {
      if (ev.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", onKey);
    activeModal = { overlay, onKey };
    document.body.appendChild(overlay);
    onMount(overlay.querySelector(".builderModalBody"));
  }

  function closeModal() {
    if (!activeModal) return;
    document.removeEventListener("keydown", activeModal.onKey);
    activeModal.overlay.remove();
    activeModal = null;
  }

  function openGearPicker(slotDef) {
    const pool = (equipBySlot.get(slotDef.slot) || []).filter((e) => e.item.jobs.includes(state.job));
    let sortKey = "ir";
    let q = "";
    let limit = 80;

    openModal(
      `选择${slotDef.label}（${jobLabels[state.job] || state.job} · 共 ${pool.length} 件可用）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索装备名（支持简体 / 日文 / 英文 / ID）">
        <select data-m-sort>
          <option value="ir">按最高 IR</option>
          <option value="atk">按最高物攻</option>
          <option value="matk">按最高魔攻</option>
          <option value="def">按最高物防</option>
          <option value="mdef">按最高魔防</option>
        </select>
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const sortSel = body.querySelector("[data-m-sort]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = pool.filter((e) => !term || e.hay.includes(term));
          filtered.sort((a, b) => {
            const sa = tierStats(a.maxTier);
            const sb = tierStats(b.maxTier);
            return (Number(sb[sortKey] || 0) - Number(sa[sortKey] || 0)) || (sb.ir - sa.ir) || (Number(b.item.id) - Number(a.item.id));
          });
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `匹配 ${filtered.length} / ${pool.length} 件（默认按最高星级装备，可在主界面随时切星级）`;
          listEl.innerHTML = shown.map(({ item, names, maxTier }) => {
            const st = tierStats(maxTier);
            const statLine = item.kind === "weapon"
              ? `IR ${st.ir} · 物攻 ${st.atk} · 魔攻 ${st.matk} · 槽 ${maxTier.crest ?? 0}`
              : `IR ${st.ir} · 物防 ${st.def} · 魔防 ${st.mdef} · 槽 ${maxTier.crest ?? 0} · 重 ${st.w}`;
            const curEq = state.gear[slotDef.key]?.id === item.id;
            return `
              <button type="button" class="builderPickItem${curEq ? " on" : ""}" data-pick-item="${esc(item.id)}" data-pick-tier="${esc(maxTier.id)}">
                ${equipIconHtml(item, 36)}
                <span class="builderPickMain">
                  <b>${esc(names.label)} <span class="tag accent">${esc(starLabel(maxTier.q))}</span></b>
                  <span class="cardSub">${esc(statLine)}</span>
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有找到匹配的装备</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 80; draw(); });
        sortSel.addEventListener("change", () => { sortKey = sortSel.value; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-item]");
          if (!btn) return;
          const id = btn.dataset.pickItem;
          const tierId = btn.dataset.pickTier;
          const prevCrests = state.gear[slotDef.key]?.id === id ? (state.gear[slotDef.key].crests || []) : [];
          state.gear[slotDef.key] = { id, tierId, crests: prevCrests };
          closeModal();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 80; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openCrestPicker(slotKey, crestIdx) {
    let q = "";
    let limit = 80;
    const eq = resolveSlot(slotKey);
    if (!eq) return;

    openModal(
      `选择紋章（槽位 #${crestIdx + 1} · 共 ${crestIndex.length} 枚）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜紋章名或效果（如：物理、魔法、吹飞、圣吸、龙族、减重）">
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = crestIndex.filter((c) => !term || c.hay.includes(term));
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `匹配 ${filtered.length} / ${crestIndex.length} 枚紋章`;
          listEl.innerHTML = shown.map((c) => {
            const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#7fb2ff";
            const active = eq.crests[crestIdx] === c.id;
            return `
              <button type="button" class="builderPickItem${active ? " on" : ""}" data-pick-crest="${esc(c.id)}">
                <span class="crestDot" style="background:${dotColor}"></span>
                <span class="builderPickMain">
                  <b>${esc(c.label)} <span class="tag">R${c.rank}</span></b>
                  <span class="cardSub">${esc(c.paramText || c.en || "")}</span>
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的紋章</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 80; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-crest]");
          if (!btn) return;
          const g = state.gear[slotKey];
          if (!g) return;
          const next = Array.from({ length: eq.crestCount }, (_, i) => g.crests?.[i] || "");
          next[crestIdx] = btn.dataset.pickCrest;
          g.crests = next;
          closeModal();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 80; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openSkillPicker(skillSlotIdx) {
    const list = builder.customSkills?.[state.job] || [];
    let q = "";
    openModal(
      `选择自定义技能 · 槽 ${skillSlotIdx + 1}（${jobLabels[state.job] || state.job}）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索技能名或中文说明">
      </div>
      <div class="builderPickerList" data-m-list></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const listEl = body.querySelector("[data-m-list]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const filtered = list.filter((sk) =>
            !term || foldText(`${sk.zh} ${sk.ja} ${sk.en} ${sk.descZh}`, meta.charMap).includes(term)
          );
          listEl.innerHTML = filtered.map((sk) => {
            const used = state.skills.includes(sk.id);
            return `
              <button type="button" class="builderPickItem${used ? " on" : ""}" data-pick-skill="${esc(sk.id)}">
                <span class="builderPickMain">
                  <b>${esc(sk.zh)} ${used ? '<span class="tag ok">已装配</span>' : ""}</b>
                  <span class="cardSub">${esc(sk.ja || sk.en || "")}</span>
                  ${sk.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(sk.descZh)}</span>` : ""}
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的技能</div>`;
        }

        qInput.addEventListener("input", () => { q = qInput.value; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-pick-skill]");
          if (!btn) return;
          const sid = btn.dataset.pickSkill;
          const next = Array.from({ length: 4 }, (_, i) => state.skills[i] || "");
          // Avoid duplicate skill in another slot
          for (let i = 0; i < 4; i++) {
            if (i !== skillSlotIdx && next[i] === sid) next[i] = "";
          }
          next[skillSlotIdx] = sid;
          state.skills = next;
          closeModal();
          render();
        });
        draw();
        qInput.focus();
      }
    );
  }

  function openAbilityPicker() {
    let q = "";
    let jobFilter = "all";
    let limit = 100;

    openModal(
      `挑选能力（已选 ${state.abilities.length}/10 · 支持跨职业通用搭配）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜能力名或效果（如：鬥勢、空擊、吹飛、魔攻、聖、耐力）">
        <select data-m-job>
          <option value="all">全部职业 + 通用秘傳</option>
          <option value="${esc(state.job)}">当前职业：${esc(jobLabels[state.job] || state.job)}</option>
          <option value="secret">仅通用秘傳</option>
          ${JOB_ORDER.map((jk) => `<option value="${esc(jk)}">${esc(jobLabels[jk] || jk)}</option>`).join("")}
        </select>
      </div>
      <div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      <div class="builderPickerList" data-m-list></div>
      <div style="margin-top:8px;text-align:center" data-m-more></div>`,
      (body) => {
        const qInput = body.querySelector("[data-m-q]");
        const jobSel = body.querySelector("[data-m-job]");
        const statusEl = body.querySelector("[data-m-status]");
        const listEl = body.querySelector("[data-m-list]");
        const moreEl = body.querySelector("[data-m-more]");

        function draw() {
          const term = foldText(q.trim(), meta.charMap);
          const curCost = state.abilities.reduce((s, id) => s + Number(builder.abilityById.get(id)?.cost || 0), 0);
          const filtered = abilityIndex.filter((a) => {
            if (jobFilter === "secret" && a.job !== "all") return false;
            if (jobFilter !== "all" && jobFilter !== "secret" && a.job !== jobFilter) return false;
            if (term && !a.hay.includes(term)) return false;
            return true;
          });
          const shown = filtered.slice(0, limit);
          statusEl.textContent = `已选 ${state.abilities.length}/10 个能力 · Cost ${curCost}/${state.costCap} · 匹配 ${filtered.length} 条（点击即可装上或卸下）`;
          listEl.innerHTML = shown.map((a) => {
            const active = state.abilities.includes(a.id);
            return `
              <button type="button" class="builderPickItem${active ? " on" : ""}" data-toggle-ab="${esc(a.id)}">
                <span class="builderPickMain">
                  <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <b>${esc(a.label)}</b>
                    <span class="tag ok">Cost ${a.cost}</span>
                    <span class="tag">${esc(a.jobText)}</span>
                    ${active ? '<span class="tag accent">✓ 已选</span>' : ""}
                  </span>
                  ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
                </span>
              </button>`;
          }).join("") || `<div class="empty">没有匹配的能力</div>`;

          moreEl.innerHTML = filtered.length > limit
            ? `<button type="button" data-show-more>显示更多（已展示 ${shown.length} / ${filtered.length}）</button>`
            : "";
        }

        qInput.addEventListener("input", () => { q = qInput.value; limit = 100; draw(); });
        jobSel.addEventListener("change", () => { jobFilter = jobSel.value; limit = 100; draw(); });
        listEl.addEventListener("click", (ev) => {
          const btn = ev.target.closest("[data-toggle-ab]");
          if (!btn) return;
          const id = btn.dataset.toggleAb;
          const idx = state.abilities.indexOf(id);
          if (idx >= 0) {
            state.abilities.splice(idx, 1);
          } else {
            if (state.abilities.length >= 10) {
              toast("最多可装备 10 个能力，请先卸下一个", true);
              return;
            }
            state.abilities.push(id);
          }
          draw();
          render();
        });
        moreEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-show-more]")) { limit += 100; draw(); }
        });
        draw();
        qInput.focus();
      }
    );
  }

  function render() {
    const totals = computeTotals();
    const hasSub = jobsWithSub.has(state.job);
    const jobSkills = builder.customSkills?.[state.job] || [];
    const jobSkillById = new Map(jobSkills.map((s) => [s.id, s]));

    const renderSlotCard = (def) => {
      const disabled = def.key === "sub" && !hasSub;
      if (disabled) {
        return `
          <div class="gearSlotCard disabled">
            <div class="gearSlotHead">
              <span class="tag">${esc(def.label)}</span>
              <span class="cardSub">当前职业无副武器</span>
            </div>
          </div>`;
      }
      const eq = resolveSlot(def.key);
      if (!eq) {
        return `
          <div class="gearSlotCard emptySlot" data-open-gear="${esc(def.key)}">
            <div class="gearSlotHead">
              <span class="tag">${esc(def.label)}</span>
              <span class="cardSub">点击选择装备…</span>
              <span class="spacer"></span>
              <button type="button" class="mapBtn" data-open-gear="${esc(def.key)}">+ 选择</button>
            </div>
          </div>`;
      }
      const { item, tier, stats, crestCount, crests } = eq;
      const disp = equipmentDisplay(meta, item, tier.id);
      const statLine = item.kind === "weapon"
        ? `IR ${stats.ir} · 物攻 ${stats.atk} · 魔攻 ${stats.matk} · 重 ${stats.w}`
        : `IR ${stats.ir} · 物防 ${stats.def} · 魔防 ${stats.mdef} · 重 ${stats.w}`;
      const tierSelect = item.tiers.length > 1
        ? `<select class="tierSelect" data-change-tier="${esc(def.key)}" aria-label="星级">
            ${item.tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === tier.id ? "selected" : ""}>${esc(starLabel(t.q))} (IR${tierStats(t).ir})</option>`).join("")}
          </select>`
        : `<span class="tag accent">${esc(starLabel(tier.q))}</span>`;

      const crestSlotsHtml = crestCount > 0
        ? `<div class="crestRow">
            ${crests.map((cid, ci) => {
              const crest = cid ? builder.crestById.get(cid) : null;
              if (!crest) {
                return `<button type="button" class="crestBtn empty" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}">◇ 紋章槽 ${ci + 1}</button>`;
              }
              const dotColor = CREST_COLORS[crest.color % CREST_COLORS.length] || "#7fb2ff";
              const label = crest.zh || crest.ja || crest.en || crest.id;
              const pStr = (crest.params || []).map(([k, v]) => `${crestParamLabels[k] || k}${v ? `+${v}` : ""}`).join(" ");
              const hasEmpty = crests.some((x) => !x);
              return `
                <span class="crestChip" title="${esc(pStr)}">
                  <button type="button" class="crestChipMain" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}">
                    <span class="crestDot sm" style="background:${dotColor}"></span>
                    <span>${esc(label)}</span>
                    ${pStr ? `<small class="cardSub">${esc(pStr)}</small>` : ""}
                  </button>
                  ${hasEmpty ? `<button type="button" class="crestMiniBtn" data-fill-crest="${esc(def.key)}" data-crest-id="${esc(cid)}" title="用此紋章填满其余空槽">⧉</button>` : ""}
                  <button type="button" class="crestMiniBtn" data-del-crest="${esc(def.key)}" data-crest-idx="${ci}" title="卸下紋章">×</button>
                </span>`;
            }).join("")}
          </div>`
        : "";

      return `
        <div class="gearSlotCard filled">
          <div class="gearSlotHead">
            ${equipIconHtml(item, 36)}
            <div class="gearSlotInfo">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span class="tag">${esc(def.label)}</span>
                <a href="${esc(equipmentHash(serverKey, item, tier.id))}"><b>${esc(disp.label)}</b></a>
                ${tierSelect}
              </div>
              <div class="cardSub">${esc(statLine)}</div>
            </div>
            <div class="gearSlotActions">
              <button type="button" data-open-gear="${esc(def.key)}" style="padding:2px 8px;font-size:11.5px">更换</button>
              <button type="button" data-clear-gear="${esc(def.key)}" style="padding:2px 7px;font-size:11.5px" title="卸下">×</button>
            </div>
          </div>
          ${crestSlotsHtml}
        </div>`;
    };

    const renderStatsPanel = () => {
      const elemHtml = ELEMENT_RESISTS.map(([k, lbl]) => {
        const val = totals.elemResists[k] || 0;
        return `<span class="chip">${lbl}耐性 <b>${val >= 0 ? `+${val}` : val}</b></span>`;
      }).join("");
      const ailmentHtml = [...totals.ailmentResists.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>${v >= 0 ? `+${v}` : v}</b></span>`)
        .join("");
      const slayerHtml = [...totals.slayers.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip hl">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const inflictHtml = [...totals.inflicts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const extraHtml = [...totals.extraEffects.entries()]
        .map(([lbl, v]) => `<span class="chip">${esc(lbl)} <b>+${v}</b></span>`)
        .join("");

      const sourceRows = [];
      for (const { slotLabel, item, tier } of totals.usedGearList) {
        const disp = equipmentDisplay(meta, item, tier.id);
        const tags = itemSourcesSummary(tier.id);
        const baseTags = tags.length ? tags : itemSourcesSummary(item.id);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
        const craftHref = craftSet.has(tier.id)
          ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "craft" })
          : gradeSet.has(tier.id)
            ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "gradeup" })
            : "";
        sourceRows.push(`
          <div class="builderSourceRow">
            <span class="tag">${esc(slotLabel)}</span>
            <a href="${esc(equipmentHash(serverKey, item, tier.id))}"><b>${esc(disp.label)}</b></a>
            <span class="cardSub">${baseTags.length ? baseTags.join(" / ") : "查看图鉴"}</span>
            <span class="spacer"></span>
            ${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }
      for (const [cid, count] of totals.usedCrestCounts.entries()) {
        const c = builder.crestById.get(cid);
        const label = c ? (c.zh || c.ja || c.en || cid) : itemDisplay(meta, craft, cid).label;
        const tags = itemSourcesSummary(cid);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: label, open: cid });
        sourceRows.push(`
          <div class="builderSourceRow">
            <span class="tag accent">紋章 ×${count}</span>
            <a href="${esc(matHref)}"><b>${esc(label)}</b></a>
            <span class="cardSub">${tags.length ? tags.join(" / ") : "查看来源"}</span>
            <span class="spacer"></span>
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }

      return `
        <div class="builderStatGrid">
          <div class="builderStatBox">
            <span class="cardSub" title="主武器 + 主防具平均 IR">平均 IR（${totals.irCount} 件）</span>
            <b class="builderStatVal">${totals.avgIr || "—"}</b>
          </div>
          <div class="builderStatBox">
            <span class="cardSub">装备物理攻击力</span>
            <b class="builderStatVal">${totals.totalAtk}</b>
            ${totals.crestAtk ? `<small class="cardSub">装备 ${totals.equipAtk} + 紋章 ${totals.crestAtk}</small>` : ""}
          </div>
          <div class="builderStatBox">
            <span class="cardSub">装备魔法攻击力</span>
            <b class="builderStatVal">${totals.totalMatk}</b>
            ${totals.crestMatk ? `<small class="cardSub">装备 ${totals.equipMatk} + 紋章 ${totals.crestMatk}</small>` : ""}
          </div>
          <div class="builderStatBox">
            <span class="cardSub">装备物理 / 魔法防御</span>
            <b class="builderStatVal">${totals.equipDef} / ${totals.equipMdef}</b>
          </div>
          <div class="builderStatBox">
            <span class="cardSub">吹飞力（斩 / 打）</span>
            <b class="builderStatVal">${totals.blowSlash + totals.crestBlow} / ${totals.blowBlunt + totals.crestBlow}</b>
            ${totals.crestBlow ? `<small class="cardSub">含紋章吹飛 +${totals.crestBlow}</small>` : ""}
          </div>
          <div class="builderStatBox">
            <span class="cardSub">气绝力 / 耐久力</span>
            <b class="builderStatVal">${totals.knockout} / ${totals.endurance}</b>
            ${totals.crestKo ? `<small class="cardSub">含紋章氣絕 +${totals.crestKo}</small>` : ""}
          </div>
          <div class="builderStatBox">
            <span class="cardSub">装备总重量</span>
            <b class="builderStatVal">${totals.netWeight}</b>
            ${totals.crestWeightDown ? `<small class="cardSub">原重 ${totals.weight} - 減重 ${totals.crestWeightDown}</small>` : ""}
          </div>
          <div class="builderStatBox">
            <span class="cardSub">能力 Cost 消耗</span>
            <b class="builderStatVal" style="${totals.totalCost > state.costCap ? "color:var(--err)" : ""}">${totals.totalCost} / ${state.costCap}</b>
            <small class="cardSub">已装 ${state.abilities.length}/10 个能力</small>
          </div>
        </div>
        ${(totals.maxHp || totals.maxSt || totals.healing || totals.guard) ? `
          <div class="chipRow" style="margin-top:8px">
            ${totals.maxHp ? `<span class="chip">最大生命值 <b>+${totals.maxHp}</b></span>` : ""}
            ${totals.maxSt ? `<span class="chip">最大耐力 <b>+${totals.maxSt}</b></span>` : ""}
            ${totals.healing ? `<span class="chip">治疗量 <b>+${totals.healing}</b></span>` : ""}
            ${totals.guard ? `<span class="chip">格挡力 <b>+${totals.guard}</b></span>` : ""}
          </div>` : ""}

        <h3>属性耐性</h3>
        <div class="chipRow">${elemHtml}</div>

        ${slayerHtml ? `<h3>对敌特攻</h3><div class="chipRow">${slayerHtml}</div>` : ""}
        ${inflictHtml ? `<h3>异常与弱化积蓄</h3><div class="chipRow">${inflictHtml}</div>` : ""}
        ${ailmentHtml ? `<h3>异常状态耐性</h3><div class="chipRow">${ailmentHtml}</div>` : ""}
        ${extraHtml ? `<h3>其他特效与增益</h3><div class="chipRow">${extraHtml}</div>` : ""}

        <h3>本套配装 · ${esc(srvInfo.label)} 获取与配方总览（${sourceRows.length} 项）</h3>
        <div class="builderSourceList">
          ${sourceRows.length ? sourceRows.join("") : `<div class="empty">请先在左侧选择装备或紋章，这里将自动汇总本服获取途径与制作配方</div>`}
        </div>
      `;
    };

    const renderSkillsPanel = () => {
      const overCap = totals.totalCost > state.costCap;
      const pct = Math.min(100, Math.round((totals.totalCost / Math.max(1, state.costCap)) * 100));
      const skillSlotsHtml = Array.from({ length: 4 }, (_, i) => {
        const sid = state.skills[i] || "";
        const sk = sid ? jobSkillById.get(sid) : null;
        if (!sk) {
          return `
            <div class="builderSkillCard emptySlot" data-open-skill="${i}">
              <span class="tag">技能槽 ${i + 1}</span>
              <span class="cardSub">点击选择自定义技能…</span>
            </div>`;
        }
        return `
          <div class="builderSkillCard">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="tag accent">槽 ${i + 1}</span>
              <b>${esc(sk.zh)}</b>
              <span class="cardSub">${esc(sk.ja || "")}</span>
              <span class="spacer"></span>
              <button type="button" data-open-skill="${i}" style="padding:1px 7px;font-size:11px">更换</button>
              <button type="button" data-del-skill="${i}" style="padding:1px 6px;font-size:11px">×</button>
            </div>
            ${sk.descZh ? `<div class="cardSub" style="white-space:pre-line;margin-top:4px">${esc(sk.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      const abilityCardsHtml = state.abilities.map((id) => {
        const a = builder.abilityById.get(id);
        if (!a) return "";
        const jText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
        return `
          <div class="builderAbilityCard">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <b>${esc(a.zh || a.ja || a.en)}</b>
              <span class="tag ok">Cost ${a.cost}</span>
              <span class="tag">${esc(jText)}</span>
              <span class="spacer"></span>
              <button type="button" data-del-ab="${esc(id)}" style="padding:1px 6px;font-size:11px">×</button>
            </div>
            ${a.descZh ? `<div class="cardSub" style="white-space:pre-line;margin-top:4px">${esc(a.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      return `
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
          <h3 style="margin:0">自定义技能 · 主面板（4 槽）</h3>
          <span class="spacer"></span>
          <a class="chip" href="${esc(buildHash(`/s/${serverKey}/skills`, { job: state.job }))}">⚡ 查本职业技能倍率表 →</a>
        </div>
        <div class="builderSkillGrid">${skillSlotsHtml}</div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0 6px">
          <h3 style="margin:0">能力配置（${state.abilities.length} / 10）</h3>
          <span class="spacer"></span>
          <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
            Cost 上限
            <input type="number" id="bCostCap" min="20" max="99" value="${state.costCap}" style="width:58px;padding:2px 6px;font-size:12px">
          </label>
          <button type="button" class="primary" id="bAddAbilityBtn" style="padding:3px 10px;font-size:12px">+ 挑选能力</button>
        </div>
        <div class="costBarWrap">
          <div class="costBarFill${overCap ? " over" : ""}" style="width:${pct}%"></div>
          <span class="costBarText">${totals.totalCost} / ${state.costCap}${overCap ? "（超出上限）" : ""}</span>
        </div>
        <div class="builderAbilityGrid">
          ${abilityCardsHtml || `<div class="empty">尚未配置能力，点击上方「+ 挑选能力」支持全职业能力混搭与 Cost 统计</div>`}
        </div>
      `;
    };

    const savedOptionsHtml = savedBuilds.length
      ? savedBuilds.map((b, i) => `<option value="${i}">${esc(b.name)} (${esc(jobLabels[b.data.job] || b.data.job)})</option>`).join("")
      : `<option value="">暂无已保存方案</option>`;

    root.innerHTML = `
      <div class="wrap">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 角色配装器</div>
          <span class="tag accent">14 槽装备 · 紋章镶嵌 · 技能与能力 Cost · 链接分享</span>
          <span class="spacer"></span>
          <button type="button" class="primary" id="bShareBtn">🔗 复制分享链接</button>
          <button type="button" id="bSaveBtn">💾 保存方案</button>
          <select id="bLoadSel" style="padding:4px 8px;font-size:12px;max-width:210px">
            <option value="">读取本地方案 (${savedBuilds.length})…</option>
            ${savedOptionsHtml}
          </select>
          ${savedBuilds.length ? `<button type="button" id="bDelSavedBtn" style="padding:4px 8px;font-size:12px">删方案</button>` : ""}
          <button type="button" id="bResetBtn" style="padding:4px 9px;font-size:12px">清空</button>
        </div>

        <div class="pills" id="bJobs" style="margin-top:10px">
          ${JOB_ORDER.map((jk) => `
            <button type="button" class="pill iconLabel ${jk === state.job ? "on" : ""}" data-b-job="${esc(jk)}">
              ${jobIconHtml(jk)}${esc(jobLabels[jk] || jk)}
            </button>`).join("")}
        </div>

        <div class="builderLayout">
          <section class="builderLeft">
            <div class="builderGroupTitle">武器</div>
            ${GEAR_SLOTS.filter((s) => s.group === "weapon").map(renderSlotCard).join("")}
            <div class="builderGroupTitle">防具与内衬</div>
            ${GEAR_SLOTS.filter((s) => s.group === "armor").map(renderSlotCard).join("")}
            <div class="builderGroupTitle">首饰与饰品</div>
            ${GEAR_SLOTS.filter((s) => s.group === "jewelry").map(renderSlotCard).join("")}
          </section>

          <section class="builderRight card">
            <div class="pills" id="bRightTabs" style="margin:0 0 10px">
              <button type="button" class="pill ${rightTab === "stats" ? "on" : ""}" data-rtab="stats">📊 属性面板与来源汇总</button>
              <button type="button" class="pill ${rightTab === "skills" ? "on" : ""}" data-rtab="skills">⚡ 技能与能力 (${state.abilities.length}/10 · ${totals.totalCost}/${state.costCap})</button>
            </div>
            ${rightTab === "stats" ? renderStatsPanel() : renderSkillsPanel()}
          </section>
        </div>
      </div>
    `;

    // Bind events
    root.querySelector("#bJobs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-b-job]");
      if (btn) switchJob(btn.dataset.bJob);
    });
    root.querySelector("#bRightTabs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-rtab]");
      if (!btn) return;
      rightTab = btn.dataset.rtab;
      render();
    });
    root.querySelector("#bShareBtn")?.addEventListener("click", async () => {
      const code = encodeBuild(state);
      const url = `${location.origin}${location.pathname}${buildHash(`/s/${serverKey}/builder`, { b: code })}`;
      try {
        await navigator.clipboard.writeText(url);
        toast("配装分享链接已复制到剪贴板");
      } catch {
        window.prompt("复制以下配装分享链接：", url);
      }
      history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`, { b: code }));
    });
    root.querySelector("#bSaveBtn")?.addEventListener("click", () => {
      const defName = `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const name = window.prompt("给当前配装方案起个名字：", defName);
      if (!name || !name.trim()) return;
      const trimmed = name.trim();
      const snap = decodeBuild(encodeBuild(state));
      const idx = savedBuilds.findIndex((b) => b.name === trimmed);
      if (idx >= 0) savedBuilds[idx] = { name: trimmed, updatedAt: Date.now(), data: snap };
      else savedBuilds.unshift({ name: trimmed, updatedAt: Date.now(), data: snap });
      saveSavedBuilds(savedBuilds);
      toast(`已保存方案「${trimmed}」`);
      render();
    });
    root.querySelector("#bLoadSel")?.addEventListener("change", (ev) => {
      const idx = Number(ev.target.value);
      if (!Number.isInteger(idx) || !savedBuilds[idx]) return;
      const loaded = decodeBuild(encodeBuild(savedBuilds[idx].data));
      if (!loaded) return;
      Object.assign(state, loaded);
      toast(`已读取方案「${savedBuilds[idx].name}」`);
      render();
    });
    root.querySelector("#bDelSavedBtn")?.addEventListener("click", () => {
      const sel = root.querySelector("#bLoadSel");
      const names = savedBuilds.map((b, i) => `${i + 1}. ${b.name}`).join("\n");
      const raw = window.prompt(`输入要删除的方案编号（1~${savedBuilds.length}）：\n${names}`);
      const idx = Number(raw) - 1;
      if (!Number.isInteger(idx) || !savedBuilds[idx]) return;
      const [removed] = savedBuilds.splice(idx, 1);
      saveSavedBuilds(savedBuilds);
      toast(`已删除方案「${removed.name}」`);
      if (sel) sel.value = "";
      render();
    });
    root.querySelector("#bResetBtn")?.addEventListener("click", () => {
      state.gear = {};
      state.skills = [];
      state.abilities = [];
      toast("已清空当前配装");
      render();
    });

    // Left gear slots
    root.querySelector(".builderLeft")?.addEventListener("click", (ev) => {
      const clearBtn = ev.target.closest("[data-clear-gear]");
      if (clearBtn) {
        delete state.gear[clearBtn.dataset.clearGear];
        render();
        return;
      }
      const delCrest = ev.target.closest("[data-del-crest]");
      if (delCrest) {
        const g = state.gear[delCrest.dataset.delCrest];
        if (g?.crests) g.crests[Number(delCrest.dataset.crestIdx)] = "";
        render();
        return;
      }
      const fillCrest = ev.target.closest("[data-fill-crest]");
      if (fillCrest) {
        const key = fillCrest.dataset.fillCrest;
        const cid = fillCrest.dataset.crestId;
        const eq = resolveSlot(key);
        if (eq && state.gear[key]) {
          state.gear[key].crests = eq.crests.map((x) => x || cid);
          render();
        }
        return;
      }
      const openCrest = ev.target.closest("[data-open-crest]");
      if (openCrest) {
        openCrestPicker(openCrest.dataset.openCrest, Number(openCrest.dataset.crestIdx));
        return;
      }
      if (ev.target.closest("a, select")) return;
      const openGear = ev.target.closest("[data-open-gear]");
      if (openGear) {
        const def = GEAR_SLOTS.find((s) => s.key === openGear.dataset.openGear);
        if (def) openGearPicker(def);
      }
    });

    root.querySelector(".builderLeft")?.addEventListener("change", (ev) => {
      const sel = ev.target.closest("[data-change-tier]");
      if (!sel) return;
      const g = state.gear[sel.dataset.changeTier];
      if (!g) return;
      g.tierId = sel.value;
      render();
    });

    // Right skills & abilities panel
    root.querySelector("#bAddAbilityBtn")?.addEventListener("click", openAbilityPicker);
    root.querySelector("#bCostCap")?.addEventListener("change", (ev) => {
      const val = Number(ev.target.value);
      if (Number.isFinite(val)) {
        state.costCap = Math.max(20, Math.min(99, Math.round(val)));
        render();
      }
    });
    root.querySelector(".builderRight")?.addEventListener("click", (ev) => {
      const delSk = ev.target.closest("[data-del-skill]");
      if (delSk) {
        state.skills[Number(delSk.dataset.delSkill)] = "";
        render();
        return;
      }
      const openSk = ev.target.closest("[data-open-skill]");
      if (openSk) {
        openSkillPicker(Number(openSk.dataset.openSkill));
        return;
      }
      const delAb = ev.target.closest("[data-del-ab]");
      if (delAb) {
        state.abilities = state.abilities.filter((id) => id !== delAb.dataset.delAb);
        render();
      }
    });
  }

  render();
}
