import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { Script } from 'node:vm'
import { serve } from '../panel.mjs'
import { WORKSPACE_KEY } from '../workspace.mjs'

const origin = 'https://portal.example.invalid'
const api = '/api/workspace'
const managerApi = '/api/manager'
const roles = ['owner', 'manager', 'editor', 'viewer']
const managers = ['manager', 'editor']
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

function assertManagerPage(page) {
  assertExecutableHtml(page)
  assert.match(page.data, /<title>CRM менеджера · Спецтяжсервис<\/title>/)
  const nav = page.data.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? ''
  assert.deepEqual([...nav.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(link => link[1]).sort(), ['#clients', '#orders'])
  assert.match(nav, /Клиенты/)
  assert.match(nav, /Заказы/)
  assert.match(page.data, /Заказать материалы/)
  assert.match(page.data, /loadOrderMaterials/)
  assert.match(page.data, /saveOrderMaterials/)
  assert.doesNotMatch(page.data, /себестоим|прибыл|план затрат|оплат[ыа]|зарплат|снабжени|закупк|смет[аыу]|₽|\/api\/(supply|accounts|center|actions)|costReview|actualLabor|purchasePrice|estimatedLabor|upsertPayment|upsertMaterial|saveScenario|saveOrderCosts|order-cost-fold|floor-dialog/iu)
}

function assertManagerView(data) {
  const keys = (value, names) => assert.deepEqual(Object.keys(value).sort(), names.split(' ').sort())
  keys(data, 'rev role canEdit directions clients orders')
  assert.equal(data.role, 'manager')
  assert.equal(data.canEdit, true)
  for (const direction of data.directions) keys(direction, 'id name')
  for (const client of data.clients) keys(client, 'id name phone email')
  for (const order of data.orders) {
    keys(order, 'id number direction clientId vehicle plate vin workDescription status stage dueDate completedDate')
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

test('Гость получает форму входа в оба кабинета без учётных данных и финансового снимка', async t => {
  const { request, users, privateValues } = await fixture(t)
  for (const path of ['/workspace', '/manager']) {
    const page = await request(path, null)
    assert.match(page.data, /autocomplete="username"/)
    assert.match(page.data, /autocomplete="current-password"/)
    if (path === '/manager') {
      assert.match(page.data, /Вход для менеджера/)
      assert.match(page.data, /'\/manager','\/manager\/'[\s\S]+?includes\(location\.pathname\)[\s\S]+?location\.reload\(\)/)
      assert.doesNotMatch(page.data, /Открыть основной кабинет/)
    }
    assertNoSecrets(page.data, privateValues)
    for (const user of Object.values(users)) {
      assert.ok(!page.data.includes(user.id))
      assert.ok(!page.data.includes(user.name))
    }
    assertExecutableHtml(page)
    const denied = await request('/api'+path, null, load, 401)
    assertNoSecrets(denied.text, privateValues)
  }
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

test('Отдельный интерфейс клиентов и заказов одинаков на всех рабочих адресах менеджера', async t => {
  const { request, privateValues } = await fixture(t)
  process.env.WORKSPACE_ENABLED = '1'
  for (const role of managers) {
    for (const path of ['/manager', '/manager/', '/', '/workspace', '/workspace/', '/center', '/sidebar']) {
      const page = await request(path, role)
      assertManagerPage(page)
      assert.match(page.data, /"workspaceApi":"\/api\/manager"/)
      assertNoSecrets(page.data, privateValues)
    }
    for (const path of ['/preview/owner', '/preview/manager', '/preview/viewer']) {
      await request(path, role, undefined, 403)
    }
    for (const path of ['/api/preview-owner', '/api/preview-manager', '/api/preview-viewer', '/api/preview-supply']) {
      await request(path, role, load, 403)
    }
  }
  for (const path of ['/manager', '/preview/manager']) {
    const page = await request(path, 'owner')
    assertManagerPage(page)
    const expectedApi = path === '/manager' ? '/api/manager' : '/api/preview-manager'
    assert.ok(page.data.includes('"workspaceApi":"' + expectedApi + '"'))
    assertNoSecrets(page.data, privateValues)
  }
  assert.match((await request('/workspace', 'owner')).data, /id="order-cost-fold"/)
  await request('/manager', 'viewer', undefined, 403)
  await request(managerApi, 'viewer', load, 403)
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
    if (managers.includes(role)) assertManagerView(data)
    const common = ['clients', 'orders']
    if (!managers.includes(role)) common.push('materials', 'payments', 'proposals')
    for (const field of common) {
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

test('Оба адреса менеджера ограничивают чтение и запись, включая ответ на повтор и режим владельца', async t => {
  const { request } = await fixture(t)
  const client = clientWrite(0, 'financial')
  client.record.note = 'PRIVATE_CLIENT_NOTE'
  await request(api, 'owner', client)
  const order = {
    id: 'manager_http_order', direction: 'paint', clientId: client.record.id,
    vehicle: 'Тестовый фургон', plate: '', vin: '', status: 'draft',
    workDescription: 'Покраска', stage: '', dueDate: null, completedDate: null
  }
  const base = {
    op: 'upsertOrder', rev: 1, nonce: 'access_order_create',
    record: { ...order, price: 98765312, estimatedLabor: 45678123, actualLabor: 3500000,
      actualOther: 11000, estimatedOther: 12000, materialsComplete: true, costsComplete: true }
  }
  await request(api, 'owner', base)
  const routes = managers.flatMap(role => [api, managerApi].map(path => [path, role]))
  routes.push([managerApi, 'owner'])
  let rev = 2
  for (const [path, role] of routes) {
    const before = await request(path, role, load)
    assertManagerView(before.data)
    assert.equal(before.data.rev, rev)
    assert.equal(before.data.clients[0].name, client.record.name)
    assert.equal(before.data.orders[0].vehicle, order.vehicle)
    assert.doesNotMatch(before.text, /PRIVATE_CLIENT_NOTE|98765312|45678123/)
    for (const op of ['saveOrderCosts', 'reviewCosts', 'upsertMaterial', 'upsertPayment', 'saveScenario', 'export']) {
      await request(path, role, { op }, 403)
    }
    const update = {
      op: 'upsertOrder', rev, nonce: 'access_order_update_' + rev,
      record: { ...order, stage: 'Подготовка ' + rev }
    }
    await request(path, role, { ...update, record: { ...update.record, price: 0 } }, 403)
    const saved = await request(path, role, update)
    assertManagerView(saved.data)
    assert.equal(saved.data.rev, ++rev)
    assert.equal(saved.data.orders[0].stage, update.record.stage)
    assert.deepEqual((await request(path, role, update)).data, saved.data)
    const full = (await request(api, 'owner', load)).data
    assert.equal(full.rev, rev)
    assert.equal(full.clients[0].note, client.record.note)
    assert.equal(full.orders[0].stage, update.record.stage)
    for (const key of ['price', 'estimatedLabor', 'actualLabor', 'estimatedOther', 'actualOther', 'materialsComplete', 'costsComplete']) {
      assert.equal(full.orders[0][key], base.record[key])
    }
  }
  const preview = (await request('/api/preview-manager', 'owner', load)).data
  assertManagerView(preview)
  assert.ok(preview.orders.length > 0)
  assert.ok(!preview.orders.some(row => row.id === order.id))
})

const readMaterials = orderId => ({ op: 'loadOrderMaterials', orderId })
const writeMaterials = (rev, orderId, ...items) => ({
  op: 'saveOrderMaterials', rev, nonce: 'order_items_fixture_' + rev, record: { orderId, items }
})

async function materialFixture(t) {
  const { request, store } = await fixture(t)
  const client = clientWrite(0, 'materials')
  await request(api, 'owner', client)
  const orderId = 'materials_primary'
  const statuses = ['in_progress', 'draft', 'completed', 'cancelled']
  for (const [index, status] of statuses.entries()) {
    await request(api, 'owner', {
      op: 'upsertOrder', rev: index + 1, nonce: 'materials_order_' + index,
      record: {
        id: index ? 'materials_' + status : orderId, vehicle: 'Тестовый фургон', direction: 'paint',
        clientId: client.record.id, price: 78900123, costsComplete: false, materialsComplete: false,
        status, completedDate: status === 'completed' ? '2032-03-15' : null
      }
    })
  }
  const state = await store.get(WORKSPACE_KEY)
  const first = { id: 'manager_material_01', name: 'Эмаль', quantity: 1.25, unit: 'л', status: 'ordered' }
  const priced = {
    ...first, orderId, unitPrice: 6789123, estimatedQuantity: 2, estimatedUnitPrice: 8888123,
    importMode: 'both', note: 'PRIVATE_MATERIAL_NOTE'
  }
  state.materials.push(priced,
    { ...priced, id: 'manager_archived', name: 'PRIVATE_ARCHIVE', status: 'estimate', importMode: 'estimate_only' },
    { ...priced, id: 'manager_voided', name: 'PRIVATE_CANCELLED', status: 'cancelled' },
    { ...priced, id: 'manager_unrelated', name: 'PRIVATE_OTHER', orderId: 'materials_draft' })
  await store.setJSON(WORKSPACE_KEY, state)
  return { request, orderId, first, priced, rev: state.rev }
}

test('Материалы читаются по заказу и сохраняются в общей базе без доступа к ценам и примечаниям', async t => {
  const { request, orderId, first, priced, rev } = await materialFixture(t)
  const routes = managers.flatMap(role => [api, managerApi].map(path => [path, role]))
  routes.push([managerApi, 'owner'])
  const visible = { rev, orderId, items: [first] }
  for (const [index, [path, role]] of routes.entries()) {
    assert.deepEqual((await request(path, role, readMaterials(orderId))).data, visible)
    const item = { id: 'manager_added_' + index, name: 'Лак ' + index, quantity: 2, unit: 'л', status: 'ordered' }
    const save = writeMaterials(visible.rev, orderId, item)
    visible.rev++
    visible.items.push(item)
    assert.deepEqual((await request(path, role, save)).data, visible)
    assert.deepEqual((await request(path, role, save)).data, visible)
    assertManagerView((await request(path, role, load)).data)
  }
  const received = { ...first, status: 'received' }
  const cancelled = { ...visible.items.pop(), status: 'cancelled' }
  const save = writeMaterials(visible.rev, orderId, received, cancelled)
  visible.items[0] = received
  visible.rev++
  assert.deepEqual((await request(managerApi, 'manager', save)).data, visible)
  assert.deepEqual((await request(api, 'editor', readMaterials(orderId))).data, visible)
  const full = (await request(api, 'owner', load)).data
  assert.equal(full.rev, visible.rev)
  const original = full.materials.find(row => row.id === first.id)
  assert.equal(original.status, 'received')
  for (const key of ['unitPrice', 'estimatedQuantity', 'estimatedUnitPrice', 'note']) {
    assert.equal(original[key], priced[key])
  }
  assert.equal(full.materials.find(row => row.id === cancelled.id).status, 'cancelled')
  for (const item of visible.items.slice(1)) {
    const added = full.materials.find(row => row.id === item.id)
    assert.equal(added.orderId, orderId)
    assert.equal(added.status, item.status)
    assert.equal(added.unitPrice, null)
  }
})

test('Материалы нельзя записать от наблюдателя, переместить между заказами или изменить скрытые данные', async t => {
  const { request, orderId, first, rev } = await materialFixture(t)
  const received = { ...first, status: 'received' }
  for (const body of [readMaterials(orderId), writeMaterials(rev, orderId, received)]) {
    await request(managerApi, null, body, 401)
    await request(managerApi, 'manager', body, 401, { 'x-sts-user': null })
    await request(managerApi, 'viewer', body, 403)
    await request(api, 'viewer', body, 403)
    await request('/api/preview-manager', 'manager', body, 403)
  }
  await request(managerApi, 'manager', readMaterials('materials_unknown'), 404)
  for (const patch of [
    { id: 'manager_archived' }, { id: 'manager_voided' }, { id: 'manager_unrelated' },
    { name: 'Другая строка' }, { quantity: 50 }, { unit: 'шт' }, { unitPrice: 0 }, { note: 'Проба' }
  ]) {
    await request(managerApi, 'manager', writeMaterials(rev, orderId, { ...received, ...patch }), 403)
  }
  const newItem = { ...first, id: 'unused_material' }
  for (const status of ['completed', 'cancelled']) {
    await request(api, 'editor', writeMaterials(rev, 'materials_' + status, newItem), 409)
  }
  assert.deepEqual((await request(managerApi, 'owner', readMaterials(orderId))).data, { rev, orderId, items: [first] })
  await request(managerApi, 'manager', writeMaterials(rev, orderId, received))
  await request(api, 'editor', writeMaterials(rev + 1, orderId, { ...received, status: 'cancelled' }), 409)
  await request(managerApi, 'owner', writeMaterials(rev, orderId, newItem), 409)
  assert.deepEqual((await request(api, 'manager', readMaterials(orderId))).data, { rev: rev + 1, orderId, items: [received] })
})

test('Кабинет менеджера принимает прайс больше 64 КБ только для импорта и защищает справочник', async t => {
  const { request, store, privateValues } = await fixture(t)
  const read = { op: 'loadPurchaseBook' }
  const vendor = { id: 'fixture_vendor_01', version: 0, name: 'Учебный поставщик' }
  const created = await request(managerApi, 'manager', { op: 'saveVendor', record: vendor })
  const rows = Array.from({ length: 800 }, (_, i) => ({
    sku: 'TEST-' + i, name: 'Учебная деталь', unit: 'шт', listPrice: 100 + i
  }))
  const body = { op: 'importPriceList', vendorId: vendor.id, version: created.data.vendors[0].version, rows }
  assert.ok(Buffer.byteLength(JSON.stringify(body)) > 65536)
  await request(managerApi, 'manager', { ...body, op: 'saveCatalogItem' }, 413)
  await request(managerApi, 'viewer', body, 403)
  const imported = await request(managerApi, 'manager', body)
  assert.deepEqual(imported.data.imported, { added: rows.length, updated: 0, unchanged: 0 })
  const { data, text } = await request(managerApi, 'editor', read)
  assertNoSecrets(text, privateValues)
  assert.deepEqual(data.vendors, [{ ...vendor, version: 2, contact: '', phone: '', email: '' }])
  assert.equal(data.catalog.length, rows.length)
  assert.deepEqual(data.catalog[0], { ...rows[0], id: data.catalog[0].id, version: 1, vendorId: vendor.id })
  assert.equal(data.catalog.at(-1).listPrice, rows.at(-1).listPrice)
  await request(managerApi, 'viewer', read, 403)
  await request(managerApi, null, read, 401)
  assert.equal(await store.get(WORKSPACE_KEY), null)
})

test('Заказ материалов в режиме демонстрации виден в демо владельца и не меняет живую базу', async t => {
  const { request, orderId, first, rev } = await materialFixture(t)
  const demo = '/api/preview-manager'
  const demoId = 'demo_order_platforms'
  await request(demo, 'owner', readMaterials(orderId), 404)
  await request(managerApi, 'owner', readMaterials(demoId), 404)
  const before = (await request(demo, 'owner', readMaterials(demoId))).data
  assert.equal(before.items.length, 1)
  assert.deepEqual(Object.keys(before.items[0]).sort(), ['id', 'name', 'quantity', 'status', 'unit'])
  const item = { ...first, id: 'demo_new_material', status: 'estimate' }
  const saved = await request(demo, 'owner', writeMaterials(before.rev, demoId, item))
  assert.deepEqual(saved.data, { rev: before.rev + 1, orderId: demoId, items: [...before.items, item] })
  const previewOwner = (await request('/api/preview-owner', 'owner', load)).data
  assert.ok(previewOwner.materials.some(row => row.id === item.id && row.orderId === demoId))
  assert.deepEqual((await request(managerApi, 'manager', readMaterials(orderId))).data, { rev, orderId, items: [first] })
  assert.ok(!(await request(api, 'owner', load)).data.materials.some(row => row.id === item.id))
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
    ['/api/accounts', {}],
    ['/api/workspace-sync', {op:'sync'}]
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
  for (const path of [api, managerApi]) {
    await request(path, 'manager', load, 401, { 'x-sts-user': null })
    await request(path, 'manager', load, 401, { 'x-sts-user': users.owner.id })
    await request(path, null, load, 401, { 'x-sts-user': users.manager.id })
  }

  const auth = await store.get('auth')
  auth.sessions.find(session => session.id === users.manager.id).exp = now - 1
  await store.setJSON('auth', auth)
  await request(api, 'manager', load, 401)
  await request(managerApi, 'manager', load, 401)

  auth.sessions = auth.sessions.filter(session => session.id !== users.editor.id)
  await store.setJSON('auth', auth)
  await request(api, 'editor', load, 401)
  await request(managerApi, 'editor', load, 401)
})

test('Сторонний Origin или Sec-Fetch-Site не позволяют читать и менять workspace', async t => {
  const { request } = await fixture(t)
  for (const headers of [
    { origin: 'https://unrelated.example.invalid' },
    { 'sec-fetch-site': 'cross-site' },
    { 'x-panel': null }
  ]) {
    for (const path of [api, managerApi]) {
      await request(path, 'manager', load, 403, headers)
      await request(path, 'manager', clientWrite(0, 'crossorigin'), 403, headers)
    }
  }
  assert.deepEqual((await request(api, 'owner', load)).data.clients, [])
  await request(api, 'manager', undefined, 405)
  await request(managerApi, 'manager', undefined, 405)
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
