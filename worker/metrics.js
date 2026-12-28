import { checkMethod, failure, kvReady, readBody, reply, safeEqual } from './api.js'
import { BUILD_SERVERS, galleryStats } from './builds.js'
import { entryStats, recordEntry } from './entry-views.js'

const METRIC_ROUTES = new Set(['home', 'hub', 'map', 'enemies', 'materials', 'craft', 'skills', 'weapons', 'armors', 'quests', 'builder'])
const METRIC_SID_RE = /^[A-Za-z0-9_-]{8,32}$/
const LIVE_WINDOW_MS = 5 * 60 * 1000
const FLUSH_INTERVAL_MS = 90 * 1000
const MAX_DAYS_KEEP = 14

// Per-isolate estimates. Keep the pending totals until their KV write succeeds.
// New pings during a flush go into the next batch, including across UTC midnight.
const liveSessions = new Map()
const seenToday = new Set()
let currentDay = ''
let lastFlush = 0
let pending = emptyBatch()
let flushing = null

function emptyBatch() {
  return { totalPv: 0, days: {}, pages: {}, pageSince: null }
}

function utcDayKey(ts) {
  return new Date(ts).toISOString().slice(0, 10)
}

// One counter per navigation. Unprefixed routes include home and older clients
// without a server. Never store the full hash, search terms or share parameters.
function addPages(prev, delta) {
  const pages = { ...prev }
  for (const [key, n] of Object.entries(delta || {})) {
    pages[key] = (pages[key] || 0) + n
  }
  return pages
}

function mergeSite(stored, ...batches) {
  const site = {
    totalPv: Number(stored?.totalPv) || 0, days: { ...stored?.days },
    pages: { ...stored?.pages }, pageSince: stored?.pageSince || null,
  }
  for (const batch of batches) {
    if (!batch) continue
    site.totalPv += batch.totalPv
    site.pages = addPages(site.pages, batch.pages)
    if (batch.pageSince && (!site.pageSince || batch.pageSince < site.pageSince)) {
      site.pageSince = batch.pageSince
    }
    for (const [day, counts] of Object.entries(batch.days)) {
      const prev = site.days[day]
      site.days[day] = {
        pv: (Number(prev?.pv) || 0) + counts.pv,
        uv: (Number(prev?.uv) || 0) + counts.uv,
        pages: addPages(prev?.pages, counts.pages),
      }
    }
  }
  for (const day of Object.keys(site.days).sort().reverse().slice(MAX_DAYS_KEEP)) delete site.days[day]
  return site
}

function pruneLive(now) {
  for (const [sid, info] of liveSessions) {
    if (info.ts < now - LIVE_WINDOW_MS) liveSessions.delete(sid)
  }
}

function mergedLive(raw, now) {
  pruneLive(now)
  const live = new Map(liveSessions)
  for (const [sid, info] of Object.entries(JSON.parse(raw || '{}') || {})) {
    if (!METRIC_SID_RE.test(sid) || !METRIC_ROUTES.has(info?.route)) continue
    if (info.ts < now - LIVE_WINDOW_MS || !Number.isFinite(info.ts)) continue
    if (info.ts > (live.get(sid)?.ts || 0)) live.set(sid, info)
  }
  return live
}

