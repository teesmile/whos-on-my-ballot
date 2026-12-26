import type { Metadata } from 'next'

import { Subscribe } from '@/components/Subscribe'
import { pageMeta } from '@/lib/seo'
import { EVENING } from '@/lib/subscribe-form'

/** Where the email box leads (owner, 26 Dec 2026): after sending, after the button in the email, and when its link has run out. */
const STATES = {
  sent: { title: 'Check your email', text: ['We’ve sent you a message with a button in it. Press the button and you’re in.', 'If it isn’t there in a few minutes, look in your spam folder.'] },
  on: { title: 'You’re in', text: [`You’ll get the day’s updates every evening at about ${EVENING}, on the days there are any.`, 'You can stop them with one tap in any email.'] },
  again: { title: 'That link has run out', text: ['Put your email in again and we’ll send you a new one.'] },
} as const
type State = keyof typeof STATES

export const dynamicParams = false
export function generateStaticParams() {
  return Object.keys(STATES).map(state => ({ state }))
}

export async function generateMetadata({ params }: { params: Promise<{ state: string }> }): Promise<Metadata> {
  const { state } = await params
  const s = STATES[state as State]
  return { ...pageMeta({ title: s.title, path: `/updates/email/${state}/`, description: s.text[0] }), robots: { index: false } }
}

export default async function EmailState({ params }: { params: Promise<{ state: string }> }) {
  const state = (await params).state as State
  const s = STATES[state]
  return (
    <>
      <h1>{s.title}</h1>
      {s.text.map(t => <p key={t} className="lead">{t}</p>)}
      {state === 'again'
        ? <Subscribe />
        : (
            <p className="action-buttons">
              <a className="btn" href="/updates/">Read today’s updates</a>
              <a className="btn btn-secondary" href="/">See who’s on my ballot</a>
            </p>
          )}
    </>
  )
}
