export const STORAGE_KEY = "ddon.builds.v1";
export const PUBLISHED_KEY = "ddon.published.v1";
const AUTHOR_KEY = "ddon.author.v1";

function readAllRecords() {
  const raw = localStorage.getItem(STORAGE_KEY);
  const list = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error("Invalid saved builds");
  return list;
}

// Filter only for display. Persist the entire list so unknown records survive
// edits made by this version of the site.
export function readSavedBuilds() {
  return readAllRecords().filter((b) => b && typeof b.name === "string" && b.name &&
    b.data && typeof b.data === "object" && !Array.isArray(b.data));
}

export function loadSavedBuilds() {
  try {
    return readSavedBuilds();
  } catch {
    return [];
  }
}

// Compare the record the user chose with the latest version, not the position
// in a previously rendered list. In secure contexts, serialize writers across tabs.
export function sameSavedBuild(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export async function writeSavedBuild(expected, replacement) {
  const update = () => {
    const list = readAllRecords();
    const name = expected?.name ?? replacement?.name;
    if (!name) return "stale";
    const index = list.findIndex((b) => b?.name === name);
    if (!sameSavedBuild(list[index], expected)) return "stale";
    if (replacement && replacement.name !== name && list.some((b) => b?.name === replacement.name)) {
      return "duplicate";
    }
    if (!replacement) list.splice(index, 1);
    else if (index >= 0) list[index] = replacement;
    else list.unshift(replacement);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return "ok";
  };
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(STORAGE_KEY, update) : update();
}

function readPublishedMap() {
  const parsed = JSON.parse(localStorage.getItem(PUBLISHED_KEY) ?? "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid published builds");
  return parsed;
}

export function loadPublishedMap() {
  try {
    return readPublishedMap();
  } catch {
    return {};
  }
}

export async function writePublishedEntry(key, entry) {
  const update = () => {
    const map = readPublishedMap();
    if (entry) map[key] = entry;
    else delete map[key];
    localStorage.setItem(PUBLISHED_KEY, JSON.stringify(map));
    return map;
  };
  const locks = globalThis.navigator?.locks;
  return locks?.request ? locks.request(PUBLISHED_KEY, update) : update();
}

export function loadLastAuthor() {
  try {
    return String(localStorage.getItem(AUTHOR_KEY) || "").slice(0, 24);
  } catch {
    return "";
  }
}

export function saveLastAuthor(name) {
  try {
    localStorage.setItem(AUTHOR_KEY, String(name || "").trim().slice(0, 24));
  } catch {
    // ignore storage quota errors
  }
}
