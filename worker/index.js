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

import { failure } from './api.js'
import { handleBuildCreate, handleBuildGet, handleGallery, handleGalleryItem } from './builds.js'
import { handleAdminStats, handleMetricsPing } from './metrics.js'

import { normalizeStatus, STATUS_URLS } from '../web/js/status.js'

const LEGACY_BOARD_URL = 'https://legacyddon.com/rpc/light-quests'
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
const UA = 'Mozilla/5.0 (compatible; ddon-hub-worker/2.0)'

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

async function handleStatus(server) {
  try {
    const res = await fetch(STATUS_URLS[server], {
      headers: { accept: 'application/json', 'user-agent': UA },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': STATUS_CACHE_SECONDS, '300-599': -1 } },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw new Error(`上游返回 HTTP ${res.status}`)
    const data = normalizeStatus(server, await res.json())
    return jsonResponse({ ok: true, ...data, fetchedAt: new Date().toISOString() }, 200, STATUS_CACHE_SECONDS)
  } catch (err) {
    return failure(String(err?.message || err), 502)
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
    if (url.pathname === '/api/revival') return handleStatus('revival')
    if (url.pathname === '/api/legacy') return handleStatus('legacy')
    if (url.pathname === '/api/legacy-boardquests') return handleLegacyBoard(request)
    if (url.pathname === '/api/rising') return handleStatus('rising')
    if (url.pathname === '/api/news') return handleNews()
    if (url.pathname === '/api/metrics/ping') return handleMetricsPing(request, env, ctx)
    if (url.pathname === '/api/admin/stats') return handleAdminStats(request, env)
    if (url.pathname === '/api/build') return handleBuildCreate(request, env)
    if (url.pathname.startsWith('/api/build/')) {
      return handleBuildGet(request, url.pathname.slice('/api/build/'.length), env)
    }
    if (url.pathname === '/api/gallery') return handleGallery(request, url, env)
    if (url.pathname.startsWith('/api/gallery/')) {
      const rest = url.pathname.slice('/api/gallery/'.length).split('/')
      if (rest.length !== 2) return failure('invalid_params')
      return handleGalleryItem(request, rest[0], rest[1], env, url, ctx)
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
