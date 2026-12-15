import { cloudUniforms, CLOUD_OCCLUSION_GLSL } from './CloudOcclusion.js';
import { CINEMATIC_LIGHTING_GLSL } from './CinematicLighting.js';
import { SUMMIT_LIGHT_GLSL } from './SongprintAtmosphere.js';
import { TERRAIN_MUSIC_GLSL, CREST_WAKE_GLSL } from './TerrainMusicLight.js';
import { hexToLinear, RULE_DEFAULTS, validateWaterRules } from './MaterialPackage.js';
import { GUST_FRONTS, GUST_IDLE_SEC, GUST_SWEEP_SEC } from './Gust.js';
import { RangeAssetError } from './RangeAssets.js';
import { MIRROR_LIFT } from './WaterMirror.js';
import { STORM_GLSL } from './RangeStorm.js';
import { MATERIAL_DETAIL_DOMAIN_GLSL, MATERIAL_HASH_GLSL } from './MaterialDetailDomain.js';
import { MATERIAL_FEATURE_GLSL } from './MaterialFeatureCache.js';
import { CANOPY_SUMMARY_GLSL } from './ForestCanopySummary.js';
import { moranTerrainFragment } from './TerrainShadingExperiment.js';
import { BUILD_OCEAN_GLSL } from './BuildOcean.js';
import { OPENING_COVERAGE_GLSL } from './OpeningCoverage.js';
export { materialDetailPosition } from './MaterialDetailDomain.js';
// Range v2 production terrain material (GLSL3 via the local Three.js
// bundle). Task 8 ships the neutral-material pilot: real geometry, the
// surface texture's full-grid normals, the frame's resolved celestial light
// and sky ambient, the shared musical deformation, and one aerial
// perspective applied exactly once. Material packs (Task 9) extend the
// albedo/detail terms here rather than drawing a second terrain.

// GLSL twin of RangeFrame.sceneDeformation -- keep the two in step.
import { MIST_GLSL, MIST_SAMPLES, mistFlowUniforms } from './RangeAtmosphere.js';
import { DEFORM_GLSL } from './TerrainDeform.js';
import { SLOT_RISE_SLOTS, slotRiseVertex } from './LandRise.js';
import { FACTORED_DEFORM_GRAD_GLSL } from './DeformationGradient.js';
import { FOREST_HASH_GLSL, FOREST_TRAITS_GLSL, INLAND_STAND_GLSL } from './ForestCover.js';
import { CROWN_GLSL } from './ForestProfile.js';
import { HORIZON_GLSL } from './TerrainOcclusion.js';
import { TERRAIN_LIGHTING_GLSL } from './TerrainLighting.js';
import { TERRAIN_SURFACE_PIXELS_GLSL, TERRAIN_PIGMENT_GLSL } from './TerrainSurfacePixels.js';
import { INLAND_RIVER_FLOW } from './TerrainPackage.js';
import { ROCK_SHORE_M, SAND_SHORE_M } from '../terrain/RiverBankAtlas.js';

/** Poisson cover of vertical crowns; vectors are unit world directions. */
export function expectedForestCover({ forest, radius, crownHeight, normal, toEye }) {
  const elevation = Math.asin(Math.max(0, Math.min(1, toEye[1])));
  const silhouette = Math.PI * radius * radius * Math.sin(elevation) + radius * crownHeight * Math.cos(elevation);
  const incidence = Math.abs(normal.reduce((sum, x, i) => sum + x * toEye[i], 0));
  return 1 - Math.exp(-Math.max(0, forest) / 169 * Math.max(0, normal[1]) * silhouette / Math.max(incidence, .05));
}

export function meanForestTraits({ below, slopeDeg, scale = RULE_DEFAULTS.treeScale, cap = Infinity }) {
  const vigor = Math.min(1, Math.max(.35, below / 400)) * (1 - .3 * Math.max(0, slopeDeg - 25) / 25);
  const weights = below > 900 ? [.5, .2, 0, .3] : below > 300 ? [.2, .45, .35, 0] : [0, .3, .7, 0];
  const sizes = [[14, 26, .28, .49], [18, 32, .36, .08], [12, 24, .25, .015], [18, 30, .40, .08]];
  const clippedMean = (a, b) => b <= cap ? (a + b) / 2 : a >= cap ? cap : ((cap * cap - a * a) / 2 + cap * (b - cap)) / (b - a);
  let height = 0, radius = 0, crownHeight = 0;
  sizes.forEach(([lo, hi, ratio, base], i) => {
    const h = vigor < .55 ? clippedMean(2 * scale, 6 * scale) : clippedMean(lo * vigor * scale, hi * vigor * scale);
    height += weights[i] * h;
    radius += weights[i] * h * (vigor < .55 ? .85 : ratio) * .5;
    crownHeight += weights[i] * h * (1 - base);
  });
  return { height, radius, crownHeight };
}

export const FAR_FOREST_GLSL = /* glsl */`
  float clippedTreeMean(float a, float b, float cap) {
    return b <= cap ? .5 * (a + b) : a >= cap ? cap : (.5 * (cap * cap - a * a) + cap * (b - cap)) / (b - a);
  }
  vec2 meanForestCrown(float below, float slope, float scale, float cap) {
    float vigor = min(1.0, max(.35, below / 400.0)) * (1.0 - .3 * max(0.0, slope - 25.0) / 25.0);
    vec4 weights = below > 900.0 ? vec4(.5,.2,0.,.3) : below > 300.0 ? vec4(.2,.45,.35,0.) : vec4(0.,.3,.7,0.);
    vec4 heights = vec4(clippedTreeMean(14. * vigor * scale, 26. * vigor * scale, cap),
      clippedTreeMean(18. * vigor * scale, 32. * vigor * scale, cap),
      clippedTreeMean(12. * vigor * scale, 24. * vigor * scale, cap),
      clippedTreeMean(18. * vigor * scale, 30. * vigor * scale, cap));
    vec4 ratio = vec4(.28,.36,.25,.40);
    if (vigor < .55) { heights = vec4(clippedTreeMean(2. * scale, 6. * scale, cap)); ratio = vec4(.85); }
    return vec2(.5 * dot(weights * heights, ratio), dot(weights * heights, vec4(.51,.92,.985,.92)));
  }
  float expectedForestCover(float forest, vec2 crown, vec3 n, vec3 w) {
    float e = asin(clamp(w.y, 0.0, 1.0));
    float S = 3.14159265 * crown.x * crown.x * sin(e) + crown.x * crown.y * cos(e);
    return 1.0 - exp(-forest / 169.0 * max(n.y, 0.0) * S / max(abs(dot(w,n)), .05));
  }
  float farForestMix(float dist, vec2 ring) {
    return ring.y > ring.x ? smoothstep(ring.x, ring.y, dist) : 1.0;
  }
  vec3 forestUnderstory(vec3 crown, vec3 ground) {
    return crown * (.45 + .1 * clamp(ground, vec3(0.0), vec3(1.0)));
  }
`;

const forestSmooth = (a,b,x) => { const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t); };
/** Pixel widths in crown coordinates and the full primary-axis walk extent. */
export function farDotFootprint({toEye,normal,dx,dy,heightCap=32,treeScale=1}) {
  const horizontal=Math.hypot(toEye[0],toEye[2]);
  if(horizontal<.00001)return {footprint:Infinity,heightFoot:Infinity,reach:Infinity,halfAlong:0};
  const direction=[toEye[0]/horizontal,toEye[2]/horizontal],right=[direction[1],-direction[0]];
  const projected=v=>Math.abs(dx[0]*v[0]+dx[1]*v[1])+Math.abs(dy[0]*v[0]+dy[1]*v[1]);
  const along=projected(direction),rise=toEye[1]/horizontal+(normal[0]*direction[0]+normal[2]*direction[1])/Math.max(normal[1],.05);
  const major=Math.max(...direction.map(Math.abs)),minor=Math.min(...direction.map(Math.abs));
  const bound=Math.min(heightCap,32*treeScale),sideHalf=Math.max(.5*projected(right),.001);
  const radius=.5*1.045*Math.max(bound*.44,Math.min(bound,6*treeScale));
  const sideCells=Math.ceil(((radius+sideHalf+.05+4.55*minor)/major-1.95)/13);
  return {footprint:projected(right),heightFoot:along*Math.max(rise,0),
    reach:sideCells>3?Infinity:(bound/Math.max(rise,.00001)+along)*major+2*(radius+sideHalf)*minor,halfAlong:along*.5};
}
/** Reference for projected frequency, bounded reach, quality and handoff. */
export function farDotWeight({ distance, footprint, heightFoot=0, heightCap=32, reach, kmax, quality, ring }) {
  if(quality>=3)return 0;
  return (1-forestSmooth(3.25,7.8,footprint))*(1-forestSmooth(.35*heightCap,.8*heightCap,heightFoot))
    *(1-forestSmooth((kmax-1.5)*13,(kmax-1)*13,reach))*(1-forestSmooth(13000,15000,distance))
    *(ring[1]>ring[0]?forestSmooth(ring[0],ring[1],distance):forestSmooth(1000,1500,distance));
}
export function farTreeProjection({ point,root,height,toEye,normal }) {
  const horizontal=Math.hypot(toEye[0],toEye[2]), dx=toEye[0]/horizontal,dz=toEye[2]/horizontal;
  const along=(root[0]-point[0])*dx+(root[2]-point[2])*dz;
  const rise=toEye[1]/horizontal+(normal[0]*dx+normal[2]*dz)/normal[1];
  return {along,side:-(root[0]-point[0])*dz+(root[2]-point[2])*dx,
    height:rise*along,reach:height/Math.max(rise,.00001)};
}

