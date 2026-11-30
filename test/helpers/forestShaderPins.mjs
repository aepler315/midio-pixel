// The static forest's materials as pins (test/forestShaderPin.test.mjs).
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { createForest } from '../../src/world/alpine/ForestGL.js';

const row = (x, z, species, id, band) => [x, 1000, z, 14, 5, species, id, band];
export function pinPlaced() {
  const meshDetail = [], mesh = [], billboard = [];
  for (let i = 0; i < 6; i++) {
    meshDetail.push(...row(i * 20, -100, i % 4, (i * .37) % 1, 2));
    mesh.push(...row(i * 20, -900, i % 4, (i * .53) % 1, 1));
    billboard.push(...row(i * 20, -3000, i % 4, (i * .71) % 1, 0));
  }
  return { meshDetail: new Float32Array(meshDetail), mesh: new Float32Array(mesh), billboard: new Float32Array(billboard), stride: 8, count: 18 };
}

const sha = s => createHash('sha256').update(s).digest('hex');
/** A forest's static materials in creation order, each as one string. */
export function staticMaterials(forest) {
  const seen = new Set();
  for (const m of [...Object.values(forest.byBand).flat(), ...forest.depth, ...Object.values(forest.depthByBand).flat()]) seen.add(m.material);
  return [...seen].sort((a, b) => a.id - b.id);
}
export function materialPin(m) {
  return JSON.stringify({
    vertexShader: sha(m.vertexShader), fragmentShader: sha(m.fragmentShader), defines: m.defines, glsl: m.glslVersion,
    blend: [m.transparent, m.premultipliedAlpha, m.blending, m.blendEquation, m.blendEquationAlpha, m.blendSrc, m.blendSrcAlpha, m.blendDst, m.blendDstAlpha],
    depth: [m.depthTest, m.depthWrite, m.depthFunc, m.colorWrite], side: m.side, attributes: m.defaultAttributeValues,
    uniforms: Object.keys(m.uniforms).sort(),
  });
}

// Updated for placement coverage and compact shared mist-flow metadata, then
// for the cast's removal (no lantern light, uniforms or tree parting), then
// for b38fd8a's reworded comment inside LAND_RISE_GLSL, which these shaders
// embed (restoring the old comment text reproduces the previous pins exactly).
// The localized Songprint mist field adds uMistSongprint to the shared
// uniforms and updates the fragments that shade the forest.
// The heard-time summit light adds a world-space crown and falloff to the
// names; the shared colour fragments apply them to the direct key only.
// These pins record shader/render-state contracts; actual driver compilation
// and visual evidence are recorded separately, not inferred from a hash.
// Creation order: mesh, meshDepth, meshCore, meshCoreDepth, board, boardDepth.
export const MAIN_PINS = {
  "partitioned": [
    "da17979c77087094d74007d6d915a7256b24c47629490218bf4c0700d302ee87",
    "41806d25ba62b1b80f96859468c881a81d576b566160282393ce7c01082c76f0",
    "2b511dd8a388f4d2569d4d6cff57760cbf1b9641f80d3c044c0b067db3e74ca5",
    "d6210b426b1a1ecd889ae2838ad283b13ff5de394cb27752a609ffa5e16a253c",
    "ae13cb272b5ca66b96fbe376ed05583d01b3b1c0c8b71dde339a680d7d55b015",
    "e8a39bae924f7edae7ec3486df6859036444cbaa6af34fa0ae32bb41bff73576"
  ],
  "partitioned debug": [
    "97b0ec9fb638dca49589b342cc4ce844b0d4a1068ef97bb6c9fc7f81701f1fbe",
    "41806d25ba62b1b80f96859468c881a81d576b566160282393ce7c01082c76f0",
    "79f8d5b613fd1739ffff92dd7ac80947d47d9f02bfdd3c90fab29f2650b93bee",
    "d6210b426b1a1ecd889ae2838ad283b13ff5de394cb27752a609ffa5e16a253c",
    "cb0495c79bf213ca5db576eff95f37844c299b6f6a6f7a5a1ce52f3bab7d131c",
    "e8a39bae924f7edae7ec3486df6859036444cbaa6af34fa0ae32bb41bff73576"
  ],
  "plain": [
    "383153db229263f62e9f14b1014177cf78f3da95ecf414ab1756836fcb01315a",
    "41806d25ba62b1b80f96859468c881a81d576b566160282393ce7c01082c76f0",
    "2226163c5a2e5389a8c38c3c3582f9407a28046a5b77a7e66f34f584e647f693",
    "e8a39bae924f7edae7ec3486df6859036444cbaa6af34fa0ae32bb41bff73576"
  ],
  "plain debug": [
    "b9e190461772259523abe9d4819aec3ee38d120f01e0058210878ec4bf5793c7",
    "41806d25ba62b1b80f96859468c881a81d576b566160282393ce7c01082c76f0",
    "1219ef1ffd82e5f9e1df257a4ae8bee8fb4b7d893fb76bed2ead0ffedd99967f",
    "e8a39bae924f7edae7ec3486df6859036444cbaa6af34fa0ae32bb41bff73576"
  ]
};
export const PIN_OPTIONS = [['partitioned', {}], ['partitioned debug', { forestDebug: true }], ['plain', { partitioned: false }], ['plain debug', { partitioned: false, forestDebug: true }]];

/** Each option set's static material pins for a forest of `placed`. */
export function forestPins(placed, extra = {}) {
  const out = {};
  for (const [name, options] of PIN_OPTIONS) {
    const forest = createForest(THREE, placed, {}, { ...options, ...extra });
    out[name] = staticMaterials(forest).map(m => sha(materialPin(m)));
    forest.dispose();
  }
  return out;
}
