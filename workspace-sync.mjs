import { createHash, randomUUID } from 'node:crypto'
import { WORKSPACE_KEY, DIRECTIONS, workspaceView } from './workspace.mjs'

export const WORKSPACE_MIRROR_KEY = 'business/mirror/v1'
const MAX_ROWS = 10001
const MAX_BYTES = 500000
const RESPONSE_MAX_BYTES = 1000000
const REQUEST_TIMEOUT_MS = 20000
const ATTEMPT_LEASE_MS = 60000
const SHEETS = Object.freeze([
  'CRM · Клиенты', 'CRM · Заказы', 'CRM · Материалы', 'CRM · Себестоимость',
  'CRM · Оплаты', 'CRM · Предложения', 'CRM · План', 'CRM · Синхронизация'
])
const directionNames = Object.fromEntries(DIRECTIONS.map(({ id, name }) => [id, name]))
const orderStatuses = { draft: 'Новый', in_progress: 'В работе', waiting_parts: 'Ждём материалы', ready: 'Готов к выдаче', completed: 'Завершён', cancelled: 'Отменён' }
const materialStatuses = { estimate: 'В смете', ordered: 'Заказано', received: 'Получено', cancelled: 'Отменено' }
const taxModes = { unknown: 'Не задано', none: 'Отсутствуют по сценарию', revenue: 'Процент от выручки', profit: 'Процент от положительного результата', manual: 'Сумма вручную' }
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const revisionOK = value => Number.isSafeInteger(value) && value >= 0
const now = () => Math.floor(Date.now() / 1000)
const clone = value => structuredClone(value)
const bytes = value => Buffer.byteLength(value, 'utf8')
const invalid = (code = 400) => { throw Object.assign(new Error('Workspace projection is invalid'), { status: code }) }
const check = (condition, code) => { if (!condition) invalid(code) }
const money = value => value === null || value === undefined ? '' : value / 100
const iso = value => {
  if (value === null || value === undefined || value === '') return ''
  const date = new Date(typeof value === 'number' && value < 100000000000 ? value * 1000 : value)
  check(!Number.isNaN(date.getTime()))
  return date.toISOString()
}
const strings = value => Array.isArray(value) ? value.join('\n') : ''
const orderNumber = row => row?.number || row?.id || ''