export const FAR_TREE_DOTS_GLSL = /* glsl */`
  #ifndef FAR_FOREST_KMAX
    #define FAR_FOREST_KMAX 8
  #endif
  ${FOREST_HASH_GLSL}
  ${FOREST_TRAITS_GLSL}
  ${INLAND_STAND_GLSL}
  ${CROWN_GLSL}
  // Exact marginal of the projected screen-pixel box: uniform when one
  // derivative vanishes, trapezoidal/triangular when both contribute.
  float farFootprintCDF(float x,float a,float b) {
    float large=max(a,b),small=min(a,b),extent=large+small;
    if(extent<.000001)return step(0.,x);
    if(x<=-extent)return 0.;if(x>=extent)return 1.;
    if(small<.000001)return clamp(.5+x/(2.*large),0.,1.);
    float shoulder=large-small;
    if(x < -shoulder)return (x+extent)*(x+extent)/(8.*a*b);
    if(x > shoulder)return 1.-(extent-x)*(extent-x)/(8.*a*b);
    return .5+x/(2.*large);
  }
  float farCrownRadius(float bound) {
    // Full authored width: capped low-vigor stems can be wider than mature trees.
    return .5*1.045*max(bound*.44,min(bound,6.*uFarForest.z));
  }
  float farSideCells(vec2 direction,float sideFoot,float radius) {
    float major=max(abs(direction.x),abs(direction.y)),minor=min(abs(direction.x),abs(direction.y));
    return max(1.,ceil(((radius+sideFoot+.05+4.55*minor)/max(major,.00001)-1.95)/13.));
  }
  vec4 farDotFootprint(vec3 w,vec3 n,float cap,vec2 dx,vec2 dy) {
    float horizontal=length(w.xz);vec2 direction=w.xz/max(horizontal,.00001),right=vec2(direction.y,-direction.x);
    float rise=w.y/max(horizontal,.00001)+dot(n.xz,direction)/max(n.y,.05);
    float along=abs(dot(dx,direction))+abs(dot(dy,direction));
    float side=abs(dot(dx,right))+abs(dot(dy,right));
    float bound=min(cap,32.*uFarForest.z),major=max(abs(direction.x),abs(direction.y)),minor=min(abs(direction.x),abs(direction.y));
    float reach=(bound/max(rise,.00001)+along)*major+2.*(farCrownRadius(bound)+max(.5*side,.001))*minor;
    if(farSideCells(direction,.5*side,farCrownRadius(bound))>3.)reach=1e9;
    return vec4(side,along*max(rise,0.),reach,rise);
  }
  float farDotWeight(float dist,vec4 footprint,float bound) {
    if(mod(uFarForest.w,8.)>=3. || footprint.w<=0.)return 0.;
    float handoff=uFarForest.y>uFarForest.x?smoothstep(uFarForest.x,uFarForest.y,dist):smoothstep(1000.,1500.,dist);
    return handoff*(1.-smoothstep(3.25,7.8,footprint.x))
      *(1.-smoothstep(.35*bound,.8*bound,footprint.y))*(1.-smoothstep(13000.,15000.,dist))
      *(1.-smoothstep((float(FAR_FOREST_KMAX)-1.5)*13.,(float(FAR_FOREST_KMAX)-1.)*13.,footprint.z));
  }
  // The first slab may be almost empty: reserve it before counting full cells.
  // Expand sideways for the pixel and crown; rectangle culling precedes hashing.
  // Root heights use the local tangent plane; ridge silhouettes remain terrain-only.
  vec4 farTreeDots(vec3 P,vec3 w,vec3 n,vec3 sourceNormal,float slope,float cap,
    vec2 dx,vec2 dy,vec3 palette,out vec3 crownNormal) {
    crownNormal=vec3(0.,1.,0.);
    float horizontal=length(w.xz);
    if(horizontal<.00001)return vec4(0.);
    vec2 direction=w.xz/horizontal, right=vec2(direction.y,-direction.x);
    vec2 grad=-n.xz/max(n.y,.05), sourceGrad=-sourceNormal.xz/max(sourceNormal.y,.05);
    float rise=w.y/horizontal-dot(grad,direction);
    float bound=min(cap,32.*uFarForest.z), reach=bound/max(rise,.00001);
    vec4 footprint=farDotFootprint(w,n,cap,dx,dy);
    float weight=farDotWeight(length(cameraPosition-vRenderedWorld),footprint,bound);
    if(weight<=0. || horizontal<.00001)return vec4(0.);
    bool majorX=abs(direction.x)>=abs(direction.y);
    float major=majorX?direction.x:direction.y, origin=majorX?P.x:P.z;
    float alongFoot=abs(dot(dx,direction))+abs(dot(dy,direction)),halfAlong=.5*alongFoot;
    // Lateral crown/pixel span also projects onto the primary lattice axis.
    // Include it at both ends (footprint.z), including the near-edge prefix.
    float crossAlong=(farCrownRadius(bound)+max(.5*footprint.x,.001))
      *min(abs(direction.x),abs(direction.y))/max(abs(major),.00001);
    vec2 start=P.xz-direction*(halfAlong+crossAlong);
    int first=int(floor((majorX?start.x:start.y)/13.)), stepCell=major>=0.?1:-1;
    int K=int(clamp(ceil(footprint.z/13.)+1.,1.,float(FAR_FOREST_KMAX)));
    float sideFoot=max(.5*footprint.x,.001),heightFoot=max(.5*footprint.y,.001);
    vec2 sideBox=.5*vec2(abs(dot(dx,right)),abs(dot(dy,right)));
    vec2 heightBox=.5*rise*vec2(abs(dot(dx,direction)),abs(dot(dy,direction)));
    float rootExtent=4.55*(abs(direction.x)+abs(direction.y));
    float radius=farCrownRadius(bound);int sideCells=int(farSideCells(direction,sideFoot,radius));
    vec3 colour=vec3(0.), normals=vec3(0.);float covered=0.;
    for(int j=0;j<FAR_FOREST_KMAX;j++) {
      if(j>=K)break;
      int primary=first+j*stepCell;
      float travel=((float(primary)+.5)*13.-origin)/major;
      vec2 centre=P.xz+direction*travel;
      int secondary=int(floor((majorX?centre.y:centre.x)/13.));
      for(int sideCell=-3;sideCell<=3;sideCell++) {
        if(abs(sideCell)>sideCells)continue;
        ivec2 cell=majorX?ivec2(primary,secondary+sideCell):ivec2(secondary+sideCell,primary);
        vec2 candidate=(vec2(cell)+.5)*13.-P.xz;
        float candidateAlong=dot(candidate,direction);
        if(abs(dot(candidate,right))-rootExtent>radius+sideFoot+.05
          || candidateAlong+rootExtent < -halfAlong || candidateAlong-rootExtent > reach+halfAlong)continue;
        uint accept=hash2u(cell.x,cell.y,uForestSeed);
        if(forestU01(accept)>rForestDensity)continue;
        // Jitter must precede the root's height and vigor calculation.
        vec2 root=(vec2(cell)+.15+.7*vec2(forestU01(hash2u(cell.x,cell.y,uForestSeed+1u)),
          forestU01(hash2u(cell.x,cell.y,uForestSeed+2u))))*13.;
        vec2 delta=root-P.xz;float y=vWorld.y+dot(sourceGrad,delta);
        ivec2 stand=ivec2(floor(root/90.));
        float edge=rTreeline+(forestU01(hash2u(stand.x,stand.y,uForestSeed+9u))-.5)*220.;
        float floorY=rForestFloor+(forestU01(hash2u(stand.x,stand.y,uForestSeed+10u))-.5)*200.;
        if(y>edge || y<floorY || slope>rForestMaxSlope+(forestU01(hash2u(cell.x,cell.y,uForestSeed+3u))-.5)*6.)continue;
        vec2 uv=(root-uGridOrigin)/uGridExtent*(1.-uTexel)+.5*uTexel;
        // Match placement's conservative shore rule rather than interpolating
        // wet and dry bytes into an accepted root. Surface resolution is retained.
        ivec2 dimensions=textureSize(uSurface,0), corner=ivec2(floor(uv*vec2(dimensions)-.5));
        float wet=0.;
        for(int zi=0;zi<2;zi++)for(int xi=0;xi<2;xi++)
          wet=max(wet,texelFetch(uSurface,clamp(corner+ivec2(xi,zi),ivec2(0),dimensions-1),0).a);
        if(wet>254.5/255.)continue;
        ForestTraits t=forestTreeTraits(cell,uForestSeed,y,slope,rTreeline,uFarForest.z,cap);
        float along=dot(delta,direction), height=rise*along, v=height/max(t.height,.001);
        float x=-dot(delta,right),dv=2.*heightFoot/max(t.height,.001),scale=t.width/crownRatio(t.species);
        float lo=max(0.,height-heightFoot),hi=min(t.height,height+heightFoot);
        if(hi<=lo)continue;
        float cov=0.,heightMoment=0.;vec2 widths=vec2(0.);
        // Integrate the intersected crown, including pixels centred outside
        // its tip/base. Each bin has exact projected-box mass in height.
        for(int sampleIndex=0;sampleIndex<3;sampleIndex++) {
          float h0=mix(lo,hi,float(sampleIndex)/3.),h1=mix(lo,hi,float(sampleIndex+1)/3.);
          float sampleV=.5*(h0+h1)/max(t.height,.001);
          float left=crownHalfWidthFiltered(t.species,sampleV,t.id,-1.,dv)*scale;
          float rightEdge=crownHalfWidthFiltered(t.species,sampleV,t.id,1.,dv)*scale;
          float bole=min(.008,.18/max(t.width,.001))*t.width
            *(1.-smoothstep(crownBase(t.species,t.id),crownBase(t.species,t.id)+.035,sampleV));
          left=max(left,bole);rightEdge=max(rightEdge,bole);
          float mass=farFootprintCDF(h1-height,heightBox.x,heightBox.y)-farFootprintCDF(h0-height,heightBox.x,heightBox.y);
          float sampleCov=(farFootprintCDF(rightEdge-x,sideBox.x,sideBox.y)-farFootprintCDF(-left-x,sideBox.x,sideBox.y))*mass;
          cov+=sampleCov;heightMoment+=sampleCov*sampleV;widths+=sampleCov*vec2(left,rightEdge);
        }
        cov=clamp(cov,0.,1.);if(cov<=0.)continue;
        v=heightMoment/cov;widths/=cov;
        float left=widths.x,rightEdge=widths.y,flank=clamp(x/max(x<0.?left:rightEdge,.001),-1.,1.);
        float resolved=smoothstep(4.,8.,(left+rightEdge)/sideFoot);
        float core=mix(.5,1.-abs(flank),resolved);flank*=resolved;
        vec3 toward=vec3(direction.x,0.,direction.y), lateral=vec3(right.x,0.,right.y);
        vec3 normal=normalize(toward*.6*sqrt(max(0.,1.-flank*flank))+lateral*.6*flank+vec3(0.,.5,0.));
        vec3 tint=t.species<.5?vec3(1.04,1.02,.94):t.species<1.5?vec3(.95,1.01,1.06)
          :t.species<2.5?vec3(.94,.94,.98):vec3(.98,1.01,.96);
        vec3 tree=palette*(.8+.4*fract(t.species*.37+t.id*3.1))*tint
          *mix(.65,1.,smoothstep(.1,.85,v))*mix(1.,.78,core)*(1.+.12*smoothstep(.55,.95,v));
        colour=colour*(1.-cov)+tree*cov;normals=normals*(1.-cov)+normal*cov;
        covered=1.-(1.-covered)*(1.-cov);
      }
    }
    if(covered>0.){colour/=covered;crownNormal=normalize(normals);}
    return vec4(colour,covered);
  }
`;

// The shared musical deformation lives in TerrainDeform.js so the forest
// can ride it too.
export { DEFORM_GLSL };

export const SCENE_VERT = /* glsl */`
  invariant gl_Position;
  ${DEFORM_GLSL}
  out vec2 vUv;
  out vec3 vWorld;
  out vec3 vRenderedWorld;
  out float vViewDepth;
  // The rise at the lifted point it lowered (LandRise.js), once per vertex:
  // xyz its gradient, for the fragment's normals and sun horizon; w the
  // metres it lowered the vertex. Both drawn and unlowered surfaces are
  // linear across a triangle, so w interpolates to the exact offset.
  out vec4 vRiseGrad;
  #ifdef RIVER_SURFACE
  in vec3 river;
  in vec2 riverDirection;
  in vec3 terrainA;
  in vec3 terrainB;
  in vec3 terrainC;
  out vec3 vRiver;
  out vec2 vRiverDirection;
  vec3 riverTerrainWeights(vec2 p) {
    vec2 ab = terrainB.xz - terrainA.xz, ac = terrainC.xz - terrainA.xz;
    vec2 q = p - terrainA.xz;
    float area = ab.x * ac.y - ab.y * ac.x;
    float b = (q.x * ac.y - q.y * ac.x) / area;
    float c = (ab.x * q.y - ab.y * q.x) / area;
    return vec3(1.0 - b - c, b, c);
  }
  float riverTerrainShift(vec3 p) {
    vec3 ice = glacierAt(p);
    return ice.x + deformAt(p) * (1.0 - ice.y);
  }
  #endif
  void main() {
    vec3 p = position;
    vec3 ice = glacierAt(position);
    #ifdef RIVER_SURFACE
    // The drawn ground interpolates deformation of its original triangle
    // vertices. Evaluating the field again at clipped interior vertices
    // would let the creek sink below that plane during a musical swell.
    vec3 bary = riverTerrainWeights(position.xz);
    vec3 lift = vec3(riverTerrainShift(terrainA), riverTerrainShift(terrainB), riverTerrainShift(terrainC));
    // The rise too, at the lifted corners, interpolated as the bank's
    // triangle interpolates it. Water keeps its own normal; only its sun
    // horizon reads the gradient.
    vec3 liftedA = vec3(terrainA.x, terrainA.y + lift.x, terrainA.z);
    vec3 liftedB = vec3(terrainB.x, terrainB.y + lift.y, terrainB.z);
    vec3 liftedC = vec3(terrainC.x, terrainC.y + lift.z, terrainC.z);
    vec3 drop = vec3(riseLift(liftedA), riseLift(liftedB), riseLift(liftedC));
    p.y += dot(bary, lift + drop);
    vRiseGrad = vec4(bary.x * riseGrad(liftedA) + bary.y * riseGrad(liftedB) + bary.z * riseGrad(liftedC), dot(bary, drop));
    #else
    p.y += ice.x + deformAt(position) * (1.0 - ice.y);
    // The song-long rise of everything above the eye (LandRise.js), at
    // the lifted point.
    float drop = riseLift(p);
    vRiseGrad = vec4(riseGrad(p), drop);
    p.y += drop;
    #endif
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = vec3(world.x, position.y, world.z); // source height for masks
    vRenderedWorld = world.xyz;
    vUv = (position.xz - uGridOrigin) / uGridExtent;
    vec4 view = viewMatrix * world;
    vViewDepth = -view.z;
    #ifdef RIVER_SURFACE
    vRiver = river;
    vRiverDirection = riverDirection;
    #endif
    gl_Position = projectionMatrix * view;
  }
`;

/** Share of the diffuse key a slope keeps below its baked horizon (air
 *  scatter and bounce from lit relief, which the bake does not model). The
 *  specular lobe gets none: no glints in shadow. */
export const SHADOW_RESIDUAL = 0.5;

/** Reflectance at normal incidence the lake keeps (artistic; physical water
 *  is ~0.02). Restrained but shore-holding from a high camera; was 0.3. A
 *  compile-time constant: the terrain shader is at the mobile uniform budget. */
export const WATER_REFLECT_FLOOR = 0.2;
const WATER_MUSIC_ACCENTS = 4;

