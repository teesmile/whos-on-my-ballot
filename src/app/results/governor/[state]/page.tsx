import type { Metadata } from 'next'

import { Count, LGAS } from '@/components/Count'
import { JsonLd } from '@/components/JsonLd'
import { countStarts, EVERY_FIGURE, LgaPicker, LineUp, ResultsBoard, StateShape, WinnerRule } from '@/components/Results'
import { slug } from '@/lib/core'
import { boardText } from '@/lib/count-text'
import { febRaces, raceCount, stateGeo, states } from '@/lib/data'
import { pageGraph, pageMeta } from '@/lib/seo'
import { raceTitle } from '@/lib/share'

const govs = () => febRaces().filter(r => r.office === 'governor')
const bySlug = (s: string) => {
  const r = govs().find(x => slug(x.state ?? '') === s)
  if (!r) throw new Error(`no governorship race for ${s}`)
  return r
}

export const dynamicParams = false
export function generateStaticParams() {
  return govs().map(r => ({ state: slug(r.state ?? '') }))
}

export async function generateMetadata({ params }: { params: Promise<{ state: string }> }): Promise<Metadata> {
  const r = bySlug((await params).state)
  return pageMeta({
    title: `${r.name} governorship election results 2027`, path: `/results/governor/${slug(r.state ?? '')}/`,
    description: `Results for ${raceTitle(r)} will appear here from 6 February 2027, each figure with its source, time and status.`,
  })
}

export default async function GovernorResults({ params }: { params: Promise<{ state: string }> }) {
  const r = bySlug((await params).state)
  const path = `/results/governor/${slug(r.state ?? '')}/`
  const ref = states().find(s => s.name === r.state)!
  const lgas = stateGeo(ref.code).lgas.map(({ code, name }) => ({ code, name }))
  const places = `${lgas.length} LGAs`
  const feed = `governor/${slug(r.state ?? '')}`
  const count = raceCount(feed)
  return (
    <>
      <JsonLd data={pageGraph(path, `${r.name} governorship results`, [['Home', '/'], ['Results', '/results/'], [r.name, path]])} />
      <nav aria-label="Breadcrumb" className="crumbs">
        <a href="/results/#governor">All results</a>
      </nav>
      <h1>{`${r.name} governorship results`}</h1>
      <ResultsBoard
        id="race" title={raceTitle(r)} titled r={r} places={places} feed={feed} text={count && boardText(count, places)}
        waiting={`${countStarts(r)} ${EVERY_FIGURE}`}
        map={<StateShape code={ref.code} name={r.name} lit={!!count} />}
      >
        <LgaPicker name={r.name} lgas={lgas} counting={Object.keys(count?.places ?? {}).length > 0} />
      </ResultsBoard>
      <Count id="race" r={r} whole={r.name} places={lgas} unit={LGAS} rc={count} />
      {!count && (
        <section className="on-ballot" aria-labelledby="ballot">
          <h2 id="ballot">{`On the ballot for Governor of ${r.name}`}</h2>
          <LineUp r={r} />
        </section>
      )}
      <WinnerRule id="race" where={`the state’s ${lgas.length} local government areas`} section="section 179(2)" />
    </>
  )
}
