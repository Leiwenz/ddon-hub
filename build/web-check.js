'use strict'

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { readSnapshot } = require('./snapshots.js')

const root = path.join(__dirname, '..')
const site = path.join(root, 'dist', 'site')
const limit = 15 * 1024 * 1024
const serverKeys = ['revival', 'rising', 'legacy']
const expectedVariants = { rising: 2, legacy: 3 }
const pngSignature = '89504e470d0a1a0a'
const machinePath = /[A-Z]:[\\/]+(?:Users|gemini|codex)[\\/]+|\.dsh[\\/]+plugins/i

function readFile(name) {
  const file = path.join(site, name)
  assert(fs.existsSync(file), `Missing ${name}. Run npm run build first.`)
  const content = fs.readFileSync(file)
  assert(content.length > 0 && content.length < limit, `Invalid size for ${name}: ${content.length}`)
  return content
}

function readData(name) {
  return JSON.parse(readFile(`data/${name}.json`).toString('utf8'))
}

function checkStaticSizes(dir = site) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      checkStaticSizes(file)
    } else {
      const { size } = fs.statSync(file)
      assert(size > 0 && size < limit, `Invalid static size for ${path.relative(site, file)}: ${size}`)
      if (/\.(?:json|js|html|css|txt)$/.test(file) || entry.name === '_headers') {
        assert(!machinePath.test(fs.readFileSync(file, 'utf8')), `Machine path leaked in ${path.relative(site, file)}`)
      }
    }
  }
}

function count(obj) {
  return Object.keys(obj || {}).length
}

function checkSyntax(file) {
  const fd = fs.openSync(file, 'r')
  try {
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      stdio: [fd, 'inherit', 'inherit'],
    })
  } finally {
    fs.closeSync(fd)
  }
}

