# ddon-hub 项目共享记忆（Antigravity ↔ Codex）

> 最后同步：2026-12-06

## 项目定位与当前形态
- **仓库**：`CHENKEHAN001/ddon-hub`（本地 `E:\gemini\ddon-hub`）
- **正式线上主域名**：`https://ddon-hub.com`（备用地址 `https://ddon-hub.3605369480.workers.dev`）
- **交付形态**：**仅保留 Cloudflare Workers 网页版**（用户已明确决定删除电脑版 exe、手机离线单文件 HTML 及旧 DSH 插件耦合，切勿重新引入 `esbuild` / `postject` / `rcedit` 或多端分叉页面）。
- **v3.0 Phase 1**：首页、服务器总览和各模块由 `web/js/` 的原生 ES Modules 处理，入口为 `web/index.html`，共享样式位于 `web/styles.css`。前端按哈希路由加载数据并复用已加载的分包。
- **零外部依赖**：纯 Node.js 20+ 运行，无第三方 npm 依赖。

## 关键目录与入口
- `scripts/sync-data.mjs` + `scripts/lib/sources.mjs`：自包含三服实时数据同步管线（默认每次直连拉最新，绝不使用永久 `%TEMP%` 缓存；支持 `--cache-dir` 仅限本地调试）。
- `data/zh-dict.json`：从本机 `gmd.csv` 提炼的 566 KB 精简中文字典（`enemy`, `spot`, `stage`, `item`, `npc` + 365 个繁+日文新字体转简 `charMap`），彻底摆脱 `~/Downloads/gmd.csv` 与 `~/.dsh/plugins/` 外部依赖。
- `build/make-web.js`：重建 `dist/site/`，复制 `web/`、解码两个 PNG，并生成七个 JSON。 `meta.json` 含字典和服务器元信息，三份 `server-*.json` 各自包含该服完整变体、物品来源、地图刷点和采集。共享包为 `map-meta.json`、`craft.json` 和 `skills.json`。
- `build/web-check.js`：校验静态文件、ES Modules 与 Worker 语法、分包上限、三服数据隔离、配方、坐标基准和本机路径泄漏。
- `worker/index.js`：Cloudflare Worker 边缘代理处理 `/api/revival`、`/api/legacy`、`/api/rising`、`/api/news` 和 `/api/map-asset/*`。地图底图及 `enemyPositions/*.json` 通过同源路由读取，浏览器可回退到 GitHub Raw。
- `.github/workflows/sync-servers.yml`：每日 UTC 04:00（北京时间 12:00）+ 手动触发自动运行 `npm run update`，仅在数据有变更且校验全过时自动 `git pull --rebase --autostash` 并提交推送（触发 Cloudflare Workers Builds 自动部署）。

## 三服真实数据源矩阵（已实测可用）
1. **DDON Revival** (`https://live.ddon.org/datas/`):
   - 4 个玩法变体：`EnemySpawn.json`（普通）、`EnemySpawnBR.json`（Boss Rush）、`EnemySpawnCollab.json`（联动）、`EnemySpawnCustom.json`（自定义）
   - 独立表：`GatheringItem.csv`（表头带 `#` 需剥离）、`Shop.json`、`SpecialShops.json`、`shops_function.json`、`CraftingRecipes.json`、`CraftingRecipesGradeUp.json`
   - 实时状态：`https://api.ddon.org/api/channel-status`（CORS 限制，走 Worker `/api/revival`）
2. **DDO Rising** (`https://raw.githubusercontent.com/edelarrow/map-spawns/refs/heads/main/`):
   - 2 个频道变体：`Normal%20Channels/` 与 `Channel%204/`，**各自均有独立的** `EnemySpawn.json`、`GatheringItem.csv`、`Shop.json`、`SpecialShops.json`
   - 实时状态：`https://dogmarising.netlify.app/.netlify/functions/status`（走 Worker `/api/rising`）
   - 公告：`discord-live-news` 是第三方 WidgetBot 嵌入，无静态 HTML 流，公告栏提供直达卡片
