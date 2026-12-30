import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { Script } from 'node:vm'
import { serve } from '../panel.mjs'

const origin = 'https://portal.example.invalid'
const digest = value => createHash('sha256').update(value).digest('hex')
const sheets = Array.from({ length: 7 }, (_, index) => 'example_sheet_for_test_' + index)
const center = '/api/center'
const research = '/api/research'
const feedPath = '/api/center-feed'
const load = { op: 'load' }

// A fresh, versioned store for each test. Reads and writes cross a copy boundary
// so a rejected write cannot mutate stored data through a shared reference.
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

async function fixture(t) {
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('External requests are disabled in portal tests')
  })
  t.after(() => assert.equal(network.mock.callCount(), 0))

  const now = Math.floor(Date.now() / 1000)
  const feedKey = randomBytes(32).toString('hex')
  const originalEnv = process.env
  process.env = { ...originalEnv, CENTER_FEED_HASH_V1: digest(feedKey), CENTER_SHEETS_V1: sheets.join(',') }
  t.after(() => { process.env = originalEnv })

  const store = memoryStore()
  const users = ['owner', 'editor', 'viewer', 'owner'].map((role, i) => ({ id: 'test_' + i, role }))
  const cookies = users.map(() => randomBytes(32).toString('base64url'))
  const sessions = users.map(({ id }, i) => ({ id, key: digest(cookies[i]), exp: now + 600 }))
  await store.setJSON('auth', { users, sessions })

  async function request(path, userIndex, body, expected = 200, extra = {}) {
    const headers = { origin, 'content-type': 'application/json', 'x-panel': 'sts' }
    if (userIndex !== null) {
      headers.cookie = '__Host-sts=' + cookies[userIndex]
      headers['x-sts-user'] = users[userIndex].id
    }
    const req = new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...extra },
      body: JSON.stringify(body)
    })
    const response = await serve(req, { ip: '127.0.0.1' }, store, { origin })
    assert.match(response.headers.get('cache-control'), /no-store/)
    const status = response.status
    const allowed = Array.isArray(expected) ? expected : [expected]
    assert.ok(allowed.includes(status), path + ' returned ' + status + ', expected ' + expected)
    const data = response.headers.get('content-type').includes('json') ? await response.json() : await response.text()
    return { status, data, headers: response.headers }
  }
  return { request, store, users, now, feedAuth: { authorization: 'Bearer ' + feedKey } }
}

function save(rev, goal = 3000) {
  const plan = { goal, vol: [6, 18, 4, 1, 100, 20], inputs: Array.from({ length: 6 }, () => [100, 30, 10, 5]) }
  return { op: 'save', rev, plan }
}

test('Гость видит вход, владелец получает готовый центр с четырьмя разделами', async t => {
  const { request } = await fixture(t)
  const guest = await request('/center', null)
  const owner = await request('/center', 0)
  assert.match(guest.data, /autocomplete="username"/)
  assert.match(guest.data, /autocomplete="current-password"/)
  assert.doesNotMatch(guest.data, /data-page="facts"/)
  for (const page of ['facts', 'plan', 'team', 'docs']) {
    assert.ok(owner.data.includes('data-page="' + page + '"'), page)
  }
  assert.doesNotMatch(owner.data, /__STS_(USER|ROLES)__/)
  for (const { data, headers } of [guest, owner]) {
    const script = data.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/)
    assert.ok(script)
    assert.ok(headers.get('content-security-policy').includes("'nonce-" + script[1] + "'"))
    // Parse the emitted JavaScript without executing any browser actions.
    new Script(script[2])
  }
})

test('В интерфейс передаются 11 разных исполнителей с ролями и примерами', async t => {
  const { request } = await fixture(t)
  const { data } = await request('/center', 0)
  const teamDeclaration = data.match(/\bteam\s*=\s*(\[.*?\])\s*;/s)
  assert.ok(teamDeclaration, 'Нет списка исполнителей')
  const team = JSON.parse(teamDeclaration[1])
  assert.equal(team.length, 11)
  assert.equal(new Set(team.map(([name]) => name)).size, 11)
  for (const row of team) {
    assert.equal(row.length, 3)
    assert.ok(row.every(value => typeof value === 'string' && value.trim()))
  }
})

test('Сводка, план и история поручений доступны только владельцу', async t => {
  const { request } = await fixture(t)
  for (const [user, status] of [[null, 401], [1, 403], [2, 403]]) {
    if (user !== null) await request('/center', user, undefined, 403)
    await request(center, user, load, status)
    await request(center, user, save(0), status)
    await request(research, user, { op: 'list' }, status)
  }
  const { data } = await request(center, 0, load)
  assert.equal(data.rev, 0)
  assert.equal(data.plan, null)
  assert.equal(data.feed, null)
  assert.deepEqual(data.docs, sheets)
  process.env.CENTER_SHEETS_V1 = sheets.slice(1).join(',')
  assert.deepEqual((await request(center, 0, load)).data.docs, [])
})

