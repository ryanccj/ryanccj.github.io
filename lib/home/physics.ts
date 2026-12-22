import { createSeededRng } from './topography'
import type { ParticleRollResult, TerrainField } from './types'

export const MAX_PHYSICS_STEPS = 140
const LEARNING_RATE = 0.09
const DAMPING = 0.84
const MAX_STEP_SPEED = 0.45
const SETTLE_EPSILON = 0.01
const SETTLE_CONSECUTIVE_STEPS = 5
const FLAT_GRADIENT_EPSILON = 1e-4
const SUMMIT_NUDGE_SPEED = 0.08

function clampToDomain(
  x: number,
  z: number,
  domainRadius: number
): { x: number; z: number; clamped: boolean } {
  const safeX = Number.isFinite(x) ? x : 0
  const safeZ = Number.isFinite(z) ? z : 0
  const r = Math.hypot(safeX, safeZ)
  if (r > domainRadius && r > 0) {
    const scale = domainRadius / r
    return { x: safeX * scale, z: safeZ * scale, clamped: true }
  }
  return { x: safeX, z: safeZ, clamped: false }
}

function computeSummitNudgeDirection(
  field: TerrainField,
  x: number,
  z: number
): { dx: number; dz: number } {
  if (field.peaks.length >= 2) {
    // Sort peaks by distance to (x, z); steer toward the closest neighboring peak (saddle direction)
    const sorted = [...field.peaks].sort((a, b) => {
      const da = Math.hypot(a.x - x, a.z - z)
      const db = Math.hypot(b.x - x, b.z - z)
      if (da !== db) return da - db
      return a.rank - b.rank
    })

    for (let i = 1; i < sorted.length; i++) {
      const target = sorted[i]
      const vx = target.x - x
      const vz = target.z - z
      const len = Math.hypot(vx, vz)
      if (len > 1e-6) {
        return { dx: vx / len, dz: vz / len }
      }
    }
  }

  // Single-peak or degenerate coincident peaks: deterministic seed-derived unit direction
  const rng = createSeededRng((field.seed ^ 0x9e3779b9) >>> 0)
  const angle = rng() * Math.PI * 2
  return { dx: Math.cos(angle), dz: Math.sin(angle) }
}

export function simulateParticleRoll(
  field: TerrainField,
  startX: number,
  startZ: number
): ParticleRollResult {
  const clampedStart = clampToDomain(startX, startZ, field.domainRadius)
  const startY = field.visualHeightAt(clampedStart.x, clampedStart.z)
  const startPoint = { x: clampedStart.x, y: startY, z: clampedStart.z }

  if (field.peaks.length === 0) {
    return {
      start: startPoint,
      end: startPoint,
      path: [startPoint],
      settled: true,
      steps: 0,
    }
  }

  let x = clampedStart.x
  let z = clampedStart.z
  let vx = 0
  let vz = 0

  const path: Array<{ x: number; y: number; z: number }> = [startPoint]

  const g0 = field.gradientAt(x, z)
  if (Math.hypot(g0.dx, g0.dz) < FLAT_GRADIENT_EPSILON) {
    const dir = computeSummitNudgeDirection(field, x, z)
    vx = dir.dx * SUMMIT_NUDGE_SPEED
    vz = dir.dz * SUMMIT_NUDGE_SPEED
  }

  let quietSteps = 0
  let settled = false
  let steps = 0

  for (let step = 1; step <= MAX_PHYSICS_STEPS; step++) {
    steps = step
    const g = field.gradientAt(x, z)
    vx = DAMPING * vx - LEARNING_RATE * g.dx
    vz = DAMPING * vz - LEARNING_RATE * g.dz

    const speed = Math.hypot(vx, vz)
    if (speed > MAX_STEP_SPEED && speed > 0) {
      const scale = MAX_STEP_SPEED / speed
      vx *= scale
      vz *= scale
    }

    const next = clampToDomain(x + vx, z + vz, field.domainRadius)
    if (next.clamped) {
      vx *= 0.5
      vz *= 0.5
    }

    const stepDist = Math.hypot(next.x - x, next.z - z)
    x = next.x
    z = next.z

    path.push({
      x,
      y: field.visualHeightAt(x, z),
      z,
    })

    if (stepDist < SETTLE_EPSILON && Math.hypot(vx, vz) < SETTLE_EPSILON) {
      quietSteps += 1
      if (quietSteps >= SETTLE_CONSECUTIVE_STEPS) {
        settled = true
        break
      }
    } else {
      quietSteps = 0
    }
  }

  const endPoint = path[path.length - 1]
  return {
    start: startPoint,
    end: endPoint,
    path,
    settled,
    steps,
  }
}
