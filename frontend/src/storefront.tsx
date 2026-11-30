import { useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Globe2,
  Layers3,
  Monitor,
  SlidersHorizontal,
  Tag,
  ShoppingBag,
  Sparkles,
} from 'lucide-react'
import {
  gameLink,
  money,
  useData,
  type Banner,
  type Game,
  type Product,
  type Rail,
} from './api'
import type { Basket } from './cart'
export function State({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <div className="state" role={error ? 'alert' : 'status'}>
      {error || 'Loading…'}{' '}
      {error && (
        <button className="outline" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  )
}
export function Card({ p }: { p: Game }) {
  const saving = Math.round((1 - p.cents / p.list_cents) * 100)
  return (
    <a className="card" href={gameLink(p.slug)}>
      <div className="art">
        <img src={p.art} alt="" loading="lazy" />
        {saving > 0 && <b className="discount">−{saving}%</b>}
      </div>
      <div className="cardbody">
        <small>
          {p.platform} <span>·</span> {p.region}
        </small>
        <h3>{p.title}</h3>
        <div className="price">
          {p.stock ? (
            <>
              <span>From</span> <strong>{money(p.cents)}</strong>
            </>
          ) : (
            <small>Sold out</small>
          )}
          {saving > 0 && <del>{money(p.list_cents)}</del>}
        </div>
      </div>
    </a>
  )
}
function Shelf({
  path,
  icon,
  link,
}: {
  path: string
  icon: ReactNode
  link: string
}) {
  const d = useData<Rail>(path)
  if (!d.data) return <State {...d} />
  return (
    <section className="shelf">
      <div className="sectionhead">
        <h2>
          {icon}
          {d.data.title}
        </h2>
        <a href={link}>
          Browse catalog <ChevronRight size={16} />
        </a>
      </div>
      <div className="grid">
        {d.data.products.map((p) => (
          <Card key={p.id} p={p} />
        ))}
      </div>
    </section>
  )
}
function Hero() {
  const d = useData<Banner>('home/spotlight')
  if (!d.data) return <State {...d} />
  const b = d.data
  return (
    <section
      className="hero"
      style={{ backgroundImage: 'url("' + b.product.art + '")' }}
    >
      <div className="heroInner">
        <div className="eyebrow">
          <i />
          {b.kicker}
        </div>
        <h1>{b.headline}</h1>
        <p>{b.body}</p>
        <a className="primary" href={gameLink(b.product.slug)}>
          {b.cta}
          <ArrowUpRight size={19} />
        </a>
      </div>
    </section>
  )
}
export function Home() {
  return (
    <>
      <Hero />
      <Shelf path="home/picks" icon={<Sparkles />} link="#/store" />
      <Shelf path="home/deals" icon={<Tag />} link="#/store?sort=deal" />
    </>
  )
}
export function Catalog({ query }: { query: string }) {
  const params = new URLSearchParams(query)
  const facets = useData<{ platforms: string[]; regions: string[] }>('facets')
  const d = useData<Game[]>('catalog?' + params.toString())
  function change(key: string, value: string) {
    if (value) params.set(key, value)
    else params.delete(key)
    location.hash = '/store?' + params
  }
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    change('q', String(new FormData(e.currentTarget).get('q') ?? '').trim())
  }
  return (
    <>
      <div className="crumb">
        <a href="#/">Discover</a> / Catalog
      </div>
      <h1 className="pageTitle">
        {params.get('q') ? 'Search results' : 'Game catalog'}
      </h1>
      <form className="catalogSearch" onSubmit={search}>
        <input
          key={params.get('q')}
          name="q"
          aria-label="Search catalog"
          placeholder="Search by game name"
          defaultValue={params.get('q') ?? ''}
          maxLength={100}
        />
        <button className="outline">Search</button>
      </form>
      {facets.error && <State {...facets} />}
      <div className="filters">
        <SlidersHorizontal size={19} />
        {(['platform', 'region'] as const).map((k) => (
          <label key={k}>
            {k}
            <select
              value={params.get(k) ?? ''}
              onChange={(e) => change(k, e.target.value)}
            >
              <option value="">All {k}s</option>
              {facets.data?.[k === 'region' ? 'regions' : 'platforms'].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </label>
        ))}
        <label>
          Price
          <select
            value={params.get('max') ?? ''}
            onChange={(e) => change('max', e.target.value)}
          >
            <option value="">Any price</option>
            <option value="800">Up to €8</option>
            <option value="1000">Up to €10</option>
            <option value="1500">Up to €15</option>
          </select>
        </label>
        <label>
          Sort by
          <select
            value={params.get('sort') ?? ''}
            onChange={(e) => change('sort', e.target.value)}
          >
            <option value="">Relevance</option>
            <option value="price">Price ↑</option>
            <option value="high">Price ↓</option>
            <option value="name">Name A–Z</option>
            <option value="deal">Biggest saving</option>
          </select>
        </label>
        {query && <a href="#/store">Reset</a>}
      </div>
      {!d.data ? (
        <State {...d} />
      ) : (
        <>
          <p className="muted">
            {d.data.length} {d.data.length === 1 ? 'game' : 'games'}
          </p>
          {d.data.length ? (
            <div className="grid">
              {d.data.map((p) => (
                <Card key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <div className="state">
              No games match. <a href="#/store">Clear search and filters</a>
            </div>
          )}
        </>
      )}
    </>
  )
}
export function Detail({ slug, basket }: { slug: string; basket: Basket }) {
  const d = useData<Product>('products/' + slug)
  const [notice, setNotice] = useState('')
  if (!d.data) return <State {...d} />
  const p = d.data
  return (
    <>
      <div className="crumb">
        <a href="#/store">Catalog</a> / {p.title}
      </div>
      <div className="product">
        <img src={p.art} alt={p.title + ' artwork'} />
        <article>
          <span className="eyebrow">{p.genre}</span>
          <h1 className="pageTitle">{p.title}</h1>
          <p>{p.description}</p>
          <div className="tags">
            <span>
              <Monitor />
              {p.platform}
            </span>
            <span>
              <Globe2 />
              {p.region}
            </span>
            <span>
              <Layers3 />
              Digital key
            </span>
          </div>
        </article>
      </div>
      <div className="sectionhead">
        <h2>Compare sellers</h2>
        <span className="muted">{p.offers.length} offers</span>
      </div>
      {notice && (
        <div role="status" className="notice">
          {notice}{' '}
          <a href="#/cart">
            View cart <ArrowRight size={14} />
          </a>
        </div>
      )}
      {p.offers.map((o) => (
        <div className="offer" key={o.id}>
          <div>
            <h3>{o.seller}</h3>
            <small>{o.stock ? o.stock + ' keys available' : 'Sold out'}</small>
          </div>
          <strong>{money(o.price_cents)}</strong>
          <button
            disabled={!o.stock || !!basket.cart.pending}
            className="primary"
            onClick={() => {
              try {
                basket.add(p, o)
                setNotice('Added to your cart.')
              } catch (e) {
                setNotice((e as Error).message)
              }
            }}
          >
            <ShoppingBag size={16} />
            Add to cart
          </button>
        </div>
      ))}
    </>
  )
}
