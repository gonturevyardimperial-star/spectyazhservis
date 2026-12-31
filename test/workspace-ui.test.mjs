import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { forecastScenario, DIRECTIONS } from '../workspace.mjs'

const html = readFileSync(new URL('../workspace.html', import.meta.url), 'utf8')
const source = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1]

// Exercise the actual browser functions at the browser/server boundary without
// running a browser or sending a request. No copies of formulas are kept here.
function browserFunctions(names, bindings = {}) {
  const context = createContext({ Intl, URL, ...bindings })
  for (const name of names) {
    const line = source.split('\n').find(line => new RegExp('^(?:async )?function ' + name + '\\(').test(line))
    assert.ok(line, 'Browser function exists: ' + name)
    runInContext(line, context)
  }
  return context
}

const scenario = () => ({
  month: '2027-01', goal: 300000000, fixedCosts: 50123, otherCosts: 899,
  tax: { mode: 'profit', rateBps: 1733, amount: null },
  directions: DIRECTIONS.map(({ id }, index) => ({
    id, volume: index + 1, price: 560003 + index,
    materials: 200011, labor: 80333, other: 6001, capacity: 30
  }))
})

const serial = value => JSON.parse(JSON.stringify(value))

test('Предпросмотр прибыли совпадает с сервером для налогов, потерь и неизвестных данных', () => {
  const browser = browserFunctions(['roundTax', 'calculateScenario'], {
    validNumber: value => Number.isSafeInteger(value) && Math.abs(value) <= 9000000000000000
  })
  const examples = []
  for (const mode of ['unknown', 'none', 'profit', 'revenue', 'manual']) {
    const value = scenario()
    value.tax = { mode, rateBps: ['profit', 'revenue'].includes(mode) ? 1733 : null, amount: mode === 'manual' ? 10001 : null }
    examples.push(value)
  }
  const loss = scenario(); loss.fixedCosts = 300000000; examples.push(loss)
  const incomplete = scenario(); incomplete.directions[1].labor = null; examples.push(incomplete)
  const unknownFixed = scenario(); unknownFixed.fixedCosts = null; examples.push(unknownFixed)
  const inactive = scenario(); inactive.directions[1] = { ...inactive.directions[1], volume: 0, price: null, labor: null, materials: null, other: null }; examples.push(inactive)
  const rounding = scenario(); rounding.directions.forEach(row => row.volume = 0); rounding.directions[0] = { ...rounding.directions[0], volume: 1, price: 1, materials: 0, labor: 0, other: 0 }; rounding.fixedCosts = 0; rounding.otherCosts = 0; rounding.tax = { mode: 'revenue', rateBps: 5000, amount: null }; examples.push(rounding)
  for (const value of examples) {
    const actual = serial(browser.calculateScenario(value))
    const expected = forecastScenario(value)
    for (const key of ['complete', 'revenue', 'variableCosts', 'fixedCosts', 'otherCosts', 'operatingProfit', 'tax', 'netProfit', 'missing', 'capacityWarnings']) {
      assert.deepEqual(actual[key], expected[key], key + ' for ' + value.tax.mode)
    }
  }
})

test('Достижение цели не объявляется при превышении мощности', () => {
  const result = { innerHTML: '' }
  const browser = browserFunctions(['renderGoal'], {
    $: () => result, esc: value => String(value), money: value => String(value),
    fmt: value => String(value), directionName: value => value
  })
  const value = scenario(); value.goal = 100
  browser.renderGoal(value, { complete: true, netProfit: 200, capacityWarnings: ['platforms'] })
  assert.match(result.innerHTML, /превышает мощность/)
  assert.doesNotMatch(result.innerHTML, /Цель достигнута в сценарии/)
  assert.doesNotMatch(result.innerHTML, /Ещё \d/)
})

