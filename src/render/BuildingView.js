// Отрисовка здания и его обломков одним BatchedMesh, плюс остекление.

import * as THREE from 'three';
import { elementMesh, clusterMesh, boxesMesh } from '../destruction/geometry.js';
import { LightVolume } from './LightVolume.js';

const PARS = /* glsl */`
flat varying vec3 vTint; flat varying float vLayer; flat varying float vKind;
varying float vEdge; varying vec2 vTuv; varying vec3 vRest; varying vec3 vVisP; varying vec3 vWN;
`;
const FPARS = /* glsl */`
uniform highp sampler2DArray uAlbedo; uniform highp sampler2DArray uNormal; uniform vec2 uScale[20];
uniform highp sampler3D uVis; uniform highp sampler3D uSoot; uniform vec3 uVolMin; uniform vec3 uVisInv; uniform vec3 uSootInv;
vec3 gNrm; float gVis;
`;

/** Общий материал здания: слой текстуры, трещины, копоть и затенение берутся из атрибутов и объёмов. */
export function makeBuildingMaterial(tex, volume, invMatrix) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uni = { uAlbedo: { value: tex.albedo }, uNormal: { value: tex.normal }, uScale: { value: tex.scale }, uInvB: { value: invMatrix }, ...volume.uniforms() };
  mat.userData.uniforms = uni;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aData; uniform mat4 uInvB;${PARS}`)
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        vLayer = aData.x; vEdge = aData.y; vKind = aData.z; vTuv = uv;
        float tp = aData.w; vTint = vec3(floor(tp/65536.), floor(mod(tp,65536.)/256.), mod(tp,256.))/255.; vTint *= vTint;
        vRest = position;
        #ifdef USE_BATCHING_COLOR
          vRest += vColor.rgb;
        #endif
        mat4 mm = modelMatrix;
        #ifdef USE_BATCHING
          mm = mm * batchingMatrix;
        #endif
        vWN = mat3(mm) * normal;
        vVisP = (uInvB * (mm * vec4(position,1.) + vec4(vWN*.3,0.))).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}${FPARS}`)
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', /* glsl */`
        float lay = vLayer; int li = int(lay + .5);
        vec3 macro = texture(uAlbedo, vec3(vRest.xy*.083 + vRest.z*.061, 0.)).rgb;
        float mac = macro.g;                                        // крупная неоднородность ~0.55..0.8
        float fine = texture(uAlbedo, vec3(vTuv*1.7, 1.)).g;        // мелкий шум из текстуры скола
        // у кромки излома отделка отбита — видно тело стены
        if (vKind > 2.5 && vEdge < .012 + .10*max(0., fine - .42)) { lay = 1.; li = 1; }
        vec2 tuv = vTuv * uScale[li];
        vec4 ta = texture(uAlbedo, vec3(tuv, lay)); ta.rgb *= ta.rgb;
        vec4 tn = texture(uNormal, vec3(tuv, lay));
        vec3 col = ta.rgb; if (li != 1) col *= vTint;
        float rgh = ta.a;
        col *= mix(.90, 1.10, smoothstep(.45, .61, mac));
        bool facade = li == 2 || li == 3 || li == 0;
        if (facade) { // потёки и грязь
          float s = texture(uAlbedo, vec3(vRest.x*.55 + vRest.z*.55, vRest.y*.035, 0.)).g;
          col *= mix(.87, 1.05, smoothstep(.45, .58, s));
          col *= mix(.62, 1., smoothstep(-.1, 1.5, vRest.y + s));
        }
        float fw = fwidth(vEdge) + 1e-5;
        if (vKind > 1.5 && vKind < 2.5) { // межпанельный шов, промазанный мастикой
          float w = .030 + .03*(fine - .4);
          float k = 1. - smoothstep(w, w + max(fw, .006), vEdge); k *= min(1., w/fw);
          col = mix(col, vec3(.085,.083,.08), k*.86); rgh = mix(rgh, .9, k);
        } else if (vKind > .02 && vKind <= 1.) { // трещина
          float w = .0015 + .0085*vKind*smoothstep(.35,.75,fine);
          float k = (1. - smoothstep(w, w + max(fw, .002), vEdge)) * min(1., (w + .003)/fw);
          col *= 1. - .88*k;
        }
        float soot = texture(uSoot, (vRest - uVolMin)*uSootInv).r;
        soot = smoothstep(.10, .85, soot*1.15 + (fine - .5)*.55*step(.02, soot));
        col = mix(col, vec3(.018,.016,.015), soot*.93); rgh = mix(rgh, .97, soot);
        gVis = texture(uVis, (vVisP - uVolMin)*uVisInv).r;
        gVis *= mix(.72, 1., tn.b);
        diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rgh;')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vTuv), s1 = dFdy(vTuv);
          vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
          vec3 T = q1p*s0.x + q0p*s1.x, B = q1p*s0.y + q0p*s1.y; float det = max(dot(T,T), dot(B,B)); float sc = det == 0. ? 0. : inversesqrt(det)*faceDirection;
          vec2 nn = (tn.xy*2. - 1.)*1.15; nn *= 1. - .75*soot;
          normal = normalize(T*sc*nn.x + B*sc*nn.y + normal*sqrt(max(.05, 1. - dot(nn,nn)))); }`)
      .replace('#include <lights_fragment_maps>', /* glsl */`#include <lights_fragment_maps>
        iblIrradiance *= gVis; radiance *= gVis*gVis;
        iblIrradiance += vec3(.010,.0095,.009)*(1. - gVis);`);
  };
  return mat;
}

export class BuildingView {
  constructor(building, tex, scene) {
    this.b = building;
    this.volume = new LightVolume(building);
    this.matrix = new THREE.Matrix4().makeRotationY(building.yaw).setPosition(...building.pos);
    this.material = makeBuildingMaterial(tex, this.volume, this.matrix.clone().invert());
    this.mesh = new THREE.BatchedMesh(2048, 700000, 0, this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.sortObjects = true;
    scene.add(this.mesh);
    this.geo = new THREE.BufferGeometry();
    this.color = new THREE.Vector4();
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
    this.elIds = new Map(); this.bodyIds = new Map();
    for (const el of building.elements) this.element(el);
    this.buildGlass(scene);
  }

  upload(data, prev, origin) {
    if (prev != null) this.drop(prev);
    if (!data.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(data.uv, 2));
    g.setAttribute('aData', new THREE.BufferAttribute(data.aData, 4));
    const M = this.mesh;
    if (M.unusedVertexCount < data.count) {
      M.optimize();
      if (M.unusedVertexCount < data.count + 40000) M.setGeometrySize(Math.ceil(M._maxVertexCount * 1.5) + data.count, 0);
    }
    const gid = M.addGeometry(g), id = M.addInstance(gid);
    M.setColorAt(id, this.color.set(origin[0], origin[1], origin[2], 1));
    g.dispose();
    return { gid, id };
  }

  drop(h) { this.mesh.deleteGeometry(h.gid); }

  element(el) {
    const h = this.upload(elementMesh(el), this.elIds.get(el), [0, 0, 0]);
    if (h) { this.mesh.setMatrixAt(h.id, this.matrix); this.elIds.set(el, h); } else this.elIds.delete(el);
    this.volume.changed(el);
  }

  cluster(k) {
    const h = this.upload(clusterMesh(k), this.bodyIds.get(k), k.origin);
    if (h) { this.bodyIds.set(k, h); this.place(k, h); } else this.bodyIds.delete(k);
  }

  prop(p) {
    const h = this.upload(boxesMesh(p.boxes), null, [-50, 0, 0]);
    this.bodyIds.set(p, h);
    this.place(p, h);
  }

  place(obj, h) {
    const t = obj.body.translation(), q = obj.body.rotation();
    this.m4.compose(this.v.set(t.x, t.y, t.z), this.q.set(q.x, q.y, q.z, q.w), this.one);
    this.mesh.setMatrixAt(h.id, this.m4);
    obj._px = t.x + t.y * 3 + t.z * 7 + q.x * 11 + q.y * 13 + q.z * 17;
  }

  remove(obj) {
    const h = this.bodyIds.get(obj);
    if (h) { this.drop(h); this.bodyIds.delete(obj); }
  }

  /** Обновить матрицы движущихся тел. Возвращает true, если что-то сдвинулось. */
  sync() {
    let moved = false;
    for (const [o, h] of this.bodyIds) {
      if (o.frozen || o.dormant || o.body.isSleeping()) { if (o._still) continue; o._still = true; } else o._still = false;
      this.place(o, h);
      moved = true;
    }
    return moved;
  }

  buildGlass(scene) {
    const panes = [];
    for (const el of this.b.elements) for (const g of el.glass) panes.push(g);
    // отражение складывается со сценой (One), а сама плёнка стекла лишь чуть глушит то, что за ней;
    // ior завышен намеренно: двойная рама отражает примерно вчетверо сильнее одной поверхности
    const mat = new THREE.MeshPhysicalMaterial({ color: 0x0d1412, roughness: 0.03, metalness: 0, ior: 2.1, transparent: true, envMapIntensity: 1.1, side: THREE.DoubleSide, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        float fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.);
        diffuseColor.a = mix(.28, .95, fr);
        #include <opaque_fragment>`);
    };
    const mesh = this.glass = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, Math.max(1, panes.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    panes.forEach((g, i) => {
      g.index = i;
      // стёкла старых рам чуть перекошены — отражения живее
      e.set((Math.random() - 0.5) * 0.02, (g.axis === 'x' ? Math.PI / 2 : 0) + (Math.random() - 0.5) * 0.03, 0);
      m.compose(new THREE.Vector3(...g.c), q.setFromEuler(e), new THREE.Vector3(g.w, g.h, 1));
      mesh.setMatrixAt(i, m.premultiply(this.matrix));
    });
    mesh.frustumCulled = false; mesh.renderOrder = 2;
    scene.add(mesh);
  }

  breakGlass(g) {
    this.glass.setMatrixAt(g.index, this.m4.makeScale(0, 0, 0));
    this.glass.instanceMatrix.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.mesh, this.glass);
    this.mesh.dispose(); this.glass.dispose(); this.material.dispose(); this.glass.material.dispose(); this.glass.geometry.dispose();
    this.volume.tex.dispose(); this.volume.sootTex.dispose();
  }
}
