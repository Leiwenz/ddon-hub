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
  { key: "main", slot: "main", label: "主武器", short: "主武", group: "left", irCount: true },
  { key: "head", slot: "head", label: "头部防具", short: "頭部", group: "left", irCount: true },
  { key: "body", slot: "body", label: "胴体防具", short: "胴體", group: "left", irCount: true },
  { key: "arms", slot: "arms", label: "腕部防具", short: "腕部", group: "left", irCount: true },
  { key: "legs", slot: "legs", label: "脚部防具", short: "腳部", group: "left", irCount: true },
  { key: "underwear", slot: "underwear", label: "内衣", short: "內衣", group: "left", irCount: false },
  { key: "legwear", slot: "legwear", label: "内裤", short: "內褲", group: "left", irCount: false },
  { key: "mantle", slot: "mantle", label: "披风", short: "披風", group: "left", irCount: false },
  { key: "sub", slot: "sub", label: "副武器", short: "副武", group: "right", irCount: true },
  { key: "jewelry1", slot: "jewelry", label: "首饰 1", short: "首飾1", group: "right", irCount: false },
  { key: "jewelry2", slot: "jewelry", label: "首饰 2", short: "首飾2", group: "right", irCount: false },
  { key: "jewelry3", slot: "jewelry", label: "首饰 3", short: "首飾3", group: "right", irCount: false },
  { key: "jewelry4", slot: "jewelry", label: "首饰 4", short: "首飾4", group: "right", irCount: false },
  { key: "accessory", slot: "accessory", label: "提灯", short: "提燈", group: "top", irCount: false },
];

const LEFT_SLOT_KEYS = ["main", "head", "body", "arms", "legs", "underwear", "legwear", "mantle"];
const RIGHT_SLOT_TRACK = ["sub", null, null, "jewelry1", "jewelry2", "jewelry3", "jewelry4", "emblem"];
const SLOT_BY_KEY = new Map(GEAR_SLOTS.map((s) => [s.key, s]));

const PHYS_LABELS = { Slash: "斬", Strike: "打", Pierce: "突", Blunt: "打", Shot: "射" };
const ELEM_LABELS = { Fire: "火", Ice: "冰", Thunder: "雷", Holy: "聖", Dark: "暗" };

