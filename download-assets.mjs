import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('assets', {recursive: true})

const lines = fs.readFileSync('published.ndjson', 'utf8').trim().split('\n')
const assets = lines
  .map((line) => JSON.parse(line))
  .filter((doc) => doc._type === 'sanity.imageAsset' || doc._type === 'sanity.fileAsset')

let ok = 0
for (const asset of assets) {
  if (!asset.url) continue
  const ext = asset.extension ? `.${asset.extension}` : ''
  const fileName = `${asset._id.replace(/[^a-zA-Z0-9_-]/g, '_')}${ext}`
  const target = path.join('assets', fileName)

  const res = await fetch(asset.url)
  if (!res.ok) {
    console.log(`Gagal (${res.status}): ${asset.url}`)
    continue
  }

  fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()))
  ok++
  await new Promise((r) => setTimeout(r, 100))
}

console.log(`Selesai -> ${ok}/${assets.length} aset di folder assets/`)
