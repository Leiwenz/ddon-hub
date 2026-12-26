import { buildHash, esc, itemDisplay, snapshotIndex, stageDisplayName, walletLabel } from "./store.js";

// [block, worldX, worldZ, NPC label, ShopId or ShopTypeName, StageId,
//  server, variants (empty for a server-wide table), kind, NpcId, optional XYZ origin flag]
export function shopPinVisible(pin, server, variant) {
  return pin[6] === server && (!pin[7].length || pin[7].includes(variant));
}

export function shopPinNote(pin) {
  return pin[10] === "origin" ? "（原表 XYZ 全零，实际位置未核实）" : "";
}

export function shopPinKey(pin) {
  return [pin[9], pin[1], pin[2]].join(",");
}

export function matchesShopTarget(pin, query) {
  const key = query.get("shopPin");
  return query.get(pin[8]) === String(pin[4]) && (!key || shopPinKey(pin) === key);
}

const pinsByOffer = snapshotIndex((mapMeta, server, variant) => {
  const pins = new Map();
  for (const pin of mapMeta.shops || []) {
    if (!shopPinVisible(pin, server, variant)) continue;
    const key = pin[8] + ":" + pin[4];
    if (!pins.has(key)) pins.set(key, []);
    pins.get(key).push(pin);
  }
  return pins;
}, 4);

export function shopLinks(meta, mapMeta, server, variant, offer) {
  const id = offer.k === "shop" ? offer.id : offer.t;
  const pins = pinsByOffer(mapMeta, server, variant).get(offer.k + ":" + id);
  if (!pins) return '<span class="cardSub">暂无可定位点</span>';
  const links = pins.map((pin, index) => {
    const stage = pin[5];
    const href = buildHash(`/s/${server}/map`, { stage, variant, [offer.k]: id, shopPin: shopPinKey(pin) });
    const label = `${pin[3]} · ${stageDisplayName(meta, stage).label}${shopPinNote(pin)}`;
    return `<a class="mapBtn" href="${esc(href)}">📍 ${pins.length > 1 ? index + 1 + ". " : ""}${esc(label)}</a>`;
  }).join("");
  return pins.length === 1 ? links :
    `<details><summary>📍 ${pins.length} 个点位</summary><div class="chipRow">${links}</div></details>`;
}

export function shopText(offer, server) {
  const owners = [...new Set((offer.o || []).map(o => o.npc).filter(Boolean))];
  const where = owners.length ? " · " + owners.join(" / ") + (offer.on > owners.length ? ` 等 ${offer.on} 条记录` : "") : "";
  // Rising and Legacy's public shop popups explicitly define 255 as unlimited.
  const stock = offer.st === 255 && (server === "rising" || server === "legacy") ? "不限（255）" : offer.st ?? "未知";
  return `商店 #${offer.id}${where} · ${offer.p ?? "?"} ${walletLabel(offer.w)} · 库存 ${stock}${offer.st === 0 ? "（未确认可购）" : ""}`;
}

export function exchangeText(meta, craft, offer) {
  const price = offer.cost.map(({ id, name, n }) => {
    const label = itemDisplay(meta, craft, id).label;
    return `${label === id && name ? name : label} (#${id}) ×${n}`;
  }).join(" + ");
  const pool = offer.pool ? `候选池第 ${offer.pool[0]}/${offer.pool[1]} 项` : "";
  const output = [offer.name, offer.n == null ? "" : `×${offer.n}`].filter(Boolean).join(" ");
  return [offer.t, offer.c, offer.r, pool, output, price && "消耗 " + price].filter(Boolean).join(" · ");
}

export function offerConditions(offer) {
  const fields = [];
  if (offer.w != null) fields.push(`WalletType #${offer.w}`);
  if (offer.sale) fields.push(`销售期原值 ${offer.sale.join(" 至 ")}`);
  if (offer.hide) fields.push("未满足条件时隐藏");
  if (offer.req) fields.push(JSON.stringify(offer.req));
  if (offer.crests) fields.push(JSON.stringify(offer.crests));
  if (!fields.length) return "";
  const title = offer.crests ? "纹章参数" : offer.req ? "购买条件 " + offer.req.map(r => "#" + r.Condition).join(" / ") : "销售设置";
  return `<details><summary>${esc(title)}</summary><span class="cardSub" style="overflow-wrap:anywhere">${esc(fields.join(" · "))}</span></details>`;
}