function weightTierLabel(w) {
  if (w <= 0) return "無負重";
  if (w < 250) return "非常輕";
  if (w < 420) return "輕";
  if (w < 620) return "普通";
  if (w < 820) return "稍重";
  return "重";
}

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
  if (state.emblemNote?.trim()) compact.e = state.emblemNote.trim().slice(0, 120);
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
      emblemNote: typeof obj.e === "string" ? obj.e.slice(0, 120) : "",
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
    emblemNote: "",
  };
  let mainTab = "equip"; // "equip" | "resist" | "skills" | "sources"
  let selectedSlot = "main";
  let currentBuildName = "";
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
          selectedSlot = slotDef.key;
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
    if (selectedSlot === "sub" && !hasSub) selectedSlot = "main";
    const jobSkills = builder.customSkills?.[state.job] || [];
    const jobSkillById = new Map(jobSkills.map((s) => [s.id, s]));

    const totalCrestsEquipped = [...totals.usedCrestCounts.values()].reduce((a, b) => a + b, 0);
    const totalGearCount = totals.usedGearList.length;
    const totalGearSlots = hasSub ? 14 : 13;

    const renderDollSlot = (slotKey) => {
      if (!slotKey) {
        return `<div class="dollSlot spacerSlot" aria-hidden="true"><span></span></div>`;
      }
      if (slotKey === "emblem") {
        const isSelected = selectedSlot === "emblem";
        const hasNote = Boolean(state.emblemNote?.trim());
        return `
          <button type="button" class="dollSlot emblemSlot${isSelected ? " active" : ""}${hasNote ? " hasNote" : ""}" data-doll-slot="emblem" title="職階徽章（繼承龍力槽）：点击查看或记录徽章词条">
            <span class="emblemShield">${jobIconHtml(state.job)}</span>
            <span class="dollStarBar emblemBar"><span>徽章</span>${hasNote ? "<small>●</small>" : ""}</span>
          </button>`;
      }
      const def = SLOT_BY_KEY.get(slotKey);
      const disabled = slotKey === "sub" && !hasSub;
      const isSelected = selectedSlot === slotKey;
      if (disabled) {
        return `
          <div class="dollSlot disabled" title="当前职业无副武器">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotSub">無</span>
          </div>`;
      }
      const eq = resolveSlot(slotKey);
      if (!eq) {
        return `
          <button type="button" class="dollSlot empty${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" data-empty="1" title="点击选择${esc(def.label)}">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotPlus">+</span>
          </button>`;
      }
      const { item, tier, crestCount, crests } = eq;
      const disp = equipmentDisplay(meta, item, tier.id);
      const filledCrests = crests.filter(Boolean);
      const crestDots = crestCount > 0
        ? `<span class="dollCrestDots">${crests.map((cid) => {
            const c = cid ? builder.crestById.get(cid) : null;
            const col = c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "transparent";
            return `<i class="${c ? "on" : ""}" style="${c ? `background:${col}` : ""}"></i>`;
          }).join("")}</span>`
        : "";
      return `
        <button type="button" class="dollSlot filled${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" title="${esc(def.label)}：${esc(disp.label)}（单击查看/嵌紋章，双击更换）">
          ${equipIconHtml(item, 48)}
          ${crestDots}
          <span class="dollStarBar">${esc(tier.q > 0 ? "★".repeat(Math.min(4, tier.q)) : "0★")}${filledCrests.length ? `<small>+${filledCrests.length}</small>` : ""}</span>
        </button>`;
    };

    const renderInspectCard = () => {
      if (selectedSlot === "emblem") {
        const jobName = jobLabels[state.job] || state.job;
        return `
          <div class="ddonInspect">
            <div class="inspectTop">
              <div class="inspectEmblemBadge">${jobIconHtml(state.job)}</div>
              <div style="flex:1;min-width:0">
                <div class="inspectTopMeta">
                  <span class="cardSub">職階徽章（Job Emblem）</span>
                  <span class="tag accent">繼承龍力</span>
                </div>
                <div class="inspectTitle">${esc(jobName)} · 職階徽章</div>
              </div>
            </div>
            <div class="inspectIrBar">
              <b>職階專屬槽位</b>
              <span>首飾 4 下方 · 隨當前職業自動切換</span>
            </div>
            <div class="inspectEmptyBody">
              <p class="cardSub" style="margin:0 0 10px;line-height:1.55">
                對應遊戲內首飾 4 下方的紅盾職階徽章格（與副武器上方的提燈分屬不同槽位），用於記錄本套配裝的職階徽章強化與繼承龍力效果，並隨分享連結一併保存。
              </p>
              <label class="cardSub" style="display:block;margin-bottom:5px">徽章 / 繼承龍力詞條備註（可選，會寫入分享連結）：</label>
              <textarea id="bEmblemNote" rows="3" maxlength="120" placeholder="例如：火龍/白龍/黃金龍/對黑龍繼承詞條、覺醒職階徽章備註…" style="width:100%;box-sizing:border-box;background:#14171f;border:1px solid #353c4a;border-radius:7px;color:var(--fg);padding:7px 9px;font-size:12.5px;resize:vertical">${esc(state.emblemNote || "")}</textarea>
            </div>
          </div>`;
      }
      const def = SLOT_BY_KEY.get(selectedSlot) || SLOT_BY_KEY.get("main");
      const eq = resolveSlot(def.key);
      if (!eq) {
        const availCount = (equipBySlot.get(def.slot) || []).filter((e) => e.item.jobs.includes(state.job)).length;
        return `
          <div class="ddonInspect emptyInspect">
            <div class="inspectTop">
              <div class="inspectEmptyBadge">${esc(def.short)}</div>
              <div style="flex:1;min-width:0">
                <div class="cardSub">${esc(def.label)}</div>
                <div style="font-size:15px;font-weight:700;margin-top:2px">尚未装备</div>
              </div>
            </div>
            <div class="inspectIrBar">
              <span>${esc(jobLabels[state.job] || state.job)} 可选 ${availCount} 件</span>
            </div>
            <div class="inspectEmptyBody">
              <p class="cardSub" style="margin:0 0 12px">点击左侧纸娃娃中的任意装备格，或直接点击下方按钮为「${esc(def.label)}」挑选装备。</p>
              <button type="button" class="primary" data-open-gear="${esc(def.key)}" style="width:100%;padding:8px 12px">+ 选择 ${esc(def.label)}</button>
            </div>
          </div>`;
      }

      const { item, tier, stats, crestCount, crests } = eq;
      const disp = equipmentDisplay(meta, item, tier.id);
      const isWeapon = item.kind === "weapon";

      // Per-item crest bonus preview
      let itemCrestAtk = 0, itemCrestMatk = 0;
      for (const cid of crests) {
        const c = cid ? builder.crestById.get(cid) : null;
        if (!c) continue;
        for (const [ck, cv] of c.params || []) {
          if (ck === "ATTACK_UP_ELEMENT") itemCrestAtk += Number(cv || 0);
          if (ck === "MAGICATTACK_UP_ELEMENT") itemCrestMatk += Number(cv || 0);
        }
      }

      const tierControl = item.tiers.length > 1
        ? `<select class="inspectTierSel" data-change-tier="${esc(def.key)}" aria-label="星级">
            ${item.tiers.map((t) => `<option value="${esc(t.id)}" ${t.id === tier.id ? "selected" : ""}>${esc(starLabel(t.q))} (IR${tierStats(t).ir})</option>`).join("")}
          </select>`
        : `<span class="inspectStars">${esc(starLabel(tier.q))}</span>`;

      const physTag = PHYS_LABELS[item.phys] ? `<span class="inspectMiniTag">${PHYS_LABELS[item.phys]}</span>` : "";
      const eleTag = ELEM_LABELS[item.ele] ? `<span class="inspectMiniTag ele">${ELEM_LABELS[item.ele]}</span>` : "";

      const primaryLeftLabel = isWeapon ? `物理攻擊力 ${physTag}` : "物理防禦力";
      const primaryRightLabel = isWeapon ? `魔法攻擊力 ${eleTag}` : "魔法防禦力";
      const primaryLeftVal = isWeapon ? (Number(stats.atk || 0) + itemCrestAtk) : Number(stats.def || 0);
      const primaryRightVal = isWeapon ? (Number(stats.matk || 0) + itemCrestMatk) : Number(stats.mdef || 0);
      const primaryLeftSub = isWeapon && itemCrestAtk ? `基礎 ${stats.atk} + 紋章 ${itemCrestAtk}` : "";
      const primaryRightSub = isWeapon && itemCrestMatk ? `基礎 ${stats.matk} + 紋章 ${itemCrestMatk}` : "";

      const jobStripHtml = JOB_ORDER.map((jk) => {
        const ok = item.jobs.includes(jk);
        return `<span class="inspectJobIcon${ok ? " on" : ""}" title="${esc(jobLabels[jk] || jk)}">${jobIconHtml(jk)}</span>`;
      }).join("");

      const detailRows = [];
      const paramList = tier.params || [];
      let blowS = 0, blowB = 0;
      for (const [pk, pvRaw] of paramList) {
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv)) continue;
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S") blowS += pv;
        else if (pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") blowB += pv;
      }
      if (blowS || blowB) {
        const blowVal = blowS && blowB && blowS !== blowB ? `${blowS} / ${blowB}` : String(Math.max(blowS, blowB));
        detailRows.push(["擊飛強度", blowVal]);
      }
      for (const [pk, pvRaw] of paramList) {
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S" || pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") continue;
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv) || pv === 0) continue;
        detailRows.push([paramLabels[pk] || pk, pv > 0 ? `+${pv}` : String(pv)]);
      }
      detailRows.push(["重量", String(stats.w ?? 0)]);

      const crestRowsHtml = crestCount > 0
        ? `<div class="inspectCrestSection">
            <div class="inspectSectionCap">紋章槽（${crests.filter(Boolean).length} / ${crestCount}）</div>
            ${crests.map((cid, ci) => {
              const c = cid ? builder.crestById.get(cid) : null;
              if (!c) {
                return `
                  <button type="button" class="inspectCrestRow empty" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}">
                    <span class="crestDot sm emptyDot"></span>
                    <span class="cardSub">紋章槽 ${ci + 1} · 点击镶嵌紋章…</span>
                  </button>`;
              }
              const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070";
              const label = c.zh || c.ja || c.en || c.id;
              const pStr = (c.params || []).map(([k, v]) => `${crestParamLabels[k] || k}${v ? `+${v}` : ""}`).join(" ");
              const hasEmpty = crests.some((x) => !x);
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}" title="点击更换紋章">
                    <span class="crestDot sm" style="background:${dotColor}"></span>
                    <span class="inspectCrestName">${esc(label)}</span>
                    ${pStr ? `<span class="inspectCrestStat">${esc(pStr)}</span>` : ""}
                  </button>
                  ${hasEmpty ? `<button type="button" class="crestMiniBtn" data-fill-crest="${esc(def.key)}" data-crest-id="${esc(cid)}" title="用此紋章填满其余空槽">⧉</button>` : ""}
                  <button type="button" class="crestMiniBtn" data-del-crest="${esc(def.key)}" data-crest-idx="${ci}" title="卸下紋章">×</button>
                </div>`;
            }).join("")}
          </div>`
        : "";

      const srcTags = itemSourcesSummary(tier.id);
      const baseSrcTags = srcTags.length ? srcTags : itemSourcesSummary(item.id);
      const matHref = buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
      const craftHref = craftSet.has(tier.id)
        ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "craft" })
        : gradeSet.has(tier.id)
          ? buildHash(`/s/${serverKey}/craft`, { open: tier.id, tab: "gradeup" })
          : "";

      return `
        <div class="ddonInspect">
          <div class="inspectTop">
            ${equipIconHtml(item, 48)}
            <div style="flex:1;min-width:0">
              <div class="inspectTopMeta">
                <span class="cardSub">${esc(def.label)}</span>
                ${tierControl}
              </div>
              <div class="inspectTitle">
                <a href="${esc(equipmentHash(serverKey, item, tier.id))}">${esc(disp.label)}</a>
              </div>
            </div>
            <div class="inspectTopBtns">
              <button type="button" data-open-gear="${esc(def.key)}">更換</button>
              <button type="button" data-clear-gear="${esc(def.key)}" title="卸下">×</button>
            </div>
          </div>

          <div class="inspectBigStats">
            <div class="inspectBigStat">
              <div class="cardSub">${primaryLeftLabel}</div>
              <div class="inspectBigNum">${primaryLeftVal}</div>
              ${primaryLeftSub ? `<div class="inspectBigSub">${esc(primaryLeftSub)}</div>` : ""}
            </div>
            <div class="inspectBigStat">
              <div class="cardSub">${primaryRightLabel}</div>
              <div class="inspectBigNum">${primaryRightVal}</div>
              ${primaryRightSub ? `<div class="inspectBigSub">${esc(primaryRightSub)}</div>` : ""}
            </div>
          </div>

          <div class="inspectIrBar">
            <b>IR. ${stats.ir || 0}</b>
            <span>LV.${stats.lv || item.lv || 1}~</span>
            <span class="spacer"></span>
            <span style="font-size:11px;opacity:.9">${baseSrcTags.length ? baseSrcTags.join(" / ") : "图鉴装备"}</span>
          </div>

          <div class="inspectJobStrip">${jobStripHtml}</div>

          <div class="inspectDetails">
            ${detailRows.map(([k, v]) => `
              <div class="inspectDetailRow">
                <span>${esc(k)}</span>
                <b>${esc(v)}</b>
              </div>`).join("")}
          </div>

          ${crestRowsHtml}

          <div class="inspectFoot">
            <span>集市 <b style="color:${item.bazaar ? "var(--ok)" : "var(--err)"}">${item.bazaar ? "OK" : "NG"}</b></span>
            ${item.sell ? `<span>出售 <b>${Number(item.sell).toLocaleString()} G</b></span>` : ""}
            <span class="spacer"></span>
            ${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>
        </div>`;
    };

    const renderEquipTab = () => {
      // Bottom-left 6-cell quick summary (matches game's 6 orb slots)
      const quickHighlights = [];
      for (const [k, v] of [...totals.slayers.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#e0b153", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, v] of [...totals.inflicts.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#c886ff", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, lbl] of ELEMENT_RESISTS) {
        if (quickHighlights.length >= 6) break;
        const v = totals.elemResists[k] || 0;
        quickHighlights.push({ dot: "#57c08a", label: `${lbl}耐性`, val: v >= 0 ? `+${v}` : String(v) });
      }
      while (quickHighlights.length < 6) {
        quickHighlights.push({ dot: "#6f7785", label: "能力 Cost", val: `${totals.totalCost}/${state.costCap}` });
      }
      const sixGrid = quickHighlights.slice(0, 6);

      const hpPct = Math.min(100, totals.maxHp > 0 ? Math.max(18, Math.round((totals.maxHp / 1000) * 100)) : 8);
      const stPct = Math.min(100, totals.maxSt > 0 ? Math.max(18, Math.round((totals.maxSt / 600) * 100)) : 8);

      return `
        <div class="ddonEquipLayout">
          <!-- Left: Status Panel (aligned with in-game left status table) -->
          <section class="ddonStatusPane">
            <div class="ddonCharHead">
              <div class="ddonCharName">
                <span class="ddonCrestMark">◆</span>
                <b>${esc(currentBuildName || `${srvInfo.label}`)}</b>
              </div>
              <div class="ddonCharMeta">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
            </div>

            <div class="ddonBarsRow">
              <div class="ddonBarItem">
                <div class="ddonBarHead">
                  <span>HP 裝備加成</span>
                  <b>${totals.maxHp ? `+${totals.maxHp}` : "+0"}</b>
                </div>
                <div class="ddonBarTrack"><i class="hp" style="width:${hpPct}%"></i></div>
              </div>
              <div class="ddonBarItem">
                <div class="ddonBarHead">
                  <span>ST 裝備加成</span>
                  <b>${totals.maxSt ? `+${totals.maxSt}` : "+0"}</b>
                </div>
                <div class="ddonBarTrack"><i class="st" style="width:${stPct}%"></i></div>
              </div>
            </div>

            <div class="ddonStatTable">
              <div class="ddonStatRow">
                <span>物理攻擊力</span>
                <b title="${totals.crestAtk ? `裝備 ${totals.equipAtk} + 紋章 ${totals.crestAtk}` : ""}">
                  ${totals.totalAtk}${totals.crestAtk ? `<small class="statCrestTag">+${totals.crestAtk}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>魔法攻擊力</span>
                <b title="${totals.crestMatk ? `裝備 ${totals.equipMatk} + 紋章 ${totals.crestMatk}` : ""}">
                  ${totals.totalMatk}${totals.crestMatk ? `<small class="statCrestTag">+${totals.crestMatk}</small>` : ""}
                </b>
              </div>
              <div class="ddonStatRow">
                <span>物理防禦力</span>
                <b>${totals.equipDef}</b>
              </div>
              <div class="ddonStatRow">
                <span>魔法防禦力</span>
                <b>${totals.equipMdef}</b>
              </div>
              <div class="ddonStatRow">
                <span>擊飛強度 (斬)</span>
                <b>${totals.blowSlash + totals.crestBlow}${totals.crestBlow ? `<small class="statCrestTag">+${totals.crestBlow}</small>` : ""}</b>
              </div>
              <div class="ddonStatRow">
                <span>擊飛強度 (打)</span>
                <b>${totals.blowBlunt + totals.crestBlow}</b>
              </div>
              <div class="ddonStatRow">
                <span>眩暈攻擊力</span>
                <b>${totals.knockout}${totals.crestKo ? `<small class="statCrestTag">+${totals.crestKo}</small>` : ""}</b>
              </div>
              <div class="ddonStatRow">
                <span>耐久力</span>
                <b>${totals.endurance}</b>
              </div>
              <div class="ddonStatRow">
                <span>格擋力</span>
                <b>${totals.guard}</b>
              </div>
              <div class="ddonStatRow">
                <span>生命治療力</span>
                <b>${totals.healing}</b>
              </div>
            </div>

            <div class="ddonOrbGrid" data-goto-tab="resist" title="点击查看完整抗性与特性面板">
              ${sixGrid.map((g) => `
                <div class="ddonOrbRow">
                  <span class="ddonOrbDot" style="background:${g.dot}"></span>
                  <span class="ddonOrbLbl">${esc(g.label)}</span>
                  <b>${esc(g.val)}</b>
                </div>`).join("")}
            </div>
          </section>

          <!-- Center: Paper-Doll Equipment Slots (Top Lantern above Sub + Left 8 + Center + Right 8 ending in Emblem) -->
          <section class="ddonDollWrap">
            <div class="dollTopRow">
              <div class="dollTopHint">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
              <div class="dollTopLantern">
                ${renderDollSlot("accessory")}
              </div>
            </div>
            <div class="ddonDollPane">
              <div class="dollCol leftCol">
                ${LEFT_SLOT_KEYS.map(renderDollSlot).join("")}
              </div>
              <div class="dollCenter">
                <div class="dollCanvas">
                  <div class="dollJobEmblem">${jobIconHtml(state.job)}</div>
                  <div class="dollJobName">${esc(jobLabels[state.job] || state.job)}</div>
                  <div class="dollSummaryPills">
                    <span>已裝備 <b>${totalGearCount} / ${totalGearSlots}</b></span>
                    <span>紋章 <b>${totalCrestsEquipped}</b> 枚</span>
                    <span style="${totals.totalCost > state.costCap ? "color:var(--err)" : ""}">Cost <b>${totals.totalCost} / ${state.costCap}</b></span>
                  </div>
                  <div class="dollQuickActions">
                    <button type="button" data-goto-tab="skills">⚡ 技能·能力</button>
                    <button type="button" data-goto-tab="sources">🧪 獲取與配方</button>
                  </div>
                  <div class="dollHint">单击空槽选装备 · 单击已装格在右侧改星/嵌紋章 · 双击更换</div>
                </div>
                <div class="dollWeightBar" title="${totals.crestWeightDown ? `原始重量 ${totals.weight} - 紋章減重 ${totals.crestWeightDown}` : "装备净重量"}">
                  <span class="dollWeightTier">⚖ ${weightTierLabel(totals.netWeight)}</span>
                  <b class="dollWeightNum">${totals.netWeight}</b>
                </div>
              </div>
              <div class="dollCol rightCol">
                ${RIGHT_SLOT_TRACK.map(renderDollSlot).join("")}
              </div>
            </div>
          </section>

          <!-- Right: In-game Dark Gold-Border Inspect & Crest Panel -->
          <section class="ddonInspectPane">
            ${renderInspectCard()}
          </section>
        </div>
      `;
    };

    const renderResistTab = () => {
      const elemHtml = ELEMENT_RESISTS.map(([k, lbl]) => {
        const val = totals.elemResists[k] || 0;
        const barW = Math.min(100, Math.abs(val));
        return `
          <div class="resistBox">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span>${lbl}屬性耐性</span>
              <b style="color:${val > 0 ? "var(--ok)" : val < 0 ? "var(--err)" : "var(--fg)"}">${val >= 0 ? `+${val}` : val}</b>
            </div>
            <div class="ddonBarTrack" style="margin-top:5px"><i class="${val < 0 ? "hp" : "st"}" style="width:${barW}%"></i></div>
          </div>`;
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

      return `
        <div class="ddonSubPane">
          <h3>屬性耐性</h3>
          <div class="resistGrid">${elemHtml}</div>

          <h3>對敵特攻（裝備 + 紋章合計）</h3>
          <div class="chipRow">${slayerHtml || `<span class="cardSub">尚未附加對敵特攻</span>`}</div>

          <h3>異常與弱化積蓄</h3>
          <div class="chipRow">${inflictHtml || `<span class="cardSub">尚未附加異常積蓄</span>`}</div>

          <h3>異常狀態耐性</h3>
          <div class="chipRow">${ailmentHtml || `<span class="cardSub">尚未附加異常耐性</span>`}</div>

          ${extraHtml ? `<h3>其他特效與增益</h3><div class="chipRow">${extraHtml}</div>` : ""}
        </div>`;
    };

    const renderSkillsTab = () => {
      const overCap = totals.totalCost > state.costCap;
      const pct = Math.min(100, Math.round((totals.totalCost / Math.max(1, state.costCap)) * 100));

      const skillSlotsHtml = Array.from({ length: 4 }, (_, i) => {
        const sid = state.skills[i] || "";
        const sk = sid ? jobSkillById.get(sid) : null;
        if (!sk) {
          return `
            <div class="ddonSkillRow emptySlot" data-open-skill="${i}">
              <span class="tag">槽 ${i + 1}</span>
              <span class="cardSub">点击选择自定義技能…</span>
            </div>`;
        }
        return `
          <div class="ddonSkillRow filled">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="tag accent">槽 ${i + 1}</span>
              <b>${esc(sk.zh)}</b>
              <span class="cardSub">${esc(sk.ja || "")}</span>
              <span class="spacer"></span>
              <button type="button" data-open-skill="${i}" style="padding:1px 7px;font-size:11px">更換</button>
              <button type="button" data-del-skill="${i}" style="padding:1px 6px;font-size:11px">×</button>
            </div>
            ${sk.descZh ? `<div class="cardSub" style="white-space:pre-line;margin-top:5px">${esc(sk.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      const abilitySlotsHtml = Array.from({ length: 10 }, (_, idx) => {
        const id = state.abilities[idx];
        const a = id ? builder.abilityById.get(id) : null;
        if (!a) {
          return `
            <button type="button" class="ddonAbilityCell empty" data-add-ab>
              <span class="cardSub">+ 能力槽 ${idx + 1}</span>
            </button>`;
        }
        const jText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
        return `
          <div class="ddonAbilityCell filled" title="${esc(a.descZh || "")}">
            <div class="ddonAbilityHead">
              <b>${esc(a.zh || a.ja || a.en)}</b>
              <span class="tag">${esc(jText)}</span>
              <span class="spacer"></span>
              <span class="ddonCostGem">${a.cost}</span>
              <button type="button" data-del-ab="${esc(id)}" style="padding:0 5px;font-size:11px;line-height:1.4" title="卸下">×</button>
            </div>
            ${a.descZh ? `<div class="cardSub ddonAbilityDesc">${esc(a.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      return `
        <div class="ddonSkillsLayout">
          <div class="ddonSkillsLeft">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <div class="ddonPanelLabel">自定義技能 主面板</div>
              <span class="spacer"></span>
              <a class="chip" href="${esc(buildHash(`/s/${serverKey}/skills`, { job: state.job }))}">⚡ 技能倍率表 →</a>
            </div>
            <div class="ddonSkillStack">${skillSlotsHtml}</div>
          </div>

          <div class="ddonSkillsRight">
            <div class="ddonCostHeader">
              <div class="costBarWrap" style="flex:1">
                <div class="costBarFill${overCap ? " over" : ""}" style="width:${pct}%"></div>
                <span class="costBarText">${totals.totalCost} / ${state.costCap}${overCap ? "（超出上限）" : ""}</span>
              </div>
              <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
                上限
                <input type="number" id="bCostCap" min="20" max="99" value="${state.costCap}" style="width:52px;padding:2px 6px;font-size:12px">
              </label>
              <button type="button" class="primary" id="bAddAbilityBtn" style="padding:4px 10px;font-size:12px">+ 挑選能力</button>
            </div>
            <div class="ddonAbilityMatrix">${abilitySlotsHtml}</div>
          </div>
        </div>`;
    };

    const renderSourcesTab = () => {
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
            ${equipIconHtml(item, 24)}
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
            <span class="crestDot sm" style="background:${c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "#7fb2ff"}"></span>
            <span class="tag accent">紋章 ×${count}</span>
            <a href="${esc(matHref)}"><b>${esc(label)}</b></a>
            <span class="cardSub">${tags.length ? tags.join(" / ") : "查看来源"}</span>
            <span class="spacer"></span>
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }

      return `
        <div class="ddonSubPane">
          <h3>本套配裝 · ${esc(srvInfo.label)} 獲取與配方總覽（${sourceRows.length} 項）</h3>
          <div class="builderSourceList" style="max-height:none">
            ${sourceRows.length ? sourceRows.join("") : `<div class="empty">請先在「狀態·裝備」頁簽選擇裝備或紋章，這裡將自動匯總本服獲取途徑與製作配方</div>`}
          </div>
        </div>`;
    };

    const sourceItemCount = totals.usedGearList.length + totals.usedCrestCounts.size;
    const savedOptionsHtml = savedBuilds.length
      ? savedBuilds.map((b, i) => `<option value="${i}">${esc(b.name)} (${esc(jobLabels[b.data.job] || b.data.job)})</option>`).join("")
      : `<option value="">暂无已保存方案</option>`;

    root.innerHTML = `
      <div class="wrap">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 角色配装器</div>
          <span class="tag accent">遊戲介面佈局 · 14 槽紙娃娃 · 紋章與能力 Cost · 連結分享</span>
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

        <div class="ddonSheet">
          <div class="ddonTabs" id="bMainTabs" role="tablist">
            <button type="button" class="ddonTab ${mainTab === "equip" ? "on" : ""}" data-mtab="equip">狀態·裝備</button>
            <button type="button" class="ddonTab ${mainTab === "resist" ? "on" : ""}" data-mtab="resist">抗性和特性</button>
            <button type="button" class="ddonTab ${mainTab === "skills" ? "on" : ""}" data-mtab="skills">技能·能力 <small>${state.abilities.length}/10 · ${totals.totalCost}/${state.costCap}</small></button>
            <button type="button" class="ddonTab ${mainTab === "sources" ? "on" : ""}" data-mtab="sources">獲取與配方 <small>${sourceItemCount}</small></button>
          </div>

          <div class="ddonSheetBody" id="bSheetBody">
            ${mainTab === "equip"
              ? renderEquipTab()
              : mainTab === "resist"
                ? renderResistTab()
                : mainTab === "skills"
                  ? renderSkillsTab()
                  : renderSourcesTab()}
          </div>
        </div>
      </div>
    `;

    // Bind top toolbar & tabs
    root.querySelector("#bJobs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-b-job]");
      if (btn) switchJob(btn.dataset.bJob);
    });
    root.querySelector("#bMainTabs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-mtab]");
      if (!btn) return;
      mainTab = btn.dataset.mtab;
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
      const defName = currentBuildName || `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const name = window.prompt("给当前配装方案起个名字：", defName);
      if (!name || !name.trim()) return;
      const trimmed = name.trim();
      currentBuildName = trimmed;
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
      currentBuildName = savedBuilds[idx].name;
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
      state.emblemNote = "";
      currentBuildName = "";
      toast("已清空当前配装");
      render();
    });

    // Sheet body delegated events
    const bodyEl = root.querySelector("#bSheetBody");
    bodyEl?.addEventListener("click", (ev) => {
      const gotoTab = ev.target.closest("[data-goto-tab]");
      if (gotoTab) {
        mainTab = gotoTab.dataset.gotoTab;
        render();
        return;
      }
      const dollBtn = ev.target.closest("[data-doll-slot]");
      if (dollBtn) {
        const key = dollBtn.dataset.dollSlot;
        selectedSlot = key;
        if (dollBtn.dataset.empty === "1") {
          const def = SLOT_BY_KEY.get(key);
          if (def) openGearPicker(def);
        } else {
          render();
        }
        return;
      }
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
      const openGear = ev.target.closest("[data-open-gear]");
      if (openGear) {
        const def = SLOT_BY_KEY.get(openGear.dataset.openGear);
        if (def) openGearPicker(def);
        return;
      }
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
        return;
      }
      if (ev.target.closest("#bAddAbilityBtn, [data-add-ab]")) {
        openAbilityPicker();
      }
    });

    bodyEl?.addEventListener("dblclick", (ev) => {
      const dollBtn = ev.target.closest("[data-doll-slot]");
      if (!dollBtn || dollBtn.dataset.empty === "1") return;
      const def = SLOT_BY_KEY.get(dollBtn.dataset.dollSlot);
      if (def) openGearPicker(def);
    });

    bodyEl?.addEventListener("change", (ev) => {
      const tierSel = ev.target.closest("[data-change-tier]");
      if (tierSel) {
        const g = state.gear[tierSel.dataset.changeTier];
        if (!g) return;
        g.tierId = tierSel.value;
        render();
        return;
      }
      if (ev.target.id === "bCostCap") {
        const val = Number(ev.target.value);
        if (Number.isFinite(val)) {
          state.costCap = Math.max(20, Math.min(99, Math.round(val)));
          render();
        }
      }
    });

    bodyEl?.addEventListener("input", (ev) => {
      if (ev.target.id === "bEmblemNote") {
        state.emblemNote = ev.target.value.slice(0, 120);
        const embBtn = bodyEl.querySelector('[data-doll-slot="emblem"]');
        if (embBtn) embBtn.classList.toggle("hasNote", Boolean(state.emblemNote.trim()));
      }
    });
  }

  render();
}
