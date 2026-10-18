import { readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { mediaFiles, readMedia, sourceDirectories } from './media-assets.mjs'

const root = process.cwd()
const exported = process.argv.includes('--export')
let count = 0
for (const directory of sourceDirectories) {
  for (const filename of await mediaFiles(path.join(root, 'public', directory))) {
    const bytes = await readMedia(filename)
    if (exported) {
      const target = path.join(root, 'out', path.relative(path.join(root, 'public'), filename))
      const result = await readMedia(target)
      if (!bytes.equals(result)) throw new Error(`Export differs from source: ${target}`)
    }
    count++
  }
}
if (exported) {
  const manifest = JSON.parse(
    await readFile(path.join(root, 'lib/gallery/generated/manifest.json'), 'utf8')
  )
  for (const photo of Object.values(manifest)) {
    for (const variant of photo.variants) {
      const bytes = await readMedia(path.join(root, 'out', variant.src))
      const metadata = await sharp(bytes).metadata()
      if (metadata.format !== 'webp' || metadata.width !== variant.width)
        throw new Error(`Invalid thumbnail: ${variant.src}`)
    }
  }
}
console.log(
  `Verified ${count} source media files${exported ? ' and exported Gallery variants' : ''}`
)
