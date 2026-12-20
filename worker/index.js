/**
 * Cloudflare Worker 边缘代理脚本：
 *   - GET /api/revival     : 代理 DDON Revival 在线人数（绕过 CORS 限制，缓存 20s）
 *   - GET /api/legacy      : 代理 LegacyDDON 世界状态（GET only，缓存 20s）
 *   - GET /api/legacy-boardquests : 代理 LegacyDDON 实时布告栏（边缘缓存 60s）
 *   - GET /api/rising      : 代理 Dogma Rising 在线人数（缓存 20s）
 *   - GET /api/news        : 实时抓取 Revival 与 Legacy 官方公告（缓存 300s）
 *   - GET /api/map-asset/* : 边缘代理与缓存地图底图、图标及刷怪点坐标 JSON（缓存 24h）
 *   - POST /api/build      : 保存配装短链并返回 8 位短码（需 Cloudflare KV 绑定 BUILDS，未绑定时返回 503）
 *   - GET /api/build/:id   : 按短码读取配装压缩编码（边缘缓存 24h）
 *   - GET /api/gallery     : 列出指定服务器线上配装广场（KV metadata，按更新时间降序）
 *   - POST /api/gallery    : 发布新配装并返回 10 位 ID 与原作者管理密钥 editToken
 *   - GET/PUT/DELETE /api/gallery/:server/:id : 读取（脱敏，?view=1 计查看数）、凭原作者密钥更新、凭原作者密钥或站长 ADMIN_KEY 下架
 *   - POST /api/metrics/ping : 静默接收访客心跳与页面浏览（返回 204，不泄露统计数据）
 *   - GET /api/admin/stats   : 仅限站长凭 X-Admin-Key（env.ADMIN_KEY）读取全站 PV/UV、实时在线与配装浏览统计
 *
 * 其余路径由静态资源 assets.directory 直接响应，不会进入此 Worker。
 */

const REVIVAL_STATUS_URL = 'https://api.ddon.org/api/channel-status'
const LEGACY_STATUS_URL = 'https://legacyddon.com/rpc/status'
const LEGACY_BOARD_URL = 'https://legacyddon.com/rpc/light-quests'
const RISING_STATUS_URL = 'https://dogmarising.netlify.app/.netlify/functions/status'
const MAP_ASSET_RAW_BASE = 'https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/'
const MAP_ASSET_ALLOW_RE =
  /^(?:images\/maps\/[a-zA-Z0-9_.-]+\.(?:png|webp|jpg)|images\/icons\/(?:large|small)\/ii\d{6}\.png|images\/icon-job_[a-z]+\.png|resources\/(?:enemyPositions\/\d+\.json|poi-icons\/[a-zA-Z0-9_.-]+\.png|[a-zA-Z0-9_.-]+\.json))$/
const ASSET_TYPES = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', json: 'application/json; charset=utf-8' }

const NEWS_SOURCES = [
  { id: 'revival', label: 'DDON Revival', url: 'https://live.ddon.org/' },
  { id: 'legacy', label: 'LegacyDDON', url: 'https://legacyddon.com/' },
]

const STATUS_CACHE_SECONDS = 20
const NEWS_CACHE_SECONDS = 300
const ASSET_CACHE_SECONDS = 86400
const BUILD_CACHE_SECONDS = 86400
const BUILD_ID_RE = /^[A-Za-z0-9_-]{6,16}$/
const BUILD_CODE_RE = /^[A-Za-z0-9._-]{4,4096}$/
const BUILD_SERVERS = new Set(['revival', 'rising', 'legacy'])
const GALLERY_JOBS = new Set([
  'fighter', 'seeker', 'hunter', 'priest', 'shield_sage', 'sorcerer',
  'warrior', 'element_archer', 'alchemist', 'spirit_lancer', 'high_scepter',
])
const GALLERY_MAX_ITEMS = 500
const METRIC_ROUTES = new Set(['home', 'hub', 'map', 'enemies', 'materials', 'craft', 'skills', 'weapons', 'armors', 'quests', 'builder'])
const METRIC_SID_RE = /^[A-Za-z0-9_-]{8,32}$/
const LIVE_WINDOW_MS = 5 * 60 * 1000
const FLUSH_INTERVAL_MS = 90 * 1000
const MAX_DAYS_KEEP = 14
const UA = 'Mozilla/5.0 (compatible; ddon-hub-worker/2.0)'

// Per-isolate live session window & buffered counters (flushed to KV periodically)
const liveSessions = new Map() // sid -> { ts, route }
const metricsBuf = { pv: 0, day: '', pendingUvSids: new Set(), seenUvSids: new Set(), lastFlush: 0 }

function utcDayKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10)
}

function pruneLiveMap(objOrMap, now) {
  const cutoff = now - LIVE_WINDOW_MS
  if (objOrMap instanceof Map) {
    for (const [sid, info] of objOrMap.entries()) {
      if (!info || Number(info.ts || 0) < cutoff) objOrMap.delete(sid)
    }
    return
  }
  for (const [sid, info] of Object.entries(objOrMap)) {
    if (!info || Number(info.ts || 0) < cutoff) delete objOrMap[sid]
  }
}

