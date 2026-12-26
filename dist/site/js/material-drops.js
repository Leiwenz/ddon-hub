function probability(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num <= 1 ? num : Math.min(1, num / 100);
}

// Keep each drop tuple intact. The monster heading alone shows a maximum.
// The location's table IDs let the map restrict pins to matching sources.
export function buildMaterialDrops(server, order, variant, defaultVariant, stageFilter = "") {
  const variants = server?.variants || {};
  const rank = new Map(order.map((key, i) => [key, i]));
  const selected = variant === "all" && order.length
    ? order.filter(key => variants[key]).map(key => [key, variants[key]])
    : [[variant === "all" ? defaultVariant : variant, variants[variant] || server]];
  const byItem = new Map();
  for (const [vkey, data] of selected) {
    if (!data?.spots) continue;
    const tables = new Map();
    for (const [id, table] of Object.entries(data.drops || {})) {
      if (!table?.items?.length) continue;
      tables.set(id, table.items.map(([item, min, max, rate]) => ({
        item: String(item), min: Number(min ?? 1), max: Number(max ?? 1), c: probability(rate),
      })));
    }
    // Repeated spawns contribute neither additional stages nor table IDs.
    const visited = new Map();
    for (const [m, stage, level, , , , ids] of data.spots) {
      const sid = String(stage);
      if (stageFilter && sid !== stageFilter) continue;
      const lv = Number(level || 0);
      if (!ids?.length) continue;
      if (!visited.has(m)) visited.set(m, new Set());
      const seen = visited.get(m);
      for (const id of ids) {
        const tid = String(id);
        const source = `${sid}|${lv}|${tid}`;
        if (seen.has(source)) continue;
        seen.add(source);
        for (const { item, min, max, c } of tables.get(tid) || []) {
          if (!byItem.has(item)) byItem.set(item, new Map());
          const monsters = byItem.get(item);
          let monster = monsters.get(m);
          if (!monster) {
            monster = { m, c, variants: new Set(), stages: new Set(), groups: new Map() };
            monsters.set(m, monster);
          }
          const key = `${vkey}|${sid}|${lv}|${c}|${min}|${max}`;
          let loc = monster.groups.get(key);
          if (!loc) {
            monster.c = Math.max(monster.c, c);
            monster.variants.add(vkey);
            monster.stages.add(sid);
            loc = { vkey, sid, lv, c, min, max, tids: new Set() };
            monster.groups.set(key, loc);
          }
          // This (spawn, table) is visited only once. Keep duplicate rules
          // visible without inventing extra locations or adding their rates.
          if (loc.tids.has(tid)) loc.repeated = true;
          loc.tids.add(tid);
        }
      }
    }
  }

  const byVariant = (a, b) => (rank.get(a) ?? 99) - (rank.get(b) ?? 99);
  const result = new Map();
  for (const [item, monsters] of byItem) {
    const rows = [...monsters.values()].map(mon => ({
      m: mon.m, c: mon.c, n: mon.stages.size, vs: [...mon.variants].sort(byVariant),
      locs: [...mon.groups.values()].sort((a, b) =>
        byVariant(a.vkey, b.vkey) || b.c - a.c || a.lv - b.lv || a.sid.localeCompare(b.sid)
      ),
    }));
    rows.sort((a, b) =>
      Number(b.vs.includes(defaultVariant)) - Number(a.vs.includes(defaultVariant)) ||
      b.c - a.c || b.locs.length - a.locs.length
    );
    result.set(item, rows);
  }
  return result;
}
