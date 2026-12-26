import { subscribe } from '../src/lib/subscribe'

/** POST /api/subscribe/: the email box. GET with ?c=: the button in the email it sends. Vercel runs this file as a function. */
export function POST(req: Request): Promise<Response> {
  return subscribe(req, process.env.RESEND_API_KEY)
}
export function GET(req: Request): Promise<Response> {
  return subscribe(req, process.env.RESEND_API_KEY)
}
