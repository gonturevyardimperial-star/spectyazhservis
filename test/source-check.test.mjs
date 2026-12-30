import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import https from 'node:https'
import { gzipSync } from 'node:zlib'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { checkSource, normalizeSource } from '../source-check.mjs'

const link = 'https://example.org/report'
const publicIP = { address: '93.184.216.34', family: 4 }
const visible = 'Прайс-лист с 1 мая. Стоимость модели 12 300 ₽ за штуку с учётом доставки.'
const page = '<html><head><title>Модели &amp; цены</title><style>styles</style></head>' +
  '<body><script>scripts</script><!--comment--><div hidden>hidden</div>' +
  '<template>template</template><p>' + visible.replace('₽', '&#8381;') + '</p></body></html>'

function network(t, replies = [], lookup = async () => [publicIP]) {
  const resolve = t.mock.method(dns, 'lookup', lookup)
  const get = t.mock.method(https, 'get', (options, callback) => {
    const reply = replies.shift()
    if (reply instanceof Error) throw reply
    const { status = 200, body = page, headers = {} } = reply
    const response = Readable.from([Buffer.from(body)])
    response.statusCode = status
    response.headers = { 'content-type': 'text/html; charset=utf-8', ...headers }
    queueMicrotask(() => callback(response))
    return new EventEmitter()
  })
  return { resolve, get }
}

test('Каждый переход проверяется отдельно, запрос привязан к IP, текст очищен', async t => {
  const { resolve, get } = network(t, [
    { status: 302, headers: { location: 'https://cdn.example.org/new?utm_source=a&id=2#top', 'set-cookie': 'a=1' } },
    { status: 307, headers: { location: './latest?id=2&fbclid=b' } }, {}
  ], async host => host.startsWith('cdn.') ? [{ address: '2600::1', family: 6 }] : [publicIP])
  const result = await checkSource(link + '?gclid=a&yclid=b&_openstat=c#about')
  assert.deepEqual(result, {
    ok: true, reason: 'ok', url: 'https://cdn.example.org/latest?id=2',
    title: 'Модели & цены', excerpt: visible, content: visible, heading: ''
  })
  assert.deepEqual(resolve.mock.calls.map(c => c.arguments[0]), ['example.org', 'cdn.example.org', 'cdn.example.org'])
  assert.ok(resolve.mock.calls.every(c => c.arguments[1].all))
  const sent = get.mock.calls.map(c => c.arguments[0])
  assert.deepEqual(sent.map(r => r.hostname), [publicIP.address, '2600::1', '2600::1'])
  assert.deepEqual(sent.map(r => r.path), ['/report', '/new?id=2', '/latest?id=2'])
  for (const [i, request] of sent.entries()) {
    assert.equal(request.port, 443)
    assert.equal(request.rejectUnauthorized, true)
    assert.equal(request.agent, false)
    assert.equal(request.servername, resolve.mock.calls[i].arguments[0])
    assert.equal(request.headers.host, request.servername)
    assert.deepEqual(Object.keys(request.headers).sort(), ['accept', 'accept-encoding', 'host', 'user-agent'])
  }
})

test('Локальные имена, IP, пароли и неподходящие URL отбрасываются до DNS', async t => {
  const { resolve, get } = network(t)
  for (const url of [
    undefined, '', 'not a URL', 'file:///a', 'http://example.org', 'https://example.org:8080/a',
    'https://localhost/a', 'https://portal.internal', 'https://service.local', 'https://127.0.0.1',
    'https://[::1]/', 'https://user:pass@example.org/a', link + '?access_token=example', link + '/login',
    link + '?q=api_key%3Ddemo', link + '?url=https%3A%2F%2Fexample.org', 'https://hook.example.make.com/jobs'
  ]) {
    assert.equal(normalizeSource(url), '')
    assert.equal((await checkSource(url)).ok, false)
  }
  assert.equal(normalizeSource(link + '?utm_medium=x&id=2#top'), link + '?id=2')
  assert.equal(resolve.mock.callCount(), 0)
  assert.equal(get.mock.callCount(), 0)
})