test('Подбор подтверждается квитанцией nonce и заказа, а не изменённым worker-текстом', async () => {
  const form = { reportValidity: () => true }
  const controls = {
    'agent-form': form,
    'agent-order': { value: 'test_order_001' },
    'agent-text': { value: 'Тестовый металл 20 метров' }
  }
  const state = { pending: new Map(), supplyRows: [] }
  const messages = []
  let cleaned = 0
  const browser = browserFunctions(['sendSupply'], {
    $: id => controls[id], state, CONFIG: { agentAvailable: true },
    canEdit: () => true, uuid: () => 'test_nonce_0012345678',
    formBusy: () => {}, feedback: (...args) => messages.push(args),
    markClean: () => cleaned++, renderProposals: () => {}, renderOrderProposals: () => {}, renderAgentConnection: () => {},
    supplyApi: '/synthetic-only', request: async (_path, body) => ({
      accepted: { id: 'test_job_001', orderId: body.orderId, nonce: body.nonce },
      rows: [{ id: 'test_job_001', orderId: body.orderId, text: 'Технический префикс worker: ' + body.text, state: 'queued' }]
    })
  })
  await browser.sendSupply({ preventDefault() {} })
  assert.equal(cleaned, 1)
  assert.equal(state.pending.size, 0)
  assert.equal(state.supplyRows[0].id, 'test_job_001')
  assert.equal(messages.at(-1)[2], 'success')
})

test('Неподтверждённый подбор сохраняет ввод и ключ повтора', async () => {
  const controls = { 'agent-form': { reportValidity: () => true }, 'agent-order': { value: 'test_order_001' }, 'agent-text': { value: 'Тестовая деталь' } }
  const state = { pending: new Map(), supplyRows: [] }
  const messages = []
  let cleaned = false
  const browser = browserFunctions(['sendSupply'], {
    $: id => controls[id], state, CONFIG: { agentAvailable: true }, canEdit: () => true,
    uuid: () => 'test_nonce_0012345678', formBusy: () => {}, feedback: (...args) => messages.push(args),
    markClean: () => { cleaned = true }, renderProposals: () => {}, renderOrderProposals: () => {}, renderAgentConnection: () => {},
    supplyApi: '/synthetic-only', request: async () => ({ rows: [] })
  })
  await browser.sendSupply({ preventDefault() {} })
  assert.equal(cleaned, false)
  assert.equal(state.pending.get('agent-form').body.nonce, 'test_nonce_0012345678')
  assert.equal(messages.at(-1)[2], 'error')
  assert.equal(controls['agent-text'].value, 'Тестовая деталь')
})

test('Оплата из формы сохраняет копейки, возврат проверяет доступную сумму', () => {
  const values = { id: 'test_payment_001', orderId: 'test_order_001', type: 'payment', amount: '1 234,56', date: '2027-01-05', note: 'Тест' }
  const rows = []
  const browser = browserFunctions(['parseMoney', 'validateDate', 'readPayment'], {
    $: () => ({}), field: (_form, name) => ({ value: values[name] }), payments: () => rows, orders: () => []
  })
  assert.equal(browser.readPayment().amount, 123456)
  values.type = 'refund'
  assert.throws(() => browser.readPayment(), /Возврат превышает/)
  rows.push({ id: 'test_payment_000', orderId: 'test_order_001', type: 'payment', amount: 150000 })
  assert.equal(browser.readPayment().type, 'refund')
  values.date = '2027-02-31'
  assert.throws(() => browser.readPayment(), /проверьте дату/)
})


test('Перенесённая накопленная оплата участвует в остатке и проверке возврата без выдуманной даты', () => {
  const values = { id: 'test_refund_001', orderId: 'legacy_order_001', type: 'refund', amount: '500', date: '2027-01-05', note: '' }
  const rows = [{ id: 'payment_new_001', orderId: 'legacy_order_001', type: 'payment', amount: 10000 }]
  const orderRows = [{ id: 'legacy_order_001', number: 'А001', openingPaid: 40000 }]
  const browser = browserFunctions(['parseMoney', 'validateDate', 'readPayment', 'paymentTotal'], {
    $: () => ({}), field: (_form, name) => ({ value: values[name] }), payments: () => rows, orders: () => orderRows
  })
  assert.equal(browser.paymentTotal('legacy_order_001'), 50000)
  assert.equal(browser.readPayment().amount, 50000)
  values.amount = '500,01'
  assert.throws(() => browser.readPayment(), /Возврат превышает/)
})

