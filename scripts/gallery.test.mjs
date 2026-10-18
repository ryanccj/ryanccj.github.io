import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { generateGallery } from './generate-gallery.mjs'
import { pointerHeader } from './media-assets.mjs'

test('Gallery generation handles orientation, responsive sizes, cache invalidation and LFS failures', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'gallery-test-'))
  try {
    await mkdir(path.join(root, 'public/static/gallery'), { recursive: true })
    await mkdir(path.join(root, 'public/static/images/blog'), { recursive: true })
    const source = path.join(root, 'public/static/gallery/photo.jpg')
    await sharp({ create: { width: 1400, height: 900, channels: 3, background: '#447799' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toFile(source)
    const first = await generateGallery(root)
    const photo = first['/static/gallery/photo.jpg']
    assert.equal(photo.width, 900)
    assert.equal(photo.height, 1400)
    assert.deepEqual(
      photo.variants.map((variant) => variant.width),
      [480, 800, 900]
    )
    for (const variant of photo.variants) {
      const metadata = await sharp(
        await readFile(path.join(root, 'public', variant.src))
      ).metadata()
      assert.equal(metadata.format, 'webp')
      assert.equal(metadata.width, variant.width)
    }
    assert.match(photo.preview, /^data:image\/webp;base64,/)
    assert.deepEqual(await generateGallery(root), first)
    await sharp({ create: { width: 400, height: 300, channels: 3, background: '#991122' } })
      .jpeg()
      .toFile(source)
    const second = await generateGallery(root)
    assert.notEqual(second['/static/gallery/photo.jpg'].variants[0].src, photo.variants[0].src)
    assert.deepEqual(
      second['/static/gallery/photo.jpg'].variants.map((v) => v.width),
      [400]
    )
    await assert.rejects(readFile(path.join(root, 'public', photo.variants[0].src)), {
      code: 'ENOENT',
    })
    await writeFile(
      path.join(root, 'public/static/images/blog/unfetched.png'),
      `${pointerHeader}\noid sha256:unfetched\nsize 42\n`
    )
    await assert.rejects(generateGallery(root), /git lfs pull/)
    await rm(path.join(root, 'public/static/images/blog/unfetched.png'))
    await rm(source)
    await assert.rejects(generateGallery(root), /No Gallery source images/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
