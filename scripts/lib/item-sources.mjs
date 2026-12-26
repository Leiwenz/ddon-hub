import { parseCsvObjects } from "./sources.mjs";

function bucket(map, key, Type = Map) {
  if (!map.has(key)) map.set(key, new Type());
  return map.get(key);
}

export function normalizeChance(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Number((n <= 1 ? n : Math.min(1, n / 100)).toFixed(4));
}

// Legacy's map editor multiplies ordinary DropChance by 100 for display.
// Only quest/caution Rate is already in percent. Clamp outliers after scaling.
export function legacyDropChance(raw, field) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(Math.min(1, field === "Rate" ? value / 100 : value).toFixed(4));
}

export function collectDropsForServer(server) {
  const variants = Object.entries(server.variants || {});
  const out = new Map();
  // Finish each channel in declaration order. Within it a stable sort ranks
  // the maximum chance per monster without mixing stages from other channels.
  for (const [key, data] of variants.length ? variants : [["default", server]]) {
    if (!data?.spots?.length) continue;
    const tables = new Map(), items = new Map();
    for (const [mid, stage, , , , , ids] of data.spots) {
      const sid = String(stage);
      for (const id of ids || []) {
        const tid = String(id);
        if (!tables.has(tid)) tables.set(tid, (data.drops[tid]?.items || [])
          .map(([item, , , rate]) => [String(item), normalizeChance(rate)]));
        for (const [iid, chance] of tables.get(tid)) {
          const monsters = bucket(items, iid);
          if (!monsters.has(mid)) monsters.set(mid, { stages: new Set(), c: 0 });
          const row = monsters.get(mid);
          row.stages.add(sid);
          row.c = Math.max(row.c, chance);
        }
      }
    }
    for (const [iid, monsters] of items) {
      const rows = [...monsters].map(([m, { stages, c }]) => {
        const entry = { k: "drop", m, n: stages.size, c };
        if (variants.length) entry.v = [key];
        return entry;
      });
      bucket(out, iid, Array).push(...rows.sort((a, b) => b.c - a.c));
    }
  }
  return out;
}

// CSV counts a group once (last quantity wins), Legacy counts every row.
// Both keep individual map points and report the per-stage quantity envelope.
function addGather(items, iid, sid, lo, hi) {
  const stages = bucket(items, iid);
  if (!stages.has(sid)) stages.set(sid, { k: "gather", s: sid, n: 0, q: [lo, hi] });
  const row = stages.get(sid);
  row.n++;
  row.q[0] = Math.min(row.q[0], lo);
  row.q[1] = Math.max(row.q[1], hi);
}

function gathering(items, gather) {
  const sources = new Map();
  for (const [iid, stages] of items) sources.set(iid, [...stages.values()]);
  return { sources, gather };
}

export function parseGatherCsv(text) {
  const groups = new Map(), items = new Map(), gather = {};
  for (const row of parseCsvObjects(text)) {
    const iid = row.ItemId?.trim();
    if (!iid) continue;
    const sid = row.StageId?.trim() || "";
    const gid = row.GroupId?.trim() || "";
    const pos = row.PosId?.trim();
    const lo = Number.parseInt(row.ItemNum, 10) || 0;
    const hi = Number.parseInt(row.MaxItemNum, 10) || 0;
    if (sid && gid && pos) {
      const nodes = gather[sid] ??= {};
      const chance = Math.round(Number(row.DropChance) * 100) / 100;
      (nodes[gid + ":" + pos] ??= []).push([iid, lo, hi, chance]);
    }
    bucket(groups, iid).set(sid + "|" + gid, [sid, lo, hi]);
  }
  for (const [iid, spots] of groups) {
    for (const [sid, lo, hi] of spots.values()) addGather(items, iid, sid, lo, hi);
  }
  return gathering(items, gather);
}

export function parseLegacyGatherJson(data) {
  const items = new Map(), gather = {};
  for (const [stage, rows] of Object.entries(data?.byStage || {})) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const iid = String(row.item_id ?? "").trim();
      if (!iid) continue;
      const sid = String(row.stage_id ?? stage).trim();
      const lo = Number.parseInt(row.min_amount, 10) || 1;
      const max = Number.parseInt(row.max_amount, 10);
      const hi = max > 0 ? Math.max(lo, max) : lo;
      (gather[sid] ??= []).push([iid, lo, hi, row.type || "", row.is_spot ? 1 : 0]);
      addGather(items, iid, sid, lo, hi);
    }
  }
  return gathering(items, gather);
}

export function parseShopsJson(shops, owners) {
  const out = new Map();
  const sizes = new Map((shops || []).map(shop => [shop.ShopId, shop.Data?.GoodsParamList?.length || 0]));
  for (const { ShopId: id, Data: data } of shops || []) {
    const owner = owners.get(id);
    for (const good of data?.GoodsParamList || []) {
      const entry = { k: "shop", id, w: data.WalletType, p: good.Price, st: good.Stock, sn: sizes.get(id) };
      if (owner?.length) {
        entry.o = owner.slice(0, 4).map(({ npc, xy, conti }) => ({ npc, ...(xy && { xy }), ...(conti && { conti }) }));
        entry.on = owner.length;
      }
      bucket(out, String(good.ItemId), Array).push(entry);
    }
  }
  return out;
}

export function parseSpecialShopsJson(data) {
  const out = new Map();
  for (const shop of data?.shops || []) {
    for (const cat of shop.categories || []) {
      for (const appr of cat.appraisals || []) {
        const cost = (appr.base_items || []).map(b => ({ id: String(b.item_id), n: b.amount }));
        for (const p of appr.pool || []) {
          bucket(out, String(p.item_id), Array).push({ k: "exchange", t: shop.shop_type, c: cat.label, r: appr.label, cost });
        }
      }
    }
  }
  return out;
}

export function mergeVariantMaps(variants) {
  const order = variants.map(([key]) => key);
  const items = new Map(), out = new Map();
  for (const [key, rows] of variants) {
    for (const [iid, entries] of rows) {
      const seen = bucket(items, iid);
      for (const entry of entries) {
        const sig = JSON.stringify(entry);
        if (!seen.has(sig)) seen.set(sig, { entry, keys: new Set() });
        seen.get(sig).keys.add(key);
      }
    }
  }
  for (const [iid, seen] of items) {
    out.set(iid, [...seen.values()].map(({ entry, keys }) => ({ ...entry, v: order.filter(key => keys.has(key)) })));
  }
  return out;
}
