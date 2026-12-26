/**
 * Updates (owner, 26 Dec 2026): what's happening in the 2027 elections, through the day, as official pages, TV stations and
 * newspapers report it, and one email each evening with the day's. This file holds what an update is and the rules it has to
 * pass before it goes up. The pages, the email and the tool that writes them (scripts/updates.mjs) share it. It imports
 * nothing, so Node runs it as it stands.
 *
 * They are kept in updates.json on the repository's `updates` branch, newest first, and every change is a commit there, so an
 * update is on the site seconds after it is written and the site isn't built again.
 */
export const TOPICS = ['Voting', 'Candidates', 'Campaign', 'Parties', 'Courts', 'Security', 'Results', 'This site'] as const
export type Topic = typeof TOPICS[number]

/** A page the update is from: who put it out, and its address. */
export interface Source { name: string, url: string }

export interface Update {
  /** Its address, /updates/<slug>/, which never changes. */
  slug: string
  /** When it went up, and when it was last put right. */
  at: string
  changed?: string
  topic: Topic
  title: string
  /** Short paragraphs in our own words. */
  text: string[]
  /** What it means for somebody who will vote, where there is something to say. */
  means?: string
  sources: Source[]
  /** Pages of this site it touches. */
  links?: { text: string, href: string }[]
}

export interface Updates { updated: string, list: Update[] }

/** The words of one evening's email that aren't in the updates themselves, and the updates that come first in it, by address.
 *  Without them the email writes its own and goes by time. */
export interface Evening { date: string, subject?: string, intro?: string, top?: string[] }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// ---------------------------------------------------------------- where news comes from

/** Pages that speak for themselves, so one is enough: INEC, the government, the courts, the National Assembly, this site. */
const OFFICIAL = [/^(?:.+\.)?inecnigeria\.org$/, /^(?:.+\.)?inecnews\.com$/, /^(?:.+\.)?gov\.ng$/, /^(?:.+\.)?whosonmyballot\.ng$/]
const OFFICIAL_HANDLES = /^\/(?:inecnigeria|PoliceNG|NGRPresident|nassnigeria|officialEFCC|OfficialDSSNG|HQNigerianArmy)(?:\/|$)/i
/** TV and radio stations, newspapers, agencies and fact-checkers with a newsroom of their own. Two of them make an update.
 *  Pages that only carry other people's stories (allAfrica, for one) aren't here, or one story could count twice. */
const NEWSROOMS = ['channelstv.com', 'tvcnews.tv', 'arise.tv', 'ait.live', 'nta.ng', 'radionigeria.gov.ng', 'von.gov.ng', 'premiumtimesng.com', 'punchng.com', 'thecable.ng', 'dailytrust.com', 'vanguardngr.com', 'guardian.ng', 'thenationonlineng.net', 'businessday.ng', 'thisdaylive.com', 'tribuneonlineng.com', 'leadership.ng', 'thesun.ng', 'dailypost.ng', 'independent.ng', 'nannews.ng', 'blueprint.ng', 'legit.ng', 'humanglemedia.com', 'icirnigeria.org', 'fij.ng', 'saharareporters.com', 'thewhistler.ng', 'peoplesgazette.com', 'gazettengr.com', 'dubawa.org', 'africacheck.org', 'bbc.com', 'reuters.com', 'apnews.com', 'aljazeera.com', 'africanews.com', 'thenigerialawyer.com', 'dailynigerian.com', 'solacebase.com', 'platformtimes.ng', 'newtelegraphng.com', 'championnews.com.ng', 'pmnewsnigeria.com', 'stears.co', 'nairametrics.com']

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '')
export const isNewsroom = (url: string) => NEWSROOMS.some(n => host(url) === n || host(url).endsWith(`.${n}`))
export function isOfficial(url: string): boolean {
  const h = host(url)
  if (isNewsroom(url)) return false // the government's own stations report like the others
  if (h === 'x.com' || h === 'twitter.com') return OFFICIAL_HANDLES.test(new URL(url).pathname)
  return OFFICIAL.some(re => re.test(h))
}

// ---------------------------------------------------------------- the rules

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TAKEN = /^(?:email|feed|sitemap|latest|page(?:-\d+)?)$/
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length
/** Nobody is ever called the likely winner here, and no poll is reported. */
const FORECAST = /\b(?:front[- ]?runners?|likely to win|(?:set|poised|sure|certain) to win|will win|landslide|opinion polls?|is leading|are leading|takes? the lead|in the lead)\b/i
/** The law lets nobody publish anything for or against a party or candidate from a day before the polls open until the end of
 *  polling day (Electoral Act 2026, section 100). In Nigerian time. */
const QUIET = [['2027-01-15T00:00:00+01:00', '2027-01-17T00:00:00+01:00'], ['2027-02-05T00:00:00+01:00', '2027-02-07T00:00:00+01:00']]
const QUIET_TOPICS: Topic[] = ['Campaign', 'Parties']
const inQuiet = (u: Update, at: number) => QUIET_TOPICS.includes(u.topic) && QUIET.some(([from, to]) => at >= new Date(from).getTime() && at < new Date(to).getTime())

/** An update is read days later too, and in the evening's email. */
const LOOSE = /\b(?:today|yesterday|tomorrow|tonight|this (?:morning|afternoon|evening)|last night)\b/i
/** A weekday beside a date has to be that date's weekday: newspapers get it wrong more often than you'd think. */
const DATED = new RegExp(`\\b(${DAYS.join('|')}),? (\\d{1,2})(?:st|nd|rd|th)? (${MONTHS.join('|')})(?:,? (\\d{4}))?\\b`, 'g')
const weekday = (date: number, month: string, year: number) => DAYS[new Date(Date.UTC(year, MONTHS.indexOf(month), date)).getUTCDay()]
const nearestYear = (date: number, month: string, now: Date) => [-1, 0, 1].map(n => now.getUTCFullYear() + n)
  .sort((a, b) => Math.abs(Date.UTC(a, MONTHS.indexOf(month), date) - now.getTime()) - Math.abs(Date.UTC(b, MONTHS.indexOf(month), date) - now.getTime()))[0]

