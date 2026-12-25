import {
  CUSTOM_GEAR_ID, EMBLEM_STAT_DEFS, GEAR_SLOTS, JOB_ORDER, SLOT_BY_KEY, clampInt,
  emptyEmblemState, normalizeCustomGear, normalizeEmblem,
} from "./builder-model.js";

function packCustomGear(c) {
  // Missing IR and weight use nonzero defaults, so explicit zeroes must be stored.
  const out = { n: c.name, q: c.q, cr: c.crest, ir: c.ir, w: c.w };
  for (const k of ["lv", "atk", "matk", "def", "mdef", "blow", "ko", "crit", "end", "hp", "st"]) {
    if (c[k]) out[k] = c[k];
  }
  if (c.phys) out.ph = c.phys;
  if (c.ele) out.el = c.ele;
  if (c.iconId) out.ic = c.iconId;
  return out;
}

// Both wire versions use the same optional suffix after the gear identifiers.
// Empty positions before an enhancement must stay in place.
function appendGearOptions(entry, gear, isCustom, compact) {
  const plus = isCustom ? 0 : clampInt(gear.plus, 0, 3);
  const crests = compact
    ? trimArrayEnd((gear.crests || []).map(x => x ? numOrStr(x) : 0))
    : (gear.crests || []).map(x => x || "");
  const rolls = (gear.rolls || [])
    .filter(r => Array.isArray(r) && r[0] && Number.isFinite(Number(r[1])) && Number(r[1]) !== 0)
    .slice(0, isCustom ? 5 : 3)
    .map(([key, value]) => [compact ? shortenRollKey(key) : String(key), Math.round(Number(value))]);
  const bonuses = (gear.bonuses || [])
    .filter(b => b && (b.id || b.text))
    .slice(0, 2)
    .map(b => {
      if (b.t === "red" || b.t === "pur") return [compact ? b.t[0] : b.t, String(b.text || "").slice(0, 60)];
      return [compact ? numOrStr(b.id) : String(b.id), Math.max(1, Math.min(10, Number(b.lv || 6)))];
    });
  if (crests.some(Boolean) || rolls.length || bonuses.length || plus) entry.push(crests);
  if (rolls.length || bonuses.length || plus) entry.push(rolls);
  if (bonuses.length || plus) entry.push(bonuses);
  if (plus) entry.push(plus);
  return entry;
}

function packEmblemStats(state) {
  const stats = {};
  for (const [key, value] of Object.entries(state.emblem?.stats || {})) {
    const n = Number(value);
    if (Number.isFinite(n) && n !== 0) stats[key] = Math.round(n);
  }
  return stats;
}

export function encodeBuild(state) {
  const packedSkills = Array.from({ length: 8 }, (_, i) => String(state.skills?.[i] || ""));
  while (packedSkills.length && !packedSkills[packedSkills.length - 1]) packedSkills.pop();
  const compact = {
    j: state.job,
    c: state.costCap,
    g: {},
    s: packedSkills,
    a: (state.abilities || []).slice(0, 10),
  };
  if (state.name?.trim()) compact.n = state.name.trim().slice(0, 40);
  const emStats = packEmblemStats(state);
  const emGems = (state.emblem?.gems || []).slice(0, 4).map((g) => {
    if (!g) return null;
    if (g.t === "ab" && g.id) return ["ab", String(g.id), Number(g.lv || 6)];
    if (g.t === "red" && g.text) return ["red", String(g.text).slice(0, 60)];
    return null;
  });
  if (Object.keys(emStats).length || emGems.some(Boolean)) {
    compact.em = {};
    if (Object.keys(emStats).length) compact.em.s = emStats;
    if (emGems.some(Boolean)) compact.em.g = emGems;
  }
  for (const [k, v] of Object.entries(state.gear || {})) {
    if (!v?.id) continue;
    const isCustom = v.id === CUSTOM_GEAR_ID && v.custom;
    const entry = isCustom ? ["~", packCustomGear(v.custom)] : [v.id, v.tierId];
    compact.g[k] = appendGearOptions(entry, v, isCustom, false);
  }
  return bytesToB64Url(new TextEncoder().encode(JSON.stringify(compact)));
}

