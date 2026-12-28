/**
 * Build step: generate the deployable Cloudflare Workers static site in `dist/site/`.
 *
 * Run with: node build/make-web.js
 */
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const { SNAPSHOT, LEGEND } = require('../src/data.js')
const { LINKS } = require('../src/links.js')
const manifest = require('../src/manifest.js')
const news = require('../src/news.js')

const ROOT = path.join(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'dist', 'site')
const { readSnapshot } = require('./snapshots.js')
const LIMIT = 15 * 1024 * 1024
const SERVERS = ['revival', 'rising', 'legacy']

const ROBOTS = `# 欢迎搜索引擎收录：本站只是把公开资料整合成一个便于查阅的界面。
User-agent: *
Allow: /

# 拒绝 AI 训练爬虫
User-agent: GPTBot
Disallow: /

User-agent: CCBot
Disallow: /

User-agent: Google-Extended
Disallow: /

User-agent: Bytespider
Disallow: /

User-agent: ClaudeBot
Disallow: /
`

const HEADERS = `/*
  Referrer-Policy: no-referrer

/js/*
  Cache-Control: no-cache

/data/*
  Cache-Control: no-cache

/styles.css
  Cache-Control: no-cache
`

function readJson(name) {
  return JSON.parse(readSnapshot(name))
}

function serverMeta({ label, declaredIn, source, defaultVariant, stats, variants }) {
  return {
    label, declaredIn, source, defaultVariant, stats: { ...stats },
    variants: Object.fromEntries(Object.entries(variants).map(([key, variant]) => {
      const { slug, label, source, stats } = variant
      return [key, { slug, label, source, stats }]
    })),
  }
}

function writeIcons() {
  const icon = fs.readFileSync(path.join(ROOT, 'src', 'assets', 'app-256.png'))
  if (icon.length <= 8 || icon.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Invalid site icon: src/assets/app-256.png')
  }
  for (const name of ['favicon.png', 'crest.png']) {
    fs.writeFileSync(path.join(OUT_DIR, 'assets', name), icon)
  }
}

function printFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      printFiles(file)
      continue
    }
    const size = fs.statSync(file).size
    const name = path.relative(OUT_DIR, file).split(path.sep).join('/')
    if (size >= LIMIT) throw new Error(`${name} exceeds the file size limit: ${size} bytes`)
    console.log(`  ${name}  ${(size / 1024).toFixed(3)} KB (${size} bytes)`)
  }
}