function checkServers(meta, packs) {
  assert.deepEqual(Object.keys(meta.servers), serverKeys, 'Server order')
  assert(Object.hasOwn(meta.servers, meta.defaultServer), 'Default server is missing')
  for (const name of ['monsters', 'stages', 'itemNames', 'links', 'news']) {
    assert(count(meta[name]) > 0, `Missing meta.${name}`)
  }

  for (const key of serverKeys) {
    const info = meta.servers[key]
    const { server, itemSources, mapSpawns, mapGather } = packs[key]
    assert.deepEqual(Object.keys(info).sort(),
      ['declaredIn', 'defaultVariant', 'label', 'source', 'stats', 'variants'])
    assert(info.stats.monsters >= 100 && info.stats.spots >= 1000, `Data too small for ${key}`)
    if (key === 'revival') {
      assert(count(info.variants) >= 1 && Object.hasOwn(info.variants, 'normal'), 'Revival must keep normal variant')
    } else {
      assert.equal(count(info.variants), expectedVariants[key], `Variant count for ${key}`)
    }
    assert(Object.hasOwn(info.variants, info.defaultVariant), `Default variant is missing for ${key}`)
    assert.deepEqual(Object.keys(server.variants), Object.keys(info.variants))
    assert.deepEqual(Object.keys(mapSpawns), Object.keys(info.variants))
    assert(server.spots?.length > 0 && count(server.drops) > 0, `Missing root spots/drops for ${key}`)
    for (const [variant, summary] of Object.entries(info.variants)) {
      assert.deepEqual(Object.keys(summary).sort(), ['label', 'slug', 'source', 'stats'])
      const full = server.variants[variant]
      assert(Array.isArray(full.spots) && full.spots.length > 0 &&
        full.drops && !Array.isArray(full.drops) && typeof full.drops === 'object',
      `Missing spots/drops for ${key}:${variant}`)
      assert(mapSpawns[variant]?.spawns?.length > 0, `Missing map spawns for ${key}:${variant}`)
    }

    assert(count(itemSources.items) > 1000, `Missing items for ${key}`)
    for (const kind of ['drop', 'gather', 'shop', 'exchange']) {
      assert(itemSources.stats[kind] > 100, `Too few ${kind} sources for ${key}`)
    }
    const knownFeeds = key === 'rising' ? ['normal', 'channel4'] :
      ['normal', 'br', 'custom'].filter(v => Object.hasOwn(info.variants, v))
    const requiredGather = key === 'legacy' ? [mapGather] : knownFeeds.map(variant => mapGather?.[variant])
    assert(requiredGather.every((stages) => count(stages) > 0), `Missing map gather for ${key}`)
    if (key !== 'legacy') {
      const shops = new Set(Object.values(itemSources.items).flatMap(rows =>
        rows.flatMap(row => row.k === 'shop' ? row.v || [] : [])))
      for (const variant of knownFeeds) assert(shops.has(variant), `Missing shop feed for ${key}:${variant}`)
    }

    // Verify per-variant drop isolation, normalized drop chances (0..1), and declared variant order.
    const variantOrder = Object.keys(info.variants)
    const variantRank = new Map(variantOrder.map((vk, idx) => [vk, idx]))
    const dropTruth = new Set()
    for (const [vk, vd] of Object.entries(server.variants)) {
      const itemsByTable = new Map()
      for (const [tid, tbl] of Object.entries(vd.drops)) {
        const set = new Set()
        for (const it of tbl.items || []) {
          const rate = Number(it[3])
          assert(Number.isFinite(rate) && rate >= 0 && rate <= 1, `Unnormalized drop rate in ${key}:${vk} table ${tid}: ${it[3]}`)
          set.add(String(it[0]))
        }
        itemsByTable.set(String(tid), set)
      }
      for (const sp of vd.spots) {
        const mid = sp[0]
        for (const tid of sp[6] || []) {
          for (const iid of itemsByTable.get(String(tid)) || []) {
            dropTruth.add(`${vk}|${iid}|${mid}`)
          }
        }
      }
    }
    for (const [iid, entries] of Object.entries(itemSources.items)) {
      for (const entry of entries) {
        if (Array.isArray(entry.v) && entry.v.length > 1) {
          for (let i = 1; i < entry.v.length; i++) {
            assert((variantRank.get(entry.v[i - 1]) ?? 99) < (variantRank.get(entry.v[i]) ?? 99),
              `Out-of-order variants for ${key} item ${iid}: ${entry.v.join(',')}`)
          }
        }
        if (entry.k === 'drop') {
          assert(Number.isFinite(entry.c) && entry.c >= 0 && entry.c <= 1,
            `Unnormalized itemSources drop rate for ${key} item ${iid}: ${entry.c}`)
          assert(Array.isArray(entry.v) && entry.v.length === 1,
            `Drop entry must stay isolated per variant for ${key} item ${iid}`)
          assert(dropTruth.has(`${entry.v[0]}|${iid}|${entry.m}`),
            `Ghost drop entry for ${key}:${entry.v[0]} item ${iid} monster ${entry.m}`)
        }
      }
    }
    console.log(`  ok  ${key}: ${info.stats.monsters} monsters, ${info.stats.spots} spots, ${count(info.variants)} variants, ${count(itemSources.items)} items`)
  }

  assert.deepEqual(Object.keys(meta.servers.legacy.variants).sort(), ['caution', 'normal', 'quest'])
  assert.equal(meta.servers.revival.variants.collab, undefined, 'Retired Revival collab channel must stay removed')
  assert(packs.revival.itemSources.items['25791']?.length > 0, 'Missing Void Crystal (25791) sources in Revival')
  const rising = meta.servers.rising
  assert(rising.source.includes('Normal%20Channels/EnemySpawn.json'))
  for (const { source } of [rising, ...Object.values(rising.variants)]) {
    assert((source.match(/Normal%20Channels/gi) || []).length <= 1, 'Duplicated Rising channel in URL')
  }
  assert.equal(new URL(meta.servers.legacy.source).hostname, 'legacyddon.com')
  assert.equal(new URL(meta.servers.legacy.source).pathname, '/api/enemyspawn')
  const prices = Object.fromEntries(serverKeys.map((key) => [
    key, packs[key].itemSources.items['34']?.find((row) => row.k === 'shop' && row.id === 42)?.p,
  ]))
  assert(Object.values(prices).every(Number.isFinite), 'Missing item 34 shop #42 price')
  assert.notEqual(prices.rising, prices.legacy, 'Rising and Legacy shop #42 prices must differ')
  console.log(`  ok  source URLs and item 34 shop #42: Revival=${prices.revival}, Rising=${prices.rising}, Legacy=${prices.legacy}`)
}

