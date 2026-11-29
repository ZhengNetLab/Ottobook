// "同步": fetch the newest deployed version on demand. The service worker serves the app from
// its cache, so a new deploy normally shows up only after the app is closed and reopened
// (sometimes twice). Each build writes version.json (never cached) with its build time.

declare const __BUILD_TIME__: string

/** When the running code was built (ISO time). */
export const BUILD_TIME = __BUILD_TIME__

export const formatBuild = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Build time of the deployed version, or null when it can't be checked (offline, dev server). */
export async function latestBuild(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    const v = (await res.json()) as { build?: unknown }
    return typeof v.build === 'string' ? v.build : null
  } catch {
    return null
  }
}

export type SyncResult = 'latest' | 'offline'

/**
 * Bring the app up to date: if a newer version is deployed, let the service worker fetch it
 * and reload into it (the promise then never resolves). Otherwise report why nothing happened.
 */
export async function syncApp(): Promise<SyncResult> {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  if (!reg) {
    // No service worker (dev server, or not installed yet): a reload already gets the latest.
    location.reload()
    return new Promise(() => {})
  }
  const latest = await latestBuild()
  if (!latest) return 'offline'
  if (latest === BUILD_TIME) return 'latest'
  // The new worker may already be active (the browser checks at startup); otherwise fetch it
  // now and wait until it has cached the new files and taken over (it skips waiting).
  await reg.update().catch(() => {})
  const next = reg.installing ?? reg.waiting
  if (next) {
    await new Promise<void>((resolve) => {
      const done = () => next.state === 'activated' || next.state === 'redundant'
      if (done()) return resolve()
      next.addEventListener('statechange', () => { if (done()) resolve() })
      setTimeout(resolve, 30_000)
    })
  }
  location.reload()
  return new Promise(() => {})
}
