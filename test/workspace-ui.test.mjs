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

test('Материал заказа показывает только прайс выбранного поставщика и считает сумму отдельно от расходов', () => {
  const catalog = [
    { id: 'item1', vendorId: 'v1', name: 'Швеллер', sku: '001', unit: 'м', listPrice: 2384 },
    { id: 'item2', vendorId: 'v2', name: 'Профиль', sku: '002', unit: 'шт', listPrice: 0 },
    { id: 'item3', vendorId: 'v2', name: 'Уголок', sku: '', unit: 'кг', listPrice: null }
  ]
  const controls = {}
  const $ = id => controls[id] ??= { value: '' }
  $('material-price').value = '12,34'
  $('material-vendor').value = 'v1'
  $('material-quantity').value = '1,25'
  const view = browserFunctions(['parseQuantity'], {
    $, state: { purchaseBook: { catalog } }, ownerBook: () => true, canEdit: () => true,
    esc: String, fmt: String, money: value => (value / 100).toFixed(2), markDirty() {}
  })
  for (const [start, end] of [
    ['function bookSearch(', 'function renderBookList('],
    ['function materialUnitQuote(', 'function materialBookFields('],
    ['function changeMaterialVendor(', 'function setPurchaseBook('],
    ['function clearTemplateSelection(', "$('book-form').addEventListener"]
  ]) runInContext(source.slice(source.indexOf(start), source.indexOf(end)), view)

  view.changeMaterialVendor()
  assert.match($('material-picks').innerHTML, /Швеллер.*23\.84 \/ м/)
  assert.doesNotMatch($('material-picks').innerHTML, /Профиль|Уголок/)
  view.applyCatalogItem('item1')
  assert.equal($('material-name').value, 'Швеллер · арт. 001')
  assert.equal(view.materialQuoteMatches(catalog[0]), true)
  assert.equal(view.materialQuoteMatches({ ...catalog[0], sku: '003' }), false)
  assert.equal($('material-unit').value, 'м')
  assert.match($('material-quote-total').textContent, /29,80 ₽/)
  $('material-quantity').value = '1.5'
  view.updateMaterialQuote()
  assert.match($('material-quote-total').textContent, /35,76 ₽/)
  assert.equal(view.materialQuoteTotal(1, '0,5'), '0,01 ₽')
  assert.equal(view.materialQuoteTotal(1000000000000, '1000000'), '10000000000000000 ₽')
  for (const quantity of ['', '0', '-1', '0,0001']) assert.doesNotMatch(view.materialQuoteTotal(2384, quantity), /₽/)

  $('material-vendor').value = 'v2'
  view.changeMaterialVendor()
  assert.equal($('material-template-hint').hidden, true)
  assert.doesNotMatch($('material-picks').innerHTML, /Швеллер/)
  view.applyCatalogItem('item2')
  assert.match($('material-quote-total').textContent, /0 ₽/)
  view.applyCatalogItem('item3')
  assert.match($('material-quote').textContent, /Цена не указана/)
  assert.doesNotMatch($('material-quote-total').textContent, /₽/)
  assert.equal($('material-price').value, '12,34')
})

test('У каждого направления и раздела есть своя встроенная иллюстрация', () => {
  const { departmentArt, workshopIcon } = browserFunctions(['departmentArt', 'workshopIcon'])
  const symbols = [...html.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map(match => match[1])
  const navigation = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/)[0]
  const sections = [...navigation.matchAll(/data-section="([^"]+)"/g)].map(match => match[1])
  assert.ok(sections.length > 0)
  const drawings = [
    ...DIRECTIONS.map(({ id }) => departmentArt(id)),
    ...sections.map(section => workshopIcon(section))
  ]
  const targets = drawings.map(drawing => {
    assert.match(drawing, /aria-hidden="true"/)
    const target = drawing.match(/<use\b[^>]*href="#([^"]+)"/)[1]
    assert.equal(symbols.filter(id => id === target).length, 1, target)
    return target
  })
  assert.equal(new Set(targets).size, targets.length)
})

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