3. **LegacyDDON** (`https://legacyddon.com/api/`):
   - 3 个玩法变体：`enemyspawn`（普通）、`quest-spawns`（任务怪，4,867 条，自带 `enemyDrops` 与坐标）、`caution-spawns`（警戒怪，602 条，自带 `drops` 与坐标）
   - 独立表：`gathering`（JSON `byStage`）、`shops`、`specialshops`、`recipes?ids=...`（每批 100 ID 批量拉取 **2,371 条 Legacy 原生合成配方** `legacyCraft`）
   - 实时状态：`https://legacyddon.com/rpc/status`（**仅支持 GET，发 HEAD 会 404**，走 Worker `/api/legacy`）
4. **合成与强化**：
   - `craft.json` 同时包含 Revival `craft`（2,759 条）、Legacy `legacyCraft`（2,371 条）、`gradeup`（11,060 步）及 28 个中文分类名 `categoryNames`。
   - 前端按所选服务器动态切换合成表：Revival 与 Legacy 均使用各自原生合成表，Rising 标注 `［Revival 参考］`；强化目前仅 Revival 公开，Rising / Legacy 标注 `［Revival 参考］`。
5. **互动地图**：`src/servers/map-meta.json` 保存共享地图分区、舞台映射、入口、NPC 和采集位置。`src/servers/map-spawns.json` 按 `servers[sk].variants[vk].spawns` 及 `servers[sk].gather` 保存各服数据。Leaflet 在每个服务器路由独立加载对应的刷点、采集、掉落和频道，支持时段筛选及地图内坐标。坐标校验快照 `coords.json` 覆盖 237 个地点。

## 用户红线与历史避坑清单（严禁回归）
1. **名称与词典红线**：
   - 地点译名必须 `spot_name.gmd` 优先、`stage_list.gmd` 兜底，保留 5 个正式区域名覆写（200/201/202/203/307）。
   - **严禁擅自拼接「区域·地点」或添加「開發區」标注**；查不到中文就保留日文原名。
   - `charMap` 必须同时覆盖繁→简与 11 个日文新字体（`黒/霊/獣/呪/徳/実/戦/剣/恵/悪/竜`），且不做反向简→繁映射。
   - 商店归属以 NPC 名为准（`shops_function.json` 的外层 key 不是地点）。
2. **UI 与交互红线**：
   - 服务器按钮固定顺序：**DDON Revival → DDO Rising → LegacyDDON**；图鉴标题为「资料图鉴 · 怪物 / 地点 / 物品」。
   - 星级统一用 `★`~`★★★★`（不用数字），星级物品在「日文原名」列需同步拼出 `基础日文名 + ★`。
   - **展开详情不加多余关闭按钮**，点击展开区任意位置即可收起；展开/收起锚定行顶并执行滚动容器内补偿（`overflowAnchor='none'` + `scrollBoxOf`/`scrollBack`），避免顶飞原表。
   - 敌人和素材的列表与详情仅提供地图深链，坐标在互动地图中查看。敌人深链带 `stage`、`enemy`、`lv` 和 `variant`，采集深链带 `stage`、`gatherItem` 和适用频道。
   - 保留两侧隐藏式宽度拖动条（`#widthGripL`/`#widthGripR`）与 62vh 独立详情滚动区。
   - 无怪地点不显示 `Lv0`（显示 `—`）；选「全部频道」时必须合并当前服全部变体并准确统计 `monsters`/`locations`。
3. **工程安全红线**：
   - 地图刷点和掉落从当前服完整分包读取。所有生成文件均小于 15 MiB。
   - GitHub Raw 的 `enemyPositions` 按地图舞台编号、`GroupId` 和位置序号关联。外层键是刷怪组编号，服务器表的 `LayerNo` 不参与坐标匹配。
   - Rising URL 禁止重复拼接 `Normal%20Channels/`；Legacy 切勿退回旧 Arrowgene 底表。
   - 掉率统一按 `<=1` 比例乘 100、`>1` 百分数上限 100 格式化；Legacy 任务/警戒怪的 `Rate`（0..100）在同步期归一化为 `0..1`。
   - Worker 严禁把 `null`/空数组误报为 `0 人在线`。

## 常用验收命令
```powershell
npm run update   # 拉取三服最新数据 + 公告 -> 构建 dist/site -> 全量校验
npm run build    # 从本地快照重建静态资源及七个数据包
npm run check    # 校验静态资源、ES Module、Worker 和数据契约
```
