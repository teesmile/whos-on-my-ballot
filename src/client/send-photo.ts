/**
 * The photo page's own script (owner, 25 Dec 2026). It fetches the chosen state's list of names, finds the candidate, draws a
 * smaller copy of the photo in the browser (which also leaves behind the place and time a phone hides inside a photo) and
 * sends that copy to api/send-photo.ts. This is the only page that sends anything, and only when "Send the photo" is pressed.
 */
import { findPeople, fromFragment, people, PHOTO_API, type PhotoData, type PhotoPerson } from '../lib/photo-form'
import { motion, tapFeedback } from './motion'

interface Who { id: string, name: string, party: string, race: string, has: boolean }

const $ = <T extends HTMLElement = HTMLElement>(key: string) => document.querySelector<T>(`[data-${key}]`)!
const form = $<HTMLFormElement>('photo-form')
const state = $<HTMLSelectElement>('state')
const nameBox = $<HTMLInputElement>('name')
const hits = $('hits')
const fileBox = $<HTMLInputElement>('file')
const fileNote = $('file-note')
const preview = $('preview')
const status = $('status')
const send = $<HTMLButtonElement>('send')

/** Before a photo is chosen this is the page's main button; after, "Send the photo" is, and this one steps back. */
function fileButton(chosen: boolean) {
  const b = $('file-label')
  b.textContent = chosen ? 'Choose a different photo' : 'Choose a photo'
  b.classList.toggle('btn-big', !chosen)
  b.classList.toggle('btn-secondary', chosen)
}

/** The longest side sent. The site shows a 320 px square of the face, so this leaves plenty to crop from. */
const LONGEST = 1600
const SMALL = 200

let list: PhotoPerson[] = []
let raceId = ''
let who: Who | null = null
let picture: Blob | null = null
let loading = 0
let picks = 0
/** Set while the latest photo is being opened: a big one can take a slow phone a few seconds. */
let opening: Promise<void> | undefined

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const e = document.createElement(tag)
  if (text) e.textContent = text
  if (className) e.className = className
  return e
}

const stateName = () => (state.value === '00' ? 'the presidential race' : state.selectedOptions[0]?.text ?? '')

// ---------------------------------------------------------------- who

function choose(p: Who) {
  who = p
  $('pick').hidden = true
  $('chosen').hidden = false
  $('chosen-name').textContent = p.name
  $('chosen-race').textContent = [p.party, p.race].filter(Boolean).join(', ')
  $('chosen-has').hidden = !p.has
  status.textContent = ''
}

function row(p: PhotoPerson) {
  const li = make('li')
  const b = make('button')
  b.type = 'button'
  b.append(make('strong', p.name), make('span', `${p.party}, ${p.race}`))
  b.addEventListener('click', () => {
    choose(p)
    $('change').focus()
  })
  li.append(b)
  return li
}

function draw() {
  const typed = nameBox.value.trim()
  if (!list.length) {
    hits.replaceChildren(...(typed && !state.value ? [make('p', 'Choose the state first.')] : []))
    return
  }
  const race = raceId ? list.filter(p => p.raceId === raceId) : []
  // From a race's page: its own candidates straight away, narrowed by what is typed, then the whole state's.
  let found = race.length && !typed ? { hits: race, more: 0 } : findPeople(race, typed)
  if (!found.hits.length) found = findPeople(list, typed)
  if (found.hits.length) {
    const n = found.hits.length + found.more
    const ul = make('ul')
    ul.append(...found.hits.map(row))
    hits.replaceChildren(make('p', found.more ? `${n} names match. Type more of the name, or tap the right one.` : n === 1 ? 'Tap the name if it’s the right one.' : 'Tap the right one.'), ul)
    return
  }
  if (typed.length < 2) return hits.replaceChildren()
  const use = make('button', 'Send it with the name I typed', 'btn-quiet')
  use.type = 'button'
  use.addEventListener('click', () => {
    choose({ id: '', name: typed, party: '', race: stateName(), has: false })
    $('change').focus()
  })
  hits.replaceChildren(make('p', `INEC’s list has no candidate by that name in ${stateName()}. Check the spelling, or try the surname alone.`), use)
}

async function load(code: string, id = '') {
  const turn = ++loading
  state.value = code
  list = []
  raceId = ''
  hits.replaceChildren(make('p', 'Getting the names...'))
  try {
    // Same-origin credentials for the same reason as in lookup.ts: only a protected preview has a cookie to send.
    const r = await fetch(`/data/candidates/${code}.json`, { credentials: 'same-origin', referrerPolicy: 'no-referrer' })
    if (!r.ok) throw new Error(String(r.status))
    const data = await r.json() as PhotoData
    if (turn !== loading) return
    list = people(data)
    const p = list.find(x => x.id === id)
    if (p) return choose(p)
    raceId = data.races.some(([r0]) => r0 === id) ? id : ''
    draw()
  }
  catch {
    if (turn === loading) hits.replaceChildren(make('p', 'The names didn’t load. Check your connection, then choose the state again.'))
  }
}

function reset() {
  who = null
  $('chosen').hidden = true
  $('pick').hidden = false
}

state.addEventListener('change', () => void load(state.value))
nameBox.addEventListener('input', draw)
// Enter in the name box picks the only match, and never sends the form.
nameBox.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const only = hits.querySelectorAll('li button')
  if (only.length === 1) (only[0] as HTMLButtonElement).click()
})
$('change').addEventListener('click', () => {
  reset()
  draw()
  nameBox.focus()
})

