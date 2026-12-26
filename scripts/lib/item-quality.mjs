// Enhancement order identifies recipe chains, not necessarily quality.
// Store only differences so most item labels keep using the small recipe index.
export function attachItemQuality(craft, equipment) {
  const shared = {}, legacy = {};
  for (const item of equipment.items) {
    for (const tier of item.tiers) {
      const id = tier.id;
      const original = craft.starOf[id] ?? 0;
      const quality = item.legacyOnly ? original : tier.q;
      if (quality !== original) shared[id] = quality;
      const local = tier.legacy?.q ?? tier.q;
      if (local !== quality) legacy[id] = local;
    }
  }
  craft.displayStars = shared;
  craft.legacyStars = legacy;
}

// Retain the server's own spelling for IDs absent from the shared dictionary.
// One unambiguous offer name is usable when the item catalogue has no entry.
export function legacyItemNames(sources, items, shared) {
  const names = {};
  for (const [id, rows] of Object.entries(sources.items)) {
    if (shared[id]) continue;
    const candidates = new Set(rows.filter(row => row.k === "exchange" && row.name).map(row => row.name));
    const name = items[id]?.itemName || (candidates.size === 1 && [...candidates][0]);
    if (name) names[id] = name;
  }
  return names;
}
