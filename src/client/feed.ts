/**
 * Reads a results file again and again while someone looks at it: once voting has ended, at once and then every minute, every
 * three minutes after the first quarter of an hour, and not at all while the page is in the background. `got` ends it by
 * returning false. The request is the same for everyone: it says which race, and nothing about who asks or what they picked.
 */
const MINUTE = 60_000

export function follow<T>(feed: string, from: number, got: (data: T) => boolean) {
  let on = true
  let times = 0
  let asked = 0
  const ask = async () => {
    const now = Date.now()
    if (!on || document.hidden || now < from) return
    if (times > 0 && now - asked < (times > 15 ? 3 : 1) * MINUTE - 5_000) return
    times++
    asked = now
    try {
      const r = await fetch(`/api/results/${feed}/`, { credentials: 'same-origin', referrerPolicy: 'no-referrer' })
      if (r.ok) on = got(await r.json() as T)
    }
    catch {
      // no signal, or the server is busy: the next one may get through, and the page says when its figures are from
    }
  }
  void ask()
  setInterval(() => void ask(), MINUTE)
  document.addEventListener('visibilitychange', () => void ask())
}