function checkMap(mapMeta) {
  const { blocks, stageToBlock, gatherPoints, connections } = mapMeta
  assert(count(blocks) >= 500 && count(stageToBlock) >= 400 && count(gatherPoints) >= 250, 'Map metadata incomplete')
  const { coords } = require('../src/servers/coords.json')
  assert(count(coords) >= 220, 'Coordinate snapshot incomplete')

  // Project each entrance using its parent map, then check the linked dungeon map.
  const benchmarks = [
    ['92', '死王の迷宮', 'field000_m00', [383, 154]],
    ['502', 'いつわりの遺構', 'field005_m00', [268, 751]],
    ['425', '藤棚の枯井戸', 'field004_m00', [186, 398]],
    ['516', '王家の隠れ道', 'field005_m00', [241, 729]],
    ['511', 'ピレモス旅人宿', 'field005_m00', [357, 875]],
  ]
  for (const [sid, name, parent, expected] of benchmarks) {
    const entrance = connections[parent]?.find((row) => String(row[4]) === sid && row[3] === name)
    assert(entrance, `Missing entrance for ${name}`)
    const [wx, wz, target] = entrance
    const { block, stageKey } = stageToBlock[sid]
    assert.equal(block, target, `Wrong target block for ${name}`)
    assert.equal(String(blocks[block]?.stage_ids[stageKey]), sid, `Wrong stage mapping for ${name}`)
    const { center_x, center_y, scale, scale_z } = blocks[parent]
    const px = center_x + wx * scale
    const py = center_y + wz * (scale_z || scale)
    assert.deepEqual([Math.floor(px / 10), Math.floor(py / 10)], expected, `Map projection for ${name}`)
    assert.deepEqual(coords[sid], expected, `Coordinate snapshot for ${name}`)
  }
  const pdBlocks = Object.values(blocks).filter((b) => Array.isArray(b.pd_pieces) && b.pd_pieces.length > 0)
  assert(pdBlocks.length >= 200, `Missing pd_pieces projection data: ${pdBlocks.length}`)
  for (const bid of ['st0507', 'st0804', 'st0807']) {
    assert(blocks[bid]?.pd_pieces?.length > 0, `Missing pd_pieces for procedural dungeon ${bid}`)
  }
  assert.equal(stageToBlock['4697']?.block, 'field000_void', 'Missing Void Lestania (#4697) map mapping')
  assert.equal(blocks.field000_void?.serverOnly, 'revival', 'Void Lestania must stay isolated to Revival')
  console.log(`  ok  map: ${count(blocks)} blocks (${pdBlocks.length} pd_pieces dungeons), ${count(stageToBlock)} stages, ${count(gatherPoints)} gather stages, ${count(coords)} coords`)
  console.log(`  ok  entrance grid benchmarks: ${benchmarks.map(([sid, , , xy]) => `${sid}=[${xy}]`).join(', ')}`)
}