export const SCENE_FRAG = /* glsl */`
  ${CLOUD_OCCLUSION_GLSL}
  precision highp float;
  uniform sampler2D uSurface;
  ${DEFORM_GLSL}
  #ifdef FACTORED_DEFORM_GRAD
  ${FACTORED_DEFORM_GRAD_GLSL}
  #endif
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uAirColor;
  uniform float uAirDensity;
  uniform float uAirHeightFalloff;
  uniform vec3 uCameraPos;
  uniform float uDiag;
  uniform vec4 uStorm; // squall, cloud lightning, clearing, wet receivers
  uniform float uAmbientScale;
  uniform float uMoonAmbientScale;
  uniform int uDebugMask;
  uniform float uExposure;
  uniform vec4 uNarrative; // relief, atmospheric depth, materials, feature materials
  uniform float uNarrativeInk;
  // Material pack (MaterialPackage.js): data textures and scales.
  uniform sampler2D tRock;      uniform float sRock;
  uniform sampler2D tRockNear;  uniform float sRockNear;
  // The cache uses the canopy scale as an origin. The terrain fragment
  // never samples the canopy texture. Leave that sampler slot free.
  uniform float sCanopy;
  uniform sampler2D tSnow;      uniform float sSnow;
  uniform sampler2D tSoil;      uniform float sSoil;
  #ifdef INLAND_RIVERBED
  uniform sampler2D tPebbles;   uniform float sPebbles;
  #endif
  uniform float uHasMaterial;
  // Palette (linear) and rules.
  uniform vec3 pRockLit; uniform vec3 pRockShade; uniform vec3 pRockWarm; uniform vec3 pSoil; uniform vec3 pMeadow;
  uniform vec3 pForestNear; uniform vec3 pForestFar; uniform vec3 pMoss; uniform vec3 pSnow; uniform vec3 pSnowShade;
  uniform vec3 pWater; uniform vec3 pWaterDeep; uniform vec3 pLichen;
  uniform float rSnowline; uniform float rSnowFull; uniform float rSnowMaxSlope; uniform float rTreeline;
  uniform float rForestMaxSlope; uniform float rForestDensity;
  uniform vec2 rMossStrata;
  uniform float rForestFloor;
  uniform vec4 uFarForest; // handoff start/end, tree scale, rung + 8 for tour cap
  uniform uint uForestSeed;
  uniform float rWaterSkyMix; uniform float rWaterGlintGain;
  uniform float uTime;
  // Lake mirror (WaterMirror.js): the ground seen from the camera reflected
  // about the water level, projected by uMirrorMatrix; uMirrorAmount 0 when
  // there is none. While that image is drawn, ground below uClipBelow is cut.
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorAmount;
  uniform float uMirrorLevel;
  uniform float uMirrorRipple;
  uniform float uClipBelow;
  // An optional full-resolution pass draws only water from the same geometry.
  uniform float uWaterOnly;
  // Direct composition admits its physical water layer before native
  // terrain. Keep wet classification/fast paths, but leave ground color
  // beneath that layer instead of a coarse blue shoreline fringe.
  uniform float uSeparateWater;
  uniform vec2 uViewportPx;
  // The 2D backdrop (sky, aurora, distant ranges) as the stage shows it,
  // and the camera's view-projection to find where a reflected ray meets it.
  uniform sampler2D uBackdrop;
  uniform float uBackdropAmount;
  uniform mat4 uViewProj;
  // Gust fronts (the forest's): on the water they are cat's paws, rough
  // patches that cross the frame with each front and break the mirror.
  // Water reads the same six gusts as the forest, packed per front.
  uniform vec3 uWaterGust[${GUST_FRONTS}];
  // Low pressure, kick, high percussion/melody and phrase lift. The four
  // accent slots hold heard-time age, strength, stable seed and voice.
  uniform vec4 uWaterMusic;
  uniform vec4 uWaterAccent[${WATER_MUSIC_ACCENTS}];
  // Valley mist and cloud sea.
  ${MIST_GLSL}
  in vec2 vUv;
  in vec3 vWorld;
  in vec3 vRenderedWorld;
  in float vViewDepth;
  in vec4 vRiseGrad;
  #ifdef RIVER_SURFACE
  in vec3 vRiver;
  in vec2 vRiverDirection;
  #endif
  out vec4 outColor;
  vec3 linearToSrgb(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
  // Filmic shoulder (Narkowicz ACES fit): snow and moonlit rock compress
  // instead of clipping; the dark blue-hour body keeps its separation.
  vec3 tonemap(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  ${STORM_GLSL}
  ${FAR_FOREST_GLSL}
  ${CANOPY_SUMMARY_GLSL}
  ${FAR_TREE_DOTS_GLSL}
  ${HORIZON_GLSL}
  ${TERRAIN_LIGHTING_GLSL}
  ${CINEMATIC_LIGHTING_GLSL}
  ${SUMMIT_LIGHT_GLSL}
  ${TERRAIN_MUSIC_GLSL}
  ${CREST_WAKE_GLSL}
  ${BUILD_OCEAN_GLSL}
  ${OPENING_COVERAGE_GLSL}
  ${MATERIAL_HASH_GLSL}
  // Smooth value noise: a per-cell hash alone steps at every cell edge,
  // which a threshold (snow line, tree line) turns into a visible grid.
  float vnoise12(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  #ifdef INLAND_FALL_FRAME
  // Follow the same strip of water over the lip and down every triangle
  // of the face. A stationary notch in the lip feeds each larger rope.
  float fallThreads(float across, float elevation, float footprintM) {
    float descent = elevation + 11.0 * uTime;
    float notch = vnoise12(vec2(across / 10.5, 9.7));
    float meander = 2.1 * (vnoise12(vec2(across / 12.0, descent / 41.0)) - .5);
    float rope = vnoise12(vec2((across + meander) / 3.5, descent / 28.0));
    float fine = vnoise12(vec2((across + .8 * meander) / 1.25, descent / 13.0));
    fine = mix(fine, .5, smoothstep(.45, 1.6, footprintM));
    return smoothstep(.26, .78, .34 * notch + .46 * rope + .20 * fine);
  }
  #endif
  ${MATERIAL_DETAIL_DOMAIN_GLSL}
  #ifdef MATERIAL_FEATURE_CACHE
  ${MATERIAL_FEATURE_GLSL}
  #endif
  // Triplanar sample of a data texture (RG normal, B, A height) around the
  // geometric normal; returns the world-space normal offset in .xyz via
  // whiteout blending and the blended B/A in .ba of the second output.
  struct Tri { vec3 dn; float b; float h; };
  #ifdef PIXEL_MATERIAL_SKIP
  ${TERRAIN_PIGMENT_GLSL}
  #endif
  #ifdef FREE_TERRAIN_PIXELS
  uniform float uPixelMotionScale;
  ${TERRAIN_SURFACE_PIXELS_GLSL}
  vec3 surfacePixelShift;
  // Change the sample position while keeping the continuous surface's
  // texture gradients. Cell interiors must not force the finest mip.
  vec4 surfacePixelTexture(sampler2D t, vec2 uv, vec2 shift) {
    return textureGrad(t, uv + shift, dFdx(uv), dFdy(uv));
  }
  #endif
  // rib < 1 stretches side projections vertically: cliff faces get
  // fluting and gully ribs rather than isotropic blotches.
  Tri triplanarRib(sampler2D t, vec3 p, vec3 n, float scale, float rot, float rib) {
    vec3 w = pow(abs(n), vec3(4.0));
    w /= (w.x + w.y + w.z);
    float c = cos(rot), s = sin(rot);
    mat2 R = mat2(c, -s, s, c);
    #ifdef FREE_TERRAIN_PIXELS
    vec3 shift = surfacePixelShift / scale;
    vec4 tx = surfacePixelTexture(t, R * (vec2(p.z, p.y * rib) / scale), R * vec2(shift.z, shift.y * rib));
    vec4 ty = surfacePixelTexture(t, R * (p.xz / scale), R * shift.xz);
    vec4 tz = surfacePixelTexture(t, R * (vec2(p.x, p.y * rib) / scale), R * vec2(shift.x, shift.y * rib));
    #else
    vec4 tx = texture(t, R * (vec2(p.z, p.y * rib) / scale));
    vec4 ty = texture(t, R * (p.xz / scale));
    vec4 tz = texture(t, R * (vec2(p.x, p.y * rib) / scale));
    #endif
    vec2 nx = tx.rg * 2.0 - 1.0, ny = ty.rg * 2.0 - 1.0, nz = tz.rg * 2.0 - 1.0;
    // Tangent offsets swizzled into world axes per projection.
    vec3 dn = w.x * vec3(0.0, nx.y, nx.x) + w.y * vec3(ny.x, 0.0, ny.y) + w.z * vec3(nz.x, nz.y, 0.0);
    Tri r;
    r.dn = dn;
    r.b = w.x * tx.b + w.y * ty.b + w.z * tz.b;
    r.h = w.x * tx.a + w.y * ty.a + w.z * tz.a;
    return r;
  }
  Tri triplanar(sampler2D t, vec3 p, vec3 n, float scale, float rot) { return triplanarRib(t, p, n, scale, rot, 1.0); }
  #ifdef PIXEL_MATERIAL_SKIP
  // Evaluate the same projected UVs and their gradients in every lane
  // before skipping invisible detail. Implicit derivatives inside that
  // divergent branch would change mip/aniso filtering along its boundary.
  Tri triplanarWhen(sampler2D t, vec3 p, vec3 n, float scale, float rot, bool visible) {
    float c = cos(rot), s = sin(rot);
    mat2 R = mat2(c, -s, s, c);
    vec2 uvX = R * (vec2(p.z, p.y) / scale);
    vec2 uvY = R * (p.xz / scale);
    vec2 uvZ = R * (vec2(p.x, p.y) / scale);
    vec2 dxX = dFdx(uvX), dyX = dFdy(uvX);
    vec2 dxY = dFdx(uvY), dyY = dFdy(uvY);
    vec2 dxZ = dFdx(uvZ), dyZ = dFdy(uvZ);
    if (!visible) return Tri(vec3(0.0), 0.0, 0.5);
    #ifdef FREE_TERRAIN_PIXELS
    vec3 shift = surfacePixelShift / scale;
    uvX += R * shift.zy;
    uvY += R * shift.xz;
    uvZ += R * shift.xy;
    #endif
    vec4 tx = textureGrad(t, uvX, dxX, dyX);
    vec4 ty = textureGrad(t, uvY, dxY, dyY);
    vec4 tz = textureGrad(t, uvZ, dxZ, dyZ);
    vec3 w = pow(abs(n), vec3(4.0));
    w /= (w.x + w.y + w.z);
    vec2 nx = tx.rg * 2.0 - 1.0, ny = ty.rg * 2.0 - 1.0, nz = tz.rg * 2.0 - 1.0;
    vec3 dn = w.x * vec3(0.0, nx.y, nx.x) + w.y * vec3(ny.x, 0.0, ny.y) + w.z * vec3(nz.x, nz.y, 0.0);
    Tri r;
    r.dn = dn;
    r.b = w.x * tx.b + w.y * ty.b + w.z * tz.b;
    r.h = w.x * tx.a + w.y * ty.a + w.z * tz.a;
    return r;
  }
  #endif
  vec3 srgbToLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
  // The open sky a water surface reflects, by the reflected ray's height:
  // the horizon band at grazing angles, toward the zenith higher up. Used
  // wherever no captured sky backdrop is bound (every rung and partition).
  vec3 skyReflectAt(float reflectedY) {
    return mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, reflectedY)) * 0.5;
  }
  // How rough the water is here from the passing gust fronts: each front
  // reaches a screen column when the forest's does, rises fast and settles
  // over ~1.5 s, in drifting patches rather than a solid band.
  float catsPaw(vec2 xz) {
    float sx = clamp(gl_FragCoord.x / max(uViewportPx.x, 1.0) * 2.0 - 1.0, -1.2, 1.2);
    float paw = 0.0;
    for (int i = 0; i < ${GUST_FRONTS}; i++) {
      float age = uWaterGust[i].x - ((sx * uWaterGust[i].z) * 0.5 + 0.5) * ${GUST_SWEEP_SEC.toFixed(3)};
      float env = age < 0.0 ? 0.0 : (age < 0.35 ? age / 0.35 : exp(-(age - 0.35) / 1.5));
      paw = max(paw, env * uWaterGust[i].y);
    }
    float patches = smoothstep(0.38, 0.72, vnoise12(xz / 160.0 + vec2(uTime * 0.05, -uTime * 0.03)));
    return paw * patches;
  }
  // Lake surface slope: a few directional swells at unrelated wavelengths,
  // anchored to the land (world xz) and advancing with heard time at deep
  // water speeds. Each fades before its own period falls below a pixel, so
  // distant water calms instead of aliasing into screen-row stripes.
  // Phase is linear in xz. Project derivatives captured before any varying
  // exit instead of taking fwidth inside the wet/dry shading branch.
  float waterPhaseWidth(vec2 direction, float waveNumber, vec2 dx, vec2 dy) {
    return abs(dot(direction, dx) * waveNumber) + abs(dot(direction, dy) * waveNumber);
  }
  vec2 waterSlope(vec2 xz, float t, vec2 dx, vec2 dy) {
    vec2 slope = vec2(0.0);
    const vec4 W[4] = vec4[4](vec4(.92, .39, 7.0, .55), vec4(-.45, .89, 16.0, .35), vec4(.71, -.70, 41.0, .22), vec4(-.97, -.24, 97.0, .12));
    for (int i = 0; i < 4; i++) {
      vec2 dir = W[i].xy;
      float k = 6.2831853 / W[i].z;
      float omega = sqrt(9.81 * k) * .5;
      float phase = dot(dir, xz) * k + t * omega + float(i) * 1.7;
      float fade = 1.0 - smoothstep(.35, 1.2, waterPhaseWidth(dir, k, dx, dy));
      slope += dir * W[i].w * cos(phase) * fade;
    }
    return slope;
  }
  float waterAccentEnvelope(float age) {
    if (age < 0.0 || age >= 4.0) return 0.0;
    return smoothstep(0.0, 0.08, age) * exp(-age * 1.65) * (1.0 - smoothstep(3.0, 4.0, age));
  }
  float waterAccentPhase(float distanceM, float age, float wavelength, float seed) {
    return (distanceM - age * 70.0) * 6.2831853 / wavelength + seed * 6.2831853;
  }
  // Each attack launches a short train of ripples across the lake, in a
  // seeded world direction. The phase is evaluated from the event's age,
  // never integrated, so the mirror, capture and a seek share one surface.
  vec2 waterAccentSlope(vec2 xz, vec2 dx, vec2 dy) {
    vec2 slope = vec2(0.0);
    for (int i = 0; i < ${WATER_MUSIC_ACCENTS}; i++) {
      vec4 a = uWaterAccent[i];
      if (a.y <= 0.0) continue;
      float angle = a.z * 6.2831853;
      vec2 direction = vec2(cos(angle), sin(angle));
      float wavelength = a.w < 0.5 ? 140.0 : (a.w < 1.5 ? 48.0 : 86.0);
      float phase = waterAccentPhase(dot(xz, direction), a.x, wavelength, a.z);
      float resolved = 1.0 - smoothstep(.35, 1.2, waterPhaseWidth(direction, 6.2831853 / wavelength, dx, dy));
      float envelope = waterAccentEnvelope(a.x) * a.y;
      slope += direction * cos(phase) * envelope * resolved * (a.w < .5 ? .65 : .35);
    }
    return slope;
  }
  float waterMusicRoughness(float paw, float low, float kick) {
    return (0.03 + 0.06 * paw) * (1.0 + 0.9 * low + 0.7 * kick);
  }
  float waterMusicGlint(float cosine, float activity, float keyEnergy) {
    if (keyEnergy < 1e-10 || activity <= 0.0) return 0.0;
    return pow(max(cosine, 0.0), 80.0) * activity * 0.14;
  }
  float waterGlint(float cosine, float gain, float keyEnergy) {
    if (keyEnergy < 1e-10 || gain <= 0.0) return 0.0;
    return pow(max(cosine, 0.0), 600.0) * gain;
  }

  // Along-channel distance increases downstream. Velocity is the reach's
  // sourced or estimated metres per second, independent of the music.
  float riverTravel(float distanceM, float speedMps, float timeSec) {
    return distanceM - max(0.0, speedMps) * timeSec;
  }
  float riverCurrentTone(float phase, float resolved) {
    return 1.0 + .1 * cos(phase) * resolved;
  }
  #ifdef RIVER_SURFACE
  vec3 riverPhases(float t) {
    float along = riverTravel(vRiver.x, vRiver.z, t);
    return vec3(along * 2.617994 + .3 * sin(vRiver.y * 3.0),
      along * .897598 + vRiver.y * 1.7,
      along * .897598 + .25 * sin(vRiver.y * 4.0));
  }
  vec2 riverSlope(vec2 phase, vec2 footprint) {
    vec2 direction = normalize(vRiverDirection);
    vec2 across = vec2(-direction.y, direction.x);
    float fineFade = 1.0 - smoothstep(.35, 1.2, footprint.x);
    float broadFade = 1.0 - smoothstep(.35, 1.2, footprint.y);
    return direction * (.16 * cos(phase.x) * fineFade + .08 * cos(phase.y) * broadFade)
      + across * .045 * sin(phase.y + vRiver.y * 2.0) * broadFade;
  }
  #endif

  // Interpolate membership, not drainage magnitude. Blending 255 (lake)
  // with a dry flow byte before thresholding erodes almost the whole cell
  // and turns hydro shorelines into right-angled stair steps.
  // Catmull-Rom preserves every wet/dry source post while rounding the
  // contour's cell corners. Only mixed cells need the outer ring; uniform
  // lake and dry interiors keep their existing four texture reads.
  float waterCubic(float a, float b, float c, float d, float t) {
    return b + .5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
  }
  float waterWetTexel(ivec2 at, ivec2 size) {
    float flowByte = texelFetch(uSurface, clamp(at, ivec2(0), size - 1), 0).a * 255.0;
    #ifdef INLAND_RIVER
    return 1.0 - step(.5, abs(flowByte - ${INLAND_RIVER_FLOW.toFixed(1)}));
    #else
    return step(254.5, flowByte);
    #endif
  }
  float waterCoverageAt(vec2 uv) {
    ivec2 size = textureSize(uSurface, 0);
    vec2 samplePos = uv * vec2(size) - .5;
    ivec2 corner = ivec2(floor(samplePos));
    vec2 f = fract(samplePos);
    float a = waterWetTexel(corner, size);
    float b = waterWetTexel(corner + ivec2(1, 0), size);
    float c = waterWetTexel(corner + ivec2(0, 1), size);
    float d = waterWetTexel(corner + ivec2(1, 1), size);
    if (a == b && a == c && a == d) return a;
    float r0 = waterCubic(waterWetTexel(corner + ivec2(-1, -1), size), waterWetTexel(corner + ivec2(0, -1), size),
      waterWetTexel(corner + ivec2(1, -1), size), waterWetTexel(corner + ivec2(2, -1), size), f.x);
    float r1 = waterCubic(waterWetTexel(corner + ivec2(-1, 0), size), a, b, waterWetTexel(corner + ivec2(2, 0), size), f.x);
    float r2 = waterCubic(waterWetTexel(corner + ivec2(-1, 1), size), c, d, waterWetTexel(corner + ivec2(2, 1), size), f.x);
    float r3 = waterCubic(waterWetTexel(corner + ivec2(-1, 2), size), waterWetTexel(corner + ivec2(0, 2), size),
      waterWetTexel(corner + ivec2(1, 2), size), waterWetTexel(corner + ivec2(2, 2), size), f.x);
    return clamp(waterCubic(r0, r1, r2, r3, f.y), 0.0, 1.0);
  }
  #ifdef INLAND_BANK_CELLS
  uniform highp sampler2D uBankDistance;
  uniform highp sampler2D uBankPages;
  uniform vec4 uBankGrid; // origin x/z, posts per metre, signed range in metres
  #ifdef INLAND_FALL_FRAME
  vec2 fallPost(ivec2 at) {
    vec3 packedPost = texelFetch(uBankDistance, at, 0).rgb;
    // Decode first: filtering the two normalized bytes independently
    // would lose metres of precision whenever the low byte wraps.
    float q = dot(round(packedPost.rg * 255.0), vec2(1.0, 256.0));
    return vec2((q - 32768.0) * .125, packedPost.b);
  }
  #endif
  vec4 riverBankAt(vec2 worldXZ, out vec2 fall) {
    fall = vec2(0.0);
    vec2 post = (worldXZ - uBankGrid.xy) * uBankGrid.z;
    ivec2 page = ivec2(floor(post / float(INLAND_BANK_CELLS)));
    ivec2 pages = textureSize(uBankPages, 0);
    if (any(lessThan(page, ivec2(0))) || any(greaterThanEqual(page, pages))) return vec4(-uBankGrid.w, 0., 0., 0.);
    ivec4 code = ivec4(round(texelFetch(uBankPages, page, 0) * 255.0));
    int slot = code.x + 256 * code.y - 1;
    if (slot < 0) return vec4(-uBankGrid.w, 0., 0., 0.);
    const int side = INLAND_BANK_CELLS + 1;
    ivec2 dimensions = textureSize(uBankDistance, 0);
    int columns = dimensions.x / side;
    ivec2 base = ivec2(slot % columns, slot / columns) * side;
    // The final post of each page is the first post of its neighbour.
    vec2 local = post - vec2(page * INLAND_BANK_CELLS);
    vec4 bank = textureLod(uBankDistance, (vec2(base) + local + .5) / vec2(dimensions), 0.0);
    bank.r = (bank.r * 255.0 - 128.0) * (uBankGrid.w / 127.0);
    #ifdef INLAND_FALL_FRAME
    int ledge = code.z + 256 * code.w - 1;
    if (ledge >= 0 && bank.a > .005) {
      // The last post is shared with the adjacent page. Clamp the cell
      // before reading its four corners, including at integer boundaries.
      ivec2 cell = clamp(ivec2(floor(local)), ivec2(0), ivec2(INLAND_BANK_CELLS - 1));
      ivec2 corner = ivec2(ledge % columns, ledge / columns) * side + cell;
      vec2 f = clamp(local - vec2(cell), 0.0, 1.0);
      fall = mix(mix(fallPost(corner), fallPost(corner + ivec2(1, 0)), f.x),
                 mix(fallPost(corner + ivec2(0, 1)), fallPost(corner + ivec2(1, 1)), f.x), f.y);
    }
    #endif
    return bank;
  }
  #endif
  // Filter only native appearance, inward from the sourced shore. Keeping
  // its support on the wet side preserves every existing texture-fetch
  // gate; classification/depth never acquire a new water fragment.
  float waterAppearanceCoverage(float coverage, float footprint, float sourceWet, float enabled) {
    if (enabled < .5) return sourceWet;
    float width = clamp(abs(footprint), .00001, .5);
    return smoothstep(.5, .5 + width, coverage);
  }
  float shorelineDetailCoverage(float coverage, float footprint, float enabled) {
    if (enabled < .5) return 1.0;
    float width = clamp(abs(footprint), .00001, .5);
    return 1.0 - smoothstep(.5 - width, .5, coverage);
  }
  void main() {
    vec2 waterDx = dFdx(vWorld.xz);
    vec2 waterDy = dFdy(vWorld.xz);
    #ifdef RIVER_SURFACE
    // Preserve the nonlinear transverse/speed-clamp finite differences.
    // This channel-only shader has no ordinary dry-terrain phase work.
    vec3 riverPhase = riverPhases(uTime);
    vec3 riverWidth = fwidth(riverPhase);
    #endif
    if (vRenderedWorld.y < uClipBelow) discard;
    // The fully flat opening replaces every material color below. Resolve
    // that identical display color before sampling or shading the terrain.
    // Water-only/diagnostic draws retain their own coverage and outputs.
    if (uWaterOnly < .5 && uDebugMask == 0 && uDiag < .5 && uLandRise.x >= 1.0) {
      outColor = vec4(openingOceanDisplay(vRenderedWorld, cameraPosition, pWater, uSkyHorizon, uAirColor, uAirDensity), 1.0);
      return;
    }
    vec2 uv = vUv * (1.0 - uTexel) + 0.5 * uTexel;
    vec4 s = texture(uSurface, uv);
    vec2 nxz = s.rg * 2.0 - 1.0;
    vec3 n = normalize(vec3(nxz.x, sqrt(max(0.0, 1.0 - dot(nxz, nxz))), nxz.y));
    vec3 sourceNormal = n;
    vec3 ice = glacierAt(vWorld);
    #ifdef FACTORED_DEFORM_GRAD
    vec3 g = deformGradFactored(vWorld);
    #else
    vec3 g = deformGrad(vWorld);
    #endif
    float invY = 1.0 / max(0.2, 1.0 + g.y);
    n = normalize(vec3(n.x - g.x * n.y * invY, n.y * invY, n.z - g.z * n.y * invY));
    // The glacier's facets on the surface before the rise lowered it
    // (LandRise.js), like the rest of n: gradNormal carries both once.
    vec3 unlowered = vRenderedWorld - vec3(0.0, vRiseGrad.w, 0.0);
    vec3 iceNormal = normalize(cross(dFdx(unlowered), dFdy(unlowered)));
    if (iceNormal.y < 0.0) iceNormal = -iceNormal;
    n = normalize(mix(n, iceNormal, ice.y));
    vec3 geologicalNormal = n; // Ink must not inherit material normal-map detail.
    float dist = length(vRenderedWorld - uCameraPos);
    float slopeDeg = degrees(acos(clamp(n.y, 0.0, 1.0)));
    float curv = (s.b - 0.5) * 2.0;            // + concave gully, - convex ridge
    float flow = s.a * 255.0;
    #ifdef INLAND_BANK_CELLS
    float waterCoverage = 0.0;
    vec2 fall;
    vec4 bank = riverBankAt(vWorld.xz, fall);
    #ifdef INLAND_FALL_FRAME
    float fallFootprintM = fwidth(fall.x);
    #endif
    float bankM = bank.r;
    float edgeM = clamp(.5 * fwidth(bankM), .75, .5 * uBankGrid.w);
    float channel = smoothstep(-edgeM, edgeM, bankM) * (1.0 - ice.y);
    #ifdef INLAND_RIVERBED
    float grain = clamp((bank.g * 255.0 - 128.0) / 127.0, -1.0, 1.0); // fine sand through gravel to bedrock
    float bankPatch = vnoise12(vWorld.xz / 28.0);
    vec3 sediment = mix(pRockLit * .69, mix(pRockWarm, vec3(.44, .33, .20), .68), max(0.0, -grain));
    sediment = mix(sediment, mix(pRockShade, pRockLit, .38 + .32 * bankPatch), max(0.0, grain));
    sediment *= .84 + .24 * bankPatch;
    float marginM = min(.90 * uBankGrid.w, mix(${ROCK_SHORE_M.toFixed(1)}, ${SAND_SHORE_M.toFixed(1)}, .5 - .5 * grain));
    float gravel = smoothstep(-marginM, -min(.25 * marginM, .15 * edgeM), bankM) * (1.0 - channel) * (1.0 - ice.y);
    float depthM = 16.0 * bank.b * bank.b;
    float channelDepth = 1.0 - exp(-.65 * depthM);
    // The pack's photographed river-gravel normal and height lanes. The
    // native 2 m swatch supplies the shingle. A rotated, enlarged reading
    // exposes only its highest stones in patches of coarse deposits.
    vec2 bedNormal = vec2(0.);
    float footprintM = max(length(waterDx), length(waterDy));
    float bedDetail = max(gravel, channel * (1.0 - smoothstep(.40, 1.9, depthM)));
    if (bedDetail > .005 && sPebbles > 0.0 && footprintM < 3.0) {
      mat2 rotate = mat2(.80, .60, -.60, .80);
      vec2 warped = vWorld.xz + 2.1 * vec2(bankPatch, vnoise12(vWorld.xz / 13.0 + 17.0));
      float shingle = smoothstep(-.85, -.05, grain) * (1.0 - smoothstep(.10, .65, footprintM));
      vec4 fine = textureGrad(tPebbles, warped / sPebbles, waterDx / sPebbles, waterDy / sPebbles);
      vec2 cobbleUv = rotate * warped / (6.5 * sPebbles);
      vec4 large = textureGrad(tPebbles, cobbleUv, rotate * waterDx / (6.5 * sPebbles), rotate * waterDy / (6.5 * sPebbles));
      float deposit = smoothstep(-.55, .18, grain) * smoothstep(.24, .72, bankPatch);
      float boulder = deposit * smoothstep(.33, .61, large.a) * (1.0 - smoothstep(.65, 3.0, footprintM));
      bedNormal = mix((fine.rg * 2.0 - 1.0) * shingle * .85,
        transpose(rotate) * (large.rg * 2.0 - 1.0) * 1.15, boulder);
      sediment *= mix(1.0, .65 + .56 * smoothstep(.16,.60,fine.a), shingle);
      sediment = mix(sediment, mix(pRockShade, pRockLit, .30 + .62 * large.a), boulder * .92);
    }
    #else
    float gravelBar = smoothstep(.38, .78, vnoise12(vWorld.xz / 95.0));
    float gravel = gravelBar * smoothstep(-8.0 - edgeM, -edgeM, bankM) * (1.0 - channel) * (1.0 - ice.y);
    float channelDepth = smoothstep(0.0, 20.0, bankM);
    #endif
    #else
    float waterCoverage = waterCoverageAt(uv);
    #ifdef INLAND_RIVER
    // Read the network and gravel banks directly from the ground atlas.
    // Channel coverage belongs to the opaque terrain pass.
    float channelCoverage = waterCoverage * (1.0 - ice.y);
    float channelFootprint = clamp(fwidth(channelCoverage), .015, .28);
    float channel = smoothstep(.40 - .5 * channelFootprint, .59 + .5 * channelFootprint, channelCoverage);
    // Exposed gravel occurs in patches. Keep vegetation and the local
    // ground colour up to the water on the remaining banks.
    float gravelBar = smoothstep(.38, .78, vnoise12(vWorld.xz / 95.0));
    float gravel = gravelBar * smoothstep(.33, .48, channelCoverage) * (1.0 - channel);
    float channelDepth = smoothstep(.44, .74, channelCoverage);
    waterCoverage = 0.0;
    #endif
    #endif
    #ifdef MAPPED_WATER_ONLY
    // A flat DEM patch is not evidence of water in a dry canyon. Only
    // explicitly mapped channel geometry can be wet under this policy.
    waterCoverage = 0.0;
    #endif
    #ifdef RIVER_SURFACE
    waterCoverage = 1.0;
    #endif
    bool water = waterCoverage > .5 && ice.y < 0.01;
    // Resolve derivatives before a water-only discard. Debug, glacier and
    // separated Direct passes retain the original binary appearance.
    float shoreFootprint = fwidth(waterCoverage);
    bool filterShore = uWaterOnly < .5 && uSeparateWater < .5 && uDebugMask == 0 && uDiag < .5 && ice.y <= 0.0;
    float waterAmount = waterAppearanceCoverage(waterCoverage, shoreFootprint, water ? 1.0 : 0.0, filterShore ? 1.0 : 0.0);
    float landDetail = shorelineDetailCoverage(waterCoverage, shoreFootprint, filterShore ? 1.0 : 0.0);
    if (uWaterOnly > 0.5 && !water) discard;
    bool paintWater = water && (uWaterOnly > .5 || uSeparateWater < .5);
    float paintWaterAmount = (uWaterOnly > .5 || uSeparateWater < .5) ? waterAmount : 0.0;
    float flowN = clamp(flow / 254.0, 0.0, 1.0);
    #ifdef FREE_TERRAIN_PIXELS
    surfacePixelShift = vec3(0.);
    vec3 pixelNormalDelta = vec3(0.);
    // Water, exposed shingle, glacier facets and diagnostic/clip passes
    // keep their own independently filtered surfaces.
    float pixelLand = (1. - ice.y) * (1. - smoothstep(0., .45, waterCoverage));
    #ifdef INLAND_RIVER
    pixelLand *= 1. - max(channel, gravel);
    #endif
    if (pixelLand > .001 && uWaterOnly < .5 && uDebugMask == 0 && uDiag < .5 && uClipBelow < -1e8) {
      vec2 shift = terrainPixelOffset(vWorld.xz, waterDx, waterDy, uPixelMotionScale, dist) * pixelLand;
      // Follow the local relief on cliff-side projections. The normal map
      // moves only the visible shading; habitat, occlusion and depth
      // continue to read the source at the actual fragment.
      surfacePixelShift = vec3(shift.x, -dot(sourceNormal.xz, shift) / max(.25, sourceNormal.y), shift.y);
      vec2 uvPerM = (1. - uTexel) / uGridExtent;
      vec2 nxzPixel = textureGrad(uSurface, uv + shift * uvPerM, waterDx * uvPerM, waterDy * uvPerM).rg * 2. - 1.;
      vec3 sampleNormal = normalize(vec3(nxzPixel.x, sqrt(max(0., 1. - dot(nxzPixel, nxzPixel))), nxzPixel.y));
      pixelNormalDelta = sampleNormal - sourceNormal;
    }
    #endif
    float h = vWorld.y;
    vec3 albedo;
    vec3 nShade = n;
    #ifdef FREE_TERRAIN_PIXELS
    nShade = normalize(nShade + pixelNormalDelta);
    #endif
    float rough = 0.85;
    #ifdef INLAND_RIVERBED
    float bareMineral = 0.0;
    #endif
    float snow01 = 0.0;
    float farCrownWeight = 0.0;
    vec3 farCrownNormal = vec3(0.0, 1.0, 0.0);
    if (uHasMaterial < 0.5) {
      albedo = mix(vec3(0.34), vec3(0.24), clamp(curv * 3.0, 0.0, 1.0));
      if (paintWater) albedo = mix(albedo, vec3(0.10, 0.13, 0.16), paintWaterAmount);
    } else {
      // Macro rock detail everywhere: vary tile phase continuously so the
      // two rotated scales do not stamp a recurring pattern on broad faces.
      #ifdef MATERIAL_FEATURE_CACHE
      vec3 detailPosition = cachedMaterialDetailPosition(vWorld);
      #else
      vec3 detailPosition = materialDetailPosition(vWorld);
      #endif
      // The near CC0 scan fades in only where a texel can still be resolved.
      Tri macro = triplanarRib(tRock, detailPosition, n, sRock, 0.0, 0.35);
      Tri macro2 = triplanarRib(tRock, detailPosition, n, sRock * 0.37, 1.1, 0.5);
      float nearFade = 1.0 - smoothstep(600.0, 2200.0, dist);
      // Skipped where it cannot contribute (nearFade 0): three fetches saved
      // on every distant pixel, the result identical.
      Tri near = Tri(vec3(0.0), 0.0, 0.5);
      #ifdef PIXEL_MATERIAL_SKIP
      near = triplanarWhen(tRockNear, vWorld, n, sRockNear, 0.4, !water && nearFade > 0.0);
      #else
      if (nearFade > 0.0) near = triplanar(tRockNear, vWorld, n, sRockNear, 0.4);
      #endif
      float detailFade = 1.0 - smoothstep(9000.0, 30000.0, dist);
      vec3 dn = (macro.dn * 1.3 + macro2.dn * 0.8 * (1.0 - smoothstep(2500.0, 9000.0, dist))) * detailFade + near.dn * 0.7 * nearFade * landDetail;
      float rh = mix(macro.h, macro2.h, 0.35);
      float breakup = vnoise12(vWorld.xz / 23.0) * 0.15 + rh;
      // Masks from the real surface.
      // Rock: cliffs (by slope, broken up by the rock's own relief and
      // pushed out of gullies), sharp convex crests, and bare ground above
      // the treeline. At 10-20 m DEM spacing, 35-45 degree slopes are still
      // mostly forested in wet mountain country, so the cliff band starts
      // near 47 degrees.
      float treeLine = rTreeline + (breakup - 0.5) * 220.0 + curv * 140.0;
      float alpine = smoothstep(treeLine - 50.0, treeLine + 350.0, h);
      // Edges kept ordered: a pack whose forest stops below 30 degrees
      // (tundra) would otherwise invert smoothstep and mark flats as rock.
      float cliff0 = max(40.0, rForestMaxSlope - 6.0);
      float rockMask = smoothstep(cliff0, max(cliff0 + 8.0, rForestMaxSlope + 10.0), slopeDeg + (rh - 0.5) * 16.0 - curv * 12.0);
      rockMask = max(rockMask, smoothstep(0.45, 0.9, -curv) * smoothstep(30.0, 44.0, slopeDeg) * 0.7);
      // Above the treeline, bare rock where it is steep or sharply convex;
      // gentle alpine ground stays meadow/tundra mat (a flat valley of
      // "rock" tiles its detail texture into a visible grid).
      rockMask = max(rockMask, alpine * smoothstep(20.0, 38.0, slopeDeg + (rh - 0.5) * 18.0 - curv * 10.0));
      float forestFloor = rForestFloor;
      #ifdef INLAND_RIVER
      float drainage = smoothstep(48.0, 160.0, flow);
      forestFloor -= 900.0 * drainage;
      #endif
      float forest = (1.0 - smoothstep(treeLine - 90.0, treeLine + 60.0, h))
        * (1.0 - smoothstep(rForestMaxSlope - 6.0, rForestMaxSlope + 4.0, slopeDeg))
        * smoothstep(forestFloor - 60.0, forestFloor + 60.0, h + (breakup - 0.5) * 200.0)
        * rForestDensity * ice.z;
      #ifdef INLAND_RIVER
      // Woods grow in stands (ForestCover.inlandStand, shared with the
      // placed instances): the mean canopy carries them beyond the corridor.
      float moisture = clamp((flow - 48.0) / 112.0, 0.0, 1.0);
      forest *= inlandStand(uForestSeed, vWorld.xz, rForestDensity, moisture, slopeDeg) * (1.0 - max(channel, gravel));
      #endif
      float snowLine = rSnowline + (breakup - 0.5) * 260.0 - curv * 180.0;
      float snow = smoothstep(snowLine, max(snowLine + 1.0, snowLine + (rSnowFull - rSnowline)), h);
      snow *= 1.0 - smoothstep(rSnowMaxSlope - 10.0, rSnowMaxSlope + 6.0, slopeDeg - max(curv, 0.0) * 25.0);
      // Ground between: meadow on gentle open slopes, soil/scree steeper,
      // moss along wet drainage.
      vec3 ground = mix(pMeadow, pSoil, smoothstep(18.0, 34.0, slopeDeg));
      // Drainage moss only where water actually runs: on filled flats the
      // D8 flow routing is an artefact of straight diagonal channels.
      ground = mix(ground, pMoss, rMossStrata.x * smoothstep(0.35, 0.75, flowN) * smoothstep(1.5, 5.0, slopeDeg) * (1.0 - rockMask));
      #ifdef INLAND_RIVER
      ground = mix(ground, pMoss, drainage * .22 * (1.0 - rockMask));
      #endif
      vec3 rockCol = mix(pRockShade, pRockLit, clamp(rh * 1.2 - 0.1 + curv * -0.25, 0.0, 1.0));
      rockCol = mix(rockCol, pRockWarm, rMossStrata.y * smoothstep(0.55, 0.9, macro2.h));
      rockCol = mix(rockCol, pLichen, 0.25 * (1.0 - rockMask) );
      // Water streaks: drainage darkens steep rock below where it gathers.
      rockCol *= 1.0 - 0.45 * smoothstep(0.25, 0.6, flowN) * smoothstep(35.0, 55.0, slopeDeg);
      // Rib shadows from the stretched detail height.
      rockCol *= 0.7 + 0.6 * macro.h;
      vec3 forestRay = normalize(cameraPosition - vRenderedWorld);
      // Inverse-map the view ray into the source canopy. Multiplying by
      // rise avoids division at the exactly flat opening (a vertical ray).
      if (uLandRise.x > 0.0) {
        float rise = 1.0 - uLandRise.x;
        forestRay = normalize(vec3((cameraPosition.x - unlowered.x) * rise,
          cameraPosition.y - mix(uLandRise.y, unlowered.y, rise),
          (cameraPosition.z - unlowered.z) * rise));
      }
      float forestDist = length(cameraPosition - vRenderedWorld);
      vec3 forestCol = mix(pForestNear, pForestFar, smoothstep(1500.0, 12000.0, forestDist));
      #ifdef FOREST_DEBUG
        forestCol = vec3(0.0, 1.0, 0.0);
      #endif
      // Forest gaps are shaded understory, with a restrained ground tint.
      // Keep the existing forest mask: open slopes, treeline and ice stay open.
      vec3 understory = forestUnderstory(forestCol, ground);
      // cameraPosition is supplied by Three for the actual draw camera,
      // including the lake reflection. The habitat mask remains unchanged.
      float forestCap=uFarForest.w>=8.?35.:1e9;
      vec2 meanCrown = meanForestCrown(treeLine - h, slopeDeg, uFarForest.z, forestCap);
      float placement = forestPlacementCoverage(vUv, uTourEye.w);
      float cover = expectedForestCover(forest, meanCrown, n, forestRay)
        * (1.0 - (1.0 - farForestMix(forestDist, uFarForest.xy))
          * placement);
      float habitat = rForestDensity > 0.0 ? clamp(forest / rForestDensity, 0.0, 1.0) : 0.0;
      // Soil and rock share the shaded floor: rock cannot overwrite it later.
      #if defined(INLAND_RIVER) && defined(PIXEL_MATERIAL_SKIP)
      // Broad, eroded folds carry the light beyond the last individually
      // resolved trees. The same field breaks up both treeline and scree.
      // Fixed world metres and derivative fading keep a low pass stable.
      vec2 foldXZ = vec2(.81 * vWorld.x + .59 * vWorld.z, .81 * vWorld.z - .59 * vWorld.x);
      float valley = vnoise12(foldXZ / 510.);
      float plane = vnoise12(foldXZ / vec2(103., 285.) + vec2(valley * 3., 0.));
      float resolve = 1. - smoothstep(52., 240., max(length(waterDx), length(waterDy)));
      float rib = mix(valley, plane, resolve * .82);
      float shelves = smoothstep(.26, .39, rib) + smoothstep(.56, .64, rib);
      float bedrock = smoothstep(9., 32., slopeDeg + 11. * (valley - .5));
      ground = mix(ground, pMoss, .21 * smoothstep(.35, .65, valley) * (1. - alpine));
      ground *= .79 + .15 * shelves;
      rockMask = max(rockMask, bedrock * (.42 + .47 * smoothstep(.37, .64, rib)));
      rockCol *= .65 + .27 * shelves;
      habitat *= .6 + .4 * smoothstep(.22, .51, rib);
      snow *= 1. - .26 * bedrock * (1. - smoothstep(.24, .45, rib));
      #endif
      vec3 openGround = mix(ground, rockCol, rockMask);
      // Average the profile's base occlusion and tip lift from shadeTree.
      vec3 crownLit = forestCol * .78;
      vec2 pixelDx=dFdx(vWorld.xz), pixelDy=dFdy(vWorld.xz);
      vec4 dotFootprint=farDotFootprint(forestRay,n,forestCap,pixelDx,pixelDy);
      float dots=water?0.:farDotWeight(forestDist,dotFootprint,min(forestCap,32.*uFarForest.z))*landDetail;
      // Outside placed instances, the mean canopy owns this same stand.
      // Projected source dots may still replace it where they resolve.
      dots = max(dots, (1.0 - placement) * farDotWeight(max(forestDist, uFarForest.y), dotFootprint, min(forestCap,32.*uFarForest.z)) * landDetail);
      #ifdef CANOPY_SUMMARY
      // Tiny local crowns retain the live mean canopy instead of running
      // the individual-root/profile search below its projected resolution.
      dots *= canopySummaryWeight(meanCrown, dotFootprint.x);
      #endif
      vec3 dotNormal=vec3(0.,1.,0.);float dotCrownWeight=0.;
      if(dots>0. && forest>0.) {
        vec4 painted=farTreeDots(vRenderedWorld,forestRay,n,sourceNormal,degrees(acos(clamp(sourceNormal.y,0.,1.))),forestCap,pixelDx,pixelDy,forestCol,dotNormal);
        // Blend covered contributions: empty painted gaps cannot dim the
        // remaining mean crown colour or turn its normal toward the sky.
        float meanWeight=cover*(1.-dots), paintedWeight=painted.a*dots;
        cover=meanWeight+paintedWeight;
        crownLit=(crownLit*meanWeight+painted.rgb*paintedWeight)/max(cover,.000001);
        dotCrownWeight=paintedWeight/max(cover,.000001);
      }
      albedo = mix(openGround, mix(understory, crownLit, cover), habitat);
      float crowns = cover * habitat;
      farCrownWeight = crowns * (1.0 - snow) * (1.0 - ice.y) * (1.0 - waterAmount);
      vec3 towardEyeHorizontal = vec3(forestRay.x, 0.0, forestRay.z);
      towardEyeHorizontal /= max(length(towardEyeHorizontal), .00001);
      farCrownNormal = normalize(mix(normalize(towardEyeHorizontal * .6 + vec3(0.0, .5, 0.0)),dotNormal,dotCrownWeight));
      // Two snow scales at unrelated sizes and angles: a single 60 m tile
      // repeats visibly as a grid across a wide snowy flat.
      #ifdef PIXEL_MATERIAL_SKIP
      Tri sn = triplanarWhen(tSnow, detailPosition, n, sSnow, 0.7, !water && snow > 0.0);
      Tri sn2 = triplanarWhen(tSnow, detailPosition, n, sSnow * 3.7, 2.1, !water && snow > 0.0);
      #else
      Tri sn = triplanar(tSnow, detailPosition, n, sSnow, 0.7);
      Tri sn2 = triplanar(tSnow, detailPosition, n, sSnow * 3.7, 2.1);
      #endif
      sn.h = mix(sn.h, sn2.h, 0.5);
      sn.dn = mix(sn.dn, sn2.dn, 0.5);
      // Fade skipped Pixel detail to its neutral return before !water
      // changes. No near/snow fetch is added on the sourced wet side.
      sn.h = mix(.5, sn.h, landDetail);
      sn.dn *= landDetail;
      vec3 snowCol = mix(pSnowShade, pSnow, 0.7 + 0.3 * sn.h);
      albedo = mix(albedo, snowCol, snow);
      // Detail normal: rock gets the full detail, forest the crowns, snow
      // its own ripples.
      vec3 detail = dn * mix(0.15, 1.0, rockMask) * (1.0 - crowns);
      detail = mix(detail, sn.dn * 0.4, snow);
      if (uCinematic.x > .5) {
        // At a broad pixel footprint, geological faces carry the shape.
        float footprint = max(length(dFdx(detailPosition)), length(dFdy(detailPosition)));
        detail *= mix(1.0, .68, smoothstep(6.0, 40.0, footprint));
      }
      nShade = normalize(n + detail);
      #ifdef FREE_TERRAIN_PIXELS
      nShade = normalize(n + detail + pixelNormalDelta);
      #endif
      // The ground's normal lowers with the rise; the painted crowns keep
      // the complete range's, as the mesh trees do.
      nShade = gradNormal(nShade, vRiseGrad.xyz);
      nShade = normalize(mix(nShade, farCrownNormal, farCrownWeight));
      rough = mix(mix(0.9, macro.b, rockMask), 0.6, snow);
      #ifdef INLAND_RIVERBED
      bareMineral = mix(rockMask * (1.0 - snow) * (1.0 - crowns), max(0.0, grain), gravel);
      #endif
      snow01 = snow;
      if (paintWater) {
        float depthMix = smoothstep(.5, .98, waterCoverage);
        albedo = mix(albedo, mix(pWater, pWaterDeep, depthMix), paintWaterAmount);
        nShade = normalize(mix(nShade, vec3(0.0, 1.0, 0.0), paintWaterAmount));
        rough = mix(rough, mix(.28, .12, depthMix), paintWaterAmount);
      }
      if (uDebugMask == 1) { outColor = vec4(rockMask, crowns, snow, 1.0); if (water) outColor = vec4(0.0, 0.6, 1.0, 1.0); return; }
      if (uDebugMask == 2) { outColor = vec4(vec3(slopeDeg / 90.0), 1.0); return; }
    }
    #ifdef INLAND_RIVER
    #ifdef INLAND_RIVERBED
    albedo = mix(albedo, sediment * mix(.72, 1., smoothstep(0., 6., -bankM)), gravel);
    if (gravel > .005 && dot(bedNormal, bedNormal) > .00001) {
      vec3 stoneNormal = gradNormal(normalize(n + vec3(bedNormal.x, 0.0, bedNormal.y)), vRiseGrad.xyz);
      nShade = normalize(mix(nShade, stoneNormal, gravel));
    }
    #else
    vec3 wetGravel = min(albedo, mix(albedo, pRockLit, .25)) * .7;
    albedo = mix(albedo, wetGravel, gravel);
    #endif
    #endif
    // The rise (LandRise.js) lowers what stands above the eye. Rock, snow
    // and forest above keep the full-height slopes they were placed on; the
    // light and the silhouette ink see the lowered surface (the material
    // path carried nShade through before mixing in the crowns).
    if (waterAmount < 1.0) {
      if (uHasMaterial < 0.5) {
        vec3 groundNormal = gradNormal(nShade, vRiseGrad.xyz);
        nShade = waterAmount > 0.0 ? normalize(mix(groundNormal, nShade, waterAmount)) : groundNormal;
      }
      vec3 groundGeology = gradNormal(geologicalNormal, vRiseGrad.xyz);
      geologicalNormal = waterAmount > 0.0 ? normalize(mix(groundGeology, geologicalNormal, waterAmount)) : groundGeology;
    }
    // Ice detail is fixed to the lobe. Longitudinal debris bands curve
    // gently, while transverse crevasses open across the flow. Neither
    // feature swims with the camera or expands on every drum hit.
    if (ice.y > 0.0) {
      vec2 axis = normalize(uGlacierEnd - uGlacierStart);
      vec2 rel = vWorld.xz - uGlacierStart;
      float along = dot(rel, axis), across = dot(rel, vec2(-axis.y, axis.x));
      float crackPhase = along / 105.0 + 0.75 * sin(across / 230.0) + 1.6 * vnoise12(vWorld.xz / 260.0);
      float crackEdge = abs(fract(crackPhase) - 0.5);
      float aa = max(0.008, fwidth(crackPhase));
      float crack = 1.0 - smoothstep(0.018, 0.018 + aa, crackEdge);
      // Once many fissures fall inside a pixel, preserve their mean area
      // instead of broadening each dark line into a distant zebra stripe.
      crack = mix(crack, 0.04, smoothstep(0.15, 0.5, aa));
      crack *= smoothstep(0.2, 0.55, vnoise12(vec2(across / 310.0, along / 650.0)));
      float debris = pow(0.5 + 0.5 * sin(across / 145.0 + sin(along / 1350.0)), 18.0);
      float grain = vnoise12(vWorld.xz / 55.0);
      vec3 iceColor = mix(vec3(0.42, 0.66, 0.78), vec3(0.84, 0.93, 0.98), grain * 0.5 + 0.5);
      iceColor = mix(iceColor, vec3(0.025, 0.09, 0.14), crack * 0.8);
      iceColor = mix(iceColor, vec3(0.10, 0.12, 0.12), debris * 0.38);
      albedo = mix(albedo, iceColor, ice.y);
      nShade = normalize(mix(nShade, gradNormal(iceNormal, vRiseGrad.xyz), ice.y));
      rough = mix(rough, 0.3, ice.y);
    } else if (uGlacierEnabled > 0.5 && ice.z < 1.0 && waterAmount < 1.0) {
      // Newly exposed ground stays dark and wet before its canopy returns.
      albedo = mix(mix(albedo * 0.58, albedo, ice.z), albedo, waterAmount);
    }
    // Wet receivers are the same surfaces at a lower roughness: their
    // shine is the specular lobe below sharpening, not a separate layer.
    if (waterAmount < 1.0) {
      albedo *= 1.0 - uStorm.w * .18 * (1.0 - waterAmount);
      #ifdef INLAND_RIVERBED
      // Rain darkens porous soil and foliage without turning their slopes
      // into mirrors. Exposed mineral faces can retain a coherent film.
      float wetRock = max(bareMineral, ice.y);
      float wetRough = max(mix(.72, .33, wetRock), rough * mix(.82, .50, wetRock));
      #else
      float wetRough = max(.22, rough * .4);
      #endif
      rough = mix(rough, wetRough, uStorm.w * (1.0 - waterAmount));
    }
    // Canopy is matte; sub-pixel normal variation widens the lobe so the
    // detail normals cannot sparkle at distance (specular anti-aliasing).
    rough = terrainRoughness(mix(rough, .95, farCrownWeight), nShade);
    // Direct light reaches a point only above its baked horizon (broad
    // geographic relief; TerrainOcclusion.js). Sky fill is not shadowed.
    float sunVis = sunHorizonVisibility(vUv, stretchedLight(uLightDir, 1.0 + vRiseGrad.y));
    // Light: the celestial as a soft wrap-diffuse key, sky hemisphere fill,
    // occlusion from curvature and drainage (gullies sit in shade).
    float wrap = mix(0.18, 0.3, farCrownWeight);
    // A shadowed slope still receives the key's light scattered by the air
    // and bounced off the lit relief around it (warm, directional), not only
    // the cold sky fill: keep a residual share so relief reads in shadow.
    float key = max((dot(nShade, uLightDir) + wrap) / (1.0 + wrap), 0.0) * mix(${SHADOW_RESIDUAL.toFixed(2)}, 1.0, sunVis);
    if (uCinematic.x > .5 && waterAmount < 1.0) {
      float landWrap = mix(uCinematic.w, uCinematic.w + .10, farCrownWeight);
      float landKey = max((dot(nShade, uLightDir) + landWrap) / (1.0 + landWrap), 0.0) * mix(uCinematic.z, 1.0, sunVis);
      key = mix(landKey, key, waterAmount);
    }
    // The opening relief shares the physical key. A dormant direction
    // must not change even its neutral surface shading during a gap.
    float keyOn = step(1e-10, dot(uLightColor, uLightColor));
    key *= keyOn;
    vec3 Vs = normalize(uCameraPos - vRenderedWorld);
    // Dielectric response: Fresnel-weighted GGX for the key, and the
    // energy it reflects is no longer also diffused.
    vec2 spec = terrainSpecular(nShade, Vs, uLightDir, rough, materialF0(snow01, ice.y));
    key *= 1.0 - spec.y;
    float ao = clamp(1.0 - max(curv, 0.0) * 0.55 - flowN * 0.12, 0.35, 1.0);
    // Sky radiance: the displayed sky colours are radiance, and a surface
    // integrates the hemisphere, hence the scale.
    float opening = stormOpening(vRenderedWorld);
    float receiverShadow = waterAmount >= 1.0 ? 1.0 : mix(stormShadow(opening), 1.0, waterAmount);
    float ambientScale = waterAmount >= 1.0 ? uAmbientScale : mix(stormAmbient(uAmbientScale, uMoonAmbientScale, opening), uAmbientScale, waterAmount);
    vec3 hemi = mix(uSkyHorizon * 0.55, uSkyZenith, 0.5 + 0.5 * nShade.y) * ambientScale;
    if (uCinematic.x > .5 && waterAmount < 1.0) hemi = mix(cinematicFill(hemi, key), hemi, waterAmount);
    if (waterAmount < 1.0) hemi = mix(receiverFill(hemi, uReceiverFillMin), hemi, waterAmount);
    // Water keeps the open sky's key under fair-weather cloud shadows.
    // Keep that original source-wet skip, easing dry ground to its open
    // sky value before the boundary rather than evaluating clouds on water.
    float moonTransmission = water && uCloudMode > 0.5 ? 1.0 : celestialCloudTransmission(vRenderedWorld, uLightDir);
    if (filterShore && uCloudMode > 0.5) moonTransmission = mix(1.0, moonTransmission, landDetail);
    vec3 lit = albedo * (hemi * ao + uLightColor * moonTransmission * key * mix(0.85, 1.0, ao) * receiverShadow);
    if (uCinematic.x > .5 && waterAmount < 1.0) {
      lit = albedo * (hemi * ao + mix(cinematicKey(uLightColor), uLightColor, waterAmount) * moonTransmission * key * mix(0.85, 1.0, ao) * receiverShadow);
    }
    float summitOpening = summitLight(vRenderedWorld) * sunVis * (1.0 - waterAmount);
    lit += albedo * uLightColor * (moonTransmission * key * receiverShadow * summitOpening);
    // Broken cloud transmits the real solar key in broad moving swathes
    // across wet receivers; world coordinates keep them fixed to the land.
    // Between the swathes the last of the cloud still shades the land, and
    // wet rock and grass shine back toward the sun.
    lit += albedo*uLightColor*moonTransmission*key*uStorm.z*opening*.85;
    // The key's reflection, through the same cloud, storm opening and
    // horizon as its diffuse light; rain on the lens (squall) mutes it.
    float specLight = 0.0;
    if (waterAmount < 1.0) {
      float keyGain = (1.0 - uStorm.z * (1.0 - opening) * .5) + uStorm.z * opening * .85;
      // A canopy is a volume of needles, not a facet: its crowns shadow
      // their own glancing reflection, so it keeps only a trace.
      specLight = spec.x * sunVis * keyOn * moonTransmission * (keyGain + summitOpening * receiverShadow) * (1.0 - .75 * uStorm.y) * (1.0 - .9 * farCrownWeight);
      specLight *= 1.0 - waterAmount;
      lit += uLightColor * specLight;
    }
    if (uDebugMask == 3) { outColor = vec4(albedo * 4.0, 1.0); return; }
    if (uDebugMask == 4) { outColor = vec4(hemi * ao * 0.5, 1.0); return; }
    if (uDebugMask == 5) { outColor = vec4(vec3(key), 1.0); return; }
    if (uDebugMask == 6) { outColor = vec4(vec3(rough), 1.0); return; }
    if (uDebugMask == 7) { outColor = vec4(linearToSrgb(tonemap(uLightColor * specLight * uExposure)), 1.0); return; }
    if (uDebugMask == 8) { outColor = vec4(vec3(sunVis), 1.0); return; }
    vec3 V = normalize(uCameraPos - vRenderedWorld);
    #ifdef INLAND_RIVER
    if (channel > 0.0) {
      vec3 shallows = vec3(.022, .108, .134);
      #ifdef INLAND_RIVERBED
      float bedLight = clamp(1.0 + .6 * dot(bedNormal, uLightDir.xz), .48, 1.37);
      shallows = sediment * vec3(.48,.59,.51) * bedLight + vec3(.012,.040,.042);
      #endif
      vec3 pool = vec3(.012, .080, .111);
      vec3 day = hemi * .75 + uLightColor * (.22 + .32 * sunVis) * moonTransmission;
      // An analytic sheen preserves the water read in distant oblique views.
      float grazing = 1.0 - clamp(V.y, 0.0, 1.0);
      // Vary the reflected sky in small, irregular patches. At projected
      // footprints larger than a patch, use its mean reflectance.
      float footprintM = max(length(waterDx), length(waterDy));
      float resolved = 1.0 - smoothstep(3.0, 14.0, footprintM);
      float ripple = (vnoise12(vWorld.xz / 22.0) - .5) * resolved;
      float reach = vnoise12(vWorld.xz / 140.0);
      float sheen = .095 + .035 * reach + .027 * ripple;
      vec3 stillWater = mix(shallows, pool, channelDepth) * day
        + uSkyHorizon * (.025 + sheen * grazing * grazing);
      #ifdef INLAND_RIVERBED
      if (bank.a > .005) {
        // A steep or supercritical reach entrains air. Let its crests move
        // down the drawn slope; unresolved flecks converge to their mean.
        // A bounded displacement keeps long playback from amplifying
        // facet normals into repeating chevrons across a rapid.
        vec2 pulse = vec2(sin(.81 * uTime + reach * 3.4), cos(.67 * uTime + reach * 4.6));
        vec2 drift = vWorld.xz + 1.9 * pulse;
        float pockets = vnoise12(drift / 27.0 + vec2(reach, -reach) * 1.7);
        float crests = .60 * vnoise12(drift / 4.2 + pockets) + .40 * pockets;
        float toe = .03 + .85 * smoothstep(.44, .80, crests) * smoothstep(.24, .61, pockets);
        float aeration = mix(.23, toe, resolved);
        #ifdef INLAND_FALL_FRAME
        if (fall.y > .001) {
          float sheet = fall.y * (1.0 - smoothstep(.80, .985, iceNormal.y));
          float threads = fallThreads(fall.x, vWorld.y, fallFootprintM);
          aeration = mix(aeration, mix(.44, .09 + .73 * threads, resolved), sheet);
        }
        #endif
        aeration *= bank.a;
        vec3 foamLight = uSkyHorizon * .22 + day * .72;
        stillWater = mix(stillWater, vec3(.68,.79,.80) * foamLight, clamp(aeration, 0.0, 1.0));
      }
      #endif
      lit = mix(lit, stillWater, channel);
    }
    #endif
    float waterFres = 0.0, paw = 0.0;
    vec2 waterSwell = vec2(0.0);
    if (paintWater && uHasMaterial > 0.5) {
      // Rain stipples the whole lake while the squall is over it.
      paw = max(catsPaw(vWorld.xz), uStorm.x * 0.75);
      waterSwell = waterSlope(vWorld.xz, uTime, waterDx, waterDy);
      #ifdef RIVER_SURFACE
      waterSwell = riverSlope(riverPhase.xy, riverWidth.xy);
      #endif
      waterSwell += waterAccentSlope(vWorld.xz, waterDx, waterDy);
      vec2 ripple = waterSwell * waterMusicRoughness(paw, uWaterMusic.x, uWaterMusic.y);
      vec3 waterNormal = normalize(vec3(ripple.x, 1.0, ripple.y));
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(vec3(0.0, 1.0, 0.0), V), 0.0), 5.0);
      // Rough water reflects less, so a cat's paw reads as a darker patch.
      fres *= 1.0 - 0.35 * paw;
      waterFres = fres;
      vec3 halfVector = uLightDir + V;
      vec3 H = halfVector / max(length(halfVector), 1e-10);
      float glint = waterGlint(dot(H, waterNormal), rWaterGlintGain, dot(uLightColor, uLightColor));
      glint += waterMusicGlint(dot(H, waterNormal), uWaterMusic.z, dot(uLightColor, uLightColor)) * min(1.0, rWaterGlintGain);
      // The water mirrors the sky above the far shore, not only its pale
      // horizon band (an all-horizon mirror turned broad lakes into a flat
      // white sheet): the reflected ray's height picks the band.
      vec3 skyReflect = skyReflectAt(reflect(-V, waterNormal).y);
      // With the captured sky backdrop bound (lakes and rivers alike), the
      // sky arrives with it below instead, so it is not counted twice.
      float skyHere = fres * (1.0 - uBackdropAmount);
      lit = mix(lit, skyReflect * rWaterSkyMix, skyHere * paintWaterAmount) + uLightColor * glint * moonTransmission * paintWaterAmount;
      // Treble catches the resolved crests, especially in disturbed water.
      // It borrows the available light rather than emitting a white wash.
      float crest = smoothstep(.55, 1.05, length(waterSwell));
      lit += (uSkyHorizon * .12 + uLightColor * .025 * moonTransmission)
        * crest * uWaterMusic.z * (.25 + .75 * paw) * paintWaterAmount;
      #ifdef RIVER_SURFACE
      // Gentle advected surface variation remains readable under ambient
      // light. Filtered-out ripples retain their mean rather than flashing.
      lit *= riverCurrentTone(riverPhase.z, 1.0 - smoothstep(.35, 1.2, riverWidth.z));
      #endif
    }
    // The pulses reach the actual forest floor, gullies and water, and
    // travel through exactly the same air as the rest of the landscape.
    float wetLight = paintWaterAmount;
    #ifdef INLAND_RIVER
    wetLight = max(wetLight, channel);
    #endif
    float ridgeLight = smoothstep(.01, .25, -curv);
    float valleyLight = max(flowN, smoothstep(.02, .31, curv));
    float lightFacing = abs(dot(geologicalNormal, V));
    lit += terrainMusicLight(vWorld.xz, dist, lightFacing, ridgeLight, max(valleyLight, wetLight))
      * (1. + wetLight * uWaterMusic.z);
    lit += electricalCrest(vWorld.xz, ridgeLight, 1. - smoothstep(.03, .22, lightFacing))
      * (1. - wetLight);
    // Aerial perspective, applied once here and nowhere else.
    float heightTerm = exp(-max(0.0, vRenderedWorld.y - uCameraPos.y * 0.25) * uAirHeightFalloff);
    float air = 1.0 - exp(-dist * uAirDensity * (0.35 + 0.65 * heightTerm));
    // Air is the displayed sky colour; bring it into the exposed domain so
    // distant terrain converges on the sky the 2D painter draws behind it.
    // Valley mist first (it sits in the near and middle air), then the
    // distance air over everything, mist included.
    vec3 neutral = vec3(.42) * (.45 + .55 * key);
    vec3 physical = mix(neutral, tonemap(lit * uExposure), uNarrative.z);
    if (uCinematic.x > .5) physical = cinematicGrade(physical);
    physical = mix(physical, mix(neutral, physical, uNarrative.w), ice.y > .01 ? 1.0 : waterAmount);
    #if defined(INLAND_RIVER) && defined(PIXEL_MATERIAL_SKIP)
    // Blue skylight in shaded tributaries, warm reflected light on
    // sun-facing facets. Keep the water and sky on their own palettes.
    float lastLight = 1. - smoothstep(.06, .56, abs(uLightDir.y));
    vec3 ambient = vec3(.018, .021, .043) + lastLight * vec3(.031, .009, .006);
    float shadeFloor = 1. - smoothstep(.0, .16, dot(physical, vec3(.21, .72, .07)));
    physical += (ambient * .34 * shadeFloor + vec3(.065, .016, .003) * lastLight
      * max(0., dot(geologicalNormal, uLightDir))) * (1. - waterAmount);
    #endif
    vec3 color = mix(uSkyHorizon, physical, uNarrative.x);
    float mistCrown;
    float mist = mistAmount(uCameraPos, vRenderedWorld, mistCrown) * uNarrative.y;
    if (uCinematic.x > .5) {
      mist = cinematicMistAmount(mist, dist, uMistFill);
      air = cinematicAirAmount(dist, heightTerm, uAirDensity);
    }
    vec3 mistColor = mistColorAt(uCameraPos, vRenderedWorld);
    vec3 airColor = uAirColor;
    if (uCinematic.x > .5) {
      mistColor = cinematicMistColor(mistColor, uSkyZenith, dist);
      mistColor = mix(mistColor, uMistColor, mistCrown);
      airColor = cinematicMistColor(airColor, uSkyZenith, dist);
    }
    // Mist glows toward the key light (forward scatter), through the same
    // cloud as the key; the squall's deck swallows it. Mist only, not air.
    mistColor = min(mistColor + uLightColor * 0.07 * mistPhase(normalize(vRenderedWorld - uCameraPos), uLightDir)
      * (1.0 - uStorm.x) * moonTransmission, vec3(0.9));
    color = mix(color, mistColor, mist);
    // Under a cloud sea the lake's mirror and glints are hidden with it.
    float clear = 1.0 - mist * uMistFill;
    color = mix(color, airColor, clamp(air, 0.0, 0.96) * uNarrative.y);
    color = mix(color, rainColor(), rainVeil(vRenderedWorld, dist) * 0.8 * uNarrative.y);
    // The lake mirrors the ground above it. The mirror image already holds
    // the air along its own (longer) path, so it replaces the water's colour
    // by the water's reflectance, as the sky reflection did in lit. Groove
    // and kicks shiver it in horizontal bands; a cat's paw breaks it up.
    // Groove and kicks still set the shiver amount (uMirrorRipple).
    float shiverGain = uMirrorRipple * 1.6 * (1.0 + 3.0 * paw) * (1.0 + .4 * uWaterMusic.x + .35 * uWaterMusic.y)
      * mix(1.0, .35, smoothstep(600.0, 7000.0, dist));
    // The backdrop, met by the view ray reflected off flat water (it is far
    // enough away to treat as the sky). Seen from high above, the true
    // reflection of distant ranges lies beyond the far shore; magical
    // naturalism lowers the reflected ray (MIRROR_LIFT, as the mirror
    // camera does) so the water holds them.
    #define LOWERED_RAY(ray) normalize(vec3((ray).x, abs((ray).y) * ${MIRROR_LIFT.toFixed(3)}, (ray).z))
    #ifndef RIVER_SURFACE
    if (paintWater && (uBackdropAmount > 0.0 || uMirrorAmount > 0.0)) {
      // The reflection wavers with the surface itself: the same world-fixed
      // swells (not screen rows) displace it, more in a cat's paw, and less
      // with distance as the waves shrink on screen.
      vec2 shiver = vec2(0.3 * waterSwell.x, waterSwell.y) * shiverGain;
      // The sky backdrop first (bound on every rung that keeps it, with or
      // without a mirror), then the ground mirrored over it as it fades in.
      vec3 mirrored = vec3(0.0);
      float have = 0.0;
      if (uBackdropAmount > 0.0) {
        vec4 bc = uViewProj * vec4(uCameraPos + LOWERED_RAY(normalize(vRenderedWorld - uCameraPos)) * 60000.0, 1.0);
        mirrored = srgbToLinear(texture(uBackdrop, clamp(bc.xy / bc.w * 0.5 + 0.5 + shiver, vec2(0.001), vec2(0.999))).rgb);
        have = uBackdropAmount;
      }
      vec4 mc = uMirrorMatrix * vec4(vRenderedWorld, 1.0);
      if (uMirrorAmount > 0.0 && mc.w > 0.0 && abs(vWorld.y - uMirrorLevel) < 3.0) {
        vec4 m = texture(uMirror, clamp(mc.xy / mc.w + shiver, vec2(0.001), vec2(0.999)));
        float ground = m.a * uMirrorAmount;
        if (m.a > 0.004) mirrored = mix(mirrored, srgbToLinear(m.rgb / m.a), have > 0.0 ? ground : 1.0);
        have = max(have, ground);
      }
      // Stiller and glossier than physical water: a lake seen from high
      // above still holds its shores (magical naturalism, like the lift).
      // The floor keeps a believable shore relationship from a high camera
      // (physical water would show almost none); a cat's paw roughens it.
      float reflectance = clamp(${WATER_REFLECT_FLOOR.toFixed(3)} + ${(1 - WATER_REFLECT_FLOOR).toFixed(3)} * waterFres, 0.0, 0.88) * (1.0 - 0.4 * paw);
      // A phrase opens a little more mirror between passing crests; the
      // shoreline coverage, depth and real reflected image stay unchanged.
      reflectance = min(.88, reflectance + (.035 * uWaterMusic.x + .025 * uWaterMusic.w)
        * smoothstep(.2, .8, abs(waterSwell.y)));
      color = mix(color, mirrored * 0.9, reflectance * smoothstep(.5, .9, waterCoverage) * have * clear * uNarrative.z * uNarrative.w * paintWaterAmount);
    }
    #else
    // Descending reaches have no single planar lake reflection: a river
    // holds only the captured sky, its shiver stretched along the current.
    if (paintWater && uBackdropAmount > 0.0) {
      vec4 a = uViewProj * vec4(vRenderedWorld, 1.0);
      vec2 flow = normalize(vRiverDirection);
      vec4 b = uViewProj * vec4(vRenderedWorld + vec3(flow.x, 0.0, flow.y) * 10.0, 1.0);
      vec2 along = b.xy / b.w - a.xy / a.w;
      along = dot(along, along) > 1e-12 ? normalize(along) : vec2(0.0, 1.0);
      vec2 shiver = (along * waterSwell.x + vec2(-along.y, along.x) * 0.2 * waterSwell.y) * shiverGain;
      vec4 bc = uViewProj * vec4(uCameraPos + LOWERED_RAY(normalize(vRenderedWorld - uCameraPos)) * 60000.0, 1.0);
      vec3 skyImage = srgbToLinear(texture(uBackdrop, clamp(bc.xy / bc.w * 0.5 + 0.5 + shiver, vec2(0.001), vec2(0.999))).rgb);
      float reflectance = clamp(${WATER_REFLECT_FLOOR.toFixed(3)} + ${(1 - WATER_REFLECT_FLOOR).toFixed(3)} * waterFres, 0.0, 0.88) * (1.0 - 0.4 * paw);
      color = mix(color, skyImage * 0.9, reflectance * smoothstep(.5, .9, waterCoverage) * uBackdropAmount * clear * uNarrative.z * uNarrative.w * paintWaterAmount);
    }
    #endif
    // A narrow physical silhouette supplies the main opening ink. Sparse
    // source-space hints are drawn separately against this same depth.
    float facing = abs(dot(geologicalNormal, V));
    float aa = max(.008, fwidth(facing));
    float edge = 1.0 - smoothstep(.02 - aa, .02 + aa, facing);
    color = mix(color, vec3(0.0), edge * uNarrativeInk);
    float oceanOpening = openingOcean01(1.0 - uLandRise.x);
    vec3 outputColor = linearToSrgb(color);
    if (oceanOpening > 0.0) outputColor = mix(outputColor,
      openingOceanDisplay(vRenderedWorld, cameraPosition, pWater, uSkyHorizon, uAirColor, uAirDensity), oceanOpening);
    // Only the source boundary fades during the wide build overview; the
    // interior keeps its contrast and the complete scene is unchanged.
    float sourceEdge = 0.0;
    if (uLandRise.x > .3) sourceEdge = (1.0 - smoothstep(.5, .7, 1.0 - uLandRise.x))
      * (1.0 - openingSourceCoverage(vUv, uTourEye.w));
    if (sourceEdge > 0.0 && uDebugMask == 0 && uDiag < .5 && uWaterOnly < .5) outputColor = mix(outputColor,
      openingOceanDisplay(vRenderedWorld, cameraPosition, pWater, uSkyHorizon, uAirColor, uAirDensity), sourceEdge);
    #ifdef PIXEL_MATERIAL_SKIP
    outputColor = terrainPigment(outputColor, dist);
    #endif
    outColor = vec4(outputColor, 1.0);
    if (uDiag > 0.5) outColor = vec4(1.0, 0.0, 1.0, 1.0);
  }
`;

