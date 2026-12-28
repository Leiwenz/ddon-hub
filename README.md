# DDON 资料站（网页版）

DDON 资料站 v3.0 Phase 2.5 整合龙之信条 Online（Dragon's Dogma Online）三大私服的实时状态、公告、互动地图、装备与任务图鉴、合成强化、职业技能表以及 **角色配装器与线上配装广场**。本站部署于 Cloudflare Workers。

- 🌐 线上地址：**[https://ddon-hub.com](https://ddon-hub.com)**（备用：[https://ddon-hub.3605369480.workers.dev](https://ddon-hub.3605369480.workers.dev)）
- 💬 Q群：**`671957073`**

## 三服独立数据源

| 服务器 | 怪物生成与掉落 | 采集 / 商店 / 特殊兑换 | 合成与强化 | 实时状态与公告 |
|---|---|---|---|---|
| **DDON Revival** | `live.ddon.org/datas/EnemySpawn{,BR,Custom}.json`（3 玩法变体 + 专属「虛空雷斯塔尼亞」`#4697`） | `live.ddon.org/datas/`（含 `BR` / `Custom` 分频道采集与商店） | 原生合成（2,809 条）+ 强化 | Worker `/api/revival`、`/api/news` |
| **DDO Rising** | `edelarrow/map-spawns`（`Normal Channels` & `Channel 4`） | 两个频道各自的 `GatheringItem.csv` / `Shop.json` / `SpecialShops.json` | 合成/强化（标注 Revival 参考） | Worker `/api/rising` + Discord Live News 入口 |
| **LegacyDDON** | `legacyddon.com/api/{enemyspawn,quest-spawns,caution-spawns}`（普通 / 任务怪 / 警戒怪） | `legacyddon.com/api/{gathering,shops,specialshops}` | **原生合成（2,478 条）** + 强化（带日期的步骤取本服单件详情，其余为 Revival 参考） | Worker `/api/legacy`、`/api/news` |

* **合成与强化分类**：28 个武器 / 防具 / 消耗品 / 加工素材 / 家具等中文分类名。
* **地图坐标**：快照覆盖 456 个地点，支持 238 个拼接地下城（`pd_pieces` 分段投影），整合 `edelarrow/ddo-map-viewer-normal-channels` 地图入口/地标/采集点、Legacy 任务/警戒怪坐标与游戏实测核对点。
* **中文字典**从 GitHub 汉化提炼怪物、景点、舞台及区域、道具与装备、NPC、技能，并同步工作台术语。页面保留正式汉化字形，搜索可识别简体、繁体和常用日文新字体。

## 角色配装器与线上配装广场（`#/s/:server/builder`）

完全对齐 DDON 游戏内界面布局的角色配装器，现已支持：

* **14 槽纸娃娃与原版平均 IR**：
  * `狀態·裝備 / 抗性和特性 / 技能·能力 / 獲取與配方 / 🌐 配裝廣場` 五页签；
  * 严格按游戏原版规则计算平均 IR：仅取**左侧 8 格装备**（主武 / 頭部 / 胴體 / 腕部 / 腳部 / 內衣 / 內褲 / 披風）合计除以 `8` 并向下取整，不含副武器、首飾、提燈与徽章石。
* **装备、品质扩槽与纹章系统**：
  * 支持 **6 大核心部位（`main / sub / head / body / arms / legs`，含基础 0 槽头/腕/脚/副武）** 品质强化 `+1/+2/+3` 扩充纹章槽至上限 4 槽；
  * 内置 **1,425 枚纹章**（武器纹章 `1,108` + 防具纹章 `317`），支持分槽检索与一键填满，`WEIGHT_DOWN_ELEMENT` 按单件百分比精确减重；
  * 支持 **✨ 自訂裝備**（录入 Revival 虚空弯刀等私服/新增武器与防具，支持 `★★★★+` 极限金星、编辑回填与最多 5 条特攻/积蓄/属性词条）。
* **徽章石、提灯与首饰固有能力**：
  * 11 职业官方原版徽章石图标、**10 项游戏真实 EP 自选属性加点**（物攻 / 魔攻 / 擊飛 / 暴擊 / 疲勞 / 眩暈 / 耐久 / 生命治癒 / 最大體力 / 最大耐力，改值保焦不跳顶）与 4 槽蓝/红宝石镶嵌；
  * **61 件官方首饰固有能力/紫色特效自动生效**（無上系 12 件蓝能力 + 極系列四天王 44 件紫特效 + 機動手環/祝福新手戒 5 件），并支持黑碎之燈 / 龍技之戒 / 黒咒首飾随机词条。
* **自定义技能双面板与职业草稿暂存**：
  * 左侧「自定義技能 主面板（4 槽）+ 次面板（4 槽）」共 8 槽，同面板自动去重、主次面板允许共存、支持一键 `⇅ 互換`；右侧 2×5 共 10 格能力矩阵 + 绿色 Cost 进度条 + 附带能力（不计 Cost）汇总；
  * **切换职业自动暂存并清空当前面板，切回原职业自动完整恢复**（含 `+1/+2/+3`、纹章、词条与主次面板技能）。
* **52 字符真短链与压缩兜底**：
  * 借助 Cloudflare Workers KV（绑定 `BUILDS`），点击「🔗 复制分享链接」自动生成约 **52 字符** 的 `?id=<8位短码>` 短链；
  * 未绑定 KV 或离线时无缝降级为紧凑 v2 + `deflate-raw` 压缩链接 `?b=z....`（体积缩减约 65%），并 100% 向后兼容既有 `?b=eyJ...` 长链接与 `localStorage` 本地多方案（支持改名）。
* **🌐 线上配装广场、查看数与原作者防篡改**：
  * 无需注册登录，点击「☁️ 发布到广场」即可将配装发布至对应服务器广场，系统自动返回专属 32 位 **作者管理密钥（`editToken`）**；
  * 每套配装支持 **查看次数统计（`👁️`）与「浏览最多」排序**（当前浏览器会话去重）；
  * 云端 KV 仅保存密钥的 `SHA-256` 哈希（恒定时间校验），**其他玩家只能只读查看或另存为自己的新方案，绝无法修改或删除他人发布的方案**；
  * 请单独备份作者密钥。换设备或清缓存后可通过「我是作者（认领）」输入密钥，通过服务端校验后恢复管理权限；支持按职业、平均 IR、浏览量、关键词筛选及「仅看我的发布」。

## 武器、防具与任务图鉴

| 图鉴 | 路由 | 内容 |
|---|---|---|
| 武器图鉴 | `#/s/:server/weapons` | 主副武器，带游戏图标和职业徽章，支持职业、类别、IR、等级筛选 |
| 防具与首饰 | `#/s/:server/armors` | 防具、内衬、披风、首饰与时装，带游戏图标，可查看纹章槽及抗性 |
| 任务图鉴 | `#/s/:server/quests` | 默认显示本服专属页签（含 Revival 官网活动与限时任务），也可筛选全季 819 条主线、世界及个人任务 |

装备与任务档案从 [ddon-reference 的 master 归档](https://codeload.github.com/pacampbell/ddon-reference/tar.gz/refs/heads/master) 读取。装备按 `craft.starBase` 聚合，星级取源表实际属性。[LegacyDDON 物品接口](https://legacyddon.com/api/items) 提供本服属性、额外装备及合成查询所需的物品目录。其他服缺少首饰数值时会注明未计入。技能倍率来自共用研究资料，不能据此断言各服数值相同。

三个路由均支持 `?open=<ID>`，装备支持基础和星级 ID，同 ID 的两地任务用 `group` 区分。可从 Hub 快搜直达图鉴，从奖励、素材和合成强化页按物品 ID 互跳。任务 NPC 和 Legacy 任务怪在有对应地图记录时提供地图入口。

| 专属页签 | 数据与交互 | 上游 |
|---|---|---|
| DDON Revival 活动与布告栏 | 官网活动卡片、专属限时/联动/自定义任务及 96 组布告栏生成规则 | [LightQuests.json](https://live.ddon.org/datas/LightQuests.json) |
| DDO Rising 解锁 Flag | 按季筛选，保留原始 QuestNo、FlagNo 和舞台编号。精确 ID 匹配时链接任务，赛季匹配时链接主线章节 | [worldQuestFlags.json](https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/resources/worldQuestFlags.json) |
| LegacyDDON 实时布告栏 | 打开页签会查询当前轮换，可手动刷新。共享图鉴按任务 ID 和区域标记本服有坐标的世界任务怪 | [light-quests](https://legacyddon.com/rpc/light-quests) |
| [Legacy 任务怪与奖励](https://ddon-hub.com/#/s/legacy/quests?tab=spawns) | 单独显示任务类型、原始变体、等级、奖励及可用的任务怪点位。奖励池与其他服和共用参考分开 | [quest-spawns](https://legacyddon.com/api/quest-spawns) |

五类词库和任务汉化均按 GMD 路径、读取序号及原文标识匹配。工作台批次补充异动和缺项，`gmd_supplement.csv` 优先覆盖同键。任务标题、简介和步骤优先显示中文，保留原英文。上游汉化暂不可用时，继续使用仓库内的 `data/zh-dict.json` 和 `data/zh-quests.json`。[DDON-translation](https://github.com/Sapphiratelaemara/DDON-translation) · [ddon-zh-hant-workbench](https://github.com/Leiwenz/ddon-zh-hant-workbench)

装备与技能共用 11 个正式职业名。地图使用「白龍神殿雷澤」「密蘇里森林」「波爾多」「黒咒迷宮」等正式地名，景点词库优先于舞台词库。商店和地图用「金幣」「R點 (RP)」「血珠 (BO)」「高階血珠 (HO)」「銀龍印」「紅龍印」。输入「战士」「灵枪手」或「黑咒迷宫」也能定位对应职业或地点。[工作台术语表](https://github.com/Leiwenz/ddon-zh-hant-workbench/blob/main/tools/supplement_data/glossary.md)

## 本地一键更新与校验

纯 Node.js（20+）零第三方依赖：

```bash
npm run update       # 拉取三服最新数据 + 公告 -> 构建 dist/site -> 跑全量校验
```

也可以分步执行：

```bash
npm run sync:data    # 将三服数据、装备、任务与配装数据写入 src/servers/
node scripts/sync-data.mjs --keep-translations  # 仅更新服务器资料，保留现有词库
npm run sync:news    # 抓取官方公告快照到 src/news.js
npm run build        # 重建 dist/site/ 的页面、静态资源和十个 JSON 分包
npm run check        # 静态资源、模块语法、Worker 路由、数据契约与离线回归测试
npm test             # 只运行 Node.js 回归测试，需要已有 dist/site
npm run bench        # 三服六类视图的离线首轮、重复耗时与输出摘要
npm run snapshots:export -- ./offline-export  # 在空目录中还原九份明文源快照
```

同步默认直连上游。可用 `node scripts/sync-data.mjs --cache-dir <目录>` 在本地调试时复用下载的原始数据。

### 离线源快照

新检出直接运行 `npm run build` 即可。七份大数据由 `src/servers/*.json.br` 保存，`coords.json` 和 `map-meta.json` 仍是明文。线上十个 `/data/*.json` 路径与结构不变。读取仓库源文件的外部脚本应使用 `build/snapshots.js` 的 `readSnapshot(name)`，或先导出明文。引用旧 GitHub Raw 源路径的工具需要改读相应的 `.json.br` 并解压。

`npm run snapshots:export` 默认补齐 `src/servers/` 下缺少的明文，遇到内容不同的文件会停止，避免覆盖本地编辑。`git pull` 后忽略的明文可能过时，优先导出到新的空目录。仅当确认七份明文都是要保留的同一版本时才手动执行 `npm run snapshots:pack`。日常同步自动写出两种格式，构建始终读取版本控制中的快照。详细约束、历史问题与复现命令见 [回归验证](docs/INVARIANTS.md)。

## 架构与数据校验

- `web/` 提供首页、服务器总览、互动地图、图鉴和配装器。原生 ES Modules 处理哈希路由与按需加载，服务器顺序为 DDON Revival → DDO Rising → LegacyDDON。
- `build/make-web.js` 复制静态资源并输出十个 JSON：`meta.json`、`server-revival.json`、`server-rising.json`、`server-legacy.json`、`map-meta.json`、`craft.json`、`skills.json`、`equipment.json`、`quests.json`、`builder.json`。
- `build/web-check.js` 检查所有前端模块、10 条 Worker 路由（含 `/api/build`、`/api/gallery`、`/api/metrics/ping` 与 `/api/admin/stats`）、三服数据隔离、五处入口投影基准及十个 JSON 分包。校验五类词库、术语及简繁搜索、装备大图标至少 95% 覆盖、11 职业图标、任务汉化、配装器纹章/能力/技能完整性和 Legacy 地图关联。每个静态文件须小于 15 MiB，任务分包须小于 3.5 MiB。
- `src/servers/map-meta.json` 保存地图分区、舞台映射、入口及采集点坐标。`src/servers/map-spawns.json.br` 解压后保存每服的 `variants[vk].spawns` 和 `gather`。地图底图、装备与职业图标和刷点坐标从 `/api/map-asset/*` 读取并在边缘缓存 24 小时，客户端可回退到 GitHub Raw。

### 维护与排故

- 首页的三服摘要、链接和公告快照直接写入 `index.html`。进入资料页才下载完整词典，打开地图才加载 Leaflet。地图侧栏支持分批展开，点击点位箭头只更新对应卡片。
- 三服实时人数共用校验逻辑。人数缺失、合计异常或频道重复时显示读取失败，真实的 0 人仍正常展示。公告区区分实时请求和构建快照，单一来源失败时保留该来源的旧条目并标注日期。
- 坐标快照 `src/servers/coords.json` 中的 `sourceBlock` 表示底图，`kind` 表示入口、点位均值或实测覆写等来源。均值只作定位参考。皮雷莫斯旅人宿的资料源入口投影 [357,875] 与历史实测 [361,873] 相差 4 格和 2 格，仍待游戏内复核。
- 资料页和配装器共用 `web/js/recipes.js` 的合成、强化与材料反查索引。配装计算、分享链接、本地存档分别由 `builder-model.js`、`builder-codec.js` 和 `builder-storage.js` 处理。
- 浏览量与配装内容写入独立的 KV 键，延迟到达的计数不会覆盖作者的更新或恢复下架内容。广场按更新时间取最近 500 套再供前端筛选。受 [Workers KV 最终一致性](https://developers.cloudflare.com/kv/concepts/how-kv-works/) 影响，访问统计与浏览量取近似值，跨地区更新可能有延迟。
- Rising 的两个频道优先从同一份 `map-spawns` 归档读取，校验失败时整体切回逐文件同步。GitHub Raw 多次暂时不可用时，脚本会尝试用 [GitHub Contents API](https://docs.github.com/en/rest/repos/contents#get-repository-content) 获取同一分支和路径的原始文件。
- 工作台的词表、批次、术语和字形映射优先从同一份最新归档读取。缺失的辅助文件可单独获取。完整词库暂不可用时会打印警告，并保留本地翻译快照。

## 自动同步与部署

* **GitHub Actions**：`.github/workflows/sync-servers.yml` 每天北京时间 08:30（`30 0 * * *`）自动运行 `npm run update`（动态探测 Revival 活跃频道与未知平行大陆地图），也可在 GitHub Actions 页面手动触发。仅当数据有变化且全部校验通过时才会自动提交。
* **Cloudflare Workers Builds**：仓库根目录 `wrangler.jsonc` 指向 `./dist/site`、`worker/index.js` 以及 KV 绑定 `BUILDS`（`ddon-hub-builds`，用于配装短链、配装广场与访问统计）。静态资源优先，Worker 处理三服状态、公告、地图资源、`/api/legacy-boardquests`、`/api/build`、`/api/gallery`、`/api/metrics/ping` 与 `/api/admin/stats`。提交推送后由 Cloudflare 自动发布（Build command 留空，Deploy command 为 `npx wrangler deploy`）。
* *站长管理*：在 Cloudflare Worker 后台 `Settings → Variables and Secrets` 配置 Secret `ADMIN_KEY` 后，即可通过隐藏路径 `#/admin` 查看仅站长可见的全站 PV/UV、实时在线人数及管理广场违规方案（勿写入代码仓库）。
* **内容浏览排行**默认合并三服，按九个内容模块的累计浏览量降序排列，金色行标出第一名。可按服务器筛选，切换今日、近 7 天、近 14 天或累计，并选择是否计入首页和服务器总览。占比按筛选后的浏览总量计算。按 UTC 自然日统计，每次进入模块计一次，页内展开和在线心跳不计入模块浏览量。模块明细从功能上线后开始记录，此前只保留全站汇总。
* **条目浏览排行**共用上方的时间和服务器筛选，默认显示怪物、素材与物品、职业技能、武器、防具、首饰、任务、合成配方、强化配方、地图与区域、公开配装各自的第一名。取消「只看第一名」可查看各类前 10。各类从启用时开始计数，无法从旧的模块访问量推算。
* 点击或通过链接展开有效详情计一次。搜索、排序、收起、修改备注和自动加载列表不计。装备各星级合并，任务按类型与分组区分。配方表点「查看配方」展开材料合计，只有明确选中的单张配方计数。地图统计主动选择和指定目的地的跳转，忽略初始默认地图。公开配装沿用广场同一会话的计数规则，下架后不再显示，私有配装不进入排行。原有广场累计榜保留。
* 条目排行由 `wrangler.jsonc` 中的 SQLite Durable Object `ENTRY_VIEWS` 保存累计和近 14 天的汇总。部署时保留迁移记录。构建生成的 `assets/entry-labels.json` 只含公开的图鉴名称和标识，排行数据仍需站长口令读取。

## 版权与声明

非官方粉丝资料站，与 Capcom 及任何私服运营方无关。技能表版权归 DDON-DPS研究所 Wiki* 作者，译名版权归原汉化组。仅供学习交流，请勿用于商业用途。
