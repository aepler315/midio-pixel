// Area-average the centre of a world-space material cell over a fragment's
// footprint. A fully resolved cell holds its sampled pigment. Its moving edge
// transfers coverage continuously to the next sample. Once a footprint spans
// a cell the offset is zero, so grazing views keep ordinary texture filtering.
// Two transitions in metres, independent of display resolution. Keep more
// than two native samples on close rock and bark and taper to one in the
// high country. The physical grids themselves stay on powers of two.
export const SURFACE_DETAIL = Object.freeze({ near: 320, far: 5600, nearPixels: 2.6, farPixels: 1.2 });
export const TERRAIN_SURFACE_PIXELS_GLSL = /* glsl */`
  vec2 terrainCellOffset(vec2 p, vec2 footprint, float cellM) {
    vec2 f = fract(p / cellM);
    vec2 width = clamp(footprint / cellM, vec2(.0001), vec2(1.));
    vec2 left = max(.5 - f / width, vec2(0.));
    vec2 right = max(.5 - (1. - f) / width, vec2(0.));
    return (.5 - f - left + right) * cellM;
  }

  vec2 terrainPixelOffset(vec2 p, vec2 dx, vec2 dy, float rasterScale, float distanceM) {
    vec2 footprint = abs(dx) + abs(dy);
    // World metres per native pixel. Blend between two fixed physical grids
    // so a pan or change in perspective never drags a grid through the land.
    float area = abs(dx.x * dy.y - dx.y * dy.x);
    float span = mix(${SURFACE_DETAIL.nearPixels}, ${SURFACE_DETAIL.farPixels},
      smoothstep(${SURFACE_DETAIL.near}., ${SURFACE_DETAIL.far}., distanceM));
    float lod = clamp(log2(max(1., span * rasterScale * sqrt(area))), 0., 6.);
    float cellM = exp2(floor(lod));
    return mix(terrainCellOffset(p, footprint, cellM),
      terrainCellOffset(p, footprint, 2. * cellM), smoothstep(0., 1., fract(lod)));
  }
`;

// Keep the song's hue. Compress value into pigment steps with a tiny,
// time-independent 2x2 ordered threshold on broad slopes. A short ramp at
// each step carries moving light without popping. Distant light gets more
// levels and less ink to preserve the separation between hazy ridges.
export const TERRAIN_PIGMENT_GLSL = /* glsl */`
  vec3 terrainPigment(vec3 rgb, float distanceM) {
    float y = dot(rgb, vec3(.2126, .7152, .0722));
    float air = smoothstep(700., 9000., distanceM);
    vec2 parity = mod(floor(gl_FragCoord.xy), 2.);
    float d = (2. * abs(parity.x - parity.y) + parity.y - 1.5) * .25;
    float shade = smoothstep(.02, .12, y) * (1. - smoothstep(.62, .92, y));
    // Independent fixed ramps avoid re-banding the entire surface in a pan.
    float a = 32. * y + d * .14;
    float b = 56. * y + d * .09;
    float nearY = (floor(a) + smoothstep(.20, .80, fract(a))) / 32.;
    float farY = (floor(b) + smoothstep(.3, .7, fract(b))) / 56.;
    return clamp(rgb + vec3((mix(nearY, farY, air) - y) * .76 * shade), 0., 1.);
  }
`;
