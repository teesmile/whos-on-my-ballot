import { type RaceCount, standing } from '@/lib/count'
import { DECLARED, noteText, num, percent, placeText, quarterText, when } from '@/lib/count-text'
import { type Race, sheetFor } from '@/lib/data'
import { NO_CANDIDATE } from '@/lib/share'
import { candidatePath } from '@/lib/site'

import { CardPhoto, PartyLogo } from './Candidate'

export interface Place { code: string, name: string }
/** How a race's places are spoken of: one, and more than one. */
export type Unit = [string, string]
export const STATES: Unit = ['state', 'states']
export const LGAS: Unit = ['LGA', 'LGAs']

/**
 * The count: a row for everyone on the ballot, the same size and the same green for every party, most votes first, and under
 * them where each place's figures come from. All of it is in the page from the start and hidden until there is a figure; the
 * page script (client/count.ts) then fills the same rows from the results file, so nothing about a candidate is fetched.
 */
export function Count({ id, r, whole, places, unit, rc }: { id: string, r: Race, whole: string, places: Place[], unit: Unit, rc: RaceCount | null }) {
  const now = rc && standing(rc)
  const at = new Map(now?.rows.map((x, i) => [x.party, { ...x, i }]))
  const rows = [...r.candidates].sort((a, b) => a.ballot_position - b.ballot_position).sort((a, b) => (at.get(a.party)?.i ?? 99) - (at.get(b.party)?.i ?? 99))
  const text = rc && placeText(rc, whole, undefined, undefined, places.length)
  return (
    <section className="count" aria-labelledby={`${id}-count`} data-count={JSON.stringify({ whole, unit })} hidden={!rc}>
      <div className="lv-head">
        <h2 id={`${id}-count`} data-where>{text?.where ?? whole}</h2>
        <p data-total>{text?.votes}</p>
      </div>
      <p className="lv-note" data-note>{rc && noteText(rc, unit)}</p>
      <ul className="lv">
        {rows.map((c) => {
          const x = at.get(c.party)
          const quarter = rc && x ? quarterText(rc, x.quarters, unit) : null
          return (
            <li key={c.id} data-party={c.party} hidden={!!rc && !x}>
              <span className="lv-pics">
                <CardPhoto c={c} size={64} />
                <PartyLogo party={c.party} size={28} sheet={sheetFor(r)} />
              </span>
              <span className="lv-name"><a href={candidatePath(c.id)}>{c.candidate.name || NO_CANDIDATE}</a></span>
              <span className="lv-n" data-votes>{x && num(x.votes)}</span>
              <span className="lv-party" aria-hidden="true">{c.party}</span>
              <span className="lv-p" data-percent>{x && percent(x.share)}</span>
              <progress className="lv-bar" max={100} value={x ? 100 * x.share : 0} aria-hidden="true" />
              <span className="lv-q" data-quarter hidden={!quarter}>
                <span>{quarter?.[0]}</span>
                <b>{quarter?.[1]}</b>
              </span>
              {/* Its words are never in the page beside anyone INEC has not declared, not even hidden: other sites read the page's text. */}
              <span className="lv-won" data-won hidden={rc?.winner?.party !== c.party}>{rc?.winner?.party === c.party && DECLARED}</span>
            </li>
          )
        })}
      </ul>
      <details className="lv-from">
        <summary>{`Where each ${unit[0]}’s figures come from`}</summary>
        <ul>
          {places.map((p) => {
            const f = rc?.places[p.code]
            return (
              <li key={p.code} data-place={p.code} hidden={!f}>
                <strong>{p.name}</strong>
                <span data-votes>{f && `${num(standing(rc!, p.code).valid)} votes`}</span>
                <span data-source>{f && (f.link ? <a href={f.link} target="_blank" rel="noopener noreferrer nofollow">{f.source}</a> : f.source)}</span>
                <span data-at>{f && when(f.at, false)}</span>
              </li>
            )
          })}
        </ul>
        <p className="go"><a className="btn btn-secondary btn-small" href="/about/#results">How results are shown</a></p>
      </details>
    </section>
  )
}
