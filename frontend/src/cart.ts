import { useEffect, useState } from 'react'
import type { Offer, Product } from './api'
export interface CartLine {
  offer: number
  qty: number
  cents: number
  slug: string
  title: string
  art: string
  seller: string
}
type Payment = 'approve' | 'decline'
interface Cart {
  ref: string
  lines: CartLine[]
  pending?: { email: string; payment: Payment }
}
const storageKey = 'arcade-relay.cart.v1'
const fresh = (lines: CartLine[] = []): Cart => ({
  ref: crypto.randomUUID(),
  lines,
})
function read(): Cart {
  try {
    const cart = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (
      cart &&
      typeof cart.ref === 'string' &&
      Array.isArray(cart.lines) &&
      cart.lines.every(
        (l: CartLine) =>
          l &&
          Number.isInteger(l.offer) &&
          l.qty >= 1 &&
          l.qty <= 10 &&
          typeof l.title === 'string',
      )
    )
      return cart
  } catch {
    /* An invalid or obsolete cart can be replaced. */
  }
  return fresh()
}
export function useCart() {
  const [cart, setCart] = useState(read)
  useEffect(() => {
    const update = (e: StorageEvent) => {
      if (e.key === storageKey) setCart(read())
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [])
  function save(next: Cart) {
    localStorage.setItem(storageKey, JSON.stringify(next))
    setCart(next)
  }
  function edit(lines: CartLine[]) {
    if (!cart.pending) save(fresh(lines))
  }
  function add(p: Product, o: Offer) {
    if (cart.pending) throw new Error('Finish your pending checkout first.')
    const old = cart.lines.find((l) => l.offer === o.id)
    if ((old?.qty ?? 0) >= Math.min(o.stock, 10))
      throw new Error('You reached the available quantity for this seller.')
    if (!old && cart.lines.length >= 30)
      throw new Error('Your cart can hold up to 30 seller offers.')
    const item = {
      offer: o.id,
      qty: (old?.qty ?? 0) + 1,
      cents: o.price_cents,
      slug: p.slug,
      title: p.title,
      art: p.art,
      seller: o.seller,
    }
    edit(
      old
        ? cart.lines.map((l) => (l.offer === o.id ? item : l))
        : [...cart.lines, item],
    )
  }
  function begin(email: string, payment: Payment) {
    if (cart.pending && cart.pending.email !== email)
      throw new Error('Sign in with the account that started this checkout.')
    const next = cart.pending ? cart : { ...cart, pending: { email, payment } }
    save(next)
    return {
      request: next.ref,
      payment: next.pending!.payment,
      items: next.lines.map(({ offer, qty, cents }) => ({ offer, qty, cents })),
    }
  }
  function finish(ref: string, paid: boolean) {
    const current = read()
    if (current.ref === ref) save(fresh(paid ? [] : current.lines))
    else setCart(current)
  }
  return { cart, add, edit, begin, finish }
}
export type Basket = ReturnType<typeof useCart>
