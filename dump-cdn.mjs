import fs from 'node:fs'
import {createClient} from '@sanity/client'

const client = createClient({
  projectId: 'i5mr5ihx',
  dataset: 'production',
  apiVersion: '2025-01-01',
  useCdn: true,
})

const out = fs.createWriteStream('published.ndjson')
let lastId = ''
let total = 0

while (true) {
  const batch = await client.fetch(
    `*[_id > $lastId] | order(_id asc)[0...100]`,
    {lastId}
  )
  if (!batch.length) break

  for (const doc of batch) out.write(JSON.stringify(doc) + '\n')
  lastId = batch[batch.length - 1]._id
  total += batch.length
  console.log(`Tersimpan ${total} dokumen...`)
}

out.end()
console.log(`Selesai -> published.ndjson (${total} dokumen)`)