export function decodeBuild(raw) {
  if (!raw) return null;
  try {
    const bytes = b64UrlToBytes(raw);
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const gear = {};
    for (const [k, val] of Object.entries(obj.g || {})) {
      if (SLOT_BY_KEY.has(k) && Array.isArray(val) && val[0]) {
        const isCustom = val[0] === "~" && val[1] && typeof val[1] === "object";
        const maxRolls = isCustom ? 5 : 3;
        const rolls = Array.isArray(val[3])
          ? val[3].filter((r) => Array.isArray(r) && r[0]).slice(0, maxRolls).map(([pk, pv]) => [String(pk), Number(pv || 0)])
          : [];
        const bonuses = Array.isArray(val[4])
          ? val[4].filter((b) => Array.isArray(b) && b[0]).slice(0, 2).map(([a, b]) => {
              if (a === "red" || a === "pur") return { t: a, text: String(b || "").slice(0, 60) };
              return { t: "ab", id: String(a), lv: Math.max(1, Math.min(10, Number(b || 6))) };
            })
          : [];
        if (isCustom) {
          gear[k] = {
            id: CUSTOM_GEAR_ID,
            tierId: CUSTOM_GEAR_ID,
            custom: normalizeCustomGear(val[1], k === "main" || k === "sub"),
            crests: Array.isArray(val[2]) ? val[2].map((x) => String(x || "")) : [],
            rolls,
            bonuses,
          };
        } else {
          gear[k] = {
            id: String(val[0]),
            tierId: String(val[1] || val[0]),
            crests: Array.isArray(val[2]) ? val[2].map((x) => String(x || "")) : [],
            rolls,
            bonuses,
            plus: clampInt(val[5], 0, 3, 0),
          };
        }
      }
    }
    return {
      name: typeof obj.n === "string" ? obj.n.slice(0, 40) : "",
      job: JOB_ORDER.includes(obj.j) ? obj.j : "high_scepter",
      costCap: Number.isFinite(Number(obj.c)) ? Math.max(20, Math.min(99, Number(obj.c))) : 63,
      gear,
      skills: Array.isArray(obj.s) ? obj.s.slice(0, 8).map((x) => String(x || "")) : [],
      abilities: Array.isArray(obj.a) ? obj.a.slice(0, 10).map(String) : [],
      emblem: normalizeEmblem(obj.em, typeof obj.e === "string" ? obj.e : ""),
    };
  } catch {
    return null;
  }
}

function shortenRollKey(k) {
  const s = String(k || "");
  if (s.startsWith("INFLICT_")) return `I:${s.slice(8)}`;
  if (s.endsWith("_SLAYER")) return `S:${s.slice(0, -7)}`;
  if (s.startsWith("RESIST_")) return `R:${s.slice(7)}`;
  if (s.endsWith("_RESIST")) return `E:${s.slice(0, -7)}`;
  if (s.startsWith("STAT_")) return `T:${s.slice(5)}`;
  return s;
}

function expandRollKey(k) {
  const s = String(k || "");
  if (s.startsWith("I:")) return `INFLICT_${s.slice(2)}`;
  if (s.startsWith("S:")) return `${s.slice(2)}_SLAYER`;
  if (s.startsWith("R:")) return `RESIST_${s.slice(2)}`;
  if (s.startsWith("E:")) return `${s.slice(2)}_RESIST`;
  if (s.startsWith("T:")) return `STAT_${s.slice(2)}`;
  return s;
}

function trimArrayEnd(arr) {
  while (arr.length && (arr[arr.length - 1] === 0 || arr[arr.length - 1] === "" || arr[arr.length - 1] == null)) {
    arr.pop();
  }
  return arr;
}

function numOrStr(val) {
  const s = String(val || "");
  return /^[1-9]\d*$/.test(s) ? Number(s) : s;
}

