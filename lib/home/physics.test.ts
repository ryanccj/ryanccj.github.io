import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTerrainField } from './topography'
import { simulateParticleRoll, MAX_PHYSICS_STEPS } from './physics'
import type { TagStat } from './types'

const multiTags: TagStat[] = [
  { tag: 'llm', label: 'LLM', count: 14 },
  { tag: 'python', label: 'Python', count: 9 },
  { tag: 'systems', label: 'Systems', count: 6 },
  { tag: 'gpu', label: 'GPU', count: 4 },
  { tag: 'notes', label: 'Notes', count: 2 },
]

// Covers: HOME-B1a
test('simulateParticleRoll descends physicsPotentialAt from slopes, stays inside domainRadius, records visualHeightAt y, and settles within MAX_STEPS', () => {
  const field = buildTerrainField(multiTags, 101)
  const peak = field.peaks[0]
  const startX = peak.x + 0.45
  const startZ = peak.z - 0.35

  const result = simulateParticleRoll(field, startX, startZ)

  assert.ok(result.path.length >= 2)
  assert.ok(result.steps <= MAX_PHYSICS_STEPS)
  assert.equal(result.settled, true)

  const startPotential = field.physicsPotentialAt(result.start.x, result.start.z)
  const endPotential = field.physicsPotentialAt(result.end.x, result.end.z)
  assert.ok(
    endPotential < startPotential,
    `Expected downhill potential drop: start=${startPotential}, end=${endPotential}`
  )

  for (const pt of result.path) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z))
    assert.ok(Math.hypot(pt.x, pt.z) <= field.domainRadius + 1e-6)
    const expectedY = field.visualHeightAt(pt.x, pt.z)
    assert.ok(
      Math.abs(pt.y - expectedY) < 1e-9,
      `Expected path point y=${pt.y} to match visualHeightAt=${expectedY}`
    )
  }
})

// Covers: HOME-B1b
test('simulateParticleRoll handles exact summit drops (multi-peak & single-peak), clamps out-of-bounds starts, and settles immediately on empty fields', () => {
  // Multi-peak exact summit drop
  const multiField = buildTerrainField(multiTags, 202)
  const summit = multiField.peaks[0]
  const multiSummitRoll = simulateParticleRoll(multiField, summit.x, summit.z)
  assert.ok(multiSummitRoll.steps > 1)
  const travelMulti = Math.hypot(
    multiSummitRoll.end.x - multiSummitRoll.start.x,
    multiSummitRoll.end.z - multiSummitRoll.start.z
  )
  assert.ok(
    travelMulti > 0.3,
    `Expected multi-peak summit roll to move off peak, got ${travelMulti}`
  )
  assert.ok(
    multiField.physicsPotentialAt(multiSummitRoll.end.x, multiSummitRoll.end.z) <
      multiField.physicsPotentialAt(multiSummitRoll.start.x, multiSummitRoll.start.z)
  )

  // Single-peak exact summit drop (||∇h|| === 0 exactly at peak center)
  const singleField = buildTerrainField([{ tag: 'solo', label: 'Solo', count: 5 }], 303)
  const solo = singleField.peaks[0]
  const singleRoll = simulateParticleRoll(singleField, solo.x, solo.z)
  assert.ok(singleRoll.steps > 1)
  const travelSingle = Math.hypot(
    singleRoll.end.x - singleRoll.start.x,
    singleRoll.end.z - singleRoll.start.z
  )
  assert.ok(
    travelSingle > 0.3,
    `Expected single-peak summit roll to roll downhill via seed nudge, got ${travelSingle}`
  )
  assert.ok(
    singleField.physicsPotentialAt(singleRoll.end.x, singleRoll.end.z) <
      singleField.physicsPotentialAt(singleRoll.start.x, singleRoll.start.z)
  )

  // Out-of-bounds start coordinate gets clamped safely
  const oob = simulateParticleRoll(multiField, 999, -999)
  assert.ok(Math.hypot(oob.start.x, oob.start.z) <= multiField.domainRadius + 1e-6)
  for (const pt of oob.path) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z))
    assert.ok(Math.hypot(pt.x, pt.z) <= multiField.domainRadius + 1e-6)
  }

  // Empty terrain field settles immediately at clamped point with y = 0
  const emptyField = buildTerrainField([], 404)
  const emptyRoll = simulateParticleRoll(emptyField, 15, 0)
  assert.equal(emptyRoll.settled, true)
  assert.equal(emptyRoll.steps, 0)
  assert.equal(emptyRoll.path.length, 1)
  assert.ok(Math.hypot(emptyRoll.start.x, emptyRoll.start.z) <= emptyField.domainRadius + 1e-6)
  assert.equal(emptyRoll.end.y, 0)
})
