import dns from 'node:dns/promises'
import https from 'node:https'
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib'
import { BlockList, isIP } from 'node:net'

const fail = reason => ({ ok: false, url: '', reason })
const redirects = new Set([301, 302, 303, 307, 308])
const special = new BlockList()
for (const subnet of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '168.63.129.16/32',
  '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.31.196.0/24',
  '192.52.193.0/24', '192.88.99.0/24', '192.168.0.0/16', '192.175.48.0/24',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16', '2620:4f:8000::/48', '3fff::/20'
]) {
  const [address, bits] = subnet.split('/')
  special.addSubnet(address, Number(bits), isIP(address) === 6 ? 'ipv6' : 'ipv4')
}
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

function publicAddress({ address }) {
  if (isIP(address) === 4) return !special.check(address)
  return isIP(address) === 6 && !address.includes('%') &&
    globalV6.check(address, 'ipv6') && !special.check(address, 'ipv6')
}

function target(input, base) {
  if (typeof input !== 'string' || !input || input.length > 4096 || /[\s\\\p{Cc}]/u.test(input) ||
      (!base && !/^[a-z]+:\/\/[^/]/i.test(input))) return fail('invalid')
  const url = URL.parse(input, base)
  if (!url) return fail('invalid')
  const host = url.hostname
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 4096 ||
      host.length > 253 || !host.includes('.') || isIP(host) ||
      /\.(?:localhost|local|internal|localdomain|home|lan|corp|intranet|arpa|test|invalid|example|onion)$/i.test(host) ||
      !host.split('.').every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label))) return fail('blocked')
  if (/(?:^|\.)(?:api\.telegram\.org|hook(?:\.\w+)?\.make\.com|hooks\.zapier\.com|script\.google\.com)$/i.test(host)) return fail('blocked')
  url.hash = ''
  for (const key of new Set(url.searchParams.keys())) {
    if (/^(?:utm_.*|gclid|yclid|fbclid|_openstat)$/i.test(key)) url.searchParams.delete(key)
    else if (/(?:token|secret|password|passwd|api[_-]?key|session|signature|^auth(?:orization)?$|^key$|^sid$|^sig$)/i.test(key)) return fail('blocked')
  }
  if (/\/(?:login|signin|sign-in|auth|captcha)(?:[/.]|$)/i.test(url.pathname)) return fail('interstitial')
  for (const [key, value] of url.searchParams) {
    if (/(?:\/\/|%2f%2f|(?:secret|token|password|api[_-]?key|session|signature|auth|sig|key)\s*(?:=|%3d))/i.test(key + '=' + value)) return fail('blocked')
  }
  return url
}

// Syntactic filtering only. checkSource also verifies DNS and the document.
export function normalizeSource(input) {
  return target(input).href || ''
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rub: '₽' }
function clean(text, limit) {
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,12});/gi, (match, key) => {
    if (key[0] !== '#') return Object.hasOwn(entities, key.toLowerCase()) ? entities[key.toLowerCase()] : match
    const hex = key[1].toLowerCase() === 'x'
    const n = parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10)
    return n <= 0x10ffff ? String.fromCodePoint(n) : ' '
  }).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, limit).toWellFormed()
}

