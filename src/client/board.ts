/**
 * The results boards (owner, 25 and 26 Dec 2026): how long is left until a board's election day, in Nigerian time; then, once
 * voting has ended, the count as it comes in; and the place the visitor picks, from the list or by tapping it on the map.
 * Nothing picked leaves the browser or is kept.
 */
import { hasFigures, type RaceCount, type StatesIn } from '../lib/count'
import { boardText, type BoardText, leadText, type Stage, statesText } from '../lib/count-text'
import { formatTime, instant } from '../lib/election'
import { fillCount } from './count'
import { follow } from './feed'

interface Day { date: string, open: string, close: string, places: string, feed: string }

/** What a board says at `now`: the days left as the countdown counts them, then the day itself, then the wait for figures. */
export function boardClock(now: Date, d: Omit<Day, 'feed'>): { big: string, small: string, waiting?: string } {
  const toOpen = instant(d.date, d.open).getTime() - now.getTime()
  const days = Math.floor(toOpen / 86_400_000)
  if (toOpen > 0 && days >= 1) return { big: String(days), small: days === 1 ? 'day to go' : 'days to go' }
  if (toOpen > 0) return { big: String(Math.max(1, Math.ceil(toOpen / 3_600_000))), small: toOpen <= 3_600_000 ? 'hour to go' : 'hours to go' }
  if (now.getTime() < instant(d.date, d.close).getTime()) return { big: 'Today', small: 'polls are open', waiting: `Voting ends at ${formatTime(d.close)}. The count starts after that.` }
  return { big: '0', small: `of ${d.places} in`, waiting: 'Voting is over and the count is on. The first results will show here.' }
}

/** The line under the page's heading speaks for both boards, so it is worked out again when either moves on. */
function setLead(feed: string, stage: Stage) {
  const lead = document.querySelector<HTMLElement>('[data-lead]')
  if (!lead) return
  const now = { ...JSON.parse(lead.dataset.lead!) as { president: Stage, governor: Stage }, [feed]: stage }
  lead.dataset.lead = JSON.stringify(now)
  lead.textContent = leadText(now.president, now.governor)
}

export function setupBoard(board: HTMLElement) {
  const day = JSON.parse(board.dataset.board!) as Day
  const $ = <T extends Element = HTMLElement>(part: string) => board.querySelector<T>(part)
  const left = $('[data-left]')!
  const waiting = $('[data-waiting]')!
  const before = waiting.textContent!
  const map = $<SVGElement>('.map')!
  const closed = instant(day.date, day.close).getTime()
  /** The page was published with figures on it: the clock has nothing left to say. */
  const counted = waiting.hidden

  const setLeft = (big: string, small: string) => {
    left.querySelector('strong')!.textContent = big
    left.querySelector('span')!.textContent = small
    left.classList.toggle('is-word', !/^\d+$/.test(big))
    left.hidden = false
  }
  let clock = 0
  const tick = () => {
    const c = boardClock(new Date(), day)
    setLeft(c.big, c.small)
    waiting.textContent = c.waiting ?? before
  }
  if (!counted) {
    tick()
    clock = window.setInterval(tick, 30_000)
  }
  const show = (t: BoardText, lit: (code: string) => boolean) => {
    clearInterval(clock)
    $('[data-title]')!.textContent = t.title
    $('[data-when]')!.textContent = t.when
    setLeft(t.big, t.small)
    waiting.hidden = true
    const chips = $('[data-chips]')!
    chips.replaceChildren(...t.chips.map(c => Object.assign(document.createElement('span'), { textContent: c })))
    chips.hidden = false
    for (const p of map.querySelectorAll('path')) p.toggleAttribute('data-in', lit(p.dataset.state!))
  }

  if (day.feed === 'governor') {
    follow<Partial<StatesIn>>(day.feed, closed, (s) => {
      if (!s.updated || !s.states || !Object.keys(s.states).length) return true
      const t = statesText(s as StatesIn, day.places)
      show(t, code => code in s.states!)
      for (const tag of document.querySelectorAll<HTMLElement>('[data-result]')) tag.hidden = !(tag.dataset.result! in s.states)
      setLead(day.feed, t.title === 'Declared' ? 'declared' : 'counting')
      return t.title !== 'Declared'
    })
    return
  }

  const pick = $('[data-board-pick]')
  const select = pick?.querySelector('select')
  const said = pick?.querySelector<HTMLElement>('[data-said]')
  const go = pick?.querySelector<HTMLElement>('.board-go')
  const count = board.parentElement!.querySelector<HTMLElement>('[data-count]')!
  const lineUp = board.parentElement!.querySelector<HTMLElement>('.on-ballot')
  let rc: RaceCount | null = null

  const draw = () => {
    const o = select?.selectedOptions[0]
    const code = select?.value ?? ''
    const isMap = map.classList.contains('picks')
    if (isMap) {
      for (const p of map.querySelectorAll('path')) p.classList.toggle('picked', p.dataset.state === code)
      // drawn last, so its outline is not under its neighbours'
      const mine = map.querySelector<SVGPathElement>('path.picked')
      if (mine) map.append(mine)
    }
    if (rc) {
      const place = code && rc.places[code] ? { code, name: o!.text } : undefined
      show(boardText(rc, day.places, place?.code), isMap ? c => c in rc!.places : () => true)
      fillCount(count, rc, place)
      if (lineUp) lineUp.hidden = true
      if (said) said.textContent = !code ? '' : place ? `${place.name}’s result is in. It is shown below.` : `${o!.text}’s result isn’t in yet.`
    }
    else if (said && code) {
      if (counted) said.textContent = 'The figures for each state didn’t load. Try again in a minute.'
      else if (Date.now() >= closed) said.textContent = `${o!.text}’s result isn’t in yet.`
      else said.textContent = o!.dataset.gov ? `${o!.text} votes for President on 16 January and for Governor on 6 February.` : `${o!.text} votes for President on 16 January. It has no governorship election on 6 February.`
    }
    if (go) {
      const link = go.querySelector('a')!
      link.href = o?.dataset.gov || '#'
      link.textContent = `${o?.text} governorship page`
      go.hidden = !!rc || !o?.dataset.gov
    }
  }
  select?.addEventListener('change', draw)
  if (select && map.querySelectorAll('path').length > 1) {
    map.classList.add('picks')
    map.addEventListener('click', (e) => {
      const state = (e.target as SVGElement).dataset.state
      if (!state) return
      select.value = state
      draw()
    })
  }
  if (select?.value) draw() // the browser put back an earlier choice on Back

  follow<RaceCount>(day.feed, closed, (data) => {
    if (!hasFigures(data)) return true
    if (data.updated !== rc?.updated) {
      rc = data
      if (pick && select) {
        const all = select.options[0]
        all.disabled = false
        all.textContent = all.dataset.all!
        pick.hidden = !Object.keys(rc.places).length
      }
      draw()
      setLead(day.feed, rc.winner ? 'declared' : 'counting')
    }
    return !rc?.winner
  })
}
