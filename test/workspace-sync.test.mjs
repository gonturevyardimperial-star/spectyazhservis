import test from 'node:test'
import assert from 'node:assert/strict'
import { WORKSPACE_KEY, DIRECTIONS, workspaceView } from '../workspace.mjs'
import { WORKSPACE_MIRROR_KEY, buildWorkspaceProjection, integrationStatus, syncWorkspace } from '../workspace-sync.mjs'

const clone = value => structuredClone(value)
const gateway = 'https://hook.eu1.make.com/' + 'a'.repeat(32)
const secret = 'synthetic-only-' + 'b'.repeat(40)
const spreadsheetId = 'synthetic_spreadsheet'
const sheets = ['CRM · Клиенты', 'CRM · Заказы', 'CRM · Материалы', 'CRM · Себестоимость', 'CRM · Оплаты', 'CRM · Предложения', 'CRM · План', 'CRM · Синхронизация']

function memoryStore(initial = {}) {
  const values = new Map(Object.entries(initial).map(([key, data], index) => [key, { etag: String(index + 1), data: clone(data) }]))
  let sequence = 100
  return {
    async get(key) { return clone(values.get(key)?.data ?? null) },
    async getWithMetadata(key) { return clone(values.get(key) ?? null) },
    async setJSON(key, data, { onlyIfNew, onlyIfMatch } = {}) {
      if (onlyIfNew && values.has(key) || onlyIfMatch && values.get(key)?.etag !== onlyIfMatch) return { modified: false }
      values.set(key, { etag: String(++sequence), data: clone(data) })
      return { modified: true }
    }
  }
}

function order(overrides = {}) {
  return {
    id: 'order_test_01', number: 'А001', direction: 'paint', clientId: 'client_test_01', vehicle: 'Вымышленная машина', plate: '', vin: '', workDescription: 'Тестовая покраска',
    status: 'completed', price: 123456, estimatedLabor: 10000, actualLabor: 12000, estimatedOther: 0, actualOther: 0,
    costsComplete: true, materialsComplete: true, dueDate: '2027-01-03', completedDate: '2027-01-03', purchasePrice: null, purchaseDate: null,
    openingPaid: 50000, reviewNotes: ['Вымышленное замечание'], ...overrides
  }
}

function state() {
  return {
    schema: 1, rev: 12, updatedAt: 1798765200,
    clients: [{ id: 'client_test_01', name: '=1+1', phone: '+70000000000', email: 'fixture@example.invalid', note: 'Только вымышленные данные' }],
    orders: [order(), order({ id: 'order_test_02', number: 'А002', direction: 'resale', clientId: null, status: 'ready', completedDate: null, purchasePrice: 90000000, purchaseDate: '2027-01-02', openingPaid: 0 })],
    materials: [{ id: 'material_test_01', orderId: 'order_test_01', name: 'Тестовый грунт', quantity: 1.5, unit: 'л', unitPrice: 2001, estimatedQuantity: 2, estimatedUnitPrice: 2500, status: 'received', note: '@literal' }],
    payments: [
      { id: 'payment_test_01', orderId: 'order_test_01', amount: 10000, date: '2027-01-01', type: 'payment', note: '' },
      { id: 'payment_test_02', orderId: 'order_test_01', amount: 2000, date: '2027-01-02', type: 'refund', note: 'Тестовый возврат' }
    ],
    proposals: [{ id: 'supply_test_01', jobId: 'supply_test_01', orderId: 'order_test_01', title: 'Вымышленное предложение', text: '=IMPORTXML("https://example.invalid","//x")', sources: ['https://example.invalid/fixture'], status: 'proposal', createdBy: 'owner_test_01', createdAt: 1798765200 }],
    receipts: [],
    scenario: { month: '2027-01', goal: 300000000, fixedCosts: 70000000, otherCosts: 100000, tax: { mode: 'unknown', rateBps: null, amount: null }, directions: DIRECTIONS.map(({ id }) => ({ id, volume: id === 'paint' ? 8 : 0, price: 200000, materials: 20000, labor: 10000, other: 5000, capacity: 10 })) }
  }
}

