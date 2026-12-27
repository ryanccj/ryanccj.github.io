import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_SHADER_PEAKS } from './topography'
import { packPeakUniforms, getTerrainPalette } from './shaderUniforms'
import type { TagPeak } from './types'

function makePeaks(count: number): TagPeak[] {
  return Array.from({ length: count }, (_, rank) => ({
    tag: `tag-${rank}`,
    label: `Tag ${rank}`,
    count: count - rank,
    rank,
    x: (rank % 6) - 2.5,
    z: Math.floor(rank / 6) - 2.5,
    height: 1.0 + (count - rank) * 0.05,
    sigma: 1.25,
  }))
}

// Covers: HOME-D1b
test('packPeakUniforms creates a fixed-length Float32Array capped at MAX_SHADER_PEAKS and getTerrainPalette returns calibrated Warm Paper and One Dark palettes', () => {
  const manyPeaks = makePeaks(40)
  const packed = packPeakUniforms(manyPeaks)

  assert.equal(packed.count, MAX_SHADER_PEAKS)
  assert.ok(packed.data instanceof Float32Array)
  assert.equal(packed.data.length, MAX_SHADER_PEAKS * 4)
  for (let i = 0; i < packed.data.length; i++) {
    assert.ok(Number.isFinite(packed.data[i]), `Non-finite entry at index ${i}`)
  }

  // First peak packed at [0..3]
  assert.ok(Math.abs(packed.data[0] - manyPeaks[0].x) < 1e-6)
  assert.ok(Math.abs(packed.data[1] - manyPeaks[0].z) < 1e-6)
  assert.ok(Math.abs(packed.data[2] - manyPeaks[0].height) < 1e-6)
  assert.ok(Math.abs(packed.data[3] - manyPeaks[0].sigma) < 1e-6)

  // Smaller peak list pads unused slots cleanly with height=0, sigma=1
  const fewPeaks = makePeaks(3)
  const packedFew = packPeakUniforms(fewPeaks)
  assert.equal(packedFew.count, 3)
  assert.equal(packedFew.data.length, MAX_SHADER_PEAKS * 4)
  assert.equal(packedFew.data[3 * 4 + 2], 0)
  assert.equal(packedFew.data[3 * 4 + 3], 1)

  // Calibrated light (Warm Paper) and dark (One Dark) palettes
  const light = getTerrainPalette('light')
  const dark = getTerrainPalette('dark')

  const luminance = (rgb: readonly [number, number, number]) =>
    0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]

  const lightLuminance = luminance(light.base)
  const darkLuminance = luminance(dark.base)
  assert.ok(
    lightLuminance > 0.85,
    `Expected bright Warm Paper base, got luminance=${lightLuminance}`
  )
  assert.ok(darkLuminance < 0.25, `Expected dark One Dark base, got luminance=${darkLuminance}`)
  assert.notDeepEqual(light.base, dark.base)
  assert.notDeepEqual(light.contourMajor, dark.contourMajor)
  assert.deepEqual(light.peakGlow, dark.peakGlow)
  assert.deepEqual(light.particleCore, dark.particleCore)
  assert.deepEqual(light.particleTrail, dark.particleTrail)

  // Calibrated glyphInk and glyphSubtle RGB contrast in both themes
  for (const tuple of [light.glyphInk, light.glyphSubtle, dark.glyphInk, dark.glyphSubtle]) {
    assert.equal(tuple.length, 3)
    for (const c of tuple) {
      assert.ok(Number.isFinite(c) && c >= 0 && c <= 1, `Invalid RGB channel: ${c}`)
    }
  }

  const lightInkLum = luminance(light.glyphInk)
  const lightSubtleLum = luminance(light.glyphSubtle)
  assert.ok(
    lightInkLum < lightSubtleLum && lightSubtleLum < lightLuminance,
    `Expected light glyphInk (${lightInkLum}) < glyphSubtle (${lightSubtleLum}) < base (${lightLuminance})`
  )
  assert.ok(
    lightLuminance - lightInkLum > 0.5,
    `Expected high light-mode ink contrast, got delta=${lightLuminance - lightInkLum}`
  )

  const darkInkLum = luminance(dark.glyphInk)
  const darkSubtleLum = luminance(dark.glyphSubtle)
  assert.ok(
    darkInkLum > darkSubtleLum && darkSubtleLum > darkLuminance,
    `Expected dark glyphInk (${darkInkLum}) > glyphSubtle (${darkSubtleLum}) > base (${darkLuminance})`
  )
  assert.ok(
    darkInkLum - darkLuminance > 0.45,
    `Expected high dark-mode ink contrast, got delta=${darkInkLum - darkLuminance}`
  )

  assert.notDeepEqual(light.glyphInk, dark.glyphInk)
  assert.notDeepEqual(light.glyphSubtle, dark.glyphSubtle)
})
