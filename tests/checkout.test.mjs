import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'

let db
const migrations = new URL('../backend/migrations/', import.meta.url)
const result = async (statement, args = []) =>
  (await db.query(statement, args)).rows
const stock = async (offer) =>
  (await result('SELECT stock FROM offer_stock WHERE id=$1', [offer]))[0].stock
const line = (offer = 1, qty = 1, cents = 999) => ({ offer, qty, cents })
async function buy({
  buyer = 1,
  ref = randomUUID(),
  items = [line()],
  payment = 'approve',
} = {}) {
  return (
    await result('SELECT * FROM buy($1,$2,$3,$4)', [
      buyer,
      ref,
      JSON.stringify(items),
      payment,
    ])
  )[0]
}
before(async () => {
  db = new PGlite({ extensions: { pg_trgm } })
  for (const f of (await readdir(migrations)).sort())
    await db.exec(await readFile(new URL(f, migrations), 'utf8'))
  await db.exec(
    "INSERT INTO accounts(email,password_hash) VALUES ('a@example.test','unused'),('b@example.test','unused')",
  )
})
after(async () => {
  await db?.close()
})
test('seed has eight games, three independent seller offers per game and unique keys', async () => {
  const rows = await result(
    'SELECT product_id,count(*)::int AS n FROM offer_stock GROUP BY product_id',
  )
  assert.equal(rows.length, 8)
  assert.ok(rows.every((r) => r.n === 3))
  assert.equal(
    (await result('SELECT count(DISTINCT code)::int AS n FROM inventory'))[0].n,
    288,
  )
})
test('exact retry delivers the same receipt once, and changed payload is rejected', async () => {
  const ref = randomUUID(),
    before = await stock(1)
  const first = await buy({ ref, items: [line(1, 2)] })
  assert.equal(first.outcome, 'paid')
  assert.deepEqual(await buy({ ref, items: [line(1, 2)] }), first)
  assert.equal((await buy({ ref })).outcome, 'reused')
  assert.equal(await stock(1), before - 2)
  const items = await result(
    'SELECT i.unit_cents,k.code FROM order_items i JOIN inventory k ON k.id=i.key_id WHERE order_id=$1',
    [first.order_number],
  )
  assert.equal(items.length, 2)
  assert.equal(new Set(items.map((i) => i.code)).size, 2)
  const [o] = await result('SELECT total_cents FROM orders WHERE id=$1', [
    first.order_number,
  ])
  assert.equal(o.total_cents, 1998)
})
test('failed simulation persists its outcome and never consumes stock', async () => {
  const before = await stock(1),
    ref = randomUUID()
  const first = await buy({ ref, payment: 'decline' })
  assert.equal(first.outcome, 'declined')
  assert.deepEqual(await buy({ ref, payment: 'decline' }), first)
  assert.equal(await stock(1), before)
})
test('one invalid line rolls back delivery for the entire cart', async () => {
  const before = await stock(1)
  for (const [bad, outcome] of [
    [line(2, 1, 1), 'price'],
    [line(2, 13, 1124), 'stock'],
    [line(9999), 'stock'],
  ]) {
    const o = await buy({ items: [line(), bad] })
    assert.equal(o.outcome, outcome)
    assert.equal(
      (
        await result('SELECT * FROM order_items WHERE order_id=$1', [
          o.order_number,
        ])
      ).length,
      0,
    )
    assert.equal(await stock(1), before)
  }
})
test('a price change after adding to cart requires a fresh quote', async () => {
  await db.exec('UPDATE offers SET price_cents=1800 WHERE id=3')
  assert.equal((await buy({ items: [line(3, 1, 1249)] })).outcome, 'price')
  assert.equal((await buy({ items: [line(3, 1, 1800)] })).outcome, 'paid')
})
test('request identifiers are scoped to the buyer', async () => {
  const ref = randomUUID(),
    one = await buy({ ref }),
    two = await buy({ ref, buyer: 2 })
  assert.notEqual(one.order_number, two.order_number)
})
test('catalog matches a fragment and a transposed letter using pg_trgm', async () => {
  for (const term of ['overdr', 'overdirve']) {
    const hits = await result(
      'SELECT title FROM products WHERE strpos(lower(title),$1)>0 OR word_similarity($1,lower(title))>=0.32',
      [term],
    )
    assert.ok(hits.some((x) => x.title === 'Neon Overdrive'))
  }
})
test('inventory constraint refuses a second sale of an allocated key', async () => {
  await assert.rejects(
    db.exec('INSERT INTO order_items SELECT * FROM order_items LIMIT 1'),
    { code: '23505' },
  )
})
