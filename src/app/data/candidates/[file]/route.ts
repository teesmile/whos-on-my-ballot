import { photoData, states } from '@/lib/data'
import { NATIONAL } from '@/lib/photo-form'

// One static JSON file per state (/data/candidates/SS.json), and one for the President's race, for the photo page. Fetched
// only after a visitor picks that state; the address is fixed, so nothing a visitor types is ever part of it (D-015).
export const dynamic = 'force-static'
export const dynamicParams = false

export function generateStaticParams() {
  return [NATIONAL, ...states().map(s => s.code)].map(code => ({ file: `${code}.json` }))
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  return Response.json(photoData(file.replace(/\.json$/, '')))
}
