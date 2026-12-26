/** For the Updates pages: the email box, and the scroll-in motion every page has. */
import { motion, tapFeedback } from './motion'
import { setupSubscribe } from './subscribe'

for (const form of document.querySelectorAll<HTMLFormElement>('[data-subscribe]')) setupSubscribe(form)
motion()
tapFeedback()