async function flushMetrics(env) {
  if (!buildKvReady(env)) return
  const now = Date.now()
  const addPv = metricsBuf.pv
  const addDay = metricsBuf.day || utcDayKey(now)
  const addUv = metricsBuf.pendingUvSids.size
  metricsBuf.pv = 0
  metricsBuf.pendingUvSids.clear()
  const nextDay = utcDayKey(now)
  if (metricsBuf.day && metricsBuf.day !== nextDay) {
    metricsBuf.seenUvSids.clear()
  }
  metricsBuf.day = nextDay
  metricsBuf.lastFlush = now

  try {
    // 1. Merge daily PV/UV & total PV
    if (addPv > 0 || addUv > 0) {
      let site = { totalPv: 0, days: {} }
      const rawSite = await env.BUILDS.get('stat:site')
      if (rawSite) {
        try {
          const parsed = JSON.parse(rawSite)
          if (parsed && typeof parsed === 'object') {
            site = {
              totalPv: Number(parsed.totalPv || 0),
              days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {},
            }
          }
        } catch { /* reset corrupted */ }
      }
      site.totalPv += addPv
      const cur = site.days[addDay] && typeof site.days[addDay] === 'object' ? site.days[addDay] : { pv: 0, uv: 0 }
      site.days[addDay] = {
        pv: Number(cur.pv || 0) + addPv,
        uv: Number(cur.uv || 0) + addUv,
      }
      const dayKeys = Object.keys(site.days).sort().reverse()
      for (const oldKey of dayKeys.slice(MAX_DAYS_KEEP)) delete site.days[oldKey]
      await env.BUILDS.put('stat:site', JSON.stringify(site))
    }

    // 2. Merge live sessions (last 5 min, cap 500 entries)
    pruneLiveMap(liveSessions, now)
    let live = {}
    const rawLive = await env.BUILDS.get('stat:live')
    if (rawLive) {
      try {
        const parsed = JSON.parse(rawLive)
        if (parsed && typeof parsed === 'object') live = parsed
      } catch { /* ignore */ }
    }
    pruneLiveMap(live, now)
    for (const [sid, info] of liveSessions.entries()) {
      const prevTs = Number(live[sid]?.ts || 0)
      if (info.ts >= prevTs) live[sid] = info
    }
    const entries = Object.entries(live)
      .sort((a, b) => Number(b[1]?.ts || 0) - Number(a[1]?.ts || 0))
      .slice(0, 500)
    await env.BUILDS.put('stat:live', JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // non-fatal best-effort analytics
  }
}

async function handleMetricsPing(request, env, ctx) {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'cache-control': 'no-store',
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return new Response(null, { status: 204, headers: cors })
  try {
    const raw = await request.text()
    if (raw.length > 512) return new Response(null, { status: 204, headers: cors })
    const body = JSON.parse(raw)
    const sid = typeof body?.sid === 'string' ? body.sid.trim() : ''
    const route = typeof body?.route === 'string' ? body.route.trim() : ''
    const isNav = Boolean(body?.isNav)
    if (!METRIC_SID_RE.test(sid) || !METRIC_ROUTES.has(route)) {
      return new Response(null, { status: 204, headers: cors })
    }
    const now = Date.now()
    const day = utcDayKey(now)
    pruneLiveMap(liveSessions, now)
    liveSessions.set(sid, { ts: now, route })
    if (metricsBuf.day && metricsBuf.day !== day) {
      if (metricsBuf.pv > 0 || metricsBuf.pendingUvSids.size > 0) {
        const p = flushMetrics(env)
        if (ctx?.waitUntil) ctx.waitUntil(p)
        else await p
      }
      metricsBuf.seenUvSids.clear()
      metricsBuf.day = day
    }
    if (!metricsBuf.day) metricsBuf.day = day
    if (isNav) {
      metricsBuf.pv += 1
      if (!metricsBuf.seenUvSids.has(sid)) {
        if (metricsBuf.seenUvSids.size < 50000) metricsBuf.seenUvSids.add(sid)
        metricsBuf.pendingUvSids.add(sid)
      }
    }
    const shouldFlush = !ctx?.waitUntil || (now - metricsBuf.lastFlush >= FLUSH_INTERVAL_MS) || metricsBuf.pv >= 15
    if (shouldFlush) {
      const p = flushMetrics(env)
      if (ctx?.waitUntil) ctx.waitUntil(p)
      else await p
    }
  } catch {
    // silently ignore malformed pings
  }
  return new Response(null, { status: 204, headers: cors })
}

async function handleAdminStats(request, env) {
  const preflightHeaders = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'x-admin-key, content-type',
    'cache-control': 'no-store',
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: preflightHeaders })
  const headers = galleryHeaders()
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405, headers: { ...headers, allow: 'GET, OPTIONS' },
    })
  }
  if (!env?.ADMIN_KEY) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'admin_key_not_configured' }), { status: 503, headers })
  }
  const provided = (request.headers.get('x-admin-key') || '').trim()
  if (!provided || !safeEqual(provided, String(env.ADMIN_KEY))) {
    return new Response(JSON.stringify({ ok: false, error: 'forbidden' }), { status: 403, headers })
  }
  if (!buildKvReady(env)) {
    return new Response(JSON.stringify({ ok: false, error: 'kv_not_configured' }), { status: 503, headers })
  }

  try {
    const now = Date.now()
    const todayKey = utcDayKey(now)
    pruneLiveMap(liveSessions, now)

    const [rawSite, rawLive] = await Promise.all([
      env.BUILDS.get('stat:site'),
      env.BUILDS.get('stat:live'),
    ])
    let site = { totalPv: 0, days: {} }
    if (rawSite) {
      try {
        const parsed = JSON.parse(rawSite)
        if (parsed && typeof parsed === 'object') {
          site = {
            totalPv: Number(parsed.totalPv || 0),
            days: parsed.days && typeof parsed.days === 'object' ? { ...parsed.days } : {},
          }
        }
      } catch { /* ignore */ }
    }
    if (metricsBuf.pv > 0 || metricsBuf.pendingUvSids.size > 0) {
      const bDay = metricsBuf.day || todayKey
      site.totalPv += metricsBuf.pv
      const cur = site.days[bDay] || { pv: 0, uv: 0 }
      site.days[bDay] = { pv: Number(cur.pv || 0) + metricsBuf.pv, uv: Number(cur.uv || 0) + metricsBuf.pendingUvSids.size }
    }

    let live = {}
    if (rawLive) {
      try {
        const parsed = JSON.parse(rawLive)
        if (parsed && typeof parsed === 'object') live = parsed
      } catch { /* ignore */ }
    }
    pruneLiveMap(live, now)
    for (const [sid, info] of liveSessions.entries()) {
      if (info.ts >= Number(live[sid]?.ts || 0)) live[sid] = info
    }
    const onlineByRoute = {}
    for (const info of Object.values(live)) {
      const r = info?.route || 'home'
      onlineByRoute[r] = (onlineByRoute[r] || 0) + 1
    }

    const recentDays = Object.entries(site.days)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, MAX_DAYS_KEEP)
      .map(([date, v]) => ({ date, pv: Number(v?.pv || 0), uv: Number(v?.uv || 0) }))
    const todayStat = site.days[todayKey] || { pv: 0, uv: 0 }

    // Aggregate gallery counts & views across all 3 servers
    const galleryByServer = {}
    const allItems = []
    let totalViews = 0
    if (typeof env.BUILDS.list === 'function') {
      for (const srv of BUILD_SERVERS) {
        const prefix = `pub:${srv}:`
        let srvCount = 0
        let srvViews = 0
        let cursor
        do {
          const page = await env.BUILDS.list({ prefix, limit: 500, cursor })
          for (const k of page?.keys || []) {
            const m = k?.metadata
            if (m && typeof m.id === 'string') {
              const views = Number(m.v || 0)
              srvCount++
              srvViews += views
              totalViews += views
              allItems.push({ ...m, v: views })
            }
          }
          cursor = page?.list_complete ? undefined : page?.cursor
        } while (cursor)
        galleryByServer[srv] = { count: srvCount, views: srvViews }
      }
    }
    allItems.sort((a, b) => Number(b.v || 0) - Number(a.v || 0) || Number(b.u || 0) - Number(a.u || 0))

    return new Response(JSON.stringify({
      ok: true,
      generatedAt: new Date(now).toISOString(),
      onlineNow: Object.keys(live).length,
      onlineByRoute,
      today: { date: todayKey, pv: Number(todayStat.pv || 0), uv: Number(todayStat.uv || 0) },
      totalPv: Number(site.totalPv || 0),
      recentDays,
      gallery: {
        totalBuilds: allItems.length,
        totalViews,
        byServer: galleryByServer,
        topBuilds: allItems.slice(0, 20),
      },
    }), { status: 200, headers })
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 500, headers })
  }
}

