import { gatherNodes } from "../../web/js/gathering.js";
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

// CSV counts each group once, Legacy counts every row.
// Both keep individual map points and report the per-stage quantity envelope.
function addGather(items, iid, sid, lo, hi) {
  const stages = bucket(items, iid);
  if (!stages.has(sid)) stages.set(sid, { k: "gather", s: sid, n: 0, q: [lo, hi] });
  const row = stages.get(sid);
  row.n++;
  row.q[0] = Math.min(row.q[0], lo);
  row.q[1] = Math.max(row.q[1], hi);
  return row;
}

function gathering(items, gather, map, locations) {
  const legacy = Boolean(locations);
  if (map) {
    for (const stages of items.values()) {
      for (const source of stages.values()) source.pin = "none";
    }
    for (const sid of Object.keys(gather)) {
      for (const { items: matches } of gatherNodes(map, gather, sid, legacy)) {
        for (const node of matches) {
          const [iid, , , , spot] = node;
          const source = items.get(iid).get(sid);
          const location = locations?.get(node);
          if (location) location.pin = spot ? "exact" : "area";
          if (!legacy || spot) delete source.pin;
          else if (source.pin) source.pin = "area";
        }
      }
    }
  }
  const sources = new Map();
  for (const [iid, stages] of items) sources.set(iid, [...stages.values()]);
  return { sources, gather };
}

export function parseGatherCsv(text, map) {
  const groups = new Map(), items = new Map(), gather = {};
  for (const row of parseCsvObjects(text)) {
    const iid = row.ItemId?.trim();
    if (!iid) continue;
    const sid = row.StageId?.trim() || "";
    const gid = row.GroupId?.trim() || "";
    const pos = row.PosId?.trim();
    const lo = Number.parseInt(row.ItemNum, 10) || 0;
    const hi = Number.parseInt(row.MaxItemNum, 10) || 0;
    const quality = Number(row.Quality || 0);
    const hidden = /^true$/i.test(row.IsHidden?.trim());
    if (sid && gid && pos) {
      const nodes = gather[sid] ??= {};
      const chance = Math.round(Number(row.DropChance) * 100) / 100;
      const node = [iid, lo, hi, chance];
      if (quality || hidden) node.push(quality, hidden);
      (nodes[gid + ":" + pos] ??= []).push(node);
    }
    const spots = bucket(groups, iid);
    const key = sid + "|" + gid;
    const range = spots.get(key);
    if (range) {
      range[1] = Math.min(range[1], lo);
      range[2] = Math.max(range[2], hi);
      if (hidden) range[3]++;
    } else spots.set(key, [sid, lo, hi, Number(hidden)]);
  }
  for (const [iid, spots] of groups) {
    for (const [sid, lo, hi, hidden] of spots.values()) {
      const source = addGather(items, iid, sid, lo, hi);
      if (hidden) source.hiddenRows = (source.hiddenRows || 0) + hidden;
    }
  }
  return gathering(items, gather, map);
}

export function parseLegacyGatherJson(data, map) {
  const items = new Map(), gather = {}, locations = new Map();
  for (const [stage, rows] of Object.entries(data?.byStage || {})) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const iid = String(row.item_id ?? "").trim();
      if (!iid) continue;
      const sid = String(row.stage_id ?? stage).trim();
      const lo = Number.parseInt(row.min_amount, 10) || 1;
      const max = Number.parseInt(row.max_amount, 10);
      const hi = max > 0 ? Math.max(lo, max) : lo;
      const layout = row.spot_stage_layout_id;
      const node = [iid, lo, hi, row.type || "", row.is_spot ? 1 : 0];
      if (row.is_spot) node.push(layout?.group_id ?? null, row.spot_pos_id ?? null);
      else if (row.area != null) node.push(row.area);
      const rank = row.area_rank_minimum || 0;
      if (rank > 0 || row.quality) {
        while (node.length < 7) node.push(null);
        node.push(rank);
        if (row.quality) node.push(row.quality);
      }
      (gather[sid] ??= []).push(node);
      const source = addGather(items, iid, sid, lo, hi);
      if (row.location) {
        const names = source.locations ??= [];
        let location = names.find(entry => entry.name === row.location && (entry.rank || 0) === rank);
        if (!location) {
          location = { name: row.location, pin: "none" };
          if (rank > 0) location.rank = rank;
          names.push(location);
        }
        locations.set(node, location);
      }
    }
  }
  if (data?.lestaniaGatheringGroupToArea) gather.lestaniaGatheringGroupToArea = data.lestaniaGatheringGroupToArea;
  return gathering(items, gather, map, locations);
}

export function parseShopsJson(shops, owners) {
  const out = new Map();
  const sizes = new Map((shops || []).map(shop => [shop.ShopId, shop.Data?.GoodsParamList?.length || 0]));
  for (const { ShopId: id, Data: data } of shops || []) {
    const owner = owners.get(id);
    for (const good of data?.GoodsParamList || []) {
      const entry = { k: "shop", id, w: data.WalletType, p: good.Price, st: good.Stock, sn: sizes.get(id) };
      if (good.Requirements?.length) entry.req = good.Requirements;
      if (good.HideIfReqsUnmet) entry.hide = true;
      if (good.SalesPeriodStart || good.SalesPeriodEnd) entry.sale = [good.SalesPeriodStart, good.SalesPeriodEnd];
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
        const cost = (appr.base_items || []).map(b => ({ id: String(b.item_id), n: b.amount, ...(b.name && { name: b.name }) }));
        const pool = appr.pool || [];
        for (const [index, p] of pool.entries()) {
          const entry = { k: "exchange", t: shop.shop_type, c: cat.label, r: appr.label, cost };
          if (p.amount != null) entry.n = p.amount;
          if (p.name) entry.name = p.name;
          if (p.crests?.length) entry.crests = p.crests;
          // A pool can contain the same item more than once. The slot preserves
          // each occurrence when identical channel offers are combined.
          if (pool.length > 1) entry.pool = [index + 1, pool.length];
          bucket(out, String(p.item_id), Array).push(entry);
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
