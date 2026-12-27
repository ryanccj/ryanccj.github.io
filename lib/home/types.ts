export type PostSource = 'blog' | 'paper'

export interface HomePostRecord {
  readonly id: string // e.g., "blog:2026/how-to-land-a-job-at-a-frontier-lab"
  readonly source: PostSource
  readonly slug: string
  readonly href: string // "/blog/<slug>" | "/papers/<slug>"
  readonly title: string
  readonly date: string // ISO date string
  readonly timestampMs: number
  readonly summary: string
  readonly tags: readonly string[] // normalized slugified unique tags
}

export interface ClassicPostSummary {
  readonly slug: string
  readonly date: string
  readonly title: string
  readonly summary?: string
  readonly tags: readonly string[]
}

export interface TagStat {
  readonly tag: string // normalized slug
  readonly label: string // display label from the most recent post using this tag
  readonly count: number
}

export interface HomeTopographyData {
  readonly tags: readonly TagStat[] // sorted desc by count, then asc by tag
  readonly posts: readonly HomePostRecord[] // sorted desc by date
}

export interface TagPeak {
  readonly tag: string
  readonly label: string
  readonly count: number
  readonly rank: number // 0-indexed prominence rank
  readonly x: number // world X in [-DOMAIN_RADIUS, DOMAIN_RADIUS]
  readonly z: number // world Z in [-DOMAIN_RADIUS, DOMAIN_RADIUS]
  readonly height: number // normalized elevation [MIN_HEIGHT, MAX_HEIGHT]
  readonly sigma: number // Gaussian spread radius
}

export interface TerrainField {
  readonly seed: number
  readonly domainRadius: number
  readonly peaks: readonly TagPeak[]
  /** Pure Gaussian visual elevation matching the vertex shader (zero outer crater wall). */
  visualHeightAt(x: number, z: number): number
  /** Visual elevation + smooth outer confining rim potential used for particle physics. */
  physicsPotentialAt(x: number, z: number): number
  /** Exact analytical gradient of physicsPotentialAt(x, z). */
  gradientAt(x: number, z: number): { dx: number; dz: number }
}

export interface ParticleRollResult {
  readonly start: { x: number; z: number; y: number }
  readonly end: { x: number; z: number; y: number }
  readonly path: ReadonlyArray<{ x: number; y: number; z: number }>
  readonly settled: boolean
  readonly steps: number
}

export interface RecommendationResult {
  readonly post: HomePostRecord
  readonly matchedTags: readonly string[] // 1 or 2 neighboring tags that matched
  readonly nearestPeak: TagPeak
  readonly mode: 'saddle-intersection' | 'nearest-peak'
}

export type WebGL2ProbeStatus = 'hardware' | 'software' | 'none'

export type ViewPreference = 'auto' | '3d' | 'classic'

export type FallbackReason =
  | 'empty-tags'
  | 'no-webgl2'
  | 'software-renderer'
  | 'reduced-motion'
  | 'context-lost'
  | 'user-classic'
  | 'init-error'

export type HomeViewState =
  | { readonly kind: 'detecting' }
  | { readonly kind: 'scene3d'; readonly webglSupported: true }
  | { readonly kind: 'classic'; readonly webglSupported: boolean; readonly reason: FallbackReason }

export type HomeStageMode = 'viewport' | 'classic'

export type ThemeMode = 'light' | 'dark'

export interface CameraOrbitState {
  readonly theta: number // azimuth radians
  readonly phi: number // polar angle from +Y axis (radians)
  readonly radius: number // distance from target
  readonly targetX: number
  readonly targetZ: number
}

export interface TerrainPalette {
  readonly base: readonly [number, number, number]
  readonly slope: readonly [number, number, number]
  readonly contourMinor: readonly [number, number, number]
  readonly contourMajor: readonly [number, number, number]
  readonly peakGlow: readonly [number, number, number]
  readonly particleCore: readonly [number, number, number]
  readonly particleTrail: readonly [number, number, number]
  readonly glyphInk: readonly [number, number, number]
  readonly glyphSubtle: readonly [number, number, number]
}

export type TerrainRevealPhase = 'rising' | 'settled' | 'collapsing'

export type TerrainRevealState<TField> =
  | {
      readonly phase: 'rising'
      readonly progress: number // [0, 1]
      readonly activeField: TField
    }
  | {
      readonly phase: 'settled'
      readonly progress: 1
      readonly activeField: TField
    }
  | {
      readonly phase: 'collapsing'
      readonly progress: number // [0, 1], decreasing toward 0
      readonly activeField: TField
      readonly pendingField: TField
    }