export const DEPTH_FRAG = /* glsl */`
  precision highp float;
  uniform float uClipBelow;
  in vec3 vRenderedWorld;
  out vec4 outColor;
  void main() { if (vRenderedWorld.y < uClipBelow) discard; outColor = vec4(0.0); }
`;

export const FEATURE_FRAG = /* glsl */`
  precision highp float;
  uniform float uNarrativeInk;
  out vec4 outColor;
  void main() { if (uNarrativeInk < .005) discard; outColor = vec4(0.0, 0.0, 0.0, uNarrativeInk); }
`;

/** The forest's gust-front slots, all idle. */
export function gustUniforms() {
  return { uGustAge: { value: new Array(GUST_FRONTS).fill(GUST_IDLE_SEC) },
    uGustAmp: { value: new Array(GUST_FRONTS).fill(0) }, uGustDir: { value: new Array(GUST_FRONTS).fill(1) } };
}

/** Preserve the forest gust values in the terrain fragment's packed array. */
export function syncGustUniforms(u) {
  for (let i = 0; i < GUST_FRONTS; i++) {
    u.uWaterGust.value[i].set(u.uGustAge.value[i], u.uGustAmp.value[i], u.uGustDir.value[i]);
  }
}

/** The current frozen effects frame owns all water response. Clearing every
 * slot also removes a prior view's attacks on silence, seeks or score loss. */