async function flushMetrics(kv, now) {
  if (flushing) return
  lastFlush = now
  flushing = pending
  pending = emptyBatch()
  try {
    if (flushing.totalPv > 0) {
      const stored = JSON.parse(await kv.get('stat:site'))
      await kv.put('stat:site', JSON.stringify(mergeSite(stored, flushing)))
    }
  } catch {
    pending = mergeSite(pending, flushing)
  } finally {
    flushing = null
  }

  try {
    const live = mergedLive(await kv.get('stat:live'), now)
    const entries = [...live].sort((a, b) => b[1].ts - a[1].ts).slice(0, 500)
    await kv.put('stat:live', JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Live sessions are refreshed independently of the committed PV/UV batch.
  }
}

export async function handleMetricsPing(request, env, ctx) {
  const ack = new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'cache-control': 'no-store',
    },
  })
  if (request.method !== 'POST') return ack
  const { body } = await readBody(request, 512)
  const sid = typeof body?.sid === 'string' ? body.sid.trim() : ''
  const route = typeof body?.route === 'string' ? body.route.trim() : ''
  if (!METRIC_SID_RE.test(sid) || !METRIC_ROUTES.has(route)) return ack
  if (body.server !== undefined && !BUILD_SERVERS.has(body.server)) return ack
  if (Object.hasOwn(body, 'entry')) {
    const write = recordEntry(env, body).catch(() => console.warn('Entry count write failed'))
    if (ctx?.waitUntil) ctx.waitUntil(write)
    else await write
    return ack
  }
  if (!kvReady(env)) return ack
  const now = Date.now()
  const day = utcDayKey(now)
  const rollover = day !== currentDay
  if (rollover) {
    currentDay = day
    seenToday.clear()
  }
  liveSessions.set(sid, { ts: now, route })
  if (body.isNav === true) {
    const counts = pending.days[day] ??= { pv: 0, uv: 0, pages: {} }
    const page = body.server && route !== 'home' ? body.server + '/' + route : route
    pending.pageSince ??= new Date(now).toISOString()
    pending.pages[page] = (pending.pages[page] || 0) + 1
    counts.pages[page] = (counts.pages[page] || 0) + 1
    pending.totalPv++
    counts.pv++
    if (!seenToday.has(sid)) {
      counts.uv++
      if (seenToday.size < 50000) seenToday.add(sid)
    }
  }
  if (!ctx?.waitUntil || rollover || now - lastFlush >= FLUSH_INTERVAL_MS ||
      (pending.totalPv >= 15 && now - lastFlush >= 1000)) {
    const p = flushMetrics(env.BUILDS, now)
    if (ctx?.waitUntil) ctx.waitUntil(p)
    else await p
  }
  return ack
}

export async function handleAdminStats(request, env) {
  const error = checkMethod(request, ['GET'], 'x-admin-key, content-type')
  if (error) return error
  if (!env?.ADMIN_KEY) return failure('admin_key_not_configured', 503, { configured: false })
  const provided = (request.headers.get('x-admin-key') || '').trim()
  if (!provided || !safeEqual(provided, String(env.ADMIN_KEY))) return failure('forbidden', 403)
  const params = new URL(request.url).searchParams
  if (params.get('entries') === '1') return entryStats(env, params)
  if (!kvReady(env)) return failure('kv_not_configured', 503)

  try {
    const now = Date.now()
    const todayKey = utcDayKey(now)
    const [rawSite, rawLive, gallery] = await Promise.all([
      env.BUILDS.get('stat:site'),
      env.BUILDS.get('stat:live'),
      galleryStats(env.BUILDS),
    ])
    const site = mergeSite(JSON.parse(rawSite), flushing, pending)
    const live = mergedLive(rawLive, now)
    const onlineByRoute = {}
    for (const info of live.values()) {
      const r = info?.route || 'home'
      onlineByRoute[r] = (onlineByRoute[r] || 0) + 1
    }

    const recentDays = Object.entries(site.days)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, MAX_DAYS_KEEP)
      .map(([date, v]) => ({ date, pv: Number(v?.pv || 0), uv: Number(v?.uv || 0) }))
    const todayStat = site.days[todayKey] || { pv: 0, uv: 0 }

    return reply({
      ok: true,
      generatedAt: new Date(now).toISOString(),
      onlineNow: live.size,
      onlineByRoute,
      today: { date: todayKey, pv: Number(todayStat.pv || 0), uv: Number(todayStat.uv || 0) },
      totalPv: Number(site.totalPv || 0),
      recentDays,
      entryRanking: Boolean(env.ENTRY_VIEWS),
      content: {
        since: site.pageSince,
        total: site.pages,
        days: Object.fromEntries(recentDays.map(({ date }) => [date, site.days[date]?.pages || {}])),
      },
      gallery,
    })
  } catch {
    return failure('stats_unavailable', 500)
  }
}
