import * as THREE from 'three'
import { GLYPH_ATLAS_COLS, GLYPH_ATLAS_ROWS, TERRAIN_GLYPH_CHARS } from '@/lib/home/glyphAtlas'
import {
  DEFAULT_CAMERA_ORBIT,
  clampCameraOrbit,
  computeParticleFollowOrbit,
  isPointerClick,
  selectVisiblePeakLabels,
} from '@/lib/home/interaction'
import { simulateParticleRoll } from '@/lib/home/physics'
import {
  createInitialRevealState,
  getRevealVisualState,
  requestTerrainReseed,
  settleTerrainReveal,
  stepTerrainReveal,
} from '@/lib/home/revealState'
import { getTerrainPalette, packPeakUniforms } from '@/lib/home/shaderUniforms'
import { MAX_SHADER_PEAKS, computeTerrainMaxHeightBound } from '@/lib/home/topography'
import type {
  CameraOrbitState,
  ParticleRollResult,
  TagPeak,
  TerrainField,
  TerrainPalette,
  TerrainRevealState,
  ThemeMode,
} from '@/lib/home/types'
import { TERRAIN_FRAGMENT_SHADER, TERRAIN_VERTEX_SHADER } from './terrainShaders'

export interface ProjectedPeakLabel {
  readonly tag: string
  readonly label: string
  readonly count: number
  readonly rank: number
  readonly x: number
  readonly y: number
  readonly visible: boolean
  readonly highlighted: boolean
  readonly active: boolean
}

export interface TerrainEngineOptions {
  readonly container: HTMLElement
  readonly field: TerrainField
  readonly theme: ThemeMode
  readonly reducedMotion?: boolean
  readonly initialActiveTags?: readonly string[]
  readonly onParticleSettled: (result: ParticleRollResult) => void
  readonly onLabelsProject: (labels: readonly ProjectedPeakLabel[]) => void
  readonly onContextLost: () => void
}

interface ActiveParticleAnimation {
  readonly roll: ParticleRollResult
  readonly startTimeMs: number
  readonly durationMs: number
  settledEmitted: boolean
}

function rgbToVector3(rgb: readonly [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(rgb[0], rgb[1], rgb[2])
}

function createSrgbColor(rgb: readonly [number, number, number]): THREE.Color {
  return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)
}

function createCirclePointTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const center = size / 2
  const radius = size / 2 - 2
  const gradient = ctx.createRadialGradient(center, center, radius * 0.78, center, center, radius)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')

  ctx.clearRect(0, 0, size, size)
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(center, center, radius, 0, Math.PI * 2)
  ctx.fill()

  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  return texture
}

function createGlyphAtlasTexture(maxAnisotropy: number): THREE.Texture {
  const createFallbackTexture = (): THREE.DataTexture => {
    const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat)
    fallback.needsUpdate = true
    return fallback
  }

  if (typeof document === 'undefined') {
    return createFallbackTexture()
  }

  const cellSize = 128
  const canvas = document.createElement('canvas')
  canvas.width = GLYPH_ATLAS_COLS * cellSize
  canvas.height = GLYPH_ATLAS_ROWS * cellSize

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return createFallbackTexture()
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#ffffff'
  ctx.font = '600 80px ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  for (let i = 0; i < TERRAIN_GLYPH_CHARS.length; i++) {
    const col = i % GLYPH_ATLAS_COLS
    const row = Math.floor(i / GLYPH_ATLAS_COLS)
    const cx = col * cellSize + cellSize / 2
    const cy = row * cellSize + cellSize / 2 + 2
    ctx.fillText(TERRAIN_GLYPH_CHARS[i], cx, cy)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.flipY = true
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.anisotropy = Math.max(1, Math.min(4, maxAnisotropy))
  texture.needsUpdate = true
  return texture
}

function isSameTerrainField(a: TerrainField, b: TerrainField): boolean {
  if (a === b) return true
  if (a.seed !== b.seed || a.peaks.length !== b.peaks.length) return false
  for (let i = 0; i < a.peaks.length; i++) {
    if (a.peaks[i].tag !== b.peaks[i].tag || a.peaks[i].count !== b.peaks[i].count) {
      return false
    }
  }
  return true
}

function createVec4PeakArray(peaks: readonly TagPeak[]): {
  vectors: THREE.Vector4[]
  count: number
} {
  const packed = packPeakUniforms(peaks, MAX_SHADER_PEAKS)
  const vectors: THREE.Vector4[] = []
  for (let i = 0; i < MAX_SHADER_PEAKS; i++) {
    const offset = i * 4
    vectors.push(
      new THREE.Vector4(
        packed.data[offset],
        packed.data[offset + 1],
        packed.data[offset + 2],
        packed.data[offset + 3]
      )
    )
  }
  return { vectors, count: packed.count }
}

