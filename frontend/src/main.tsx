import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Gamepad2,
  Grid2X2,
  Compass,
  Search,
  ShoppingBag,
  UserRound,
  LogOut,
  Zap,
  Tag,
} from 'lucide-react'
import { api, useData, useRoute } from './api'
import { useCart } from './cart'
import { Home, Catalog, Detail, State } from './storefront'
import { Auth, CartPage, History, OrderPage } from './account'
import './style.css'
function Brand() {
  return (
    <a className="brand" href="#/" aria-label="Arcade Relay home">
      <span className="mark">
        <Zap fill="currentColor" size={23} />
      </span>
      ARCADE<span className="brandLight">RELAY</span>
    </a>
  )
}
function App() {
  const { path, query } = useRoute(),
    params = new URLSearchParams(query)
  const account = useData<{ email: string | null }>('me')
  const [email, setEmail] = useState<string | null | undefined>(undefined),
    [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const basket = useCart()
  useEffect(() => {
    const expired = () => setEmail(null)
    window.addEventListener('relay-session-expired', expired)
    return () => window.removeEventListener('relay-session-expired', expired)
  }, [])
  useEffect(() => {
    if (account.data) setEmail(account.data.email)
  }, [account.data])
  useEffect(() => {
    setSearch(
      path === '/store' ? (new URLSearchParams(query).get('q') ?? '') : '',
    )
  }, [path, query])
  function submit(e: FormEvent) {
    e.preventDefault()
    location.hash =
      '/store' +
      (search.trim() ? '?q=' + encodeURIComponent(search.trim()) : '')
  }
  async function logout() {
    try {
      await api('logout', {})
      setEmail(null)
      setError('')
      location.hash = '/'
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const protectedPage =
    path === '/checkout' || path === '/orders' || path.startsWith('/orders/')
  const next = params.get('next') || '/'
  const safeNext = /^\/(checkout|cart|orders(\/\d+)?)$/.test(next) ? next : '/'
  let page
  if (protectedPage && email === undefined) page = <State {...account} />
  else if (protectedPage && !email)
    page = <Auth register={false} onLogin={setEmail} next={path} />
  else if (path === '/') page = <Home />
  else if (path === '/store') page = <Catalog query={query} />
  else if (path.startsWith('/game/'))
    page = <Detail key={path} slug={path.slice(6)} basket={basket} />
  else if (path === '/cart' || path === '/checkout')
    page = (
      <CartPage
        key={path}
        basket={basket}
        email={email ?? null}
        checkout={path === '/checkout'}
        onExpired={() => setEmail(null)}
      />
    )
  else if (path === '/login' || path === '/register')
    page = (
      <Auth
        key={path}
        register={path === '/register'}
        onLogin={setEmail}
        next={safeNext}
      />
    )
  else if (path === '/orders') page = <History key={email} />
  else if (/^\/orders\/\d+$/.test(path))
    page = <OrderPage key={String(email) + path} id={path.slice(8)} />
  else
    page = (
      <div className="panel">
        <h1>Page not found</h1>
        <a href="#/store">Browse catalog</a>
      </div>
    )
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('main')?.focus()
        }}
      >
        Skip to content
      </a>
      <header>
        <div className="wrap top">
          <Brand />
          <form className="global" onSubmit={submit} role="search">
            <button aria-label="Search">
              <Search size={20} />
            </button>
            <input
              aria-label="Search games from any page"
              placeholder="Search games and digital keys"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={100}
            />
          </form>
          <div className="userNav">
            {email ? (
              <>
                <a href="#/orders">
                  <UserRound /> My orders
                </a>
                <button className="icon" aria-label="Sign out" onClick={logout}>
                  <LogOut size={17} />
                </button>
              </>
            ) : (
              <a href="#/login">
                <UserRound /> Sign in
              </a>
            )}
            <a
              className="bag"
              href="#/cart"
              aria-label={
                'Cart with ' +
                basket.cart.lines.reduce((n, l) => n + l.qty, 0) +
                ' items'
              }
            >
              <ShoppingBag />
              <b>{basket.cart.lines.reduce((n, l) => n + l.qty, 0)}</b>
            </a>
          </div>
        </div>
        <nav>
          <div className="wrap">
            <a className={path === '/' ? 'active' : ''} href="#/">
              <Compass />
              Discover
            </a>
            <a
              className={
                path === '/store' && params.get('sort') !== 'deal'
                  ? 'active'
                  : ''
              }
              href="#/store"
            >
              <Grid2X2 />
              Game catalog
            </a>
            <a
              className={params.get('sort') === 'deal' ? 'active' : ''}
              href="#/store?sort=deal"
            >
              <Tag />
              Deals
            </a>
          </div>
        </nav>
      </header>
      <main tabIndex={-1} id="main" className="wrap">
        {error && <p role="alert">{error}</p>}
        {page}
      </main>
      <footer>
        <div className="wrap">
          <Brand />
          <small>
            <Gamepad2 size={15} /> Demo marketplace · EUR
          </small>
        </div>
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