async function sha256Hex(str) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str))))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function randomId(byteLen) {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

function galleryHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    ...extra,
  }
}

function galleryCorsPreflight() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type, x-build-token',
      'cache-control': 'no-store',
    },
  })
}

function sanitizeGalleryMeta(body, id, createdAt, existingViews = 0) {
  const server = typeof body?.server === 'string' ? body.server.trim() : ''
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 40) : ''
  const author = typeof body?.author === 'string' ? body.author.trim().slice(0, 24) : ''
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 120) : ''
  const job = typeof body?.job === 'string' ? body.job.trim() : ''
  const mainName = typeof body?.mainName === 'string' ? body.mainName.trim().slice(0, 30) : ''
  const clampInt = (v, min, max) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : 0
  }
  if (!BUILD_SERVERS.has(server) || !name || !GALLERY_JOBS.has(job)) return null
  const now = Date.now()
  return {
    id,
    s: server,
    n: name,
    a: author,
    j: job,
    ir: clampInt(body?.ir, 0, 999),
    g: clampInt(body?.gearCount, 0, 14),
    sk: clampInt(body?.skillCount, 0, 8),
    ab: clampInt(body?.abilityCount, 0, 10),
    m: mainName,
    d: note,
    v: Number.isFinite(Number(existingViews)) ? Math.max(0, Math.round(Number(existingViews))) : 0,
    t: Number.isFinite(Number(createdAt)) && Number(createdAt) > 0 ? Number(createdAt) : now,
    u: now,
  }
}

