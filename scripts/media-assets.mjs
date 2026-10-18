import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

export const sourceDirectories = ['static/gallery', 'static/images/blog']
export const mediaExtension = /\.(jpe?g|png|webp|avif|gif|mp4)$/i
export const pointerHeader = 'version https://git-lfs.github.com/spec/v1'

export async function mediaFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const filename = path.join(directory, entry.name)
    if (entry.isDirectory() && entry.name !== 'generated')
      files.push(...(await mediaFiles(filename)))
    else if (entry.isFile() && mediaExtension.test(entry.name)) files.push(filename)
  }
  return files
}

export async function readMedia(filename) {
  const bytes = await readFile(filename)
  if (!bytes.length || bytes.subarray(0, 100).toString().startsWith(pointerHeader)) {
    throw new Error(`Missing image contents: ${filename}. Install Git LFS and run git lfs pull.`)
  }
  return bytes
}
