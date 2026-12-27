import { MAX_SHADER_PEAKS } from '@/lib/home/topography'

export const TERRAIN_VERTEX_SHADER = /* glsl */ `
  precision highp float;

  uniform vec4 uPeaks[${MAX_SHADER_PEAKS}];
  uniform int uPeakCount;
  uniform float uTime;
  uniform float uRevealProgress;
  uniform float uDomainRadius;

  out vec3 vWorldPos;
  out vec3 vNormalDir;
  out float vElevation;
  out float vLocalT;

  void main() {
    vec3 pos = position;
    float elevation = 0.0;
    float dhdx = 0.0;
    float dhdz = 0.0;

    for (int i = 0; i < ${MAX_SHADER_PEAKS}; i++) {
      if (i >= uPeakCount) break;
      vec4 peak = uPeaks[i];
      float dx = pos.x - peak.x;
      float dz = pos.z - peak.y;
      float sigma = max(peak.w, 0.001);
      float sigmaSq = sigma * sigma;
      float g = peak.z * exp(-(dx * dx + dz * dz) / (2.0 * sigmaSq));
      elevation += g;
      float factor = -g / sigmaSq;
      dhdx += factor * dx;
      dhdz += factor * dz;
    }

    // Direction-independent radial wave-staggered reveal (center-out rise, outer-in collapse)
    float radialNorm = clamp(length(pos.xz) / max(uDomainRadius, 0.001), 0.0, 1.0);
    float stagger = 0.22;
    float localT = clamp((uRevealProgress - radialNorm * stagger) / (1.0 - stagger), 0.0, 1.0);
    float invT = 1.0 - localT;
    float heightScale = 1.0 - invT * invT * invT;

    float currentElevation = elevation * heightScale;

    // Subtle organic breathing modulation on settled upper ridges (identically 0 when flat)
    float breathWeight = smoothstep(0.65, 1.0, localT);
    float breath = sin(uTime * 0.65 + pos.x * 0.35 + pos.z * 0.25) * 0.012 * smoothstep(0.4, 3.0, currentElevation) * breathWeight;
    pos.y = currentElevation + breath;

    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    vElevation = currentElevation;
    vLocalT = localT;
    vNormalDir = normalize(vec3(-dhdx * heightScale, 1.0, -dhdz * heightScale));

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`