async function handleGalleryList(url, env) {
  const headers = galleryHeaders()
  const server = (url.searchParams.get('server') || '').trim()
  if (!BUILD_SERVERS.has(server)) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_server' }), { status: 400, headers })
  }
  if (!buildKvReady(env) || typeof env.BUILDS.list !== 'function') {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'gallery_not_configured' }), { status: 503, headers })
  }
  try {
    const prefix = `pub:${server}:`
    const items = []
    let cursor
    do {
      const page = await env.BUILDS.list({ prefix, limit: 500, cursor })
      for (const k of page?.keys || []) {
        const m = k?.metadata
        if (m && typeof m.id === 'string' && BUILD_ID_RE.test(m.id)) {
          items.push(m)
        }
        if (items.length >= GALLERY_MAX_ITEMS) break
      }
      cursor = page?.list_complete || items.length >= GALLERY_MAX_ITEMS ? undefined : page?.cursor
    } while (cursor)
    items.sort((a, b) => Number(b.u || 0) - Number(a.u || 0))
    return new Response(JSON.stringify({ ok: true, server, items }), { status: 200, headers })
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 500, headers })
  }
}

async function handleGalleryCreate(request, env) {
  const headers = galleryHeaders()
  if (!buildKvReady(env)) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'gallery_not_configured' }), { status: 503, headers })
  }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 8192) {
      return new Response(JSON.stringify({ ok: false, error: 'payload_too_large' }), { status: 400, headers })
    }
    const body = JSON.parse(rawBody)
    const code = typeof body?.code === 'string' ? body.code.trim() : ''
    const server = typeof body?.server === 'string' ? body.server.trim() : ''
    if (!BUILD_CODE_RE.test(code) || !BUILD_SERVERS.has(server)) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_payload' }), { status: 400, headers })
    }
    let id = ''
    for (let i = 0; i < 3; i++) {
      const cand = randomId(7)
      const exists = await env.BUILDS.get(`pub:${server}:${cand}`)
      if (exists === null) {
        id = cand
        break
      }
    }
    if (!id) {
      return new Response(JSON.stringify({ ok: false, error: 'id_collision' }), { status: 500, headers })
    }
    const meta = sanitizeGalleryMeta(body, id, 0)
    if (!meta) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_meta' }), { status: 400, headers })
    }
    const editToken = randomId(24)
    const tokenHash = await sha256Hex(editToken)
    const key = `pub:${server}:${id}`
    await env.BUILDS.put(key, JSON.stringify({ id, server, code, meta, tokenHash }), { metadata: meta })
    return new Response(JSON.stringify({ ok: true, id, server, meta, editToken }), { status: 201, headers })
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 400, headers })
  }
}

async function handleGalleryItem(request, server, id, env, url, ctx) {
  if (request.method === 'OPTIONS') return galleryCorsPreflight()
  const headers = galleryHeaders()
  if (!BUILD_SERVERS.has(server) || !BUILD_ID_RE.test(id)) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_params' }), { status: 400, headers })
  }
  if (!buildKvReady(env)) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'gallery_not_configured' }), { status: 503, headers })
  }
  const key = `pub:${server}:${id}`

  if (request.method === 'GET') {
    try {
      const raw = await env.BUILDS.get(key)
      if (raw === null) {
        return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 404, headers })
      }
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed.code !== 'string') {
        return new Response(JSON.stringify({ ok: false, error: 'corrupted_entry' }), { status: 500, headers })
      }
      let meta = parsed.meta && typeof parsed.meta === 'object' ? { ...parsed.meta } : {}
      if (url?.searchParams?.get('view') === '1') {
        meta.v = Number(meta.v || 0) + 1
        const p = env.BUILDS.put(key, JSON.stringify({ ...parsed, meta }), { metadata: meta })
        if (ctx?.waitUntil) ctx.waitUntil(p)
        else await p
      } else {
        meta.v = Number(meta.v || 0)
      }
      return new Response(JSON.stringify({ ok: true, id, server, code: parsed.code, meta }), { status: 200, headers })
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 500, headers })
    }
  }

  if (request.method === 'PUT') {
    const token = (request.headers.get('x-build-token') || '').trim()
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: 'missing_token' }), { status: 401, headers })
    }
    try {
      const raw = await env.BUILDS.get(key)
      if (raw === null) {
        return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 404, headers })
      }
      const parsed = JSON.parse(raw)
      const providedHash = await sha256Hex(token)
      if (!parsed?.tokenHash || !safeEqual(providedHash, parsed.tokenHash)) {
        return new Response(JSON.stringify({ ok: false, error: 'forbidden' }), { status: 403, headers })
      }
      const rawBody = await request.text()
      if (rawBody.length > 8192) {
        return new Response(JSON.stringify({ ok: false, error: 'payload_too_large' }), { status: 400, headers })
      }
      const body = JSON.parse(rawBody)
      const code = typeof body?.code === 'string' ? body.code.trim() : ''
      if (!BUILD_CODE_RE.test(code)) {
        return new Response(JSON.stringify({ ok: false, error: 'invalid_code' }), { status: 400, headers })
      }
      const meta = sanitizeGalleryMeta({ ...body, server }, id, parsed.meta?.t, parsed.meta?.v)
      if (!meta) {
        return new Response(JSON.stringify({ ok: false, error: 'invalid_meta' }), { status: 400, headers })
      }
      await env.BUILDS.put(key, JSON.stringify({ id, server, code, meta, tokenHash: parsed.tokenHash }), { metadata: meta })
      return new Response(JSON.stringify({ ok: true, id, server, meta }), { status: 200, headers })
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 400, headers })
    }
  }

  if (request.method === 'DELETE') {
    const token = (request.headers.get('x-build-token') || '').trim()
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: 'missing_token' }), { status: 401, headers })
    }
    try {
      const raw = await env.BUILDS.get(key)
      if (raw === null) {
        return new Response(JSON.stringify({ ok: false, error: 'not_found' }), { status: 404, headers })
      }
      const parsed = JSON.parse(raw)
      const providedHash = await sha256Hex(token)
      const isOwner = Boolean(parsed?.tokenHash) && safeEqual(providedHash, parsed.tokenHash)
      const isAdmin = Boolean(env?.ADMIN_KEY) && safeEqual(token, String(env.ADMIN_KEY))
      if (!isOwner && !isAdmin) {
        return new Response(JSON.stringify({ ok: false, error: 'forbidden' }), { status: 403, headers })
      }
      if (typeof env.BUILDS.delete === 'function') {
        await env.BUILDS.delete(key)
      }
      return new Response(JSON.stringify({ ok: true, id, deleted: true }), { status: 200, headers })
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 500, headers })
    }
  }

  return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
    status: 405,
    headers: { ...headers, allow: 'GET, PUT, DELETE, OPTIONS' },
  })
}

