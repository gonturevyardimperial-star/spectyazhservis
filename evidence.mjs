import { checkSource, normalizeSource } from './source-check.mjs'

// Telegram also turns bare host names into links. Only rebuild links from verified URLs.
const address = /(?:[a-z][a-z0-9+.-]{0,20}:\/\/|\/\/|(?:mailto|tel|tg):)[^\s<>"«»]+|(?<![\p{L}\p{N}_-])(?:[\p{L}\d%._+-]+@)?(?:(?:[\p{L}\p{N}_-]+[.。．｡])+(?:xn--[\w-]+|\p{L}{2,})|(?:\d{1,3}\.){3}\d{1,3})(?:[/?#:][^\s<>"«»]*)?|@[a-z\d_]{4,}/giu
const plain = s => s.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const ignored = new Set('источник источники данные сайт странице страница официальный подробнее ссылка купить цена стоимость наличии наличие результат поиск информация интернет'.split(' '))
const terms = s => new Set(plain(s).split(' ').filter(w => w.length >= 4 && /\p{L}/u.test(w) && !ignored.has(w)).map(w => w.slice(0, 6)))

// A shared brand is not a match for the requested part. Check whole
// identifiers, never a partial number, catalogue sidebar or tracking query.
const partsIn = text => Array.from(text.matchAll(/(?:артикул(?:ы|а)?|арт\.|маркировка|номер детали|код товара|каталожный номер|part (?:number|no\.?)|sku)\s*[:№#—–-]?\s*([\p{L}\d][\p{L}\d-]{2,36})/giu),
  m => m[1].toLowerCase()).filter(x => /\d/u.test(x))
const exact = (text, phrase) => (' ' + plain(text) + ' ').includes(' ' + plain(phrase) + ' ')
const cleanBody = text => text.replace(/\*\*/g, '').replace(/[ \t]+\([ \t]*$/gm, '').replace(/^\s*(?:источники?|ссылки)\s*:\s*$/gimu, '').replace(/\n{3,}/g, '\n\n').trim()

// An older report may have matched a brand without verifying the SKU.
export function presentReport({result = '', sources, sourceVersion}) {
  if (sourceVersion === 2 || !sources) return { result, sources }
  const text = cleanBody(result)
  if (sources.length && partsIn(text).length) {
    return { result: 'Архивный отчёт. Артикул не сверялся. Ссылки скрыты. Проверьте более свежий ответ.\n\n' +
      text.split('Проверены доступность страниц')[0].replace(address, '').trim(), sources: [] }
  }
  return { result: text, sources }
}

function related({ title = '', heading = '', excerpt = '', content = excerpt, url }, quote, { topic, codes, body }) {
  const blocked = /^(?:вход|авторизация|войдите|войти|sign in|log ?in|access denied|страница не найдена|404|домен (?:продается|припаркован)|сайт (?:в разработке|временно недоступен)|captcha)(?: |$)/u
  if (!excerpt || blocked.test(plain(title)) || blocked.test(plain(excerpt))) return false
  const page = plain([title, heading, content].join(' '))
  const shared = terms(page).intersection(topic).size
  if (codes.length) {
    const path = decodeURIComponent(new URL(url).pathname)
    const head = [title, heading, path].join(' ')
    const product = (heading || title).trim()
    const offset = product ? content.indexOf(product) : -1
    const detail = offset < 0 ? excerpt : content.slice(offset, offset + 1600)
    if (!codes.some(code => exact(head, code) || exact(detail, code))) return false
  }
  // Old workers may only supply a URL. Require two different topical words in that case.
  if (!quote) return shared >= 2 || (codes.length && shared >= 1)
  if (!exact(page, quote)) return false
  // A short model such as "AB XZ 14" can have no long words at all.
  const model = plain(quote).match(/(?:^| )((?:[a-zа-я]{2,10} ){1,3}\d{1,5})(?= |$)/u)?.[1]
  if (model && exact(body, model)) return true
  return terms(quote).size >= 2 && (shared >= 2 || terms(quote).intersection(topic).size >= 1 ||
    (codes.length && shared >= 1))
}

function extract(text) {
  const candidates = new Map(), lines = []
  let seen = false
  for (const raw of text.replace(/\*\*/g, '').replace(/\ue200[^\ue201\n]*\ue201/gu, '').split(/\r?\n/)) {
    const ref = raw.match(/^\s*(?:[-•*]|\d+[.)])?\s*источник\s*:\s*([^|\n]+)\|/iu)
    const quote = ref?.[1].trim() || ''
    const line = raw.replace(/\[([^\]\n]*)\]\((?=https?:\/\/)/giu, (_, label) => /^\d+$/.test(label) ? ' ' : label + ' ')
      .replace(/[,;](?=https?:\/\/)/gi, ' ')
      .replace(address, token => {
        seen = true
        let value = token.replace(/[.,;:!?…\]}]+$/u, '')
        // A final ")" can close either the path itself or a Markdown link.
        let extra = value.split(')').length - value.split('(').length
        while (extra-- > 0 && value.endsWith(')')) value = value.slice(0, -1)
        const url = normalizeSource(value)
        if (url && !candidates.get(url) && (candidates.size < 5 || candidates.has(url))) candidates.set(url, quote)
        return ''
      }).replace(/\(\s*\)|\[\s*\]|\[\d+\]/g, '').replace(/[ \t]+/g, ' ').replace(/ ([.,;!?])/g, '$1').trim()
    const emptyPageLabel = /^(?:[-•*–—]\s*|\d+[.)]\s*)?прямая\s+страница\s*:\s*$/iu.test(line)
    if (ref || emptyPageLabel || /^(?:источники?|ссылк[аи]|сайты?)\s*[:.]?$/iu.test(line) || (line && /^(?:\d+[.)]|[^\p{L}\p{N}])*$/u.test(line))) continue
    lines.push(line)
  }
  return { body: cleanBody(lines.join('\n')), candidates, seen }
}