const syntheticAddendum = () => ({
  format: 'sts-legacy-addendum-v1', sourceKey: 'fixture_addendum_001',
  notes: [{ id: 'fixture_note_001', orderId: 'fixture_order_001', text: 'Уточнить комплектацию.' }],
  clients: [{ id: 'fixture_client_001', name: 'Тестовое обращение', phone: '', email: '', note: 'Синтетическая запись' }],
  materials: [], source: { fixture: true }
})

test('Дополнение проверяется по формату, счётчикам и размеру UTF-8 до записи', () => {
  const browser = browserFunctions(['addendumSummary'], { TextEncoder })
  assert.deepEqual(serial(browser.addendumSummary(syntheticAddendum())), { notes: 1, clients: 1, materials: 0 })
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), format: 'sts-legacy-import-v1' }), /не подходит/)
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), sourceKey: '' }), /источник/)
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), notes: null }), /примечаний/)
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), clients: Array(10001).fill({}) }), /клиентов/)
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), notes: [], clients: [] }), /нет записей/)
  assert.throws(() => browser.addendumSummary({ ...syntheticAddendum(), source: { fixture: 'я'.repeat(250000) } }), /500 КБ/)
})

test('Форма дополнения доступна только владельцу в рабочей уже импортированной базе', async () => {
  let owner = false, reads = 0
  const form = { setAttribute() {} }, file = { files: [{ text() { reads++; return '{}' } }] }, button = {}
  const nodes = { 'legacy-addendum-form': form, 'legacy-addendum-file': file, 'legacy-addendum-submit': button }
  const state = { data: { migration: { status: 'imported' } } }, CONFIG = { preview: false }
  const browser = browserFunctions(['addendumAvailable', 'renderAddendumState', 'readAddendumFile', 'importLegacyAddendum'], {
    $: id => nodes[id], state, CONFIG, isOwner: () => owner
  })
  browser.renderAddendumState(); assert.equal(form.hidden, true); assert.equal(button.disabled, true)
  await browser.readAddendumFile(); await browser.importLegacyAddendum({ preventDefault() {} }); assert.equal(reads, 0)
  owner = true; CONFIG.preview = true
  browser.renderAddendumState(); assert.equal(form.hidden, true)
  await browser.readAddendumFile(); await browser.importLegacyAddendum({ preventDefault() {} }); assert.equal(reads, 0)
  CONFIG.preview = false; state.data.migration.status = 'not_imported'
  browser.renderAddendumState(); assert.equal(form.hidden, true)
  state.data.migration.status = 'imported'
  browser.renderAddendumState(); assert.equal(form.hidden, false); assert.equal(file.disabled, false); assert.equal(button.disabled, true)
  state.addendumPayload = syntheticAddendum(); browser.renderAddendumState(); assert.equal(button.disabled, false)
  state.addendumImporting = true; browser.renderAddendumState(); assert.equal(button.disabled, true); assert.equal(file.disabled, true)
})