function checkLocalization(meta, equipment, skills, quests, mapMeta) {
  const dict = require('../data/zh-dict.json')
  const types = ['enemy', 'spot', 'stage', 'item', 'npc', 'skill']
  assert(types.every((type) => count(dict[type]) >= 350), 'Missing online glossary dictionaries')
  assert(dict.sources?.glossary.endsWith('/glossary.md'), 'Missing glossary provenance')
  assert.deepEqual(meta.terms, dict.terms, 'Stale glossary in index')
  assert.deepEqual(equipment.jobLabels, dict.terms.jobs, 'Equipment glossary jobs')
  assert.deepEqual(Object.fromEntries(skills.jobs.map(({ key, zh }) => [key, zh])), dict.terms.jobs, 'Skill glossary jobs')
  const { system, jobs } = dict.terms
  for (const [text, expected] of [[jobs.fighter, '战士'], [jobs.spirit_lancer, '灵枪手'],
    [system.bloodOrb, '血珠'], [system.bitterblack, '黑咒迷宫'], [system.transmog, '外观幻化']]) {
    const folded = Array.from(text, (char) => meta.charMap[char] || char).join('')
    assert.equal(folded, expected, `Simplified lookup for ${text}`)
  }
  assert.equal(dict.spot['ボルド鉱山'], `${system.volden}礦山`)
  assert.equal(dict.stage['英霊眠りし道'], system.epitaphRoad)
  assert.equal(quests.areaLabels.MysreeForest, system.mysree)
  const continents = new Set(mapMeta.continentTree.map(({ continent }) => continent))
  assert(continents.has(system.bitterblack) && continents.has('芬達姆') && continents.has('阿卡謝蘭'),
    'Map continents must align with workbench names')
  assert(!continents.has('芬迪姆') && !continents.has('阿克塞爾隆德'),
    'Legacy unaligned continent names leaked into mapMeta')
  const allSkillZh = new Set(skills.jobs.flatMap((job) => job.summaryRows.map((row) => row.zh)))
  for (const expectedSkill of ['連擊', '強連擊', '觸裂魔矢', '煉成·環爆', '煉成·遁走']) {
    assert(allSkillZh.has(expectedSkill), `Skill table missing workbench-aligned name: ${expectedSkill}`)
  }
  const formal = { 200: system.temple, 201: '謁見之庁', 202: '工房', 203: '港洞', 307: '民宅' }
  for (const [number, name] of Object.entries(formal)) {
    const [stage, mapping] = Object.entries(mapMeta.stageToBlock).find(([, { stageNo }]) => stageNo === number) || []
    assert.equal(meta.stages[stage]?.zh, name, `Formal location name for stage number ${number}`)
    assert.equal(mapMeta.blocks[mapping?.block]?.name_zh, name, `Formal block name for stage number ${number}`)
  }
  const store = readFile('js/store.js').toString('utf8')
  for (const [key, label] of [[1, '金幣'], [2, 'R點 (RP)'], [3, '血珠 (BO)'], [9, '高階血珠 (HO)'], [15, '銀龍印'], [16, '紅龍印']]) {
    assert(store.includes(`${key}: "${label}"`), `Wallet #${key} glossary label`)
  }
  console.log(`  ok  GitHub lexicon: ${types.map((key) => `${key}=${count(dict[key])}`).join(', ')}, glossary jobs, wallets and simplified search`)
}

