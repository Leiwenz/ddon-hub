// Common response and request handling for the KV-backed endpoints.
export function reply(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      ...headers,
    },
  })
}

export function failure(error, status = 400, fields = {}) {
  return reply({ ok: false, error, ...fields }, status)
}

export function checkMethod(request, methods, headers = 'content-type') {
  const allow = [...methods, 'OPTIONS'].join(', ')
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': allow,
        'access-control-allow-headers': headers,
        'cache-control': 'no-store',
      },
    })
  }
  if (!methods.includes(request.method)) {
    return reply({ ok: false, error: 'Method not allowed' }, 405, { allow })
  }
  return null
}

export function kvReady(env) {
  return typeof env?.BUILDS?.get === 'function' && typeof env.BUILDS.put === 'function'
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// Limit the actual stream as well as a declared Content-Length.
export async function readBody(request, maxBytes) {
  if (Number(request.headers.get('content-length')) > maxBytes) return { error: 'payload_too_large' }
  if (!request.body) return { error: 'invalid_payload' }
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes) {
        await reader.cancel()
        return { error: 'payload_too_large' }
      }
      text += decoder.decode(value, { stream: true })
    }
    return { body: JSON.parse(text + decoder.decode()) }
  } catch {
    return { error: 'invalid_payload' }
  } finally {
    reader.releaseLock()
  }
}
