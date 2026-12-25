// A failed source must not remove the other source's stories. Keep the
// original timestamp on each retained story across repeated failed refreshes.
export function withNewsFallback(latest, previous) {
  if (!latest.errors?.length || !previous?.entries?.length) return latest;
  const fresh = new Set(latest.entries.map(item => item.source));
  const retained = previous.entries
    .filter(item => !fresh.has(item.source))
    .map(item => ({ ...item, cachedAt: item.cachedAt || previous.fetchedAt }));
  const entries = [...latest.entries, ...retained]
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  return { ...latest, entries };
}
