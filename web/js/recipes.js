import { foldText, itemDisplay } from "./store.js";

export const CRAFT_WEAPON_MAP = {
  1: { cat: "sword", slot: "main", jobs: ["fighter"] },
  2: { cat: "shield", slot: "sub", jobs: ["fighter"] },
  3: { cat: "bow", slot: "main", jobs: ["hunter"] },
  4: { cat: "staff", slot: "main", jobs: ["priest"] },
  5: { cat: "greatshield", slot: "main", jobs: ["shield_sage"] },
  6: { cat: "rod", slot: "sub", jobs: ["shield_sage"] },
  7: { cat: "dagger", slot: "main", jobs: ["seeker"] },
  8: { cat: "archistaff", slot: "main", jobs: ["sorcerer"] },
  9: { cat: "magic_bow", slot: "main", jobs: ["element_archer"] },
  10: { cat: "greatsword", slot: "main", jobs: ["warrior"] },
  11: { cat: "gauntlet", slot: "main", jobs: ["alchemist"] },
  12: { cat: "lance", slot: "main", jobs: ["spirit_lancer"] },
  28: { cat: "magic_sword", slot: "main", jobs: ["high_scepter"] },
};

const recipesByList = new WeakMap();
const gradesByList = new WeakMap();
const reference = " ［Revival 参考］";

export function recipeFlags(row) {
  return [row.hidden ? "原表标记隐藏" : "", row.unlockId ? `解锁编号 ${row.unlockId}` : ""]
    .filter(Boolean).join(" · ");
}

// Only attach a dated cost to the exact step and material list we checked.
// A different branch or an upstream material change keeps the reference label.
export function checkedGrade(craft, serverKey, row) {
  if (serverKey !== "legacy" || !row) return null;
  const check = craft.legacyGradeChecks?.[row.f + ":" + row.t];
  return check && JSON.stringify(row.m) === JSON.stringify(check.m) ? check : null;
}

export const gradeStamp = check => ` ［Legacy 核对 ${check.checkedAt}］`;

export function legacyUpgradeLink(serverKey, id) {
  return serverKey === "legacy" && /^\d+$/.test(id)
    ? `<a class="chip" href="https://legacyddon.com/itemsearch/${id}" target="_blank" rel="noopener noreferrer">本服官网核对强化 ↗</a>` : "";
}

export function recipeSource(craft, serverKey) {
  const legacy = serverKey === "legacy" && Array.isArray(craft.legacyCraft) && craft.legacyCraft.length > 0;
  return {
    rows: legacy ? craft.legacyCraft : craft.craft || [],
    legacy,
    craftRefTag: serverKey === "revival" || legacy ? "" : reference,
    gradeRefTag: serverKey === "revival" ? "" : reference,
  };
}

function append(map, id, value) {
  if (!map.has(id)) map.set(id, []);
  return map.get(id).push(value);
}

function quantitiesFor(row) {
  const quantities = new Map();
  for (const [item, amount] of row.m || []) {
    const key = String(item);
    quantities.set(key, (quantities.get(key) || 0) + Number(amount));
  }
  return quantities;
}

function indexRecipes(rows) {
  if (recipesByList.has(rows)) return recipesByList.get(rows);
  const products = new Map();
  const uses = new Map();
  for (const row of rows) {
    const id = String(row.id);
    // Alternate recipe numbers follow the source order for this product.
    const recipe = append(products, id, row);
    for (const [item, qty] of quantitiesFor(row)) {
      append(uses, item, { id, c: Number(row.c), qty, recipe });
    }
  }
  for (const entries of uses.values()) {
    for (const use of entries) use.alternate = products.get(use.id).length > 1;
    entries.sort((a, b) => a.c - b.c || Number(a.id) - Number(b.id) || a.recipe - b.recipe);
  }
  const index = { products, uses };
  recipesByList.set(rows, index);
  return index;
}

function indexGrades(rows) {
  if (gradesByList.has(rows)) return gradesByList.get(rows);
  const upgrades = new Set();
  const gradeTargets = new Map();
  const gradeUses = new Map();
  for (const row of rows) {
    upgrades.add(String(row.f));
    upgrades.add(String(row.t));
    append(gradeTargets, String(row.t), row);
    for (const [id, qty] of quantitiesFor(row)) append(gradeUses, id, { row, qty });
  }
  const index = { upgrades, gradeTargets, gradeUses };
  gradesByList.set(rows, index);
  return index;
}

export function recipeIndex(craft, serverKey) {
  const source = recipeSource(craft, serverKey);
  return { ...source, ...indexRecipes(source.rows), ...indexGrades(craft.gradeup || []) };
}

// Each item name is folded once, even when an ingredient occurs in thousands
// of recipes. Build search text only after a non-empty query.
export function recipeSearch(meta, craft) {
  const names = new Map();
  const text = new WeakMap();
  function itemText(id) {
    const key = String(id);
    if (!names.has(key)) {
      const { label, jaLabel, en } = itemDisplay(meta, craft, key);
      names.set(key, foldText([key, label, jaLabel, en].join(" "), meta.charMap));
    }
    return names.get(key);
  }
  return (row, tab) => {
    if (!text.has(row)) {
      const parts = tab === "craft" ? [itemText(row.id)] : [itemText(row.f), itemText(row.t)];
      for (const [id] of row.m || []) parts.push(itemText(id));
      text.set(row, parts.join(" "));
    }
    return text.get(row);
  };
}