test('Файл переноса проверяется по формату и структуре до подтверждения импорта', () => {
  const browser = browserFunctions(['importSummary'])
  assert.deepEqual(serial(browser.importSummary({
    format: 'sts-legacy-import-v1',
    clients: [{ id: 'test_client_001' }],
    orders: [{ id: 'test_order_001' }, { id: 'test_order_002' }],
    materials: []
  })), { clients: 1, orders: 2, materials: 0 })
  assert.throws(() => browser.importSummary({ format: 'sts-workspace-v1' }), /sts-legacy-import-v1/)
  assert.throws(() => browser.importSummary({ format: 'sts-legacy-import-v1', clients: [], orders: [] }), /материалов/)
})

test('Готов к выдаче остаётся активным заказом и не попадает в завершённые за месяц', () => {
  const browser = browserFunctions(['matchesOrderFilter'], { $: () => ({ value: '2027-01' }), today: () => '2027-01-10' })
  const ready = { status: 'ready', completedDate: null, dueDate: '2027-01-15' }
  assert.equal(browser.matchesOrderFilter(ready, 'ready'), true)
  assert.equal(browser.matchesOrderFilter(ready, 'active'), true)
  assert.equal(browser.matchesOrderFilter(ready, 'completed_month'), false)
  assert.equal(browser.matchesOrderFilter(ready, 'completed'), false)
})

test('Закупка по архивной смете сохраняет тот же ID и nonce после потерянного ответа', async () => {
  const form = { id: 'material-form' }
  let selected = 'archive_material_001'
  const nodes = { 'material-form': form, 'material-to-purchase': { disabled: false }, conflict: { hidden: true } }
  const initial = { rev: 4, clients: [], orders: [], materials: [{ id: selected, orderId: 'legacy_order_001', importMode: 'estimate_only', status: 'estimate' }] }
  const state = { data: initial, pending: new Map(), dirty: new Set(), mutating: false }
  const requests = []
  const opened = []
  let sequence = 0
  const browser = browserFunctions(['mutate', 'purchaseFromLegacyEstimate'], {
    $: id => nodes[id], state, workApi: '/synthetic-only', canEdit: () => true,
    field: () => ({ value: selected }), materials: () => state.data.materials,
    uuid: () => 'synthetic_key_' + ++sequence,
    formBusy: () => {}, feedback: () => {}, notify: () => {}, renderData: () => {}, setSync: () => {}, timeText: () => '',
    markClean: () => {}, verifyData: () => {}, renderMaterialImportContext: () => {},
    openMaterial: id => { opened.push(id); selected = id },
    request: async (_path, body) => {
      requests.push(structuredClone(body))
      if (requests.length === 1) throw new Error('Uncertain request')
      return { ...initial, rev: 5, materials: [...initial.materials, { id: body.id, orderId: 'legacy_order_001', sourceEstimateId: body.sourceId, importMode: 'actual_only', status: 'ordered' }] }
    }
  })
  await browser.purchaseFromLegacyEstimate()
  assert.equal(opened.length, 0)
  assert.equal(state.pending.size, 1)
  // Reopening the source form can clear its ordinary edit key; the procurement
  // attempt has an independent key and must survive that form reset.
  state.pending.delete('material-form')
  await browser.purchaseFromLegacyEstimate()
  assert.deepEqual(requests[1], requests[0])
  assert.equal(requests[0].op, 'purchaseFromLegacyEstimate')
  assert.deepEqual(opened, [requests[0].id])
  assert.equal(state.pending.size, 0)
})