test('Даже один локальный или служебный адрес среди ответов DNS блокирует весь запрос', async t => {
  let address
  const { get } = network(t, [], async () => [publicIP, { address }])
  for (address of [
    '0.0.0.0', '127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '169.254.0.1', '100.64.0.1',
    '192.0.2.1', '198.18.0.1', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1',
    '64:ff9b::1', '2001:db8::1', '2002::1', '3fff::1'
  ]) assert.equal((await checkSource(link)).reason, 'blocked', address)
  assert.equal(get.mock.callCount(), 0)
})

test('Переходы к закрытым адресам и цепочки длиннее трёх переходов прекращаются', async t => {
  const redirect = location => ({ status: 301, headers: { location } })
  const { get } = network(t, [
    redirect('http://example.org/'), redirect('https://cdn.example.org/'), ...Array(4).fill(redirect('/next'))
  ], async host => host.startsWith('cdn.') ? [{ address: '10.1.2.3' }] : [publicIP])
  assert.equal((await checkSource(link)).reason, 'blocked')
  assert.equal((await checkSource(link)).reason, 'blocked')
  assert.equal((await checkSource(link)).reason, 'http')
  assert.equal(get.mock.callCount(), 6)
})

test('Ошибки, заглушки, формы входа и неподдерживаемые ответы отклоняются', async t => {
  const cases = [
    [{ status: 404 }, 'http'], [{ status: 206 }, 'http'],
    [{ body: '<html><script>' + visible + '</script></html>' }, 'interstitial'],
    [{ body: page.replace('Модели &amp; цены', 'Страница не найдена') }, 'interstitial'],
    [{ body: page.replace('Модели &amp; цены', 'Sign in') }, 'interstitial'],
    [{ body: page.replace('Модели &amp; цены', 'Just a moment...') }, 'interstitial'],
    [{ body: '<html><input type="password">' + visible + '</html>' }, 'interstitial'],
    [{ body: '<html><meta http-equiv="refresh" content="0">' + visible + '</html>' }, 'interstitial'],
    [{ body: '<html>' + 'x'.repeat(100) + '</html>' }, 'interstitial'],
    [{ headers: { 'content-type': 'text/plain' } }, 'unsupported'],
    [{ headers: { 'content-type': 'application/pdf' } }, 'unsupported'],
    [{ body: '%PDF-1.6\n1 0 obj\nendobj\nstartxref\n999\n%%EOF', headers: { 'content-type': 'application/pdf' } }, 'unsupported'],
    [{ headers: { 'content-encoding': 'gzip' } }, 'unsupported'],
    [{ headers: { 'content-length': '99999999' } }, 'unsupported'],
    [{ body: Buffer.alloc(1024 * 1024 + 1) }, 'unsupported'],
    [new Error('TLS failure'), 'unavailable']
  ]
  network(t, cases.map(([reply]) => reply))
  for (const [, reason] of cases) assert.deepEqual(await checkSource(link), { ok: false, url: '', reason })
})

test('Длина текста ограничена, PDF проверяется отдельно без извлечения текста', async t => {
  const body = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
    '2 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\n'
  const pdf = body + 'xref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n' +
    'trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n' + body.length + '\n%%EOF\n'
  network(t, [
    { body: page.replace('Прайс-лист', visible.repeat(100)) },
    { body: pdf, headers: { 'content-type': 'application/pdf' } }
  ])
  assert.equal((await checkSource(link)).excerpt.length, 4000)
  assert.deepEqual(await checkSource(link), { ok: true, reason: 'ok', url: link, title: 'PDF', excerpt: '' })
})

test('Таймаут включает DNS, запоздалый ответ не запускает HTTPS', async t => {
  const pending = Promise.withResolvers()
  const { get } = network(t, [], () => pending.promise)
  assert.equal((await checkSource(link, { timeoutMs: 10 })).reason, 'timeout')
  pending.resolve([publicIP])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(get.mock.callCount(), 0)
})

test('Проверяем содержимое сжатых страниц и ограничиваем размер после распаковки', async t => {
  const headers = { 'content-encoding': 'gzip' }
  network(t, [{ body: gzipSync(page), headers }, { body: gzipSync(page.repeat(5000)), headers }])
  assert.equal((await checkSource(link)).excerpt, visible)
  assert.equal((await checkSource(link)).reason, 'unsupported')
})
