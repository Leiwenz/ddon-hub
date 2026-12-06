'use strict'

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const site = path.join(root, 'dist', 'site')
const limit = 15 * 1024 * 1024
const serverKeys = ['revival', 'rising', 'legacy']
const expectedVariants = { revival: 4, rising: 2, legacy: 3 }
const pngSignature = '89504e470d0a1a0a'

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
    assert.equal(count(info.variants), expectedVariants[key], `Variant count for ${key}`)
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
    const requiredGather = key === 'legacy' ? [mapGather] :
      (key === 'rising' ? ['normal', 'channel4'] : ['normal']).map((variant) => mapGather?.[variant])
    assert(requiredGather.every((stages) => count(stages) > 0), `Missing map gather for ${key}`)
    console.log(`  ok  ${key}: ${info.stats.monsters} monsters, ${info.stats.spots} spots, ${count(info.variants)} variants, ${count(itemSources.items)} items`)
  }

  assert.deepEqual(Object.keys(meta.servers.legacy.variants).sort(), ['caution', 'normal', 'quest'])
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
  console.log(`  ok  map: ${count(blocks)} blocks, ${count(stageToBlock)} stages, ${count(gatherPoints)} gather stages, ${count(coords)} coords`)
  console.log(`  ok  entrance grid benchmarks: ${benchmarks.map(([sid, , , xy]) => `${sid}=[${xy}]`).join(', ')}`)
}

function main() {
  const html = readFile('index.html').toString('utf8')
  assert(html.includes('./styles.css') && html.includes('./js/app.js'), 'Missing stylesheet or module entry point')
  readFile('styles.css')
  for (const name of ['favicon', 'crest']) {
    assert.equal(readFile(`assets/${name}.png`).subarray(0, 8).toString('hex'), pngSignature, `Invalid ${name} PNG`)
  }
  assert(readFile('robots.txt').toString('utf8').includes('User-agent: *'), 'Missing robots.txt rules')
  assert(readFile('_headers').toString('utf8').includes('Referrer-Policy: no-referrer'), 'Missing Referrer-Policy')

  const jsDir = path.join(root, 'web', 'js')
  const modules = fs.readdirSync(jsDir).filter((name) => name.endsWith('.js')).sort()
  const builtModules = fs.readdirSync(path.join(site, 'js')).filter((name) => name.endsWith('.js')).sort()
  assert(modules.includes('app.js'))
  assert.deepEqual(builtModules, modules, 'Missing or stale frontend modules')
  for (const name of builtModules) {
    const file = `js/${name}`
    assert.deepEqual(readFile(file), fs.readFileSync(path.join(jsDir, name)), `Stale built module ${name}`)
    checkSyntax(path.join(site, file))
  }
  console.log(`  ok  static files, 2 PNGs and ${builtModules.length} browser ES modules`)

  const meta = readData('meta')
  const packs = Object.fromEntries(serverKeys.map((key) => [key, readData(`server-${key}`)]))
  const craft = readData('craft')
  const mapMeta = readData('map-meta')
  const skills = readData('skills')
  console.log('  ok  7 JSON packages parse and each is smaller than 15 MiB')
  checkServers(meta, packs)
  assert(count(meta.charMap) > 100, 'Missing charMap entries')
  assert(craft.craft.length > 1000 && count(craft.starOf) > 5000, 'Craft data incomplete')
  assert(craft.legacyCraft.length >= 1000, 'Legacy craft data incomplete')
  assert(count(craft.categoryNames) === 28 && craft.categoryNames['1'] === '单手剑', 'Craft categories incomplete')
  assert(skills.jobs.length === 11 && skills.jobs.every((job) => job.summaryRows?.length > 0), 'Skill tables incomplete')
  console.log(`  ok  charMap=${count(meta.charMap)}, craft=${craft.craft.length}, legacyCraft=${craft.legacyCraft.length}, starOf=${count(craft.starOf)}, categories=${count(craft.categoryNames)}, jobs=${skills.jobs.length}`)
  checkMap(mapMeta)

  const workerFile = path.join(root, 'worker', 'index.js')
  const worker = fs.readFileSync(workerFile, 'utf8')
  for (const route of ['/api/revival', '/api/legacy', '/api/rising', '/api/news', '/api/map-asset/']) {
    assert(worker.includes(route), `Worker is missing ${route}`)
  }
  checkSyntax(workerFile)
  const scan = [
    'scripts/sync-data.mjs', 'scripts/lib/sources.mjs', 'build/make-web.js', 'build/web-check.js',
    'worker/index.js', ...modules.map((name) => `web/js/${name}`),
  ]
  const localPath = /C:[\\/]+Users[\\/]|\.dsh[\\/]+plugins/i
  const coordinateOutput = /(?:\b[xy][ \t]*[:：]|\bXY\b|坐标|\b(?:coords?|toPx|toLatLng)\b|\.xy\b)/iu
  for (const file of scan) {
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    assert(!localPath.test(code), `Machine path leaked in ${file}`)
    if (['web/js/enemies-view.js', 'web/js/materials-view.js'].includes(file)) {
      assert(!coordinateOutput.test(code), `Coordinate output in ${file}`)
    }
  }
  console.log(`  ok  Worker syntax and 5 routes, no machine paths in ${scan.length} sources, no text XY output in enemies/materials`)
}

try {
  main()
} catch (error) {
  console.error('web-check failed:', error.message)
  process.exitCode = 1
}
