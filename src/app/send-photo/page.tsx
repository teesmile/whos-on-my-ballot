import type { Metadata } from 'next'

import { JsonLd } from '@/components/JsonLd'
import { photoMailto } from '@/components/PhotoInvite'
import { states } from '@/lib/data'
import { NATIONAL, PHOTO_PATH } from '@/lib/photo-form'
import { pageGraph, pageMeta } from '@/lib/seo'
import { CORRECTIONS_EMAIL } from '@/lib/site'

const TITLE = 'Send a candidate’s photo'

export const metadata: Metadata = pageMeta({
  title: TITLE, suffix: true, path: PHOTO_PATH,
  description: 'Send a photo of any candidate in Nigeria’s 2027 elections: pick the name, add the picture, press send. We check every photo before it goes on the site.',
})

/**
 * The one page that sends something to us (owner, 25 Dec 2026): a candidate's photo, by email, to the corrections address.
 * Everyone who wrote through the old mail link sent it back blank, so this page asks for as little as it can: the candidate
 * and the photo. It opens with the candidate already picked from a candidate's page, and with the race picked from a race.
 * The script is src/client/send-photo.ts, the other end api/send-photo.ts. Nothing sent here appears by itself.
 */
export default function SendPhoto() {
  return (
    <>
      <JsonLd data={pageGraph(PHOTO_PATH, TITLE, [['Home', '/'], ['Send a photo', PHOTO_PATH]])} />
      <h1>{TITLE}</h1>
      <p className="lead">Pick the candidate, add the photo and press send. We check every photo before it goes on the site.</p>

      <form className="photo-form js-only" data-photo-form noValidate>
        <section aria-labelledby="who" className="panel">
          <h2 id="who">Who is in the photo</h2>
          <div data-pick>
            <label htmlFor="photo-state">State</label>
            <select id="photo-state" defaultValue="" data-state>
              <option value="" disabled>Choose the state</option>
              <option value={NATIONAL}>President, all of Nigeria</option>
              {states().map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
            <label htmlFor="photo-name">Candidate’s name</label>
            <input id="photo-name" type="search" autoComplete="off" spellCheck={false} data-name />
            <div className="photo-hits" role="status" aria-live="polite" data-hits />
          </div>
          <div className="photo-chosen" data-chosen hidden>
            <p>
              <strong data-chosen-name />
              <span data-chosen-race />
            </p>
            <button type="button" className="btn-quiet" data-change>Change</button>
            <p className="hint" data-chosen-has hidden>This candidate already has a photo here. Send another if ours is wrong or unclear.</p>
          </div>
        </section>

        <section aria-labelledby="picture" className="panel">
          <h2 id="picture">The photo</h2>
          <p className="panel-intro">Any picture where the face is clear. A campaign flyer or a screenshot is fine.</p>
          <div className="photo-preview" data-preview hidden />
          <p className="photo-add">
            <input id="photo-file" type="file" accept="image/*" className="visually-hidden" data-file />
            <label htmlFor="photo-file" className="btn btn-big" data-file-label>Choose a photo</label>
          </p>
          <p className="hint" role="status" data-file-note />
        </section>

        <section aria-labelledby="extra" className="panel">
          <h2 id="extra">Optional, but it helps</h2>
          <label htmlFor="photo-link">
            A link that shows it’s them
            <span className="hint">Their official page or account, or a news report. We can add the photo faster with one.</span>
          </label>
          <input id="photo-link" type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={500} data-link />
          <label htmlFor="photo-email">
            Your email
            <span className="hint">Only so we can ask you about the photo.</span>
          </label>
          <input id="photo-email" type="email" inputMode="email" autoComplete="email" maxLength={200} data-email />
          {/* Left empty by people, who never see it; filled in by programs that fill in every box. */}
          <div className="visually-hidden" aria-hidden="true">
            <label htmlFor="photo-website">Website</label>
            <input id="photo-website" type="text" tabIndex={-1} autoComplete="off" data-trap />
          </div>
        </section>

        <p className="photo-status" role="alert" data-status />
        <button type="submit" className="btn-big photo-send" disabled data-send>Send the photo</button>
      </form>

      <section aria-labelledby="sent" className="panel photo-done" data-done hidden>
        <h2 id="sent" tabIndex={-1}>We’ve got it. Thank you.</h2>
        <p data-done-text />
        <p className="action-buttons">
          <button type="button" className="btn" data-again>Send another photo</button>
          <a className="btn btn-secondary" href="/" data-back>Back to the site</a>
        </p>
      </section>

      <noscript>
        <p>
          {'This page needs JavaScript to send a photo. You can email it instead, with the candidate’s name, to '}
          <a href={photoMailto}>{CORRECTIONS_EMAIL}</a>
          .
        </p>
      </noscript>
      <p className="quiet js-only" data-else>
        {'If it won’t send from here, email the photo and the candidate’s name to '}
        <a href={photoMailto}>{CORRECTIONS_EMAIL}</a>
        .
      </p>
    </>
  )
}
