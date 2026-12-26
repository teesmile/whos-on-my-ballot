import { updatePicture } from '../src/lib/updates-picture'

/** GET /updates/<slug>/picture.png: the picture beside a shared update. Vercel runs this file as a function. */
export function GET(req: Request): Promise<Response> {
  return updatePicture(req)
}
