import { receivePhoto } from '../src/lib/photo-mail'

/** POST /api/send-photo/: the photo page's form. Vercel runs this file as a function; every other address is a static file. */
export function POST(req: Request): Promise<Response> {
  return receivePhoto(req, process.env.RESEND_API_KEY)
}
