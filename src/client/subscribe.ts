/** The email box: sends the address without leaving the page, and says what happened under the button. */
import { SAID, type Said } from '../lib/subscribe-form'

export function setupSubscribe(form: HTMLFormElement) {
  const said = form.querySelector<HTMLElement>('[data-sub-said]')!
  const button = form.querySelector('button')!
  const words = button.textContent
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (button.disabled) return
    button.disabled = true
    button.textContent = 'Sending...'
    said.textContent = ''
    let result: Said = 'failed'
    try {
      const r = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form) as unknown as Record<string, string>), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      const answer = (await r.json() as { said?: Said }).said
      if (answer && answer in SAID) result = answer
    }
    catch {
      // no signal: the words say to press it again
    }
    said.textContent = SAID[result]
    button.disabled = false
    button.textContent = words
    if (result === 'sent' || result === 'on') form.querySelector('input')!.value = ''
  })
}
