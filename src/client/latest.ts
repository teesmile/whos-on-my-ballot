/**
 * The home page's Updates card: the newest headlines, asked for only when the card is about to come into view. The request is
 * the same for everyone and says nothing about who asks. Without it the card still has its buttons.
 */
import { dayOf, dayText, timeText } from '../lib/updates'

interface Latest { list?: { href: string, title: string, topic: string, at: string }[] }

export function setupLatest(list: HTMLElement) {
  const fill = async () => {
    try {
      const r = await fetch('/api/updates/latest/', { credentials: 'same-origin', referrerPolicy: 'no-referrer' })
      const { list: news = [] } = await r.json() as Latest
      const today = dayOf(new Date())
      const items = news.filter(n => /^\/updates\/[a-z0-9-]+\/$/.test(n.href)).map((n) => {
        const a = Object.assign(document.createElement('a'), { href: n.href, textContent: n.title })
        const when = Object.assign(document.createElement('time'), { dateTime: n.at, textContent: dayOf(n.at) === today ? `Today, ${timeText(n.at)}` : dayText(dayOf(n.at)) })
        const li = document.createElement('li')
        li.append(when, a)
        return li
      })
      list.replaceChildren(...items)
    }
    catch {
      // no signal: the buttons are enough
    }
    list.classList.add('is-done')
  }
  if (!('IntersectionObserver' in window)) return void fill()
  const near = new IntersectionObserver((seen) => {
    if (!seen.some(s => s.isIntersecting)) return
    near.disconnect()
    void fill()
  }, { rootMargin: '600px' })
  near.observe(list.closest('section')!)
}
