import { slug } from '@/lib/core'
import type { BoardText } from '@/lib/count-text'
import { electionDay, groupOf, type Race, sheetFor, source, states } from '@/lib/data'
import { formatDay, formatTime } from '@/lib/election'
import { ELECTION_DAY, ELECTION_ISO, NO_CANDIDATE } from '@/lib/share'
import { candidatePath } from '@/lib/site'
import { MAP_BOX, STATE_SHAPES, STATE_SHAPES_LARGE } from '@/lib/state-shapes'

import { CardPhoto, PartyLogo } from './Candidate'
import type { Place } from './Count'
import { REST_LABEL } from './RaceSection'

/**
 * The results pages (owner, 25 Dec 2026). The place that votes is the picture: a board in the countdown's deep green with
 * Nigeria on it, or the state itself on a governorship page, and it fills in as each result comes. Until there is a figure
 * the board says how long is left, and under it are the people on the ballot and what the Constitution asks of a winner.
 * No figure is shown before there is a real one. A shape is either waiting or in: never a party's colour, never shaded by
 * who is ahead. `feed` names the race's results file, which the page script reads once voting has ended; `text` is what the
 * board says when the page is published with figures already on it.
 */
export function ResultsBoard({ id, title, titled = false, r, places, waiting, map, feed, text, children }: { id: string, title: string, titled?: boolean, r: Pick<Race, 'election'>, places: string, waiting: string, map: React.ReactNode, feed: string, text: BoardText | null, children?: React.ReactNode }) {
  const { hours } = electionDay()
  const date = ELECTION_ISO[r.election]
  const [weekday, ...day] = formatDay(date).split(' ')
  return (
    <section className="board" aria-labelledby={`${id}-title`} data-board={JSON.stringify({ date, open: hours.open, close: hours.close, places, feed })}>
      <div className="board-what">
        {/* Seen only when nothing above the board already says it: a tab, or the page's own heading. */}
        <h2 id={`${id}-title`} className={titled ? 'visually-hidden' : 'board-title'}>{title}</h2>
        <p className="board-day" data-title>
          {text ? text.title : (
            <>
              {weekday}
              {' '}
              <span>{day.join(' ')}</span>
            </>
          )}
        </p>
        <p className="board-hours" data-when>{text ? text.when : `Polls open ${formatTime(hours.open)} to ${formatTime(hours.close)}`}</p>
      </div>
      {/* Filled in by the page script; without it the date says when. */}
      <p className={text && !/^\d+$/.test(text.big) ? 'board-left is-word' : 'board-left'} data-left hidden={!text}>
        <strong>{text?.big}</strong>
        <span>{text?.small}</span>
      </p>
      <div className="board-map">{map}</div>
      <div className="board-foot">
        <p className="board-wait" data-waiting hidden={!!text}>{waiting}</p>
        <p className="board-chips" data-chips hidden={!text}>{text?.chips.map(c => <span key={c}>{c}</span>)}</p>
        {children}
      </div>
    </section>
  )
}

/**
 * Every state and the FCT. With `links`, a state that has a page opens it; the same links are in the list under the board.
 * `lit` are the codes of those with a result.
 */
export function StatesMap({ label, links, lit = [] }: { label: string, links?: Record<string, string>, lit?: string[] }) {
  const a11y = links ? { 'aria-hidden': true } : { 'role': 'img', 'aria-label': label }
  return (
    <svg className="map" viewBox={`0 0 ${MAP_BOX[0]} ${MAP_BOX[1]}`} focusable="false" {...a11y}>
      {states().map((s) => {
        const shape = <path key={s.code} d={STATE_SHAPES[s.code]} data-state={s.code} data-in={lit.includes(s.code) ? '' : undefined}><title>{s.name}</title></path>
        return links?.[s.code] ? <a key={s.code} href={links[s.code]} tabIndex={-1}>{shape}</a> : shape
      })}
    </svg>
  )
}

/** One state's own shape, as large as its box allows. */
export function StateShape({ code, name, lit = false }: { code: string, name: string, lit?: boolean }) {
  const d = STATE_SHAPES_LARGE[code]
  let x = 0
  let y = 0
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const part of d.matchAll(/([Ml])([^Mlz]+)/g)) {
    const n = [...part[2].matchAll(/-?\d+/g)].map(Number)
    for (let i = 0; i < n.length; i += 2) {
      x = part[1] === 'M' ? n[i] : x + n[i]
      y = part[1] === 'M' ? n[i + 1] : y + n[i + 1]
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  return (
    <svg className="map map-one" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} focusable="false" role="img" aria-label={`The shape of ${name}`}>
      <path d={d} data-state={code} data-in={lit ? '' : undefined} />
    </svg>
  )
}

