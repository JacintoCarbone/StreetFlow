// Prendas procedurales "infladas" en Three.js
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function getLuminance(hex) {
  const c = new THREE.Color(hex || '#111111');
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function makeBrandTexture(brand, baseHex) {
  const text = (brand && brand !== 'Sin marca' ? brand : 'STREETFLOW').toUpperCase().slice(0, 14);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const isLight = getLuminance(baseHex) > 0.55;
  ctx.fillStyle = isLight ? '#0B0B0C' : '#C6FF00';
  ctx.font = 'bold 78px Anton, Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 - 8);

  // Subrayado street
  ctx.fillStyle = isLight ? '#FF3D7F' : '#F4F4F0';
  ctx.fillRect(canvas.width / 2 - 110, canvas.height / 2 + 44, 220, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createExtruded(shape, { depth = 0.28, bevelThickness = 0.16, bevelSize = 0.1, bevelSegments = 8 } = {}) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 24,
  });
  geo.center();
  return geo;
}

function makeFabricMaterial(colorHex) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorHex || '#111111'),
    roughness: 0.85,
    metalness: 0.04,
    sheen: 1.0,
    sheenRoughness: 0.62,
    sheenColor: new THREE.Color('#ffffff').lerp(new THREE.Color(colorHex || '#111111'), 0.4),
  });
}

function makeTshirtShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.62, -1.05);
  s.lineTo(0.62, -1.05);
  s.lineTo(0.64, 0.22);
  s.lineTo(1.18, 0.05);
  s.lineTo(1.36, 0.56);
  s.lineTo(0.72, 0.96);
  s.lineTo(0.32, 1.02);
  s.quadraticCurveTo(0, 0.72, -0.32, 1.02);
  s.lineTo(-0.72, 0.96);
  s.lineTo(-1.36, 0.56);
  s.lineTo(-1.18, 0.05);
  s.lineTo(-0.64, 0.22);
  s.closePath();
  return s;
}

function makeHoodieShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.68, -1.05);
  s.lineTo(0.68, -1.05);
  s.lineTo(0.70, 0.16);
  s.lineTo(1.06, -0.78);
  s.lineTo(1.42, -0.64);
  s.lineTo(1.18, 0.62);
  s.lineTo(0.72, 0.96);
  s.lineTo(0.34, 1.02);
  s.quadraticCurveTo(0, 0.78, -0.34, 1.02);
  s.lineTo(-0.72, 0.96);
  s.lineTo(-1.18, 0.62);
  s.lineTo(-1.42, -0.64);
  s.lineTo(-1.06, -0.78);
  s.lineTo(-0.70, 0.16);
  s.closePath();
  return s;
}

function makePantsShape(isShorts = false) {
  const s = new THREE.Shape();
  const bot = isShorts ? -0.25 : -1.18;
  const crotch = isShorts ? 0.22 : 0.12;
  const top = isShorts ? 0.95 : 1.05;
  s.moveTo(-0.68, top);
  s.lineTo(0.68, top);
  s.lineTo(0.80, bot);
  s.lineTo(0.18, bot);
  s.lineTo(0.06, crotch);
  s.lineTo(-0.06, crotch);
  s.lineTo(-0.18, bot);
  s.lineTo(-0.80, bot);
  s.closePath();
  return s;
}

function makeSneakerUpperShape() {
  const s = new THREE.Shape();
  s.moveTo(-1.05, -0.18);
  s.lineTo(1.08, -0.18);
  s.quadraticCurveTo(1.18, -0.02, 0.96, 0.12);
  s.quadraticCurveTo(0.42, 0.22, 0.08, 0.56);
  s.lineTo(-0.18, 0.68);
  s.quadraticCurveTo(-0.46, 0.44, -0.62, 0.58);
  s.lineTo(-0.96, 0.54);
  s.quadraticCurveTo(-1.16, 0.2, -1.05, -0.18);
  s.closePath();
  return s;
}