test('Несохранённая архивная смета и роль просмотра не создают закупочную запись', async () => {
  const form = { id: 'material-form' }
  const state = { dirty: new Set(['material-form']), pending: new Map() }
  const messages = []
  let writes = 0
  let editable = true
  const browser = browserFunctions(['purchaseFromLegacyEstimate'], {
    $: () => form, state, canEdit: () => editable, field: () => ({ value: 'archive_material_001' }),
    materials: () => [{ id: 'archive_material_001', importMode: 'estimate_only' }],
    feedback: (...args) => messages.push(args), mutate: async () => { writes++ }
  })
  await browser.purchaseFromLegacyEstimate()
  assert.equal(writes, 0)
  assert.match(messages.at(-1)[1], /Сначала сохраните/)
  editable = false; state.dirty.clear()
  await browser.purchaseFromLegacyEstimate()
  assert.equal(writes, 0)
})

test('Владелец скачивает подтверждённый архив через export, временный URL освобождается', async () => {
  const state = { exporting: false }
  const archive = { format: 'sts-workspace-v1', exportedAt: 1798765200, data: { schema: 1, rev: 2, clients: [], orders: [], materials: [], payments: [], proposals: [], scenario: { month: '2027-01' } } }
  const messages = [], requests = [], releases = [], timers = [], links = []
  let capturedBlob
  const browser = browserFunctions(['backupFilename', 'exportBackup'], {
    state, CONFIG: { preview: true }, workApi: '/synthetic-only', isOwner: () => true,
    Blob, URL: { createObjectURL(blob) { capturedBlob = blob; return 'blob:synthetic-backup' }, revokeObjectURL(value) { releases.push(value) } },
    renderBackupState: () => {}, feedback: (...args) => messages.push(args), verifyData: () => {},
    request: async (path, body) => { requests.push([path, body]); return archive },
    setTimeout: fn => { timers.push(fn) },
    document: { body: { appendChild(link) { links.push(link) } }, createElement() { return { click() { this.clicked = true }, remove() { this.removed = true } } } }
  })
  await browser.exportBackup()
  assert.deepEqual(serial(requests), [['/synthetic-only', { op: 'export' }]])
  assert.deepEqual(JSON.parse(await capturedBlob.text()), archive)
  assert.match(links[0].download, /^STS-CRM-test-backup-\d{14}\.json$/)
  assert.equal(links[0].clicked, true)
  assert.equal(links[0].removed, true)
  assert.equal(state.exporting, false)
  assert.equal(messages.at(-1)[2], 'success')
  assert.deepEqual(releases, [])
  timers.forEach(run => run())
  assert.deepEqual(releases, ['blob:synthetic-backup'])
})

test('Экспорт недоступен сотруднику; ошибочный ответ не запускает скачивание и снимает busy', async () => {
  const state = { exporting: false }
  const messages = []
  let owner = false, calls = 0, downloads = 0
  const browser = browserFunctions(['exportBackup'], {
    state, CONFIG: { preview: false }, workApi: '/synthetic-only', isOwner: () => owner,
    renderBackupState: () => {}, feedback: (...args) => messages.push(args),
    request: async () => { calls++; return { format: 'invalid' } },
    URL: { createObjectURL() { downloads++; return 'blob:invalid' } }
  })
  await browser.exportBackup()
  assert.equal(calls, 0)
  owner = true
  await browser.exportBackup()
  assert.equal(calls, 1)
  assert.equal(downloads, 0)
  assert.equal(state.exporting, false)
  assert.equal(messages.at(-1)[2], 'error')
})

test('Общий список клиентов показывает обращение без заказа и историю по нескольким направлениям', () => {
  const clientRows = [
    { id: 'test_client_a', name: 'Тестовый автопарк', phone: '+7 (999) 000-00-01', email: '', note: '' },
    { id: 'test_client_b', name: 'Тестовое обращение', phone: '+7 (999) 000-00-02', email: '', note: 'Лебёдка, ожидает уточнения' }
  ]
  const orderRows = [
    { id: 'test_order_a', clientId: 'test_client_a', direction: 'platforms' },
    { id: 'test_order_b', clientId: 'test_client_a', direction: 'paint' }
  ]
  const before = JSON.stringify({ clientRows, orderRows })
  const browser = browserFunctions(['clientListRows'], { clients: () => clientRows, orders: () => orderRows })
  assert.equal(browser.clientListRows().length, 2)
  assert.deepEqual(serial(browser.clientListRows('', 'no_orders')).map(row => row.client.id), ['test_client_b'])
  assert.deepEqual(serial(browser.clientListRows('', 'paint')).map(row => row.client.id), ['test_client_a'])
  assert.equal(browser.clientListRows('', 'platforms')[0].linked.length, 2)
  assert.equal(browser.clientListRows('9990000002')[0].client.id, 'test_client_b')
  assert.equal(browser.clientListRows('лебёдка')[0].client.id, 'test_client_b')
  assert.equal(browser.clientListRows('неизвестное имя').length, 0)
  assert.equal(JSON.stringify({ clientRows, orderRows }), before)
})

