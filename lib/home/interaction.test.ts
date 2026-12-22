import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CAMERA_BOUNDS,
  CLICK_DRAG_THRESHOLD_PX,
  DEFAULT_CAMERA_ORBIT,
  clampCameraOrbit,
  computeParticleFollowOrbit,
  isPointerClick,
  shouldHandleStageKeyEvent,
  selectVisiblePeakLabels,
} from './interaction'
import type { TagPeak } from './types'

// Covers: HOME-D2a
test('clampCameraOrbit enforces safe bounds, isPointerClick uses <6px threshold, and shouldHandleStageKeyEvent ignores modifier chords and interactive elements', () => {
  const clampedLow = clampCameraOrbit({
    theta: 0.5,
    phi: -1,
    radius: 1,
    targetX: 50,
    targetZ: 0,
  })
  assert.equal(clampedLow.phi, CAMERA_BOUNDS.minPhi)
  assert.equal(clampedLow.radius, CAMERA_BOUNDS.minRadius)
  assert.ok(Math.hypot(clampedLow.targetX, clampedLow.targetZ) <= CAMERA_BOUNDS.maxPanRadius + 1e-6)

  const clampedHigh = clampCameraOrbit({
    theta: -0.5,
    phi: Math.PI, // would clip below terrain if unclamped
    radius: 100,
    targetX: -20,
    targetZ: -20,
  })
  assert.equal(clampedHigh.phi, CAMERA_BOUNDS.maxPhi)
  assert.ok(clampedHigh.phi < Math.PI / 2)
  assert.equal(clampedHigh.radius, CAMERA_BOUNDS.maxRadius)
  assert.ok(
    Math.hypot(clampedHigh.targetX, clampedHigh.targetZ) <= CAMERA_BOUNDS.maxPanRadius + 1e-6
  )

  // Click-vs-drag threshold (< 6px)
  assert.equal(CLICK_DRAG_THRESHOLD_PX, 6)
  assert.equal(isPointerClick(100, 100, 103, 104), true) // dist = 5 < 6
  assert.equal(isPointerClick(100, 100, 106, 100), false) // dist = 6
  assert.equal(isPointerClick(100, 100, 110, 105), false)

  // Keyboard shortcut guards
  const stageTarget = { tagName: 'DIV', isContentEditable: false, inDialog: false }
  assert.equal(shouldHandleStageKeyEvent({ key: 'w', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: 'ArrowUp', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: ' ', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: 'Enter', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: 'r', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: '+', target: stageTarget }), true)
  assert.equal(shouldHandleStageKeyEvent({ key: '-', target: stageTarget }), true)

  // Ignore modifier chords (Cmd+R, Ctrl+R, Alt+ArrowLeft)
  assert.equal(shouldHandleStageKeyEvent({ key: 'r', metaKey: true, target: stageTarget }), false)
  assert.equal(shouldHandleStageKeyEvent({ key: 'r', ctrlKey: true, target: stageTarget }), false)
  assert.equal(
    shouldHandleStageKeyEvent({ key: 'ArrowLeft', altKey: true, target: stageTarget }),
    false
  )

  // Ignore interactive elements & dialogs (KBar search input, buttons, links)
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']) {
    assert.equal(
      shouldHandleStageKeyEvent({ key: ' ', target: { tagName } }),
      false,
      `Expected ${tagName} to be ignored`
    )
  }
  assert.equal(
    shouldHandleStageKeyEvent({ key: 'w', target: { tagName: 'DIV', inDialog: true } }),
    false
  )
  assert.equal(
    shouldHandleStageKeyEvent({ key: 'w', target: { tagName: 'DIV', isContentEditable: true } }),
    false
  )

  // Particle-follow camera stays within safe bounds and adjusts view toward far-side particle
  const followed = computeParticleFollowOrbit(
    DEFAULT_CAMERA_ORBIT,
    { x: -5.5, z: -6.2 },
    { x: 0, z: 0 }
  )
  assert.ok(followed.radius >= DEFAULT_CAMERA_ORBIT.radius)
  assert.ok(followed.radius <= CAMERA_BOUNDS.maxRadius)
  assert.ok(followed.phi >= CAMERA_BOUNDS.minPhi && followed.phi <= CAMERA_BOUNDS.maxPhi)
  assert.ok(Math.hypot(followed.targetX, followed.targetZ) <= CAMERA_BOUNDS.maxPanRadius + 1e-6)
  assert.notEqual(followed.theta, DEFAULT_CAMERA_ORBIT.theta)
})

// Covers: HOME-D3a
test('selectVisiblePeakLabels displays top prominent summits by default and reveals foothills on zoom-in or hover proximity', () => {
  const peaks: TagPeak[] = Array.from({ length: 12 }, (_, rank) => ({
    tag: `tag-${rank}`,
    label: `Tag ${rank}`,
    count: 12 - rank,
    rank,
    x: rank * 1.1 - 5,
    z: (rank % 3) * 1.5 - 1.5,
    height: 3.5 - rank * 0.2,
    sigma: 1.2,
  }))

  // Default zoom: only top 6 prominent summits visible
  const defaultVisible = selectVisiblePeakLabels(peaks, {
    zoomRadius: CAMERA_BOUNDS.defaultRadius,
    hoverWorldPos: null,
  })
  assert.equal(defaultVisible.length, 6)
  assert.deepEqual(
    defaultVisible.map((p) => p.rank),
    [0, 1, 2, 3, 4, 5]
  )

  // Hovering near a low-ranked foothill reveals it even at default zoom
  const foothill = peaks[10]
  const hoverVisible = selectVisiblePeakLabels(peaks, {
    zoomRadius: CAMERA_BOUNDS.defaultRadius,
    hoverWorldPos: { x: foothill.x + 0.4, z: foothill.z - 0.3 },
  })
  assert.ok(hoverVisible.some((p) => p.rank === foothill.rank))
  assert.ok(hoverVisible.length > 6)

  // Active tags from a selected recommendation are always forced visible regardless of rank
  const activeVisible = selectVisiblePeakLabels(peaks, {
    zoomRadius: CAMERA_BOUNDS.defaultRadius,
    hoverWorldPos: null,
    activeTags: new Set(['tag-9', 'tag-11']),
  })
  assert.ok(activeVisible.some((p) => p.tag === 'tag-9'))
  assert.ok(activeVisible.some((p) => p.tag === 'tag-11'))

  // Zooming in close reveals foothills progressively
  const zoomedInVisible = selectVisiblePeakLabels(peaks, {
    zoomRadius: CAMERA_BOUNDS.minRadius,
    hoverWorldPos: null,
  })
  assert.equal(zoomedInVisible.length, peaks.length)
})