export class TerrainEngine {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly terrainGeometry: THREE.PlaneGeometry
  private readonly glyphAtlasTexture: THREE.Texture
  private readonly terrainMaterial: THREE.ShaderMaterial
  private readonly terrainMesh: THREE.Mesh
  private readonly peakMarkerGeometry: THREE.BufferGeometry
  private readonly peakMarkerTexture: THREE.CanvasTexture | null
  private readonly peakMarkerMaterial: THREE.PointsMaterial
  private readonly peakMarkers: THREE.Points
  private readonly particleGeometry: THREE.SphereGeometry
  private readonly particleMaterial: THREE.MeshBasicMaterial
  private readonly particleMesh: THREE.Mesh
  private readonly particleHaloGeometry: THREE.RingGeometry
  private readonly particleHaloMaterial: THREE.MeshBasicMaterial
  private readonly particleHaloMesh: THREE.Mesh
  private readonly activePeakHaloGeometry: THREE.RingGeometry
  private readonly activePeakHaloMaterial: THREE.MeshBasicMaterial
  private readonly activePeakHaloGroup: THREE.Group

  private trailGeometry: THREE.BufferGeometry | null = null
  private trailMaterial: THREE.LineBasicMaterial | null = null
  private trailLine: THREE.Line | null = null

  private revealState: TerrainRevealState<TerrainField>
  private reducedMotion: boolean
  private maxTerrainY: number
  private activeTags = new Set<string>()
  private readonly onParticleSettled: (result: ParticleRollResult) => void
  private readonly onLabelsProject: (labels: readonly ProjectedPeakLabel[]) => void
  private readonly onContextLost: () => void

  private orbitCurrent: CameraOrbitState = { ...DEFAULT_CAMERA_ORBIT }
  private orbitTarget: CameraOrbitState = { ...DEFAULT_CAMERA_ORBIT }

  private targetPalette: TerrainPalette

  private hoverWorldPos: { x: number; z: number } | null = null
  private hoverActiveTarget = 0
  private hoverActiveCurrent = 0

  private activeParticle: ActiveParticleAnimation | null = null
  private userControllingCamera = false

  private readonly activePointers = new Map<number, { x: number; y: number }>()
  private primaryPointerId: number | null = null
  private pointerDownPos: { x: number; y: number } | null = null
  private pointerLastPos: { x: number; y: number } | null = null
  private pointerMode: 'orbit' | 'pan' = 'orbit'
  private pinchStartDist: number | null = null
  private pinchStartRadius = DEFAULT_CAMERA_ORBIT.radius

  private rafId: number | null = null
  private disposed = false
  private isTabVisible = true
  private isOnScreen = true
  private startPerfMs = performance.now()
  private lastFrameMs = performance.now()

  private readonly resizeObserver: ResizeObserver | null = null
  private readonly intersectionObserver: IntersectionObserver | null = null

  private readonly tempRaycaster = new THREE.Raycaster()
  private readonly tempNdc = new THREE.Vector2()
  private readonly tempVec3 = new THREE.Vector3()
  private readonly tempColorVec = new THREE.Vector3()
  private readonly tempColor = new THREE.Color()

  constructor(options: TerrainEngineOptions) {
    this.container = options.container
    this.reducedMotion = Boolean(options.reducedMotion)
    this.revealState = createInitialRevealState(options.field, {
      reducedMotion: this.reducedMotion,
    })
    this.maxTerrainY = computeTerrainMaxHeightBound(this.activeField)
    this.activeTags = new Set(options.initialActiveTags ?? [])
    this.onParticleSettled = options.onParticleSettled
    this.onLabelsProject = options.onLabelsProject
    this.onContextLost = options.onContextLost

    const initialPalette = getTerrainPalette(options.theme)
    this.targetPalette = initialPalette

    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.renderer.domElement.style.touchAction = 'none'
    this.renderer.domElement.setAttribute('aria-hidden', 'true')

    const rect = this.container.getBoundingClientRect()
    const width = Math.max(1, Math.floor(rect.width))
    const height = Math.max(1, Math.floor(rect.height))
    this.renderer.setSize(width, height, false)

    this.container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100)
    this.applyCameraFromOrbit(this.orbitCurrent)

    // Terrain mesh + procedural 64-cell alphabetic/cartographic glyph atlas
    const span = this.activeField.domainRadius * 2.15
    this.terrainGeometry = new THREE.PlaneGeometry(span, span, 192, 192)
    this.terrainGeometry.rotateX(-Math.PI / 2)

    this.glyphAtlasTexture = createGlyphAtlasTexture(this.renderer.capabilities.getMaxAnisotropy())

    const { vectors: peakVecs, count: peakCount } = createVec4PeakArray(this.activeField.peaks)