function checkCatalogues(meta, equipment, quests, craft, mapMeta, legacyQuestPack) {
  const jobs = ['fighter', 'warrior', 'hunter', 'priest', 'shield_sage', 'sorcerer', 'seeker',
    'element_archer', 'alchemist', 'spirit_lancer', 'high_scepter']
  assert.deepEqual(Object.keys(equipment.jobLabels).sort(), jobs.sort(), 'Equipment job labels')
  assert.deepEqual([...equipment.jobIcons].sort(), jobs.map((key) => key.replace(/_/g, '')).sort(), 'Job icon coverage')
  assert(Object.values(equipment.jobLabels).every((label) => /[\p{Script=Han}]/u.test(label)), 'Missing Chinese job labels')
  assert(equipment.source.reference.includes('pacampbell/ddon-reference') && equipment.capturedAt, 'Missing equipment provenance')
  const groups = new Set()
  const tiers = new Set()
  let weapons = 0
  let armors = 0
  let icons = 0
  let eaMagicBow = 0
  let sageGreatshield = 0
  let sageRod = 0
  const WEAPON_CAT_BY_JOB_SLOT = {
    'fighter:main': 'sword',
    'fighter:sub': 'shield',
    'seeker:main': 'dagger',
    'hunter:main': 'bow',
    'priest:main': 'staff',
    'shield_sage:main': 'greatshield',
    'shield_sage:sub': 'rod',
    'sorcerer:main': 'archistaff',
    'warrior:main': 'greatsword',
    'element_archer:main': 'magic_bow',
    'alchemist:main': 'gauntlet',
    'spirit_lancer:main': 'lance',
    'high_scepter:main': 'magic_sword',
  }
  for (const item of equipment.items) {
    assert(/^[1-9]\d*$/.test(item.id) && !groups.has(item.id), `Invalid equipment group ${item.id}`)
    groups.add(item.id)
    if (item.kind === 'weapon') {
      weapons++
      assert(['main', 'sub'].includes(item.slot), `Invalid weapon slot for ${item.id}`)
      if (item.jobs?.length === 1) {
        const expectedCat = WEAPON_CAT_BY_JOB_SLOT[`${item.jobs[0]}:${item.slot}`]
        assert(expectedCat, `Unmapped weapon job:slot ${item.jobs[0]}:${item.slot} for ${item.id}`)
        assert.equal(item.cat, expectedCat, `Wrong weapon category for ${item.id} (${item.jobs[0]}:${item.slot}): got ${item.cat}, expected ${expectedCat}`)
        if (item.jobs[0] === 'element_archer' && item.cat === 'magic_bow') eaMagicBow++
        if (item.jobs[0] === 'shield_sage' && item.slot === 'main' && item.cat === 'greatshield') sageGreatshield++
        if (item.jobs[0] === 'shield_sage' && item.slot === 'sub' && item.cat === 'rod') sageRod++
      }
    } else {
      assert(item.kind === 'armor', `Invalid equipment kind for ${item.id}`)
      armors++
    }
    assert(equipment.slotLabels[item.slot] && equipment.catLabels[item.cat] && item.nameEn, `Missing labels for ${item.id}`)
    assert(Array.isArray(item.jobs) && item.jobs.length && new Set(item.jobs).size === item.jobs.length &&
      item.jobs.every((job) => Object.hasOwn(equipment.jobLabels, job)), `Invalid jobs for ${item.id}`)
    assert(Array.isArray(item.tiers) && item.tiers.length && item.tiers.length <= 5, `Missing or duplicate tiers for ${item.id}`)
    if (item.iconId != null) {
      assert(Number.isSafeInteger(item.iconId) && item.iconId > 0 && item.iconId < 1000000 &&
        item.icon?.[0] === item.iconId, `Invalid icon ID for ${item.id}`)
      icons++
    }
    let previous = -1
    for (const tier of item.tiers) {
      assert(/^[1-9]\d*$/.test(tier.id) && !tiers.has(tier.id), `Duplicate or invalid item ID ${tier.id}`)
      tiers.add(tier.id)
      assert.equal(craft.starBase[tier.id] || tier.id, item.id, `Wrong tier group for ${tier.id}`)
      assert(Number.isInteger(tier.q) && tier.q > previous && tier.q <= 4, `Invalid star order for ${item.id}`)
      previous = tier.q
      assert(['ir', 'atk', 'matk', 'def', 'mdef', 'w'].every((key) => Number.isFinite(tier[key])),
        `Invalid stats for ${tier.id}`)
      assert(['lv', 'crest'].every((key) => tier[key] === null || Number.isFinite(tier[key])), `Invalid tier fields for ${tier.id}`)
      assert(Array.isArray(tier.params) && tier.params.every(([key, value]) =>
        Object.hasOwn(equipment.paramLabels, key) && (Number.isFinite(value) || (Array.isArray(value) && value.every(Number.isFinite)))),
      `Invalid parameters for ${tier.id}`)
    }
  }
  assert(weapons >= 1000 && armors >= 1500, 'Equipment catalogue incomplete')
  const dragonBow = equipment.items.find((item) => item.id === '10366')
  assert(dragonBow && dragonBow.cat === 'magic_bow' && dragonBow.slot === 'main' && dragonBow.jobs.includes('element_archer'),
    'Benchmark weapon 10366 (龍之魔弓) must be element_archer main magic_bow')
  assert(eaMagicBow >= 150 && sageGreatshield >= 100 && sageRod >= 100,
    `Weapon category benchmark count failed: eaMagicBow=${eaMagicBow}, sageGreatshield=${sageGreatshield}, sageRod=${sageRod}`)
  assert(icons >= equipment.items.length * 0.95 && equipment.source.icons, 'Equipment large icon coverage below 95%')
  assert(equipment.items.some((item) => item.tiers.length === 5), 'Missing complete equipment growth chains')
  assert(quests.capturedAt && quests.source.includes('pacampbell/ddon-reference'), 'Missing quest provenance')
  const types = { main: 0, world: 0, personal: 0 }
  const questKeys = new Set()
  let variants = 0
  let rewards = 0
  let localizedNpcs = 0
  let linkedQuests = 0
  const chinese = { nameZh: 0, descZh: 0, stepsZh: 0 }
  const hasHan = (value) => /\p{Script=Han}/u.test(value)
  const normalizeArea = (value) => value?.replace('Plataeu', 'Plateau').replace('BloodbaneIsland', 'BloodbaneIsle')
  const spawnCounts = new Map()
  for (const [, stage, , , , , , , questId, area] of legacyQuestPack.spawns) {
    const key = `${questId}/${normalizeArea(area)}/${stage}`
    spawnCounts.set(key, (spawnCounts.get(key) || 0) + 1)
  }
  for (const quest of quests.quests) {
    assert(Object.hasOwn(types, quest.type) && quests.typeLabels[quest.type], `Unknown quest type for ${quest.id}`)
    const key = `${quest.type}/${quest.group}/${quest.id}`
    assert(/^[1-9]\d*$/.test(quest.id) && !questKeys.has(key) && quest.name &&
      quests.groupLabels[quest.group] === quest.groupLabel && quest.groupLabel, `Invalid quest ${key}`)
    questKeys.add(key)
    types[quest.type]++
    assert(typeof quest.nameZh === 'string' && typeof quest.descZh === 'string' &&
      Array.isArray(quest.stepsZh) && quest.stepsZh.every((step) => typeof step === 'string'), `Invalid localized fields for ${key}`)
    if (hasHan(quest.nameZh)) chinese.nameZh++
    if (hasHan(quest.descZh)) chinese.descZh++
    if (quest.stepsZh.some(hasHan)) chinese.stepsZh++
    assert(Array.isArray(quest.legacyQuestSpawns), `Missing Legacy quest spawn list for ${key}`)
    if (quest.legacyQuestSpawns.length) linkedQuests++
    for (const [stage, total] of quest.legacyQuestSpawns) {
      assert(quest.type === 'world' && mapMeta.stageToBlock[stage] &&
        spawnCounts.get(`${quest.id}/${normalizeArea(quest.area)}/${stage}`) === total, `Invalid Legacy map association for ${key}`)
    }
    assert(quest.npc && ['id', 'name', 'zh', 'stageId', 'stageName'].every((field) => Object.hasOwn(quest.npc, field)),
      `Invalid NPC for ${key}`)
    if (quest.npc.zh) localizedNpcs++
    assert(Array.isArray(quest.variants) && quest.variants.length, `Missing variants for ${key}`)
    for (const variant of quest.variants) {
      variants++
      assert(['lv', 'minIr', 'xp', 'gold', 'rift', 'ap', 'jp', 'pp'].every((field) => Number.isFinite(variant[field])) &&
        typeof variant.bounty === 'boolean' && Array.isArray(variant.rewards), `Invalid variant for ${key}`)
      for (const reward of variant.rewards) {
        assert(reward.type && Array.isArray(reward.pools), `Invalid reward for ${key}`)
        for (const pool of reward.pools) {
          assert(Array.isArray(pool), `Invalid reward pool for ${key}`)
          for (const { id, name, amount } of pool) {
            assert((id === null || /^[1-9]\d*$/.test(id)) && typeof name === 'string' &&
              (amount === null || Number.isFinite(amount)), `Invalid reward item for ${key}`)
            rewards++
          }
        }
      }
    }
  }
  assert(quests.quests.length >= 400 && Object.values(types).every((total) => total > 0) &&
    rewards > 0 && localizedNpcs > 0, 'Quest catalogue incomplete')
  assert(quests.quests.length >= 819 && Object.values(chinese).every((total) => total >= quests.quests.length * 0.95),
    'Quest localization or all-season coverage below threshold')
  const { revival, rising, legacy } = quests.serverData || {}
  assert(revival?.lightQuests?.length && rising?.worldFlags?.length && legacy?.boardQuests?.length && linkedQuests,
    'Missing native quest data or Legacy map links')
  assert(Array.isArray(revival.events) && Array.isArray(revival.customQuests) && revival.customQuests.length >= 10,
    'Missing Revival custom/seasonal quests')
  for (const id of ['60301058', '60399005', '60399006']) {
    assert(revival.customQuests.some((q) => q.id === id && q.titleZh), `Missing Revival custom quest ${id}`)
  }
  assert(!rising.customQuests && !legacy.customQuests, 'Revival custom quests must stay isolated to Revival')
  assert(revival.lightQuests.every((row) => row.board_id && row.areaZh && mapMeta.stageToBlock[row.stageId] &&
    (row.max_level === null || Number.isFinite(row.max_level)) && Number.isFinite(row.min_quests) &&
    Number.isFinite(row.max_quests) && row.min_quests <= row.max_quests && typeof row.allow_area_orders === 'boolean'),
  'Invalid Revival board configuration')
  assert(rising.worldFlags.every((row) => row.name && row.season && Number.isInteger(row.flagNo) &&
    Number.isInteger(row.questNo) && (!row.block || mapMeta.stageToBlock[row.stageId]?.block === row.block) &&
    (!row.chapter || quests.groupLabels[row.chapter]) &&
    (!row.questId || quests.quests.some((quest) => quest.id === row.questId && quest.group === row.questGroup))),
  'Invalid Rising flag')
  assert(legacy.capturedAt && legacy.boardQuests.every((row) => row.quest_name && row.target_name &&
    ['level', 'count', 'reward_xp', 'reward_g', 'reward_r', 'reward_ap'].every((key) => Number.isFinite(row[key]))),
  'Invalid Legacy board quest')
  const questBytes = readFile('data/quests.json').length
  assert(questBytes < 3.5 * 1024 * 1024 &&
    readSnapshot('quests.json').equals(readFile('data/quests.json')), 'Invalid quest snapshot size')
  assert.deepEqual(meta.phase2Counts, { weapons, armors, quests: quests.quests.length }, 'Phase 2 counts')
  console.log(`  ok  equipment: ${weapons} weapons, ${armors} armors, ${tiers.size} tiers, ${jobs.length} jobs`)
  console.log(`  ok  quests: ${quests.quests.length} (${types.main} main, ${types.world} world, ${types.personal} personal), ${variants} variants, ${rewards} reward entries, ${localizedNpcs} localized NPCs`)
  const coverage = (found, total) => `${found}/${total} (${(found / total * 100).toFixed(2)}%)`
  console.log(`  ok  equipment icons: ${coverage(icons, equipment.items.length)}, 11 job icons`)
  console.log(`  ok  quest Chinese: ${Object.entries(chinese).map(([key, n]) => `${key}=${coverage(n, quests.quests.length)}`).join(', ')}`)
  console.log(`  ok  native quests: Revival=${revival.lightQuests.length}, Rising=${rising.worldFlags.length}, Legacy=${legacy.boardQuests.length}, Legacy linked=${linkedQuests}; quests.json=${questBytes} bytes`)
}