test('Запоздалое чтение прежнего файла не заменяет выбранное дополнение и его счётчики', async () => {
  let resolveFirst
  const firstText = new Promise(resolve => { resolveFirst = resolve })
  const first = syntheticAddendum(), second = { ...syntheticAddendum(), sourceKey: 'fixture_addendum_002', notes: [] }
  let file = { size: 100, text: () => firstText }
  const form = { id: 'legacy-addendum-form' }, preview = { hidden: true }
  const state = { pending: new Map() }, messages = []
  const nodes = { 'legacy-addendum-form': form, 'legacy-addendum-preview': preview, 'legacy-addendum-file': { get files() { return [file] } } }
  const browser = browserFunctions(['addendumSummary', 'readAddendumFile'], {
    $: id => nodes[id], state, TextEncoder, addendumAvailable: () => true,
    feedback: (...args) => messages.push(args), markClean() {}, markDirty() {}, renderAddendumState() {}, fmt: String
  })
  const waiting = browser.readAddendumFile()
  file = { size: 100, text: async () => JSON.stringify(second) }
  await browser.readAddendumFile()
  resolveFirst(JSON.stringify(first)); await waiting
  assert.equal(state.addendumPayload.sourceKey, second.sourceKey)
  assert.match(preview.innerHTML, /Примечаний: 0/)
  assert.equal(state.addendumReading, false)
  assert.equal(preview.hidden, false)
  file = { size: 500001, text: () => assert.fail('Oversized file must not be read') }
  await browser.readAddendumFile()
  assert.equal(state.addendumPayload, null); assert.equal(preview.hidden, true)
  assert.match(messages.at(-1)[1], /500 КБ/)
})

function addendumSubmitHarness(request) {
  const form = { id: 'legacy-addendum-form' }, payload = syntheticAddendum()
  const nodes = { 'legacy-addendum-form': form, 'legacy-addendum-file': { value: 'synthetic-addendum.json', files: [{ size: 200, text: async () => JSON.stringify(payload) }] }, 'legacy-addendum-preview': { hidden: false }, conflict: { hidden: true } }
  const state = { data: { rev: 8, clients: [], orders: [], materials: [] }, pending: new Map(), dirty: new Set([form.id]), addendumPayload: payload }
  let sequence = 0
  const browser = browserFunctions(['addendumSummary', 'mutate', 'readAddendumFile', 'importLegacyAddendum'], {
    $: id => nodes[id], state, TextEncoder, addendumAvailable: () => true, canEdit: () => true,
    workApi: '/synthetic-only', uuid: () => 'fixture_nonce_' + ++sequence, request,
    formBusy() {}, feedback() {}, verifyData() {}, renderData() {}, setSync() {}, timeText: () => '', notify() {}, renderAddendumState() {}, fmt: String,
    markClean: f => state.dirty.delete(f.id), markDirty: f => state.dirty.add(f.id)
  })
  return { browser, state, nodes, payload }
}

test('Неопределённый ответ дополнения сохраняет файл и тот же rev/nonce даже после повторного выбора файла', async () => {
  const requests = []
  const { browser, state, nodes, payload } = addendumSubmitHarness(async (path, body) => {
    assert.equal(path, '/synthetic-only'); requests.push(structuredClone(body))
    if (requests.length === 1) throw new Error('Uncertain request')
    return { rev: 9, clients: [], orders: [], materials: [] }
  })
  await browser.importLegacyAddendum({ preventDefault() {} })
  assert.equal(state.addendumPayload, payload); assert.equal(state.pending.size, 1)
  assert.equal(nodes['legacy-addendum-file'].value, 'synthetic-addendum.json')
  await browser.readAddendumFile()
  assert.equal(state.pending.size, 1)
  await browser.importLegacyAddendum({ preventDefault() {} })
  assert.deepEqual(requests[1], requests[0])
  assert.equal(requests[0].op, 'importLegacyAddendum'); assert.equal(requests[0].rev, 8)
  assert.deepEqual(requests[0].payload, payload)
  assert.equal(state.addendumPayload, null); assert.equal(state.pending.size, 0)
  assert.equal(nodes['legacy-addendum-file'].value, ''); assert.equal(nodes['legacy-addendum-preview'].hidden, true)
  assert.equal(state.addendumImporting, false)
})