function columnName(count) {
  let result = ''
  for (let n = count; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result
  return result
}

function cell(value) {
  if (value === null || value === undefined) return ''
  check(['string', 'number', 'boolean'].includes(typeof value))
  if (typeof value === 'number') check(Number.isFinite(value))
  if (typeof value === 'string') check(value.length <= 50000, 413)
  return value
}

function table(name, header, rows) {
  check(SHEETS.includes(name) && rows.length < MAX_ROWS, 413)
  const values = [header, ...rows].map(row => {
    check(Array.isArray(row) && row.length === header.length)
    return row.map(cell)
  })
  return { range: `'${name}'!A1:${columnName(header.length)}${values.length}`, majorDimension: 'ROWS', values }
}

/** A deterministic, read-only projection of the canonical document. */
export function buildWorkspaceProjection(state) {
  if (state !== null && state !== undefined) {
    check(object(state), 503)
    for (const key of ['clients', 'orders', 'materials', 'payments', 'proposals']) {
      check(Array.isArray(state[key]) && state[key].length < MAX_ROWS, 413)
    }
  }
  const view = workspaceView(state, { id: 'sheets_projection', role: 'owner' })
  const clients = new Map(view.clients.map(row => [row.id, row]))
  const orders = new Map(view.orders.map(row => [row.id, row]))
  const paid = new Map(view.orders.map(row => [row.id, row.openingPaid || 0]))
  for (const payment of view.payments) paid.set(payment.orderId, (paid.get(payment.orderId) || 0) + payment.amount * (payment.type === 'refund' ? -1 : 1))
  const sorted = rows => rows.slice().sort((a, b) => String(a.id).localeCompare(String(b.id), 'en'))
  const orderLabel = id => orderNumber(orders.get(id))
  const direction = id => directionNames[id] || id || ''
  const data = []

  data.push(table(SHEETS[0], ['ID клиента', 'Клиент / организация', 'Телефон', 'Электронная почта', 'Примечание', 'Создано', 'Изменено'], sorted(view.clients).map(row => [
    row.id, row.name, row.phone, row.email, row.note, iso(row.createdAt), iso(row.updatedAt)
  ])))

  data.push(table(SHEETS[1], [
    'ID заказа', 'Номер заказа', 'Направление', 'ID клиента', 'Клиент / покупатель', 'Машина', 'Госномер', 'VIN / шасси', 'Работы', 'Статус',
    'Плановая готовность', 'Завершён / продан', 'Цена заказа, ₽', 'Покупка машины, ₽', 'Дата покупки',
    'Труд по смете, ₽', 'Труд по факту, ₽', 'Прочее по смете, ₽', 'Прочее по факту, ₽', 'Материалы внесены полностью', 'Факт проверен',
    'Перенесённая оплата, ₽', 'Всего оплачено с возвратами, ₽', 'Остаток к оплате / минус переплата, ₽', 'Нужно проверить', 'Создано', 'Изменено'
  ], sorted(view.orders).map(row => [
    row.id, orderNumber(row), direction(row.direction), row.clientId, row.clientId ? clients.get(row.clientId)?.name || '' : 'Собственная машина',
    row.vehicle, row.plate, row.vin, row.workDescription,
    row.direction === 'resale' && row.status === 'ready' ? 'Готов к продаже' : row.direction === 'resale' && row.status === 'completed' ? 'Продано' : orderStatuses[row.status] || row.status,
    row.dueDate, row.completedDate, money(row.price), money(row.purchasePrice), row.purchaseDate,
    money(row.estimatedLabor), money(row.actualLabor), money(row.estimatedOther), money(row.actualOther), row.materialsComplete, row.costsComplete,
    money(row.openingPaid || 0), money(paid.get(row.id)), row.price === null || row.price === undefined ? '' : money(row.price - (paid.get(row.id) || 0)),
    strings(row.reviewNotes), iso(row.createdAt), iso(row.updatedAt)
  ])))

  data.push(table(SHEETS[2], [
    'ID позиции', 'ID заказа', 'Номер заказа', 'Направление', 'Машина', 'Материал / деталь', 'Статус', 'Единица',
    'Текущее количество', 'Текущая цена / ед., ₽', 'Сумма позиции, ₽',
    'Количество по смете', 'Цена по смете / ед., ₽', 'Сумма сметы, ₽', 'Получено, количество', 'Факт цена / ед., ₽', 'Факт материалов, ₽',
    'Режим переноса', 'Примечание', 'Изменено'
  ], sorted(view.materials).map(row => {
    const order = orders.get(row.orderId)
    const estimateIncluded = row.importMode !== 'actual_only' && row.status !== 'cancelled'
    const actualIncluded = row.importMode !== 'estimate_only' && row.status === 'received'
    return [row.id, row.orderId, orderLabel(row.orderId), direction(order?.direction), order?.vehicle || '', row.name,
      row.importMode === 'actual_only' && row.status === 'estimate' ? 'Статус уточняется' : materialStatuses[row.status] || row.status,
      row.unit, row.quantity, money(row.unitPrice), money(row.amount),
      estimateIncluded ? row.estimatedQuantity : '', estimateIncluded ? money(row.estimatedUnitPrice) : '', estimateIncluded ? money(row.estimatedAmount) : '',
      actualIncluded ? row.quantity : '', actualIncluded ? money(row.unitPrice) : '', actualIncluded ? money(row.amount) : '',
      row.importMode || '', row.note, iso(row.updatedAt)]
  })))

  data.push(table(SHEETS[3], [
    'ID заказа', 'Номер заказа', 'Направление', 'Машина', 'Цена, ₽', 'Известная смета, ₽', 'Полная смета, ₽', 'Смета полная',
    'Известный факт, ₽', 'Полный факт, ₽', 'Факт полный', 'Отклонение факт − смета, ₽',
    'Результат завершённого заказа до общих расходов, ₽', 'Не хватает в смете', 'Не хватает в факте'
  ], view.summary.costing.slice().sort((a, b) => a.orderId.localeCompare(b.orderId, 'en')).map(cost => {
    const order = orders.get(cost.orderId)
    return [cost.orderId, orderLabel(cost.orderId), direction(order?.direction), order?.vehicle || '', money(order?.price),
      money(cost.estimated.known), money(cost.estimated.total), cost.estimated.complete,
      money(cost.actual.known), money(cost.actual.total), cost.actual.complete, money(cost.variance), money(cost.grossProfit),
      strings(cost.estimated.missing), strings(cost.actual.missing)]
  })))

  const paymentRows = sorted(view.orders).filter(row => row.openingPaid > 0).map(row => [
    'opening:' + row.id, row.id, orderNumber(row), row.vehicle, 'Перенесённая накопленная оплата', money(row.openingPaid), '',
    'Дата отдельных поступлений неизвестна. Сумма входит в общий оплаченный остаток.', 'Перенос прежнего учёта'
  ])
  paymentRows.push(...sorted(view.payments).map(row => [row.id, row.orderId, orderLabel(row.orderId), orders.get(row.orderId)?.vehicle || '',
    row.type === 'refund' ? 'Возврат клиенту' : 'Оплата от клиента', money(row.amount), row.date, row.note, 'Общая база']))
  data.push(table(SHEETS[4], ['ID операции', 'ID заказа', 'Номер заказа', 'Машина', 'Операция', 'Сумма, ₽', 'Дата', 'Примечание', 'Источник'], paymentRows))

  data.push(table(SHEETS[5], ['ID предложения', 'ID поручения', 'ID заказа', 'Номер заказа', 'Заголовок', 'Предложение', 'Источники', 'Состояние', 'Создано', 'Автор поручения'], sorted(view.proposals).map(row => [
    row.id, row.jobId, row.orderId, orderLabel(row.orderId), row.title, row.text, strings(row.sources), row.status === 'proposal' ? 'Предложение, не закупка' : row.status, iso(row.createdAt), row.createdBy
  ])))

  const scenario = view.scenario
  const forecast = view.summary.forecast
  const actual = new Map(view.summary.actual.directions.map(row => [row.id, row]))
  const planHeader = [
    'Строка', 'Месяц', 'Направление', 'План, ед.', 'Цена / ед., ₽', 'Материалы / ед., ₽', 'Труд / ед., ₽', 'Прочее / ед., ₽', 'Мощность, ед.',
    'Факт завершено, ед.', 'Факт выручка, ₽', 'Факт прямые затраты, ₽', 'Факт результат до общих расходов, ₽', 'Неполных фактических заказов',
    'Цель чистой прибыли, ₽', 'Общие постоянные, ₽', 'Общие прочие, ₽', 'Налоговое допущение', 'Ставка, %', 'Налог вручную, ₽',
    'План выручка, ₽', 'План переменные затраты, ₽', 'План результат до налогов, ₽', 'План налог, ₽', 'План чистая прибыль, ₽', 'Полнота плана', 'Ограничения мощности'
  ]
  const planRows = scenario.directions.map(row => {
    const fact = actual.get(row.id)
    return ['Направление', scenario.month, direction(row.id), row.volume, money(row.price), money(row.materials), money(row.labor), money(row.other), row.capacity,
      fact.completed, money(fact.revenue), money(fact.cost), money(fact.grossProfit), fact.incomplete, ...Array(13).fill('')]
  })
  planRows.push(['Общий сценарий', scenario.month, '', ...Array(6).fill(''), '', '', '', '', '',
    money(scenario.goal), money(scenario.fixedCosts), money(scenario.otherCosts), taxModes[scenario.tax.mode] || scenario.tax.mode,
    scenario.tax.rateBps === null ? '' : scenario.tax.rateBps / 100, money(scenario.tax.amount),
    money(forecast.revenue), money(forecast.variableCosts), money(forecast.operatingProfit), money(forecast.tax), money(forecast.netProfit),
    forecast.complete ? 'Полный сценарий' : 'Не хватает: ' + forecast.missing.join('; '), forecast.capacityWarnings.map(direction).join('; ')])
  data.push(table(SHEETS[6], planHeader, planRows))

  data.push(table(SHEETS[7], ['Показатель', 'Значение', 'Единица', 'Источник'], [
    ['Версия общей базы', view.rev, 'rev', 'Единая CRM'],
    ['Данные изменены', iso(view.updatedAt), 'ISO 8601', 'Единая CRM'],
    ['Месяц сценария', scenario.month, 'YYYY-MM', 'Сценарий владельца'],
    ['Клиенты', view.clients.length, 'записей', 'Общая база'],
    ['Заказы', view.orders.length, 'записей', 'Общая база'],
    ['Материалы', view.materials.length, 'записей', 'Общая база'],
    ['Оплаты после переноса', view.payments.length, 'записей', 'Общая база'],
    ['Предложения снабжения', view.proposals.length, 'записей', 'Общая база'],
    ['Формат проекции', 'sts-workspace-projection-v1', '', 'Единая CRM'],
    ['Смысл факта', 'Только завершённые заказы по дате завершения. Авансы не являются месячной выручкой.', '', 'Правила учёта']
  ]))

  const result = { valueInputOption: 'RAW', includeValuesInResponse: true, responseValueRenderOption: 'UNFORMATTED_VALUE', data }
  check(bytes(JSON.stringify(result)) <= MAX_BYTES, 413)
  return result
}

function configuration() {
  const gateway = process.env.WORKSPACE_SHEETS_GATEWAY || ''
  const auth = process.env.WORKSPACE_SHEETS_AUTH || ''
  const spreadsheetId = process.env.WORKSPACE_SHEETS_ID || ''
  if (!/^https:\/\/hook\.eu1\.make\.com\/[a-z0-9]{24,64}$/.test(gateway) || auth.length < 32 || auth.length > 512 || /[\s\u0000-\u001f]/.test(auth) ||
      !/^[a-zA-Z0-9_-]{20,200}$/.test(spreadsheetId)) return null
  // A gateway can be reconfigured to another document without changing its URL.
  // Pin the destination identity as well as the transport endpoint.
  return { gateway, auth, spreadsheetId, target: createHash('sha256').update(JSON.stringify([gateway, spreadsheetId])).digest('hex') }
}

function mirrorOf(value) {
  if (!value) return { schema: 1, revision: null, updatedAt: null, target: null, footprint: {}, flight: null, error: null }
  check(object(value) && value.schema === 1 && (value.revision === null || revisionOK(value.revision)) && object(value.footprint) && (value.flight === null || object(value.flight)), 503)
  return value
}

const messages = {
  not_connected: 'Обновление таблиц ещё не подключено.',
  pending: 'В общей базе есть изменения, ожидающие обновления таблиц.',
  sending: 'Обновление таблиц выполняется. Дождитесь подтверждения.',
  synced: 'Все разделы таблиц сверены с общей базой.',
  uncertain: 'Обновление таблиц не подтверждено. Повторяется только та же версия до получения полной квитанции.',
  changed_target: 'Подключение изменилось при незавершённом обновлении. Нужна проверка предыдущего запроса.',
  invalid_projection: 'Не удалось подготовить данные для таблиц. Проверьте объём и формат записей.',
  too_large: 'Объём обновления превышает допустимый предел. Общая база сохранена.',
  storage: 'Состояние обновления пока недоступно. Общая база сохранена.'
}

export async function integrationStatus(store) {
  const config = configuration()
  if (!config) return { status: 'not_connected', revision: null, updatedAt: null, message: messages.not_connected }
  try {
    const [raw, state] = await Promise.all([store.get(WORKSPACE_MIRROR_KEY), store.get(WORKSPACE_KEY)])
    const mirror = mirrorOf(raw)
    const currentRevision = state?.rev ?? 0
    const result = { status: 'pending', revision: mirror.revision, updatedAt: mirror.updatedAt, message: messages.pending }
    if (mirror.flight) {
      const uncertain = mirror.flight.state !== 'sending' || Date.now() - mirror.flight.startedAt >= ATTEMPT_LEASE_MS
      return { ...result, status: uncertain ? 'error' : 'pending', message: messages[mirror.error] || messages[uncertain ? 'uncertain' : 'sending'] }
    }
    if (mirror.error) return { ...result, status: 'error', message: messages[mirror.error] || messages.uncertain }
    if (mirror.revision === currentRevision && mirror.target === config.target) return { ...result, status: 'synced', message: messages.synced }
    return result
  } catch {
    return { status: 'error', revision: null, updatedAt: null, message: messages.storage }
  }
}

async function changeMirror(store, update) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const previous = await store.getWithMetadata(WORKSPACE_MIRROR_KEY)
    const mirror = mirrorOf(previous?.data)
    const next = update(clone(mirror))
    if (!next) return { changed: false, mirror }
    const saved = await store.setJSON(WORKSPACE_MIRROR_KEY, next, previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true })
    if (saved.modified) return { changed: true, mirror: next }
  }
  return { changed: false, mirror: mirrorOf(await store.get(WORKSPACE_MIRROR_KEY)) }
}