    this.terrainMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: TERRAIN_VERTEX_SHADER,
      fragmentShader: TERRAIN_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uPeaks: { value: peakVecs },
        uPeakCount: { value: peakCount },
        uTime: { value: 0 },
        uRevealProgress: { value: 0 },
        uGlyphAtlas: { value: this.glyphAtlasTexture },
        uDomainRadius: { value: this.activeField.domainRadius },
        uHoverPos: { value: new THREE.Vector2(0, 0) },
        uHoverActive: { value: 0 },
        uColorBase: { value: rgbToVector3(initialPalette.base) },
        uColorSlope: { value: rgbToVector3(initialPalette.slope) },
        uColorContourMinor: { value: rgbToVector3(initialPalette.contourMinor) },
        uColorContourMajor: { value: rgbToVector3(initialPalette.contourMajor) },
        uColorPeakGlow: { value: rgbToVector3(initialPalette.peakGlow) },
        uColorGlyphInk: { value: rgbToVector3(initialPalette.glyphInk) },
        uColorGlyphSubtle: { value: rgbToVector3(initialPalette.glyphSubtle) },
      },
    })

    this.terrainMesh = new THREE.Mesh(this.terrainGeometry, this.terrainMaterial)
    this.scene.add(this.terrainMesh)

    // Subtle summit anchor beacons (circular anti-aliased dots)
    this.peakMarkerGeometry = new THREE.BufferGeometry()
    this.updatePeakMarkerPositions()
    this.peakMarkerTexture = createCirclePointTexture()
    this.peakMarkerMaterial = new THREE.PointsMaterial({
      color: createSrgbColor(initialPalette.peakGlow),
      map: this.peakMarkerTexture ?? undefined,
      alphaTest: 0.01,
      size: 0.17,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
    this.peakMarkers = new THREE.Points(this.peakMarkerGeometry, this.peakMarkerMaterial)
    this.scene.add(this.peakMarkers)

    // Luminous descent particle orb + ground halo
    this.particleGeometry = new THREE.SphereGeometry(0.11, 20, 16)
    this.particleMaterial = new THREE.MeshBasicMaterial({
      color: createSrgbColor(initialPalette.particleCore),
      transparent: true,
      opacity: 0.96,
    })
    this.particleMesh = new THREE.Mesh(this.particleGeometry, this.particleMaterial)
    this.particleMesh.visible = false
    this.scene.add(this.particleMesh)

    this.particleHaloGeometry = new THREE.RingGeometry(0.16, 0.28, 32)
    this.particleHaloGeometry.rotateX(-Math.PI / 2)
    this.particleHaloMaterial = new THREE.MeshBasicMaterial({
      color: createSrgbColor(initialPalette.particleTrail),
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.particleHaloMesh = new THREE.Mesh(this.particleHaloGeometry, this.particleHaloMaterial)
    this.particleHaloMesh.visible = false
    this.scene.add(this.particleHaloMesh)

    // Luminous summit halo rings for tags belonging to the currently recommended post
    this.activePeakHaloGeometry = new THREE.RingGeometry(0.18, 0.34, 32)
    this.activePeakHaloGeometry.rotateX(-Math.PI / 2)
    this.activePeakHaloMaterial = new THREE.MeshBasicMaterial({
      color: createSrgbColor(initialPalette.particleCore),
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    this.activePeakHaloGroup = new THREE.Group()
    this.scene.add(this.activePeakHaloGroup)
    this.rebuildActivePeakHalos()
    this.syncRevealVisuals()

    this.bindEvents()

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize())
      this.resizeObserver.observe(this.container)
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0]
          this.isOnScreen = entry ? entry.isIntersecting : true
          this.syncAnimationLoop()
        },
        { threshold: 0.01 }
      )
      this.intersectionObserver.observe(this.container)
    }

    this.isTabVisible = document.visibilityState !== 'hidden'
    this.syncAnimationLoop()
  }

  private get activeField(): TerrainField {
    return this.revealState.activeField
  }

  private get targetField(): TerrainField {
    return this.revealState.phase === 'collapsing'
      ? this.revealState.pendingField
      : this.revealState.activeField
  }

  public setTheme(theme: ThemeMode): void {
    this.targetPalette = getTerrainPalette(theme)
  }

  public setReducedMotion(reducedMotion: boolean): void {
    this.reducedMotion = reducedMotion
    if (reducedMotion) {
      this.settleRevealImmediately()
      this.projectPeakLabels()
    }
  }

  public setActiveTags(tags: readonly string[]): void {
    this.activeTags = new Set(tags)
    this.rebuildActivePeakHalos()
    this.syncRevealVisuals()
    this.projectPeakLabels()
  }

  public updateField(nextField: TerrainField): void {
    const prevState = this.revealState
    const result = requestTerrainReseed(this.revealState, nextField, {
      reducedMotion: this.reducedMotion,
      isSameField: isSameTerrainField,
    })
    if (result.state === prevState && !result.didSwapField) {
      return
    }

    this.revealState = result.state
    this.clearParticleVisuals()
    if (result.didSwapField) {
      this.applyActiveFieldToScene()
    }
    this.syncRevealVisuals()
    this.projectPeakLabels()
  }

  public resetCamera(): void {
    this.orbitTarget = { ...DEFAULT_CAMERA_ORBIT }
  }

  public cancelParticle(): void {
    this.clearParticleVisuals()
  }

  public dropParticleAt(worldX: number, worldZ: number): void {
    this.settleRevealImmediately()
    const roll = simulateParticleRoll(this.activeField, worldX, worldZ)
    this.clearParticleVisuals()

    const totalPoints = roll.path.length
    const positions = new Float32Array(totalPoints * 3)
    for (let i = 0; i < totalPoints; i++) {
      const pt = roll.path[i]
      positions[i * 3] = pt.x
      positions[i * 3 + 1] = pt.y + 0.05
      positions[i * 3 + 2] = pt.z
    }

    this.trailGeometry = new THREE.BufferGeometry()
    this.trailGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.trailGeometry.setDrawRange(0, Math.min(2, totalPoints))

    this.trailMaterial = new THREE.LineBasicMaterial({
      color: this.particleHaloMaterial.color.clone(),
      transparent: true,
      opacity: 0.88,
    })

    this.trailLine = new THREE.Line(this.trailGeometry, this.trailMaterial)
    this.scene.add(this.trailLine)

    this.particleMesh.position.set(roll.start.x, roll.start.y + 0.11, roll.start.z)
    this.particleMesh.visible = true
    this.particleHaloMesh.position.set(roll.start.x, roll.start.y + 0.06, roll.start.z)
    this.particleHaloMesh.visible = true

    const durationMs = Math.min(3400, Math.max(1700, totalPoints * 30))
    this.userControllingCamera = false
    this.activeParticle = {
      roll,
      startTimeMs: performance.now(),
      durationMs,
      settledEmitted: false,
    }
    this.orbitTarget = computeParticleFollowOrbit(this.orbitTarget, roll.end, roll.start)
  }

  public dropParticleAtReticle(): void {
    this.dropParticleAt(this.orbitTarget.targetX, this.orbitTarget.targetZ)
  }

  public focusPeak(peak: TagPeak): void {
    this.dropParticleAt(peak.x, peak.z)
  }

  public handleStageKey(key: string): void {
    const k = key.toLowerCase()
    const orbitStep = 0.16
    const tiltStep = 0.09
    const zoomStep = 1.6

    if (k === 'arrowleft' || k === 'a') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        theta: this.orbitTarget.theta - orbitStep,
      })
    } else if (k === 'arrowright' || k === 'd') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        theta: this.orbitTarget.theta + orbitStep,
      })
    } else if (k === 'arrowup' || k === 'w') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        phi: this.orbitTarget.phi - tiltStep,
      })
    } else if (k === 'arrowdown' || k === 's') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        phi: this.orbitTarget.phi + tiltStep,
      })
    } else if (k === '+' || k === '=') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        radius: this.orbitTarget.radius - zoomStep,
      })
    } else if (k === '-' || k === '_') {
      this.userControllingCamera = true
      this.orbitTarget = clampCameraOrbit({
        ...this.orbitTarget,
        radius: this.orbitTarget.radius + zoomStep,
      })
    } else if (k === ' ' || k === 'enter') {
      this.dropParticleAtReticle()
    } else if (k === 'r') {
      this.userControllingCamera = true
      this.resetCamera()
    }
  }

  public dispose(contextAlreadyLost = false): void {
    if (this.disposed) return
    this.disposed = true

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    this.unbindEvents()
    this.resizeObserver?.disconnect()
    this.intersectionObserver?.disconnect()

    this.clearParticleVisuals()
    this.terrainGeometry.dispose()
    this.glyphAtlasTexture.dispose()
    this.terrainMaterial.dispose()
    this.peakMarkerGeometry.dispose()
    this.peakMarkerTexture?.dispose()
    this.peakMarkerMaterial.dispose()
    this.particleGeometry.dispose()
    this.particleMaterial.dispose()
    this.particleHaloGeometry.dispose()
    this.particleHaloMaterial.dispose()
    this.activePeakHaloGroup.clear()
    this.activePeakHaloGeometry.dispose()
    this.activePeakHaloMaterial.dispose()

    const canvas = this.renderer.domElement
    this.renderer.dispose()
    if (!contextAlreadyLost) {
      this.renderer.forceContextLoss()
    }
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas)
    }
  }

  private applyActiveFieldToScene(): void {
    const field = this.activeField
    this.maxTerrainY = computeTerrainMaxHeightBound(field)
    const { vectors, count } = createVec4PeakArray(field.peaks)
    this.terrainMaterial.uniforms.uPeaks.value = vectors
    this.terrainMaterial.uniforms.uPeakCount.value = count
    this.terrainMaterial.uniforms.uDomainRadius.value = field.domainRadius
    this.updatePeakMarkerPositions()
    this.rebuildActivePeakHalos()
  }

  private settleRevealImmediately(): void {
    const result = settleTerrainReveal(this.revealState)
    this.revealState = result.state
    if (result.didSwapField) {
      this.applyActiveFieldToScene()
    }
    this.syncRevealVisuals()
  }

  private syncRevealVisuals(): void {
    const visual = getRevealVisualState(this.revealState)
    this.terrainMaterial.uniforms.uRevealProgress.value = visual.progress
    this.peakMarkerMaterial.opacity = 0.85 * visual.labelOpacity
    this.peakMarkers.visible = visual.labelOpacity > 0.005
    this.activePeakHaloMaterial.opacity = 0.78 * visual.labelOpacity
    this.activePeakHaloGroup.visible = visual.labelOpacity > 0.005
    if (!visual.isSettled) {
      this.hoverWorldPos = null
      this.hoverActiveTarget = 0
      this.hoverActiveCurrent = 0
      this.terrainMaterial.uniforms.uHoverActive.value = 0
    }
  }

  private updatePeakMarkerPositions(): void {
    const field = this.activeField
    const count = field.peaks.length
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const p = field.peaks[i]
      positions[i * 3] = p.x
      positions[i * 3 + 1] = field.visualHeightAt(p.x, p.z) + 0.08
      positions[i * 3 + 2] = p.z
    }
    this.peakMarkerGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.peakMarkerGeometry.computeBoundingSphere()
  }

  private rebuildActivePeakHalos(): void {
    this.activePeakHaloGroup.clear()
    if (this.activeTags.size === 0) return

    const field = this.activeField
    for (const peak of field.peaks) {
      if (!this.activeTags.has(peak.tag)) continue
      const halo = new THREE.Mesh(this.activePeakHaloGeometry, this.activePeakHaloMaterial)
      const peakY = field.visualHeightAt(peak.x, peak.z)
      halo.position.set(peak.x, peakY + 0.09, peak.z)
      this.activePeakHaloGroup.add(halo)
    }
  }

  private clearParticleVisuals(): void {
    this.activeParticle = null
    this.particleMesh.visible = false
    this.particleHaloMesh.visible = false
    if (this.trailLine) {
      this.scene.remove(this.trailLine)
      this.trailLine = null
    }
    if (this.trailGeometry) {
      this.trailGeometry.dispose()
      this.trailGeometry = null
    }
    if (this.trailMaterial) {
      this.trailMaterial.dispose()
      this.trailMaterial = null
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement
    dom.addEventListener('pointerdown', this.onPointerDown)
    dom.addEventListener('pointermove', this.onPointerMove)
    dom.addEventListener('pointerup', this.onPointerUp)
    dom.addEventListener('pointercancel', this.onPointerCancel)
    dom.addEventListener('pointerleave', this.onPointerLeave)
    dom.addEventListener('wheel', this.onWheel, { passive: false })
    dom.addEventListener('contextmenu', this.onContextMenu)
    dom.addEventListener('webglcontextlost', this.handleWebGLContextLost, false)
    document.addEventListener('visibilitychange', this.onVisibilityChange)
  }

  private unbindEvents(): void {
    const dom = this.renderer.domElement
    dom.removeEventListener('pointerdown', this.onPointerDown)
    dom.removeEventListener('pointermove', this.onPointerMove)
    dom.removeEventListener('pointerup', this.onPointerUp)
    dom.removeEventListener('pointercancel', this.onPointerCancel)
    dom.removeEventListener('pointerleave', this.onPointerLeave)
    dom.removeEventListener('wheel', this.onWheel)
    dom.removeEventListener('contextmenu', this.onContextMenu)
    dom.removeEventListener('webglcontextlost', this.handleWebGLContextLost, false)
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
  }

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
  }

  private readonly handleWebGLContextLost = (event: Event): void => {
    event.preventDefault()
    this.dispose(true)
    this.onContextLost()
  }

  private readonly onVisibilityChange = (): void => {
    this.isTabVisible = document.visibilityState !== 'hidden'
    this.syncAnimationLoop()
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    const dom = this.renderer.domElement
    dom.setPointerCapture?.(event.pointerId)
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (this.activePointers.size === 1) {
      this.primaryPointerId = event.pointerId
      this.pointerDownPos = { x: event.clientX, y: event.clientY }
      this.pointerLastPos = { x: event.clientX, y: event.clientY }
      this.pointerMode = event.button === 2 || event.shiftKey ? 'pan' : 'orbit'
      this.pinchStartDist = null
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values())
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      this.pinchStartRadius = this.orbitTarget.radius
      this.pointerDownPos = null
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.activePointers.has(event.pointerId)) {
      this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }

    // Two-finger pinch zoom
    if (this.activePointers.size === 2 && this.pinchStartDist !== null) {
      this.userControllingCamera = true
      const pts = Array.from(this.activePointers.values())
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      if (currentDist > 1) {
        const scale = this.pinchStartDist / currentDist
        this.orbitTarget = clampCameraOrbit({
          ...this.orbitTarget,
          radius: this.pinchStartRadius * scale,
        })
      }
      return
    }

    if (event.pointerId === this.primaryPointerId && this.pointerLastPos) {
      const dx = event.clientX - this.pointerLastPos.x
      const dy = event.clientY - this.pointerLastPos.y
      this.pointerLastPos = { x: event.clientX, y: event.clientY }
      if (Math.hypot(dx, dy) > 1.5) {
        this.userControllingCamera = true
      }

      if (this.pointerMode === 'orbit') {
        this.orbitTarget = clampCameraOrbit({
          ...this.orbitTarget,
          theta: this.orbitTarget.theta - dx * 0.0055,
          phi: this.orbitTarget.phi - dy * 0.0048,
        })
      } else {
        const panSpeed = this.orbitTarget.radius * 0.0014
        const cosT = Math.cos(this.orbitTarget.theta)
        const sinT = Math.sin(this.orbitTarget.theta)
        this.orbitTarget = clampCameraOrbit({
          ...this.orbitTarget,
          targetX: this.orbitTarget.targetX - (dx * cosT + dy * sinT) * panSpeed,
          targetZ: this.orbitTarget.targetZ - (-dx * sinT + dy * cosT) * panSpeed,
        })
      }
      return
    }

    // Idle hover raycast for shader contour illumination & foothill label LOD (suppressed while transitioning)
    if (!getRevealVisualState(this.revealState).isSettled) {
      this.hoverWorldPos = null
      this.hoverActiveTarget = 0
      return
    }

    const hit = this.raycastTerrain(event.clientX, event.clientY)
    if (hit) {
      this.hoverWorldPos = { x: hit.x, z: hit.z }
      this.terrainMaterial.uniforms.uHoverPos.value.set(hit.x, hit.z)
      this.hoverActiveTarget = 1
    } else {
      this.hoverWorldPos = null
      this.hoverActiveTarget = 0
    }
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    const dom = this.renderer.domElement
    if (dom.hasPointerCapture?.(event.pointerId)) {
      dom.releasePointerCapture(event.pointerId)
    }

    const wasPrimary = event.pointerId === this.primaryPointerId
    const downPos = this.pointerDownPos
    this.activePointers.delete(event.pointerId)

    if (wasPrimary) {
      this.primaryPointerId = null
      this.pointerDownPos = null
      this.pointerLastPos = null

      if (
        downPos &&
        event.button === 0 &&
        isPointerClick(downPos.x, downPos.y, event.clientX, event.clientY)
      ) {
        const target = this.targetField
        const targetMaxY =
          target === this.activeField ? this.maxTerrainY : computeTerrainMaxHeightBound(target)
        const hit = this.raycastTerrain(event.clientX, event.clientY, target, targetMaxY)
        if (hit) {
          this.dropParticleAt(hit.x, hit.z)
        }
      }
    }

    if (this.activePointers.size === 1) {
      // Smoothly re-anchor single remaining finger after pinch release to prevent orbit snap
      const [remainingId, remainingPos] = this.activePointers.entries().next().value as [
        number,
        { x: number; y: number },
      ]
      this.primaryPointerId = remainingId
      this.pointerLastPos = { ...remainingPos }
      this.pointerDownPos = null
      this.pinchStartDist = null
    } else if (this.activePointers.size < 2) {
      this.pinchStartDist = null
    }
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId)
    if (this.activePointers.size === 1) {
      const [remainingId, remainingPos] = this.activePointers.entries().next().value as [
        number,
        { x: number; y: number },
      ]
      this.primaryPointerId = remainingId
      this.pointerLastPos = { ...remainingPos }
      this.pointerDownPos = null
      this.pinchStartDist = null
    } else {
      if (event.pointerId === this.primaryPointerId) {
        this.primaryPointerId = null
        this.pointerDownPos = null
        this.pointerLastPos = null
      }
      if (this.activePointers.size < 2) {
        this.pinchStartDist = null
      }
    }
  }

  private readonly onPointerLeave = (): void => {
    this.hoverWorldPos = null
    this.hoverActiveTarget = 0
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    this.userControllingCamera = true
    const delta = Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY), 90) * 0.018
    this.orbitTarget = clampCameraOrbit({
      ...this.orbitTarget,
      radius: this.orbitTarget.radius + delta,
    })
  }

  private handleResize(): void {
    if (this.disposed) return
    const rect = this.container.getBoundingClientRect()
    const width = Math.max(1, Math.floor(rect.width))
    const height = Math.max(1, Math.floor(rect.height))
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.projectPeakLabels()
  }

  private raycastTerrain(
    clientX: number,
    clientY: number,
    field: TerrainField = this.activeField,
    maxTerrainY: number = this.maxTerrainY
  ): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null

    this.tempNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    this.tempRaycaster.setFromCamera(this.tempNdc, this.camera)
    const { origin, direction } = this.tempRaycaster.ray

    if (Math.abs(direction.y) < 1e-5) return null

    // Find ray parameter span crossing the height volume y in [-0.1, maxTerrainY]
    const tTop = (maxTerrainY - origin.y) / direction.y
    const tBottom = (-0.1 - origin.y) / direction.y
    const tStart = Math.max(0.1, Math.min(tTop, tBottom))
    const tEnd = Math.max(tTop, tBottom)
    if (tEnd <= tStart) return null

    const steps = 36
    let prevT = tStart
    let prevDiff =
      origin.y +
      direction.y * prevT -
      field.visualHeightAt(origin.x + direction.x * prevT, origin.z + direction.z * prevT)

    for (let i = 1; i <= steps; i++) {
      const currT = tStart + ((tEnd - tStart) * i) / steps
      const wx = origin.x + direction.x * currT
      const wy = origin.y + direction.y * currT
      const wz = origin.z + direction.z * currT
      const diff = wy - field.visualHeightAt(wx, wz)

      if (prevDiff >= 0 && diff <= 0) {
        let lo = prevT
        let hi = currT
        for (let b = 0; b < 7; b++) {
          const mid = 0.5 * (lo + hi)
          const mx = origin.x + direction.x * mid
          const my = origin.y + direction.y * mid
          const mz = origin.z + direction.z * mid
          if (my - field.visualHeightAt(mx, mz) > 0) {
            lo = mid
          } else {
            hi = mid
          }
        }
        const hitT = 0.5 * (lo + hi)
        const hitX = origin.x + direction.x * hitT
        const hitZ = origin.z + direction.z * hitT
        if (Math.hypot(hitX, hitZ) <= field.domainRadius * 1.02) {
          return { x: hitX, z: hitZ }
        }
        return null
      }

      prevT = currT
      prevDiff = diff
    }

    return null
  }

  private applyCameraFromOrbit(orbit: CameraOrbitState): void {
    // On narrow portrait screens (aspect < 1.1), pull camera distance back gently so the range fits cleanly
    const aspectScale =
      this.camera.aspect < 1.1 ? Math.min(1.55, 1.1 / Math.max(0.42, this.camera.aspect)) : 1
    const effectiveRadius = orbit.radius * aspectScale
    const sinPhi = Math.sin(orbit.phi)
    const x = orbit.targetX + effectiveRadius * sinPhi * Math.sin(orbit.theta)
    const y = effectiveRadius * Math.cos(orbit.phi)
    const z = orbit.targetZ + effectiveRadius * sinPhi * Math.cos(orbit.theta)
    this.camera.position.set(x, y, z)
    this.camera.lookAt(orbit.targetX, 0.9, orbit.targetZ)
  }

  private lerpPaletteUniforms(alpha: number): void {
    const uniforms = this.terrainMaterial.uniforms
    const lerpVec = (u: THREE.Vector3, target: readonly [number, number, number]) => {
      this.tempColorVec.set(target[0], target[1], target[2])
      u.lerp(this.tempColorVec, alpha)
    }

    lerpVec(uniforms.uColorBase.value, this.targetPalette.base)
    lerpVec(uniforms.uColorSlope.value, this.targetPalette.slope)
    lerpVec(uniforms.uColorContourMinor.value, this.targetPalette.contourMinor)
    lerpVec(uniforms.uColorContourMajor.value, this.targetPalette.contourMajor)
    lerpVec(uniforms.uColorPeakGlow.value, this.targetPalette.peakGlow)
    lerpVec(uniforms.uColorGlyphInk.value, this.targetPalette.glyphInk)
    lerpVec(uniforms.uColorGlyphSubtle.value, this.targetPalette.glyphSubtle)

    this.peakMarkerMaterial.color.setRGB(
      uniforms.uColorPeakGlow.value.x,
      uniforms.uColorPeakGlow.value.y,
      uniforms.uColorPeakGlow.value.z,
      THREE.SRGBColorSpace
    )

    this.tempColor.setRGB(
      this.targetPalette.particleCore[0],
      this.targetPalette.particleCore[1],
      this.targetPalette.particleCore[2],
      THREE.SRGBColorSpace
    )
    this.particleMaterial.color.lerp(this.tempColor, alpha)
    this.activePeakHaloMaterial.color.lerp(this.tempColor, alpha)

    this.tempColor.setRGB(
      this.targetPalette.particleTrail[0],
      this.targetPalette.particleTrail[1],
      this.targetPalette.particleTrail[2],
      THREE.SRGBColorSpace
    )
    this.particleHaloMaterial.color.lerp(this.tempColor, alpha)
    if (this.trailMaterial) {
      this.trailMaterial.color.lerp(this.tempColor, alpha)
    }
  }

  private updateParticleAnimation(nowMs: number, dtSec: number): void {
    const anim = this.activeParticle
    if (!anim) return

    const elapsed = nowMs - anim.startTimeMs
    const rawT = Math.min(1, Math.max(0, elapsed / anim.durationMs))
    // Gentle rolling curve: responsive start, unhurried glide, soft settle into basin
    const smoothInOut = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2
    const easedT = 0.25 * rawT + 0.75 * smoothInOut

    const path = anim.roll.path
    const maxIndex = Math.max(0, path.length - 1)
    const exactIndex = easedT * maxIndex
    const i0 = Math.min(maxIndex, Math.floor(exactIndex))
    const i1 = Math.min(maxIndex, i0 + 1)
    const frac = exactIndex - i0

    const p0 = path[i0]
    const p1 = path[i1]
    const px = p0.x + (p1.x - p0.x) * frac
    const py = p0.y + (p1.y - p0.y) * frac
    const pz = p0.z + (p1.z - p0.z) * frac

    this.particleMesh.position.set(px, py + 0.11, pz)
    this.particleHaloMesh.position.set(px, py + 0.055, pz)
    const pulse = 1 + Math.sin(nowMs * 0.006) * 0.14
    this.particleHaloMesh.scale.setScalar(pulse)

    if (!this.userControllingCamera && rawT < 1) {
      const follow = computeParticleFollowOrbit(this.orbitTarget, { x: px, z: pz }, anim.roll.start)
      const followAlpha = 1 - Math.exp(-2.6 * dtSec)
      this.orbitTarget = {
        theta: this.orbitTarget.theta + (follow.theta - this.orbitTarget.theta) * followAlpha,
        phi: this.orbitTarget.phi + (follow.phi - this.orbitTarget.phi) * followAlpha,
        radius: this.orbitTarget.radius + (follow.radius - this.orbitTarget.radius) * followAlpha,
        targetX:
          this.orbitTarget.targetX + (follow.targetX - this.orbitTarget.targetX) * followAlpha,
        targetZ:
          this.orbitTarget.targetZ + (follow.targetZ - this.orbitTarget.targetZ) * followAlpha,
      }
    }

    if (this.trailGeometry) {
      this.trailGeometry.setDrawRange(0, Math.min(path.length, i1 + 1))
    }

    if (rawT >= 1 && !anim.settledEmitted) {
      anim.settledEmitted = true
      this.onParticleSettled(anim.roll)
    }
  }

  private projectPeakLabels(): void {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (width <= 0 || height <= 0) return

    const field = this.activeField
    const visual = getRevealVisualState(this.revealState)

    const visiblePeaks = selectVisiblePeakLabels(field.peaks, {
      zoomRadius: this.orbitCurrent.radius,
      hoverWorldPos: visual.isSettled ? this.hoverWorldPos : null,
      activeTags: this.activeTags,
    })
    const visibleSet = new Set(visiblePeaks.map((p) => p.tag))

    const projected: ProjectedPeakLabel[] = field.peaks.map((peak) => {
      const peakY = field.visualHeightAt(peak.x, peak.z) + 0.24
      this.tempVec3.set(peak.x, peakY, peak.z).project(this.camera)

      const inFront = this.tempVec3.z >= -1 && this.tempVec3.z <= 1
      const screenX = (this.tempVec3.x * 0.5 + 0.5) * width
      const screenY = (-this.tempVec3.y * 0.5 + 0.5) * height
      const inBounds =
        inFront && screenX >= 24 && screenX <= width - 24 && screenY >= 18 && screenY <= height - 24

      const highlighted =
        visual.isSettled &&
        this.hoverWorldPos !== null &&
        Math.hypot(peak.x - this.hoverWorldPos.x, peak.z - this.hoverWorldPos.z) <= 2.2
      const active = this.activeTags.has(peak.tag)

      return {
        tag: peak.tag,
        label: peak.label,
        count: peak.count,
        rank: peak.rank,
        x: screenX,
        y: screenY,
        visible: visual.labelsInteractive && inBounds && visibleSet.has(peak.tag),
        highlighted,
        active,
      }
    })

    this.onLabelsProject(projected)
  }

  private syncAnimationLoop(): void {
    const shouldRun = !this.disposed && this.isTabVisible && this.isOnScreen
    if (shouldRun && this.rafId === null) {
      this.lastFrameMs = performance.now()
      this.rafId = requestAnimationFrame(this.tick)
    } else if (!shouldRun && this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private readonly tick = (nowMs: number): void => {
    if (this.disposed) return

    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000))
    this.lastFrameMs = nowMs

    const smooth = 1 - Math.exp(-8.5 * dtSec)
    this.orbitCurrent = {
      theta: this.orbitCurrent.theta + (this.orbitTarget.theta - this.orbitCurrent.theta) * smooth,
      phi: this.orbitCurrent.phi + (this.orbitTarget.phi - this.orbitCurrent.phi) * smooth,
      radius:
        this.orbitCurrent.radius + (this.orbitTarget.radius - this.orbitCurrent.radius) * smooth,
      targetX:
        this.orbitCurrent.targetX + (this.orbitTarget.targetX - this.orbitCurrent.targetX) * smooth,
      targetZ:
        this.orbitCurrent.targetZ + (this.orbitTarget.targetZ - this.orbitCurrent.targetZ) * smooth,
    }
    this.applyCameraFromOrbit(this.orbitCurrent)

    const stepResult = stepTerrainReveal(this.revealState, dtSec, {
      reducedMotion: this.reducedMotion,
    })
    this.revealState = stepResult.state
    if (stepResult.didSwapField) {
      this.applyActiveFieldToScene()
    }
    this.syncRevealVisuals()

    this.hoverActiveCurrent += (this.hoverActiveTarget - this.hoverActiveCurrent) * smooth
    this.terrainMaterial.uniforms.uHoverActive.value = this.hoverActiveCurrent
    this.terrainMaterial.uniforms.uTime.value = (nowMs - this.startPerfMs) / 1000

    this.lerpPaletteUniforms(1 - Math.exp(-10 * dtSec))
    this.updateParticleAnimation(nowMs, dtSec)

    if (this.activePeakHaloGroup.children.length > 0) {
      const pulse = 1 + Math.sin(nowMs * 0.005) * 0.16
      for (const child of this.activePeakHaloGroup.children) {
        child.scale.setScalar(pulse)
      }
    }

    this.renderer.render(this.scene, this.camera)
    this.projectPeakLabels()

    if (!this.disposed && this.isTabVisible && this.isOnScreen) {
      this.rafId = requestAnimationFrame(this.tick)
    } else {
      this.rafId = null
    }
  }
}

export function createTerrainEngine(options: TerrainEngineOptions): TerrainEngine {
  return new TerrainEngine(options)
}
