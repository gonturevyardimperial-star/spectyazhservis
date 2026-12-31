import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { Script } from 'node:vm'
import { serve } from '../panel.mjs'

const origin = 'https://portal.example.invalid'
const api = '/api/workspace'
const roles = ['owner', 'manager', 'editor', 'viewer']
const operators = roles.filter(role => role !== 'owner')
const digest = value => createHash('sha256').update(value).digest('hex')
const load = { op: 'load' }
const legacyMarker = 'PRIVATE_LEGACY_FINANCIAL_FIXTURE_8675309'

// Copies and version checks match the storage contract, without Redis or any
// connection to production data. A rejected request cannot alter a stored object
// by retaining a reference returned by get().
function memoryStore() {
  const values = new Map()
  let version = 0
  return {
    async touch() {},
    async get(key) { return structuredClone(values.get(key)?.data ?? null) },
    async getWithMetadata(key) { return structuredClone(values.get(key) ?? null) },
    async setJSON(key, data, { onlyIfNew, onlyIfMatch } = {}) {
      if ((onlyIfNew && values.has(key)) ||
          (onlyIfMatch && values.get(key)?.etag !== onlyIfMatch)) {
        return { modified: false }
      }
      values.set(key, { data: structuredClone(data), etag: String(++version) })
      return { modified: true }
    }
  }
}

async function fixture(t, { names = {} } = {}) {
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('External requests are disabled in workspace access tests')
  })
  t.after(() => assert.equal(network.mock.callCount(), 0, 'No external integration may run'))

  const originalEnv = process.env
  const envSecrets = Object.fromEntries([
    'STORE_KEY', 'SITE_KEY', 'CENTER_FEED_HASH_V1', 'RESEARCH_KEY_HASH', 'TG_VOICE_AUTH'
  ].map(key => [key, randomBytes(32).toString('hex')]))
  process.env = { ...originalEnv, ...envSecrets, WORKSPACE_ENABLED: '0', WORKSPACE_SHEETS_GATEWAY:'', WORKSPACE_SHEETS_AUTH:'', WORKSPACE_SHEETS_ID:'' }
  t.after(() => { process.env = originalEnv })

  const now = Math.floor(Date.now() / 1000)
  const users = Object.fromEntries(roles.map(role => [role, {
    id: 'fixture_user_' + role,
    name: names[role] ?? 'fixture_' + role,
    role,
    salt: randomBytes(16).toString('hex'),
    hash: randomBytes(64).toString('hex')
  }]))
  const cookies = Object.fromEntries(roles.map(role => [role, randomBytes(32).toString('base64url')]))
  const sessions = roles.map(role => ({ id: users[role].id, key: digest(cookies[role]), exp: now + 600 }))
  const authOnlyMarker = 'PRIVATE_AUTH_RESOURCE_FIXTURE_314159'
  const store = memoryStore()
  await store.setJSON('auth', { users: Object.values(users), sessions, resources: { privateNote: authOnlyMarker } })
  // These are synthetic legacy templates, deliberately distinguishable from the
  // new shell so an accidental fallback cannot pass as a restricted workspace.
  await store.setJSON('templates', {
    login: '<!doctype html><title>Fixture login</title><script>void 0</script>',
    dashboard: '<!doctype html><title>' + legacyMarker + '</title><script>void 0</script>',
    sidebar: '<!doctype html><title>' + legacyMarker + '</title><script>void 0</script>'
  })

  const privateValues = [
    ...Object.values(envSecrets),
    ...Object.values(users).flatMap(user => [user.salt, user.hash]),
    ...Object.values(cookies),
    ...sessions.map(session => session.key),
    authOnlyMarker,
    legacyMarker
  ]

  async function request(path, role, body, expected = 200, extraHeaders = {}) {
    const headers = new Headers({ origin, 'content-type': 'application/json', 'x-panel': 'sts' })
    if (role !== null) {
      headers.set('cookie', '__Host-sts=' + cookies[role])
      headers.set('x-sts-user', users[role].id)
    }
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (value === null) headers.delete(key)
      else headers.set(key, value)
    }
    const response = await serve(new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    }), { ip: '127.0.0.1' }, store, { origin })
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
    assert.equal(response.status, expected, role + ' ' + path + ' returned ' + response.status)
    const text = await response.text()
    const data = (response.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : text
    return { status: response.status, headers: response.headers, text, data }
  }

  return { request, store, users, cookies, now, privateValues }
}