test('Конфликт дополнения сохраняет выбранные записи; после сверки используется новая версия', async () => {
  const requests = []
  const { browser, state, nodes, payload } = addendumSubmitHarness(async (_path, body) => {
    requests.push(structuredClone(body))
    if (requests.length === 1) throw Object.assign(new Error('Conflict'), { status: 409 })
    return { rev: 11, clients: [], orders: [], materials: [] }
  })
  await browser.importLegacyAddendum({ preventDefault() {} })
  assert.equal(state.addendumPayload, payload); assert.equal(state.pending.size, 0)
  assert.equal(nodes.conflict.hidden, false); assert.equal(nodes['legacy-addendum-preview'].hidden, false)
  state.data.rev = 10
  await browser.importLegacyAddendum({ preventDefault() {} })
  assert.equal(requests[1].rev, 10); assert.notEqual(requests[1].nonce, requests[0].nonce)
  assert.deepEqual(requests[1].payload, requests[0].payload)
})

test('Неподтверждённая архивная закупка не называется сметой или полученным фактом', () => {
  const browser = browserFunctions(['materialStatus'], { STATUS: { estimate: 'В смете', ordered: 'Заказано', received: 'Получено' } })
  assert.equal(browser.materialStatus({ importMode: 'actual_only', status: 'estimate' }), 'Статус уточняется')
  assert.equal(browser.materialStatus({ importMode: 'estimate_only', status: 'estimate' }), 'В смете')
  assert.equal(browser.materialStatus({ importMode: 'actual_only', status: 'ordered' }), 'Заказано')
  assert.equal(browser.materialStatus({ importMode: 'actual_only', status: 'received' }), 'Получено')
})

function reviewFunctions(){
  const start=source.indexOf('function costRank(')
  const end=source.indexOf('function replaceOptions(',start)
  assert.ok(start>=0&&end>start)
  const context=createContext({money:n=>String(n)})
  runInContext(source.slice(start,end),context)
  return context
}

test('Сверка выводит завершённые без факта первыми и отдельно от перерасхода и проблем с материалами',()=>{
  const {costMatch,costRank,costCell}=reviewFunctions()
  const order={status:'completed'}
  const pending={actual:{complete:false,known:0,hasKnown:true,missing:['noMaterialsUnconfirmed']},variance:null}
  const reviewed={actual:{complete:true,missing:[],total:1000},variance:250}
  assert.ok(costRank(order,pending)<costRank({status:'ready'},pending))
  assert.ok(costRank(order,pending)<costRank(order,reviewed))
  assert.ok(costMatch(order,pending,'closed'))
  assert.ok(costMatch(order,pending,'materials'))
  assert.ok(!costMatch(order,pending,'over'))
  assert.ok(costMatch(order,reviewed,'over'))
  assert.ok(!costMatch(order,reviewed,'closed'))
  assert.match(costCell('Факт',pending.actual),/<strong>0<\/strong>/)
  assert.match(costCell('Факт',{...pending.actual,hasKnown:false}),/<strong>—<\/strong>/)
})

test('Прежние фактические суммы переносятся в форму один раз, пропуски остаются неизвестными',()=>{
  const {initialItems,reviewTotals,materialFacts}=reviewFunctions()
  const old={actualLabor:null,actualOther:0}
  assert.deepEqual(serial(reviewTotals(initialItems(old))),{labor:null,other:0})
  const items=[{kind:'labor',name:'Тест',amount:420},{kind:'labor',name:'Тест 2',amount:55}]
  assert.deepEqual(serial(reviewTotals(initialItems({...old,actualLabor:475,costReview:{items}}))),{labor:475,other:null})
  assert.deepEqual(serial(materialFacts([{status:'ordered',amount:900},{status:'received',amount:null},
    {status:'received',amount:0},{status:'received',amount:101}])),{total:101,known:2,pending:1,noPrice:1})
})

