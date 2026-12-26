import { PHOTO_PATH } from '@/lib/photo-form'
import { CORRECTIONS_EMAIL } from '@/lib/site'

const SUBJECT = 'Candidate photo'
const BODY = [
  'Candidate name, as INEC lists it:',
  '',
  'Race (office, and constituency or state):',
  '',
  'Link to an official page or verified account that shows this photo is theirs:',
  '',
  'Please attach the photo to this email.',
  '',
].join('\n')

/** The mail link for a candidate's photo, for when the photo page can't send (no JavaScript, or a failed send): the corrections
 *  address, with the subject and a short template filled in. */
export const photoMailto = `mailto:${CORRECTIONS_EMAIL}?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(BODY)}`

/** How a candidate or campaign sends an official photo (the photo page, owner 25 Dec 2026), on the About and corrections pages. */
export function PhotoInvite() {
  return (
    <>
      <p>
        A candidate or their campaign can send an official photo here, with a link to an official page or verified account
        that shows it is theirs. Nothing sent this way appears by itself: each photo is checked like any other and approved by
        the site’s owner first. A photo sent by anyone else is used only as a lead to one of the sources described on the About page.
      </p>
      <p className="go"><a className="btn" href={PHOTO_PATH}>Send a candidate’s photo</a></p>
    </>
  )
}