function setup(t, value = state()) {
  const previous = { gateway: process.env.WORKSPACE_SHEETS_GATEWAY, auth: process.env.WORKSPACE_SHEETS_AUTH, spreadsheetId: process.env.WORKSPACE_SHEETS_ID }
  process.env.WORKSPACE_SHEETS_GATEWAY = gateway
  process.env.WORKSPACE_SHEETS_AUTH = secret
  process.env.WORKSPACE_SHEETS_ID = spreadsheetId
  t.after(() => {
    if (previous.gateway === undefined) delete process.env.WORKSPACE_SHEETS_GATEWAY
    else process.env.WORKSPACE_SHEETS_GATEWAY = previous.gateway
    if (previous.auth === undefined) delete process.env.WORKSPACE_SHEETS_AUTH
    else process.env.WORKSPACE_SHEETS_AUTH = previous.auth
    if (previous.spreadsheetId === undefined) delete process.env.WORKSPACE_SHEETS_ID
    else process.env.WORKSPACE_SHEETS_ID = previous.spreadsheetId
  })
  return memoryStore({ [WORKSPACE_KEY]: value })
}

function entry(projection, name) { return projection.data.find(row => row.range.startsWith("'" + name + "'!")) }
function cells(projection, name, id) {
  const tab = entry(projection, name)
  const row = tab.values.find((row, index) => index > 0 && row[0] === id)
  return Object.fromEntries(tab.values[0].map((header, index) => [header, row?.[index]]))
}

function googleReply(projection, { trim = false, wrapped = false, alter } = {}) {
  const body = { spreadsheetId, responses: projection.data.map(row => {
    const values = clone(row.values)
    if (trim) {
      for (const cells of values) while (cells.length && cells.at(-1) === '') cells.pop()
      while (values.length && values.at(-1).length === 0) values.pop()
    }
    return { updatedRange: row.range, updatedData: { range: row.range, majorDimension: 'ROWS', values } }
  }) }
  if (alter) alter(body)
  return new Response(JSON.stringify(wrapped ? { responseData: body } : body), { status: 200, headers: { 'content-type': 'application/json' } })
}

function mockGateway(t, handler) {
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, gateway)
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers['content-type'], 'application/json')
    const body = JSON.parse(options.body)
    assert.equal(body.auth, secret)
    assert.equal(typeof body.payload, 'string')
    assert.ok(Buffer.byteLength(options.body) <= 500000)
    return handler(body, JSON.parse(body.payload), options)
  })
}

test('Проекция пишет восемь своих вкладок, RAW защищает формульные строки, поля и деньги сохраняются', () => {
  const value = state()
  const before = clone(value)
  const projection = buildWorkspaceProjection(value)
  assert.deepEqual(value, before, 'Projection must not mutate canonical records')
  assert.equal(projection.valueInputOption, 'RAW')
  assert.equal(projection.includeValuesInResponse, true)
  assert.equal(projection.responseValueRenderOption, 'UNFORMATTED_VALUE')
  assert.equal(projection.data.length, 8)
  for (const [index, sheet] of sheets.entries()) {
    const tab = projection.data[index]
    assert.match(tab.range, new RegExp("^'" + sheet + "'!A1:[A-Z]+[0-9]+$"))
    assert.ok(tab.values.every(row => row.length === tab.values[0].length))
    assert.ok(tab.values.length <= 10001)
    assert.ok(tab.values.flat().every(value => value !== null && value !== undefined))
  }
  assert.equal(cells(projection, sheets[0], 'client_test_01')['Клиент / организация'], '=1+1')
  assert.match(cells(projection, sheets[5], 'supply_test_01')['Предложение'], /^=IMPORTXML/)
  const row = cells(projection, sheets[1], 'order_test_01')
  assert.equal(row['Номер заказа'], 'А001')
  assert.equal(row['Цена заказа, ₽'], 1234.56)
  assert.equal(row['Всего оплачено с возвратами, ₽'], 580)
  assert.equal(row['Остаток к оплате / минус переплата, ₽'], 654.56)
  const opening = cells(projection, sheets[4], 'opening:order_test_01')
  assert.equal(opening['Сумма, ₽'], 500)
  assert.equal(opening['Дата'], '')
  assert.equal(entry(projection, sheets[7]).values[1][1], value.rev, 'Receiver revision guard reads B2')
  assert.equal(entry(projection, sheets[7]).values[2][1], new Date(value.updatedAt * 1000).toISOString())
})

