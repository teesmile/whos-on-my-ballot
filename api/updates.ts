import fs from 'node:fs'
import path from 'node:path'

import { updatesPage } from '../src/lib/updates-feed'

/** The built page with marks in it (scripts/postbuild.mjs), packed with this function (vercel.json, includeFiles). */
let frame = ''

/** GET /updates/ and everything under it. Vercel runs this file as a function. */
export function GET(req: Request): Promise<Response> {
  frame ||= fs.readFileSync(path.join(process.cwd(), 'frames', 'updates.html'), 'utf8')
  return updatesPage(req, frame)
}
export const HEAD = GET