function padOwnedTails(projection, footprint) {
  const result = clone(projection)
  for (let index = 0; index < result.data.length; index++) {
    const entry = result.data[index]
    const previous = footprint[SHEETS[index]]
    check(previous === undefined || revisionOK(previous) && previous <= MAX_ROWS, 503)
    const rows = Math.max(entry.values.length, previous || 0)
    while (entry.values.length < rows) entry.values.push(Array(entry.values[0].length).fill(''))
    entry.range = `'${SHEETS[index]}'!A1:${columnName(entry.values[0].length)}${rows}`
  }
  return result
}

function canonicalRange(value) {
  if (typeof value !== 'string') return null
  const match = /^(('[^']*(?:''[^']*)*')|([^!]+))!\$?([A-Z]+)\$?([1-9]\d*)(?::\$?([A-Z]+)\$?([1-9]\d*))?$/.exec(value)
  if (!match) return null
  const sheet = match[2] ? match[2].slice(1, -1).replace(/''/g, "'") : match[3]
  return [sheet, match[4], Number(match[5]), match[6] || match[4], Number(match[7] || match[5])].join('|')
}

function normalizeValues(values) {
  if (!Array.isArray(values)) return null
  const rows = []
  for (const input of values) {
    if (!Array.isArray(input)) return null
    const row = []
    for (const value of input) {
      if (value === null || value === undefined) row.push('')
      else if (['string', 'number', 'boolean'].includes(typeof value) && (typeof value !== 'number' || Number.isFinite(value))) row.push(value)
      else return null
    }
    while (row.length && row.at(-1) === '') row.pop()
    rows.push(row)
  }
  while (rows.length && !rows.at(-1).length) rows.pop()
  return rows
}

function verifiedResponse(body, projection, spreadsheetId) {
  let value = body
  if (object(value) && Object.hasOwn(value, 'responseData')) value = value.responseData
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return false }
  }
  if (!object(value) || value.spreadsheetId !== spreadsheetId ||
      !Array.isArray(value.responses) || value.responses.length !== projection.data.length) return false
  const seen = new Set()
  for (let index = 0; index < projection.data.length; index++) {
    const expected = projection.data[index]
    const response = value.responses[index]
    const updated = response?.updatedData
    const range = canonicalRange(updated?.range)
    if (!range || range !== canonicalRange(expected.range) || seen.has(range)) return false
    if (updated.majorDimension && updated.majorDimension !== 'ROWS') return false
    if (response.updatedRange && canonicalRange(response.updatedRange) !== range) return false
    const actualValues = normalizeValues(updated.values)
    const expectedValues = normalizeValues(expected.values)
    if (!actualValues || JSON.stringify(actualValues) !== JSON.stringify(expectedValues)) return false
    seen.add(range)
  }
  return true
}