test('Себестоимость совпадает с сервером; факт не получает значения плана или авансов', () => {
  const value = state()
  const projection = buildWorkspaceProjection(value)
  const view = workspaceView(value, { role: 'owner' })
  const expected = view.summary.costing.find(row => row.orderId === 'order_test_01')
  const cost = cells(projection, sheets[3], 'order_test_01')
  assert.equal(cost['Полная смета, ₽'], expected.estimated.total / 100)
  assert.equal(cost['Полный факт, ₽'], expected.actual.total / 100)
  assert.equal(cost['Отклонение факт − смета, ₽'], expected.variance / 100)
  assert.equal(cost['Результат завершённого заказа до общих расходов, ₽'], expected.grossProfit / 100)
  const plan = entry(projection, sheets[6])
  const paint = Object.fromEntries(plan.values[0].map((label, index) => [label, plan.values.find(row => row[2] === 'Покраска')[index]]))
  assert.equal(paint['План, ед.'], 8)
  assert.equal(paint['Факт завершено, ед.'], 1)
  assert.equal(paint['Факт выручка, ₽'], 1234.56)
  assert.equal(paint['Общие постоянные, ₽'], '')
  const overall = cells(projection, sheets[6], 'Общий сценарий')
  assert.equal(overall['Общие постоянные, ₽'], 700000)
  assert.equal(overall['План чистая прибыль, ₽'], '', 'Unknown tax must not become confirmed net profit')
  assert.equal(overall['Факт выручка, ₽'], '')
})

test('Режимы импорта материалов разделяют столбцы сметы и факта', () => {
  const value = state()
  value.materials[0].importMode = 'estimate_only'
  let material = cells(buildWorkspaceProjection(value), sheets[2], 'material_test_01')
  assert.equal(material['Сумма сметы, ₽'], 50)
  assert.equal(material['Факт материалов, ₽'], '')
  value.materials[0].importMode = 'actual_only'
  material = cells(buildWorkspaceProjection(value), sheets[2], 'material_test_01')
  assert.equal(material['Сумма сметы, ₽'], '')
  assert.equal(material['Факт материалов, ₽'], 30.02)
})

test('Неизвестный статус фактической закупки отличается от сметы и не подтверждает поставку', () => {
  const value = state()
  value.materials[0] = { ...value.materials[0], importMode: 'actual_only', status: 'estimate',
    quantity: 6, unitPrice: 24000, estimatedQuantity: null, estimatedUnitPrice: null }
  let row = cells(buildWorkspaceProjection(value), sheets[2], 'material_test_01')
  assert.equal(row['Статус'], 'Статус уточняется')
  assert.equal(row['Сумма позиции, ₽'], 1440)
  assert.equal(row['Сумма сметы, ₽'], '')
  assert.equal(row['Получено, количество'], '')
  assert.equal(row['Факт материалов, ₽'], '')
  value.materials[0] = { ...value.materials[0], importMode: 'estimate_only',
    estimatedQuantity: 6, estimatedUnitPrice: 24000 }
  row = cells(buildWorkspaceProjection(value), sheets[2], 'material_test_01')
  assert.equal(row['Статус'], 'В смете')
  assert.equal(row['Сумма сметы, ₽'], 1440)
  assert.equal(row['Факт материалов, ₽'], '')
})