function assertNoSecrets(text, privateValues) {
  for (const value of privateValues) {
    assert.ok(!text.includes(value), 'Response must not contain a private fixture value')
  }
  const placeholders = /__WORKSPACE_(USER|CONFIG)__|__PANEL_(USER|RESOURCES|SNAPSHOT)__|__STS_(USER|ROLES)__/
  assert.doesNotMatch(text, placeholders)
}

function assertExecutableHtml({ data, headers }) {
  assert.equal(typeof data, 'string')
  const scripts = [...data.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  assert.ok(scripts.length, 'The delivered page contains its application script')
  const policy = headers.get('content-security-policy') ?? ''
  for (const [, attributes, source] of scripts) {
    const nonce = attributes.match(/\bnonce="([^"]+)"/)?.[1]
    assert.ok(nonce, 'Every inline script has a nonce')
    assert.ok(policy.includes("'nonce-" + nonce + "'"), 'CSP permits only the delivered script nonce')
    // Parsing the emitted script checks the interpolation boundary without
    // evaluating browser code, requests, messages, or any external action.
    new Script(source)
  }
}

function clientWrite(rev, suffix) {
  return {
    op: 'upsertClient',
    rev,
    nonce: 'access_nonce_' + suffix,
    record: { id: 'client_access_' + suffix, name: 'Вымышленный клиент ' + suffix }
  }
}

test('Гость получает форму входа в workspace без учётных данных и финансового снимка', async t => {
  const { request, users, privateValues } = await fixture(t)
  const page = await request('/workspace', null)
  assert.match(page.data, /autocomplete="username"/)
  assert.match(page.data, /autocomplete="current-password"/)
  assertNoSecrets(page.data, privateValues)
  for (const user of Object.values(users)) {
    assert.ok(!page.data.includes(user.id))
    assert.ok(!page.data.includes(user.name))
  }
  assertExecutableHtml(page)
  const denied = await request(api, null, load, 401)
  assertNoSecrets(denied.text, privateValues)
})

test('Владелец, менеджер, редактор и наблюдатель получают workspace с публичной личностью', async t => {
  const { request, users, privateValues } = await fixture(t)
  for (const role of roles) {
    const page = await request('/workspace', role)
    assert.ok(page.data.includes(users[role].id), role + ' receives its own public ID')
    assert.ok(page.data.includes(users[role].name), role + ' receives its own display name')
    for (const other of roles.filter(value => value !== role)) {
      assert.ok(!page.data.includes(users[other].id), 'Other accounts are not embedded in the shell')
    }
    assertNoSecrets(page.data, privateValues)
    assertExecutableHtml(page)
  }
})

test('Основной адрес, index и sidebar выдают сотрудникам ограниченный workspace', async t => {
  const { request, users, privateValues } = await fixture(t)
  const withoutNonce = html => html.replace(/nonce="[^"]+"/g, 'nonce="TEST"')
  for (const role of operators) {
    const workspace = await request('/workspace', role)
    for (const path of ['/', '/index.html', '/sidebar', '/sidebar/']) {
      const page = await request(path, role)
      assert.equal(withoutNonce(page.data), withoutNonce(workspace.data), path + ' serves the restricted workspace')
      assert.ok(page.data.includes(users[role].id))
      assertNoSecrets(page.data, privateValues)
    }
  }
})

test('Workspace API возвращает общие записи, а сценарий и финансовую сводку только владельцу', async t => {
  const { request, privateValues } = await fixture(t)
  for (const role of roles) {
    const response = await request(api, role, load)
    const { data } = response
    assert.equal(data.rev, 0)
    assert.equal(data.role, role === 'editor' ? 'manager' : role)
    assert.equal(data.canEdit, role !== 'viewer')
    assert.equal(data.directions.length, 6)
    for (const field of ['clients', 'orders', 'materials', 'payments', 'proposals']) {
      assert.deepEqual(data[field], [], role + ' ' + field)
    }
    for (const field of ['scenario', 'summary']) {
      assert.equal(Object.hasOwn(data, field), role === 'owner', role + ' ' + field)
    }
    assertNoSecrets(response.text, privateValues)
  }
})