function toBase64Url(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function buildKvReady(env) {
  return Boolean(env?.BUILDS && typeof env.BUILDS.get === 'function' && typeof env.BUILDS.put === 'function')
}

async function handleBuildCreate(request, env) {
  const headers = {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...headers, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' },
    })
  }
  headers['content-type'] = 'application/json; charset=utf-8'
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405, headers: { ...headers, allow: 'POST, OPTIONS' },
    })
  }
  if (!buildKvReady(env)) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'shortlink_not_configured' }), {
      status: 503, headers,
    })
  }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 6144) {
      return new Response(JSON.stringify({ ok: false, error: 'payload_too_large' }), { status: 400, headers })
    }
    const payload = JSON.parse(rawBody)
    const code = typeof payload?.code === 'string' ? payload.code.trim() : ''
    const server = typeof payload?.server === 'string' ? payload.server.trim() : ''
    if (!BUILD_CODE_RE.test(code) || !BUILD_SERVERS.has(server)) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_payload' }), { status: 400, headers })
    }
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${server}:${code}`)),
    )
    const candidates = [
      toBase64Url(digest.subarray(0, 6)),
      toBase64Url(digest.subarray(6, 12)),
      toBase64Url(digest.subarray(0, 9)),
    ]
    const stored = JSON.stringify({ code, server })
    for (const id of candidates) {
      const existing = await env.BUILDS.get(id)
      if (existing === null) {
        await env.BUILDS.put(id, stored)
        return new Response(JSON.stringify({ ok: true, id }), { status: 200, headers })
      }
      try {
        const parsed = JSON.parse(existing)
        if (parsed?.code === code && parsed?.server === server) {
          return new Response(JSON.stringify({ ok: true, id }), { status: 200, headers })
        }
      } catch {
        // collision with malformed entry, try next candidate
      }
    }
    return new Response(JSON.stringify({ ok: false, error: 'id_collision' }), { status: 500, headers })
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 400, headers })
  }
}

async function handleBuildGet(id, env) {
  const baseHeaders = {
    'access-control-allow-origin': '*',
    'content-type': 'application/json; charset=utf-8',
  }
  if (!BUILD_ID_RE.test(id)) {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_id' }), {
      status: 400, headers: { ...baseHeaders, 'cache-control': 'no-store' },
    })
  }
  if (!buildKvReady(env)) {
    return new Response(JSON.stringify({ ok: false, configured: false, error: 'shortlink_not_configured' }), {
      status: 503, headers: { ...baseHeaders, 'cache-control': 'no-store' },
    })
  }
  try {
    const raw = await env.BUILDS.get(id)
    if (raw === null) {
      return new Response(JSON.stringify({ ok: false, error: 'not_found' }), {
        status: 404, headers: { ...baseHeaders, 'cache-control': 'no-store' },
      })
    }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.code !== 'string' || !BUILD_SERVERS.has(parsed.server)) {
      return new Response(JSON.stringify({ ok: false, error: 'corrupted_entry' }), {
        status: 500, headers: { ...baseHeaders, 'cache-control': 'no-store' },
      })
    }
    return new Response(
      JSON.stringify({ ok: true, id, code: parsed.code, server: parsed.server }),
      { status: 200, headers: { ...baseHeaders, 'cache-control': `public, max-age=${BUILD_CACHE_SECONDS}` } },
    )
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), {
      status: 500, headers: { ...baseHeaders, 'cache-control': 'no-store' },
    })
  }
}

function jsonResponse(body, status, maxAge) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${maxAge}`,
    },
  })
}

