import { resultsFeed } from '../src/lib/count-feed'

/** GET /api/results/<race>/: the newest figures for a race, for the results pages. Vercel runs this file as a function. */
export function GET(req: Request): Promise<Response> {
  return resultsFeed(req)
}
