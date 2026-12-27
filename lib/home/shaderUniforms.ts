import { MAX_SHADER_PEAKS } from './topography'
import type { TagPeak, TerrainPalette, ThemeMode } from './types'

export interface PackedPeakUniforms {
  readonly data: Float32Array
  readonly count: number
}

const LIGHT_PALETTE: TerrainPalette = {
  // Pure white (#ffffff) + cool neutral stone relief + slate-charcoal contours + sand gold (#d7ba78)
  base: [1.0, 1.0, 1.0],
  slope: [0.922, 0.933, 0.945],
  contourMinor: [0.631, 0.663, 0.706],
  contourMajor: [0.243, 0.271, 0.314],
  peakGlow: [0.843, 0.729, 0.471],
  particleCore: [0.961, 0.855, 0.576],
  particleTrail: [0.843, 0.729, 0.471],
  glyphInk: [0.165, 0.192, 0.231],
  glyphSubtle: [0.514, 0.553, 0.608],
}

const DARK_PALETTE: TerrainPalette = {
  // One Dark (#282c34) + cool slate contours + sand gold (#d7ba78)
  base: [0.157, 0.173, 0.204],
  slope: [0.196, 0.22, 0.275],
  contourMinor: [0.325, 0.365, 0.443],
  contourMajor: [0.612, 0.651, 0.729],
  peakGlow: [0.843, 0.729, 0.471],
  particleCore: [0.961, 0.855, 0.576],
  particleTrail: [0.843, 0.729, 0.471],
  glyphInk: [0.761, 0.804, 0.878],
  glyphSubtle: [0.435, 0.478, 0.561],
}

export function packPeakUniforms(
  peaks: readonly TagPeak[],
  maxPeaks = MAX_SHADER_PEAKS
): PackedPeakUniforms {
  const safeMax = Math.max(1, Math.floor(maxPeaks))
  const data = new Float32Array(safeMax * 4)
  const count = Math.min(peaks.length, safeMax)

  for (let i = 0; i < count; i++) {
    const peak = peaks[i]
    const offset = i * 4
    data[offset] = Number.isFinite(peak.x) ? peak.x : 0
    data[offset + 1] = Number.isFinite(peak.z) ? peak.z : 0
    data[offset + 2] = Number.isFinite(peak.height) ? peak.height : 0
    data[offset + 3] = Number.isFinite(peak.sigma) && peak.sigma > 0 ? peak.sigma : 1
  }

  // Zero-pad remaining slots with safe non-zero sigma
  for (let i = count; i < safeMax; i++) {
    const offset = i * 4
    data[offset] = 0
    data[offset + 1] = 0
    data[offset + 2] = 0
    data[offset + 3] = 1
  }

  return { data, count }
}

export function getTerrainPalette(theme: ThemeMode): TerrainPalette {
  return theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
}