function textOf(html) {
  return String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_all, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeDate(label) {
  const raw = textOf(label)
  const iso = /(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(raw)
  if (iso !== null) {
    return `${iso[1]}-${String(iso[2]).padStart(2, '0')}-${String(iso[3]).padStart(2, '0')}`
  }
  const dmy = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(raw)
  if (dmy !== null) {
    return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`
  }
  const months = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december',
  ]
  const en = /([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(raw)
  if (en !== null) {
    const month = months.indexOf(en[1].toLowerCase())
    if (month >= 0) {
      return `${en[3]}-${String(month + 1).padStart(2, '0')}-${String(en[2]).padStart(2, '0')}`
    }
  }
  return ''
}

function parseNews(html, base, source) {
  const byUrl = new Map()
  const structured = new Set()
  const add = (raw) => {
    let url
    try {
      url = new URL(raw.href, base).toString()
    } catch {
      return
    }
    const previous = byUrl.get(url)
    if (previous === undefined || previous.title.length < raw.title.length) {
      byUrl.set(url, {
        source: source.id,
        sourceLabel: source.label,
        date: raw.date,
        title: raw.title,
        summary: raw.summary,
        url,
      })
    }
  }

  const card = /<a\b[^>]*class\s*=\s*["'][^"']*news-clipping[^"']*["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const cardHrefFirst = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*class\s*=\s*["'][^"']*news-clipping[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi
  const scanCards = (pattern) => {
    let match
    while ((match = pattern.exec(html)) !== null) {
      const href = match[1]
      const body = match[2]
      const time = /<time\b[^>]*datetime\s*=\s*["']([^"']+)["'][^>]*>/i.exec(body)
      const headline = /<h3\b[^>]*class\s*=\s*["'][^"']*news-headline[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i.exec(body)
      const summary = /<p\b[^>]*class\s*=\s*["'][^"']*news-body[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(body)
      const date = time !== null ? normalizeDate(time[1]) : normalizeDate(textOf(body))
      const title = headline !== null ? textOf(headline[1]) : ''
      try {
        structured.add(new URL(href, base).toString())
      } catch {
        continue
      }
      if (date === '' || title === '') continue
      add({ href, date, title, summary: summary === null ? '' : textOf(summary[1]) })
    }
  }
  scanCards(card)
  scanCards(cardHrefFirst)

  const anchor = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let match
  while ((match = anchor.exec(html)) !== null) {
    const href = match[1].trim()
    if (href.startsWith('#')) continue
    if (!/\/news\/|[?&]news=/i.test(href)) continue
    let resolved
    try {
      resolved = new URL(href, base).toString()
    } catch {
      continue
    }
    if (structured.has(resolved)) continue
    const raw = textOf(match[2])
    const dateMatch = /(\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}|[A-Z][a-z]+\s+\d{1,2},\s*\d{4})/.exec(raw)
    const date = normalizeDate(dateMatch === null ? '' : dateMatch[1])
    if (date === '') continue
    let title = raw.replace(textOf(dateMatch[1]), ' ').replace(/\s+/g, ' ').trim()
    if (title === '' || title.length > 220) continue
    const doubled = /^(.{8,}?)\s*\1$/.exec(title)
    if (doubled !== null) title = doubled[1].trim()
    add({ href, date, title, summary: doubled === null ? title : '' })
  }

  return [...byUrl.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)))
}

async function handleRevival() {
  try {
    const res = await fetch(REVIVAL_STATUS_URL, {
      headers: { accept: 'application/json', 'user-agent': UA },
      cf: { cacheTtl: STATUS_CACHE_SECONDS, cacheEverything: true },
    })
    if (!res.ok) return jsonResponse({ ok: false, error: `上游返回 HTTP ${res.status}` }, 502, STATUS_CACHE_SECONDS)
    const payload = await res.json()
    if (!Array.isArray(payload)) return jsonResponse({ ok: false, error: '上游返回的不是数组' }, 502, STATUS_CACHE_SECONDS)
    const channels = payload
      .map((row) => ({
        channel: Number.parseInt(String(row?.server_id ?? ''), 10),
        players: Number.parseInt(String(row?.players ?? ''), 10),
      }))
      .filter((row) => Number.isFinite(row.channel) && Number.isFinite(row.players) && row.players >= 0)
    if (channels.length === 0) return jsonResponse({ ok: false, error: '上游没有可用频道' }, 502, STATUS_CACHE_SECONDS)
    const online = channels.reduce((sum, row) => sum + row.players, 0)
    return jsonResponse({ ok: true, online, channels, fetchedAt: new Date().toISOString() }, 200, STATUS_CACHE_SECONDS)
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, STATUS_CACHE_SECONDS)
  }
}

async function handleLegacy() {
  try {
    const res = await fetch(LEGACY_STATUS_URL, {
      headers: { accept: 'application/json', 'user-agent': UA },
      cf: { cacheTtl: STATUS_CACHE_SECONDS, cacheEverything: true },
    })
    if (!res.ok) return jsonResponse({ ok: false, error: `上游返回 HTTP ${res.status}` }, 502, STATUS_CACHE_SECONDS)
    const payload = await res.json()
    if (!Array.isArray(payload)) return jsonResponse({ ok: false, error: '上游返回的不是数组' }, 502, STATUS_CACHE_SECONDS)
    const worlds = payload
      .map((row) => ({
        id: Number.parseInt(String(row?.Id ?? ''), 10),
        name: typeof row?.Name === 'string' ? row.Name : 'World',
        brief: typeof row?.Brief === 'string' ? row.Brief.trim() : '',
        players: Number.parseInt(String(row?.LoginNum ?? ''), 10),
        capacity: Number.parseInt(String(row?.MaxLoginNum ?? ''), 10),
        traffic: typeof row?.TrafficName === 'string' ? row.TrafficName.trim() : '',
        address: typeof row?.Addr === 'string' ? row.Addr : '',
        port: Number.parseInt(String(row?.Port ?? ''), 10) || 0,
      }))
      .filter((row) => Number.isFinite(row.players) && row.players >= 0)
    if (worlds.length === 0) return jsonResponse({ ok: false, error: '上游没有可用世界' }, 502, STATUS_CACHE_SECONDS)
    const online = worlds.reduce((sum, row) => sum + row.players, 0)
    const capacity = worlds.reduce((sum, row) => sum + (Number.isFinite(row.capacity) ? row.capacity : 0), 0)
    return jsonResponse({ ok: true, online, capacity, worlds, fetchedAt: new Date().toISOString() }, 200, STATUS_CACHE_SECONDS)
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, STATUS_CACHE_SECONDS)
  }
}

async function handleRising() {
  try {
    const res = await fetch(RISING_STATUS_URL, {
      headers: { accept: 'application/json', 'user-agent': UA },
      cf: { cacheTtl: STATUS_CACHE_SECONDS, cacheEverything: true },
    })
    if (!res.ok) return jsonResponse({ ok: false, error: `上游返回 HTTP ${res.status}` }, 502, STATUS_CACHE_SECONDS)
    const payload = await res.json()
    const rawOnline = payload?.online
    const hasOnline = typeof rawOnline === 'number' || (typeof rawOnline === 'string' && rawOnline.trim() !== '')
    const online = hasOnline ? Number(rawOnline) : Number.NaN
    if (!Number.isFinite(online) || online < 0) {
      return jsonResponse({ ok: false, error: '上游返回缺少有效 online 字段' }, 502, STATUS_CACHE_SECONDS)
    }
    return jsonResponse(
      { ok: true, online, updated: payload?.updated || '', fetchedAt: new Date().toISOString() },
      200,
      STATUS_CACHE_SECONDS,
    )
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err?.message || err) }, 502, STATUS_CACHE_SECONDS)
  }
}

function extractBalancedJson(text, fromIndex) {
  const start = text.indexOf('{', fromIndex)
  if (start < 0) return null
  let depth = 0
  let inStr = null
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === inStr) inStr = null
    } else if (ch === '"' || ch === "'") {
      inStr = ch
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

function normNewsSlug(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

async function fetchRevivalNews(html, base) {
  const cardsBySlug = new Map()
  const scanRe = /<a\b[^>]*class\s*=\s*["'][^"']*news-feature[^"']*["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  const scanHrefFirstRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*class\s*=\s*["'][^"']*news-feature[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi
  const collect = (re) => {
    let m
    while ((m = re.exec(html)) !== null) {
      const href = m[1].trim()
      const body = m[2]
      const slug = normNewsSlug(href.replace(/^news-?/i, '').replace(/\.html$/i, ''))
      if (!slug || cardsBySlug.has(slug)) continue
      const h3 = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(body)
      const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(body)
      const title = h3 ? textOf(h3[1]) : ''
      const summary = p ? textOf(p[1]) : ''
      if (title) cardsBySlug.set(slug, { href, title, summary, date: '' })
    }
  }
  collect(scanHrefFirstRe)
  collect(scanRe)

  let releaseDate = ''
  try {
    const commonRes = await fetch(new URL('news/s31/common.js', base).toString(), {
      headers: { 'user-agent': UA },
      cf: { cacheTtl: NEWS_CACHE_SECONDS, cacheEverything: true },
    })
    if (commonRes.ok) {
      const commonJs = await commonRes.text()
      const dm = /RELEASE\s*=\s*new\s+Date\(['"]([^'"]+)['"]\)/.exec(commonJs)
      if (dm) releaseDate = normalizeDate(dm[1])
    }
  } catch {
    // optional fallback date
  }

  const cardScripts = [...new Set(html.match(/news\/[A-Za-z0-9_/-]+\/card\.js/g) || [])]
  await Promise.all(cardScripts.map(async (scriptPath) => {
    try {
      const res = await fetch(new URL(scriptPath, base).toString(), {
        headers: { 'user-agent': UA },
        cf: { cacheTtl: NEWS_CACHE_SECONDS, cacheEverything: true },
      })
      if (!res.ok) return
      const js = await res.text()
      const slug = normNewsSlug(scriptPath.replace(/^news\//, '').replace(/\/card\.js$/, ''))
      const cardIdx = js.indexOf('CARD:')
      if (cardIdx < 0) return
      const objText = extractBalancedJson(js, cardIdx)
      if (!objText) return
      const parsed = JSON.parse(objText)
      const lang = parsed.zh || parsed.en
      if (!lang?.title) return
      const startMatch = /START\s*:\s*new\s+Date\(['"]([^'"]+)['"]\)/.exec(js)
      const endMatch = /END\s*:\s*new\s+Date\(['"]([^'"]+)['"]\)/.exec(js)
      const date = startMatch ? normalizeDate(startMatch[1]) : ''
      const prev = cardsBySlug.get(slug)
      const href = prev?.href || ''
      cardsBySlug.set(slug, {
        href,
        tag: String(lang.tag || prev?.tag || '').trim(),
        title: String(lang.title).trim(),
        titleEn: String(parsed.en?.title || prev?.title || '').trim(),
        summary: String(lang.text || prev?.summary || '').trim(),
        date: date || prev?.date || '',
        start: startMatch?.[1] || null,
        end: endMatch?.[1] || null,
      })
    } catch {
      // skip malformed card
    }
  }))

  const out = []
  for (const [slug, card] of cardsBySlug.entries()) {
    if (!card.title) continue
    let url = base
    if (card.href) {
      try { url = new URL(card.href, base).toString() } catch { url = base }
    }
    const date = card.date || ((slug === 's31' || slug === 's31patch') ? releaseDate : '') || ''
    out.push({
      source: 'revival',
      sourceLabel: 'DDON Revival',
      id: slug,
      tag: card.tag || '',
      date,
      title: card.title,
      titleEn: card.titleEn || '',
      summary: card.summary,
      start: card.start || (date ? `${date}T00:00:00Z` : null),
      end: card.end || null,
      url,
    })
  }
  return out
}

async function handleNews() {
  const results = await Promise.all(
    NEWS_SOURCES.map(async (source) => {
      try {
        const res = await fetch(source.url, {
          headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': UA },
          cf: { cacheTtl: NEWS_CACHE_SECONDS, cacheEverything: true },
        })
        if (!res.ok) return { entries: [], error: `${source.label}: HTTP ${res.status}` }
        const html = await res.text()
        const parsed = parseNews(html, source.url, source)
        if (source.id === 'revival') {
          const byUrl = new Map(parsed.map((e) => [e.url, e]))
          const cards = await fetchRevivalNews(html, source.url)
          for (const c of cards) {
            if (!byUrl.has(c.url)) byUrl.set(c.url, c)
          }
          return { entries: [...byUrl.values()], error: null }
        }
        return { entries: parsed, error: null }
      } catch (err) {
        return { entries: [], error: `${source.label}: ${String(err?.message || err)}` }
      }
    }),
  )

  const entries = []
  const errors = []
  for (const row of results) {
    for (const e of row.entries) entries.push(e)
    if (row.error) errors.push(row.error)
  }
  entries.sort((a, b) => String(b.date).localeCompare(String(a.date)))

  return jsonResponse(
    { ok: true, fetchedAt: new Date().toISOString(), entries: entries.slice(0, 12), errors },
    200,
    NEWS_CACHE_SECONDS,
  )
}

async function handleLegacyBoard(request) {
  const headers = {
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET, OPTIONS' } })
  }
  headers['content-type'] = 'application/json; charset=utf-8'
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405, headers: { ...headers, allow: 'GET, OPTIONS' },
    })
  }
  try {
    const res = await fetch(LEGACY_BOARD_URL, {
      headers: { accept: 'application/json', 'user-agent': UA },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 60, '300-599': -1 } },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw new Error(`LegacyDDON HTTP ${res.status}`)
    const quests = await res.json()
    if (!Array.isArray(quests) || quests.some((row) => !Number.isSafeInteger(row?.variant_id) ||
      typeof row.quest_name !== 'string' || typeof row.target_name !== 'string')) {
      throw new Error('Invalid LegacyDDON board payload')
    }
    return new Response(JSON.stringify({ ok: true, fetchedAt: new Date().toISOString(), quests }), { headers })
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), { status: 502, headers })
  }
}

async function handleMapAsset(subpath) {
  let clean = ''
  try {
    clean = decodeURIComponent(subpath).replace(/^\/+/, '')
  } catch {
    return new Response('bad asset path', { status: 400 })
  }
  if (!clean || clean.includes('..') || clean.includes('\\') || !MAP_ASSET_ALLOW_RE.test(clean)) {
    return new Response('forbidden asset path', { status: 400 })
  }

  try {
    const res = await fetch(MAP_ASSET_RAW_BASE + clean, {
      headers: { 'user-agent': UA },
      cf: { cacheTtl: ASSET_CACHE_SECONDS, cacheEverything: true },
    })
    if (!res.ok) {
      return new Response(`upstream HTTP ${res.status}`, { status: res.status === 404 ? 404 : 502 })
    }
    const contentType = ASSET_TYPES[clean.split('.').at(-1)]
    return new Response(res.body, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': `public, max-age=${ASSET_CACHE_SECONDS}`,
      },
    })
  } catch (err) {
    return new Response(String(err?.message || err), { status: 502 })
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname === '/api/revival') return handleRevival()
    if (url.pathname === '/api/legacy') return handleLegacy()
    if (url.pathname === '/api/legacy-boardquests') return handleLegacyBoard(request)
    if (url.pathname === '/api/rising') return handleRising()
    if (url.pathname === '/api/news') return handleNews()
    if (url.pathname === '/api/metrics/ping') return handleMetricsPing(request, env, ctx)
    if (url.pathname === '/api/admin/stats') return handleAdminStats(request, env)
    if (url.pathname === '/api/build') return handleBuildCreate(request, env)
    if (url.pathname.startsWith('/api/build/')) {
      return handleBuildGet(url.pathname.slice('/api/build/'.length), env)
    }
    if (url.pathname === '/api/gallery') {
      if (request.method === 'OPTIONS') return galleryCorsPreflight()
      if (request.method === 'GET') return handleGalleryList(url, env)
      if (request.method === 'POST') return handleGalleryCreate(request, env)
      return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
        status: 405,
        headers: galleryHeaders({ allow: 'GET, POST, OPTIONS' }),
      })
    }
    if (url.pathname.startsWith('/api/gallery/')) {
      const rest = url.pathname.slice('/api/gallery/'.length).split('/')
      if (rest.length === 2) return handleGalleryItem(request, rest[0], rest[1], env, url, ctx)
      return new Response(JSON.stringify({ ok: false, error: 'invalid_params' }), {
        status: 400,
        headers: galleryHeaders(),
      })
    }
    if (url.pathname.startsWith('/api/map-asset/')) {
      return handleMapAsset(url.pathname.slice('/api/map-asset/'.length))
    }
    return new Response('not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  },
}
