import test from 'node:test'
import assert from 'node:assert/strict'
import {
  probeWebGL2,
  resolveHomeViewState,
  getHomeStageMode,
  getSafeBrowserStorage,
  transitionHomeViewState,
  readViewPreference,
  writeViewPreference,
  type ProbeCanvasLike,
} from './capability'

function createMockCanvasFactory(mode: 'hardware' | 'software' | 'none') {
  const lostCalls: string[] = []
  const factory = (): ProbeCanvasLike => ({
    getContext(contextId, options) {
      if (contextId !== 'webgl2') return null
      const strict = Boolean(options?.failIfMajorPerformanceCaveat)
      if (mode === 'hardware' && strict) {
        return {
          getExtension(name) {
            if (name === 'WEBGL_lose_context') {
              return { loseContext: () => lostCalls.push('hardware') }
            }
            return null
          },
        }
      }
      if (mode === 'software' && !strict) {
        return {
          getExtension(name) {
            if (name === 'WEBGL_lose_context') {
              return { loseContext: () => lostCalls.push('software') }
            }
            return null
          },
        }
      }
      return null
    },
  })
  return { factory, lostCalls }
}

// Covers: HOME-C1a
test('probeWebGL2 distinguishes hardware/software/none and resolveHomeViewState handles all fallback reasons', () => {
  const hw = createMockCanvasFactory('hardware')
  const sw = createMockCanvasFactory('software')
  const none = createMockCanvasFactory('none')

  assert.equal(probeWebGL2(hw.factory), 'hardware')
  assert.equal(probeWebGL2(sw.factory), 'software')
  assert.equal(probeWebGL2(none.factory), 'none')

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: false,
      probeStatus: 'hardware',
      prefersReducedMotion: false,
      preference: 'auto',
    }),
    { kind: 'classic', webglSupported: true, reason: 'empty-tags' }
  )

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'none',
      prefersReducedMotion: false,
      preference: 'auto',
    }),
    { kind: 'classic', webglSupported: false, reason: 'no-webgl2' }
  )

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'software',
      prefersReducedMotion: false,
      preference: 'auto',
    }),
    { kind: 'classic', webglSupported: false, reason: 'software-renderer' }
  )

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'hardware',
      prefersReducedMotion: true,
      preference: 'auto',
    }),
    { kind: 'classic', webglSupported: true, reason: 'reduced-motion' }
  )

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'hardware',
      prefersReducedMotion: false,
      preference: 'classic',
    }),
    { kind: 'classic', webglSupported: true, reason: 'user-classic' }
  )
})

// Covers: HOME-C1b
test('resolveHomeViewState enters scene3d when hardware WebGL2 succeeds and releases every acquired probe context via WEBGL_lose_context', () => {
  const hw = createMockCanvasFactory('hardware')
  const sw = createMockCanvasFactory('software')

  assert.equal(probeWebGL2(hw.factory), 'hardware')
  assert.deepEqual(hw.lostCalls, ['hardware'])

  assert.equal(probeWebGL2(sw.factory), 'software')
  assert.deepEqual(sw.lostCalls, ['software'])

  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'hardware',
      prefersReducedMotion: false,
      preference: 'auto',
    }),
    { kind: 'scene3d', webglSupported: true }
  )

  // Explicit user '3d' preference overrides prefers-reduced-motion when hardware WebGL2 is available
  assert.deepEqual(
    resolveHomeViewState({
      hasTags: true,
      probeStatus: 'hardware',
      prefersReducedMotion: true,
      preference: '3d',
    }),
    { kind: 'scene3d', webglSupported: true }
  )
})

// Covers: HOME-C2a
test('transitionHomeViewState handles runtime context-lost/init-error and toggles cleanly, and storage helpers survive exceptions', () => {
  const active3d = { kind: 'scene3d', webglSupported: true } as const

  const lost = transitionHomeViewState(active3d, { type: 'context-lost' })
  assert.deepEqual(lost, { kind: 'classic', webglSupported: false, reason: 'context-lost' })

  const initErr = transitionHomeViewState(active3d, { type: 'init-error' })
  assert.deepEqual(initErr, { kind: 'classic', webglSupported: false, reason: 'init-error' })

  // Manual toggle scene3d <-> classic
  const toggledClassic = transitionHomeViewState(active3d, { type: 'toggle-mode', hasTags: true })
  assert.deepEqual(toggledClassic, {
    kind: 'classic',
    webglSupported: true,
    reason: 'user-classic',
  })

  const toggledBack = transitionHomeViewState(toggledClassic, {
    type: 'toggle-mode',
    hasTags: true,
  })
  assert.deepEqual(toggledBack, { kind: 'scene3d', webglSupported: true })

  // Cannot toggle into 3D when WebGL is unsupported
  const stuckClassic = transitionHomeViewState(lost, { type: 'toggle-mode', hasTags: true })
  assert.deepEqual(stuckClassic, lost)

  // Storage resilience under SecurityError / QuotaExceededError
  const throwingStorage = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('QuotaExceededError')
    },
  }
  assert.equal(readViewPreference(throwingStorage), 'auto')
  assert.equal(writeViewPreference(throwingStorage, 'classic'), false)
  assert.equal(
    getSafeBrowserStorage(() => {
      throw new Error('SecurityError')
    }),
    null
  )

  // Working in-memory storage roundtrip
  const store = new Map<string, string>()
  const okStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v)
    },
  }
  assert.equal(writeViewPreference(okStorage, 'classic'), true)
  assert.equal(readViewPreference(okStorage), 'classic')
  assert.equal(writeViewPreference(okStorage, '3d'), true)
  assert.equal(readViewPreference(okStorage), '3d')
})

// Covers: HOME-C3b
test('getHomeStageMode maps detecting and scene3d to viewport and classic to classic', () => {
  assert.equal(getHomeStageMode({ kind: 'detecting' }), 'viewport')
  assert.equal(getHomeStageMode({ kind: 'scene3d', webglSupported: true }), 'viewport')
  assert.equal(
    getHomeStageMode({ kind: 'classic', webglSupported: true, reason: 'user-classic' }),
    'classic'
  )
  assert.equal(
    getHomeStageMode({ kind: 'classic', webglSupported: false, reason: 'no-webgl2' }),
    'classic'
  )
})
