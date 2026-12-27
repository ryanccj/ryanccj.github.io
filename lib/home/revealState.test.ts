import test from 'node:test'
import assert from 'node:assert/strict'
import type { TerrainRevealState } from './types'
import {
  REVEAL_COLLAPSE_DURATION_SEC,
  REVEAL_RISE_DURATION_SEC,
  createInitialRevealState,
  getRevealVisualState,
  requestTerrainReseed,
  settleTerrainReveal,
  stepTerrainReveal,
} from './revealState'

interface MockField {
  readonly seed: number
}

const sameSeed = (a: MockField, b: MockField) => a.seed === b.seed

// Covers: HOME-E1a
test('createInitialRevealState and stepTerrainReveal advance rising -> settled, clamp invalid dtSec/durations, and obey reducedMotion', () => {
  const fieldA: MockField = { seed: 101 }

  const initial = createInitialRevealState(fieldA)
  assert.equal(initial.phase, 'rising')
  assert.equal(initial.progress, 0)
  assert.equal(initial.activeField, fieldA)

  // Negative and non-finite dtSec values clamp cleanly to 0 without NaN
  for (const badDt of [-0.5, 0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const res = stepTerrainReveal(initial, badDt)
    assert.equal(res.didSwapField, false)
    assert.equal(res.state.phase, 'rising')
    assert.equal(res.state.progress, 0)
  }

  // Non-positive and non-finite duration overrides fall back to REVEAL_RISE_DURATION_SEC
  for (const badDuration of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const res = stepTerrainReveal(initial, REVEAL_RISE_DURATION_SEC * 0.5, {
      riseDurationSec: badDuration,
    })
    assert.equal(res.didSwapField, false)
    assert.equal(res.state.phase, 'rising')
    assert.ok(
      Math.abs(res.state.progress - 0.5) < 1e-6,
      `Expected fallback duration progress ~0.5, got ${res.state.progress}`
    )
  }

  // Monotonic progression to settled
  let state: TerrainRevealState<MockField> = initial
  let prevProgress = 0
  for (let i = 0; i < 40; i++) {
    const step = stepTerrainReveal(state, 0.05)
    assert.equal(step.didSwapField, false)
    assert.ok(step.state.progress >= prevProgress)
    assert.ok(step.state.progress <= 1)
    prevProgress = step.state.progress
    state = step.state
  }
  assert.equal(state.phase, 'settled')
  assert.equal(state.progress, 1)
  assert.equal(state.activeField, fieldA)

  // Stepping an already settled state is a no-op
  const afterSettled = stepTerrainReveal(state, 0.25)
  assert.equal(afterSettled.didSwapField, false)
  assert.equal(afterSettled.state.phase, 'settled')
  assert.equal(afterSettled.state.progress, 1)

  // reducedMotion: true on init settles immediately
  const reducedInit = createInitialRevealState(fieldA, { reducedMotion: true })
  assert.equal(reducedInit.phase, 'settled')
  assert.equal(reducedInit.progress, 1)
  assert.equal(reducedInit.activeField, fieldA)

  // reducedMotion: true on step settles immediately (including committing pendingField if collapsing)
  const midRise = stepTerrainReveal(initial, REVEAL_RISE_DURATION_SEC * 0.4).state
  const reducedStep = stepTerrainReveal(midRise, 0.016, { reducedMotion: true })
  assert.equal(reducedStep.didSwapField, false)
  assert.equal(reducedStep.state.phase, 'settled')
  assert.equal(reducedStep.state.progress, 1)

  const fieldB: MockField = { seed: 202 }
  const collapsing = requestTerrainReseed(state, fieldB, { isSameField: sameSeed }).state
  assert.equal(collapsing.phase, 'collapsing')
  const reducedCollapseStep = stepTerrainReveal(collapsing, 0.016, { reducedMotion: true })
  assert.equal(reducedCollapseStep.didSwapField, true)
  assert.equal(reducedCollapseStep.state.phase, 'settled')
  assert.equal(reducedCollapseStep.state.progress, 1)
  assert.equal(reducedCollapseStep.state.activeField, fieldB)
})

// Covers: HOME-E1b
test('requestTerrainReseed runs collapsing -> swap -> rising -> settled, handles rapid reseeds, mid-rise reversal, no-ops, and reducedMotion', () => {
  const fieldA: MockField = { seed: 1 }
  const fieldB: MockField = { seed: 2 }
  const fieldC: MockField = { seed: 3 }

  const settledA = createInitialRevealState(fieldA, { reducedMotion: true })

  // No-op reseed for identical field
  const noopReseed = requestTerrainReseed(settledA, { seed: 1 }, { isSameField: sameSeed })
  assert.equal(noopReseed.didSwapField, false)
  assert.equal(noopReseed.state, settledA)

  // Reseed from settled enters collapsing from progress 1
  const startCollapse = requestTerrainReseed(settledA, fieldB, { isSameField: sameSeed })
  assert.equal(startCollapse.didSwapField, false)
  assert.equal(startCollapse.state.phase, 'collapsing')
  assert.equal(startCollapse.state.progress, 1)
  assert.equal(startCollapse.state.activeField, fieldA)
  if (startCollapse.state.phase === 'collapsing') {
    assert.equal(startCollapse.state.pendingField, fieldB)
  }

  // Collapse halfway, verify non-positive collapseDuration fallback too
  const halfCollapsed = stepTerrainReveal(startCollapse.state, REVEAL_COLLAPSE_DURATION_SEC * 0.5, {
    collapseDurationSec: -2,
  })
  assert.equal(halfCollapsed.didSwapField, false)
  assert.equal(halfCollapsed.state.phase, 'collapsing')
  assert.ok(Math.abs(halfCollapsed.state.progress - 0.5) < 1e-6)

  // Rapid consecutive reseed while collapsing overwrites pendingField without resetting progress
  const rapidReseed = requestTerrainReseed(halfCollapsed.state, fieldC, { isSameField: sameSeed })
  assert.equal(rapidReseed.didSwapField, false)
  assert.equal(rapidReseed.state.phase, 'collapsing')
  assert.equal(rapidReseed.state.progress, halfCollapsed.state.progress)
  assert.equal(rapidReseed.state.activeField, fieldA)
  if (rapidReseed.state.phase === 'collapsing') {
    assert.equal(rapidReseed.state.pendingField, fieldC)
  }

  // No-op reseed matching pendingField while collapsing
  const noopPending = requestTerrainReseed(
    rapidReseed.state,
    { seed: 3 },
    { isSameField: sameSeed }
  )
  assert.equal(noopPending.didSwapField, false)
  assert.equal(noopPending.state, rapidReseed.state)

  // Completing collapse swaps activeField = fieldC at exact flat boundary (progress === 0)
  const swapStep = stepTerrainReveal(rapidReseed.state, REVEAL_COLLAPSE_DURATION_SEC * 0.6)
  assert.equal(swapStep.didSwapField, true)
  assert.equal(swapStep.state.phase, 'rising')
  assert.equal(swapStep.state.progress, 0)
  assert.equal(swapStep.state.activeField, fieldC)

  // Advance rising partially, then reseed mid-rise -> smoothly reverses from current progress
  const midRise = stepTerrainReveal(swapStep.state, REVEAL_RISE_DURATION_SEC * 0.45)
  assert.equal(midRise.didSwapField, false)
  assert.equal(midRise.state.phase, 'rising')
  const midProgress = midRise.state.progress
  assert.ok(Math.abs(midProgress - 0.45) < 1e-6)

  const midRiseReseed = requestTerrainReseed(midRise.state, fieldA, { isSameField: sameSeed })
  assert.equal(midRiseReseed.didSwapField, false)
  assert.equal(midRiseReseed.state.phase, 'collapsing')
  assert.equal(midRiseReseed.state.progress, midProgress)
  assert.equal(midRiseReseed.state.activeField, fieldC)
  if (midRiseReseed.state.phase === 'collapsing') {
    assert.equal(midRiseReseed.state.pendingField, fieldA)
  }

  // Complete full cycle to settled on fieldA
  let cur: TerrainRevealState<MockField> = midRiseReseed.state
  let swapped = false
  for (let i = 0; i < 60; i++) {
    const res = stepTerrainReveal(cur, 0.05)
    if (res.didSwapField) {
      swapped = true
      assert.equal(res.state.progress, 0)
      assert.equal(res.state.phase, 'rising')
      assert.equal(res.state.activeField, fieldA)
    }
    cur = res.state
  }
  assert.equal(swapped, true)
  assert.equal(cur.phase, 'settled')
  assert.equal(cur.progress, 1)
  assert.equal(cur.activeField, fieldA)

  // Reseed under reducedMotion: true settles immediately onto nextField
  const reducedReseed = requestTerrainReseed(cur, fieldB, {
    reducedMotion: true,
    isSameField: sameSeed,
  })
  assert.equal(reducedReseed.didSwapField, true)
  assert.equal(reducedReseed.state.phase, 'settled')
  assert.equal(reducedReseed.state.progress, 1)
  assert.equal(reducedReseed.state.activeField, fieldB)
})

// Covers: HOME-E1c
test('settleTerrainReveal commits pendingField immediately and getRevealVisualState gates label opacity and interactivity', () => {
  const fieldA: MockField = { seed: 10 }
  const fieldB: MockField = { seed: 20 }

  // Early rising (< 0.72): labels hidden and non-interactive
  const risingStart = createInitialRevealState(fieldA)
  const visStart = getRevealVisualState(risingStart)
  assert.equal(visStart.progress, 0)
  assert.equal(visStart.labelOpacity, 0)
  assert.equal(visStart.labelsInteractive, false)
  assert.equal(visStart.isSettled, false)

  const risingEarly = stepTerrainReveal(risingStart, REVEAL_RISE_DURATION_SEC * 0.71).state
  const visEarly = getRevealVisualState(risingEarly)
  assert.equal(visEarly.labelOpacity, 0)
  assert.equal(visEarly.labelsInteractive, false)
  assert.equal(visEarly.isSettled, false)

  // Mid ramp (0.72..0.96): labelOpacity smoothly ramps between 0 and 1
  const risingMid = stepTerrainReveal(risingStart, REVEAL_RISE_DURATION_SEC * 0.84).state
  const visMid = getRevealVisualState(risingMid)
  assert.ok(visMid.labelOpacity > 0.2 && visMid.labelOpacity < 0.8, `got ${visMid.labelOpacity}`)
  assert.equal(visMid.labelsInteractive, true)
  assert.equal(visMid.isSettled, false)

  const risingLate = stepTerrainReveal(risingStart, REVEAL_RISE_DURATION_SEC * 0.97).state
  const visLate = getRevealVisualState(risingLate)
  assert.equal(visLate.labelOpacity, 1)
  assert.equal(visLate.labelsInteractive, true)
  assert.equal(visLate.isSettled, false)

  // settleTerrainReveal on rising settles without swapping field
  const settledFromRise = settleTerrainReveal(risingEarly)
  assert.equal(settledFromRise.didSwapField, false)
  assert.equal(settledFromRise.state.phase, 'settled')
  assert.equal(settledFromRise.state.progress, 1)
  assert.equal(settledFromRise.state.activeField, fieldA)

  const visSettled = getRevealVisualState(settledFromRise.state)
  assert.equal(visSettled.progress, 1)
  assert.equal(visSettled.labelOpacity, 1)
  assert.equal(visSettled.labelsInteractive, true)
  assert.equal(visSettled.isSettled, true)

  // Collapsing: labels immediately hidden and non-interactive even at high progress
  const collapsing = requestTerrainReseed(settledFromRise.state, fieldB, {
    isSameField: sameSeed,
  }).state
  const visCollapsing = getRevealVisualState(collapsing)
  assert.equal(visCollapsing.progress, 1)
  assert.equal(visCollapsing.labelOpacity, 0)
  assert.equal(visCollapsing.labelsInteractive, false)
  assert.equal(visCollapsing.isSettled, false)

  // settleTerrainReveal on collapsing commits pendingField with didSwapField: true
  const settledFromCollapse = settleTerrainReveal(collapsing)
  assert.equal(settledFromCollapse.didSwapField, true)
  assert.equal(settledFromCollapse.state.phase, 'settled')
  assert.equal(settledFromCollapse.state.progress, 1)
  assert.equal(settledFromCollapse.state.activeField, fieldB)

  // settleTerrainReveal on already-settled is a no-op
  const settledAgain = settleTerrainReveal(settledFromCollapse.state)
  assert.equal(settledAgain.didSwapField, false)
  assert.equal(settledAgain.state, settledFromCollapse.state)
})