test('Менеджер и редактор записывают в общую базу; владелец видит обе записи', async t => {
  const { request } = await fixture(t)
  for (const [index, role] of ['manager', 'editor'].entries()) {
    const change = clientWrite(index, role)
    const { data } = await request(api, role, change)
    assert.equal(data.rev, index + 1)
    assert.ok(data.clients.some(client => client.id === change.record.id && client.name === change.record.name))
    assert.equal(Object.hasOwn(data, 'scenario'), false)
    assert.equal(Object.hasOwn(data, 'summary'), false)
  }
  const { data } = await request(api, 'owner', load)
  assert.equal(data.rev, 2)
  assert.deepEqual(data.clients.map(client => client.id).sort(), [
    'client_access_editor', 'client_access_manager'
  ])
})

test('Наблюдатель читает операционные записи, но валидный запрос записи получает 403', async t => {
  const { request } = await fixture(t)
  await request(api, 'manager', clientWrite(0, 'initial'))
  const before = (await request(api, 'viewer', load)).data
  assert.equal(before.clients.length, 1)
  await request(api, 'viewer', clientWrite(before.rev, 'forbidden'), 403)
  const after = (await request(api, 'owner', load)).data
  assert.equal(after.rev, before.rev)
  assert.deepEqual(after.clients, before.clients)
})

test('Прежние страницы и API не обходят ограничение финансов владельца', async t => {
  const { request, privateValues } = await fixture(t)
  const apiRequests = [
    ['/api/center', { op: 'load' }],
    ['/api/research', { op: 'list' }],
    ['/api/actions', { op: 'status' }],
    ['/api/live', {}],
    ['/api/watch', {}],
    ['/api/activity', {}],
    ['/api/run', { index: null, cursor: 'fixture_cursor' }],
    ['/api/orders', { op: 'list' }],
    ['/api/tasks', { ops: [] }],
    ['/api/accounts', {}]
    ,['/api/workspace-sync', {op:'sync'}]
  ]
  for (const role of operators) {
    for (const path of ['/legacy-center', '/legacy', '/voice']) {
      assertNoSecrets((await request(path, role, undefined, 403)).text, privateValues)
    }
    for (const [path, body] of apiRequests) {
      assertNoSecrets((await request(path, role, body, 403)).text, privateValues)
    }
  }
})

test('Workspace требует сессию и совпадающий X-STS-User даже при корректном JSON', async t => {
  const { request, users, store, now } = await fixture(t)
  await request(api, 'manager', load, 401, { 'x-sts-user': null })
  await request(api, 'manager', load, 401, { 'x-sts-user': users.owner.id })
  await request(api, null, load, 401, { 'x-sts-user': users.manager.id })

  const auth = await store.get('auth')
  auth.sessions.find(session => session.id === users.manager.id).exp = now - 1
  await store.setJSON('auth', auth)
  await request(api, 'manager', load, 401)

  auth.sessions = auth.sessions.filter(session => session.id !== users.editor.id)
  await store.setJSON('auth', auth)
  await request(api, 'editor', load, 401)
})

test('Сторонний Origin или Sec-Fetch-Site не позволяют читать и менять workspace', async t => {
  const { request } = await fixture(t)
  for (const headers of [
    { origin: 'https://unrelated.example.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { 'x-panel': null }
  ]) {
    await request(api, 'manager', load, 403, headers)
    await request(api, 'manager', clientWrite(0, 'crossorigin'), 403, headers)
  }
  assert.deepEqual((await request(api, 'owner', load)).data.clients, [])
  await request(api, 'manager', undefined, 405)
})

test('Имя пользователя вставляется как безопасный литерал и не закрывает script', async t => {
  const name = 'Тест </script><img src=x onerror=alert(1)> \u2028 \u2029 & "\''
  const { request, privateValues } = await fixture(t, { names: { manager: name } })
  const page = await request('/workspace', 'manager')
  const literal = JSON.stringify(name).replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
  assert.ok(page.data.includes(literal), 'The complete name is preserved inside an escaped JSON string')
  assert.ok(!page.data.includes(name))
  assert.ok(!page.data.includes('<img src=x onerror=alert(1)>'))
  assertNoSecrets(page.data, privateValues)
  assertExecutableHtml(page)
})
