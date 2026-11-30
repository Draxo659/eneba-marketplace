import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  LockKeyhole,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  api,
  ApiError,
  gameLink,
  money,
  useData,
  type Order,
  type Product,
  type Receipt,
} from './api'
import type { Basket } from './cart'
import { State } from './storefront'
export function Auth({
  register,
  onLogin,
  next,
}: {
  register: boolean
  onLogin: (email: string) => void
  next: string
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const user = await api<{ email: string }>(
        register ? 'register' : 'login',
        { email: form.get('email'), password: form.get('password') },
      )
      onLogin(user.email)
      location.hash = next
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel auth">
      <KeyRound className="accent" />
      <h1>{register ? 'Create an account' : 'Welcome back'}</h1>
      <form onSubmit={submit}>
        <label>
          Email address
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            maxLength={254}
          />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete={register ? 'new-password' : 'current-password'}
          />
        </label>
        {register && <small>Use at least 8 characters.</small>}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}{' '}
          <ArrowRight size={17} />
        </button>
      </form>
      <a
        href={
          '#/' +
          (register ? 'login' : 'register') +
          '?next=' +
          encodeURIComponent(next)
        }
      >
        {register
          ? 'Already registered? Sign in'
          : 'New here? Create an account'}
      </a>
    </section>
  )
}
export function CartPage({
  basket,
  email,
  checkout,
  onExpired,
}: {
  basket: Basket
  email: string | null
  checkout: boolean
  onExpired: () => void
}) {
  const { cart, edit, begin, finish } = basket
  const [pay, setPay] = useState<'approve' | 'decline'>(
    cart.pending?.payment ?? 'approve',
  )
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  const locked = !!cart.pending || busy
  const total = cart.lines.reduce((n, l) => n + l.cents * l.qty, 0)
  async function refresh() {
    setBusy(true)
    setMsg('')
    try {
      const lines = await Promise.all(
        cart.lines.map(async (l) => {
          const p = await api<Product>(
              'products/' + encodeURIComponent(l.slug),
            ),
            o = p.offers.find((x) => x.id === l.offer)
          return {
            ...l,
            qty: Math.min(l.qty, o?.stock ?? 0),
            cents: o?.price_cents ?? l.cents,
          }
        }),
      )
      edit(lines.filter((l) => l.qty > 0))
      setMsg(
        'Cart refreshed. Review current prices and quantities before checkout.',
      )
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function buy() {
    if (!email || busy) return
    setBusy(true)
    setMsg('')
    try {
      const request = begin(email, pay)
      const receipt = await api<{ id: number }>('checkout', request)
      finish(request.request, true)
      location.hash = '/orders/' + receipt.id
    } catch (e) {
      if (e instanceof ApiError && [400, 402, 409, 415].includes(e.status))
        finish(cart.ref, false)
      if (e instanceof ApiError && e.status === 401) {
        onExpired()
        location.hash = '/login?next=%2Fcheckout'
      }
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!cart.lines.length)
    return (
      <section className="panel">
        <h1>Your cart is empty</h1>
        <a className="primary" href="#/store">
          Browse games <ArrowRight size={16} />
        </a>
      </section>
    )
  return (
    <>
      <div className="crumb">
        <a href="#/store">Catalog</a> / Cart{checkout ? ' / Checkout' : ''}
      </div>
      <h1 className="pageTitle">{checkout ? 'Checkout' : 'Your cart'}</h1>
      <div className="cartLayout">
        <div>
          {cart.lines.map((l) => (
            <div className="line" key={l.offer}>
              <img src={l.art} alt="" />
              <div className="lineName">
                <a href={gameLink(l.slug)}>{l.title}</a>
                <small>
                  {l.seller} · {money(l.cents)} each
                </small>
                <div className="qty">
                  <button
                    aria-label={'Decrease ' + l.title}
                    disabled={locked || l.qty <= 1}
                    onClick={() =>
                      edit(
                        cart.lines.map((x) =>
                          x.offer === l.offer ? { ...x, qty: x.qty - 1 } : x,
                        ),
                      )
                    }
                  >
                    <Minus size={13} />
                  </button>
                  {l.qty}
                  <button
                    aria-label={'Increase ' + l.title}
                    disabled={locked || l.qty >= 10}
                    onClick={() =>
                      edit(
                        cart.lines.map((x) =>
                          x.offer === l.offer ? { ...x, qty: x.qty + 1 } : x,
                        ),
                      )
                    }
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </div>
              <strong>{money(l.cents * l.qty)}</strong>
              <button
                className="icon"
                disabled={locked}
                aria-label={'Remove ' + l.title}
                onClick={() =>
                  edit(cart.lines.filter((x) => x.offer !== l.offer))
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button className="outline" disabled={locked} onClick={refresh}>
            Refresh prices and stock
          </button>
        </div>
        <aside className="panel">
          <h2>Order summary</h2>
          <p className="total">
            Total <strong>{money(total)}</strong>
          </p>
          {checkout ? (
            <>
              <label>
                Simulated payment
                <select
                  value={cart.pending?.payment ?? pay}
                  disabled={locked}
                  onChange={(e) => setPay(e.target.value as typeof pay)}
                >
                  <option value="approve">Approve payment</option>
                  <option value="decline">Decline payment</option>
                </select>
              </label>
              <p className="muted">Demo keys only. No money will be charged.</p>
              <button className="primary" disabled={busy} onClick={buy}>
                <LockKeyhole size={16} />
                {busy
                  ? 'Processing…'
                  : cart.pending
                    ? 'Resume checkout'
                    : 'Pay ' + money(total)}
              </button>
            </>
          ) : (
            <a
              className="primary"
              href={email ? '#/checkout' : '#/login?next=%2Fcheckout'}
            >
              {email ? 'Continue to checkout' : 'Sign in to checkout'}
              <ArrowRight size={16} />
            </a>
          )}
          {cart.pending && (
            <p role="status">
              Checkout is pending. Resume with the same account to retrieve the
              result.
            </p>
          )}
          {msg && <p role="status">{msg}</p>}
        </aside>
      </div>
    </>
  )
}
const statusText: Record<string, string> = {
  paid: 'Paid',
  declined: 'Payment declined',
  stock: 'Stock unavailable',
  price: 'Price changed',
}
export function History() {
  const d = useData<Order[]>('orders')
  if (!d.data) return <State {...d} />
  return (
    <>
      <h1 className="pageTitle">Order history</h1>
      {d.data.length === 0 ? (
        <div className="panel">
          Your orders will appear here. <a href="#/store">Browse games</a>
        </div>
      ) : (
        d.data.map((o) => (
          <a className="offer" href={'#/orders/' + o.id} key={o.id}>
            <div>
              <h3>Order #{o.id}</h3>
              <small>{new Date(o.created_at).toLocaleString()}</small>
            </div>
            <span>{statusText[o.status]}</span>
            <strong>{money(o.total_cents)}</strong>
            <ArrowRight size={16} />
          </a>
        ))
      )}
    </>
  )
}
export function OrderPage({ id }: { id: string }) {
  const d = useData<Receipt>('orders/' + id),
    [copy, setCopy] = useState('')
  if (!d.data) return <State {...d} />
  const o = d.data
  return (
    <>
      <div className="crumb">
        <a href="#/orders">Order history</a> / #{o.id}
      </div>
      <h1 className="pageTitle">
        {o.status === 'paid' ? 'Your keys are ready' : statusText[o.status]}
      </h1>
      <p className="muted">
        Order #{o.id} · {money(o.total_cents)} ·{' '}
        {new Date(o.created_at).toLocaleString()}
      </p>
      {o.items.map((i) => (
        <section className="panel key" key={i.code}>
          <KeyRound />
          <div>
            <h3>{i.title}</h3>
            <small>
              {i.seller} · {money(i.cents)}
            </small>
            <code>{i.code}</code>
          </div>
          <button
            className="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(i.code)
                setCopy(i.code)
              } catch {
                setCopy('Select the key text to copy it.')
              }
            }}
          >
            {copy === i.code ? <Check size={16} /> : <Copy size={16} />}{' '}
            {copy === i.code ? 'Copied' : 'Copy'}
          </button>
        </section>
      ))}
      {copy.startsWith('Select') && <p role="status">{copy}</p>}
      <a className="outline" href="#/store">
        Continue browsing <ArrowRight size={16} />
      </a>
    </>
  )
}
