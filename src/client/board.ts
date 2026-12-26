/**
 * The results boards (owner, 25 Dec 2026): how long is left until a board's election day, in Nigerian time, and the state the
 * visitor picks, from the list or by tapping it on the map. Nothing picked leaves the browser or is kept.
 */
import { formatTime, instant } from '../lib/election'

interface Day { date: string, open: string, close: string, places: string }

/** What a board says at `now`: the days left as the countdown counts them, then the day itself, then the wait for figures. */
export function boardClock(now: Date, d: Day): { big: string, small: string, waiting?: string } {
  const toOpen = instant(d.date, d.open).getTime() - now.getTime()
  const days = Math.floor(toOpen / 86_400_000)
  if (toOpen > 0 && days >= 1) return { big: String(days), small: days === 1 ? 'day to go' : 'days to go' }
  if (toOpen > 0) return { big: String(Math.max(1, Math.ceil(toOpen / 3_600_000))), small: toOpen <= 3_600_000 ? 'hour to go' : 'hours to go' }
  if (now.getTime() < instant(d.date, d.close).getTime()) return { big: 'Today', small: 'polls are open', waiting: `Voting ends at ${formatTime(d.close)}. The count starts after that.` }
  return { big: '0', small: `of ${d.places} in`, waiting: 'Voting is over and the count is on. The first results will show here.' }
}

export function setupBoard(board: HTMLElement) {
  const day = JSON.parse(board.dataset.board!) as Day
  const left = board.querySelector<HTMLElement>('[data-left]')!
  const waiting = board.querySelector<HTMLElement>('[data-waiting]')!
  const before = waiting.textContent!
  const tick = () => {
    const c = boardClock(new Date(), day)
    left.querySelector('strong')!.textContent = c.big
    left.querySelector('span')!.textContent = c.small
    left.classList.toggle('is-word', !/^\d+$/.test(c.big))
    left.hidden = false
    waiting.textContent = c.waiting ?? before
  }
  tick()
  setInterval(tick, 30_000)

  const pick = board.querySelector<HTMLElement>('[data-board-pick]')
  if (!pick) return
  const select = pick.querySelector('select')!
  const said = pick.querySelector<HTMLElement>('[data-said]')!
  const go = pick.querySelector<HTMLElement>('.board-go')!
  const link = go.querySelector('a')!
  const map = board.querySelector<SVGElement>('.map')!
  const show = () => {
    const o = select.selectedOptions[0]
    for (const p of map.querySelectorAll('path')) p.classList.toggle('picked', p.dataset.state === o.value)
    // drawn last, so its outline is not under its neighbours'
    const mine = map.querySelector<SVGPathElement>('path.picked')
    if (mine) map.append(mine)
    said.textContent = o.dataset.gov ? `${o.text} votes for President on 16 January and for Governor on 6 February.` : `${o.text} votes for President on 16 January. It has no governorship election on 6 February.`
    link.href = o.dataset.gov || '#'
    link.textContent = `${o.text} governorship page`
    go.hidden = !o.dataset.gov
  }
  select.addEventListener('change', show)
  map.classList.add('picks')
  map.addEventListener('click', (e) => {
    const state = (e.target as SVGElement).dataset.state
    if (!state) return
    select.value = state
    show()
  })
  if (select.value) show() // the browser put back an earlier choice on Back
}