async function checkPages(candidates, topic, probe, timeoutMs) {
  const pages = [], until = performance.now() + timeoutMs
  let timer
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, timeoutMs) })
  const jobs = [...candidates].map(async ([url, quote], i) => {
    try {
      const left = Math.ceil(until - performance.now())
      if (left <= 0) return
      const page = await probe(url, { timeoutMs: left })
      if (performance.now() > until || page?.ok !== true) return
      const final = normalizeSource(page.url)
      const pdf = page.title === 'PDF' && page.excerpt === ''
      if (!final || !(pdf ? !topic.codes.length : related(page, quote, topic))) return
      const label = !pdf && quote && quote.length <= 95 && quote.split(/\s+/).length <= 8 &&
        /^[\p{L}\p{N} ()+«»%:–—,-]+$/u.test(quote) ? quote : ''
      pages[i] = { url: final, pdf, label }
    } catch { /* A failed check cannot approve a link or suppress the other sources. */ }
  })
  await Promise.race([Promise.all(jobs), deadline])
  clearTimeout(timer)
  return pages.filter(Boolean)
}

export async function verifyReport(text, { probe = checkSource, timeoutMs = 4300 } = {}) {
  const { body, candidates, seen } = extract(text)
  const codes = partsIn(body)
  const pages = await checkPages(candidates, { body, topic: terms(body), codes }, probe, timeoutMs)
  const sources = [], lines = []
  const priceWarning = 'Цены и наличие не подтверждены.'
  // Count successful candidate checks before deduplicating final URLs or
  // shortening the displayed source list. Neither step is a failed check.
  const partialPrefix = pages.length < candidates.size ?
    'Ответ предварительный. Проверка источников частичная: проверку прошли ' + pages.length +
      ' из ' + candidates.size + ' проверяемых ссылок. ' + priceWarning + '\n\n' : ''
  let pdf = false, html = false, room = 3600 - 200 - partialPrefix.length - Math.min(800, body.length)
  for (const page of pages) {
    const line = (page.label ? '«' + page.label + '»\n' : '') + page.url
    if (sources.includes(page.url) || line.length + 1 > room) continue
    sources.push(page.url)
    lines.push(line)
    room -= line.length + 1
    if (page.pdf) pdf = true
    else html = true
  }
  const warning = codes.length ? 'Не удалось сверить артикул с источником.' : seen ? 'Источники подтвердить не удалось.' : 'Источники не указаны.'
  const prefix = sources.length ? partialPrefix :
    warning + ' Ответ предварительный и требует проверки. ' + priceWarning + '\n\n'
  const footer = sources.length ? '\n\n' +
    (html ? 'Проверены доступность страниц и совпадение по теме. ' : '') +
    (pdf ? 'Для PDF проверена только доступность. ' : '') +
    (prefix ? '' : priceWarning + ' ') +
    'Факты и цифры требуют проверки.\n' + lines.join('\n') : ''
  const limit = 3600 - prefix.length - footer.length
  const summary = body.length <= limit ? body : body.slice(0, limit - 1).replace(/[\ud800-\udbff]$/, '') + '…'
  return { text: (prefix + summary + footer).trim(), sources }
}