function bytesToB64Url(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64UrlToBytes(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

export function packBuildV2(state) {
  const jobIdx = Math.max(0, JOB_ORDER.indexOf(state.job));
  const costCap = Number.isFinite(Number(state.costCap)) ? Math.max(20, Math.min(99, Math.round(Number(state.costCap)))) : 63;
  const name = state.name?.trim() ? state.name.trim().slice(0, 40) : "";

  const gearEntries = [];
  for (let slotIdx = 0; slotIdx < GEAR_SLOTS.length; slotIdx++) {
    const def = GEAR_SLOTS[slotIdx];
    const v = state.gear?.[def.key];
    if (!v?.id) continue;
    const isCustom = v.id === CUSTOM_GEAR_ID && v.custom;
    let entry;
    if (isCustom) {
      const c = normalizeCustomGear(v.custom, def.key === "main" || def.key === "sub");
      const customTuple = [c.name, c.q, c.crest, c.ir, c.lv, c.w, ...trimArrayEnd([
        c.atk, c.matk, c.def, c.mdef, c.blow, c.ko, c.crit, c.end, c.hp, c.st,
        c.phys, c.ele, c.iconId,
      ])];
      entry = [slotIdx, "~", customTuple];
    } else {
      const idVal = numOrStr(v.id);
      const tidVal = numOrStr(v.tierId || v.id);
      const tidDiff = typeof idVal === "number" && typeof tidVal === "number" ? tidVal - idVal : tidVal;
      entry = [slotIdx, idVal, tidDiff];
    }
    gearEntries.push(appendGearOptions(entry, v, isCustom, true));
  }

  const skillsArr = trimArrayEnd(Array.from({ length: 8 }, (_, i) => (state.skills?.[i] ? numOrStr(state.skills[i]) : 0)));
  const abilitiesArr = (state.abilities || []).slice(0, 10).map((id) => numOrStr(id));

  const emStats = packEmblemStats(state);
  const emGems = trimArrayEnd((state.emblem?.gems || []).slice(0, 4).map((g) => {
    if (!g) return 0;
    if (g.t === "ab" && g.id) return [numOrStr(g.id), Math.max(1, Math.min(10, Number(g.lv || 6)))];
    if (g.t === "red" && g.text) return ["r", String(g.text).slice(0, 60)];
    return 0;
  }));

  const out = [2, jobIdx, costCap, name, gearEntries, skillsArr, abilitiesArr];
  if (Object.keys(emStats).length || emGems.length) {
    out.push(trimArrayEnd([Object.keys(emStats).length ? emStats : 0, emGems.length ? emGems : 0]));
  }
  return out;
}

export function unpackBuildV2(arr) {
  if (!Array.isArray(arr) || arr[0] !== 2) return null;
  const job = JOB_ORDER[Number(arr[1])] || "high_scepter";
  const costCap = Number.isFinite(Number(arr[2])) ? Math.max(20, Math.min(99, Number(arr[2]))) : 63;
  const name = typeof arr[3] === "string" ? arr[3].slice(0, 40) : "";
  const gear = {};

  for (const entry of Array.isArray(arr[4]) ? arr[4] : []) {
    if (!Array.isArray(entry) || entry.length < 3) continue;
    const def = GEAR_SLOTS[Number(entry[0])];
    if (!def) continue;
    const key = def.key;
    const isCustom = entry[1] === "~" && Array.isArray(entry[2]);
    const maxRolls = isCustom ? 5 : 3;
    const crests = Array.isArray(entry[3]) ? entry[3].map((x) => (x && x !== 0 ? String(x) : "")) : [];
    const rolls = Array.isArray(entry[4])
      ? entry[4]
          .filter((r) => Array.isArray(r) && r[0])
          .slice(0, maxRolls)
          .map(([pk, pv]) => [expandRollKey(pk), Number(pv || 0)])
      : [];
    const bonuses = Array.isArray(entry[5])
      ? entry[5]
          .filter((b) => Array.isArray(b) && b[0] != null && b[0] !== "")
          .slice(0, 2)
          .map(([a, b]) => {
            if (a === "r" || a === "red") return { t: "red", text: String(b || "").slice(0, 60) };
            if (a === "p" || a === "pur") return { t: "pur", text: String(b || "").slice(0, 60) };
            return { t: "ab", id: String(a), lv: Math.max(1, Math.min(10, Number(b || 6))) };
          })
      : [];

    if (isCustom) {
      const t = entry[2];
      gear[key] = {
        id: CUSTOM_GEAR_ID,
        tierId: CUSTOM_GEAR_ID,
        custom: normalizeCustomGear({
          name: t[0], q: t[1], crest: t[2], ir: t[3], lv: t[4], w: t[5],
          atk: t[6], matk: t[7], def: t[8], mdef: t[9], blow: t[10], ko: t[11],
          crit: t[12], end: t[13], hp: t[14], st: t[15],
          phys: t[16] || "", ele: t[17] || "", iconId: t[18] || 0,
        }, key === "main" || key === "sub"),
        crests,
        rolls,
        bonuses,
      };
    } else {
      const baseId = String(entry[1]);
      const tierId = typeof entry[1] === "number" && typeof entry[2] === "number"
        ? String(entry[1] + entry[2])
        : String(entry[2] || baseId);
      gear[key] = {
        id: baseId,
        tierId,
        crests,
        rolls,
        bonuses,
        plus: clampInt(entry[6], 0, 3, 0),
      };
    }
  }

  const skills = Array.isArray(arr[5]) ? arr[5].slice(0, 8).map((x) => (x && x !== 0 ? String(x) : "")) : [];
  const abilities = Array.isArray(arr[6]) ? arr[6].slice(0, 10).map((x) => String(x)) : [];

  const emblem = emptyEmblemState();
  const emRaw = Array.isArray(arr[7]) ? arr[7] : null;
  if (emRaw) {
    if (emRaw[0] && typeof emRaw[0] === "object") {
      for (const [k] of EMBLEM_STAT_DEFS) {
        const n = Number(emRaw[0][k]);
        if (Number.isFinite(n) && n !== 0) emblem.stats[k] = Math.max(-999, Math.min(999, Math.round(n)));
      }
    }
    const gems = Array.isArray(emRaw[1]) ? emRaw[1] : [];
    for (let i = 0; i < 4; i++) {
      const g = gems[i];
      if (!Array.isArray(g)) continue;
      if ((g[0] === "r" || g[0] === "red") && g[1]) {
        emblem.gems[i] = { t: "red", text: String(g[1]).slice(0, 60) };
      } else if (g[0] != null && g[0] !== "" && g[0] !== 0) {
        emblem.gems[i] = { t: "ab", id: String(g[0]), lv: Math.max(1, Math.min(10, Number(g[1] || 6))) };
      }
    }
  }

  return { name, job, costCap, gear, skills, abilities, emblem };
}

export async function encodeBuildCompressed(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(packBuildV2(state)));
  if (typeof CompressionStream === "function") {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const buf = new Uint8Array(await new Response(stream).arrayBuffer());
      return `z.${bytesToB64Url(buf)}`;
    } catch {
      // fallback to uncompressed v2
    }
  }
  return `2.${bytesToB64Url(bytes)}`;
}

export async function decodeBuildAny(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    if (raw.startsWith("z.")) {
      if (typeof DecompressionStream !== "function") return null;
      const bytes = b64UrlToBytes(raw.slice(2));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const text = new TextDecoder().decode(await new Response(stream).arrayBuffer());
      return unpackBuildV2(JSON.parse(text));
    }
    if (raw.startsWith("2.")) {
      const text = new TextDecoder().decode(b64UrlToBytes(raw.slice(2)));
      return unpackBuildV2(JSON.parse(text));
    }
  } catch {
    return null;
  }
  return decodeBuild(raw);
}
