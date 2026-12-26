import { sendEvening } from '../src/lib/updates-mail'

/** GET /api/updates-email/: the evening email. Vercel calls it once a day (vercel.json, crons) and runs this file as a function. */
export function GET(): Promise<Response> {
  return sendEvening(process.env.RESEND_API_KEY)
}
