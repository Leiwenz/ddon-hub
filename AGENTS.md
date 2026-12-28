# ddon-hub 项目共享记忆（Antigravity ↔ Codex）

> 最后同步：2026-12-28

## 项目定位与当前形态
- **仓库**：`Leiwenz/ddon-hub`（本地 `E:\gemini\ddon-hub`）
- **正式线上主域名**：`https://ddon-hub.com`（备用地址 `https://ddon-hub.3605369480.workers.dev`）
- **交付形态**：**仅保留 Cloudflare Workers 网页版**（用户已明确决定删除电脑版 exe、手机离线单文件 HTML 及旧 DSH 插件耦合，切勿重新引入 `esbuild` / `postject` / `rcedit` 或多端分叉页面）。
- **v3.0 Phase 2.5**：首页、服务器总览和各模块由 `web/js/` 的原生 ES Modules 处理。入口为 `web/index.html`，共享样式位于 `web/styles.css`，沿用深炭黑暗色系；`app.js` 在非地图页底部统一渲染含 GitHub 出处（`https://github.com/Leiwenz/ddon-hub`）与一键复制玩家交流 QQ 群 `671957073` 的全局页脚（首页顶栏与页脚同步展示）。路由按需加载分包并复用会话缓存。
- **零外部依赖**：纯 Node.js 20+ 运行，无第三方 npm 依赖。

## 关键目录与入口
- `scripts/sync-data.mjs` + `scripts/lib/sources.mjs`：自包含三服实时数据同步管线（默认每次直连拉最新，绝不使用永久 `%TEMP%` 缓存；支持 `--cache-dir` 仅限本地调试）。
- `data/zh-dict.json` 保存从 GitHub 实时重建的 `enemy`、`spot`、`stage`、`item`、`npc`、`skill`（含 `custom_skill_name_*` / `normal_skill_name_*` / `ability_name` 共 843 条）和术语快照。`data/zh-quests.json` 保存任务、布告栏标题及额外装备和 NPC 译文。两份快照均随成功的在线词典同步更新，可供翻译上游超时后继续构建。
- `build/make-web.js` 重建 `dist/site/`，复制 `web/`，从源图生成两个 PNG 并输出十个 JSON。 `meta.json` 含字典、服务器元信息及 `phase2Counts`。三份 `server-*.json` 各自包含该服完整变体、物品来源、地图刷点和采集。共享包为 `map-meta.json`、`craft.json`、`skills.json`、`equipment.json`、`quests.json` 和 `builder.json`。
- `build/web-check.js` 校验所有前端 ES Modules、Worker 的 10 条路由（含 `/api/build`、`/api/gallery`、`/api/metrics/ping`、`/api/admin/stats`）、10 个 JSON 与所有静态文件的 15 MiB 上限，以及三服隔离、配方、坐标和本机路径限制。图鉴校验包括 `meta.phase2Counts`、装备星级和至少 95% 大图标覆盖、11 职业图标、任务汉化、NPC、奖励池、本服数据及配装器分包完整性（`builder.json` 至少 900 枚武器纹章、280 枚防具纹章、350 条带 Cost 能力、11 职业自定义技能均 ≥ 6 条）。
- `worker/index.js` 代理三服状态、公告（含 Revival `card.js` 与活动起止时间）、`/api/legacy-boardquests`、`/api/map-asset/*`、配装短链 `/api/build`、线上配装广场 `/api/gallery`（`?view=1` 计数查看数 `v`），以及静默访客上报 `POST /api/metrics/ping`（返回 204）与仅站长可见的统计接口 `GET /api/admin/stats`（强制 `X-Admin-Key === env.ADMIN_KEY`，前端隐藏路由 `#/admin` 不放公开入口）。
- `.github/workflows/sync-servers.yml`：每天北京时间 08:30（`30 0 * * *`）+ 手动触发自动运行 `npm run update`，同步脚本动态读取 Revival `js/v2.js` 的 `SPAWN_CHANNELS` 并自动坐标指纹探测未知平行大陆地图；仅在数据有变更且校验全过时自动提交推送。

