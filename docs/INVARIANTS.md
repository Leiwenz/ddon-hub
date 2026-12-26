# 资料站回归验证

2026-12-26，以 `f94e5ea` 的三服数据为基线。这里区分由算法给出的等式、有限输入检查、离线界面替身与待真机验证的行为。所有自动测试均可使用本仓快照运行。

## 2026-12-26 采集、交易、制作、任务与装备

本次以实际下载的公开表为输入。下列数字只适用于这次快照。服务器没有公开相应数据时，页面标出参考来源，不能据此判断当前服是否开放或推算实战数值。

- **采集**　Revival 三个频道和 [Rising 两个频道](https://github.com/edelarrow/map-spawns/tree/e84b693534adb503dcfb0ca252556d5555a742e6)共 23,711 行。每个舞台的数量下限取全部行最小值，上限取全部行最大值，分组编号去重计数。旧算法只留每组最后一行的数量，1,144 个频道、舞台与物品组合受影响。例 Rising 舞台 1 的物品 7961 在普通和第 4 频道分别为 0–4、0–20。保留原表 Quality 和隐藏标记，不推断其游戏规则。[Legacy 采集](https://legacyddon.com/api/gathering)按[官方地图](https://legacyddon.com/map/map.js)区分指定点、区域参考和未定位，保留区域等级下限。没有位置时仍可查图鉴。
- **商店与兑换**　核对原始商品 9,518 行和兑换候选 7,359 行。按服务器、频道、交易类型、店号和 NPC 定位，共 327 处。四个原点记录注明未经实测。Revival 以[地图店铺清单](https://live.ddon.org/datas/npcShops.json)交叉确认，不能仅按坐标范围猜大陆。保留零库存、售期、购买条件、多候选和产量。没有公开位置的特殊兑换只显示来源。
- **制作与强化**　[Revival 合成](https://live.ddon.org/datas/CraftingRecipes.json)2,809 条、[强化](https://live.ddon.org/datas/CraftingRecipesGradeUp.json)11,093 步。Legacy 以[本服物品目录](https://legacyddon.com/api/items)和 Revival 成品 ID 的并集核对 21,548 个 ID，44 批共 2,478 条配方，涉及 2,451 个成品。原有 2,386 条保留同一成品内的顺序，新增 92 条。例物品 17959 有五种配方。Rising 使用 Revival 参考，Legacy 的强化也标注参考，可在本服官网逐件核对。例[青铜剑](https://legacyddon.com/api/item-detail/62)的 62 → 1674 费用在 Legacy 为 5，在 Revival 为 10。
- **任务**　[Revival 布告栏](https://live.ddon.org/datas/LightQuests.json)96 条生成配置中有 46 条指定目标数量。[Rising](https://github.com/edelarrow/ddo-map-viewer-normal-channels/blob/041f692247981fa3af67598831eaf65edda56c8f/resources/worldQuestFlags.json)提供 63 条 Flag，其中 31 条指定舞台。赛季链接只作章节参考。[Legacy 布告栏](https://legacyddon.com/rpc/light-quests)473 条，另按[本服任务怪表](https://legacyddon.com/api/quest-spawns)的 4,873 行汇总出 763 条任务变体、2,266 条奖励，保留没有直接位置的 209 行。每个记录键同时区分任务类型、ID、区域、变体号、等级、标题及原始奖励，重复出现的怪物不重复计算任务奖励。20995011 的两条变体 0 同区域同舞台而等级和奖励不同，必须分开定位。原有按 ID 和区域核对的 362 条世界任务绑定不变。
- **装备与配装**　共用数据来自 [ddon-reference](https://github.com/pacampbell/ddon-reference/tree/ede8450e09d5178a5a303deee0822ebd905c8b92)。16,066 个装备档位和 6 个 Legacy 独有档位分别校验。强化顺序用于串联配方，星数取装备品质，允许明确的零值。Legacy 有 116 档附加参数和 22 档品质与参考不同。旧方案的独有物品仍可恢复。另两服不以 Legacy 的攻防数值补全空白首饰。
- **技能与首页**　11 职业、307 行技能摘要、275 张详表及 3,064 个单元按已有 Wiki 快照核对。8 条仅因名称中标记两侧的空格而失联的详表已恢复，48 条没有唯一匹配，不推测数值。Wiki 本次返回 403。首页计数按各服所有频道去重统计怪物和地点，刷怪记录保留每行。各服的素材与装备数量须能从实际目录复算。

Legacy 单件强化的[核对记录](../src/legacy-gradeup.json)来自两个方向。[物品 62](https://legacyddon.com/api/item-detail/62) 的 `usage.upgradesInto` 给出 62 → 1674，费用 5，材料 7858 ×1。[物品 21815](https://legacyddon.com/api/item-detail/21815) 的 `acquisition.gradeupFrom` 给出 21814 → 21815，费用 2,000，材料 21623 ×600。对应 Revival 费用为 10 和 4,000。只在两端 ID 和材料清单都相同时显示已核费用。不能据此给其他步骤套用折扣。资料站跨域读取 Legacy 详情返回 403，保留单件官网链接。

主要回归见 [server-records](../test/server-records.test.mjs)、[gathering-raw](../test/gathering-raw.test.mjs)、[shops-raw](../test/shops-raw.test.mjs)、[craft-raw](../test/craft-raw.test.mjs)、[equipment-raw](../test/equipment-raw.test.mjs) 和 [builder-server-stats](../test/builder-server-stats.test.mjs)。使用 Node 模拟 DOM 和 Leaflet。未进行游戏内测试。用 `node scripts/sync-data.mjs --keep-translations` 可以重新同步服务器表，不请求或回写翻译。

## 2026-12-26 三服频道与地图

按 [Revival 频道声明](https://live.ddon.org/js/v2.js)、[Rising 两份同版本原表](https://github.com/edelarrow/map-spawns/tree/e84b693534adb503dcfb0ca252556d5555a742e6)及 Legacy 的[普通](https://legacyddon.com/api/enemyspawn)、[任务](https://legacyddon.com/api/quest-spawns)、[警戒](https://legacyddon.com/api/caution-spawns)数据核对。下表是此次公开配置的快照，后续同步可变化。敌人按各表内编号去重，地点按舞台编号统计，刷怪记录包含重复出现的同种敌人。

| 服与数据表 | 刷怪记录 | 敌人种类 | 与该服普通表共有的种类 | 可投影记录 |
| --- | ---: | ---: | ---: | ---: |
| Revival 普通 | 10,000 | 353 | 353 | 9,995 |
| Revival Boss Rush | 501 | 178 | 129 | 498 |
| Revival 自定义 | 8,661 | 334 | 332 | 8,656 |
| Rising 普通 | 11,133 | 393 | 393 | 11,128 |
| Rising 第 4 频道 | 10,164 | 414 | 376 | 10,161 |
| Legacy 普通 | 9,823 | 376 | 376 | 9,822 |
| Legacy 任务 | 4,873 | 329 | 283 | 4,664 |
| Legacy 警戒 | 602 | 149 | 144 | 598 |

1. [虚空敌人](https://ddon-hub.com/#/s/revival/enemies?variant=normal&stage=4697)和[虚空掉落](https://ddon-hub.com/#/s/revival/materials?variant=normal&stage=4697&kind=drop)先筛选 [Revival 普通表](https://live.ddon.org/datas/EnemySpawn.json)的舞台 4697，再统计等级、来源和最高概率。617 个刷点均可投影，137 种敌人，42 张引用表，38 种掉落物。11 条无表记录留在敌人页。即使手工加入外部物品 ID，空来源也不能挤入限定列表。
2. 频道差异用每个舞台的敌人编号、等级、掉落物品编号、最小量、最大量、概率和重复次数比较，不以表号判断。该比较不涉及经验、采集、商店、具体位置或实服准入条件。[自定义](https://live.ddon.org/datas/EnemySpawnCustom.json)有 172 处不同，63 处相同。例 591 的表 24 中物品 11408 在普通为 50%，自定义为 70%。Rising 第 4 频道与普通共有 260 处，其中 235 处不同、25 处相同，另有 9 处普通没有。524 与 526 的表号变化而内容相同。621 的表 341 同号但数量、概率和重复条目有变化。重复项合并显示并标记，不叠加概率。[Boss Rush](https://live.ddon.org/datas/EnemySpawnBR.json)保留 11 处，包括低等级记录 1 和 461。
3. 按[地图资源版本](https://github.com/edelarrow/ddo-map-viewer-normal-channels/tree/041f692247981fa3af67598831eaf65edda56c8f/resources/enemyPositions)核对 309 份坐标文件。22 行缺组内位置，另有 213 行缺 Legacy 直传坐标。保留原图鉴记录，不借其他地点或表号补点。[同步核验](../scripts/lib/position-coverage.mjs)只在同一文件版本和相同所需键集合下复用结果。缓存保存缺失键，重新按各频道当前行序下发缺失索引。取数失败不标记整张地图无点。
4. [Legacy 地图脚本](https://legacyddon.com/map/map.js)对普通表的 DropChance 乘 100 展示，任务、警戒的 Rate 为百分数。普通表 81、82、297 中各有一个原值 2，按比例超出界面上限，不能显示成 2%。界面归一后最高为 100%，不代表实测概率。

运行 `npm run build` 和 `npm run check`。另可用 `node --test test/channel-guides.test.mjs test/position-coverage.test.mjs` 检查频道、作用范围、同号异表、改号同表、失效坐标及缓存更新。以上验证使用公开配置和 Node 页面模拟，不包含游戏内试刷。

## 关键属性与推导

1. **缓存的状态边界**。设 `K=(meta,pack,…,server,variant)`，所用分量逐项严格相等且长度相同才命中。空表满足键互异和容量上限。命中时只将该项移到首位，未命中才计算、插入并截尾，故每次操作后两条性质仍成立。构造失败在插入前抛出。清缓存后换新映射。前提为已解析快照不原地修改。查询、焦点、别名、默认选中行及配装草稿不在键或共享状态中。异步加载只允许原请求移除自己的失败记录。
2. **搜索排序**。对输入前缀 P，将包含查询的记录分为精确 ID 流 E 和其他流 R，分别保留前 k 项。下一记录只能追加到其中一流，其他流不变。归纳得 `take(k,E ++ R)` 等于先按精确命中稳定排序再截断。E 满 k 后后缀不再影响答案。穷举 7 个位置、每个位置未命中或两类命中、8 种上限，共 17,496 组。字形替换以 NFKC 后的 Unicode 码点作为单位，单次替换不会再次处理替换值。
3. **掉落来源**。唯一分组键保留物品、怪物、频道、舞台、等级、概率、最小量和最大量。重复同源只向集合重复插入同一表号，依据集合幂等律可跳过。不同组合禁止独立取最大量和最高率。装备指向首个可映射且概率最高的刷点，按输入顺序只在严格更大时替换，平手保留首项。
4. **地图顺序与高亮**。按记录顺序向舞台桶尾追加，归纳可知单桶等于同舞台的有序子序列。多舞台仍按原序过滤。无表与有编号空表的内容相同，但选点必须保留各自编号。对三服 3,101 个同级多组逐个检查，按表号求和与图鉴点数相等。331 组仅含 0，另 3 组同时含 0 和真实空表。时间检查遍历全天每个起点和 7 种跨度，与逐分钟枚举比对。
5. **配装状态**。复用目录，但每次计算使用本套槽位。IR 分母固定为 8，只含左侧八件。首饰固有效果和附加词条重复时，展示原始槽位的操作按钮且效果只计一次。检查 4,980 件装备的孔位、61 件固有首饰、10 项徽章属性，以及旧版、压缩版、空位和零值往返。
6. **本地数据**。七个源包满足 `decode(encode(bytes)) = bytes`，原始输入经 JSON 校验，编码与解码共用 32 MiB 上限。准备每个临时文件和备份后才换入新文件。替换第 i 个文件失败时，对已替换前缀逆序恢复。回滚自身失败时保留临时目录并报告路径。没有跨进程事务，断电、磁盘故障或同时运行两次同步不在证明范围内。发布文件仍按 15 MiB 上限校验。

## 可重现反例

- Revival 普通频道物品 7790，表 94 提供 80% ×1–20，99 提供 70% ×1–70。合成 80% ×1–70 会产生原表里没有的结果。
- Revival 舞台 448 的 `0x010612` Lv80 无表组曾把五个点都点亮。传 `dropTable=0` 后仅高亮两个。普通与自定义舞台 1 的 `0x018000` Lv1 还要同时保留空表 63。旧的省略表号链接继续显示全部组。
- 纵坐标 `-20.000000000000004` 经高 1024 的坐标翻转再还原会舍入到边界。应先对原始像素判界。
- 首饰 18599 自带能力 461，旧档又保存同一能力时原界面隐藏后者并占槽。现在可以删除或更换隐藏项，存档和分享格式不变。

## 历史修复索引

| 提交 | 可执行约束 | 证据入口 |
|---|---|---|
| f94e5ea | 精确掉落组合、纹章效果、500 套方案可分页访问 | material-drops、crest-effects、builder-gallery |
| 25909b9、cf8c89c | 入口 ID 有来源，拼图分段逆算可回投 | map-coordinates |
| 6f7939e、7c317e3 | 同版本取双频道，归档缺项才回退，保留原路径 | sync-sources |
| 1c61338 | 备注存储失败、同名行与过期编辑均不覆盖旧值 | skills-regressions |
| 81cdfe7、3e5a69c | 全组可达，选点不跨表、舞台和频道 | map-spots、map-filter-properties、item-sources |
| 2e4111b、7d4d309 | 计数隔离、在线总数校验、服务器隔离 | worker-gallery、worker-metrics、status、routes-and-data |
| 848891b | 职业和槽位约束武器分类 | build/web-check.js |
| f4fc86b | 同源公告和活动时间、失败快照保留 | news |
| 709085f、d15ddc9、612de65 | 徽章、双技能栏、八槽 IR、零孔强化与首饰 | builder-model、builder-pickers、builder-saves |
| e00da76 | 详情行不影响锚点序号，滚动容器和页面分别测试 | catalogue-state |
| d402f35、b863c50 | 槽位顺序、地图切换、禁用陈旧缓存 | builder-model、routes-and-data、构建头文件校验。布局和浏览器缓存仍需真机 |

表中短名指 `test/<短名>.test.mjs`。检查对象是这些提交中的具体属性，视觉布局、上游随时间变化、浏览器绘制与线上并发不由 Node 模拟器保证。

## 离线复现

```powershell
npm run build
npm run check
node --test --test-isolation=none 'test/*.test.mjs'
node --expose-gc bench/catalogues.mjs . 9
node bench/catalogues.mjs . --matrix
```

最后两条可将 `.` 换为同数据基线的根目录。基准先在内存载入分包，记录首次视图计算及随后九次的中位数。摘要覆盖输出 HTML、文本、可见状态和链接。模拟请求只读本地文件，不计真实下载、浏览器布局和绘制。快照对照中，307 项有 305 项完全相同，另两项均只多了修正无表高亮的 `dropTable=0`。

本次用 Node 26.14.0 交替运行基线与新版本各三轮，取各场景中位数。18 个场景的摘要全部一致。首轮各场景用时之和由 2,306.56 ms 降至 1,034.52 ms（2.23 倍），重复访问中位耗时之和由 2,018.78 ms 降至 42.71 ms（47.26 倍）。单场景重复计算为 17.24 至 223.60 倍。相同机器上还存在进程调度、JIT 和垃圾回收波动，测试不以倍数作通过门槛。