/** Picks a state on the map and says what it votes for, or how it voted. The map's own shapes do the same when tapped. */
export function StatePicker({ govs, counting }: { govs: Race[], counting: boolean }) {
  const gov = new Map(govs.map(g => [g.state ?? '', `/results/governor/${slug(g.state ?? '')}/`]))
  return (
    <div className="board-pick js-only" data-board-pick>
      <label htmlFor="your-state">Your state</label>
      <select id="your-state" defaultValue="">
        <option value="" disabled={!counting} data-all="All of Nigeria">{counting ? 'All of Nigeria' : 'Choose your state'}</option>
        {states().map(s => <option key={s.code} value={s.code} data-gov={gov.get(s.name) ?? ''}>{s.name}</option>)}
      </select>
      <div role="status" className="board-said" data-said />
      <p className="board-go" hidden><a className="btn btn-light" href="/results/">Governorship page</a></p>
    </div>
  )
}

/** On a governorship page, once figures come by local government area: picks one of them. */
export function LgaPicker({ name, lgas, counting }: { name: string, lgas: Place[], counting: boolean }) {
  return (
    <div className="board-pick js-only" data-board-pick hidden={!counting}>
      <label htmlFor="your-lga">Local government area</label>
      <select id="your-lga" defaultValue="">
        <option value="" data-all={`All of ${name}`}>{`All of ${name}`}</option>
        {lgas.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
      <div role="status" className="board-said" data-said />
    </div>
  )
}

/** Everyone on the ballot, in the ballot page's order and two groups: the same size, the same fields, for every party. */
export function LineUp({ r }: { r: Race }) {
  const fg = groupOf(r)
  const groups = [[fg.label, r.candidates.filter(c => c.display_group === 'first')], [REST_LABEL, r.candidates.filter(c => c.display_group === 'rest')]] as const
  return (
    <>
      {groups.map(([g, list]) => list.length > 0 && (
        <div key={g} className="lineup-group">
          <h3>{g}</h3>
          <ul className="lineup">
            {list.map(c => (
              <li key={c.id} data-candidate-id={c.id}>
                <a href={candidatePath(c.id)}>
                  <span className="lu-pics">
                    <CardPhoto c={c} size={76} />
                    <PartyLogo party={c.party} size={34} sheet={sheetFor(r)} />
                  </span>
                  <span className={/[^\s-]{12}/.test(c.candidate.name) ? 'lu-name lu-long' : 'lu-name'}>{c.candidate.name || NO_CANDIDATE}</span>
                  <span className="lu-party" aria-hidden="true">{c.party}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}

/** The Constitution's two tests for a winner, in its own terms and order. */
export function WinnerRule({ id, where, section }: { id: string, where: string, section: string }) {
  const s = source('constitution-1999')
  return (
    <section className="panel rule" aria-labelledby={`${id}-rule`}>
      <h2 id={`${id}-rule`}>How a winner is declared</h2>
      <p>A candidate needs both.</p>
      <ul className="rule-both">
        <li>
          <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <path className="on" d="M4 6h40v10H4z" />
            <path d="M4 20h26v9H4zM4 33h16v9H4z" />
          </svg>
          <span>The highest number of votes</span>
        </li>
        <li>
          <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
            <circle cx="24" cy="24" r="20" />
            <path className="on" d="M24 24V4a20 20 0 0 1 20 20z" />
          </svg>
          <span>{`At least a quarter of the votes in two-thirds of ${where}`}</span>
        </li>
      </ul>
      <p className="cite" data-source="constitution-1999">
        <a href={s.page_url ?? s.file_url} target="_blank" rel="noopener noreferrer">
          {`1999 Constitution, ${section}`}
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </p>
    </section>
  )
}

export const countStarts = (r: Pick<Race, 'election'>) => `Results will appear here from ${ELECTION_DAY[r.election]}.`
/** The promise on every results page: no figure without these (owner, 11 Nov 2026). */
export const EVERY_FIGURE = 'Every figure will come from an official page or handle, and show its source, its time and whether it has been declared.'