test('План цехов различает направление, подтверждённое место, очередь и закрытый заказ', () => {
  const view = browserFunctions(['matchesOrderFilter'], {
    DIRECTIONS, STATUS: { waiting_parts: 'Ждём материалы' }, RESALE_STATUS: {},
    orderNumber: order => order.number
  })
  runInContext(source.slice(source.indexOf('const postIds='), source.indexOf('function renderFloorOrders(')), view)
  runInContext(source.slice(source.indexOf('function filterFloorRecords('), source.indexOf('function drawFloorRows(')), view)
  const records = [
    { id: 'later', number: 'УЧ-02', direction: 'platforms', station: 'queue', queueRank: 8, status: 'draft' },
    { id: 'unknown', number: 'А-987', direction: 'platforms', status: 'waiting_parts' },
    { id: 'paint', direction: 'platforms', station: 'paint', status: 'in_progress', stage: 'Грунт' },
    { id: 'assigned', direction: 'resale', station: 'weld3', status: 'in_progress' },
    { id: 'earlier', direction: 'platforms', station: 'queue', queueRank: 4, status: 'draft' },
    { id: 'archived', direction: 'platforms', station: 'weld1', status: 'completed' },
    { id: 'cancelled', direction: 'towing', status: 'cancelled' }
  ]
  const floor = view.productionOrders(records)
  assert.equal(floor.active.length, 5)
  assert.equal(floor.queue[0].id, 'earlier')
  assert.equal(floor.rank.get('later'), 2)
  assert.deepEqual(Array.from(floor.posts, order => order?.id), [undefined, undefined, 'assigned', undefined])
  assert.equal(floor.zones.get('paint')[0].id, 'paint')
  assert.equal(floor.zones.get('welding').length, 4)
  assert.equal(view.floorPlacement(records[1]), 'Цех не указан')
  assert.equal(view.floorStage(records[1]), 'Ждём материалы')
  assert.equal(view.floorStage(records[2]), 'Грунт')
  assert.equal(view.filterFloorRecords(floor.active, 'a987')[0].id, 'unknown')
})