function main() {
  checkStaticSizes()
  const html = readFile('index.html').toString('utf8')
  assert(html.includes('./styles.css') && html.includes('./js/app.js'), 'Missing stylesheet or module entry point')
  readFile('styles.css')
  const icon = fs.readFileSync(path.join(root, 'src', 'assets', 'app-256.png'))
  assert.equal(icon.subarray(0, 8).toString('hex'), pngSignature, 'Invalid source PNG')
  for (const name of ['favicon', 'crest']) {
    assert.deepEqual(readFile(`assets/${name}.png`), icon, `Stale ${name} PNG`)
  }
  assert(readFile('robots.txt').toString('utf8').includes('User-agent: *'), 'Missing robots.txt rules')
  assert(readFile('_headers').toString('utf8').includes('Referrer-Policy: no-referrer'), 'Missing Referrer-Policy')

  const jsDir = path.join(root, 'web', 'js')
  const modules = fs.readdirSync(jsDir).filter((name) => name.endsWith('.js')).sort()
  const builtModules = fs.readdirSync(path.join(site, 'js')).filter((name) => name.endsWith('.js')).sort()
  for (const name of ['app', 'home', 'store', 'status', 'hub', 'map-view', 'enemies-view', 'materials-view',
    'craft-view', 'skills-view', 'weapons-view', 'armors-view', 'quests-view', 'builder-view', 'builder-model',
    'builder-storage', 'builder-codec', 'builder-gallery', 'crest-effects', 'material-drops',
    'routes', 'ui', 'admin-view', 'news-feed', 'recipes', 'map-spots', 'map-projection']) {
    assert(modules.includes(name + '.js'), 'Missing frontend module: ' + name)
  }
  assert.deepEqual(builtModules, modules, 'Missing or stale frontend modules')
  for (const name of builtModules) {
    const file = `js/${name}`
    assert.deepEqual(readFile(file), fs.readFileSync(path.join(jsDir, name)), `Stale built module ${name}`)
    checkSyntax(path.join(site, file))
  }
  console.log(`  ok  static files, 2 PNGs and ${builtModules.length} browser ES modules`)

  const names = ['meta', ...serverKeys.map((key) => `server-${key}`), 'craft', 'map-meta', 'skills', 'equipment', 'quests', 'builder']
  const files = fs.readdirSync(path.join(site, 'data')).sort()
  assert.deepEqual(files, names.map((name) => `${name}.json`).sort(), 'Expected ten JSON packages')
  const packages = Object.fromEntries(names.map((name) => [name, readData(name)]))
  const { meta, craft, skills, equipment, quests, builder, 'map-meta': mapMeta } = packages
  const packs = Object.fromEntries(serverKeys.map((key) => [key, packages[`server-${key}`]]))
  console.log('  ok  10 JSON packages parse and all static files are smaller than 15 MiB')
  checkServers(meta, packs)
  assert(count(meta.charMap) > 100, 'Missing charMap entries')
  assert(craft.craft.length > 1000 && count(craft.starOf) > 5000, 'Craft data incomplete')
  assert(craft.legacyCraft.length >= 1000, 'Legacy craft data incomplete')
  assert(count(craft.categoryNames) === 28 && craft.categoryNames['1'] === '单手剑', 'Craft categories incomplete')
  assert(skills.jobs.length === 11 && skills.jobs.every((job) => job.summaryRows?.length > 0), 'Skill tables incomplete')
  console.log(`  ok  charMap=${count(meta.charMap)}, craft=${craft.craft.length}, legacyCraft=${craft.legacyCraft.length}, starOf=${count(craft.starOf)}, categories=${count(craft.categoryNames)}, jobs=${skills.jobs.length}`)
  checkMap(mapMeta)
  checkLocalization(meta, equipment, skills, quests, mapMeta)
  checkCatalogues(meta, equipment, quests, craft, mapMeta, packs.legacy.mapSpawns.quest)
  assert(Array.isArray(builder.crests) && builder.crests.length >= 400, `Incomplete builder crests: ${builder.crests?.length}`)
  const wCrests = builder.crests.filter((c) => c.slot !== 'armor').length
  const aCrests = builder.crests.filter((c) => c.slot === 'armor').length
  assert(wCrests >= 900 && aCrests >= 280, `Incomplete builder crests by slot: weapon=${wCrests}, armor=${aCrests}`)
  assert(Array.isArray(builder.abilities) && builder.abilities.length >= 350, `Incomplete builder abilities: ${builder.abilities?.length}`)
  assert(Object.keys(builder.customSkills || {}).length === 11 &&
    Object.values(builder.customSkills).every((list) => Array.isArray(list) && list.length >= 6),
    'Incomplete builder customSkills per job')
  console.log(`  ok  builder: ${builder.crests.length} crests (weapon=${wCrests}, armor=${aCrests}), ${builder.abilities.length} abilities (with Cost), 11 jobs customSkills`)

  const workerFile = path.join(root, 'worker', 'index.js')
  const worker = fs.readFileSync(workerFile, 'utf8')
  for (const route of ['/api/revival', '/api/legacy', '/api/rising', '/api/news', '/api/map-asset/', '/api/legacy-boardquests', '/api/build', '/api/gallery', '/api/metrics/ping', '/api/admin/stats']) {
    assert(worker.includes(route), `Worker is missing ${route}`)
  }
  for (const prefix of [String.raw`images\/icons\/`, String.raw`images\/icon-job_`]) {
    assert(worker.includes(prefix), `Worker asset allowlist is missing ${prefix}`)
  }
  const scriptsIn = dir => fs.readdirSync(path.join(root, dir))
    .filter(name => /\.m?js$/.test(name)).map(name => dir + '/' + name)
  const workers = scriptsIn('worker')
  for (const file of workers) checkSyntax(path.join(root, file))
  const scan = [
    'scripts/sync-data.mjs', ...scriptsIn('scripts/lib'), ...scriptsIn('build'), 'src/news-parser.mjs',
    ...workers, ...modules.map((name) => `web/js/${name}`),
  ]
  const coordinateOutput = /(?:\b[xy][ \t]*[:：]|\bXY\b|坐标|\b(?:coords?|toPx|toLatLng)\b|\.xy\b)/iu
  for (const file of scan) {
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    assert(!machinePath.test(code), `Machine path leaked in ${file}`)
    if (['web/js/enemies-view.js', 'web/js/materials-view.js'].includes(file)) {
      assert(!coordinateOutput.test(code), `Coordinate output in ${file}`)
    }
  }
  console.log(`  ok  Worker syntax, 10 routes and icon allowlist, no machine paths in ${scan.length} sources, no text XY output in enemies/materials`)
}

try {
  main()
} catch (error) {
  console.error('web-check failed:', error.message)
  process.exitCode = 1
}
