import type { CameraOrbitState, TagPeak } from './types'

export const CLICK_DRAG_THRESHOLD_PX = 6

export const CAMERA_BOUNDS = {
  minPhi: 0.34, // ~19.5 deg from zenith
  maxPhi: 1.24, // ~71 deg from zenith (never clips beneath terrain)
  defaultPhi: 0.97, // ~55.5 deg closer topographic vantage
  minRadius: 6.8,
  maxRadius: 24.5,
  defaultRadius: 13.4,
  defaultTheta: 0.58,
  maxPanRadius: 6.2,
} as const

export const DEFAULT_CAMERA_ORBIT: CameraOrbitState = {
  theta: CAMERA_BOUNDS.defaultTheta,
  phi: CAMERA_BOUNDS.defaultPhi,
  radius: CAMERA_BOUNDS.defaultRadius,
  targetX: 0,
  targetZ: 0,
}

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'])

const STAGE_CONTROL_KEYS = new Set([
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'w',
  'a',
  's',
  'd',
  '+',
  '=',
  '-',
  '_',
  ' ',
  'enter',
  'r',
])

export interface StageKeyTargetLike {
  readonly tagName?: string
  readonly isContentEditable?: boolean
  readonly inDialog?: boolean
  readonly closest?: (selector: string) => unknown
}

export interface StageKeyEventLike {
  readonly key: string
  readonly metaKey?: boolean
  readonly ctrlKey?: boolean
  readonly altKey?: boolean
  readonly target?: StageKeyTargetLike | null
}

export interface PeakLabelLodOptions {
  readonly zoomRadius: number
  readonly hoverWorldPos: { readonly x: number; readonly z: number } | null
  readonly activeTags?: ReadonlySet<string>
  readonly maxDefaultLabels?: number
  readonly hoverProximityRadius?: number
}

export function clampCameraOrbit(state: CameraOrbitState): CameraOrbitState {
  const phi = Math.min(
    CAMERA_BOUNDS.maxPhi,
    Math.max(
      CAMERA_BOUNDS.minPhi,
      Number.isFinite(state.phi) ? state.phi : CAMERA_BOUNDS.defaultPhi
    )
  )
  const radius = Math.min(
    CAMERA_BOUNDS.maxRadius,
    Math.max(
      CAMERA_BOUNDS.minRadius,
      Number.isFinite(state.radius) ? state.radius : CAMERA_BOUNDS.defaultRadius
    )
  )
  const theta = Number.isFinite(state.theta) ? state.theta : CAMERA_BOUNDS.defaultTheta

  let targetX = Number.isFinite(state.targetX) ? state.targetX : 0
  let targetZ = Number.isFinite(state.targetZ) ? state.targetZ : 0
  const panDist = Math.hypot(targetX, targetZ)
  if (panDist > CAMERA_BOUNDS.maxPanRadius && panDist > 0) {
    const scale = CAMERA_BOUNDS.maxPanRadius / panDist
    targetX *= scale
    targetZ *= scale
  }

  return { theta, phi, radius, targetX, targetZ }
}

function normalizeAngleDelta(delta: number): number {
  let d = delta
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * Computes a gentle camera orbit target that rotates, pans, and zooms slightly
 * so a descending particle remains clearly framed inside the viewport.
 */
export function computeParticleFollowOrbit(
  currentOrbit: CameraOrbitState,
  particlePos: { readonly x: number; readonly z: number },
  startPos: { readonly x: number; readonly z: number }
): CameraOrbitState {
  const focusX = startPos.x * 0.35 + particlePos.x * 0.65
  const focusZ = startPos.z * 0.35 + particlePos.z * 0.65

  // Gently pull target toward particle corridor while staying near the range
  const targetX = currentOrbit.targetX + (focusX * 0.62 - currentOrbit.targetX) * 0.35
  const targetZ = currentOrbit.targetZ + (focusZ * 0.62 - currentOrbit.targetZ) * 0.35

  // Rotate azimuth gently if particle moves onto the far/occluded flank of the range
  const radialDist = Math.hypot(particlePos.x, particlePos.z)
  let theta = currentOrbit.theta
  if (radialDist > 1.2) {
    const particleAzimuth = Math.atan2(particlePos.x, particlePos.z)
    const angleDiff = normalizeAngleDelta(particleAzimuth - currentOrbit.theta)
    if (Math.abs(angleDiff) > 0.55) {
      theta = currentOrbit.theta + angleDiff * 0.45
    }
  }

  // Gently widen radius if particle rolls toward outer flanks so trail + orb stay in frame
  const spanFromOrigin = Math.max(
    radialDist,
    Math.hypot(particlePos.x - startPos.x, particlePos.z - startPos.z)
  )
  const framingRadius = Math.min(CAMERA_BOUNDS.maxRadius, 13.2 + spanFromOrigin * 0.48)
  const radius = Math.max(currentOrbit.radius, framingRadius)

  // Keep a clear slightly elevated vantage so ridges don't hide the valley floor
  const phi = Math.min(currentOrbit.phi, 0.96)

  return clampCameraOrbit({ theta, phi, radius, targetX, targetZ })
}

export function isPointerClick(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): boolean {
  return Math.hypot(endX - startX, endY - startY) < CLICK_DRAG_THRESHOLD_PX
}

export function shouldHandleStageKeyEvent(evt: StageKeyEventLike): boolean {
  if (evt.metaKey || evt.ctrlKey || evt.altKey) {
    return false
  }

  const target = evt.target
  if (target) {
    if (target.isContentEditable || target.inDialog) {
      return false
    }
    const upperTag = target.tagName ? target.tagName.toUpperCase() : ''
    if (INTERACTIVE_TAGS.has(upperTag)) {
      return false
    }
    if (
      typeof target.closest === 'function' &&
      Boolean(target.closest('input, textarea, select, button, a, [role="dialog"]'))
    ) {
      return false
    }
  }

  return STAGE_CONTROL_KEYS.has(evt.key.toLowerCase())
}

export function selectVisiblePeakLabels(
  peaks: readonly TagPeak[],
  options: PeakLabelLodOptions
): TagPeak[] {
  if (peaks.length === 0) return []

  const maxDefault = options.maxDefaultLabels ?? 6
  const hoverRadius = options.hoverProximityRadius ?? 2.7

  // Progressive zoom-in reveal: at defaultRadius or farther, show maxDefault.
  // As zoomRadius approaches minRadius, reveal smoothly up to peaks.length.
  const zoomSpan = Math.max(0.001, CAMERA_BOUNDS.defaultRadius - CAMERA_BOUNDS.minRadius)
  const zoomProgress = Math.min(
    1,
    Math.max(0, (CAMERA_BOUNDS.defaultRadius - options.zoomRadius) / zoomSpan)
  )
  const rankLimit = Math.round(maxDefault + zoomProgress * Math.max(0, peaks.length - maxDefault))

  const visible: TagPeak[] = []
  for (const peak of peaks) {
    if (options.activeTags?.has(peak.tag)) {
      visible.push(peak)
      continue
    }

    if (peak.rank < rankLimit) {
      visible.push(peak)
      continue
    }

    if (options.hoverWorldPos) {
      const d = Math.hypot(peak.x - options.hoverWorldPos.x, peak.z - options.hoverWorldPos.z)
      if (d <= hoverRadius) {
        visible.push(peak)
      }
    }
  }

  return visible
}