test('Два ряда по шесть мест сохраняют общую очередь, номера, модели и выбор машины для переноса', () => {
  const controls = { 'floor-pins': { replaceChildren() {} }, 'floor-find': { value: '' } }
  let pins, occupancy, slot = 'park0'
  const view = browserFunctions(['matchesOrderFilter'], {
    DIRECTIONS, STATUS: {}, RESALE_STATUS: {}, orderNumber: o => o.number,
    vehicleModel: name => ({kind: Number(name.slice(1))}),
    canEdit: () => true, state: { section: 'production', data: { rev: 37 } },
    floorDirection: 'site', carry: null, $: id => controls[id] ??= {},
    floorScene: {
      hitAt: () => ({ spot: slot, vehicle: true }),
      setOccupancy: (...args) => { occupancy = serial(args) }
    },
    addPin(id, title) {
      const pin = { title, dataset: {}, hidden: true, style: {}, setAttribute() {}, querySelector: () => ({}) }
      pins.set(id,pin)
      return pin
    },
    enableTransfer(pin, order, spot) { if (order) pin.source = [order.id, spot] }
  })
  for (const [begin, end] of [
    ['const postIds=', 'function renderFloorOrders('],
    ['function filterFloorRecords(', 'function drawFloorRows('],
    ['function projectPin(', 'function movementHint('],
    ['function startTransfer(', 'function dragTransfer(']
  ]) runInContext(source.slice(source.indexOf(begin),source.indexOf(end)),view)
  pins = runInContext('floorPins',view)
  const queue = Array.from({length: 13}, (_,i) => ({
    id: 'test_' + (i+1), number: 'УЧ-' + (i+1), station: 'queue', vehicle: 'М' + (i%5+1),
    queueRank: 10*(i+1), direction: 'platforms', status: 'draft'
  }))
  const refresh = count => {
    view.records = [...queue.slice(0,count).reverse(), { id: 'bay', vehicle: 'М6', station: 'weld2', status: 'in_progress' }]
    return runInContext('liveFloor=productionOrders(records,liveFloor?.parking.page);updateFloorPins();liveFloor',view)
  }
  const first = refresh(11)
  assert.equal(controls['parking-pages'].hidden,true)
  assert.equal(first.parking.cars.length,11)
  assert.deepEqual(occupancy,[[0,2,0,0],11,[0,6,0,0,1,2,3,4,5,1,2,3,4,5,1],{}])
  assert.deepEqual(pins.get('park6').source,['test_7','park6'])
  assert.match(pins.get('park10').title,/Очередь · 11 · УЧ-11/)
  assert.equal(pins.has('park11'),false)
  for (const [direction,camera] of [['site','all'],['site','parking'],['welding','all']]) {
    view.floorDirection=direction
    view.floorCamera=camera
    view.updateFloorPins()
    // At mobile widths every visible car retains its own number.
    for(let i=0;i<11;i++){
      const id='park'+i
      view.projectPin(id,70+(i%6)*35,i<6?205:256,345,303)
      assert.equal(pins.get(id).hidden,false)
    }
  }
  slot='park10'
  const target = controls['floor-canvas'] = { closest: () => null, setPointerCapture() {} }
  view.startTransfer({ isPrimary:true, button:0, target, stopPropagation() {} })
  assert.equal(view.carry.order.id,'test_11')
  assert.equal(view.carry.spot,'park10')
  view.carry=null
  const floor = refresh(13)
  assert.equal(controls['parking-prev'].disabled,true)
  assert.equal(controls['parking-pages'].hidden,false)
  assert.equal(controls['parking-range'].textContent,'В 3D · 1–12 из 13')
  assert.equal(floor.queue.length,13)
  assert.deepEqual(occupancy,[[0,2,0,0],12,[0,6,0,0,1,2,3,4,5,1,2,3,4,5,1,2],{}])
  assert.deepEqual(pins.get('park11').source,['test_12','park11'])
  view.startTransfer({ isPrimary:true, button:0, target, stopPropagation() {} })
  view.turnParking(1)
  assert.equal(floor.parking.page,0)
  view.carry=null
  view.turnParking(1)
  assert.equal(controls['parking-range'].textContent,'В 3D · 13 из 13')
  slot='park0'
  view.startTransfer({ isPrimary:true, button:0, target, stopPropagation() {} })
  assert.equal(view.carry.order.id,'test_13')
  view.carry=null
  view.turnParking(-1)
  view.focusParkedOrder(view.filterFloorRecords(floor.queue,'уч13')[0])
  view.updateFloorPins()
  assert.equal(controls['parking-next'].disabled,true)
  assert.deepEqual(occupancy,[[0,2,0,0],1,[0,6,0,0,3],{}])
  assert.deepEqual(pins.get('park0').source,['test_13','park0'])
  slot='park1'
  view.startTransfer({ isPrimary:true, button:0, target, stopPropagation() {} })
  assert.equal(view.carry,null)
  assert.equal(refresh(12).parking.page,0)
  assert.equal(controls['parking-pages'].hidden,true)
  assert.equal(refresh(0).parking.cars.length,0)
  assert.deepEqual(occupancy,[[0,2,0,0],0,[0,6,0,0],{}])
})

test('При смене поста карточка не меняет единицы учтённых расходов', () => {
  const fields = { actualLabor: {}, actualOther: {}, costsComplete: { type: 'checkbox' } }
  const view = browserFunctions(['toInput', 'parseMoney', 'setFormValue'], {
    $: () => ({}), field: (_, key) => fields[key], isOwner: () => false,
    validNumber: Number.isSafeInteger
  })
  runInContext(source.slice(source.indexOf('function setOrderCostMode('), source.indexOf("$('order-cost-open').addEventListener")), view)
  const row = { hasCostReview: true, actualLabor: 12345, actualOther: 800, costsComplete: true }
  view.setOrderCostMode(row)
  for (const key of ['actualLabor', 'actualOther']) {
    assert.equal(fields[key].disabled, true)
    assert.equal(view.parseMoney(fields[key].value), row[key])
  }
  assert.equal(fields.costsComplete.checked, true)
})