export function syncWaterMusicUniforms(u, effects) {
  const unit = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  u.uWaterMusic.value.set(.7 * unit(effects?.bass) + .3 * unit(effects?.energy), unit(effects?.kick),
    // Hats add fine sparkle only; their accents keep out of the wave slots.
    .65 * unit(effects?.treble) + .75 * unit(effects?.snare) + .45 * unit(effects?.hat) + .2 * unit(effects?.melody), unit(effects?.lift));
  const accents = Array.isArray(effects?.accents) ? effects.accents.slice(0, 64).filter(a => a && Number.isFinite(a.ageSec)
    && a.ageSec >= 0 && a.ageSec < 4 && unit(a.strength) > 0 && ['kick', 'snare', 'melody'].includes(a.kind))
    .sort((a, b) => a.ageSec - b.ageSec) : [];
  for (let i = 0; i < WATER_MUSIC_ACCENTS; i++) {
    const a = accents[i];
    u.uWaterAccent.value[i].set(a?.ageSec ?? 4, unit(a?.strength), unit(a?.seed), a?.kind === 'melody' ? 2 : a?.kind === 'snare' ? 1 : 0);
  }
}

/** Shared uniforms for the production terrain (values set per frame). */
export function sceneUniforms(THREE, base) {
  return {
    ...base,
    ...cloudUniforms(THREE),
    uGlacierEnabled: { value: 0 }, uGlacierStart: { value: new THREE.Vector2() }, uGlacierEnd: { value: new THREE.Vector2(0, -100) },
    uGlacierWidth: { value: 1 }, uGlacierSurface: { value: new THREE.Vector2() }, uGlacierMaxThickness: { value: 0 }, uGlacierRetreat: { value: 0 },
    uDeformAmp: { value: 0 }, uDeformKick: { value: 0 }, uDeformK: { value: 0 },
    uTourEye: { value: new THREE.Vector4() }, uLandRise: { value: new THREE.Vector2() },
    // A composed stage's per-slot rise (LandRise.js); inactive (w = 0) elsewhere.
    uSlotOwner: { value: null }, uSlotSink: { value: new Float32Array(SLOT_RISE_SLOTS) },
    uSlotFrame: { value: new THREE.Vector4(0, 0, 1, 0) },
    uOpeningCoverage: { value: null },
    uLandHierarchy: { value: null }, uLandDance: { value: new THREE.Vector4() },
    uDeformGesture: { value: 0 }, uDeformMelodic: { value: 0 }, uDeformStructural: { value: 0 },
    uMelodyK: { value: 0 }, uMelodyDir: { value: new THREE.Vector2(1, 0) }, uMelodyPhase: { value: 0 },
    uDeformDir: { value: new THREE.Vector2(0.8, -0.6) }, uDeformPhase: { value: 0 },
    uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uLightColor: { value: new THREE.Color(1, 1, 1) },
    uSolarTransmission: { value: 0 },
    uSkyZenith: { value: new THREE.Color(0.1, 0.12, 0.2) },
    uSkyHorizon: { value: new THREE.Color(0.3, 0.35, 0.45) },
    uAirColor: { value: new THREE.Color(0.35, 0.4, 0.5) },
    uAirDensity: { value: 1 / 60000 },
    uAirHeightFalloff: { value: 1 / 2500 },
    // Valley mist (RangeAtmosphere): off until the scene sets it per frame.
    uMistDensity: { value: 0 }, uMistBase: { value: 0 }, uMistHeight: { value: 220 }, uMistTime: { value: 0 },
    uMistSteps: { value: MIST_SAMPLES }, uMistFill: { value: 0 },
    uMistLayer: { value: new THREE.Vector4(0, 220, 0, 0) },
    ...mistFlowUniforms(THREE),
    uMistDrift: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
    uMistColor: { value: new THREE.Color(0.4, 0.43, 0.48) },
    uCameraPos: { value: new THREE.Vector3() },
    uDiag: { value: 0 },
    uPixelMotionScale: { value: 1 },
    uHasMaterial: { value: 0 },
    uStorm: { value: new THREE.Vector4() }, uRainSeed: { value: 0 },
    // Forest sway gain and downwind lean (ForestWind), still until set.
    uWind: { value: new THREE.Vector2(1, 0) },
    uAmbientScale: { value: 2.5 },
    uMoonAmbientScale: { value: 0 },
    uReceiverFillMin: { value: 0 },
    uDebugMask: { value: 0 },
    // Baked horizon (TerrainOcclusion.js): off until a view's bake lands.
    uHorizon: { value: null }, uHorizonSize: { value: new THREE.Vector2(0, 0) },
    uTime: { value: 0 },
    // Gust fronts in flight: age (s), strength, and way across the frame.
    ...gustUniforms(),
    uWaterGust: { value: Array.from({ length: GUST_FRONTS }, () => new THREE.Vector3(GUST_IDLE_SEC, 0, 1)) },
    uWaterMusic: { value: new THREE.Vector4() },
    uWaterAccent: { value: Array.from({ length: WATER_MUSIC_ACCENTS }, () => new THREE.Vector4(4, 0, 0, 0)) },
    uForestKeep: { value: 1 },
    uFarForest: { value: new THREE.Vector4(0, 0, RULE_DEFAULTS.treeScale, 0) },
    uForestSeed: { value: 0 },
    uSummitLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCrestLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uValleyLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShoulderLight: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShoulderSplit: { value: new THREE.Vector2(0, 0) },
    uCrestWake: { value: new THREE.Vector4(0, 0, 0, 0) },
    uSummitFalloff: { value: new THREE.Vector3() },
    uCinematic: { value: new THREE.Vector4(0, 1, .5, .18) },
    uCinematicAir: { value: new THREE.Vector4(1, 1, 0, 0) },
    uExposure: { value: 2.0 },
    uNarrative: { value: new THREE.Vector4(1, 1, 1, 1) },
    uNarrativeInk: { value: 0 },
    // Lake mirror (WaterMirror.js), off until the scene draws one.
    uMirror: { value: null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorAmount: { value: 0 },
    uMirrorLevel: { value: 0 }, uMirrorRipple: { value: 0 }, uClipBelow: { value: -1e9 }, uWaterOnly: { value: 0 }, uSeparateWater: { value: 0 },
    uViewportPx: { value: new THREE.Vector2(1, 1) },
    uBackdrop: { value: null }, uBackdropAmount: { value: 0 }, uViewProj: { value: new THREE.Matrix4() },
    tRock: { value: null }, sRock: { value: 150 }, tRockNear: { value: null }, sRockNear: { value: 6 },
    tCanopy: { value: null }, sCanopy: { value: 70 }, tSnow: { value: null }, sSnow: { value: 60 },
    tSoil: { value: null }, sSoil: { value: 3 }, tPebbles: { value: null }, sPebbles: { value: 0 },
    pRockLit: { value: new THREE.Color() }, pRockShade: { value: new THREE.Color() }, pRockWarm: { value: new THREE.Color() },
    pSoil: { value: new THREE.Color() }, pMeadow: { value: new THREE.Color() }, pForestNear: { value: new THREE.Color() },
    pForestFar: { value: new THREE.Color() }, pMoss: { value: new THREE.Color() }, pSnow: { value: new THREE.Color() },
    pSnowShade: { value: new THREE.Color() }, pWater: { value: new THREE.Color() }, pWaterDeep: { value: new THREE.Color() },
    pLichen: { value: new THREE.Color() },
    rSnowline: { value: 2000 }, rSnowFull: { value: 2400 }, rSnowMaxSlope: { value: 50 }, rTreeline: { value: 1700 },
    rForestMaxSlope: { value: 38 }, rForestDensity: { value: 0.8 }, rMossStrata: { value: [0.5, 0.2] },
    rForestFloor: { value: RULE_DEFAULTS.forestFloorM },
    rWaterSkyMix: { value: RULE_DEFAULTS.waterSkyMix }, rWaterGlintGain: { value: RULE_DEFAULTS.waterGlintGain },
  };
}

const ROLE_UNIFORM = { rockDetail: ['tRock', 'sRock'], rockNear: ['tRockNear', 'sRockNear'], canopy: ['tCanopy', 'sCanopy'],
  snow: ['tSnow', 'sSnow'], soil: ['tSoil', 'sSoil'], pebbles: ['tPebbles', 'sPebbles'] };
const PALETTE_UNIFORM = { rockLit: 'pRockLit', rockShade: 'pRockShade', rockWarm: 'pRockWarm', soil: 'pSoil', meadow: 'pMeadow',
  forestNear: 'pForestNear', forestFar: 'pForestFar', moss: 'pMoss', snow: 'pSnow', snowShade: 'pSnowShade',
  water: 'pWater', waterDeep: 'pWaterDeep', lichen: 'pLichen' };
const RULE_UNIFORM = { snowlineM: 'rSnowline', snowFullM: 'rSnowFull', snowMaxSlopeDeg: 'rSnowMaxSlope', treelineM: 'rTreeline',
  forestMaxSlopeDeg: 'rForestMaxSlope', forestDensity: 'rForestDensity',
  forestFloorM: 'rForestFloor', waterSkyMix: 'rWaterSkyMix', waterGlintGain: 'rWaterGlintGain' };

/** Set a THREE.Color to the linear value of an sRGB hex, exactly once.
 *  (Color.set(hex) already linearises under colour management; chaining
 *  convertSRGBToLinear() on top darkened everything about tenfold.) */
export function setLinearFromHex(color, hex) {
  const [r, g, b] = hexToLinear(hex);
  color.r = r; color.g = g; color.b = b;
  return color;
}

/** GPU data textures for a loaded pack: one Texture per unique image. */
export function createMaterialTextures(THREE, pack, { anisotropy = 4 } = {}) {
  const bySha = new Map();
  const roles = {};
  for (const [role, t] of Object.entries(pack.manifest.textures)) {
    let tex = bySha.get(t.sha256);
    if (!tex) {
      tex = new THREE.Texture(pack.images.get(t.sha256));
      tex.colorSpace = THREE.NoColorSpace; // data, not colour
      tex.premultiplyAlpha = false;
      tex.flipY = false;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
      bySha.set(t.sha256, tex);
    }
    roles[role] = { texture: tex, metersPerTile: t.metersPerTile };
  }
  return { roles, textures: [...bySha.values()], dispose: () => { for (const t of bySha.values()) t.dispose(); } };
}

/** Bind a pack (textures, palette, rules; `ruleOverrides` from the view). */
export function applyMaterial(uniforms, pack, textures, ruleOverrides = {}) {
  const rules = { ...pack.manifest.rules, ...ruleOverrides };
  const check = validateWaterRules(rules);
  if (!check.ok) throw new RangeAssetError('manifest', `material rules rejected: ${check.errors.join('; ')}`);
  for (const [role, [tu, su]] of Object.entries(ROLE_UNIFORM)) {
    const r = textures.roles[role];
    if (!r) continue;
    uniforms[tu].value = r.texture;
    uniforms[su].value = r.metersPerTile;
  }
  for (const [k, u] of Object.entries(PALETTE_UNIFORM)) setLinearFromHex(uniforms[u].value, pack.manifest.palette[k]);
  for (const [k, u] of Object.entries(RULE_UNIFORM)) uniforms[u].value = rules[k] ?? RULE_DEFAULTS[k];
  uniforms.rMossStrata.value = [rules.moss, rules.strata];
  uniforms.uHasMaterial.value = 1;
}

// tSoil also holds the pack's ordinary image on the reference path. Never
// interpret that image, or a cache built for another origin, as hash cells.
function materialFeatureTextureReady(THREE, uniforms) {
  const texture = uniforms.tSoil?.value, tag = texture?.userData?.materialFeatures;
  const origin = uniforms.uGridOrigin?.value;
  if (!texture?.isTexture || texture.format !== THREE.RGBAFormat || texture.type !== THREE.UnsignedByteType
    || texture.colorSpace !== THREE.NoColorSpace || texture.generateMipmaps !== false
    || tag?.version !== 1 || tag.mode !== 'warp'
    || !Number.isInteger(tag.width) || tag.width < 1 || tag.width > 256
    || !Number.isInteger(tag.height) || tag.height < 1 || tag.height > 256
    || texture.image?.width !== tag.width || texture.image?.height !== tag.height
    || !Array.isArray(tag.originCell) || tag.originCell.length !== 2
    || !tag.originCell.every(v => Number.isSafeInteger(v) && Math.abs(v) <= 2 ** 24 - 2)
    || uniforms.sSoil?.value !== tag.originCell[0] || uniforms.sCanopy?.value !== tag.originCell[1]
    || !Number.isFinite(origin?.x) || !Number.isFinite(origin?.y)) return false;
  return tag.originCell[0] === Math.floor(origin.x / 600) - 1
    && tag.originCell[1] === Math.floor(origin.y / 600 - 19.7) - 1;
}

export function createSceneMaterial(THREE, uniforms, {
  forestDebug = false, budget = 'desktop', terrainShading = 'off', pixelated = false, freePixelMotion = false,
  riverSurface = false, inlandRiver = false, inlandBankCells = 0, mappedWaterOnly = false, deformationGradient = 'factored',
  materialFeatures = 'warp', canopySummary = true,
} = {}) {
  const experimental = terrainShading === 'moran';
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SCENE_VERT,
    fragmentShader: experimental ? moranTerrainFragment(SCENE_FRAG) : SCENE_FRAG, uniforms });
  if (experimental) m.userData.terrainShading = 'moran';
  m.userData.deformationGradient = deformationGradient === 'factored' ? 'factored' : 'reference';
  if (deformationGradient === 'factored') m.defines.FACTORED_DEFORM_GRAD = 1;
  m.userData.materialFeatures = materialFeatures === 'warp' && materialFeatureTextureReady(THREE, uniforms) ? 'warp' : 'reference';
  if (m.userData.materialFeatures === 'warp') m.defines.MATERIAL_FEATURE_CACHE = 1;
  m.userData.canopySummary = canopySummary === true;
  if (m.userData.canopySummary) m.defines.CANOPY_SUMMARY = 1;
  m.defines.FAR_FOREST_KMAX = budget === 'mobile' ? 4 : 8;
  if (pixelated) m.defines.PIXEL_MATERIAL_SKIP = 1;
  if (pixelated && freePixelMotion && !riverSurface) m.defines.FREE_TERRAIN_PIXELS = 1;
  if (forestDebug) m.defines.FOREST_DEBUG = 1;
  if (riverSurface) m.defines.RIVER_SURFACE = 1;
  if (inlandRiver) m.defines.INLAND_RIVER = 1;
  if (inlandRiver && inlandBankCells > 0 && uniforms.uBankDistance && uniforms.uBankPages) m.defines.INLAND_BANK_CELLS = inlandBankCells;
  if (m.defines.INLAND_BANK_CELLS && uniforms.uBankDistance.value?.format === THREE.RGBAFormat) m.defines.INLAND_RIVERBED = 1;
  if (m.defines.INLAND_RIVERBED && uniforms.uBankPages.value?.format === THREE.RGBAFormat) m.defines.INLAND_FALL_FRAME = 1;
  if (mappedWaterOnly) m.defines.MAPPED_WATER_ONLY = 1;
  return m;
}

