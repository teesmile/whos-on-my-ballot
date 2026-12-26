/** What the email box says and where it goes, for the page (components/Subscribe.tsx), its script and the function behind it. */
export const SUBSCRIBE_API = '/api/subscribe/'
export const SENT_PATH = '/updates/email/sent/'
export const ON_PATH = '/updates/email/on/'
export const AGAIN_PATH = '/updates/email/again/'
/** When the email goes out, in Nigerian time. Vercel starts the job within the hour after it. */
export const EVENING = '8 PM'

export const SAID = {
  sent: 'Check your email. We’ve sent you a message with a button: press it and you’re in.',
  on: 'You’re in. The next email comes this evening.',
  address: 'Check the address. It should look like name@example.com.',
  busy: 'Too many tries from this connection. Wait ten minutes, then press it again.',
  failed: 'It didn’t go through. Press it again in a minute.',
} as const
export type Said = keyof typeof SAID