export const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uDomainRadius;
  uniform vec4 uPeaks[${MAX_SHADER_PEAKS}];
  uniform int uPeakCount;
  uniform float uTime;
  uniform float uRevealProgress;
  uniform sampler2D uGlyphAtlas;
  uniform vec2 uHoverPos;
  uniform float uHoverActive;
  uniform vec3 uColorBase;
  uniform vec3 uColorSlope;
  uniform vec3 uColorContourMinor;
  uniform vec3 uColorContourMajor;
  uniform vec3 uColorPeakGlow;
  uniform vec3 uColorGlyphInk;
  uniform vec3 uColorGlyphSubtle;

  in vec3 vWorldPos;
  in vec3 vNormalDir;
  in float vElevation;
  in float vLocalT;

  out vec4 fragColor;

  float contourMask(float value, float interval, float lineWidthPx) {
    float scaled = value / interval;
    float f = abs(fract(scaled - 0.5) - 0.5);
    float df = max(fwidth(scaled), 1e-4);
    float distPx = f / df;
    return 1.0 - smoothstep(lineWidthPx * 0.45, lineWidthPx * 0.45 + 1.0, distPx);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    float radialDist = length(vWorldPos.xz);
    float edgeFade = 1.0 - smoothstep(uDomainRadius * 0.68, uDomainRadius * 1.02, radialDist);
    if (edgeFade <= 0.002) {
      discard;
    }

    // Editorial cartographic hillshading from upper-left sun
    vec3 normal = normalize(vNormalDir);
    vec3 sunDir = normalize(vec3(-0.48, 0.76, 0.44));
    float ndotl = clamp(dot(normal, sunDir), 0.0, 1.0);
    float slopeFactor = clamp(1.0 - normal.y, 0.0, 1.0);

    vec3 surfaceColor = mix(uColorBase, uColorSlope, slopeFactor * 0.85 + (1.0 - ndotl) * 0.28);

    // Warm summit highlight echoing the site's SunIndicator motif
    float summitLift = smoothstep(1.25, 3.55, vElevation);
    surfaceColor = mix(surfaceColor, uColorPeakGlow, summitLift * 0.14);

    // Anti-aliased topographic contours via native GLSL3 fwidth()
    float minorInterval = 0.22;
    float majorInterval = 0.88;
    float rawMinorLine = contourMask(vElevation, minorInterval, 1.05);
    float rawMajorLine = contourMask(vElevation, majorInterval, 1.65);

    // Suppress flat zero-plane clutter while keeping crisp foothill rings
    float elevationPresence = smoothstep(0.05, 0.24, vElevation);
    float majorPresence = smoothstep(0.12, 0.35, vElevation);
    float contourReveal = smoothstep(0.46, 0.90, vLocalT);

    float minorLine = rawMinorLine * elevationPresence * contourReveal;
    float majorLine = rawMajorLine * majorPresence * contourReveal;

    // Subtle pointer illumination ring along nearby contours
    float hoverDist = length(vWorldPos.xz - uHoverPos);
    float hoverHalo = uHoverActive * (1.0 - smoothstep(0.15, 2.35, hoverDist));

    vec3 minorTint = mix(uColorContourMinor, uColorPeakGlow, hoverHalo * 0.45 + summitLift * 0.2);
    vec3 majorTint = mix(uColorContourMajor, uColorPeakGlow, hoverHalo * 0.65 + summitLift * 0.38);

    // Delicate cartographic coordinate grid in valleys
    vec2 gridCoord = vWorldPos.xz * 0.5;
    vec2 gridF = abs(fract(gridCoord - 0.5) - 0.5);
    vec2 gridDf = max(fwidth(gridCoord), vec2(1e-4));
    vec2 gridLine = 1.0 - smoothstep(0.4, 1.3, gridF / gridDf);
    float valleyGrid = max(gridLine.x, gridLine.y) * (1.0 - smoothstep(0.05, 0.7, vElevation)) * 0.14;

    vec3 color = surfaceColor;
    color = mix(color, uColorContourMinor, valleyGrid);
    color = mix(color, minorTint, minorLine * (0.48 + hoverHalo * 0.25));
    color = mix(color, majorTint, majorLine * (0.82 + hoverHalo * 0.15));

    // Surface alphabetic & cartographic glyph reveal condensing into contour lines
    float glyphAlphaBoost = 0.0;
    if (uRevealProgress < 0.999) {
      const float glyphScale = 2.65;
      vec2 glyphGrid = vWorldPos.xz * glyphScale;
      vec2 cellId = floor(glyphGrid);
      vec2 cellUv = fract(glyphGrid);

      // Evaluate elevation & slope at exact cell center so every glyph is 100% intact across steep slopes
      vec2 cellCenterXZ = (cellId + 0.5) / glyphScale;
      float cellElev = 0.0;
      float cellDhdx = 0.0;
      float cellDhdz = 0.0;
      for (int i = 0; i < ${MAX_SHADER_PEAKS}; i++) {
        if (i >= uPeakCount) break;
        vec4 peak = uPeaks[i];
        float dx = cellCenterXZ.x - peak.x;
        float dz = cellCenterXZ.y - peak.y;
        float sigma = max(peak.w, 0.001);
        float sigmaSq = sigma * sigma;
        float g = peak.z * exp(-(dx * dx + dz * dz) / (2.0 * sigmaSq));
        cellElev += g;
        float factor = -g / sigmaSq;
        cellDhdx += factor * dx;
        cellDhdz += factor * dz;
      }
      float cellSlope = clamp(1.0 - inversesqrt(cellDhdx * cellDhdx + cellDhdz * cellDhdz + 1.0), 0.0, 1.0);

      // Map cell-constant elevation + slope + decaying scramble noise to 64-cell density ramp
      float cellHash = hash21(cellId);
      float elevNorm = clamp(cellElev / 3.4, 0.0, 1.0);
      float timeBucket = floor(uTime * 7.0 + cellHash * 17.0);
      float cellRadialNorm = clamp(length(cellCenterXZ) / max(uDomainRadius, 0.001), 0.0, 1.0);
      float cellLocalT = clamp((uRevealProgress - cellRadialNorm * 0.22) / 0.78, 0.0, 1.0);
      float scrambleDecay = 1.0 - smoothstep(0.15, 0.78, cellLocalT);
      float scramble = (hash21(cellId + vec2(timeBucket, timeBucket * 0.37)) - 0.5) * 0.36 * scrambleDecay;
      float jitter = (cellHash - 0.5) * 0.14;
      float density = clamp(elevNorm * 0.76 + cellSlope * 0.24 + scramble + jitter, 0.0, 0.999);

      float glyphIdx = floor(density * 64.0);
      float col = mod(glyphIdx, 8.0);
      float row = floor(glyphIdx / 8.0);

      // Upright cell UV & flipY-consistent atlas row (row 0 = sparse top -> WebGL v row 7)
      const float cellInset = 0.06;
      const float cellSpan = 1.0 - 2.0 * cellInset;
      vec2 paddedUv = vec2(cellInset) + cellSpan * vec2(cellUv.x, 1.0 - cellUv.y);
      float atlasRow = 7.0 - row;
      vec2 atlasUv = (vec2(col, atlasRow) + paddedUv) / 8.0;

      // Continuous derivatives prevent mipmap cell-seam stippling across fract() boundaries
      vec2 gradScale = vec2(cellSpan / 8.0, -cellSpan / 8.0);
      vec2 dGdx = dFdx(glyphGrid) * gradScale;
      vec2 dGdy = dFdy(glyphGrid) * gradScale;
      float glyphMask = textureGrad(uGlyphAtlas, atlasUv, dGdx, dGdy).a;

      float cellEdgeGuard =
        step(0.04, cellUv.x) *
        step(cellUv.x, 0.96) *
        step(0.04, cellUv.y) *
        step(cellUv.y, 0.96);
      glyphMask *= cellEdgeGuard;

      // Open-slope glyphs dissolve earlier; contour-hugging glyphs linger with sand-gold glint
      float contourHug = clamp(
        max(
          contourMask(vElevation, majorInterval, 4.4) * majorPresence,
          contourMask(vElevation, minorInterval, 3.0) * elevationPresence * 0.8
        ),
        0.0,
        1.0
      );
      float fieldPresence = mix(0.32, 1.0, smoothstep(0.06, 1.25, cellElev));
      float openFade = (1.0 - smoothstep(0.46, 0.74, vLocalT)) * fieldPresence;
      float contourFade = (1.0 - smoothstep(0.68, 0.96, vLocalT)) * contourHug;
      float glyphPresence = max(openFade, contourFade);

      float glintWindow = smoothstep(0.42, 0.66, vLocalT) * (1.0 - smoothstep(0.84, 0.98, vLocalT));
      float glintStrength = contourHug * glintWindow;

      vec3 glyphColor = mix(uColorGlyphSubtle, uColorGlyphInk, clamp(elevNorm * 0.82 + 0.18, 0.0, 1.0));
      glyphColor = mix(glyphColor, uColorPeakGlow, glintStrength * 0.85);

      float glyphStrength = glyphMask * glyphPresence * (0.86 + glintStrength * 0.14);
      color = mix(color, glyphColor, clamp(glyphStrength, 0.0, 0.95));
      glyphAlphaBoost = glyphStrength * 0.92;
    }

    // Gentle sunlit pointer glow spot on hover
    float pointerSpot = uHoverActive * (1.0 - smoothstep(0.0, 0.55, hoverDist));
    color = mix(color, uColorPeakGlow, pointerSpot * 0.22);

    // Transparent edge blending into Warm Paper / One Dark background
    float fillAlpha = mix(0.74, 0.96, elevationPresence);
    float lineBoost = max(majorLine * 0.95, minorLine * 0.72);
    float alpha = clamp(max(max(fillAlpha, lineBoost), glyphAlphaBoost), 0.0, 1.0) * edgeFade;

    fragColor = vec4(color, alpha);
  }
`
