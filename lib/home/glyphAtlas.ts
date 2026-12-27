export const GLYPH_ATLAS_COLS = 8
export const GLYPH_ATLAS_ROWS = 8
export const GLYPH_ATLAS_COUNT = GLYPH_ATLAS_COLS * GLYPH_ATLAS_ROWS

/**
 * 64-cell (8x8) density-ordered glyph ramp spanning all 26 lowercase English letters (a-z),
 * all 26 uppercase English letters (A-Z), and 12 cartographic/ASCII symbols.
 * Row 0 holds sparse valley punctuation; Row 7 holds dense summit marks.
 */
export const TERRAIN_GLYPH_CHARS: readonly string[] = [
  // Row 0: ultra-sparse valley marks
  '·',
  '.',
  ':',
  '-',
  '~',
  'i',
  'l',
  '/',
  // Row 1: light diagonals & narrow lowercase
  '\\',
  'r',
  't',
  'j',
  'c',
  'v',
  '=',
  '+',
  // Row 2: open lowercase
  'x',
  'z',
  's',
  'n',
  'u',
  'o',
  'f',
  'k',
  // Row 3: medium lowercase
  'a',
  'e',
  'h',
  'y',
  'p',
  'q',
  'b',
  'd',
  // Row 4: wider lowercase & narrow uppercase
  'g',
  'w',
  'm',
  '×',
  'I',
  'L',
  'T',
  'J',
  // Row 5: open uppercase
  'C',
  'V',
  'Y',
  'F',
  'Z',
  'X',
  'S',
  'P',
  // Row 6: medium-dense uppercase
  'U',
  'K',
  'A',
  'E',
  'H',
  'O',
  'D',
  'G',
  // Row 7: dense uppercase & peak cartographic marks
  'N',
  'R',
  'B',
  'Q',
  'M',
  'W',
  '∆',
  '#',
] as const