// ---------------------------------------------------------------- the photo

async function open(file: File): Promise<CanvasImageSource & { width: number, height: number }> {
  // An <img> turns the photo the way the phone held it; its address is the file's own bytes, which the page's rules allow.
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => no(r.error)
    r.readAsDataURL(file)
  })
  const img = new Image()
  img.src = url
  await img.decode()
  return img
}

async function shrink(file: File): Promise<{ canvas: HTMLCanvasElement, blob: Blob, small: boolean }> {
  const src = await open(file)
  const k = Math.min(1, LONGEST / Math.max(src.width, src.height))
  const canvas = make('canvas')
  canvas.width = Math.max(1, Math.round(src.width * k))
  canvas.height = Math.max(1, Math.round(src.height * k))
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff' // a see-through picture gets a white ground
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.9))
  if (!blob) throw new Error('no blob')
  return { canvas, blob, small: Math.min(src.width, src.height) < SMALL }
}

async function openPhoto(file: File) {
  const turn = ++picks
  picture = null
  status.textContent = ''
  fileNote.textContent = 'Opening the photo...'
  try {
    const { canvas, blob, small } = await shrink(file)
    if (turn !== picks) return // another photo was chosen while this one was opening
    picture = blob
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', 'The photo you chose')
    preview.replaceChildren(canvas)
    preview.hidden = false
    fileButton(true)
    fileNote.textContent = small ? 'This picture is small, so the face may look blurred. Send a bigger one if you have it.' : ''
  }
  catch {
    if (turn !== picks) return
    preview.hidden = true
    fileButton(false)
    fileNote.textContent = 'This phone or computer can’t open that file as a picture. Take a screenshot of it and choose the screenshot.'
  }
  opening = undefined
}

fileBox.addEventListener('change', () => {
  const file = fileBox.files?.[0]
  if (file) opening = openPhoto(file)
})

// ---------------------------------------------------------------- sending

const PROBLEM: Record<number, string> = {
  413: 'That photo is too big to send. Choose a smaller one.',
  415: 'That file isn’t a photo we can open. Take a screenshot of it and choose the screenshot.',
  429: 'Too many photos came from this connection in a short time. Wait ten minutes, then press send again.',
}

function stop(text: string, at: HTMLElement) {
  status.textContent = text
  at.focus()
}

/** While it sends, the candidate and the photo on the screen stay the ones being sent. */
function sending(on: boolean) {
  send.disabled = on
  send.textContent = on ? 'Sending...' : 'Send the photo'
  $<HTMLButtonElement>('change').disabled = on
  fileBox.disabled = on
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (send.disabled) return
  const p = who
  if (!p) return stop(state.value ? 'Pick the candidate first: type the name and tap it.' : 'Pick the candidate first: choose the state, then type the name.', state.value ? nameBox : state)
  // Send was pressed while the photo is still opening: it goes as soon as it's ready.
  sending(true)
  while (opening) await opening
  sending(false)
  if (!picture) return stop('Add the photo first.', fileBox)
  const email = $<HTMLInputElement>('email')
  if (email.value.trim() && !email.checkValidity()) return stop('Check your email address, or leave it empty.', email)
  const body = new FormData()
  body.set('id', p.id)
  body.set('name', p.name)
  body.set('party', p.party)
  body.set('race', p.race)
  body.set('has', p.has ? '1' : '')
  body.set('link', $<HTMLInputElement>('link').value)
  body.set('email', email.value)
  body.set('website', $<HTMLInputElement>('trap').value)
  body.set('photo', picture, 'photo.jpg')
  sending(true)
  status.textContent = ''
  const wait = new AbortController()
  const timer = setTimeout(() => wait.abort(), 90_000)
  try {
    const r = await fetch(PHOTO_API, { method: 'POST', body, credentials: 'same-origin', signal: wait.signal })
    if (!r.ok) status.textContent = PROBLEM[r.status] ?? 'It didn’t send. Press send again, or email the photo to the address below.'
    else done(p)
  }
  catch {
    status.textContent = 'It didn’t send. Check your connection and press send again.'
  }
  finally {
    clearTimeout(timer)
    sending(false)
  }
})

function done(p: Who) {
  form.hidden = true
  $('else').hidden = true
  $('done').hidden = false
  $('done-text').textContent = `Your photo of ${p.name} is with us. We’ll check it and then put it on the site.`
  const back = $<HTMLAnchorElement>('back')
  back.href = p.id ? `/c/${p.id}/` : '/'
  back.textContent = p.id ? 'Back to their page' : 'Back to the site'
  document.getElementById('sent')!.focus()
}

$('again').addEventListener('click', () => {
  picks++
  opening = undefined
  picture = null
  form.reset()
  preview.replaceChildren()
  preview.hidden = true
  fileButton(false)
  fileNote.textContent = ''
  list = []
  raceId = ''
  hits.replaceChildren()
  reset()
  $('done').hidden = true
  $('else').hidden = false
  form.hidden = false
  state.focus()
})

/** Opens with whatever the address picks; any other fragment ("Skip to content") changes nothing. */
function fromAddress(): boolean {
  const at = fromFragment(location.hash)
  if (!at) return false
  reset()
  void load(at.state, at.id)
  return true
}
addEventListener('hashchange', fromAddress)
// Without one, a browser that comes back to the page may have kept the state that was chosen.
if (!fromAddress() && state.value) void load(state.value)
send.disabled = false

motion()
tapFeedback()
