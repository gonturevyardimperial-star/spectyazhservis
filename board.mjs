// Same task format and per-item revisions as tasks_store.py. The caller must
// persist the returned board atomically, using the storage version it read.
const BOARD_BYTES = 1024 * 1024
const BATCH_BYTES = 65536
const refs = new Set([7, 7, 6, 7, 7, 6].flatMap((n, d) =>
  Array.from({ length: n }, (_, i) => d * 10 + i)))
const fields = {
  add: ['task'], done: ['id', 'done'], delete: ['id'],
  edit: ['id', 'title', 'url', 'ref'], status: ['ref', 'status']
}
const encoder = new TextEncoder()
function check(ok, status = 400) {
  if (!ok) {
    const message = status === 409 ? 'Конфликт изменений' : 'Неверные данные задачи или статуса'
    throw Object.assign(new Error(message), { status })
  }
}
function record(x, keys) {
  check(x !== null && typeof x === 'object' && !Array.isArray(x) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(x)))
  if (keys) check(Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k)))
}
function revision(n) {
  check(Number.isSafeInteger(n) && n >= 0)
}
function identifier(id) {
  check(typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id) &&
    id !== 'prototype' && !Object.hasOwn(Object.prototype, id))
}
function checkStatus(ref, status) {
  check(refs.has(ref) && Number.isInteger(status) && status >= 0 && status <= 3)
}
function text(value, limit) {
  check(typeof value === 'string' && value.length <= limit * 2 &&
    [...value].length <= limit && !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value))
}
function taskFields(title, url, ref) {
  text(title, 150)
  title = title.trim()
  check(title && (ref === -1 || refs.has(ref)))
  text(url, 4096)
  if (url) {
    // URL alone accepts e.g. "https:///host" and silently strips empty credentials.
    const authority = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1]
    check(authority && !/[@%]/.test(authority) && !/[\s\\]/u.test(url))
    let parsed
    try { parsed = new URL(url) } catch { check(false) }
    check(!parsed.username && !parsed.password && parsed.port !== '0' &&
      /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/i.test(parsed.hostname))
  }
  return title
}
function task(row) {
  check(Array.isArray(row) && row.length === 7)
  const [title, done, url, ref, kind, mode, id] = row
  identifier(id)
  check(typeof done === 'boolean' && ['manual', 'ai', 'suggested'].includes(kind) &&
    [null, 'manual', 'auto'].includes(mode))
  return [taskFields(title, url, ref), done, url, ref, kind, mode, id]
}
function normalize(op) {
  record(op)
  check(typeof op.op === 'string' && Object.hasOwn(fields, op.op))
  record(op, ['op', 'base', ...fields[op.op]])
  revision(op.base)
  if (op.op === 'add') return { ...op, task: task(op.task) }
  if (op.op === 'status') checkStatus(op.ref, op.status)
  else {
    identifier(op.id)
    if (op.op === 'done') check(typeof op.done === 'boolean')
    if (op.op === 'edit') return { ...op, title: taskFields(op.title, op.url, op.ref) }
  }
  return { ...op }
}
function fit(value, limit) {
  check(encoder.encode(JSON.stringify(value)).length <= limit)
  return value
}

export function validateBoard(board) {
  record(board, ['rev', 'tasks', 'status', 'deleted', '_changed'])
  const { rev, tasks, status, deleted, _changed } = board
  revision(rev)
  record(status)
  record(_changed)
  check(Array.isArray(tasks) && Array.isArray(deleted) &&
    tasks.length <= 10000 && deleted.length <= 50000)
  const result = { rev, tasks: [], status: {}, deleted: [], _changed: {} }
  const ids = new Set()
  for (const raw of tasks) {
    const row = task(raw)
    check(!ids.has(row[6]))
    ids.add(row[6])
    result.tasks.push(row)
  }
  for (const id of deleted) {
    identifier(id)
    check(!ids.has(id))
    ids.add(id)
    result.deleted.push(id)
  }
  for (const [k, value] of Object.entries(status)) {
    check(String(Number(k)) === k)
    checkStatus(Number(k), value)
    result.status[k] = value
    ids.add('status:' + k)
  }
  for (const [k, value] of Object.entries(_changed)) {
    check(ids.has(k))
    revision(value)
    check(value <= rev)
    result._changed[k] = value
  }
  return fit(result, BOARD_BYTES)
}

export function publicBoard(board) {
  const { rev, tasks, status, deleted } = validateBoard(board)
  return { rev, tasks, status, deleted }
}

export function applyBoard(board, ops) {
  check(Array.isArray(ops) && ops.length <= 1000)
  const batch = fit(Array.from(ops, normalize), BATCH_BYTES)
  const data = validateBoard(board)
  const rows = new Map(data.tasks.map(row => [row[6], row]))
  const dead = new Set(data.deleted)
  const touched = new Set()
  for (const op of batch) {
    check(op.base <= data.rev, 409)
    const key = op.op === 'status' ? 'status:' + op.ref : op.op === 'add' ? op.task[6] : op.id
    if (dead.has(key)) continue
    const row = rows.get(key)
    const current = (data._changed[key] ?? 0) <= op.base
    if (op.op === 'add') {
      if (row) continue // A retried creation cannot overwrite a later edit.
      rows.set(key, op.task)
      data.tasks.unshift(op.task)
    } else if (op.op === 'status') {
      if ((data.status[op.ref] ?? 0) === op.status) continue
      check(current, 409)
      data.status[op.ref] = op.status
    } else if (op.op === 'delete') {
      check(current, 409)
      if (row) {
        rows.delete(key)
        data.tasks.splice(data.tasks.indexOf(row), 1)
      }
      // Remember even an unknown ID in case its add arrives out of order.
      dead.add(key)
      data.deleted.push(key)
    } else {
      check(row, 409)
      const next = [...row]
      if (op.op === 'done') {
        next[1] = op.done
        if (next[4] === 'suggested') next[5] = 'manual'
      } else {
        next[0] = op.title
        next.splice(2, 4, op.url, op.ref, 'manual', null)
      }
      if (next.every((v, i) => v === row[i])) continue
      check(current, 409)
      row.splice(0, 7, ...next)
    }
    touched.add(key)
  }
  if (touched.size) {
    revision(++data.rev)
    for (const key of touched) data._changed[key] = data.rev
    check(data.tasks.length <= 10000 && data.deleted.length <= 50000)
    fit(data, BOARD_BYTES)
  }
  return data
}