## 三服真实数据源矩阵（已实测可用）
1. **DDON Revival** (`https://live.ddon.org/datas/`):
   - 3 个玩法变体：`EnemySpawn.json`（普通，含 Revival 专属终局地图 **「虛空雷斯塔尼亞」`#4697` / `field000_void`**，复用雷斯塔尼亚 `st0100` 坐标，617 个刷怪点与 42 张虚空结晶掉落表）、`EnemySpawnBR.json`（Boss Rush）、`EnemySpawnCustom.json`（自定义）；已移除上游下架的 `Collab` 联动频道。
   - 独立表：`GatheringItem{,BR,Custom}.csv`（表头带 `#` 需剥离）、`Shop{,BR,Custom}.json`、`SpecialShops.json`、`shops_function.json`、`CraftingRecipes.json`、`CraftingRecipesGradeUp.json`
   - 实时状态：`https://api.ddon.org/api/channel-status`（CORS 限制，走 Worker `/api/revival`）
2. **DDO Rising** (`https://raw.githubusercontent.com/edelarrow/map-spawns/refs/heads/main/`):
   - 每次同步优先取 `edelarrow/map-spawns` 的 `main` 归档并校验两个频道共八个文件。若归档不完整，整组回退到逐文件 Raw。路径按频道隔离。公开 GitHub Raw 源多次出现 5xx、超时或网络故障后，`fetchSource` 可用同仓同分支同路径的 GitHub Contents 接口再取一次。必需文件最终失败仍中止同步。
   - 2 个频道变体：`Normal%20Channels/` 与 `Channel%204/`，**各自均有独立的** `EnemySpawn.json`、`GatheringItem.csv`、`Shop.json`、`SpecialShops.json`
   - 实时状态：`https://dogmarising.netlify.app/.netlify/functions/status`（走 Worker `/api/rising`）
   - 公告：`discord-live-news` 是第三方 WidgetBot 嵌入，无静态 HTML 流，公告栏提供直达卡片
3. **LegacyDDON** (`https://legacyddon.com/api/`):
   - 3 个玩法变体：`enemyspawn`（普通）、`quest-spawns`（任务怪，4,873 条，自带 `enemyDrops` 与坐标）、`caution-spawns`（警戒怪，602 条，自带 `drops` 与坐标）
   - 独立表包括 `gathering`（JSON `byStage`）、`shops`、`specialshops` 和 `recipes?ids=...`。用本服物品 ID 与 Revival 成品 ID 并集，每批至多 499 个待查 ID 加一个已知对照项。缺批或对照变化时中止。
   - 实时状态：`https://legacyddon.com/rpc/status`（**仅支持 GET，发 HEAD 会 404**，走 Worker `/api/legacy`）
4. **合成与强化**：
   - `craft.json` 同时包含 Revival `craft`（2,809 条）、Legacy `legacyCraft`（2,478 条）、`gradeup`（11,093 步）及 28 个中文分类名 `categoryNames`。
   - Revival 与 Legacy 使用各自原生合成表，Rising 标注 `［Revival 参考］`。批量强化表来自 Revival，Rising 和 Legacy 显示参考标记。Legacy 物品官网可逐件核对，不据此推断整表相同。
5. **互动地图**：`src/servers/map-meta.json` 保存共享地图分区、舞台映射、入口、NPC 和采集位置。`src/servers/map-spawns.json` 按 `servers[sk].variants[vk].spawns` 及 `servers[sk].gather` 保存各服数据。Leaflet 在每个服务器路由独立加载对应的刷点、采集、掉落和频道，支持时段筛选及地图内坐标。坐标校验快照 `coords.json` 当前覆盖 456 个地点。

## Phase 2.5 图鉴数据与交互