// The forest canopy's inverse view ray uses the drawn point's own rise.
const CANOPY_RISE = 'float rise = 1.0 - uLandRise.x;';
const SLOT_CANOPY_RISE = 'float rise = 1.0 + vRiseGrad.y; // this point\'s slot (LandRise.js)';

/** A material drawing a composed stage (song range composition, Phase 4):
 *  its vertex shader takes the per-slot rise (LandRise.slotRiseVertex) and a
 *  scene fragment shader reads the local rise from vRiseGrad. Every program
 *  that draws the stage goes through this, so depth and colour passes stay
 *  invariant. Catalog views never do: their sources are unchanged. */
export function useSlotRise(material) {
  if (!material || material.userData.slotRise) return material;
  material.vertexShader = slotRiseVertex(material.vertexShader);
  if (material.fragmentShader.includes(CANOPY_RISE)) material.fragmentShader = material.fragmentShader.replace(CANOPY_RISE, SLOT_CANOPY_RISE);
  material.userData.slotRise = true;
  material.needsUpdate = true;
  return material;
}

/** Depth-only twin: identical vertex transform (invariant), no colour. */
export function createDepthMaterial(THREE, uniforms, { riverSurface = false } = {}) {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SCENE_VERT, fragmentShader: DEPTH_FRAG, uniforms });
  if (riverSurface) m.defines.RIVER_SURFACE = 1;
  m.colorWrite = false;
  return m;
}
