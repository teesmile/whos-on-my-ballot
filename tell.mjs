// Says in a few lines what the last push changed, for the owner's phone. The run hands over the file as it was before.
import fs from 'node:fs'

const read = file => fs.existsSync(file) && fs.statSync(file).size ? JSON.parse(fs.readFileSync(file, 'utf8')).list : []
const now = read('updates.json')
const before = new Map(read(process.argv[2]).map(u => [u.slug, u]))
const still = new Set(now.map(u => u.slug))
const line = u => `- ${u.title}\n  https://whosonmyballot.ng/updates/${u.slug}/`
const part = (words, list) => list.length ? [`${words}\n${list.join('\n')}`] : []
console.log([
  ...part('New on the Updates page:', now.filter(u => !before.has(u.slug)).map(line)),
  ...part('Put right:', now.filter(u => before.has(u.slug) && before.get(u.slug).changed !== u.changed).map(line)),
  ...part('Taken down:', [...before.values()].filter(u => !still.has(u.slug)).map(u => `- ${u.title}`)),
].join('\n\n').slice(0, 3900))
