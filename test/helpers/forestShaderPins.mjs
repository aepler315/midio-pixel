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
// Shared terrain lights, local crown lean and terrain-relative inversion.
// The shoulder receiver adds two uniforms and changes the shared lighting fragment.
export const MAIN_PINS = {
  "partitioned": [
    "6224690a8ec9009cee7f21fe5d3ee63f509adc33f2c95934dd9b2437915d06b8",
    "c2f63714eefc3958a371d14505f37eac667fbbc43206e866e2c66136e11dfe28",
    "a82ffb9b3f12edae927e7c99f665cffa3ccd9bf7a0b281057c3e2ffca8e86817",
    "5c0f7ace6b1e1a10442f43676d67dc17e4423bcef9c6405de43f11d40f9b27b1",
    "0a1c654ba3e83a1194cd8b5a8185ac7e364625246c997c83f09abce81e98e9e1",
    "835e2d440fbedfe9042c3a34436adff299265113e7e160983671c84855f07bd7"
  ],
  "partitioned debug": [
    "44ce160ca9eeefceb67cb79d80bc9363ca0eee9fb491e18e17dc3c7806837c77",
    "c2f63714eefc3958a371d14505f37eac667fbbc43206e866e2c66136e11dfe28",
    "25e766164830c3736ba9e274d3996d22a1f23447003d878410373417edb164a3",
    "5c0f7ace6b1e1a10442f43676d67dc17e4423bcef9c6405de43f11d40f9b27b1",
    "34f4ee787d24f7a1506f41727c2b088382ca89db8aee2c82bd09b749affd8e00",
    "835e2d440fbedfe9042c3a34436adff299265113e7e160983671c84855f07bd7"
  ],
  "plain": [
    "d796e542e1143b0c3108e13289aeda4dd5e22b30d615cd8344e21fb8523a51f8",
    "c2f63714eefc3958a371d14505f37eac667fbbc43206e866e2c66136e11dfe28",
    "639ac00ca3fb9ad61f15a09b8ef6438bc96960c547db796eda429a9543125267",
    "835e2d440fbedfe9042c3a34436adff299265113e7e160983671c84855f07bd7"
  ],
  "plain debug": [
    "ccebf5c4772eff49f1bf85a13366d43b2d0de7cb027f2ec01c03659d8584e8e9",
    "c2f63714eefc3958a371d14505f37eac667fbbc43206e866e2c66136e11dfe28",
    "87c5a37e3600de5618374683c92419ce01d4934fdd85f519a32091ca705bd9d2",
    "835e2d440fbedfe9042c3a34436adff299265113e7e160983671c84855f07bd7"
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
