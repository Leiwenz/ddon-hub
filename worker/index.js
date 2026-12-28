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
 *   - GET /api/admin/stats   : 仅限站长凭 X-Admin-Key（env.ADMIN_KEY）读取全站 PV/UV、内容浏览排行、实时在线与配装统计
 *
 * 其余路径由静态资源 assets.directory 直接响应，不会进入此 Worker。
 */

import { collectNews } from '../src/news-parser.mjs'
import { failure } from './api.js'
import { handleBuildCreate, handleBuildGet, handleGallery, handleGalleryItem } from './builds.js'
import { handleAdminStats, handleMetricsPing } from './metrics.js'
import { normalizeStatus, STATUS_URLS } from '../web/js/status.js'
export { EntryViews } from './entry-views.js'
import { recordPublication } from './entry-views.js'

const LEGACY_BOARD_URL = 'https://legacyddon.com/rpc/light-quests'
const MAP_ASSET_RAW_BASE = 'https://raw.githubusercontent.com/edelarrow/ddo-map-viewer-normal-channels/main/'
const MAP_ASSET_ALLOW_RE =
  /^(?:images\/maps\/[a-zA-Z0-9_.-]+\.(?:png|webp|jpg)|images\/icons\/(?:large|small)\/ii\d{6}\.png|images\/icon-job_[a-z]+\.png|resources\/(?:enemyPositions\/\d+\.json|poi-icons\/[a-zA-Z0-9_.-]+\.png|[a-zA-Z0-9_.-]+\.json))$/
const ASSET_TYPES = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', json: 'application/json; charset=utf-8' }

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

async function handleNews() {
  const result = await collectNews(async url => {
    const res = await fetch(url, {
      headers: { 'user-agent': UA },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': NEWS_CACHE_SECONDS, '300-599': -1 } },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  })
  if (!result.entries.length) return failure('news_unavailable', 502, result)
  return jsonResponse({ ok: true, ...result }, 200, result.errors.length ? 30 : NEWS_CACHE_SECONDS)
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
      const result = await handleGalleryItem(request, rest[0], rest[1], env, url, ctx)
      const view = request.method === 'GET' && url.searchParams.get('view') === '1' && url.searchParams.get('verify') !== '1'
      if (result.ok && env.ENTRY_VIEWS && (view || request.method === 'DELETE')) {
        const write = recordPublication(env, rest[0], rest[1], view ? 'POST' : 'DELETE')
          .catch(() => console.warn('Publication count update failed'))
        if (ctx?.waitUntil) ctx.waitUntil(write)
        else await write
      }
      return result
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