test('Успех подтверждается всеми диапазонами и значениями, пустые хвосты ответа нормализуются', async t => {
  const store = setup(t)
  const original = await store.get(WORKSPACE_KEY)
  const network = mockGateway(t, (_body, projection) => googleReply(projection, { trim: true, wrapped: true }))
  const result = await syncWorkspace(store)
  assert.equal(result.status, 'synced')
  assert.equal(result.revision, 12)
  assert.equal(network.mock.callCount(), 1)
  const mirror = await store.get(WORKSPACE_MIRROR_KEY)
  assert.equal(mirror.flight, null)
  assert.equal(mirror.footprint[sheets[0]], 2)
  assert.deepEqual(await store.get(WORKSPACE_KEY), original)
  assert.ok(!JSON.stringify(result).includes(secret))
  assert.ok(!JSON.stringify(result).includes(gateway))
  assert.ok(!JSON.stringify(result).includes('fixture@example.invalid'))
  assert.equal((await syncWorkspace(store)).status, 'synced')
  assert.equal(network.mock.callCount(), 1, 'Already acknowledged revision needs no second write')
})

test('Неполная квитанция или подмена ячеек/диапазонов не подтверждает синхронизацию', async t => {
  const cases = [
    body => { body.spreadsheetId = 'wrong_unrelated_document' },
    body => { delete body.spreadsheetId },
    body => { body.responses.pop() },
    body => { body.responses[0].updatedData.range = "'Чужой лист'!A1:G2" },
    body => { body.responses[0].updatedData.values[1][1] = 'wrong' },
    body => { body.responses[0].updatedData.majorDimension = 'COLUMNS' },
    body => { body.responses[7].updatedData.values[1][1] = 999 }
  ]
  for (const alter of cases) {
    const store = setup(t)
    const network = mockGateway(t, (_body, projection) => googleReply(projection, { alter }))
    const result = await syncWorkspace(store)
    assert.equal(result.status, 'error')
    assert.equal(result.revision, null)
    assert.equal((await store.get(WORKSPACE_MIRROR_KEY)).flight.state, 'uncertain')
    assert.equal((await store.get(WORKSPACE_KEY)).rev, 12)
    network.mock.restore()
  }
})

test('Accepted, HTTP-ошибка и timeout оставляют исходный request и не считают запись выполненной', async t => {
  const cases = [
    () => new Response('Accepted', { status: 202 }),
    () => new Response('sensitive raw gateway error', { status: 500 }),
    () => { throw Object.assign(new Error('timeout with ' + secret), { name: 'AbortError' }) }
  ]
  for (const handler of cases) {
    const store = setup(t)
    const network = mockGateway(t, handler)
    const result = await syncWorkspace(store)
    assert.equal(result.status, 'error')
    const mirror = await store.get(WORKSPACE_MIRROR_KEY)
    assert.equal(mirror.revision, null)
    assert.equal(mirror.flight.revision, 12)
    assert.equal(mirror.flight.state, 'uncertain')
    assert.equal(JSON.stringify(result).includes(secret), false)
    network.mock.restore()
  }
})

test('CAS single-flight не отправляет два параллельных обновления', async t => {
  const store = setup(t)
  let release
  const held = new Promise(resolve => { release = resolve })
  let sent
  const started = new Promise(resolve => { sent = resolve })
  const network = mockGateway(t, async (_body, projection) => { sent(); await held; return googleReply(projection) })
  const first = syncWorkspace(store)
  await started
  const second = await syncWorkspace(store)
  assert.equal(second.status, 'pending')
  assert.equal(network.mock.callCount(), 1)
  release()
  assert.equal((await first).status, 'synced')
  assert.equal(network.mock.callCount(), 1)
})

test('Изменение базы во время записи не теряется и не объявляется синхронизированным заранее', async t => {
  const store = setup(t)
  let release
  let started
  const wait = new Promise(resolve => { release = resolve })
  const sending = new Promise(resolve => { started = resolve })
  const network = mockGateway(t, async (_body, projection) => { started(); await wait; return googleReply(projection) })
  const first = syncWorkspace(store)
  await sending
  const updated = state(); updated.rev = 13; updated.clients[0].name = 'Изменённый тестовый клиент'
  await store.setJSON(WORKSPACE_KEY, updated)
  release()
  const result = await first
  assert.equal(result.status, 'pending')
  assert.equal(result.revision, 12)
  network.mock.restore()
  const after = mockGateway(t, (body, projection) => { assert.equal(body.revision, 13); return googleReply(projection) })
  assert.equal((await syncWorkspace(store)).status, 'synced')
  assert.equal((await integrationStatus(store)).revision, 13)
  assert.equal(after.mock.callCount(), 1)
})

