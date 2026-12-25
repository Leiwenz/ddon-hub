// Used by both the Worker and the browser's direct fallback.
export const STATUS_URLS = {
  revival: "https://api.ddon.org/api/channel-status",
  legacy: "https://legacyddon.com/rpc/status",
  rising: "https://dogmarising.netlify.app/.netlify/functions/status",
};

function count(raw) {
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) raw = Number(raw);
  return Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
}

function requiredCount(raw) {
  const n = count(raw);
  if (n === null) throw new Error("在线状态数据不完整");
  return n;
}

function total(rows, field) {
  return requiredCount(rows.reduce((sum, row) => sum + row[field], 0));
}

function text(raw) {
  return typeof raw === "string" ? raw.trim() : "";
}

function world(row, proxy) {
  return {
    id: count(proxy ? row?.id : row?.Id),
    name: text(proxy ? row?.name : row?.Name) || "World",
    brief: text(proxy ? row?.brief : row?.Brief),
    players: requiredCount(proxy ? row?.players : row?.LoginNum),
    capacity: count(proxy ? row?.capacity : row?.MaxLoginNum),
    traffic: text(proxy ? row?.traffic : row?.TrafficName),
    address: text(proxy ? row?.address : row?.Addr),
    port: count(proxy ? row?.port : row?.Port) ?? 0,
  };
}

export function normalizeStatus(server, payload, proxy = false) {
  if ((proxy && payload?.ok !== true) || payload?.ok === false) throw new Error("在线状态暂不可用");
  if (server === "rising") {
    return { online: requiredCount(payload?.online), updated: text(payload?.updated) };
  }
  const revival = server === "revival";
  const raw = proxy ? (revival ? payload.channels : payload.worlds) : payload;
  if (!Array.isArray(raw) || !raw.length) throw new Error("没有可用的频道或世界");

  // Never present a partial sum as the total when one row is missing or duplicated.
  const ids = new Set();
  const rows = raw.map(row => {
    const result = revival ? {
      channel: requiredCount(proxy ? row?.channel : row?.server_id),
      players: requiredCount(row?.players),
    } : world(row, proxy);
    const id = revival ? result.channel : result.id;
    if (id !== null && ids.has(id)) throw new Error("频道或世界编号重复");
    ids.add(id);
    return result;
  });
  const online = total(rows, "players");
  if (proxy && online !== requiredCount(payload.online)) throw new Error("在线总数与明细不符");
  if (revival) return { online, channels: rows };
  const capacity = rows.some(row => row.capacity === null) ? null : total(rows, "capacity");
  return { online, capacity, worlds: rows };
}
