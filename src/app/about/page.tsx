import type { Metadata } from 'next'

import { formatDate, NOT_PROVIDED } from '@/components/Candidate'
import { JsonLd } from '@/components/JsonLd'
import { PhotoInvite } from '@/components/PhotoInvite'
import { StateGroupCite } from '@/components/RaceSection'
import { SourceLine } from '@/components/SourceLine'
import { allPhotos, candidate, firstGroup } from '@/lib/data'
import { PHOTO_PATH } from '@/lib/photo-form'
import { pageGraph, pageMeta } from '@/lib/seo'
import { OFFICE_TITLE } from '@/lib/share'
import { CORRECTIONS_EMAIL } from '@/lib/site'

const TITLE = 'About: how this site reads INEC’s lists'

/** "A", "A and B", "A, B and C". */
const listJoin = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
export const metadata: Metadata = pageMeta({
  title: 'How this site reads INEC’s candidate lists', path: '/about/',
  description: 'Where every fact on this site comes from, how INEC’s lists are shown, how candidates are ordered, corrections and privacy.',
})

export default function About() {
  const fg = firstGroup()
  const states = Object.entries(fg.states).sort(([a], [b]) => a.localeCompare(b))
  const photos = Object.entries(allPhotos())
  return (
    <div className="about-page">
      <JsonLd data={pageGraph('/about/', TITLE, [['Home', '/'], ['About', '/about/']])} />
      <h1>About this site</h1>
      <p className="lead">
        Most of us think only about the presidential vote. But a president cannot govern alone. Your governor, your senator, your House of
        Representatives member and your State Assembly member decide the laws and budgets that reach your street. This site shows you
        every one of them by name, before election day. Know who you are voting for, in every race.
      </p>
      <p>
        A free and independent guide to Nigeria’s 2027 elections. Tell it where you will vote, and it shows every race on your
        ballot with every candidate side by side, from INEC’s published lists.
      </p>

      <h2>Where the information comes from</h2>
      <p>
        Every fact on this site comes from a published document, cited with a link and the date it was retrieved: next to the fact, or,
        on a candidate’s page, by a small number that leads to that page’s list of sources.
      </p>
      <SourceLine id="president" what="Candidates for President, Senate and House of Representatives" />
      <SourceLine id="governor-abia" what="Candidates for Governor" />
      <SourceLine id="sha-2026-10-10" what="Candidates for the State Houses of Assembly" />
      <SourceLine id="inec-parties" what="Full party names and party logos" />
      <SourceLine id="inec-pu-locator" what="States, LGAs, wards and polling units" />
      <SourceLine id="inec-constituencies-workbook" what="Which constituencies each LGA and ward is in" />
      <SourceLine id="inec-irev-2023-assembly" what="Which State Assembly constituency each ward was in at the 2023 elections" />
      <SourceLine id="constitution-1999" what="Four-year terms (the note on the home and election-day pages): sections 64(1), 105(1), 135(2) and 180(2)" />
      <p>For Niger’s House of Representatives races, INEC’s latest list is from 12 September 2026, and those pages say so.</p>

      <h2>How INEC’s lists are shown</h2>
      <ul>
        <li>Names, ages, qualifications and remarks appear exactly as INEC prints them. Spellings are never corrected; only a newer INEC document changes them.</li>
        <li>Where INEC’s list appears to contain a printing error, the value is shown as printed with the note “As printed in INEC’s list; this appears to be an error.”</li>
        <li>{`Where INEC gives no value, every candidate’s page shows the same words: “${NOT_PROVIDED}”.`}</li>
        <li>Every candidate has the same fields and the same layout.</li>
      </ul>

      <h2 id="order">The order of candidates</h2>
      <p>
        {`Each race shows two groups. First, the five parties with the most candidates in 2027 (${fg.parties.join(', ')}), alphabetical by acronym. `}
        {'They come from one published measure, not a choice: how many candidates each party fields across all 2027 races, counted from INEC’s final lists. A party with no candidate in a race is simply absent from it. '}
        {'Then all other parties, in ballot order. INEC has not published the 2027 ballot-paper order, so that is the order of INEC’s lists, alphabetical by acronym; if INEC publishes it, this site will follow it.'}
      </p>
      <p className="quiet">{`Candidates fielded: ${fg.measure_values.map(m => `${m.acronym} ${m.value.toLocaleString('en-GB')}`).join(', ')}.`}</p>
      {fg.sources.map(src => (
        <p className="cite" key={src.url} data-source="first-group">
          <a href={src.url}>
            {`The five parties: ${src.title}, retrieved `}
            <time dateTime={src.retrieved}>{formatDate(src.retrieved)}</time>
          </a>
        </p>
      ))}
      <p id="order-states">
        {'One exception, in every race except President: where the party that won a state’s last governorship election, as declared by INEC, is not among the five and has candidates in that state, it joins the five there. '}
        {'It replaces whichever of the five has the fewest candidates in that state; if two tie, the one with fewer candidates nationally goes. '}
        {`This applies in ${states.length === 1 ? 'one state' : `${states.length} states`}: ${listJoin(states.map(([, st]) => `${st.state_name} (${st.joins} replaces ${st.replaces})`))}. The FCT has no governorship election and keeps the five.`}
      </p>
      {states.map(([key, st]) => <StateGroupCite key={key} st={st} />)}

      <h2 id="results">How results are shown</h2>
      <p>
        Once voting ends, the Results pages carry the votes as they’re announced and published on official pages and handles: state by
        state for President, and for Governor by local government area or for the whole state at once. No other count is used, whether
        it’s a party’s, an agent’s, an observer group’s or a television station’s own.
      </p>
      <p>
        Each result is checked against the total read out with it, and shown with the time and the page or handle it came from. Candidates are listed by the votes announced so far, every one with the same space and the same colour.
      </p>
      <p>
        The votes for all of Nigeria, or for a state still coming in one LGA at a time, are added up here from those announcements. They
        aren’t the final result: by law only INEC declares a winner, and the page says when it has. If a figure changes, or one was copied
        wrongly, the page is put right.
      </p>

      <h2 id="updates">How updates are made</h2>
      <p>
        The <a href="/updates/">Updates pages</a>
        {' '}
        follow the elections through the day. Each update is a short summary, in our own words, of what official pages, television stations
        and newspapers have published, with a link to every one it’s from. It takes an official page, or two newsrooms that report the
        same thing, before anything goes up.
      </p>
      <p>
        They’re put together automatically, by rules that are the same for every party: no polls, no forecasts, no opinions, and nothing
        for or against a candidate. When one is wrong it’s put right on the same page, with the time. If you see a mistake, write to
        {' '}
        <a href={`mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent('A mistake in an update')}`}>{CORRECTIONS_EMAIL}</a>
        .
      </p>

      <h2>What this site never does</h2>
      <p>
        {'No rankings, predictions, polls, endorsements or opinions. Photos only from the sources described below. '}
        Party colours and marks appear only inside each
        party’s official logo from INEC’s register, the same size for every party, never in the site’s own design. No candidate is featured
        or given more space than another.
      </p>

      <h2>Background for presidential candidates</h2>
      <p>
        Only the presidential race has a background section, and it is shown for every presidential candidate and running mate or for none of
        them. It lists roles and dates only, newest first, with no summary in our own words. Each entry is numbered to an official record or an
        independent source in the page’s list of sources; Wikipedia is never used.
      </p>
      <h2 id="photos">Photos</h2>
      <p>
        A candidate has a photo only where a source that clearly names them has one: Wikimedia Commons, the candidate’s or party’s own
        official website or campaign directory, an official government or legislature page, a public civic database of elected
        officials, or a news report or social media account that names the candidate with their party and their seat or state (an account
        only when it is clearly the candidate’s own or their party’s), or a photo sent to this site or supplied by its owner. A photo is
        matched to a candidate only when the source gives their full name with their seat, or with their state and office, and a photo
        sent to this site goes up only once we have checked who is in it. A photo may be from an event, a television interview or a campaign poster. Never a photo from a picture agency or stock
        library, or a photo whose subject is in doubt. The same sources are used for every party. Every photo is cropped to a square around
        the candidate’s face and shown at the same size, and each one is checked against the gender and age INEC printed for the candidate. A photo from Wikimedia Commons, where anyone can upload a file,
        is used only when the file’s description, or the Wikipedia article that carries it, names the candidate’s state and office or race.
        Photos are being added race by race; the source of each is listed on the photo credits pages. Any candidate shown without a photo has the same plain placeholder. A request to change a photo goes to
        {' '}
        <a href={`mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent('Change a photo')}`}>{CORRECTIONS_EMAIL}</a>
        .
      </p>
      <p>
        The owner of any photo can ask for it to be removed by writing to
        {' '}
        <a href={`mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent('Remove a photo')}`}>{CORRECTIONS_EMAIL}</a>
        , and it comes down within a day.
      </p>
      <PhotoInvite />

      <h2>When INEC’s documents don’t settle your race</h2>
      <p>
        For a few areas, INEC’s published documents don’t say which constituency each polling unit is in. Those ballots show every possible
        race, say so plainly, and link to INEC’s own tools.
        {' '}
        <a href="/about/state-assembly-wards/">Why some wards show more than one State Assembly race</a>
      </p>

      <h2>Finding your polling unit</h2>
      <p className="go"><a className="btn" href="/about/find-your-polling-unit/">How to find your polling unit from your voter card</a></p>

      <h2>Corrections</h2>
      <p>
        Every candidate page has a “Report a correction” link. You can also write to
        {' '}
        <a href={`mailto:${CORRECTIONS_EMAIL}`}>{CORRECTIONS_EMAIL}</a>
        . Accepted corrections are listed in the
        {' '}
        <a href="/corrections/">corrections log</a>
        , each with the source that settled it.
      </p>

      <h2>Privacy</h2>
      <p>
        To show your ballot, this site asks only where you will vote. It never asks for your name, voter number or phone number, and it never looks
        you up in INEC’s register. What you type to find your ballot is matched in your browser and never sent anywhere. The site sets no cookies,
        runs no tracking or analytics, and has no accounts.
      </p>
      <p>
        Two things here send something to us, and only when you press the button. The first is
        {' '}
        <a href={PHOTO_PATH}>the photo page</a>
        . We get the photo and the candidate you picked, with the link and the email address if you add them, as an email. Resend carries
        that email for us and keeps its record of it for 30 days. The place and time a phone stores inside a photo are left out, and nothing
        you send is kept on this site.
      </p>
      <p>
        The second is the box for the evening email. Resend keeps the address you type and sends the emails for us. It’s used for nothing
        else, nobody else gets it, and one tap in any of the emails takes it off the list.
      </p>
      <p>
        The pages are served by Vercel, which receives each request (including your IP address) in order to deliver the page.
        {' '}
        <a href="https://vercel.com/legal/privacy-policy">Vercel’s privacy policy</a>
        {' '}
        explains what it records.
      </p>

      <h2>Independence</h2>
      <p>Not affiliated with INEC.</p>

      <h2 id="photo-credits">Photo credits</h2>
      <p>
        {`The source of each of the ${photos.length.toLocaleString('en-NG')} candidate photos, with its author and licence where there is one, is listed by state on `}
        <a href="/about/photo-credits/">the photo credits pages</a>
        .
      </p>
    </div>
  )
}