function makeSneakerSoleShape() {
  const s = new THREE.Shape();
  s.moveTo(-1.08, -0.44);
  s.lineTo(1.1, -0.44);
  s.quadraticCurveTo(1.22, -0.34, 1.14, -0.16);
  s.lineTo(-1.08, -0.16);
  s.quadraticCurveTo(-1.16, -0.3, -1.08, -0.44);
  s.closePath();
  return s;
}

function makePrintPlane(brand, color, printUrl, { width = 0.92, maxHeight = 0.56, y = 0.25, z = 0.30, rotX = 0 } = {}) {
  const tex = makeBrandTexture(brand, color);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const initH = Math.min(maxHeight, width * 0.42);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, initH), mat);
  mesh.position.set(0, y, z);
  mesh.rotation.x = rotX;
  mesh.userData.printConfig = { width, maxHeight };

  const obj = { mesh, mat, usesPrint: false, currentPrintUrl: null };
  if (printUrl) {
    applyPrintTexture(obj, printUrl);
  }
  return obj;
}

const texLoader = new THREE.TextureLoader();

function applyPrintTexture(printObj, url) {
  if (!printObj || !url) return;
  printObj.currentPrintUrl = url;
  printObj.usesPrint = true;
  texLoader.load(
    url,
    (loaded) => {
      // Ignorar si cambió la URL mientras cargaba o ya se dispuso
      if (printObj.currentPrintUrl !== url || !printObj.mat) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.needsUpdate = true;
      const prev = printObj.mat.map;
      printObj.mat.map = loaded;
      printObj.mat.needsUpdate = true;
      if (prev && prev !== loaded) prev.dispose();

      const img = loaded.image;
      if (img && img.width > 0 && img.height > 0 && printObj.mesh) {
        const cfg = printObj.mesh.userData.printConfig || { width: 0.92, maxHeight: 0.56 };
        const aspect = img.width / img.height;
        let pw = cfg.width;
        let ph = pw / aspect;
        if (ph > cfg.maxHeight) {
          ph = cfg.maxHeight;
          pw = ph * aspect;
        }
        printObj.mesh.geometry.dispose();
        printObj.mesh.geometry = new THREE.PlaneGeometry(pw, ph);
      }
    },
    undefined,
    () => {
      // Fallback silencioso a la textura de marca
      printObj.usesPrint = false;
    }
  );
}