async function readResponse(response) {
  const declared = Number(response.headers.get('content-length'))
  check(!declared || declared <= RESPONSE_MAX_BYTES, 413)
  if (!response.body) invalid()
  const reader = response.body.getReader()
  const chunks = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      check(length <= RESPONSE_MAX_BYTES, 413)
      chunks.push(Buffer.from(value))
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * One durable flight at a time. An ambiguous attempt keeps its exact request,
 * revision and projection. It is never replaced with a newer version merely
 * because a timeout/lease elapsed. The receiver must also serialize execution
 * and reject revisions below its recorded high-water mark: a network timeout
 * cannot prove that the remote write stopped.
 */
export async function syncWorkspace(store) {
  const config = configuration()
  if (!config) return integrationStatus(store)
  let flight = null
  try {
    for (let attempt = 0; attempt < 8 && !flight; attempt++) {
      const [previous, state] = await Promise.all([store.getWithMetadata(WORKSPACE_MIRROR_KEY), store.get(WORKSPACE_KEY)])
      const mirror = mirrorOf(previous?.data)
      let nextFlight
      if (mirror.flight) {
        if (mirror.flight.target !== config.target) {
          await changeMirror(store, current => {
            if (current.flight?.request !== mirror.flight.request) return null
            current.error = 'changed_target'; current.updatedAt = now(); return current
          })
          return integrationStatus(store)
        }
        if (mirror.flight.state === 'sending' && Date.now() - mirror.flight.startedAt < ATTEMPT_LEASE_MS) return integrationStatus(store)
        // Retry only the retained payload. Newer local data stays pending.
        nextFlight = { ...mirror.flight, state: 'sending', startedAt: Date.now(), attempt: randomUUID() }
      } else {
        const revision = state?.rev ?? 0
        check(revisionOK(revision), 503)
        if (mirror.revision === revision && mirror.target === config.target && !mirror.error) return integrationStatus(store)
        if (mirror.revision !== null && mirror.revision > revision) {
          await changeMirror(store, current => {
            if (current.flight || current.revision !== mirror.revision) return null
            current.error = 'invalid_projection'; current.updatedAt = now(); return current
          })
          return integrationStatus(store)
        }
        const projection = padOwnedTails(buildWorkspaceProjection(state), mirror.footprint)
        const payload = JSON.stringify(projection)
        const request = randomUUID().replace(/-/g, '')
        const envelope = JSON.stringify({ auth: config.auth, request, revision, payload })
        check(bytes(payload) <= MAX_BYTES && bytes(envelope) <= MAX_BYTES, 413)
        nextFlight = { request, revision, payload, target: config.target, state: 'sending', startedAt: Date.now(), attempt: randomUUID() }
      }
      const next = { ...mirror, flight: nextFlight, error: null, updatedAt: now() }
      const saved = await store.setJSON(WORKSPACE_MIRROR_KEY, next, previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true })
      if (saved.modified) flight = nextFlight
    }
    if (!flight) return integrationStatus(store)
    const envelope = JSON.stringify({ auth: config.auth, request: flight.request, revision: flight.revision, payload: flight.payload })
    check(bytes(envelope) <= MAX_BYTES, 413)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let verified = false
    try {
      const response = await fetch(config.gateway, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json' }, body: envelope
      })
      if (response.status === 200) verified = verifiedResponse(await readResponse(response), JSON.parse(flight.payload), config.spreadsheetId)
      else await response.body?.cancel().catch(() => {})
    } catch {
      // Do not return or log exception bodies: a gateway error can include data
      // or credentials. A timeout does not establish that no write happened.
    } finally { clearTimeout(timer) }
    await changeMirror(store, mirror => {
      if (mirror.flight?.request !== flight.request || mirror.flight?.attempt !== flight.attempt) return null
      mirror.updatedAt = now()
      if (verified) {
        const projection = JSON.parse(flight.payload)
        mirror.revision = flight.revision
        mirror.target = flight.target
        mirror.footprint = Object.fromEntries(projection.data.map((entry, index) => [SHEETS[index], entry.values.length]))
        mirror.flight = null
        mirror.error = null
      } else {
        mirror.flight.state = 'uncertain'
        mirror.error = 'uncertain'
      }
      return mirror
    })
  } catch (error) {
    await changeMirror(store, mirror => {
      // An existing flight belongs to its sender and must not be discarded by
      // an unrelated validation failure or a competing sync call.
      if (mirror.flight && mirror.flight.attempt !== flight?.attempt) return null
      if (mirror.flight) mirror.flight.state = 'uncertain'
      mirror.error = error?.status === 413 ? 'too_large' : 'invalid_projection'
      mirror.updatedAt = now()
      return mirror
    }).catch(() => {})
  }
  return integrationStatus(store)
}
