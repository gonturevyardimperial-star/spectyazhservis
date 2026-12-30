import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBoard, publicBoard } from '../board.mjs'

const empty = () => ({ rev: 0, tasks: [], status: {}, deleted: [], _changed: {} })
const add = () => ({ op: 'add', base: 0, task: ['Проверить макет', false, '', 10, 'suggested', 'auto', 'a'] })
const edit = { op: 'edit', base: 1, id: 'a', title: '  Согласовать макет  ', url: 'https://example.org/draft', ref: 11 }
const done = { op: 'done', base: 1, id: 'a', done: true }
const status = { op: 'status', base: 1, ref: 10, status: 2 }

function twoTasks() {
  return applyBoard(empty(), [
    add(),
    { op: 'add', base: 0, task: ['Заказать печать', false, '', -1, 'manual', null, 'b'] }
  ])
}

test('Ручная отметка меняет режим подсказки, а правка сохраняет отметку', () => {
  const marked = applyBoard(applyBoard(empty(), [add()]), [done])
  assert.deepEqual(marked.tasks, [['Проверить макет', true, '', 10, 'suggested', 'manual', 'a']])
  const edited = applyBoard(marked, [{ ...edit, base: 2 }])
  assert.deepEqual(edited.tasks, [['Согласовать макет', true, edit.url, 11, 'manual', null, 'a']])
  assert.equal(edited.rev, 3)
})

test('Два устройства с одной версией доски независимо меняют разные задачи и статусы', () => {
  const initial = twoTasks()
  assert.equal(initial.rev, 1)
  const phone = applyBoard(initial, [edit, status])
  const merged = applyBoard(phone, [{ ...done, id: 'b' }, { ...status, ref: 11, status: 3 }])
  assert.equal(merged.rev, 3)
  assert.deepEqual(merged.tasks, [
    ['Заказать печать', true, '', -1, 'manual', null, 'b'],
    ['Согласовать макет', false, edit.url, 11, 'manual', null, 'a']
  ])
  assert.deepEqual(merged.status, { 10: 2, 11: 3 })
})

test('Повтор запроса не затирает правку и не повышает версию', () => {
  const batch = [edit, status, { ...done, id: 'b' }]
  const saved = applyBoard(twoTasks(), batch)
  const before = structuredClone(saved)
  assert.deepEqual(applyBoard(saved, [add(), ...batch]), before)
})

test('Удаление защищает от повторного и запоздалого добавления', () => {
  const remove = { op: 'delete', base: 1, id: 'a' }
  const deleted = applyBoard(applyBoard(empty(), [add()]), [remove])
  assert.deepEqual(deleted.tasks, [])
  assert.deepEqual(deleted.deleted, ['a'])
  assert.deepEqual(applyBoard(structuredClone(deleted), [remove, add(), done]), deleted)
  const early = applyBoard(empty(), [{ ...remove, base: 0 }])
  assert.deepEqual(applyBoard(structuredClone(early), [add()]), early)
})

test('Устаревшая правка того же элемента и будущая версия вызывают конфликт', () => {
  const saved = applyBoard(twoTasks(), [edit, status])
  for (const op of [
    done,
    { op: 'delete', base: 1, id: 'a' },
    { ...status, status: 1 },
    { ...done, id: 'b', base: 3 }
  ]) {
    assert.throws(() => applyBoard(saved, [op]), { status: 409 })
  }
})

test('Ошибка в конце пакета отменяет все его изменения', () => {
  const saved = applyBoard(twoTasks(), [edit])
  const before = structuredClone(saved)
  const valid = [{ ...done, id: 'b' }, status]
  assert.throws(() => applyBoard(saved, [...valid, done]), { status: 409 })
  assert.deepEqual(saved, before)
  assert.throws(() => applyBoard(saved, [...valid, { ...edit, base: 2, title: '  ' }]), { status: 400 })
  assert.deepEqual(saved, before)
})

test('publicBoard отдаёт копию данных без служебных версий', () => {
  const saved = applyBoard(twoTasks(), [status, { op: 'delete', base: 1, id: 'b' }])
  const view = publicBoard(saved)
  assert.deepEqual(view, { rev: 2, tasks: [add().task], status: { 10: 2 }, deleted: ['b'] })
  view.tasks[0][0] = 'Черновик'
  view.status[10] = 0
  view.deleted.pop()
  assert.deepEqual(saved.tasks, [add().task])
  assert.deepEqual(saved.status, { 10: 2 })
  assert.deepEqual(saved.deleted, ['b'])
})
