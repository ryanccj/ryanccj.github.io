import { MAX_SHADER_PEAKS } from '@/lib/home/topography'

export const TERRAIN_VERTEX_SHADER = /* glsl */ `
  precision highp float;

  uniform vec4 uPeaks[${MAX_SHADER_PEAKS}];
  uniform int uPeakCount;
  uniform float uTime;

  out vec3 vWorldPos;
  out vec3 vNormalDir;
  out float vElevation;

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

    // Subtle organic breathing modulation on upper ridges (negligible near valleys)
    float breath = sin(uTime * 0.65 + pos.x * 0.35 + pos.z * 0.25) * 0.012 * smoothstep(0.4, 3.0, elevation);
    pos.y = elevation + breath;

    vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPosition.xyz;
    vElevation = elevation;
    vNormalDir = normalize(vec3(-dhdx, 1.0, -dhdz));

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`

export const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uDomainRadius;
  uniform vec2 uHoverPos;
  uniform float uHoverActive;
  uniform vec3 uColorBase;
  uniform vec3 uColorSlope;
  uniform vec3 uColorContourMinor;
  uniform vec3 uColorContourMajor;
  uniform vec3 uColorPeakGlow;

  in vec3 vWorldPos;
  in vec3 vNormalDir;
  in float vElevation;

  out vec4 fragColor;

  float contourMask(float value, float interval, float lineWidthPx) {
    float scaled = value / interval;
    float f = abs(fract(scaled - 0.5) - 0.5);
    float df = max(fwidth(scaled), 1e-4);
    float distPx = f / df;
    return 1.0 - smoothstep(lineWidthPx * 0.45, lineWidthPx * 0.45 + 1.0, distPx);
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
    float minorLine = contourMask(vElevation, minorInterval, 1.05);
    float majorLine = contourMask(vElevation, majorInterval, 1.65);

    // Suppress flat zero-plane clutter while keeping crisp foothill rings
    float elevationPresence = smoothstep(0.05, 0.24, vElevation);
    minorLine *= elevationPresence;
    majorLine *= smoothstep(0.12, 0.35, vElevation);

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

    // Gentle sunlit pointer glow spot on hover
    float pointerSpot = uHoverActive * (1.0 - smoothstep(0.0, 0.55, hoverDist));
    color = mix(color, uColorPeakGlow, pointerSpot * 0.22);

    // Transparent edge blending into Warm Paper / One Dark background
    float fillAlpha = mix(0.74, 0.96, elevationPresence);
    float lineBoost = max(majorLine * 0.95, minorLine * 0.72);
    float alpha = clamp(max(fillAlpha, lineBoost), 0.0, 1.0) * edgeFade;

    fragColor = vec4(color, alpha);
  }
`
