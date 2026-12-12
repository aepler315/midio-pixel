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
export const MAIN_PINS = {
  "partitioned": [
    "ba21375e6ee9a3066f1ca476b418178dd5a681986cf824cdbcdd2c629e23d89d",
    "db296d83fc28df8842c09a568dccb7aaa684941d84d105f16dcf2e677dcbf287",
    "48ebc4bf0ccd7cf544e1a529e7d8c59458de661e1cc90e403dc32c0f342190f2",
    "149882c25b67e37fc11b48a96886ff07e7de25a60be6177335d36ea2fa0db18d",
    "bb8d7470e03ab55f6869165b4911608e05301d875ed60933c4fe07eb598988a2",
    "5d7cb57af3743968cc329101612a3cd750d5d08ed138e589bdf66665c4420c43"
  ],
  "partitioned debug": [
    "3c2a35a337f87a6544352e738cad14952e00f4c66dddbcb29bd2dfc86900c7b5",
    "db296d83fc28df8842c09a568dccb7aaa684941d84d105f16dcf2e677dcbf287",
    "8a65cc36f4730067b70b5f7f8d1e1d9cc696ed2b9e76a5cf4f677422c178f396",
    "149882c25b67e37fc11b48a96886ff07e7de25a60be6177335d36ea2fa0db18d",
    "cf2d991525d87d6619d56a850951775ddb5a5841cef3045ef789de6e32e5fe5b",
    "5d7cb57af3743968cc329101612a3cd750d5d08ed138e589bdf66665c4420c43"
  ],
  "plain": [
    "ce370d56bff941193f2b1b7f3b40c33be2487de9b167697fc5bb93c65089950a",
    "db296d83fc28df8842c09a568dccb7aaa684941d84d105f16dcf2e677dcbf287",
    "05e9ddc5d7c7d512f092b3dd11e196139e55fbf3bb7361498ee7024a4583e871",
    "5d7cb57af3743968cc329101612a3cd750d5d08ed138e589bdf66665c4420c43"
  ],
  "plain debug": [
    "b21c58a887f4b29308de45f96f0559a4fe458da62118f55d98639b5b18fd6783",
    "db296d83fc28df8842c09a568dccb7aaa684941d84d105f16dcf2e677dcbf287",
    "ada622cac800d38602da70ee34c986a8f2599b97b716bf25ab6794f922c3305c",
    "5d7cb57af3743968cc329101612a3cd750d5d08ed138e589bdf66665c4420c43"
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
