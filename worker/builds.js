import { checkMethod, failure, kvReady, readBody, reply, safeEqual } from './api.js'

const BUILD_CACHE_SECONDS = 86400
const BUILD_ID_RE = /^[A-Za-z0-9_-]{6,16}$/
const BUILD_CODE_RE = /^[A-Za-z0-9._-]{4,4096}$/
export const BUILD_SERVERS = new Set(['revival', 'rising', 'legacy'])
const GALLERY_JOBS = new Set([
  'fighter', 'seeker', 'hunter', 'priest', 'shield_sage', 'sorcerer',
  'warrior', 'element_archer', 'alchemist', 'spirit_lancer', 'high_scepter',
])
const GALLERY_MAX_ITEMS = 500

async function sha256Hex(str) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str))))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function randomId(byteLen) {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

function toBase64Url(bytes) {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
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

// "!" sorts before every valid ID character, including when one ID prefixes another.
const VIEW_SUFFIX = '!views'

function viewCount(value) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

// KV lists by key, not by publication date. Count keys follow their publication
// immediately (or later on the next page). Only a publication can create a row.
async function* galleryRows(kv, server) {
  const prefix = `pub:${server}:`
  let cursor
  let row
  do {
    const page = await kv.list({ prefix, limit: 1000, cursor })
    for (const { name, metadata } of page.keys) {
      const suffix = name.slice(prefix.length)
      if (row && suffix === row.id + VIEW_SUFFIX) {
        row.v = Math.max(row.v, viewCount(metadata?.v))
        continue
      }
      if (!BUILD_ID_RE.test(suffix) || metadata?.id !== suffix || metadata.s !== server) continue
      if (row) yield row
      row = { ...metadata, v: viewCount(metadata.v) }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  if (row) yield row
}

const byUpdated = (a, b) => b.u - a.u || a.id.localeCompare(b.id)
const byViews = (a, b) => b.v - a.v || byUpdated(a, b)

async function listGallery(kv, server) {
  const items = []
  for await (const row of galleryRows(kv, server)) {
    items.push(row)
    if (items.length >= GALLERY_MAX_ITEMS * 2) {
      items.sort(byUpdated)
      items.length = GALLERY_MAX_ITEMS
    }
  }
  return items.sort(byUpdated).slice(0, GALLERY_MAX_ITEMS)
}

export async function galleryStats(kv) {
  const stats = { totalBuilds: 0, totalViews: 0, byServer: {}, topBuilds: [] }
  if (typeof kv.list !== 'function') return stats
  for (const server of BUILD_SERVERS) {
    const byServer = stats.byServer[server] = { count: 0, views: 0 }
    for await (const row of galleryRows(kv, server)) {
      byServer.count++
      byServer.views += row.v
      stats.topBuilds.push(row)
      if (stats.topBuilds.length >= 40) {
        stats.topBuilds.sort(byViews)
        stats.topBuilds.length = 20
      }
    }
    stats.totalBuilds += byServer.count
    stats.totalViews += byServer.views
  }
  stats.topBuilds = stats.topBuilds.sort(byViews).slice(0, 20)
  return stats
}

function codeFrom(body) {
  const code = typeof body?.code === 'string' ? body.code.trim() : ''
  return BUILD_CODE_RE.test(code) ? code : ''
}

function serverFrom(body) {
  return typeof body?.server === 'string' ? body.server.trim() : ''
}

async function createPublication(kv, body, server, code) {
  for (let n = 0; n < 3; n++) {
    const id = randomId(7)
    const meta = sanitizeGalleryMeta(body, id, 0)
    if (!meta) return failure('invalid_meta')
    const key = `pub:${server}:${id}`
    if (await kv.get(key) !== null) continue
    const editToken = randomId(24)
    const tokenHash = await sha256Hex(editToken)
    await kv.put(key, JSON.stringify({ id, server, code, meta, tokenHash }), { metadata: meta })
    return reply({ ok: true, id, server, meta, editToken }, 201)
  }
  return failure('id_collision', 500)
}

export async function handleGallery(request, url, env) {
  const error = checkMethod(request, ['GET', 'POST'])
  if (error) return error
  if (!kvReady(env) || (request.method === 'GET' && typeof env.BUILDS.list !== 'function')) {
    return failure('gallery_not_configured', 503, { configured: false })
  }
  try {
    if (request.method === 'GET') {
      const server = (url.searchParams.get('server') || '').trim()
      if (!BUILD_SERVERS.has(server)) return failure('invalid_server')
      const items = await listGallery(env.BUILDS, server)
      return reply({ ok: true, server, items })
    }
    const { body, error } = await readBody(request, 8192)
    if (error) return failure(error)
    const code = codeFrom(body)
    const server = serverFrom(body)
    if (!code || !BUILD_SERVERS.has(server)) return failure('invalid_payload')
    return await createPublication(env.BUILDS, body, server, code)
  } catch {
    return failure('gallery_unavailable', 500)
  }
}

// Keep view writes separate from the author's record. A delayed view must
// never overwrite an edit or bring back a deleted publication.
async function readViews(kv, key, legacyViews, increment, ctx) {
  const floor = viewCount(legacyViews)
  try {
    const counter = key + VIEW_SUFFIX
    const views = Math.max(floor, viewCount(await kv.get(counter)))
    if (!increment || views === Number.MAX_SAFE_INTEGER) return views
    const v = views + 1
    const write = kv.put(counter, String(v), { metadata: { v } }).catch(() => {})
    if (ctx?.waitUntil) ctx.waitUntil(write)
    else await write
    return v
  } catch {
    return floor
  }
}

export async function handleGalleryItem(request, server, id, env, url, ctx) {
  const error = checkMethod(request, ['GET', 'PUT', 'DELETE'], 'content-type, x-build-token')
  if (error) return error
  if (!BUILD_SERVERS.has(server) || !BUILD_ID_RE.test(id)) return failure('invalid_params')
  if (!kvReady(env)) return failure('gallery_not_configured', 503, { configured: false })
  const kv = env.BUILDS
  const key = `pub:${server}:${id}`
  const token = (request.headers.get('x-build-token') || '').trim()
  const verify = request.method === 'GET' && url.searchParams.get('verify') === '1'
  if ((verify || request.method !== 'GET') && !token) return failure('missing_token', 401)

  try {
    const raw = await kv.get(key)
    if (raw === null) return failure('not_found', 404)
    const parsed = JSON.parse(raw)
    if (request.method === 'GET' && !verify) {
      if (typeof parsed?.code !== 'string') return failure('corrupted_entry', 500)
      const v = await readViews(kv, key, parsed.meta?.v, url.searchParams.get('view') === '1', ctx)
      return reply({ ok: true, id, server, code: parsed.code, meta: { ...parsed.meta, v } })
    }

    const isAdmin = request.method === 'DELETE' && env.ADMIN_KEY && safeEqual(token, String(env.ADMIN_KEY))
    if (!isAdmin && !safeEqual(await sha256Hex(token), parsed?.tokenHash)) return failure('forbidden', 403)
    if (verify) return reply({ ok: true, verified: true, id, server })
    if (request.method === 'DELETE') {
      await kv.delete(key)
      // A leftover counter is harmless and never listed without a publication.
      await kv.delete(key + VIEW_SUFFIX).catch(() => {})
      return reply({ ok: true, id, deleted: true })
    }

    const { body, error } = await readBody(request, 8192)
    if (error) return failure(error)
    const code = codeFrom(body)
    if (!code) return failure('invalid_code')
    const views = await readViews(kv, key, parsed.meta?.v, false)
    const meta = sanitizeGalleryMeta({ ...body, server }, id, parsed.meta?.t, views)
    if (!meta) return failure('invalid_meta')
    await kv.put(key, JSON.stringify({ id, server, code, meta, tokenHash: parsed.tokenHash }), { metadata: meta })
    return reply({ ok: true, id, server, meta })
  } catch {
    return failure('gallery_unavailable', 500)
  }
}

export async function handleBuildCreate(request, env) {
  const methodError = checkMethod(request, ['POST'])
  if (methodError) return methodError
  if (!kvReady(env)) return failure('shortlink_not_configured', 503, { configured: false })
  const { body, error } = await readBody(request, 6144)
  if (error) return failure(error)
  const code = codeFrom(body)
  const server = serverFrom(body)
  if (!code || !BUILD_SERVERS.has(server)) return failure('invalid_payload')
  try {
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${server}:${code}`)),
    )
    const candidates = [
      toBase64Url(digest.subarray(0, 6)),
      toBase64Url(digest.subarray(6, 12)),
      toBase64Url(digest.subarray(0, 9)),
    ]
    for (const id of candidates) {
      const existing = await env.BUILDS.get(id)
      if (existing === null) {
        await env.BUILDS.put(id, JSON.stringify({ code, server }))
        return reply({ ok: true, id })
      }
      try {
        const parsed = JSON.parse(existing)
        if (parsed?.code === code && parsed?.server === server) return reply({ ok: true, id })
      } catch {
        // Collision with a malformed entry. Try the next candidate.
      }
    }
    return failure('id_collision', 500)
  } catch {
    return failure('shortlink_unavailable', 500)
  }
}

export async function handleBuildGet(request, id, env) {
  const error = checkMethod(request, ['GET', 'HEAD'])
  if (error) return error
  if (!BUILD_ID_RE.test(id)) return failure('invalid_id')
  if (!kvReady(env)) return failure('shortlink_not_configured', 503, { configured: false })
  try {
    const raw = await env.BUILDS.get(id)
    if (raw === null) return failure('not_found', 404)
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.code !== 'string' || !BUILD_SERVERS.has(parsed.server)) {
      return failure('corrupted_entry', 500)
    }
    const headers = { 'cache-control': `public, max-age=${BUILD_CACHE_SECONDS}` }
    const result = reply({ ok: true, id, code: parsed.code, server: parsed.server }, 200, headers)
    return request.method === 'HEAD' ? new Response(null, result) : result
  } catch {
    return failure('shortlink_unavailable', 500)
  }
}
