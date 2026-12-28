import labels from '../dist/site/assets/entry-labels.json' with { type: 'json' }
import { failure, reply } from './api.js'
import { BUILD_SERVERS } from './builds.js'

const CATEGORIES = ['enemies', 'materials', 'skills']
const DAY_MS = 86400000
const object = env => env.ENTRY_VIEWS.getByName('catalogue')

export async function recordEntry(env, { route, server, entry, isNav }) {
  if (!env.ENTRY_VIEWS || isNav !== false || !BUILD_SERVERS.has(server) ||
      !CATEGORIES.includes(route) || typeof entry !== 'string' || !Object.hasOwn(labels[route], entry)) return
  // The counter never receives the visitor ID, URL, notes or user-provided aliases.
  const response = await object(env).fetch('https://entries.internal/', {
    method: 'POST', body: JSON.stringify({ route, server, entry }),
  })
  if (!response.ok) throw new Error('Entry counter unavailable')
}

// Called only after /api/admin/stats has authenticated the request.
export async function entryStats(env, params) {
  const server = params.get('server') || ''
  const days = params.get('days') || '0'
  if ((server && !BUILD_SERVERS.has(server)) || !['0', '1', '7', '14'].includes(days)) return failure('invalid_filter')
  if (!env.ENTRY_VIEWS) return failure('entry_stats_not_configured', 503)
  try {
    const query = new URLSearchParams({ server, days })
    const response = await object(env).fetch('https://entries.internal/?' + query)
    if (!response.ok) return failure('entry_stats_unavailable', 503)
    const { since, rows } = await response.json()
    const rankings = Object.fromEntries(CATEGORIES.map(route => [route, []]))
    for (const { route, entry, views } of rows) {
      const label = labels[route][entry]
      const [job, name] = route === 'skills' ? (label || []) : ['', label]
      const override = route === 'materials' && (server === 'legacy' || (!server && name === entry))
        && labels.legacyMaterials[entry]
      rankings[route].push({ id: entry, name: override || name || entry, job, views })
    }
    return reply({ ok: true, since, rankings })
  } catch {
    return failure('entry_stats_unavailable', 503)
  }
}

// A single SQLite-backed Durable Object serializes all entry counters. Day 0
// is the lifetime count. The two increments in a single statement are atomic.
export class EntryViews {
  constructor(ctx) {
    this.sql = ctx.storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS entry_views (
      day INTEGER NOT NULL, route TEXT NOT NULL, server TEXT NOT NULL, entry TEXT NOT NULL,
      views INTEGER NOT NULL,
      PRIMARY KEY (day, route, server, entry)
    ) WITHOUT ROWID`)
    // A cold start should not have to scan the lifetime counters.
    this.sql.exec('CREATE TABLE IF NOT EXISTS entry_start (since TEXT NOT NULL)')
    this.since = this.sql.exec('SELECT since FROM entry_start LIMIT 1').toArray()[0]?.since || null
    this.cache = new Map()
  }

  async fetch(request) {
    const data = request.method === 'POST' ? await request.json() : null
    const now = Date.now()
    const today = Math.floor(now / DAY_MS)
    if (this.day !== today) {
      this.sql.exec('DELETE FROM entry_views WHERE day > 0 AND day < ?', today - 13)
      this.cache.clear()
      this.day = today
    }
    if (data) {
      const { route, server, entry } = data
      this.sql.exec(`INSERT INTO entry_views (day, route, server, entry, views)
        VALUES (0, ?, ?, ?, 1), (?, ?, ?, ?, 1)
        ON CONFLICT (day, route, server, entry) DO UPDATE SET views = views + 1`,
        route, server, entry, today, route, server, entry)
      if (!this.since) {
        this.since = new Date(now).toISOString()
        this.sql.exec('INSERT INTO entry_start (since) VALUES (?)', this.since)
      }
      this.cache.clear()
      return new Response(null, { status: 204 })
    }

    const params = new URL(request.url).searchParams
    const server = params.get('server')
    const days = Number(params.get('days'))
    const key = server + ':' + days
    if (!this.cache.has(key)) {
      const rows = this.sql.exec(`WITH totals AS (
          SELECT route, entry, SUM(views) AS views FROM entry_views
          WHERE day BETWEEN ? AND ? AND (? = '' OR server = ?)
          GROUP BY route, entry
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY route ORDER BY views DESC, entry) AS pos FROM totals
        )
        SELECT route, entry, views FROM ranked WHERE pos <= 10 ORDER BY route, pos`,
        days ? today - days + 1 : 0, days ? today : 0, server, server).toArray()
      this.cache.set(key, rows)
    }
    return Response.json({ since: this.since, rows: this.cache.get(key) })
  }
}
