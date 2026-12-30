import { checkSource, normalizeSource } from './source-check.mjs'

// Telegram also turns bare host names into links. Only rebuild links from verified URLs.
const address = /(?:[a-z][a-z0-9+.-]{0,20}:\/\/|\/\/|(?:mailto|tel|tg):)[^\s<>"«»]+|(?<![\p{L}\p{N}_-])(?:[\p{L}\d%._+-]+@)?(?:(?:[\p{L}\p{N}_-]+[.。．｡])+(?:xn--[\w-]+|\p{L}{2,})|(?:\d{1,3}\.){3}\d{1,3})(?:[/?#:][^\s<>"«»]*)?|@[a-z\d_]{4,}/giu
const plain = s => s.toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const ignored = new Set('источник источники данные сайт странице страница официальный подробнее ссылка купить цена стоимость наличии наличие результат поиск информация интернет'.split(' '))
const terms = s => new Set(plain(s).split(' ').filter(w => w.length >= 4 && /\p{L}/u.test(w) && !ignored.has(w)).map(w => w.slice(0, 6)))

function related({ title = '', excerpt = '' }, quote, topic) {
  const blocked = /^(?:вход|авторизация|войдите|войти|sign in|log ?in|access denied|страница не найдена|404|домен (?:продается|припаркован)|сайт (?:в разработке|временно недоступен)|captcha)(?: |$)/u
  if (!excerpt || blocked.test(plain(title)) || blocked.test(plain(excerpt))) return false
  const page = plain(title + ' ' + excerpt)
  const shared = terms(page).intersection(topic).size
  // Old workers may only supply a URL. Require two different topical words in that case.
  if (!quote) return shared >= 2
  return terms(quote).size >= 2 && (' ' + page + ' ').includes(' ' + plain(quote) + ' ') &&
    (topic.size < 3 || shared > 0)
}

function extract(text) {
  const candidates = new Map(), lines = []
  let seen = false
  for (const raw of text.replace(/\ue200[^\ue201\n]*\ue201/gu, '').split(/\r?\n/)) {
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
    if (ref || /^(?:источники?|ссылк[аи]|сайты?)\s*[:.]?$/iu.test(line) || (line && /^(?:\d+[.)]|[^\p{L}\p{N}])*$/u.test(line))) continue
    lines.push(line)
  }
  return { body: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), candidates, seen }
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
      if (final && (pdf || related(page, quote, topic))) pages[i] = { url: final, pdf }
    } catch { /* A failed check cannot approve a link or suppress the other sources. */ }
  })
  await Promise.race([Promise.all(jobs), deadline])
  clearTimeout(timer)
  return pages.filter(Boolean)
}

export async function verifyReport(text, { probe = checkSource, timeoutMs = 4300 } = {}) {
  const { body, candidates, seen } = extract(text)
  const pages = await checkPages(candidates, terms(body), probe, timeoutMs)
  const sources = []
  let pdf = false, html = false, room = 3600 - 200 - Math.min(800, body.length)
  for (const page of pages) {
    if (sources.includes(page.url) || page.url.length + 1 > room) continue
    sources.push(page.url)
    room -= page.url.length + 1
    if (page.pdf) pdf = true
    else html = true
  }
  const warning = seen ? 'Источники подтвердить не удалось.' : 'Источники не указаны.'
  const prefix = sources.length ? '' : warning + ' Ответ предварительный и требует проверки.\n\n'
  const footer = sources.length ? '\n\n' +
    (html ? 'Проверены доступность страниц и совпадение по теме. ' : '') +
    (pdf ? 'Для PDF проверена только доступность. ' : '') +
    'Факты и цифры требуют проверки.\n' + sources.join('\n') : ''
  const limit = 3600 - prefix.length - footer.length
  const summary = body.length <= limit ? body : body.slice(0, limit - 1).replace(/[\ud800-\udbff]$/, '') + '…'
  return { text: (prefix + summary + footer).trim(), sources }
}
