// Visor 3D reutilizable con modelos humanos reales (Hombre/Mujer) y ropa del catálogo
// Un único WebGLRenderer compartido para modal y página de producto.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BOTTOM_TYPES,
  configureOutfit,
  createHumanModel,
  disposeHumanModel,
  snapOutfitColors,
  stepOutfitColor,
} from './humanModel.js';
import { createGarment, disposeGarment, setGarmentColor, stepGarmentColor } from './garments.js';

let sharedRenderer = null;
let sharedEnvMap = null;
let activeCleanup = null;

function ensureRenderer() {
  if (!sharedRenderer) {
    sharedRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    sharedRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
    sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    sharedRenderer.toneMappingExposure = 1.06;
    const pmrem = new THREE.PMREMGenerator(sharedRenderer);
    sharedEnvMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  return sharedRenderer;
}

function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  g.addColorStop(0, 'rgba(0,0,0,0.68)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function mountViewer(container, { type = 'hoodie', color = '#111111', brand = 'StreetFlow', print = null, gender = 'male', fullSet = false } = {}) {
  if (!container) return null;
  if (activeCleanup) {
    try { activeCleanup(); } catch { /* noop */ }
    activeCleanup = null;
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const renderer = ensureRenderer();

  let loadingEl = container.querySelector('.viewer-loading');
  if (!loadingEl) {
    loadingEl = document.createElement('div');
    loadingEl.className = 'viewer-loading';
    container.appendChild(loadingEl);
  }
  loadingEl.textContent = 'Cargando modelo 3D…';
  loadingEl.hidden = false;

  renderer.domElement.className = 'three-canvas';
  container.insertBefore(renderer.domElement, container.firstChild);

  const scene = new THREE.Scene();
  scene.environment = sharedEnvMap;

  const w = Math.max(100, container.clientWidth || 420);
  const h = Math.max(100, container.clientHeight || 480);
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const camera = new THREE.PerspectiveCamera(34, w / h, 0.08, 40);

  // Luces de estudio + bordes verde ácido y rosa street
  scene.add(new THREE.HemisphereLight('#ffffff', '#1b1b22', 0.95));

  const key = new THREE.DirectionalLight('#ffffff', 1.45);
  key.position.set(2.4, 3.8, 3.2);
  scene.add(key);

  const fill = new THREE.DirectionalLight('#dfe8ff', 0.65);
  fill.position.set(-2.6, 2.0, 2.2);
  scene.add(fill);

  const rimLime = new THREE.DirectionalLight('#C6FF00', 1.2);
  rimLime.position.set(-3.0, 2.2, -2.0);
  scene.add(rimLime);

  const rimPink = new THREE.DirectionalLight('#FF3D7F', 0.9);
  rimPink.position.set(3.0, 1.4, -2.0);
  scene.add(rimPink);

  // Piso sutil y sombra de contacto en y = 0
  const shadowTex = makeContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  scene.add(shadow);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 1.15;
  controls.maxDistance = 4.6;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.minPolarAngle = Math.PI * 0.14;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 1.1;

  let curState = {
    type,
    color,
    brand,
    print,
    gender: gender === 'female' ? 'female' : 'male',
    fullSet: Boolean(fullSet),
  };

  function applyCameraPreset(instant = true) {
    const isBottom = BOTTOM_TYPES.has(curState.type);
    const targetY = (curState.fullSet || isBottom) ? 0.88 : 0.98;
    const camZ = (curState.fullSet || isBottom) ? 3.25 : 3.05;
    if (instant) {
      camera.position.set(0.32, targetY + 0.16, camZ);
      controls.target.set(0, targetY, 0);
      controls.update();
    }
  }
  applyCameraPreset(true);

  let idleTimer = null;
  const onStart = () => {
    controls.autoRotate = false;
    if (idleTimer) clearTimeout(idleTimer);
  };
  const onEnd = () => {
    if (reducedMotion) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { controls.autoRotate = true; }, 3500);
  };
  controls.addEventListener('start', onStart);
  controls.addEventListener('end', onEnd);

  let activeHuman = null;
  let fallbackGarment = null;
  let loadReqId = 0;
  let disposed = false;

  async function mountHuman(targetGender) {
    const req = ++loadReqId;
    if (loadingEl) {
      loadingEl.textContent = 'Cargando modelo 3D…';
      loadingEl.hidden = false;
    }
    try {
      const model = await createHumanModel(targetGender);
      if (disposed || req !== loadReqId) {
        disposeHumanModel(model);
        return;
      }
      if (fallbackGarment) {
        scene.remove(fallbackGarment);
        disposeGarment(fallbackGarment);
        fallbackGarment = null;
      }
      if (activeHuman) {
        scene.remove(activeHuman);
        disposeHumanModel(activeHuman);
      }
      activeHuman = model;
      await configureOutfit(activeHuman, {
        type: curState.type,
        color: curState.color,
        brand: curState.brand,
        print: curState.print,
        fullSet: curState.fullSet,
      });
      snapOutfitColors(activeHuman);
      scene.add(activeHuman);
      shadow.position.y = 0.002;
      shadow.scale.setScalar(1.0);
      applyCameraPreset(true);
      if (loadingEl) loadingEl.hidden = true;
    } catch (err) {
      console.warn('No se pudo cargar el modelo humano GLB, usando respaldo:', err);
      if (disposed || req !== loadReqId) return;
      if (!fallbackGarment) {
        fallbackGarment = createGarment(curState.type, { color: curState.color, brand: curState.brand, print: curState.print });
        fallbackGarment.position.y = 1.0;
        scene.add(fallbackGarment);
      }
      shadow.position.y = 0.002;
      applyCameraPreset(true);
      if (loadingEl) loadingEl.hidden = true;
    }
  }

  mountHuman(curState.gender);

  const ro = new ResizeObserver(() => {
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && ch > 0) {
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch, false);
    }
  });
  ro.observe(container);

  let rafId = 0;
  let last = performance.now();

  function renderLoop(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(renderLoop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (activeHuman) {
      stepOutfitColor(activeHuman, dt);
    } else if (fallbackGarment) {
      stepGarmentColor(fallbackGarment, dt);
    }
    controls.update();
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(renderLoop);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    if (idleTimer) clearTimeout(idleTimer);
    ro.disconnect();
    controls.removeEventListener('start', onStart);
    controls.removeEventListener('end', onEnd);
    controls.dispose();
    if (activeHuman) {
      scene.remove(activeHuman);
      disposeHumanModel(activeHuman);
      activeHuman = null;
    }
    if (fallbackGarment) {
      scene.remove(fallbackGarment);
      disposeGarment(fallbackGarment);
      fallbackGarment = null;
    }
    shadowGeo.dispose();
    shadowMat.dispose();
    shadowTex.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
    if (activeCleanup === cleanup) activeCleanup = null;
  };
  activeCleanup = cleanup;

  return {
    setColor(hex, printUrl = undefined) {
      curState.color = hex;
      if (printUrl !== undefined) curState.print = printUrl;
      if (activeHuman) {
        configureOutfit(activeHuman, curState);
      } else if (fallbackGarment) {
        setGarmentColor(fallbackGarment, hex, printUrl);
      }
    },
    setGender(nextGender) {
      const g = nextGender === 'female' ? 'female' : 'male';
      if (g === curState.gender && activeHuman) return;
      curState.gender = g;
      mountHuman(g);
    },
    setFullSet(nextFull) {
      curState.fullSet = Boolean(nextFull);
      if (activeHuman) {
        configureOutfit(activeHuman, curState);
      }
    },
    resetCamera() {
      applyCameraPreset(true);
    },
    dispose: cleanup,
  };
}
