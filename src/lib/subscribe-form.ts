/** What the email box says and where it goes, for the page (components/Subscribe.tsx), its script and the function behind it. */
export const SUBSCRIBE_API = '/api/subscribe/'
export const SENT_PATH = '/updates/email/sent/'
export const ON_PATH = '/updates/email/on/'
export const AGAIN_PATH = '/updates/email/again/'
export const SAID = {
  sent: 'We’ve sent you an email. Press the button in it to confirm.',
  on: 'You’re subscribed.',
  address: 'Check your email address and try again.',
  busy: 'Too many tries. Wait ten minutes and try again.',
  failed: 'That didn’t go through. Please try again.',
} as const
export type Said = keyof typeof SAID