export function createGarment(type = 'tshirt', { color = '#111111', brand = 'StreetFlow', print = null } = {}) {
  const group = new THREE.Group();
  const fabricMat = makeFabricMaterial(color);
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(getLuminance(color) > 0.6 ? '#222226' : '#E8E8E2'),
    roughness: 0.7,
    metalness: 0.05,
  });
  const colorTargets = [fabricMat];
  let printObj = null;

  const normalized = String(type || 'tshirt').toLowerCase();

  if (normalized === 'tshirt') {
    const body = new THREE.Mesh(createExtruded(makeTshirtShape(), { depth: 0.24, bevelThickness: 0.16, bevelSize: 0.1 }), fabricMat);
    group.add(body);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.055, 12, 28, Math.PI * 1.15), accentMat);
    collar.rotation.z = -Math.PI * 1.075;
    collar.position.set(0, 0.90, 0.16);
    group.add(collar);

    printObj = makePrintPlane(brand, color, print, { width: 0.90, maxHeight: 0.58, y: 0.24, z: 0.295 });
    group.add(printObj.mesh);
  } else if (normalized === 'crewneck') {
    const body = new THREE.Mesh(createExtruded(makeHoodieShape(), { depth: 0.28, bevelThickness: 0.17, bevelSize: 0.11 }), fabricMat);
    group.add(body);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.065, 12, 28, Math.PI * 1.18), fabricMat);
    collar.rotation.z = -Math.PI * 1.09;
    collar.position.set(0, 0.90, 0.19);
    group.add(collar);

    printObj = makePrintPlane(brand, color, print, { width: 0.92, maxHeight: 0.58, y: 0.24, z: 0.325 });
    group.add(printObj.mesh);
  } else if (normalized === 'hoodie') {
    const body = new THREE.Mesh(createExtruded(makeHoodieShape(), { depth: 0.30, bevelThickness: 0.18, bevelSize: 0.12 }), fabricMat);
    group.add(body);

    // Capucha atrás
    const hoodGeo = new THREE.SphereGeometry(0.56, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.65);
    const hood = new THREE.Mesh(hoodGeo, fabricMat);
    hood.scale.set(1.0, 0.92, 0.72);
    hood.position.set(0, 0.96, -0.14);
    hood.rotation.x = -0.35;
    group.add(hood);

    // Bolsillo canguro
    const pocketShape = new THREE.Shape();
    pocketShape.moveTo(-0.44, -0.22);
    pocketShape.lineTo(0.44, -0.22);
    pocketShape.lineTo(0.36, 0.18);
    pocketShape.lineTo(-0.36, 0.18);
    pocketShape.closePath();
    const pocket = new THREE.Mesh(createExtruded(pocketShape, { depth: 0.07, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 4 }), fabricMat);
    pocket.position.set(0, -0.45, 0.30);
    group.add(pocket);

    // Cordones
    const cordGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.30, 10);
    const cL = new THREE.Mesh(cordGeo, accentMat);
    cL.position.set(-0.15, 0.72, 0.34);
    cL.rotation.z = 0.06;
    const cR = new THREE.Mesh(cordGeo, accentMat);
    cR.position.set(0.15, 0.72, 0.34);
    cR.rotation.z = -0.06;
    group.add(cL, cR);

    printObj = makePrintPlane(brand, color, print, { width: 0.88, maxHeight: 0.50, y: 0.16, z: 0.355 });
    group.add(printObj.mesh);
  } else if (normalized === 'ziphoodie') {
    const body = new THREE.Mesh(createExtruded(makeHoodieShape(), { depth: 0.31, bevelThickness: 0.18, bevelSize: 0.12 }), fabricMat);
    group.add(body);

    // Capucha del hoodie
    const hoodGeo = new THREE.SphereGeometry(0.55, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.65);
    const hood = new THREE.Mesh(hoodGeo, fabricMat);
    hood.scale.set(1.0, 0.92, 0.72);
    hood.position.set(0, 0.96, -0.14);
    hood.rotation.x = -0.35;
    group.add(hood);

    // Cierre metálico
    const zipMat = new THREE.MeshStandardMaterial({ color: '#B8C0CC', roughness: 0.3, metalness: 0.85 });
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.92, 0.06), zipMat);
    zip.position.set(0, -0.02, 0.35);
    group.add(zip);

    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.07), zipMat);
    pull.position.set(0, 0.72, 0.37);
    group.add(pull);

    // Estampa en pecho izquierdo
    printObj = makePrintPlane(brand, color, print, { width: 0.48, maxHeight: 0.34, y: 0.36, z: 0.36 });
    printObj.mesh.position.x = 0.36;
    group.add(printObj.mesh);
  } else if (normalized === 'jacket') {
    const body = new THREE.Mesh(createExtruded(makeHoodieShape(), { depth: 0.32, bevelThickness: 0.19, bevelSize: 0.12 }), fabricMat);
    group.add(body);

    // Cuello alto
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.24, 24, 1, true), fabricMat);
    collar.position.set(0, 1.06, 0);
    group.add(collar);

    // Cierre metálico
    const zipMat = new THREE.MeshStandardMaterial({ color: '#B8C0CC', roughness: 0.3, metalness: 0.85 });
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.88, 0.06), zipMat);
    zip.position.set(0, -0.02, 0.35);
    group.add(zip);

    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.07), zipMat);
    pull.position.set(0, 0.72, 0.37);
    group.add(pull);

    printObj = makePrintPlane(brand, color, print, { width: 0.52, maxHeight: 0.34, y: 0.38, z: 0.36 });
    printObj.mesh.position.x = 0.35;
    group.add(printObj.mesh);
  } else if (normalized === 'jogger') {
    const body = new THREE.Mesh(createExtruded(makePantsShape(false), { depth: 0.28, bevelThickness: 0.16, bevelSize: 0.09 }), fabricMat);
    group.add(body);

    // Cintura del mismo color con cordón
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.16, 0.46), fabricMat);
    band.position.set(0, 1.06, 0);
    group.add(band);

    const cordGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8);
    const cL = new THREE.Mesh(cordGeo, accentMat);
    cL.position.set(-0.08, 0.88, 0.31);
    cL.rotation.z = 0.08;
    const cR = new THREE.Mesh(cordGeo, accentMat);
    cR.position.set(0.08, 0.88, 0.31);
    cR.rotation.z = -0.08;
    group.add(cL, cR);

    // Puños en tobillos
    const cuffGeo = new THREE.CylinderGeometry(0.24, 0.21, 0.18, 18);
    const cuffL = new THREE.Mesh(cuffGeo, fabricMat);
    cuffL.position.set(-0.48, -1.24, 0);
    const cuffR = new THREE.Mesh(cuffGeo, fabricMat);
    cuffR.position.set(0.48, -1.24, 0);
    group.add(cuffL, cuffR);

    printObj = makePrintPlane(brand, color, print, { width: 0.46, maxHeight: 0.32, y: 0.50, z: 0.31 });
    printObj.mesh.position.x = 0.40;
    group.add(printObj.mesh);
  } else if (normalized === 'pants' || normalized === 'shorts') {
    const isShorts = normalized === 'shorts';
    const body = new THREE.Mesh(createExtruded(makePantsShape(isShorts), { depth: 0.28, bevelThickness: 0.16, bevelSize: 0.09 }), fabricMat);
    group.add(body);

    // Cintura
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.16, 0.46), isShorts ? fabricMat : accentMat);
    band.position.set(0, isShorts ? 0.56 : 1.06, 0);
    group.add(band);

    // Bolsillos cargo laterales
    if (!isShorts) {
      const pGeo = new RoundedBoxGeometry(0.18, 0.38, 0.34, 4, 0.05);
      const pL = new THREE.Mesh(pGeo, fabricMat);
      pL.position.set(-0.78, -0.1, 0);
      const pR = new THREE.Mesh(pGeo, fabricMat);
      pR.position.set(0.78, -0.1, 0);
      group.add(pL, pR);
    }

    printObj = makePrintPlane(brand, color, print, { width: 0.48, maxHeight: 0.30, y: isShorts ? 0.06 : 0.48, z: 0.31 });
    printObj.mesh.position.x = 0.40;
    group.add(printObj.mesh);
  } else if (normalized === 'cap') {
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.86, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.52),
      fabricMat
    );
    crown.position.y = -0.15;
    crown.scale.set(1.0, 0.92, 1.08);
    group.add(crown);

    // Visera curva
    const brimGeo = new THREE.CylinderGeometry(0.82, 0.88, 0.09, 32, 1, false, -Math.PI * 0.36, Math.PI * 0.72);
    const brim = new THREE.Mesh(brimGeo, fabricMat);
    brim.position.set(0, -0.14, 0.52);
    brim.rotation.x = 0.08;
    group.add(brim);

    // Botón superior
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), accentMat);
    btn.position.set(0, 0.66, 0);
    group.add(btn);

    printObj = makePrintPlane(brand, color, print, { width: 0.74, maxHeight: 0.32, y: 0.22, z: 0.89, rotX: -0.32 });
    group.add(printObj.mesh);
  } else if (normalized === 'sneaker') {
    const upper = new THREE.Mesh(createExtruded(makeSneakerUpperShape(), { depth: 0.48, bevelThickness: 0.12, bevelSize: 0.08 }), fabricMat);
    upper.position.set(0, 0.12, 0);
    group.add(upper);

    const soleMat = new THREE.MeshStandardMaterial({ color: '#F2F2ED', roughness: 0.55, metalness: 0.02 });
    const sole = new THREE.Mesh(createExtruded(makeSneakerSoleShape(), { depth: 0.54, bevelThickness: 0.08, bevelSize: 0.06 }), soleMat);
    sole.position.set(0, -0.32, 0);
    group.add(sole);

    // Franja lateral genérica
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#C6FF00', roughness: 0.45, metalness: 0.1 });
    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.11, 0.06), stripeMat);
    stripeL.position.set(-0.08, 0.02, 0.37);
    stripeL.rotation.z = -0.14;
    const stripeR = stripeL.clone();
    stripeR.position.z = -0.37;
    group.add(stripeL, stripeR);

    // Cordones
    for (let i = 0; i < 3; i++) {
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.36), soleMat);
      lace.position.set(0.08 + i * 0.18, 0.40 - i * 0.09, 0);
      lace.rotation.z = -0.45;
      group.add(lace);
    }
    group.rotation.y = -0.35;
  } else {
    // bag / accesorio
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.35, 1.05, 0.56, 6, 0.14), fabricMat);
    body.position.set(0, -0.15, 0);
    group.add(body);

    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.075, 12, 32, Math.PI), accentMat);
    strap.position.set(0, 0.34, 0);
    group.add(strap);

    const zip = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.055, 0.06), accentMat);
    zip.position.set(0, 0.12, 0.30);
    group.add(zip);

    printObj = makePrintPlane(brand, color, print, { width: 0.86, maxHeight: 0.42, y: -0.22, z: 0.295 });
    group.add(printObj.mesh);
  }

  // Normalizar escala
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const targetScale = 2.15 / maxDim;
  group.scale.setScalar(targetScale);

  const center = new THREE.Vector3();
  box.getCenter(center);
  group.position.sub(center.multiplyScalar(targetScale));

  group.userData = {
    colorTargets,
    printObj,
    brand,
    usesPrint: Boolean(print),
    currentColor: new THREE.Color(color || '#111111'),
    targetColor: new THREE.Color(color || '#111111'),
    type: normalized,
  };
  return group;
}