- `scripts/lib/sources.mjs` 从 [ddon-reference 的 master 归档](https://codeload.github.com/pacampbell/ddon-reference/tar.gz/refs/heads/master) 读取装备与三类任务。使用 Node 内置解压和 USTAR、GNU 长名、PAX 路径解析。可选 [LegacyDDON 物品表](https://legacyddon.com/api/items) 补充物理类型、缺漏装备和 Legacy 属性差异。两个请求均使用现有重试、超时和 `--cache-dir` 机制。
- `scripts/lib/catalogues.mjs` 输出 `src/servers/equipment.json`、`quests.json` 与 `builder.json`（连同既有的六份源快照共九份）。装备按 `craft.starBase[id] || id` 聚合，星级取装备属性表的实际 `quality`，例如白鹰套装的基础分组 ID 对应四星。属性共享参考表与本服取得来源分别取自各自分包。
- **角色配装器（`#/s/:server/builder`）**：`builder.json` 由 `legacyddon.com/api/items`（1,425 枚带参数中文映射的纹章：1,108 枚武器纹章 `icon=1047` + 317 枚防具纹章 `icon=1048`，自动剔除 `ABILITY` 能力宝石与 `BB_JOB_*` 黑咒红宝石）、`Arrowgene SkillData.json`（500 条含精确 Cost / 职业 / 等级的能力与秘传）及工作台 `ability_name/info.gmd` + `custom_skill_name/info_01..11.gmd`（11 职业自定义技能与说明）自动同步生成。UI 按 DDON 游戏内界面空间位置一比一对齐（`狀態·裝備 / 抗性和特性 / 技能·能力 / 獲取與配方` 四页签；「狀態·裝備」为左状态面板 + 中间纸娃娃【顶行 `IR` 右侧/副武正上方为提燈，左 8 格为主武→披風，右 8 格为副武→2 占位→首飾 1~4→官方原版 11 职业徽章石，底栏显示重量等级】 + 右侧黑底蓝条装备与紋章/徽章详情卡；**平均 IR 严格按 DDON 原版规则只计左侧 8 格（`main / head / body / arms / legs / underwear / legwear / mantle`）合计 ÷ 8 向下取整，不含副武器与首饰**；「技能·能力」为左侧「自定義技能 主面板（4 槽）+ 次面板（4 槽）」共 8 槽（同面板去重、主次面板间允许共存、支持一键 `⇅ 互換` 与 `?b=` 稀疏槽位持久化；**切换职业时自动暂存当前职业的装备、主/次技能与职业徽章石并清空当前面板，切回原职业时自动完整恢复**） + 右绿色 Cost 进度条、2×5 共 10 格能力矩阵与下方「裝備/徽章石附帶能力（不計 Cost）」汇总）。支持星级切换、**6 大核心装备槽（`main/sub/head/body/arms/legs`，含基础 0 槽头/腕/脚/副武）全量支持品质强化 `+1/+2/+3` 扩充紋章槽至上限 4 槽**、武器/防具纹章分槽筛选与一键填满（`WEIGHT_DOWN_ELEMENT` 按百分比减重精确计算，含物防/魔防/耐久/治癒/HP/ST/耐性实时汇总、防具附带物攻/魔攻明细与 `+紋章` 标注）、**自定义装备（`✨ 自訂裝備` 录入私服/新增武器与防具，支持 `★★★★+` 极限金星、编辑数值、镶嵌纹章及最多 5 条特攻/积蓄/属性词条）**、徽章石 10 项 EP 自选属性加点（按游戏原版：物攻/魔攻/擊飛/暴擊/疲勞/眩暈/耐久/生命治癒/最大體力/最大耐力，不含防禦與屬性抗性；改值保焦不跳頂）与 4 槽蓝/红宝石镶嵌、**61 件官方首饰自有固有能力/特效自动生效（無上系 12 件蓝能力 + 極系列四天王 44 件紫特效 + 機動手環/祝福新手戒 5 件，自动剔除首饰/提灯多余普通紋章槽与扩槽控件）+ 94 件首饰 `atk/matk` 缺失由 `tier.legacy` 自动兜底**、黑碎之燈/龍技之戒/黒咒首飾随机属性/异常积蓄与蓝/红/紫附带能力词条、Legacy 差异值、`localStorage` 多方案保存与 **重命名（`✏️ 改名` 与左栏抬头内联改名）** 及双轨分享还原（优先 `POST /api/build` 生成 `?id=<8位短码>` 短链，未绑定 KV 时自动降级为紧凑 v2 + `deflate-raw` 压缩 `?b=z....`，并 100% 向后兼容旧版 `?b=eyJ...` 长链接，含方案名 `n`、自定义装备 `~`、品质强化 `plus`）。同时提供第 5 页签 **「🌐 配装广场」**（三服隔离浏览、按职业/关键词/IR 筛选、一键发布生成 `?pub=<id>` 与专属 32 位作者管理密钥 `editToken`，支持跨设备认领与原作者更新/下架，他人仅可只读查看或另存新方案）。
- `#/s/:server/weapons`、`#/s/:server/armors` 和 `#/s/:server/quests` 支持 `?open=`。装备链接接受基础与星级 ID。两组世界任务各自复用一个任务 ID，链接额外携带 `group`，保留两地独立任务和奖励。**Revival 专属制作武器（如 13 把虚空/遗物武器 `25778`–`25790`）已作为 `craftOnly` 条目同步并入 `weapons-view.js` 与 `hub.js` 全局快搜，详情内联「制作室配方」并直跳素材掉落；`materials-view.js` 新增「用途：可合成」反查全部配方产物并将合成材料改为可点击链接。**
- Hub 首次输入后才请求装备和任务分包，并在「资料图鉴」上方动态渲染「本服特色频道与专属玩法」导览卡片（按 `pack.server.variants` 实时计算 Revival `虛空雷斯塔尼亞 / Boss Rush / 自定义`、Rising `Channel 4`、Legacy `任务怪 / 警戒怪` 的开放/差异副本按钮，直达对应频道的地图、敌人与掉落）。任务奖励、素材、配方与装备属性使用物品 ID 互跳。Legacy 任务怪从当前服分包的 `mapSpawns.quest.spawns` 读取，舞台 ID、标题、任务 ID、区域分别位于索引 `1`、`7`、`8`、`9`。任务图鉴按 ID 与区域匹配有坐标的记录，地图链接按任务、区域和舞台高亮。
- `scripts/lib/translations.mjs` 按 GMD 路径和读取序号连接 DDON-translation 的英文与繁中 CSV，用 Key、日文原文和归档路径校验。工作台归档里的 `batch_*.json` 按行或 `refs` 补充译文，`gmd_supplement.csv` 同键优先。五类词库和任务均用这一套数据，`spot_name.gmd` 优先于 `stage_list.gmd`。工作台的 `glossary.md` 提供正式职业名和固定术语，`charMap` 用于折叠简繁及日文新字体搜索。
- 装备、技能和任务使用正式中文词形，例如「霊槍手」「黒咒迷宮」「英靈深眠之路」「芬達姆」「阿卡謝蘭」。地图树的中文名来自景点及舞台词库，大陆名统一对齐工作台（`雷斯塔尼亞 / 魔赤島 / 芬達姆 / 阿卡謝蘭 / 黒咒迷宮`）。`build/make-web.js` 生成 `skills.json` 时自动按 `data/zh-dict.json` 的 `skill` 词库校准技能名、详表标题与内嵌能力名（保留用户以日文 `row.ja` 为键的本地备注）。货币标签统一经 `walletLabel`，材料搜索可匹配商店货币，Hub 快搜可直达对应地点、职业与任务。保留 5 个既定舞台覆写。
- `quests.json` 的 `serverData` 保存 Revival 的官网活动卡片（`events`，从 `live.ddon.org` `news/*/card.js` 安全提取）、Revival 专属限时/联动/自定义任务（`customQuests`，从工作台 `batch_e_server_archives.json` 自动提取，按 `seasonal / seasonal_exm / collab_exm / custom` 归类，严格隔离仅在 Revival 展示与快搜）与 `LightQuests.json` 布告栏配置；Rising 保存 `worldQuestFlags.json` 并附 Discord Live News 入口；Legacy 保存 `/rpc/light-quests` 并附官网公告入口。共享解包任务页签明确标注 25 个 `season_events` 为原版历史季节任务。Rising 的 QuestNo 精确匹配时生成任务链接，有已知主线章节时提供章节参考。
- 装备图片按 `icon[0]` 查找 `iiXXXXXX.png`，第二项是调色编号。同步用上游文件树核验大图标、小图标和职业图标。前端加载失败时切换一次到 Raw，随后展示占位。

## 用户红线与历史避坑清单（严禁回归）
1. **名称与词典红线**：
   - 地点译名必须 `spot_name.gmd` 优先、`stage_list.gmd` 兜底，保留 5 个正式区域名覆写（200/201/202/203/307）。
   - **严禁擅自拼接「区域·地点」或添加「開發區」标注**；查不到中文就保留日文原名。
   - `charMap` 必须同时覆盖繁→简与 11 个日文新字体（`黒/霊/獣/呪/徳/実/戦/剣/恵/悪/竜`），且不做反向简→繁映射。
   - 商店位置按各服地图原表的 st 舞台编号、商店类型、编号和 NPC 核对。Revival 将 `shops_function.json` 的外层舞台号与 `npcShops.json` 的商店号及位置交叉确认。不要用 NPC 同名或坐标落入某底图作为归属证据。
2. **UI 与交互红线**：
   - 服务器按钮固定顺序：**DDON Revival → DDO Rising → LegacyDDON**；图鉴标题为「资料图鉴 · 怪物 / 地点 / 物品」。
   - 星级统一用 `★`~`★★★★`（不用数字），星级物品在「日文原名」列需同步拼出 `基础日文名 + ★`。
   - **展开详情不加多余关闭按钮**，点击详情面板收起，点 `a`、`button`、`input`、`select` 保留面板状态。展开/收起锚定行顶并执行滚动容器内补偿（`overflowAnchor='none'` + `scrollBoxOf`/`scrollBack`），避免顶飞原表。
   - 敌人和素材的列表与详情仅提供地图深链，坐标在互动地图中查看。敌人深链带 `stage`、`enemy`、`lv`、`variant`（同地同级多掉落表时附带 `dropTable`，按素材过滤时附带 `dropItem`）；素材掉落详情按怪物分组列出真实 `(副本, 等级, 掉率, 频道)` 并直连地图（带 `stage`/`enemy`/`lv`/`variant`/`dropItem`）与敌人图鉴（带 `open`/`item`/`variant`）；采集深链带 `stage`、`gatherItem` 和按声明顺序优先 `normal` 的频道。
   - 共用底图（41 个 multi-stage block）中的非 `field*` 独立副本（如 `rm011_m00` 智慧小塔/伊瓦諾斯之塔/黒咒迷宮等）在互动地图上严格按 `stageFilter` 隔离渲染单个子副本，地图标题显示真实子副本名并提供 `#mapStageSel` 下拉切换；`field*` 大地图支持全部区域或单区域筛选。
   - 保留两侧隐藏式宽度拖动条（`#widthGripL`/`#widthGripR`）与 62vh 独立详情滚动区。
   - 无怪地点不显示 `Lv0`（显示 `—`）；选「全部频道」时必须合并当前服全部变体并准确统计 `monsters`/`locations`。
3. **工程安全红线**：
   - 地图刷点和掉落从当前服完整分包读取。所有生成文件均小于 15 MiB。
   - 238 个拼接地下城（`map_params.json` 含 `pd_pieces`）在 `map-meta.json` 中保留紧凑 5 元组 `[connect_z, rangeSize, pixel_y_start, pixel_y_entrance, pixel_y_entrance_v]`，`map-view.js` 必须按分段线性公式正反投影（严禁删去 `pd_pieces` 退回单线性公式，否则所有拼接地下城刷点 Y 坐标会为负并被全部过滤）。
   - GitHub Raw 的 `enemyPositions` 按地图舞台编号、`GroupId` 和位置序号关联。外层键是刷怪组编号，服务器表的 `LayerNo` 不参与坐标匹配。
   - Rising URL 禁止重复拼接 `Normal%20Channels/`；Legacy 切勿退回旧 Arrowgene 底表。
   - 掉率统一归一化到 `0..1`（含 Legacy 任务/警戒怪 `Rate` 钳制上限 1），前端按 `<=1` 比例乘 100 格式化；`item-sources.json` 的掉落条目按变体独立隔离，所有变体标签 `v` 严格按服务器声明顺序（`normal` 最前，严禁字母排序把 `br`/`channel4`/`caution` 排到前面）。`buildCraftData` 中若强化步前后物品具有不同日文原名（如改色转换 `21707 -> 21709`），保留配方但不计入 `starBase`/`starOf`。
   - `build/web-check.js` 额外断言：三服全部掉落率处于 `[0, 1]`、掉落来源按变体独立且无幽灵掉落、变体列表符合声明顺序。
   - 上游 `ddon-reference` 的 `weapon_type` 枚举有 9 组职业/槽位错位（1,721 款武器）；`scripts/lib/catalogues.mjs` 必须按 `jobs + slot`（`JOB_SLOT_WEAPON_CAT`）规范化武器 `cat`，并由 `build/web-check.js` 全量校验防回归（含 `10366` 龍之魔弓 → `magic_bow` 与盾之贤者大盾/法棒基准断言）。
   - Worker 严禁把 `null`/空数组误报为 `0 人在线`。

## 2026-12-25 维护记录

- 首页在构建时从 `meta.json` 同源字段生成 `index.html` 的 `#home-data`，内嵌 JSON 转义小于号。路由表 `web/js/routes.js` 同时提供导航和按需模块入口。仅资料页加载完整词典，Leaflet 只在地图页加载，路由切换会销毁旧地图、关闭配装弹窗并清理站长轮询。
- `web/js/status.js` 统一 Worker、浏览器代理和直连回退的校验。人数必须为非负安全整数，频道明细残缺、重复、合计溢出或总数不符均不可显示实时值。刷新只接受最近一次请求的结果。
- `worker/builds.js` 维护短链与广场。方案仍用 `pub:<服>:<ID>`，浏览量写同前缀的 `!views` 独立键。按键名遍历所有分页，将旧 `meta.v` 与计数取大值，先排序再返回最近 500 套。计数键没有方案时直接忽略。认领用 `GET /api/gallery/:server/:id?verify=1` 和 `X-Build-Token`，只在返回 `verified: true` 后保存密钥。KV 的浏览量、PV 和 UV 均为近似统计。
- 配装计算、分享格式、存储分别在 `builder-model.js`、`builder-codec.js`、`builder-storage.js`。v2 索引依赖职业和槽位顺序。保持旧版链接、空技能位、自定义零值与旧记录。技能备注按最新存储合并，写入失败时不显示成功。
- `recipes.js` 统一五处配方选择、材料反查和检索索引。备选配方编号按同一产物的来源顺序。地图点位由 `map-spots.js` 分批显示，120 / 140 是首批大小，所有匹配分组均须可访问。坐标索引按舞台、组号和位置序号缓存，失败可重试。
- `scripts/lib/coordinates.mjs` 复用地图已解析的目标 StageId，采集点按 `stageToBlock[sid].stageNo` 查，Legacy 刷点按游戏 StageId 查。`coords.json` 增加 `sourceBlock`，大地图入口优先，多入口取同类首个有效点，均值只作参考。四个旧 ID（143、548、575、583）没有匹配的入口或点位，禁止按同名或同号补坐标。
- 地图页和快照共享 `map-projection.js`。拼接段空隙沿用相邻段投影，不能回落到最深层。逆算无法投回同一像素时，保留网格并隐藏世界坐标。皮雷莫斯旅人宿（StageId 511、st0630）在 `field005_m00` 的入口投影为 [357,875]，实测基准 [361,873] 的原容差仍为 3 格。两者横向差 4 格，同步日志应保留该差异，不将附近村落地标 [361,874] 当成旅人宿入口。
- `src/news-parser.mjs` 供公告快照、Worker 和任务活动共用。保留原始活动时间、脚本独立 ID 与失败来源的快照时间。翻译优先使用本次工作台归档中的批次、补充 CSV、字形映射和术语，只有辅助文件缺少或不合法时才单独请求 Raw。工作台归档本身不可用时沿用仓库快照。
- `npm run check` 在静态校验后运行 `npm test`。`web/package.json` 与 `worker/package.json` 仅声明 ES Modules，构建时不发布这些声明。网页图标直接来自 `src/assets/app-256.png`。保留 `dist/site/` 的 Git 跟踪，禁止提交 `.wrangler/` 状态、临时包和日志。

## 2026-12-26 掉落、配装与广场

- `web/js/material-drops.js` 按物品、怪物、频道、场景、等级、概率及数量上下限分组。保留零值，只有相同组合可以合并表号。详情地图同时传 `dropItem` 和 `dropTable`。最高概率只用于怪物摘要。测试逐条回查三服原表。
- `web/js/crest-effects.js` 为同步脚本与配装器共用的纹章特攻、积蓄定义。没有已核实装备映射的三类按原纹章键汇总，保持魔族和惡魔独立，不新增首饰随机词条。分享格式和存档不变。
- `web/js/builder-gallery.js` 负责广场筛选、排序和每批 40 张卡片的渲染。中文输入时保留控件，过期路由不更新计数。使用模拟数据源的测试在结束后清理模块缓存，默认隔离和单进程测试均需相互独立。

## 2026-12-26 离线快照与图鉴精简

- `dist/site/` 继续跟踪并由 Cloudflare 直接部署。停用的 `dist/` 根目录手机镜像与启动说明退出跟踪。七个大源包以 Brotli 保存，保留地图与坐标明文。不要把忽略的本地明文当作最新版本。同步通过 `packSnapshots(dir, outputs)` 一次准备九份明文及七份压缩包，普通写入或改名失败时回滚。构建不依赖旧 dist 或本地缓存。
- 图鉴只缓存不可变数据及筛选维度。输入、打开行、翻页、别名、请求世代和 DOM 留在当前页面。清缓存时清派生索引。配装仅共享目录，每套状态独立。被首饰固有效果遮住的旧词条仍可按原槽号删改，不叠算。
- 地图刷点以 0 表示无掉落表。无表与有编号的空表内容相同，可同组展示，但同地多组链接要同时保留所有表号。省略参数仍表示全部。单舞台查索引，多舞台保持原序。掉落、采集、兑换与商店合并规则见 `scripts/lib/item-sources.mjs` 和 [回归验证](docs/INVARIANTS.md)。
- 复核时在全新检出用本地快照构建，执行默认和单进程回归。与历史版本比较用相同数据和 Node 版本，冷热耗时分开报，禁止把离线耗时称为浏览器首屏或网络性能。

## 2026-12-26 虚空地图入口

- Revival 的虛空雷斯塔尼亞是普通频道中的独立舞台。特色卡片、图鉴、顶部导航和地图弹窗用 `channelHref` 传 `variant=normal&stage=4697`，由舞台映射选中 `field000_void`。掉落另带 `kind=drop`。敌人和掉落都在分组前筛舞台，缓存键包含舞台。解除地点限制或主动切换频道后才回到频道范围。其他频道卡片不强行选取第一个副本。
- 虚空与普通大陆共用底图和 `st0100` 坐标，验收应检查地图标题、目录选中行及按舞台过滤的刷点。单舞台高亮地图行，多舞台选择具体区域时只高亮对应子行。见 `test/routes-and-data.test.mjs`。

## 2026-12-26 频道原表与跳转校验

- 三服八份公开数据各自统计。允许有相同怪物、相同地点及相同掉落。跨频道比较按舞台内怪物编号、精确等级和实际掉落内容的多重集合计算，保留重复次数。表号只在所属频道内定位。相同的地点仍可展开。Boss Rush 不按等级或地点类型裁剪。Legacy 任务卡直达有绑定的世界任务。
- 地图切换只清除旧链接带入的筛选。未提供位置的刷怪仍计入图鉴，只有同频道、同舞台、同怪、同级、同掉落表存在可用点位才给定位入口。Legacy 直传表以实际位置行为准。其余按地图文件版本和请求的位置键集合复用已核对结果，变动才重新检查。详见 `scripts/lib/position-coverage.mjs`、`test/channel-guides.test.mjs` 与[频道回归](docs/INVARIANTS.md)。
- Legacy 普通表的 `DropChance` 按比例，任务和警戒的 `Rate` 按百分数，界面按 100% 封顶并注明超范围值的局限。不要把两种单位混用。

## 2026-12-26 非刷怪模块原表复核

- 采集按全部原始点位求数量区间，零下限有效。Legacy 指定点按组和位置号，区域参考按原站物品类型与区域筛选。见 `web/js/gathering.js`。商店和兑换以本服实际出售清单过滤，地图点保留服务器、频道、舞台和 NPC。缺名称不能删除物品来源，缺位置不制造链接。
- Legacy 任务怪表单独保存实际奖励和变体，不能用共用图鉴奖励代替。地图行第 11 项为站内记录键，旧任务链接仍按 ID 和区域匹配。旧入口继续筛世界任务，新入口 `?tab=spawns` 展示本服任务怪表。两套筛选独立。
- 共用装备和 Legacy 的星级、属性、附加参数与售价分别处理。强化链顺序不能代替品质。配装器保留旧物品 ID，不用 Legacy 的数值填充另两服空字段。技能倍率保留 Wiki 参考口径。见[复测记录](docs/INVARIANTS.md)。
- 只更新服务器资料时可用 `node scripts/sync-data.mjs --keep-translations`。该模式跳过全部在线翻译请求，仅读现有词库且不回写。自动任务的默认入口保持不变。
- `src/legacy-gradeup.json` 保存已取得的 Legacy 单件强化详情，保留核对日期。只有本服、起始和目标物品、完整材料及数量都匹配时才能标注本服费用。普通同步不刷新核对日期。来自资料站的跨域请求返回 403，不在浏览器发起批量查询。见 `test/craft-raw.test.mjs`。

## 2026-12-28 站长内容浏览排行

- `web/js/app.js` 在页面导航与详情展开时为原有 `/api/metrics/ping` 附上服务器标识。后台、心跳和页内展开均不计模块 PV。禁传完整链接、搜索词与分享参数。
- `worker/metrics.js` 在 `stat:site` 同批保存累计和每日的 `pages`、首次记录时间 `pageSince`，沿用近 14 天的 UTC 日统计。旧总量保留，不推算历史排名。无服务器标识的旧前端只计入全部服务器。
- `#/admin` 的「内容浏览排行」使用受站长口令保护的 `/api/admin/stats` 中的 `content`。默认按九个模块累计浏览量降序排列，首页和服务器总览可选。占比以筛选后的浏览量之和为分母。近 7 天和近 14 天含当天，按日历计算。见 `test/admin-ranking.test.mjs` 与 `test/worker-metrics.test.mjs`。
- 「条目浏览排行」按详情打开计数。怪物和素材使用图鉴编号，技能使用职业键和技能表的日文原名。同名测量行合并计数，原有备注仍独立。怪物和素材的 `?open=` 仅在实际展开有效条目时计数。禁止在筛选、重绘或编辑备注时上报。
- `build/make-web.js` 生成 `dist/site/assets/entry-labels.json`，只含公开目录标识和名称。Worker 用它校验 `entry`，在认证后通过 `GET /api/admin/stats?entries=1&server=&days=0` 返回每类前 10。时间和服务器筛选共用，详情不可用时仍显示原模块榜。
- `worker/entry-views.js` 使用 `wrangler.jsonc` 的 SQLite Durable Object 绑定 `ENTRY_VIEWS`（类 `EntryViews`，实例 `catalogue`，首个迁移 `entry-views-v1`）。按 UTC 日和累计分别聚合，同一次 SQL 写入更新两者。仅保留最近 14 天明细和累计，不存访客 ID。后续迁移在现有记录后追加。原有 KV 的站点与配装统计保持独立。回归见 `test/entry-views.test.mjs`，内置 SQLite 用例在 Node 22 及以上运行。
- `web/js/entry-keys.js` 统一 11 个排行类别和条目标识。保留最初三榜的键。装备按图鉴基础编号聚合，`accessory` 和 `jewelry` 由 Worker 归入首饰，其余非武器归入防具。任务保留类型、分组和编号，Revival 专属任务和 Legacy 任务怪使用各自的条目键。地图按底图和实际选择的舞台去重，忽略被动加载的默认图。
- 合成配方链接仍按成品的原表顺序编号。排行标识使用来源表、成品、材料用量、产出、解锁编号及相同组合的序号。强化按起点和终点区分。自动筛出多个结果不计。明确展开和单条定位才计数，禁止将整张表的渲染计入排行。
- 公开配装只在广场成功返回 `?view=1` 时计入新榜，`?verify=1`、私有分享码与客户端伪造的配装上报不计。排行只记录服与发布编号，查看时查当前公开名称，下架后清除此项。保留原有广场 KV 累计查看数与管理功能。

## 常用验收命令
```powershell
npm run update   # 拉取三服最新数据 + 公告 -> 构建 dist/site -> 全量校验
npm run build    # 从本地快照重建静态资源及十个数据包
npm run check    # 校验静态资源、ES Module、Worker 和数据契约，再运行回归测试
npm test         # 只运行离线回归测试，依赖已有的 dist/site
```
