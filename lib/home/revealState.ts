import type { TerrainRevealState } from './types'

export const REVEAL_RISE_DURATION_SEC = 1.65
export const REVEAL_COLLAPSE_DURATION_SEC = 0.55

const LABEL_REVEAL_START = 0.72
const LABEL_REVEAL_END = 0.96
const LABEL_INTERACTIVE_THRESHOLD = 0.05

export interface RevealStepResult<TField> {
  readonly state: TerrainRevealState<TField>
  readonly didSwapField: boolean
}

export interface RevealVisualState {
  readonly progress: number
  readonly labelOpacity: number
  readonly labelsInteractive: boolean
  readonly isSettled: boolean
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

function sanitizeDuration(override: number | undefined, fallback: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return override
  }
  return fallback
}

export function createInitialRevealState<TField>(
  field: TField,
  opts?: { readonly reducedMotion?: boolean }
): TerrainRevealState<TField> {
  if (opts?.reducedMotion) {
    return {
      phase: 'settled',
      progress: 1,
      activeField: field,
    }
  }
  return {
    phase: 'rising',
    progress: 0,
    activeField: field,
  }
}

export function requestTerrainReseed<TField>(
  state: TerrainRevealState<TField>,
  nextField: TField,
  opts?: {
    readonly reducedMotion?: boolean
    readonly isSameField?: (a: TField, b: TField) => boolean
  }
): RevealStepResult<TField> {
  const isSame = opts?.isSameField ?? ((a: TField, b: TField) => Object.is(a, b))

  if (opts?.reducedMotion) {
    if (state.phase === 'settled' && isSame(state.activeField, nextField)) {
      return { state, didSwapField: false }
    }
    return {
      state: {
        phase: 'settled',
        progress: 1,
        activeField: nextField,
      },
      didSwapField: !isSame(state.activeField, nextField),
    }
  }

  const latestTarget = state.phase === 'collapsing' ? state.pendingField : state.activeField
  if (isSame(latestTarget, nextField)) {
    return { state, didSwapField: false }
  }

  return {
    state: {
      phase: 'collapsing',
      progress: clamp01(state.progress),
      activeField: state.activeField,
      pendingField: nextField,
    },
    didSwapField: false,
  }
}

export function stepTerrainReveal<TField>(
  state: TerrainRevealState<TField>,
  dtSec: number,
  opts?: {
    readonly reducedMotion?: boolean
    readonly riseDurationSec?: number
    readonly collapseDurationSec?: number
  }
): RevealStepResult<TField> {
  if (opts?.reducedMotion) {
    return settleTerrainReveal(state)
  }

  if (state.phase === 'settled') {
    return { state, didSwapField: false }
  }

  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0
  if (safeDt === 0) {
    return { state, didSwapField: false }
  }

  if (state.phase === 'rising') {
    const riseDuration = sanitizeDuration(opts?.riseDurationSec, REVEAL_RISE_DURATION_SEC)
    const nextProgress = clamp01(state.progress) + safeDt / riseDuration
    if (nextProgress >= 1) {
      return {
        state: {
          phase: 'settled',
          progress: 1,
          activeField: state.activeField,
        },
        didSwapField: false,
      }
    }
    return {
      state: {
        phase: 'rising',
        progress: nextProgress,
        activeField: state.activeField,
      },
      didSwapField: false,
    }
  }

  const collapseDuration = sanitizeDuration(opts?.collapseDurationSec, REVEAL_COLLAPSE_DURATION_SEC)
  const nextProgress = clamp01(state.progress) - safeDt / collapseDuration
  if (nextProgress <= 0) {
    return {
      state: {
        phase: 'rising',
        progress: 0,
        activeField: state.pendingField,
      },
      didSwapField: true,
    }
  }

  return {
    state: {
      phase: 'collapsing',
      progress: nextProgress,
      activeField: state.activeField,
      pendingField: state.pendingField,
    },
    didSwapField: false,
  }
}

export function settleTerrainReveal<TField>(
  state: TerrainRevealState<TField>
): RevealStepResult<TField> {
  if (state.phase === 'settled') {
    return { state, didSwapField: false }
  }
  if (state.phase === 'rising') {
    return {
      state: {
        phase: 'settled',
        progress: 1,
        activeField: state.activeField,
      },
      didSwapField: false,
    }
  }
  return {
    state: {
      phase: 'settled',
      progress: 1,
      activeField: state.pendingField,
    },
    didSwapField: true,
  }
}

export function getRevealVisualState<TField>(state: TerrainRevealState<TField>): RevealVisualState {
  const progress = state.phase === 'settled' ? 1 : clamp01(state.progress)
  const isSettled = state.phase === 'settled'

  let labelOpacity = 0
  if (state.phase === 'settled') {
    labelOpacity = 1
  } else if (state.phase === 'rising') {
    const t = clamp01((progress - LABEL_REVEAL_START) / (LABEL_REVEAL_END - LABEL_REVEAL_START))
    labelOpacity = t * t * (3 - 2 * t)
  }

  return {
    progress,
    labelOpacity,
    labelsInteractive: labelOpacity >= LABEL_INTERACTIVE_THRESHOLD,
    isSettled,
  }
}
