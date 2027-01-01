import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

// Exercise the actual manager helpers without initialising the DOM or network.
const html = readFileSync(new URL('../manager.html', import.meta.url), 'utf8')
const source = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1]
const browser = createContext({})
runInContext(source.match(/^const normalize=.*$/m)[0], browser)
for (const name of ['quoteCents', 'vendorProducts']) {
  const definition = source.match(new RegExp('^function ' + name + '\\([\\s\\S]*?^\\}', 'm'))
  assert.ok(definition, 'Missing browser helper ' + name)
  runInContext(definition[0], browser)
}

test('Сумма по прайсу округляется до копейки с учётом тысячных долей количества', () => {
  const { quoteCents } = browser
  assert.equal(quoteCents(12345, '1,250'), 15431n)
  assert.equal(quoteCents(12345, '1.250'), 15431n)
  assert.equal(quoteCents(99, 1.5), 149n)
  assert.equal(quoteCents(499, '0,001'), 0n)
  assert.equal(quoteCents(500, '0.001'), 1n)
  assert.equal(quoteCents(501, 0.001), 1n)
  assert.equal(quoteCents(1_000_000_000_000, 1_000_000), 1_000_000_000_000_000_000n)
  assert.equal(quoteCents(999_999_999_991, '999999.921'), 999_999_920_991_000_001n)
})

test('Нулевая цена отличается от отсутствующей, некорректная цена или количество не дают суммы', () => {
  const { quoteCents } = browser
  assert.equal(quoteCents(0, '5,25'), 0n)
  for (const price of [null, undefined, -1, 0.25, NaN, Infinity, '150', 1_000_000_000_001]) {
    assert.equal(quoteCents(price, '2'), null, 'Цена ' + String(price))
  }
  for (const amount of [null, undefined, '', '  ', '1,', '1.2.3', '1e2', '1 кг', '0,000', 0,
    -2, '-0,1', '1.0001', 0.0001, '1000000,001', 1_000_001, NaN, Infinity, [2], false]) {
    assert.equal(quoteCents(150, amount), null, 'Количество ' + String(amount))
  }
  assert.equal(quoteCents(0, 0), null)
})

test('Список и поиск по названию или артикулу ограничены выбранным поставщиком', () => {
  const { vendorProducts } = browser
  const catalog = [
    { id: 'item_001', vendorId: 'vendor_A', name: 'Крепёж стальной', sku: 'MX-123', listPrice: 2200 },
    { id: 'item_002', vendorId: 'vendor_B', name: 'Крепёж стальной', sku: 'MX-123', listPrice: 9900 },
    { id: 'item_003', vendorId: 'vendor_A', name: 'Шайба', sku: '', listPrice: null },
    { id: 'item_004', vendorId: null, name: 'Крепёж стальной', sku: 'MX-123', listPrice: 50 }
  ]
  const ids = (vendorId, query) => Array.from(vendorProducts(catalog, vendorId, query), row => row.id)
  assert.deepEqual(ids('vendor_A').sort(), ['item_001', 'item_003'])
  assert.deepEqual(ids('vendor_A', 'РЕПЕЖ'), ['item_001'])
  assert.deepEqual(ids('vendor_B', 'x-12'), ['item_002'])
  assert.deepEqual(ids('vendor_B', 'шайба'), [])
  assert.deepEqual(ids('vendor_A', 'Шай'), ['item_003'])
  for (const id of ['', null, undefined, 'vendor_C']) assert.deepEqual(ids(id), [])
})
