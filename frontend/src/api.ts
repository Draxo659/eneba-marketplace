import { useEffect, useState } from 'react'

export interface Game {
  id: number
  slug: string
  title: string
  genre: string
  platform: string
  region: string
  description: string
  art: string
  cents: number
  list_cents: number
  stock: number
}
export interface Offer {
  id: number
  seller: string
  price_cents: number
  stock: number
}
export interface Product extends Game {
  offers: Offer[]
}
export interface Rail {
  title: string
  products: Game[]
}
export interface Banner {
  kicker: string
  headline: string
  body: string
  cta: string
  product: Game
}
export interface Order {
  id: number
  status: string
  created_at: string
  total_cents: number
}
export interface Receipt extends Order {
  items: { title: string; seller: string; cents: number; code: string }[]
}
export const money = (n: number) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(
    n / 100,
  )
export const gameLink = (slug: string) => '#/game/' + encodeURIComponent(slug)
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch('/api/' + path, {
    signal,
    credentials: 'same-origin',
    ...(body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  })
  const data = await res.json().catch(() => null)
  if (
    res.status === 401 &&
    (path === 'checkout' || path.startsWith('orders'))
  ) {
    window.dispatchEvent(new Event('relay-session-expired'))
  }
  if (!res.ok)
    throw new ApiError(
      res.status,
      data?.error ?? 'The store is unavailable. Please retry.',
    )
  if (data === null)
    throw new Error('The server returned an unreadable response.')
  return data as T
}
export function useData<T>(path: string) {
  const [attempt, setAttempt] = useState(0)
  const key = path + '|' + attempt
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>(
    { key: '' },
  )
  useEffect(() => {
    const controller = new AbortController()
    api<T>(path, undefined, controller.signal)
      .then((data) => setState({ key, data }))
      .catch((e) => {
        if (!controller.signal.aborted) setState({ key, error: e.message })
      })
    return () => controller.abort()
  }, [path, key])
  return {
    ...(state.key === key ? state : {}),
    retry: () => setAttempt((n) => n + 1),
  }
}
export function useRoute() {
  const read = () => location.hash.slice(1) || '/'
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const change = () => {
      setRoute(read())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const [path, query = ''] = route.split('?')
  return { path, query }
}
