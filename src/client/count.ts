/**
 * Fills the rows of the count that the page already holds (components/Count.tsx): the figures, the order, and where each
 * place's figures come from. Everything is written as text, and a link only when it is a plain https address.
 */
import { type RaceCount, standing, validVotes } from '../lib/count'
import { DECLARED, noteText, num, percent, placeText, quarterText, when } from '../lib/count-text'

const text = (root: Element, part: string, words: string) => { root.querySelector(`[data-${part}]`)!.textContent = words }

/** `place` is a place that is in, with its name; without one, the whole race. */
export function fillCount(section: HTMLElement, rc: RaceCount, place?: { code: string, name: string }) {
  const { whole, unit } = JSON.parse(section.dataset.count!) as { whole: string, unit: [string, string] }
  const froms = [...section.querySelectorAll<HTMLElement>('li[data-place]')]
  const head = placeText(rc, whole, place?.name, place?.code, froms.length)
  text(section, 'where', head.where)
  text(section, 'total', head.votes)
  text(section, 'note', noteText(rc, unit, place?.code))

  const list = section.querySelector<HTMLElement>('.lv')!
  const cards = new Map([...list.children].map(li => [(li as HTMLElement).dataset.party!, li as HTMLElement]))
  const { rows } = standing(rc, place?.code)
  for (const [party, li] of cards) li.hidden = !rows.some(r => r.party === party)
  const order: HTMLElement[] = []
  for (const r of rows) {
    const li = cards.get(r.party)
    if (!li) continue
    order.push(li)
    text(li, 'votes', num(r.votes))
    text(li, 'percent', percent(r.share))
    li.querySelector('progress')!.value = 100 * r.share
    const quarter = quarterText(rc, r.quarters, unit, place?.code)
    const q = li.querySelector<HTMLElement>('[data-quarter]')!
    q.hidden = !quarter
    if (quarter) [q.children[0].textContent, q.children[1].textContent] = quarter
    const won = li.querySelector<HTMLElement>('[data-won]')!
    won.hidden = rc.winner?.party !== r.party
    won.textContent = won.hidden ? '' : DECLARED
  }
  // moved only when the order changes, and whoever is on a row with the keyboard stays on it
  if (order.some((li, i) => list.children[i] !== li)) {
    const on = document.activeElement
    list.prepend(...order)
    if (on instanceof HTMLElement && list.contains(on)) on.focus({ preventScroll: true })
  }

  for (const li of froms) {
    const f = rc.places[li.dataset.place!]
    li.hidden = !f
    if (!f) continue
    text(li, 'votes', `${num(validVotes(f))} votes`)
    text(li, 'at', when(f.at, false))
    const source = li.querySelector('[data-source]')!
    source.textContent = f.source
    if (!f.link?.startsWith('https://')) continue
    const a = Object.assign(document.createElement('a'), { href: f.link, target: '_blank', rel: 'noopener noreferrer nofollow', textContent: f.source })
    source.replaceChildren(a)
  }
  section.querySelector<HTMLElement>('.lv-from')!.hidden = froms.every(li => li.hidden)
  section.hidden = false
}
