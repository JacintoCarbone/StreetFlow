// Cargador y configurador de modelos humanos 3D reales (MPFB2 / MakeHuman CC0 -> GLB)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const glbCache = new Map();
const imageCache = new Map();

export const GARMENT_TYPES = ['tshirt', 'crewneck', 'hoodie', 'ziphoodie', 'jogger', 'shorts'];
export const TOP_TYPES = new Set(['tshirt', 'crewneck', 'hoodie', 'ziphoodie']);
export const BOTTOM_TYPES = new Set(['jogger', 'shorts']);
const NEUTRAL_COMPANION_HEX = '#1E1E22';

function loadGlb(gender = 'male') {
  const key = gender === 'female' ? 'female' : 'male';
  if (!glbCache.has(key)) {
    const url = `./models/model_${key}.glb`;
    const promise = new Promise((resolve, reject) => {
      loader.load(url, (gltf) => resolve(gltf.scene), undefined, (err) => {
        glbCache.delete(key);
        reject(err);
      });
    });
    glbCache.set(key, promise);
  }
  return glbCache.get(key);
}

function loadHtmlImage(url) {
  if (!url) return Promise.resolve(null);
  if (!imageCache.has(url)) {
    const p = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return imageCache.get(url);
}

function isLightColor(hex) {
  const c = new THREE.Color(hex || '#111111');
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.55;
}

function makeBrandCanvasTexture(brand, bgHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const text = (brand && brand !== 'Sin marca' ? brand : 'STREETFLOW').toUpperCase().slice(0, 14);
  ctx.fillStyle = isLightColor(bgHex) ? '#0B0B0C' : '#C6FF00';
  ctx.font = 'bold 68px Anton, Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 246);
  ctx.fillStyle = isLightColor(bgHex) ? '#FF3D7F' : '#F4F4F0';
  ctx.fillRect(140, 294, 232, 10);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

async function makePrintCanvasTexture(printUrl, brand, bgHex) {
  if (!printUrl) return makeBrandCanvasTexture(brand, bgHex);
  const img = await loadHtmlImage(printUrl);
  if (!img || !img.width || !img.height) return makeBrandCanvasTexture(brand, bgHex);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const pad = 28;
  const maxBox = 512 - pad * 2;
  const aspect = img.width / img.height;
  let dw = maxBox;
  let dh = dw / aspect;
  if (dh > maxBox) {
    dh = maxBox;
    dw = dh * aspect;
  }
  const dx = (512 - dw) * 0.5;
  const dy = (512 - dh) * 0.5;
  ctx.drawImage(img, dx, dy, dw, dh);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // glTF UV origin convention
  tex.needsUpdate = true;
  return tex;
}

function findNode(root, exactName) {
  let found = null;
  root.traverse((o) => {
    if (!found && o.name === exactName) found = o;
  });
  return found;
}

function cloneMaterialsUnder(node, cache) {
  if (!node) return [];
  const mats = [];
  node.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (Array.isArray(o.material)) {
      o.material = o.material.map((m) => {
        if (!cache.has(m)) cache.set(m, m.clone());
        const c = cache.get(m);
        mats.push(c);
        return c;
      });
    } else {
      if (!cache.has(o.material)) cache.set(o.material, o.material.clone());
      const c = cache.get(o.material);
      o.material = c;
      mats.push(c);
    }
  });
  return mats;
}

export async function createHumanModel(gender = 'male') {
  const baseScene = await loadGlb(gender);
  const root = baseScene.clone(true);

  const matCloneCache = new Map();
  const garments = {};
  const patches = {};
  const topMats = [];
  const bottomMats = [];

  for (const t of GARMENT_TYPES) {
    const g = findNode(root, `garment_${t}`);
    if (g) {
      garments[t] = g;
      const cloned = cloneMaterialsUnder(g, matCloneCache);
      for (const m of cloned) {
        if (m.name?.startsWith('mat_top')) {
          if (!topMats.includes(m)) topMats.push(m);
        } else if (m.name?.startsWith('mat_bottom')) {
          if (!bottomMats.includes(m)) bottomMats.push(m);
        }
      }
    }
    const p = findNode(root, `print_${t}`);
    if (p) {
      patches[t] = p;
      const pmats = cloneMaterialsUnder(p, matCloneCache);
      for (const pm of pmats) {
        pm.transparent = true;
        pm.depthWrite = false;
        pm.side = THREE.FrontSide;
        pm.alphaTest = 0.04;
        pm.needsUpdate = true;
      }
      p.visible = false;
    }
  }

  // Asegurar que la piel/pelo/zapatillas tengan sombras y rendering limpios
  root.traverse((o) => {
    if (o.isMesh && o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.name?.includes('brows') || m.name?.includes('lashes') || m.name?.includes('hair')) {
          m.side = THREE.DoubleSide;
          m.alphaTest = 0.28;
          m.depthWrite = true;
          m.needsUpdate = true;
        }
      }
    }
  });

  // Centrar pies en y=0
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  root.position.set(-center.x, -box.min.y, -center.z);

  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.userData = {
    gender,
    garments,
    patches,
    topMats,
    bottomMats,
    height: size.y || 1.75,
    currentTop: new THREE.Color('#111111'),
    targetTop: new THREE.Color('#111111'),
    currentBottom: new THREE.Color(NEUTRAL_COMPANION_HEX),
    targetBottom: new THREE.Color(NEUTRAL_COMPANION_HEX),
    activeTexture: null,
    printReqId: 0,
    config: { type: 'hoodie', color: '#111111', brand: 'StreetFlow', print: null, fullSet: false },
  };

  return wrapper;
}