// Extract plain text only. Never render the remote page, load assets or run scripts.
function article(html) {
  const parts = [], titles = [], headings = []
  let head = false, inTitle = false, inHeading = false, skip = '', depth = 0, offset = 0, hasContent = false
  let passwordForm = false
  const tags = /<!--[\s\S]*?(?:-->|$)|<(!|\/?)([a-z][\w:-]{0,40})(?=[\s/>])[^<>]*>/gi
  for (const { index, 0: tag, 1: prefix, 2: name } of html.matchAll(tags)) {
    if (!skip && (inTitle || !head)) {
      const segment = html.slice(offset, index)
      ;(inTitle ? titles : parts).push(segment)
      if (inHeading) headings.push(segment)
    }
    offset = index + tag.length
    if (!name || prefix === '!') continue
    const kind = name.toLowerCase(), closing = prefix === '/'
    if (skip) {
      if (kind === skip && closing && --depth === 0) skip = ''
      else if (kind === skip && !closing && skip !== 'script' && skip !== 'style') depth++
      continue
    }
    if (kind === 'head') head = !closing
    if (kind === 'title') inTitle = !closing
    if (kind === 'h1') inHeading = !closing
    if (closing) continue
    if (kind === 'body') head = inTitle = false
    if (kind === 'meta' && /\shttp-equiv\s*=\s*['"]?refresh\b/i.test(tag)) return null
    if (kind === 'input' && /\stype\s*=\s*['"]?password\b/i.test(tag)) passwordForm = true
    if (/^(html|body|article|main|h1|p)$/.test(kind)) hasContent = true
    if (/^(script|style|template|noscript|svg|iframe|canvas)$/.test(kind) ||
        (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(kind) &&
         /\s(?:hidden\b|aria-hidden\s*=\s*["']?true)|(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(tag))) {
      skip = kind
      depth = 1
    }
  }
  if (!skip && !head && !inTitle) parts.push(html.slice(offset))
  const title = clean(titles.join(' '), 200), excerpt = clean(parts.join(' '), 4000)
  if (!hasContent || excerpt.length < 40 || (passwordForm && excerpt.length < 500) ||
      new Set(excerpt.toLowerCase().match(/\p{L}/gu)).size < 6) return null
  const start = title + ' ' + excerpt.slice(0, 500)
  if (/access denied|just a moment|checking your browser|captcha|are you a robot|verify (?:that )?you are human|page not found|site (?:is )?under construction|enable javascript|service unavailable|too many requests|sign in to continue/i.test(start)) return null
  if (/доступ (?:ограничен|запрещ[её]н)|страница не найдена|проверка браузера|вы не робот|капч[ау]|сайт (?:находится )?в разработке|требуется авторизация|временно недоступен|домен припаркован/i.test(start)) return null
  if (/^(?:sign[ -]?in|log[ -]?in|вход|авторизация|войдите|ошибка|error|40[01349]|5\d\d)(?:\s|$|[.:|—-])/i.test(title || excerpt)) return null
  // A long navigation menu can precede the item description.
  return { title, excerpt, heading: clean(headings.join(' '), 280), content: clean(parts.join(' '), 32000) }
}

async function documentText(response) {
  const type = response.headers['content-type'] || ''
  const mime = type.split(';')[0].trim().toLowerCase()
  const pdf = mime === 'application/pdf'
  if (!pdf && mime !== 'text/html' && mime !== 'application/xhtml+xml') return fail('unsupported')
  const encoding = (response.headers['content-encoding'] || 'identity').toLowerCase()
  const decoders = new Map([['gzip', gunzipSync], ['deflate', inflateSync], ['br', brotliDecompressSync]])
  if (encoding !== 'identity' && !decoders.has(encoding)) return fail('unsupported')
  const limit = pdf ? 4 * 1024 * 1024 : 1024 * 1024
  if (Number(response.headers['content-length']) > limit) return fail('unsupported')
  const chunks = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (size > limit) return fail('unsupported')
    chunks.push(chunk)
  }
  let bytes = Buffer.concat(chunks)
  if (encoding !== 'identity') {
    try { bytes = decoders.get(encoding)(bytes, { maxOutputLength: limit }) }
    catch { return fail('unsupported') }
  }
  if (pdf) {
    const header = bytes.subarray(0, 1024).toString('latin1')
    const tail = bytes.subarray(-1024).toString('latin1')
    const offset = Number(tail.match(/startxref\s+(\d+)\s+%%EOF\s*$/)?.[1])
    if (!/^%PDF-(?:1\.[0-7]|2\.0)\s/.test(header) || !/\d+\s+\d+\s+obj\b/.test(header) ||
        !offset || !/^(?:xref|\d+\s+\d+\s+obj)\b/.test(bytes.subarray(offset, offset + 64).toString('latin1')) ||
        /\/Encrypt\b/.test(tail)) return fail('unsupported')
    return { title: 'PDF', excerpt: '' }
  }
  const charset = type.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] ||
    bytes.subarray(0, 2048).toString('latin1').match(/<meta\s+[^>]*charset\s*=\s*["']?([\w-]+)/i)?.[1] || 'utf-8'
  let html
  try { html = new TextDecoder(charset, { fatal: true }).decode(bytes) }
  catch { return fail('unsupported') }
  if (html.includes('\0')) return fail('unsupported')
  return article(html) || fail('interstitial')
}

async function inspect(input, signal) {
  let url
  for (let hop = 0; hop <= 3; hop++) {
    url = target(input, url)
    if (url.ok === false) return url
    const addresses = await dns.lookup(url.hostname, { all: true, order: 'ipv4first' })
    signal.throwIfAborted()
    if (!addresses.length) return fail('unavailable')
    if (!addresses.every(publicAddress)) return fail('blocked')
    // Pin the checked IP for TCP, retaining the original name for SNI, TLS validation and Host.
    const response = await new Promise((resolve, reject) => {
      https.get({
        hostname: addresses[0].address, servername: url.hostname, port: 443, path: url.pathname + url.search,
        agent: false, rejectUnauthorized: true, signal, maxHeaderSize: 16384,
        headers: { host: url.hostname, accept: 'text/html, application/xhtml+xml, application/pdf', 'accept-encoding': 'gzip, deflate, br', 'user-agent': 'STS-SourceVerifier/1.0' }
      }, resolve).on('error', reject)
    })
    try {
      if (redirects.has(response.statusCode)) {
        input = response.headers.location
        continue
      }
      if (response.statusCode !== 200) return fail('http')
      const doc = await documentText(response)
      if (doc.ok === false) return doc
      return { ok: true, url: url.href, reason: 'ok', ...doc, title: doc.title || url.hostname }
    } finally { response.destroy() }
  }
  return fail('http')
}

export async function checkSource(url, { timeoutMs = 5000 } = {}) {
  const controller = new AbortController()
  let timer
  // One deadline for DNS, all redirects, TLS and the complete response body.
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(fail('timeout'))
    }, Math.min(timeoutMs, 10000))
  })
  try { return await Promise.race([inspect(url, controller.signal), deadline]) }
  catch { return fail(controller.signal.aborted ? 'timeout' : 'unavailable') }
  finally { clearTimeout(timer) }
}