async function main() {
  const { CRAFT_WEAPON_MAP, recipeIndex } = await import('../web/js/recipes.js')
  const { itemDisplay, monsterDisplayName, equipmentDisplay, stageDisplayName } = await import('../web/js/store.js')
  const { equipmentCategory, questEntryId, mapEntryId, recipeEntryId, gradeEntryId } = await import('../web/js/entry-keys.js')
  const { skillEntryId } = await import('../web/js/skills-view.js')
  const index = readJson('index.json')
  const sources = readJson('item-sources.json')
  const mapSpawns = readJson('map-spawns.json')
  const shared = new Map(['map-meta.json', 'craft.json', 'equipment.json', 'quests.json', 'builder.json']
    .map(name => [name, readSnapshot(name)]))
  // Validate even byte-for-byte transfers before replacing a known good site.
  const mapMeta = JSON.parse(shared.get('map-meta.json'))
  const craft = JSON.parse(shared.get('craft.json'))
  JSON.parse(shared.get('builder.json'))
  const { items } = JSON.parse(shared.get('equipment.json'))
  const { quests, serverData } = JSON.parse(shared.get('quests.json'))
  const weapons = items.filter((item) => item.kind === 'weapon').length
  const gearIds = new Set(items.flatMap(item => [item.id, ...item.tiers.map(tier => tier.id)]))
  if (sources.schemaVersion !== 2) throw new Error('Expected per-server item source schema v2')

  const { capturedAt, defaultServer, charMap, terms, monsters, stages, itemNames } = index
  const meta = {
    capturedAt, skillsCapturedAt: manifest.capturedAt, defaultServer, charMap, terms, monsters, stages, itemNames,
    links: LINKS, news,
    phase2Counts: { weapons, armors: items.length - weapons, quests: quests.length },
    servers: Object.fromEntries(SERVERS.map((key) => [key, serverMeta(index.servers[key])])),
  }
  const materialIds = new Set([...Object.keys(itemNames), ...Object.keys(craft.starBase)])
  const labels = {
    enemies: {}, materials: {}, skills: {}, legacyMaterials: {}, weapons: {}, armors: {}, accessories: {},
    quests: {}, craft: {}, gradeup: {}, map: {}, serverOnly: {},
  }
  // Server.stats describes the default feed. Home and the module cards lead
  // to the combined catalogues, so count the same records those views use.
  for (const key of SERVERS) {
    const monsters = new Set(), locations = new Set()
    let spawns = 0
    for (const feed of Object.values(index.servers[key].variants)) {
      spawns += feed.spots.length
      for (const [mid, stage] of feed.spots) {
        monsters.add(mid)
        const block = mapMeta.blocks[mapMeta.stageToBlock[stage]?.block]
        if (block && (!block.serverOnly || block.serverOnly === key)) locations.add(stage)
      }
    }
    const gear = items.filter(item => key === 'legacy' || !item.legacyOnly)
    const { rows, products, gradeTargets } = recipeIndex(craft, key)
    const extra = new Set(rows.filter(r => key === 'revival' && CRAFT_WEAPON_MAP[r.c] && !gearIds.has(r.id)).map(r => r.id))
    for (const id of extra) {
      labels.weapons[id] = itemDisplay(meta, craft, id).label
      labels.serverOnly['weapons/' + id] = 'revival'
    }
    const materials = new Set([...Object.keys(sources.servers[key].items), ...products.keys(), ...gradeTargets.keys()])
    for (const id of materials) materialIds.add(id)
    meta.servers[key].stats.catalogue = {
      monsters: monsters.size, locations: locations.size, spots: spawns, items: materials.size,
      weapons: gear.filter(item => item.kind === 'weapon').length + extra.size,
      armors: gear.filter(item => item.kind === 'armor').length,
    }
  }
  const dataDir = path.join(OUT_DIR, 'data')
  const writeJson = (name, value) => fs.writeFileSync(path.join(dataDir, name), JSON.stringify(value))

  // Keep the recursive removal inside the project even if dist is a junction.
  const distDir = path.dirname(OUT_DIR)
  fs.mkdirSync(distDir, { recursive: true })
  const expectedDist = path.join(fs.realpathSync(ROOT), 'dist')
  if (fs.realpathSync(distDir) !== expectedDist ||
      (fs.existsSync(OUT_DIR) && fs.realpathSync(OUT_DIR) !== path.join(expectedDist, 'site'))) {
    throw new Error('Build output must resolve inside the project dist directory')
  }
  fs.rmSync(OUT_DIR, { recursive: true, force: true })
  fs.cpSync(path.join(ROOT, 'web'), OUT_DIR, {
    recursive: true,
    filter: (file) => path.basename(file) !== 'package.json',
  })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(path.join(OUT_DIR, 'assets'), { recursive: true })
  writeIcons()

  // Keep the large item/monster dictionaries off the homepage. Escape '<'
  // so a news headline cannot terminate the inert JSON script element.
  const home = {
    capturedAt, skillsCapturedAt: meta.skillsCapturedAt, servers: meta.servers,
    links: meta.links, news, terms: { jobs: terms.jobs },
  }
  const htmlPath = path.join(OUT_DIR, 'index.html')
  const html = fs.readFileSync(htmlPath, 'utf8')
  const anchor = '<script type="application/json" id="home-data">'
  if (!html.includes(anchor + '</script>')) throw new Error('Missing home-data placeholder')
  const inline = JSON.stringify(home).replaceAll('<', '\\u003c')
  fs.writeFileSync(htmlPath, html.replace(anchor, () => anchor + inline))

  writeJson('meta.json', meta)
  for (const key of SERVERS) {
    const { variants, gather } = mapSpawns.servers[key]
    if (!sources.servers[key] || !variants || !gather) throw new Error(`Incomplete server data: ${key}`)
    writeJson(`server-${key}.json`, {
      server: index.servers[key],
      itemSources: sources.servers[key],
      mapSpawns: variants,
      mapGather: gather,
    })
  }
  for (const [name, bytes] of shared) fs.writeFileSync(path.join(dataDir, name), bytes)
  const zhDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'zh-dict.json'), 'utf8'))
  const skillDict = zhDict.skill || {}
  const sortedSkillEntries = Object.entries(skillDict)
    .filter(([jp, zh]) => jp && zh && jp !== zh)
    .sort((a, b) => b[0].length - a[0].length)

  function alignSkillTitle(ja, curZh) {
    if (!ja) return curZh
    const direct = skillDict[ja.trim()]
    let out = direct || curZh || ''
    if (!direct) {
      // Handle multi-step combos separated by →
      if (ja.includes('→') && curZh && curZh.includes('→')) {
        const jaParts = ja.split('→')
        const zhParts = curZh.split('→')
        if (jaParts.length === zhParts.length) {
          return jaParts.map((part, idx) => alignSkillTitle(part.trim(), zhParts[idx].trim())).join('→')
        }
      }
      const baseMatch = /^([^\s(（【+＋→]+)/.exec(ja.trim())
      const baseJa = baseMatch ? baseMatch[1] : ''
      const baseWb = baseJa && skillDict[baseJa]
      if (baseWb && out) {
        const zhMatch = /^([^\s(（【·+＋→]+)(.*)$/.exec(out.trim())
        if (zhMatch && zhMatch[1] !== baseWb) {
          const fullPrefix = /^([^\s(（【+＋→]+)(.*)$/.exec(out.trim())
          if (fullPrefix && /·(?:技|剛)/.test(fullPrefix[1])) {
            const modeMatch = /^(.*?)(·(?:技|剛).*)$/.exec(fullPrefix[1])
            if (modeMatch) out = baseWb + modeMatch[2] + fullPrefix[2]
          } else if (fullPrefix) {
            out = baseWb + fullPrefix[2]
          }
        }
      }
    }
    return alignSkillText(out)
  }

  function alignSkillText(text) {
    if (!text) return text
    let out = text
    for (const [jp, zh] of sortedSkillEntries) {
      if (jp.length >= 2 && out.includes(jp) && jp !== zh) {
        out = out.split(jp).join(zh)
      }
    }
    return out
  }

  const jobKeys = {
    ファイター: 'fighter', シーカー: 'seeker', ハンター: 'hunter', プリースト: 'priest',
    シールドセージ: 'shield_sage', ソーサラー: 'sorcerer', ウォーリアー: 'warrior',
    エレメントアーチャー: 'element_archer', アルケミスト: 'alchemist',
    スピリットランサー: 'spirit_lancer', ハイセプター: 'high_scepter',
  }
  const skills = {
    capturedAt: manifest.capturedAt,
    source: SNAPSHOT.source,
    legend: LEGEND,
    jobs: SNAPSHOT.jobs.map((job) => {
      const key = jobKeys[job.ja]
      const zh = terms.jobs[key]
      if (!zh) throw new Error(`Missing glossary label for ${job.ja}`)
      const summaryRows = (job.summaryRows || []).map((row) => ({
        ...row,
        zh: alignSkillTitle(row.ja, row.zh),
        ...(row.zhNote ? { zhNote: alignSkillText(row.zhNote) } : {}),
      }))
      const details = (job.details || []).map((det) => ({
        ...det,
        zh: alignSkillTitle(det.ja, det.zh),
        detail: (det.detail || []).map((cell) => ({
          ...cell,
          ...(cell.zhValue ? { zhValue: alignSkillText(cell.zhValue) } : {}),
        })),
      }))
      return { ...job, key, zh, summaryRows, details, ...(zh !== job.zh ? { noteJob: job.zh } : {}) }
    }),
  }
  writeJson('skills.json', skills)

  // Only public catalogue identities and labels. The Worker validates events
  // against this build, and never takes a display name from a visitor.
  const legacy = { ...craft, localNames: craft.legacyNames, displayStars: { ...craft.displayStars, ...craft.legacyStars } }
  for (const id of Object.keys(monsters)) labels.enemies[id] = monsterDisplayName(meta, id).label
  for (const id of materialIds) {
    const name = itemDisplay(meta, craft, id).label
    const legacyName = itemDisplay(meta, legacy, id).label
    labels.materials[id] = name
    if (legacyName !== name) labels.legacyMaterials[id] = legacyName
  }
  for (const job of skills.jobs) {
    for (const row of job.summaryRows) labels.skills[skillEntryId(job, row)] = [job.zh, row.zh || row.ja]
  }
  for (const item of items) {
    const category = equipmentCategory(item)
    labels[category][item.id] = equipmentDisplay(meta, item).label
    if (item.legacyOnly) labels.serverOnly[category + '/' + item.id] = 'legacy'
  }
  for (const quest of quests) {
    labels.quests[questEntryId(quest)] = [quest.nameZh || quest.name, quest.groupLabel + ' · #' + quest.id]
  }
  for (const row of serverData.revival.customQuests) {
    labels.quests['custom:' + row.id] = [row.titleZh || row.titleOrig, 'Revival · #' + row.id]
    labels.serverOnly['quests/custom:' + row.id] = 'revival'
  }
  for (const row of serverData.legacy.spawnQuests) {
    labels.quests['record:' + row.key] = [row.questTitle, 'Legacy · #' + row.questId + ' · 变体 ' + row.variantIndex]
    labels.serverOnly['quests/record:' + row.key] = 'legacy'
  }
  for (const key of ['revival', 'legacy']) {
    const { products, legacy } = recipeIndex(craft, key)
    for (const recipes of products.values()) {
      recipes.forEach((row, i) => {
        labels.craft[recipeEntryId(row, recipes, legacy)] = recipes.length > 1 ? i + 1 : 0
      })
    }
  }
  for (const row of craft.gradeup) labels.gradeup[gradeEntryId(row)] = 1
  for (const [bid, block] of Object.entries(mapMeta.blocks)) {
    const title = block.name_zh || block.name_jp || block.name_en || bid
    const stages = Object.values(block.stage_ids || {}).map(String)
    const choices = [...stages]
    if (!stages.length || (stages.length > 1 && /^field/i.test(bid))) choices.push('')
    for (const sid of choices) {
      const id = mapEntryId(bid, sid)
      const name = stages.length > 1 && sid ? stageDisplayName(meta, sid).label : title
      labels.map[id] = [name, sid ? '#' + sid : '全图']
      if (block.serverOnly) labels.serverOnly['map/' + id] = block.serverOnly
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, 'assets', 'entry-labels.json'), JSON.stringify(labels))

  fs.writeFileSync(path.join(OUT_DIR, 'robots.txt'), ROBOTS)
  fs.writeFileSync(path.join(OUT_DIR, '_headers'), HEADERS)
  printFiles(OUT_DIR)
}

main().catch(error => {
  console.error('make-web failed:', error && error.stack ? error.stack : error)
  process.exit(1)
})
