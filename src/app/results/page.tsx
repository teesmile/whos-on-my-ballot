import type { Metadata } from 'next'

import { JsonLd } from '@/components/JsonLd'
import { EVERY_FIGURE, LineUp, ResultsBoard, StatePicker, StatesMap, WinnerRule } from '@/components/Results'
import { slug } from '@/lib/core'
import { febRaces, presidentialRace, states } from '@/lib/data'
import { pageGraph, pageMeta } from '@/lib/seo'
import { ELECTION_DAY } from '@/lib/share'

const TITLE = 'Results'
export const metadata: Metadata = pageMeta({
  title: 'Nigeria 2027 election results', path: '/results/',
  description: 'Results for President from 16 January 2027 and for Governor from 6 February 2027, each figure with its source, time and status.',
})

const TABS = [['president', 'President', 'jan-2027'], ['governor', 'Governor', 'feb-2027']] as const

/** President and Governor, one board each. Without JavaScript the two follow one another and the tabs are links to them. */
export default function ResultsPage() {
  const pres = presidentialRace()
  const govs = febRaces().filter(r => r.office === 'governor').sort((a, b) => (a.state ?? '').localeCompare(b.state ?? ''))
  const all = states()
  const govPage = (state: string) => `/results/governor/${slug(state)}/`
  const govLinks = Object.fromEntries(govs.map(r => [all.find(s => s.name === r.state)!.code, govPage(r.state ?? '')]))
  return (
    <>
      <JsonLd data={pageGraph('/results/', TITLE, [['Home', '/'], ['Results', '/results/']])} />
      <h1>Results</h1>
      <p className="lead">{`Results for President will appear here from ${ELECTION_DAY['jan-2027']}, and for Governor from ${ELECTION_DAY['feb-2027']}.`}</p>

      <nav aria-label="Results" className="board-tabs" data-tabs>
        <ul>
          {TABS.map(([key, name, election]) => (
            <li key={key}>
              <a href={`#${key}`} data-tab={key}>
                <span>{name}</span>
                {' '}
                <small>{ELECTION_DAY[election].replace(/ \d{4}$/, '')}</small>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="tab-panel" id="president">
        <ResultsBoard
          id="president" title="President" r={pres} places={`${all.length} states`}
          waiting={`Each state lights up as its result comes in. ${EVERY_FIGURE}`}
          map={<StatesMap label={`Map of Nigeria. No state has a result yet: 0 of ${all.length}.`} />}
        >
          <StatePicker govs={govs} />
        </ResultsBoard>
        <section className="on-ballot" aria-labelledby="president-ballot">
          <h2 id="president-ballot">On the ballot for President</h2>
          <LineUp r={pres} />
        </section>
        <WinnerRule id="president" where="the states and the FCT" section="section 134(2)" />
      </div>

      <div className="tab-panel" id="governor">
        <ResultsBoard
          id="governor" title="Governor" r={govs[0]} places={`${govs.length} states`}
          waiting={`${govs.length} states choose a governor on this day. Pick one on the map or in the list to open its page.`}
          map={<StatesMap label="" links={govLinks} />}
        />
        <section aria-labelledby="governor-states">
          <h2 id="governor-states">Pick a state</h2>
          <ul className="link-list tiles">
            {govs.map(r => <li key={r.id}><a href={govPage(r.state ?? '')}>{r.name}</a></li>)}
          </ul>
        </section>
        <WinnerRule id="governor" where="the state’s local government areas" section="section 179(2)" />
      </div>

      <section className="panel" aria-labelledby="other-races">
        <h2 id="other-races">Senate, House and State Assembly</h2>
        <p>The winner of each of these races will be shown on its own page, once INEC publishes its list of those elected.</p>
        <p><a className="btn" href="/">Find the races on my ballot</a></p>
      </section>
    </>
  )
}
