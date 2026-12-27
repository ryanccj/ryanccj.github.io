import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GLYPH_ATLAS_COLS,
  GLYPH_ATLAS_COUNT,
  GLYPH_ATLAS_ROWS,
  TERRAIN_GLYPH_CHARS,
} from './glyphAtlas'

const EXPECTED_LOWERCASE = Array.from('abcdefghijklmnopqrstuvwxyz')
const EXPECTED_UPPERCASE = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
const EXPECTED_SYMBOLS = ['·', '.', ':', '-', '~', '+', '/', '\\', '=', '×', '#', '∆']

// Covers: HOME-E2a
test('TERRAIN_GLYPH_CHARS defines 64 unique density-ordered glyphs covering a-z, A-Z, and 12 cartographic symbols', () => {
  assert.equal(GLYPH_ATLAS_COLS, 8)
  assert.equal(GLYPH_ATLAS_ROWS, 8)
  assert.equal(GLYPH_ATLAS_COUNT, 64)
  assert.equal(TERRAIN_GLYPH_CHARS.length, GLYPH_ATLAS_COLS * GLYPH_ATLAS_ROWS)

  // Every entry is a single non-empty, non-whitespace character
  for (let i = 0; i < TERRAIN_GLYPH_CHARS.length; i++) {
    const glyph = TERRAIN_GLYPH_CHARS[i]
    assert.equal(
      Array.from(glyph).length,
      1,
      `Expected single glyph at index ${i}, got ${JSON.stringify(glyph)}`
    )
    assert.ok(glyph.trim().length === 1, `Expected non-whitespace glyph at index ${i}`)
  }

  // Zero duplicates
  const glyphSet = new Set(TERRAIN_GLYPH_CHARS)
  assert.equal(glyphSet.size, 64)

  // Complete coverage of a-z, A-Z, and 12 cartographic/ASCII symbols
  for (const ch of EXPECTED_LOWERCASE) {
    assert.ok(glyphSet.has(ch), `Missing lowercase English letter: ${ch}`)
  }
  for (const ch of EXPECTED_UPPERCASE) {
    assert.ok(glyphSet.has(ch), `Missing uppercase English letter: ${ch}`)
  }
  for (const sym of EXPECTED_SYMBOLS) {
    assert.ok(glyphSet.has(sym), `Missing cartographic symbol: ${sym}`)
  }

  // Density ordering: valley rows start with sparse symbols, peak rows end with heavy glyphs
  const firstRow = TERRAIN_GLYPH_CHARS.slice(0, 8)
  assert.ok(firstRow.includes('·') && firstRow.includes('.'), 'Expected sparse dots in row 0')

  const lastRow = TERRAIN_GLYPH_CHARS.slice(-8)
  assert.ok(
    lastRow.includes('#') && lastRow.includes('∆') && lastRow.includes('W'),
    'Expected dense cartographic/uppercase glyphs in final row'
  )
})