test('После uncertain повторяет тот же payload/request, а новую версию отправляет только следующим полётом', async t => {
  const store = setup(t)
  let firstEnvelope
  const failed = mockGateway(t, body => { firstEnvelope = body; return new Response('Accepted', { status: 200 }) })
  assert.equal((await syncWorkspace(store)).status, 'error')
  failed.mock.restore()
  const updated = state(); updated.rev = 13; updated.clients[0].name = 'Новая версия'
  await store.setJSON(WORKSPACE_KEY, updated)
  const recovered = mockGateway(t, (body, projection) => {
    assert.deepEqual(body, firstEnvelope, 'Retry is exactly the same request and frozen data')
    return googleReply(projection)
  })
  const result = await syncWorkspace(store)
  assert.equal(result.revision, 12)
  assert.equal(result.status, 'pending')
  recovered.mock.restore()
  const latest = mockGateway(t, (body, projection) => {
    assert.equal(body.revision, 13)
    assert.notEqual(body.request, firstEnvelope.request)
    return googleReply(projection)
  })
  assert.equal((await syncWorkspace(store)).status, 'synced')
  assert.equal(latest.mock.callCount(), 1)
})

test('Очищаются только ранее записанные хвосты собственных вкладок', async t => {
  const original = state()
  original.clients.push({ id: 'client_test_02', name: 'Вторая тестовая запись', phone: '', email: '', note: '' })
  const store = setup(t, original)
  const first = mockGateway(t, (_body, projection) => googleReply(projection))
  await syncWorkspace(store)
  first.mock.restore()
  const smaller = state(); smaller.rev = 13
  await store.setJSON(WORKSPACE_KEY, smaller)
  const second = mockGateway(t, (_body, projection) => {
    const tab = entry(projection, sheets[0])
    assert.equal(tab.range, "'CRM · Клиенты'!A1:G3")
    assert.deepEqual(tab.values[2], Array(7).fill(''))
    assert.ok(projection.data.every(row => sheets.some(name => row.range.startsWith("'" + name + "'!"))))
    return googleReply(projection, { trim: true })
  })
  assert.equal((await syncWorkspace(store)).status, 'synced')
  assert.equal(second.mock.callCount(), 1)
})

test('Лимит строк и 500 КБ отклоняются до отправки; секреты не попадают в статус', async t => {
  const tooMany = state(); tooMany.clients = Array.from({ length: 10001 }, (_, i) => ({ id: 'client_' + i, name: 'Test' }))
  assert.throws(() => buildWorkspaceProjection(tooMany), error => error.status === 413)
  const large = state(); large.proposals = Array.from({ length: 45 }, (_, i) => ({ ...large.proposals[0], id: 'proposal_' + i, text: 'X'.repeat(14000) }))
  assert.throws(() => buildWorkspaceProjection(large), error => error.status === 413)
  const store = setup(t, large)
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not call a gateway') })
  const result = await syncWorkspace(store)
  assert.equal(result.status, 'error')
  assert.match(result.message, /Объём/)
  assert.equal(network.mock.callCount(), 0)
  assert.equal((await store.get(WORKSPACE_KEY)).proposals.length, 45)
  assert.ok(!JSON.stringify(result).includes(secret))
})

test('Неподключённый или неразрешённый gateway не вызывает сеть', async t => {
  const store = setup(t)
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not call network') })
  for (const value of ['', 'http://hook.eu1.make.com/' + 'a'.repeat(32), 'https://hook.eu1.make.com.evil.invalid/' + 'a'.repeat(32), gateway + '?token=x', 'https://127.0.0.1/' + 'a'.repeat(32)]) {
    process.env.WORKSPACE_SHEETS_GATEWAY = value
    assert.equal((await syncWorkspace(store)).status, 'not_connected')
    assert.equal((await integrationStatus(store)).status, 'not_connected')
  }
  assert.equal(network.mock.callCount(), 0)
})

