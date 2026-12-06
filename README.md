# DDON 资料站（网页版）

DDON 资料站 v3.0 Phase 1 整合龙之信条 Online 三大私服的实时在线状态、官方公告、资料图鉴 · 怪物 / 地点 / 物品、互动地图、合成强化与职业技能表，部署于 Cloudflare Workers。

线上地址：**[https://ddon-hub.com](https://ddon-hub.com)**（备用：[https://ddon-hub.3605369480.workers.dev](https://ddon-hub.3605369480.workers.dev)）

## 三服独立数据源

| 服务器 | 怪物生成与掉落 | 采集 / 商店 / 特殊兑换 | 合成与强化 | 实时状态与公告 |
|---|---|---|---|---|
| **DDON Revival** | `live.ddon.org/datas/EnemySpawn{,BR,Collab,Custom}.json`（4 玩法变体） | `live.ddon.org/datas/` 独立表 | 原生合成（2,759 条）+ 强化 | Worker `/api/revival`、`/api/news` |
| **DDO Rising** | `edelarrow/map-spawns`（`Normal Channels` & `Channel 4`） | 两个频道各自的 `GatheringItem.csv` / `Shop.json` / `SpecialShops.json` | 合成/强化（标注 Revival 参考） | Worker `/api/rising` + Discord Live News 入口 |
| **LegacyDDON** | `legacyddon.com/api/{enemyspawn,quest-spawns,caution-spawns}`（普通 / 任务怪 / 警戒怪） | `legacyddon.com/api/{gathering,shops,specialshops}` | **原生合成（2,371 条）** + 强化（Revival 参考） | Worker `/api/legacy`、`/api/news` |

* **合成与强化分类**：28 个武器 / 防具 / 消耗品 / 加工素材 / 家具等中文分类名。
* **地图坐标**：覆盖 237 个地点，整合 `edelarrow/ddo-map-viewer-normal-channels` 地图入口/地标/采集点、Legacy 任务/警戒怪坐标与游戏实测核对点。
* **中文字典**：精简内嵌于 `data/zh-dict.json`（含繁转简与日文新字体映射，无需本机 `gmd.csv` 或外部插件即可独立构建）。

## 本地一键更新与校验

纯 Node.js（20+）零第三方依赖：

```bash
npm run update       # 拉取三服最新数据 + 公告 -> 构建 dist/site -> 跑全量校验
```

也可以分步执行：

```bash
npm run sync:data    # 拉取三服数据到 src/servers/*.json
npm run sync:news    # 抓取官方公告快照到 src/news.js
npm run build        # 重建 dist/site/ 的页面、静态资源和七个 JSON 分包
npm run check        # 静态资源、模块语法、Worker 路由和数据契约校验
```

## v3.0 Phase 1 架构

- `web/` 提供首页、服务器总览和各功能模块。原生 ES Modules 处理哈希路由与按需加载，服务器顺序为 DDON Revival → DDO Rising → LegacyDDON。
- `build/make-web.js` 复制静态资源并生成七个 JSON。 `meta.json` 放置共用字典、公告、链接与服务器元信息。 `server-revival.json`、`server-rising.json`、`server-legacy.json` 分别放置完整变体、物品来源、地图刷点与采集。共享地图、配方、技能各用 `map-meta.json`、`craft.json` 和 `skills.json`。
- `src/servers/map-meta.json` 保存地图分区、舞台映射、入口及采集点坐标。`src/servers/map-spawns.json` 保存每服的 `variants[vk].spawns` 和 `gather`。互动地图用 Leaflet 展示当前服的频道、敌人、采集和掉落，Worker 的 `/api/map-asset/*` 负责底图和刷点坐标资源。
- 敌人与素材列表和详情的定位入口通过深链打开对应服务器的互动地图。地图显示网格坐标，并用地点、怪物等级或采集物信息高亮点位。

## 自动同步与部署

* **GitHub Actions**：`.github/workflows/sync-servers.yml` 每天 UTC 04:00（北京时间 12:00）自动运行 `npm run update`，也可在 GitHub Actions 页面手动触发。仅当数据有变化且全部校验通过时才会自动提交。
* **Cloudflare Workers Builds**：仓库根目录 `wrangler.jsonc` 指向 `./dist/site` 与 `worker/index.js`。静态资源优先，Worker 处理状态、公告和地图资源 API。提交推送后由 Cloudflare 自动发布（Build command 留空，Deploy command 为 `npx wrangler deploy`）。

## 版权与声明

非官方粉丝资料站，与 Capcom 及任何私服运营方无关。技能表版权归 DDON-DPS研究所 Wiki* 作者，译名版权归原汉化组。仅供学习交流，请勿用于商业用途。
