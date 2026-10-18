import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { mediaFiles, readMedia, sourceDirectories } from './media-assets.mjs'

export async function generateGallery(root = process.cwd()) {
  const publicRoot = path.join(root, 'public')
  // Fail before Next/Contentlayer sees unresolved media, including blog assets.
  for (const directory of sourceDirectories) {
    for (const filename of await mediaFiles(path.join(publicRoot, directory)))
      await readMedia(filename)
  }
  const settings = {
    widths: [480, 800, 1200],
    quality: 82,
    previewWidth: 24,
    pipeline: 'oriented-png-v1',
    versions: sharp.versions,
  }
  const output = path.join(publicRoot, 'static/gallery/generated')
  await mkdir(output, { recursive: true })
  const manifest = {}
  const usedVariants = new Set()
  let total = 0
  for (const filename of await mediaFiles(path.join(publicRoot, 'static/gallery'))) {
    if (/\.(gif|mp4)$/i.test(filename))
      throw new Error(`Gallery requires a still image: ${filename}`)
    const bytes = await readMedia(filename)
    const hash = createHash('sha256')
      .update(bytes)
      .update(JSON.stringify(settings))
      .digest('hex')
      .slice(0, 20)
    const { data, info } = await sharp(bytes).rotate().png().toBuffer({ resolveWithObject: true })
    const widths = [...new Set(settings.widths.map((width) => Math.min(width, info.width)))]
    const variants = []
    for (const width of widths) {
      const name = `${hash}-${width}.webp`
      const target = path.join(output, name)
      usedVariants.add(name)
      let encoded
      try {
        encoded = await readFile(target)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        encoded = await sharp(data)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: settings.quality })
          .toBuffer()
        await writeFile(target, encoded)
      }
      total += encoded.length
      variants.push({ src: `/static/gallery/generated/${name}`, width })
    }
    const preview = await sharp(data)
      .resize({ width: settings.previewWidth, withoutEnlargement: true })
      .webp({ quality: 35 })
      .toBuffer()
    const src = '/' + path.relative(publicRoot, filename).split(path.sep).join('/')
    manifest[src] = {
      width: info.width,
      height: info.height,
      variants,
      preview: `data:image/webp;base64,${preview.toString('base64')}`,
    }
  }
  if (!Object.keys(manifest).length) throw new Error('No Gallery source images found')
  // Keep local exports as small as clean CI builds; only remove our hashed outputs.
  for (const name of await readdir(output)) {
    if (/^[a-f0-9]{20}-[0-9]+\.webp$/.test(name) && !usedVariants.has(name)) {
      await unlink(path.join(output, name))
    }
  }
  const manifestPath = path.join(root, 'lib/gallery/generated/manifest.json')
  await mkdir(path.dirname(manifestPath), { recursive: true })
  const json = JSON.stringify(manifest, null, 2) + '\n'
  const previous = await readFile(manifestPath, 'utf8').catch(() => '')
  if (json !== previous) await writeFile(manifestPath, json)
  console.log(`Gallery: ${Object.keys(manifest).length} photos, ${total} thumbnail bytes`)
  return manifest
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await generateGallery()
}