/** Everything that keeps an update from going up, in words. An empty list means it can. */
export function problemsOf(u: Update, others: Update[], now: Date): string[] {
  const out: string[] = []
  if (!SLUG.test(u.slug ?? '') || u.slug.length < 8 || u.slug.length > 90 || TAKEN.test(u.slug)) out.push('The address must be 8 to 90 lower-case letters and digits joined by hyphens')
  if (others.some(o => o.slug === u.slug)) out.push('Another update has this address')
  if (!TOPICS.includes(u.topic)) out.push(`The topic is one of ${TOPICS.join(', ')}`)
  const title = u.title?.trim() ?? ''
  if (title.length < 20 || title.length > 100) out.push(`The headline is ${title.length} letters long, and 20 to 100 is right`)
  if (/[.!?]$/.test(title)) out.push('The headline ends without a full stop, a question or a shout')
  if (others.some(o => o.title.toLowerCase() === title.toLowerCase())) out.push('Another update has this headline')
  const text = u.text ?? []
  if (text.length < 1 || text.length > 4) out.push('One to four paragraphs')
  const total = words(text.join(' '))
  if (total < 35 || total > 230) out.push(`The text is ${total} words long, and 35 to 230 is right`)
  if (text.some(p => words(p) > 85)) out.push('A paragraph is longer than 85 words')
  if (u.means !== undefined && (words(u.means) < 4 || words(u.means) > 50)) out.push('What it means for a voter is said in 4 to 50 words')
  const all = [title, ...text, u.means ?? '', ...(u.links ?? []).map(l => l.text)].join('\n')
  if (/[\u2013\u2014]/.test(all)) out.push('Plain hyphens only, no long dashes')
  if (/<[a-z/]|https?:\/\/|\*\*/i.test(all)) out.push('Plain words only: no tags, addresses or asterisks in the text')
  const loose = LOOSE.exec(all)
  if (loose) out.push(`Name the day: "${loose[0]}" is wrong by the time somebody reads it later`)
  for (const [said, day, date, month, year] of all.matchAll(DATED)) {
    const right = weekday(Number(date), month, year ? Number(year) : nearestYear(Number(date), month, now))
    if (right !== day) out.push(`${said} is a ${right}`)
  }
  const forecast = FORECAST.exec(all)
  if (forecast) out.push(`No forecasts and no polls ("${forecast[0]}")`)
  for (const [, q] of all.matchAll(/[“"]([^”"]+)[”"]/g)) if (words(q) > 14) out.push(`A quotation is longer than 14 words: ${q.slice(0, 40)}...`)
  const at = new Date(u.at).getTime()
  if (Number.isNaN(at)) out.push('The time is not a time')
  else if (at > now.getTime() + 5 * 60_000) out.push('The time is still to come')
  else if (inQuiet(u, at)) out.push(`Nothing on ${u.topic} from a day before the polls until the end of polling day (Electoral Act 2026, section 100)`)
  const sources = u.sources ?? []
  const good = sources.filter((s) => {
    if (s.name?.trim() && /^https:\/\/[^\s"<>]+$/.test(s.url ?? '')) return true
    out.push(`A source needs a name and a full https address: ${s.name || s.url || 'empty'}`)
    return false
  })
  const newsrooms = new Set(good.filter(s => isNewsroom(s.url)).map(s => host(s.url)))
  if (!good.some(s => isOfficial(s.url)) && newsrooms.size < 2) out.push('It needs an official page, or two newsrooms that report the same thing')
  for (const l of u.links ?? []) if (!/^\/(?:[\w-]+\/)*(?:#[\w-]+)?$/.test(l.href) || !l.text.trim()) out.push(`A link goes to one of this site's own pages: ${l.href}`)
  return out
}

// ---------------------------------------------------------------- words the pages and the email share

const WAT = 3_600_000
const wat = (iso: string | Date) => new Date(new Date(iso).getTime() + WAT)

/** The day in Nigeria: "2026-12-26". */
export const dayOf = (iso: string | Date) => wat(iso).toISOString().slice(0, 10)
/** "Saturday 26 December". */
export function dayText(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}
/** "10:42 AM", in Nigeria. */
export function timeText(iso: string): string {
  const d = wat(iso)
  const h = d.getUTCHours()
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export const join = (list: string[]) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? ''
/** "From INEC and Channels TV": each name once. Two pages of one newsroom are told apart by a date in brackets, left out here. */
export const fromText = (u: Update) => `From ${join([...new Set(u.sources.map(s => s.name.replace(/ \([^)]*\)$/, '')))])}`

/** Days from one day to another: "2026-12-26" to "2027-01-16" is 21. */
export const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const newestFirst = (list: Update[]) => [...list].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

/** One evening's updates: everything since 8 PM the evening before, the newest first and news about the site itself last. An
 *  email that goes out in the quiet days leaves the campaign news of the evening before out. */
export function todays(data: Updates, date: string): Update[] {
  const until = new Date(`${date}T20:00:00+01:00`).getTime()
  const from = until - 86_400_000
  const list = newestFirst(data.list).filter(u => new Date(u.at).getTime() > from && new Date(u.at).getTime() <= until && !inQuiet(u, until))
  return [...list.filter(u => u.topic !== 'This site'), ...list.filter(u => u.topic === 'This site')]
}
