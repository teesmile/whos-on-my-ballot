import { SUBSCRIBE_API } from '@/lib/subscribe-form'

/**
 * The email box on every Updates page (owner, 26 Dec 2026): one field and one button. It says nothing about when we send
 * (owner). Without JavaScript it is a plain form
 * that opens a page saying what happens next; the page script says it in place. The address goes to our own function and
 * from there to Resend, which sends the emails, and it is used for nothing else.
 */
export function Subscribe() {
  return (
    <section className="mailbox" id="email" aria-labelledby="sub-title">
      <h2 id="sub-title" className="board-title">Steady updates on the elections</h2>
      <p>Enter your email and we’ll send them to you.</p>
      <form action={SUBSCRIBE_API} method="post" data-subscribe>
        <label htmlFor="sub-email" className="visually-hidden">Your email address</label>
        <div className="mailbox-row">
          <input id="sub-email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={200} required placeholder="Your email address" />
          <button type="submit">Subscribe</button>
        </div>
        {/* Only a program fills this in. */}
        <div className="trap" aria-hidden="true">
          <label htmlFor="sub-trap">Leave this empty</label>
          <input id="sub-trap" name="website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
        <p role="status" className="mailbox-said" data-sub-said />
      </form>
      <p className="mailbox-small">You can unsubscribe any time.</p>
    </section>
  )
}
