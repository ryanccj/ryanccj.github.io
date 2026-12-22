import type { HomeStageMode, HomeViewState, ViewPreference, WebGL2ProbeStatus } from './types'

export const VIEW_PREFERENCE_STORAGE_KEY = 'blog:home-view-mode'

export interface WebGL2ContextLike {
  getExtension(name: string): { loseContext?: () => void } | null
}

export interface ProbeCanvasLike {
  getContext(
    contextId: 'webgl2',
    options?: { failIfMajorPerformanceCaveat?: boolean }
  ): WebGL2ContextLike | null
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface ResolveHomeViewInput {
  readonly hasTags: boolean
  readonly probeStatus: WebGL2ProbeStatus
  readonly prefersReducedMotion: boolean
  readonly preference: ViewPreference
}

export type HomeViewAction =
  | { readonly type: 'context-lost' }
  | { readonly type: 'init-error' }
  | { readonly type: 'toggle-mode'; readonly hasTags: boolean }

function releaseProbeContext(ctx: WebGL2ContextLike): void {
  try {
    ctx.getExtension('WEBGL_lose_context')?.loseContext?.()
  } catch {
    // Best-effort probe context cleanup
  }
}

export function probeWebGL2(createCanvas: () => ProbeCanvasLike | null): WebGL2ProbeStatus {
  let canvas: ProbeCanvasLike | null = null
  try {
    canvas = createCanvas()
  } catch {
    return 'none'
  }
  if (!canvas) return 'none'

  try {
    const strictCtx = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    if (strictCtx) {
      releaseProbeContext(strictCtx)
      return 'hardware'
    }
  } catch {
    // Fall through to relaxed check
  }

  try {
    const relaxedCtx = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false })
    if (relaxedCtx) {
      releaseProbeContext(relaxedCtx)
      return 'software'
    }
  } catch {
    return 'none'
  }

  return 'none'
}

export function resolveHomeViewState(input: ResolveHomeViewInput): HomeViewState {
  const { hasTags, probeStatus, prefersReducedMotion, preference } = input

  if (!hasTags) {
    return {
      kind: 'classic',
      webglSupported: probeStatus === 'hardware',
      reason: 'empty-tags',
    }
  }

  if (probeStatus === 'none') {
    return {
      kind: 'classic',
      webglSupported: false,
      reason: 'no-webgl2',
    }
  }

  if (probeStatus === 'software') {
    return {
      kind: 'classic',
      webglSupported: false,
      reason: 'software-renderer',
    }
  }

  if (preference === 'classic') {
    return {
      kind: 'classic',
      webglSupported: true,
      reason: 'user-classic',
    }
  }

  if (prefersReducedMotion && preference === 'auto') {
    return {
      kind: 'classic',
      webglSupported: true,
      reason: 'reduced-motion',
    }
  }

  return {
    kind: 'scene3d',
    webglSupported: true,
  }
}

export function transitionHomeViewState(
  state: HomeViewState,
  action: HomeViewAction
): HomeViewState {
  if (action.type === 'context-lost') {
    return { kind: 'classic', webglSupported: false, reason: 'context-lost' }
  }

  if (action.type === 'init-error') {
    return { kind: 'classic', webglSupported: false, reason: 'init-error' }
  }

  if (state.kind === 'scene3d') {
    return { kind: 'classic', webglSupported: true, reason: 'user-classic' }
  }

  if (state.kind === 'classic' && state.webglSupported && action.hasTags) {
    return { kind: 'scene3d', webglSupported: true }
  }

  return state
}

export function getHomeStageMode(state: HomeViewState): HomeStageMode {
  return state.kind === 'classic' ? 'classic' : 'viewport'
}

export function getSafeBrowserStorage(
  getter: () => StorageLike | null | undefined = () =>
    typeof window !== 'undefined' ? window.localStorage : null
): StorageLike | null {
  try {
    return getter() ?? null
  } catch {
    return null
  }
}

export function readViewPreference(storage: StorageLike | null | undefined): ViewPreference {
  if (!storage) return 'auto'
  try {
    const raw = storage.getItem(VIEW_PREFERENCE_STORAGE_KEY)
    if (raw === 'auto' || raw === '3d' || raw === 'classic') {
      return raw
    }
    return 'auto'
  } catch {
    return 'auto'
  }
}

export function writeViewPreference(
  storage: StorageLike | null | undefined,
  preference: ViewPreference
): boolean {
  if (!storage) return false
  try {
    storage.setItem(VIEW_PREFERENCE_STORAGE_KEY, preference)
    return true
  } catch {
    return false
  }
}