export function setGarmentColor(group, hex, printUrl = undefined) {
  if (!group?.userData) return;
  const next = new THREE.Color(hex || '#111111');
  group.userData.targetColor = next;
  const pObj = group.userData.printObj;
  if (!pObj) return;

  if (printUrl && printUrl !== pObj.currentPrintUrl) {
    applyPrintTexture(pObj, printUrl);
    group.userData.usesPrint = true;
  } else if (printUrl === null || (!pObj.usesPrint && printUrl === undefined)) {
    pObj.currentPrintUrl = null;
    pObj.usesPrint = false;
    group.userData.usesPrint = false;
    const oldMap = pObj.mat.map;
    pObj.mat.map = makeBrandTexture(group.userData.brand, hex);
    pObj.mat.needsUpdate = true;
    oldMap?.dispose();
  }
}

export function stepGarmentColor(group, dt = 0.016) {
  if (!group?.userData) return;
  const { currentColor, targetColor, colorTargets } = group.userData;
  if (!currentColor || !targetColor) return;
  const t = Math.min(1, dt * 8);
  currentColor.lerp(targetColor, t);
  for (const mat of colorTargets) {
    mat.color.copy(currentColor);
    if ('sheenColor' in mat) {
      mat.sheenColor.set('#ffffff').lerp(currentColor, 0.4);
    }
  }
}

export function disposeGarment(group) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
}