export async function configureOutfit(modelWrapper, { type = 'hoodie', color = '#111111', brand = 'StreetFlow', print = null, fullSet = false } = {}) {
  if (!modelWrapper?.userData) return;
  const ud = modelWrapper.userData;
  const gType = GARMENT_TYPES.includes(type) ? type : 'hoodie';
  const isTop = TOP_TYPES.has(gType);

  ud.config = { type: gType, color, brand, print, fullSet: Boolean(fullSet) };

  // Decidir qué top y qué bottom mostrar
  const activeTop = isTop ? gType : 'tshirt';
  const activeBottom = isTop ? 'jogger' : gType;

  for (const [k, obj] of Object.entries(ud.garments)) {
    obj.visible = k === activeTop || k === activeBottom;
  }

  // Colores destino (con transición suave)
  const mainCol = new THREE.Color(color || '#111111');
  const neutralCol = new THREE.Color(NEUTRAL_COMPANION_HEX);
  if (fullSet) {
    ud.targetTop = mainCol.clone();
    ud.targetBottom = mainCol.clone();
  } else if (isTop) {
    ud.targetTop = mainCol.clone();
    ud.targetBottom = neutralCol;
  } else {
    ud.targetTop = neutralCol;
    ud.targetBottom = mainCol.clone();
  }

  // Ocultar todos los parches primero
  for (const p of Object.values(ud.patches)) {
    p.visible = false;
  }

  // Construir textura de estampa (512x512 transparente en canvas)
  const reqId = ++ud.printReqId;
  const tex = await makePrintCanvasTexture(print, brand, color);
  if (reqId !== ud.printReqId || !modelWrapper.userData) {
    tex.dispose();
    return;
  }
  const prevTex = ud.activeTexture;
  ud.activeTexture = tex;

  const activePatchKeys = [];
  if (isTop) {
    activePatchKeys.push(activeTop);
    if (fullSet) activePatchKeys.push(activeBottom);
  } else {
    activePatchKeys.push(activeBottom);
    if (fullSet) activePatchKeys.push(activeTop);
  }

  for (const pk of activePatchKeys) {
    const patch = ud.patches[pk];
    if (!patch) continue;
    patch.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material.map = tex;
        o.material.color.set('#ffffff');
        o.material.opacity = 1.0;
        o.material.transparent = true;
        o.material.depthWrite = false;
        o.material.needsUpdate = true;
      }
    });
    patch.visible = true;
  }

  if (prevTex && prevTex !== tex) prevTex.dispose();
}

export function snapOutfitColors(modelWrapper) {
  if (!modelWrapper?.userData) return;
  const ud = modelWrapper.userData;
  ud.currentTop.copy(ud.targetTop);
  ud.currentBottom.copy(ud.targetBottom);
  for (const m of ud.topMats) m.color.copy(ud.currentTop);
  for (const m of ud.bottomMats) m.color.copy(ud.currentBottom);
}

export function stepOutfitColor(modelWrapper, dt = 0.016) {
  if (!modelWrapper?.userData) return;
  const ud = modelWrapper.userData;
  const t = Math.min(1, dt * 8);
  ud.currentTop.lerp(ud.targetTop, t);
  ud.currentBottom.lerp(ud.targetBottom, t);
  for (const m of ud.topMats) m.color.copy(ud.currentTop);
  for (const m of ud.bottomMats) m.color.copy(ud.currentBottom);
}

export function disposeHumanModel(modelWrapper) {
  if (!modelWrapper) return;
  const ud = modelWrapper.userData;
  if (ud?.activeTexture) {
    ud.activeTexture.dispose();
    ud.activeTexture = null;
  }
  const disposedMats = new Set();
  const disposedGeos = new Set();
  modelWrapper.traverse((o) => {
    if (o.geometry && !disposedGeos.has(o.geometry)) {
      disposedGeos.add(o.geometry);
      o.geometry.dispose();
    }
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (disposedMats.has(m)) continue;
        disposedMats.add(m);
        if (m.map && m.name?.includes('print')) m.map.dispose();
        m.dispose();
      }
    }
  });
}
