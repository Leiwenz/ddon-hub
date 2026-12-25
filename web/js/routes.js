// One registry drives the navigation bar, breadcrumbs and route loaders.
export const sections = {
  map:       { title: "互动地图", label: "地图", load: () => import("./map-view.js").then(m => m.renderMapView) },
  enemies:   { title: "敌人图鉴", label: "敌人", load: () => import("./enemies-view.js").then(m => m.renderEnemiesView) },
  materials: { title: "素材与物品", label: "素材", load: () => import("./materials-view.js").then(m => m.renderMaterialsView) },
  craft:     { title: "合成与强化", label: "合成强化", load: () => import("./craft-view.js").then(m => m.renderCraftView) },
  skills:    { title: "职业技能表", label: "技能", load: () => import("./skills-view.js").then(m => m.renderSkillsView) },
  weapons:   { title: "武器图鉴", label: "武器", load: () => import("./weapons-view.js").then(m => m.renderWeaponsView) },
  armors:    { title: "防具与首饰", label: "防具", load: () => import("./armors-view.js").then(m => m.renderArmorsView) },
  quests:    { title: "任务图鉴", label: "任务", load: () => import("./quests-view.js").then(m => m.renderQuestsView) },
  builder:   { title: "角色配装器", label: "配装器", load: () => import("./builder-view.js").then(m => m.renderBuilderView) },
};

export function resolveRoute(hash, servers) {
  const [path, ...params] = hash.replace(/^#/, "").split("?");
  const [prefix, key, page] = path.split("/").filter(Boolean);
  const query = new URLSearchParams(params.join("?"));
  if (prefix === "admin") return { name: "admin", query };
  if (prefix !== "s" || !Object.hasOwn(servers, key)) return { name: "home", query };
  const section = Object.hasOwn(sections, page) ? page : null;
  return { name: section || "hub", serverKey: key, section, query, redirect: Boolean(page && !section) };
}