test('Без закреплённого ID таблицы синхронизация не запускается', async t => {
  const store = setup(t)
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unpinned destination must not receive records') })
  for (const id of ['', 'short', 'https://docs.google.com/spreadsheets/d/synthetic_spreadsheet/edit', 'synthetic spreadsheet']) {
    process.env.WORKSPACE_SHEETS_ID = id
    assert.equal((await syncWorkspace(store)).status, 'not_connected')
  }
  assert.equal(network.mock.callCount(), 0)
})

test('Смена ID документа при том же gateway не выдаёт synced прежней таблицы', async t => {
  const store = setup(t)
  const first = mockGateway(t, (_body, projection) => googleReply(projection))
  assert.equal((await syncWorkspace(store)).status, 'synced')
  const previousTarget = (await store.get(WORKSPACE_MIRROR_KEY)).target
  first.mock.restore()
  process.env.WORKSPACE_SHEETS_ID = 'synthetic_second_document'
  assert.equal((await integrationStatus(store)).status, 'pending')
  const second = mockGateway(t, (_body, projection) => googleReply(projection, { alter: body => { body.spreadsheetId = 'synthetic_second_document' } }))
  assert.equal((await syncWorkspace(store)).status, 'synced')
  assert.notEqual((await store.get(WORKSPACE_MIRROR_KEY)).target, previousTarget)
  assert.equal(second.mock.callCount(), 1)
})

test('Неподтверждённый запрос нельзя перенести в другую таблицу того же gateway', async t => {
  const store = setup(t)
  const first = mockGateway(t, () => new Response('Accepted', { status: 202 }))
  assert.equal((await syncWorkspace(store)).status, 'error')
  first.mock.restore()
  process.env.WORKSPACE_SHEETS_ID = 'synthetic_second_document'
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Pending write must not switch documents') })
  const result = await syncWorkspace(store)
  assert.equal(result.status, 'error')
  assert.match(result.message, /Подключение изменилось/)
  assert.equal(network.mock.callCount(), 0)
})

test('Запоздавшая квитанция прежней попытки не понижает уже подтверждённую ревизию', async t => {
  const store = setup(t)
  const realNow = Date.now()
  let clock = realNow
  t.mock.method(Date, 'now', () => clock)
  let releaseFirst
  let firstSent
  const held = new Promise(resolve => { releaseFirst = resolve })
  const started = new Promise(resolve => { firstSent = resolve })
  let calls = 0
  let firstRequest
  const network = mockGateway(t, async (body, projection) => {
    calls++
    if (calls === 1) {
      firstRequest = body.request
      firstSent()
      await held
    } else if (calls === 2) {
      assert.equal(body.request, firstRequest, 'Expired lease only replays the same request')
      assert.equal(body.revision, 12)
    } else assert.equal(body.revision, 13)
    return googleReply(projection)
  })
  const original = syncWorkspace(store)
  await started
  clock = realNow + 61000
  assert.equal((await syncWorkspace(store)).status, 'synced')
  const latest = state(); latest.rev = 13
  await store.setJSON(WORKSPACE_KEY, latest)
  assert.equal((await syncWorkspace(store)).revision, 13)
  releaseFirst()
  assert.equal((await original).revision, 13)
  assert.equal((await store.get(WORKSPACE_MIRROR_KEY)).revision, 13)
  assert.equal(network.mock.callCount(), 3)
})

test('Смена подключения не переносит неподтверждённый запрос в новый адрес', async t => {
  const store = setup(t)
  const first = mockGateway(t, () => new Response('Accepted', { status: 202 }))
  assert.equal((await syncWorkspace(store)).status, 'error')
  first.mock.restore()
  process.env.WORKSPACE_SHEETS_GATEWAY = 'https://hook.eu1.make.com/' + 'c'.repeat(32)
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Pending write must not move to a new target') })
  const result = await syncWorkspace(store)
  assert.equal(result.status, 'error')
  assert.match(result.message, /Подключение изменилось/)
  assert.equal(network.mock.callCount(), 0)
  assert.equal((await store.get(WORKSPACE_MIRROR_KEY)).flight.revision, 12)
})
