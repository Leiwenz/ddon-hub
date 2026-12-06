# DDON 资料站（网页版）

DDON 资料站 v3.0 Phase 2.5 整合龙之信条 Online 三大私服的实时状态、公告、互动地图、装备与任务图鉴、合成强化和职业技能。本站部署于 Cloudflare Workers。

线上地址：**[https://ddon-hub.com](https://ddon-hub.com)**（备用：[https://ddon-hub.3605369480.workers.dev](https://ddon-hub.3605369480.workers.dev)）

## 三服独立数据源

| 服务器 | 怪物生成与掉落 | 采集 / 商店 / 特殊兑换 | 合成与强化 | 实时状态与公告 |
|---|---|---|---|---|
| **DDON Revival** | `live.ddon.org/datas/EnemySpawn{,BR,Collab,Custom}.json`（4 玩法变体） | `live.ddon.org/datas/` 独立表 | 原生合成（2,759 条）+ 强化 | Worker `/api/revival`、`/api/news` |
| **DDO Rising** | `edelarrow/map-spawns`（`Normal Channels` & `Channel 4`） | 两个频道各自的 `GatheringItem.csv` / `Shop.json` / `SpecialShops.json` | 合成/强化（标注 Revival 参考） | Worker `/api/rising` + Discord Live News 入口 |
| **LegacyDDON** | `legacyddon.com/api/{enemyspawn,quest-spawns,caution-spawns}`（普通 / 任务怪 / 警戒怪） | `legacyddon.com/api/{gathering,shops,specialshops}` | **原生合成（2,371 条）** + 强化（Revival 参考） | Worker `/api/legacy`、`/api/news` |

* **合成与强化分类**：28 个武器 / 防具 / 消耗品 / 加工素材 / 家具等中文分类名。
* **地图坐标**：覆盖 237 个地点，整合 `edelarrow/ddo-map-viewer-normal-channels` 地图入口/地标/采集点、Legacy 任务/警戒怪坐标与游戏实测核对点。
* **中文字典**从 GitHub 汉化提炼怪物、景点、舞台及区域、道具与装备、NPC，并同步工作台术语。页面保留正式汉化字形，搜索可识别简体、繁体和常用日文新字体。

## 武器、防具与任务图鉴

| 图鉴 | 路由 | 内容 |
|---|---|---|
| 武器图鉴 | `#/s/:server/weapons` | 主副武器，带游戏图标和职业徽章，支持职业、类别、IR、等级筛选 |
| 防具与首饰 | `#/s/:server/armors` | 防具、内衬、披风、首饰与时装，带游戏图标，可查看纹章槽及抗性 |
| 任务图鉴 | `#/s/:server/quests` | 默认显示本服专属页签，也可筛选全季 819 条主线、世界及个人任务 |

装备与任务档案从 [ddon-reference 的 master 归档](https://codeload.github.com/pacampbell/ddon-reference/tar.gz/refs/heads/master) 读取。装备按 `craft.starBase` 聚合，星级取源表实际属性。可选的 [LegacyDDON 物品接口](https://legacyddon.com/api/items) 提供物理类型、额外装备以及 Legacy 属性差异。在装备详情查看所选服的取得来源，地图链接使用已知位置。

三个路由均支持 `?open=<ID>`，装备支持基础和星级 ID，同 ID 的两地任务用 `group` 区分。可从 Hub 快搜直达图鉴，从奖励、素材和合成强化页按物品 ID 互跳。任务 NPC 和 Legacy 任务怪在有对应地图记录时提供地图入口。

| 专属页签 | 数据与交互 | 上游 |
|---|---|---|
| DDON Revival 布告栏配置 | 96 组生成规则，含等级、生成数量、区域指令、已公开的敌人和采集节点计数 | [LightQuests.json](https://live.ddon.org/datas/LightQuests.json) |
| DDO Rising 解锁 Flag | 按季筛选，保留原始 QuestNo、FlagNo 和舞台编号。精确 ID 匹配时链接任务，赛季匹配时链接主线章节 | [worldQuestFlags.json](https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/resources/worldQuestFlags.json) |
| LegacyDDON 实时布告栏 | 打开页签会查询当前轮换，可手动刷新。共享图鉴按任务 ID 和区域标记本服有坐标的世界任务怪 | [light-quests](https://legacyddon.com/rpc/light-quests) |

五类词库和任务汉化均按 GMD 路径、读取序号及原文标识匹配。工作台批次补充异动和缺项，`gmd_supplement.csv` 优先覆盖同键。任务标题、简介和步骤优先显示中文，保留原英文。上游汉化暂不可用时，继续使用仓库内的 `data/zh-dict.json` 和 `data/zh-quests.json`。 [DDON-translation](https://github.com/Sapphiratelaemara/DDON-translation) · [ddon-zh-hant-workbench](https://github.com/Leiwenz/ddon-zh-hant-workbench)

装备与技能共用 11 个正式职业名。地图使用「白龍神殿雷澤」「密蘇里森林」「波爾多」「黒咒迷宮」等正式地名，景点词库优先于舞台词库。商店和地图用「金幣」「R點 (RP)」「血珠 (BO)」「高階血珠 (HO)」「銀龍印」「紅龍印」。输入「战士」「灵枪手」或「黑咒迷宫」也能定位对应职业或地点。 [工作台术语表](https://github.com/Leiwenz/ddon-zh-hant-workbench/blob/main/tools/supplement_data/glossary.md)

## 本地一键更新与校验

纯 Node.js（20+）零第三方依赖：

```bash
npm run update       # 拉取三服最新数据 + 公告 -> 构建 dist/site -> 跑全量校验
```

也可以分步执行：

```bash
npm run sync:data    # 将三服数据、装备及任务写入 src/servers/ 的八份 JSON
npm run sync:news    # 抓取官方公告快照到 src/news.js
npm run build        # 重建 dist/site/ 的页面、静态资源和九个 JSON 分包
npm run check        # 静态资源、模块语法、Worker 路由和数据契约校验
```

同步默认直连上游。可用 `node scripts/sync-data.mjs --cache-dir <目录>` 在本地调试时复用下载的原始数据。

## 架构与数据校验

- `web/` 提供首页、服务器总览和各功能模块。原生 ES Modules 处理哈希路由与按需加载，服务器顺序为 DDON Revival → DDO Rising → LegacyDDON。
- `build/make-web.js` 复制静态资源并输出九个 JSON。`meta.json` 提供字典、公告、链接、服务器元信息和 `phase2Counts`。`server-revival.json`、`server-rising.json`、`server-legacy.json` 各自包含完整变体、物品来源、地图刷点与采集。共享分包为 `map-meta.json`、`craft.json`、`skills.json`、`equipment.json` 和 `quests.json`。进入图鉴或首次使用 Hub 快搜时才加载装备和任务分包。
- `build/web-check.js` 检查 12 个前端模块、6 条 Worker 路由、三服数据隔离、四处入口坐标基准及九个 JSON 分包。校验五类词库、术语及简繁搜索、装备大图标至少 95% 覆盖、11 职业图标、任务汉化、三服专属数据和 Legacy 地图关联。每个静态文件须小于 15 MiB，任务分包须小于 3.5 MiB。
- `src/servers/map-meta.json` 保存地图分区、舞台映射、入口及采集点坐标。`src/servers/map-spawns.json` 保存每服的 `variants[vk].spawns` 和 `gather`。地图底图、装备与职业图标和刷点坐标从 `/api/map-asset/*` 读取并在边缘缓存 24 小时，客户端可回退到 GitHub Raw。
- 敌人与素材列表和详情的定位入口通过深链打开对应服务器的互动地图。地图显示网格坐标，并用地点、怪物等级或采集物信息高亮点位。

## 自动同步与部署

* **GitHub Actions**：`.github/workflows/sync-servers.yml` 每天 UTC 04:00（北京时间 12:00）自动运行 `npm run update`，也可在 GitHub Actions 页面手动触发。仅当数据有变化且全部校验通过时才会自动提交。
* **Cloudflare Workers Builds**：仓库根目录 `wrangler.jsonc` 指向 `./dist/site` 与 `worker/index.js`。静态资源优先，Worker 处理状态、公告、地图资源和 `/api/legacy-boardquests`。布告栏请求在边缘缓存 60 秒。提交推送后由 Cloudflare 自动发布（Build command 留空，Deploy command 为 `npx wrangler deploy`）。

## 版权与声明

非官方粉丝资料站，与 Capcom 及任何私服运营方无关。技能表版权归 DDON-DPS研究所 Wiki* 作者，译名版权归原汉化组。仅供学习交流，请勿用于商业用途。