test('Карточка клиента и его заказы открываются из списка без финансовой сводки', () => {
  const nodes = { 'client-search': { value: '' }, 'client-direction': { value: '' }, 'client-count': {}, 'clients-list': {} }
  const client = { id: 'test_client_a', name: '<Тестовый клиент>', phone: '79990000001', email: 'test@example.invalid' }
  const browser = browserFunctions(['renderClients'], {
    $: id => nodes[id], clients: () => [client],
    clientListRows: () => [{ client, linked: [{ id: 'test_order_a', direction: 'paint', number: 'TEST', vehicle: 'Тестовая машина', price: 987654321 }] }],
    DIRECTIONS, fmt: String, orderNumber: order => order.number,
    esc: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    empty: () => 'empty'
  })
  browser.renderClients()
  assert.equal(nodes['client-count'].textContent, 'Показано 1 из 1')
  assert.match(nodes['clients-list'].innerHTML, /data-client-id="test_client_a"/)
  assert.match(nodes['clients-list'].innerHTML, /data-order-id="test_order_a"/)
  assert.match(nodes['clients-list'].innerHTML, /&lt;Тестовый клиент&gt;/)
  assert.match(nodes['clients-list'].innerHTML, /Покраска/)
  assert.doesNotMatch(nodes['clients-list'].innerHTML, /987654321|прибыль|<Тестовый клиент>/i)
})

test('Обновление учётных записей сохраняет введённый логин и показанный один раз пароль', () => {
  const form = { draftName: 'manager_test', selectedRole: 'manager', busy: true }
  const password = { value: 'synthetic-only-password', hidden: false }
  const root = { innerHTML: 'existing owner form' }
  const rows = { innerHTML: 'old rows' }
  const nodes = { 'account-form': form, 'account-users': rows, 'access-management': root, 'account-password': password }
  const browser = browserFunctions(['renderAccounts'], {
    $: id => nodes[id], state: { users: [{ id: 'test_manager', name: 'manager_test', role: 'manager' }] },
    accountRows: users => users.map(user => user.name).join(',')
  })
  browser.renderAccounts()
  assert.equal(rows.innerHTML, 'manager_test')
  assert.equal(root.innerHTML, 'existing owner form')
  assert.equal(nodes['account-form'], form)
  assert.equal(form.draftName, 'manager_test')
  assert.equal(form.busy, true)
  assert.equal(password.value, 'synthetic-only-password')
  assert.equal(password.hidden, false)
})

test('Ошибка обновления списка доступов не стирает незавершённую форму', async () => {
  const form = { draftName: 'manager_test' }
  const root = { textContent: 'existing owner form' }
  const state = { accountsLoading: false }
  const messages = []
  const browser = browserFunctions(['loadAccounts'], {
    $: id => ({ 'account-form': form, 'access-management': root })[id],
    state, isOwner: () => true, CONFIG: { preview: false },
    request: async () => { throw new Error('Temporary failure') },
    feedback: (...args) => messages.push(args), renderAccounts: () => assert.fail('Must not replace the form')
  })
  await browser.loadAccounts()
  assert.equal(root.textContent, 'existing owner form')
  assert.equal(form.draftName, 'manager_test')
  assert.equal(state.accountsLoading, false)
  assert.equal(messages[0][0], 'account-feedback')
  assert.equal(messages[0][1], 'Temporary failure')
})
