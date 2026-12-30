import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyReport } from '../evidence.mjs'

const body = 'Проверьте тяговое усилие барабана лебёдки перед заказом.'
const ref = url => 'Источник: Тяговое усилие барабана | ' + url
const html = url => ({ ok: true, url, title: 'Паспорт лебедки', excerpt: 'Тяговое усилие барабана зависит от слоя намотки троса.' })

test('Один запрос на адрес без меток и одна ссылка на конечную страницу', async () => {
  const visited = []
  const input = [
    body, '[Паспорт](https://EXAMPLE.org/manual?utm_source=ref&id=5#intro)',
    ref('https://example.org/manual?id=5&yclid=1'),
    ref('https://example.com/copy?fbclid=1')
  ].join('\n')
  const result = await verifyReport(input, { probe: url => {
    visited.push(url)
    return html('https://example.org/doc')
  } })
  assert.deepEqual(visited, ['https://example.org/manual?id=5', 'https://example.com/copy'])
  assert.deepEqual(result.sources, ['https://example.org/doc'])
  assert.equal(result.text.match(/https:/g).length, 1)
  assert.ok(result.text.startsWith(body))
  assert.match(result.text, /цифры требуют проверки/u)
  assert.doesNotMatch(result.text, /Источник:|слоя намотки|utm_|yclid|fbclid|manual/u)
})

test('Ошибки, незнакомые схемы, голые домены и служебные цитаты не переходят в сообщение', async () => {
  const input = [
    body + ' \ue200cite\ue202turn42search0\ue201',
    'Источники:', '[1] https://example.org/missing', '[2] https://example.org/error',
    'Пример.рф/новости и news.example.com, www.example.org/test, t.me/sample',
    'ftp://example.org/doc //example.org/path tg://resolve?domain=sample',
    'https://user@example.com/ https://example.org/?token=fake https://127.0.0.1/'
  ].join('\n')
  const visited = []
  const result = await verifyReport(input, { probe: url => {
    visited.push(url)
    if (url.endsWith('error')) throw Error('преднамеренный сбой')
    return { ok: false, reason: 'missing' }
  } })
  assert.deepEqual(visited, ['https://example.org/missing', 'https://example.org/error'])
  assert.deepEqual(result.sources, [])
  assert.match(result.text, /^Источники подтвердить не удалось/u)
  assert.doesNotMatch(result.text, /example|\.рф|t\.me|turn42|127\.0|fake|:\/\//iu)
})

test('Без адресов ответ помечен как предварительный, сеть не нужна', async () => {
  let probes = 0
  const report = await verifyReport('Оценка 12.5 т на 01.02.2026.', { probe: () => { probes++ } })
  assert.equal(probes, 0)
  assert.deepEqual(report.sources, [])
  assert.match(report.text, /Источники не указаны/u)
  assert.ok(report.text.endsWith('Оценка 12.5 т на 01.02.2026.'))
})

test('Совпадение фразы обязательно, вход и заглушки не считаются источниками', async () => {
  const inputs = [
    { title: 'Вход в кабинет' }, { title: 'Сайт в разработке' },
    { excerpt: 'На странице только технические размеры лебёдки.' },
    { title: 'Заголовок', excerpt: '' }
  ]
  for (const fields of inputs) {
    const result = await verifyReport(body + '\n' + ref('https://example.org/p'), {
      probe: url => ({ ...html(url), ...fields })
    })
    assert.deepEqual(result.sources, [])
  }
})

test('Для прежнего формата нужны общие слова по теме', async () => {
  const input = body + '\nhttps://example.org/manual\nhttps://example.org/ad'
  const result = await verifyReport(input, { probe: url => url.endsWith('ad') ?
    { ok: true, url, title: 'Туризм', excerpt: 'Полезные советы перед поездкой в отпуск.' } : html(url) })
  assert.deepEqual(result.sources, ['https://example.org/manual'])
  assert.doesNotMatch(result.text, /\/ad/u)
})

test('Скобки в пути не теряются, соседние адреса проверяются отдельно', async () => {
  const first = 'https://example.org/doc_(v2)', second = 'https://example.com/doc'
  const result = await verifyReport(body + '\n[Паспорт](' + first + '),' + second, { probe: html })
  assert.deepEqual(result.sources, [first, second])
})

test('Для PDF подтверждается только доступность', async () => {
  const url = 'https://example.org/file.pdf'
  const result = await verifyReport(body + '\n' + url, {
    probe: () => ({ ok: true, url, title: 'PDF', excerpt: '' })
  })
  assert.deepEqual(result.sources, [url])
  assert.match(result.text, /только доступность/u)
  assert.doesNotMatch(result.text, /совпадение по теме/u)
})

test('Не более пяти одновременных запросов, зависший источник не теряет остальные', async () => {
  const urls = Array.from({ length: 7 }, (_, i) => 'https://example.org/' + i)
  const visited = []
  const pending = verifyReport([body, ...urls.map(ref)].join('\n'), {
    timeoutMs: 60, probe: (url, { timeoutMs }) => {
      visited.push([url, timeoutMs])
      return url === urls[0] ? new Promise(() => {}) : html(url)
    }
  })
  assert.deepEqual(visited.map(([url]) => url), urls.slice(0, 5))
  assert.ok(visited.every(([, ms]) => ms > 0 && ms <= 60))
  const result = await pending
  assert.deepEqual(result.sources, urls.slice(1, 5))
  assert.doesNotMatch(result.text, /org\/[056]/u)
})

test('Ограничение длины сохраняет целые ссылки и корректный UTF-16', async () => {
  const urls = Array.from({ length: 5 }, (_, i) => 'https://example.org/' + i + 'a'.repeat(650))
  const result = await verifyReport([body + '🎯'.repeat(1000), ...urls.map(ref)].join('\n'), { probe: html })
  assert.ok(result.text.length <= 3600 && result.text.isWellFormed())
  assert.ok(result.sources.length > 0 && result.sources.length < urls.length)
  assert.deepEqual(result.text.match(/https:\S+/gu), result.sources)
  assert.ok(result.sources.every(url => urls.includes(url)))
})