test('До первой сводки центр возвращает данные основного кабинета отдельно', async t => {
  const { request, store, now } = await fixture(t)
  const values = { orders: 10, ready: 4, active: 3, waiting: 2, stock: 5, lowStock: 1, companies: 8 }
  const at = now - 120
  await store.setJSON('panel', { snapshot: { at, values: { ...values, unused: 42 } } })
  const { data } = await request(center, 0, load)
  assert.equal(data.feed, null)
  assert.deepEqual(data.historic, { at, ...values })
  assert.equal(data.active, 0)
})

test('Сводка из 20 показателей допускает повтор, но не потерю свежих данных', async t => {
  const { request, now, feedAuth } = await fixture(t)
  const feed = { at: now, v: [10, 4, 3, 2, 9000, 7000, 2000, 1, 2, 3, 4, 3, 6, 5, 8, 7, 9, 10, 11, 0] }
  const publish = (payload, status) => request(feedPath, null, payload, status, feedAuth)
  await request(feedPath, 0, feed, 403)
  await request(center, null, load, 401, feedAuth)
  const first = await publish(feed, 200)
  assert.deepEqual(first.data, { ok: true, at: now, verified: true, count: 20 })
  assert.deepEqual((await publish(feed, 200)).data, first.data)
  await publish({ ...feed, at: now - 60 }, 409)
  await publish({ ...feed, v: feed.v.with(19, 1) }, 409)
  for (const v of [feed.v.slice(1), feed.v.with(4, 5000), feed.v.with(0, 1), feed.v.with(13, 7)]) {
    await publish({ at: now + 1, v }, 400)
  }
  await publish({ ...feed, at: now - 4000 }, 400)
  await publish({ ...feed, at: now + 600 }, 400)
  assert.deepEqual((await request(center, 0, load)).data.feed, feed)
})

test('Некорректный план не заменяет последнюю сохранённую версию', async t => {
  const { request } = await fixture(t)
  const initial = save(0)
  await request(center, 0, initial)
  const { plan } = initial
  for (const change of [{ goal: 1 }, { vol: plan.vol.with(1, 99) }, { inputs: plan.inputs.with(0, [5, 6, 7, 8]) }]) {
    await request(center, 0, { op: 'save', rev: 1, plan: { ...plan, ...change } }, 400)
  }
  const { data } = await request(center, 0, load)
  assert.equal(data.rev, 1)
  assert.deepEqual(data.plan, plan)
  assert.equal((await request(center, 3, load)).data.plan, null)
})

test('При сохранении одной версии с двух устройств проходит ровно одна правка', async t => {
  const { request } = await fixture(t)
  await request(center, 0, save(0))
  const changes = [save(1, 2900), save(1, 3200)]
  const replies = await Promise.all(changes.map(change => request(center, 0, change, [200, 409])))
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409])
  const winner = replies.findIndex(r => r.status === 200)
  await request(center, 0, changes[1 - winner], 409)
  const { data } = await request(center, 0, load)
  assert.equal(data.rev, 2)
  assert.deepEqual(data.plan, changes[winner].plan)
})

test('История показывает 11 ролей, скрывает чужие поручения и учитывает отмену', async t => {
  const { request, users, store } = await fixture(t)
  // Keep the worker's wake-up messages out of the test output.
  t.mock.method(console, 'info', () => {})
  const rows = Array.from({ length: 11 }, (_, agent) => ({
    id: 'job_' + agent, owner: users[0].id, agent, state: 'queued', text: 'Пример ' + agent, created: Date.now()
  }))
  // One finished job leaves room for the second owner within the shared limit.
  Object.assign(rows[10], { state: 'done', finishedAt: Date.now(), result: 'Готово' })
  const other = { ...rows[0], owner: users[3].id, id: 'other' }
  await store.setJSON('research/v1', { rows: [...rows, other] })
  const list = { op: 'list' }
  const jobs = (await request(research, 0, list)).data.rows
  assert.deepEqual(jobs.map(job => job.agent), rows.map(job => job.agent))
  assert.equal((await request(center, 0, load)).data.active, 10)
  assert.equal((await request(center, 3, load)).data.active, 1)
  const cancel = { op: 'cancel', id: rows[0].id }
  await request(research, 3, cancel, 404)
  await request(research, 0, cancel)
  await request(research, 0, cancel)
  assert.equal((await request(center, 0, load)).data.active, 9)
  assert.equal((await request(research, 0, list)).data.rows[0].state, 'cancelled')
  assert.deepEqual((await request(research, 3, list)).data.rows.map(r => r.id), [other.id])
})
