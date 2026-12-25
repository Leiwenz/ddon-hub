// A single parser for the build snapshot, the Worker and Revival quest events.
// Callers provide the network policy (cache, timeout and retry settings).
export const REVIVAL_HOME = 'https://live.ddon.org/'
const SOURCES = [
  { id: 'revival', label: 'DDON Revival', url: REVIVAL_HOME },
  { id: 'legacy', label: 'LegacyDDON', url: 'https://legacyddon.com/' },
]

function textOf(html) {
  return String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_all, code) => Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : '�')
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

function* anchors(html, base) {
  for (const [, attributes, body] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1].trim()
    if (!href || href.startsWith('#')) continue
    let url
    try { url = new URL(href, base) } catch { continue }
    if (!['https:', 'http:'].includes(url.protocol)) continue
    const classes = /\bclass\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1] || ''
    yield { url: url.href, path: url.pathname, body, classes }
  }
}

function parseHeadlines(html, source) {
  const byUrl = new Map()
  const structured = new Set()
  for (const { url, body, classes } of anchors(html, source.url)) {
    let title, date, summary
    if (/\bnews-clipping\b/i.test(classes)) {
      const time = /<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/i.exec(body)
      const headline = /<h3\b[^>]*class\s*=\s*["'][^"']*news-headline[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i.exec(body)
      const description = /<p\b[^>]*class\s*=\s*["'][^"']*news-body[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(body)
      date = normalizeDate(time?.[1] || body)
      title = textOf(headline?.[1])
      summary = textOf(description?.[1])
      if (!date || !title) continue
      structured.add(url)
    } else {
      if (structured.has(url) || !/\/news\/|[?&]news=/i.test(url)) continue
      const raw = textOf(body)
      const match = /(\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}|[A-Z][a-z]+\s+\d{1,2},\s*\d{4})/.exec(raw)
      date = normalizeDate(match?.[1])
      if (!date) continue
      title = raw.replace(match[1], ' ').replace(/\s+/g, ' ').trim()
      if (!title || title.length > 220) continue
      const repeated = /^(.{8,}?)\s*\1$/.exec(title)
      if (repeated) title = repeated[1].trim()
      if ((byUrl.get(url)?.title.length || 0) >= title.length) continue
      summary = ''
    }
    byUrl.set(url, { source: source.id, sourceLabel: source.label, date, title, summary, url })
  }
  return [...byUrl.values()]
}

function slugOf(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

// Feature links and scripts can use different separators, e.g. s31-patch vs s31/patch.
export function revivalPage(html) {
  const features = new Map()
  for (const { path, url, body, classes } of anchors(html, REVIVAL_HOME)) {
    const match = /^\/news-?([a-z0-9_/-]+)\.html$/i.exec(path)
    if (!match) continue
    const slug = slugOf(match[1])
    if (!/\bnews-feature\b/i.test(classes)) {
      if (!features.has(slug)) features.set(slug, { url })
      continue
    }
    const title = textOf(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(body)?.[1])
    const summary = textOf(/<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(body)?.[1])
    features.set(slug, { url, title, summary })
  }
  const scripts = new Map()
  for (const [, id, query] of html.matchAll(/\bnews\/([A-Za-z0-9_/-]+)\/card\.js(\?v=[\w.-]+)?/g)) {
    const slug = slugOf(id)
    if (!slug || scripts.has(slug)) continue
    scripts.set(slug, {
      slug, id, url: features.get(slug)?.url || REVIVAL_HOME,
      script: REVIVAL_HOME + 'news/' + id + '/card.js' + (query || ''),
    })
  }
  return { features, scripts: [...scripts.values()] }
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

export function parseRevivalCard(js, { id, url }) {
  if (!js) return null
  const match = /\bCARD\s*:\s*\{/.exec(js)
  if (!match) return null
  let card
  try {
    card = JSON.parse(extractBalancedJson(js, match.index))
  } catch {
    return null
  }
  const lang = card?.zh?.title ? card.zh : card?.en
  if (!lang?.title) return null
  const start = /\bSTART\s*:\s*new\s+Date\(\s*['"]([^'"]+)['"]\s*\)/.exec(js)?.[1] || null
  const end = /\bEND\s*:\s*new\s+Date\(\s*['"]([^'"]+)['"]\s*\)/.exec(js)?.[1] || null
  return {
    id, tag: String(lang.tag || '').trim(), title: String(lang.title).trim(),
    titleEn: String(card.en?.title || '').trim(), summary: String(lang.text || '').trim(),
    start, end, url,
  }
}

async function revivalNews(html, getText) {
  const { features, scripts } = revivalPage(html)
  const needsRelease = features.has('s31') || features.has('s31patch')
  const optional = async url => {
    try { return await getText(url) } catch { return '' }
  }
  const [common, cards] = await Promise.all([
    needsRelease ? optional(REVIVAL_HOME + 'news/s31/common.js') : '',
    Promise.all(scripts.map(async item => parseRevivalCard(await optional(item.script), item))),
  ])
  const release = normalizeDate(/RELEASE\s*=\s*new\s+Date\(['"]([^'"]+)['"]\)/.exec(common)?.[1])
  // Apply results in source order, independent of request completion order.
  for (const [index, card] of cards.entries()) {
    if (!card) continue
    const { slug } = scripts[index]
    const original = features.get(slug)
    features.set(slug, {
      ...card, titleEn: card.titleEn || original?.title, summary: card.summary || original?.summary,
    })
  }
  const entries = []
  for (const [id, item] of features) {
    if (!item.title) continue
    const date = normalizeDate(item.start) || (id === 's31' || id === 's31patch' ? release : '')
    entries.push({
      source: 'revival', sourceLabel: 'DDON Revival', id, date,
      title: item.title, titleEn: item.titleEn || '', tag: item.tag || '', summary: item.summary || '',
      start: item.start || null, end: item.end || null, url: item.url,
    })
  }
  return entries
}

export async function collectNews(getText) {
  const results = await Promise.all(SOURCES.map(async source => {
    try {
      const html = await getText(source.url)
      let entries = parseHeadlines(html, source)
      if (source.id === 'revival') {
        const cards = await revivalNews(html, getText)
        const urls = new Set(cards.map(card => card.url))
        // Script-only cards can share the homepage URL. Each slug is distinct.
        entries = [...cards, ...entries.filter(item => !urls.has(item.url))]
      }
      if (!entries.length) throw new Error('no news entries')
      return { entries }
    } catch (err) {
      return { entries: [], error: source.label + ': ' + String(err?.message || err) }
    }
  }))
  return {
    fetchedAt: new Date().toISOString(),
    entries: results.flatMap(r => r.entries).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12),
    errors: results.flatMap(r => r.error ? [r.error] : []),
  }
}
