// Escena Hero 3D: modelo humano real vestido con un conjunto destacado del catálogo
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { configureOutfit, createHumanModel, disposeHumanModel, snapOutfitColors } from './humanModel.js';
import { createGarment, disposeGarment } from './garments.js';
import { state } from '../store.js';

export function mountHeroScene(container) {
  if (!container) return null;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.className = 'hero-canvas';

  const w = Math.max(200, container.clientWidth || window.innerWidth);
  const h = Math.max(200, container.clientHeight || 540);
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(34, w / h, 0.08, 40);

  scene.add(new THREE.HemisphereLight('#ffffff', '#111116', 0.92));
  const key = new THREE.DirectionalLight('#ffffff', 1.45);
  key.position.set(2.8, 4.2, 3.8);
  scene.add(key);
  const rimLime = new THREE.DirectionalLight('#C6FF00', 1.35);
  rimLime.position.set(-3.2, 2.0, -2.0);
  scene.add(rimLime);
  const rimPink = new THREE.DirectionalLight('#FF3D7F', 1.05);
  rimPink.position.set(3.2, 1.0, -2.0);
  scene.add(rimPink);

  const stage = new THREE.Group();
  scene.add(stage);

  // Anillo neón sutil detrás del modelo
  const ringGeo = new THREE.TorusGeometry(0.95, 0.014, 10, 96);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#C6FF00', transparent: true, opacity: 0.32 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(0, 1.05, -0.55);
  stage.add(ring);

  function layoutByAspect() {
    const narrow = container.clientWidth < 720;
    if (narrow) {
      stage.position.set(0.32, 0.12, 0);
      camera.position.set(0, 1.06, 3.65);
      camera.lookAt(0.08, 0.96, 0);
    } else {
      // Desplazar modelo hacia la derecha para dejar limpio el título y CTA
      stage.position.set(0.72, 0, 0);
      camera.position.set(0, 1.06, 3.15);
      camera.lookAt(0.15, 0.95, 0);
    }
  }
  layoutByAspect();

  const hideLoader = () => {
    const loader = container.querySelector('#hero-3d-loader');
    if (loader) loader.hidden = true;
  };

  let humanModel = null;
  let fallback = null;
  let disposed = false;

  // Buscar un hoodie destacado con estampa real (o primer hoodie con estampa)
  const heroProd =
    state.products.find((p) => p.model3d === 'hoodie' && p.tags?.includes('destacado') && p.colors?.[0]?.print) ||
    state.products.find((p) => p.model3d === 'hoodie' && p.colors?.[0]?.print);
  const heroColor = heroProd?.colors?.[0]?.hex || '#17171A';
  const heroBrand = heroProd?.brand || 'STREETFLOW';
  const heroPrint = heroProd?.colors?.[0]?.print || null;

  createHumanModel('male')
    .then(async (model) => {
      if (disposed) {
        disposeHumanModel(model);
        return;
      }
      humanModel = model;
      await configureOutfit(humanModel, {
        type: 'hoodie',
        color: heroColor,
        brand: heroBrand,
        print: heroPrint,
        fullSet: true,
      });
      snapOutfitColors(humanModel);
      stage.add(humanModel);
      hideLoader();
      renderer.render(scene, camera);
    })
    .catch(() => {
      if (disposed) return;
      fallback = createGarment('hoodie', { color: heroColor, brand: heroBrand, print: heroPrint });
      fallback.position.set(0, 1.02, 0);
      stage.add(fallback);
      hideLoader();
      renderer.render(scene, camera);
    });

  let mouseX = 0;
  const onMove = (e) => {
    mouseX = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * 0.48;
  };
  if (!reducedMotion) window.addEventListener('pointermove', onMove, { passive: true });

  const ro = new ResizeObserver(() => {
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && ch > 0) {
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch, false);
      layoutByAspect();
      if (reducedMotion) renderer.render(scene, camera);
    }
  });
  ro.observe(container);

  let isVisible = true;
  let rafId = 0;
  let last = performance.now();
  let t = 0;

  const io = new IntersectionObserver((entries) => {
    isVisible = entries[0]?.isIntersecting ?? true;
    if (isVisible && !reducedMotion && !rafId && !disposed) {
      last = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }, { threshold: 0.05 });
  io.observe(container);

  const onVis = () => {
    if (document.hidden) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (isVisible && !reducedMotion && !rafId && !disposed) {
      last = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };
  document.addEventListener('visibilitychange', onVis);

  function tick(now) {
    if (disposed || !isVisible || document.hidden) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;

    const targetYaw = -0.22 + Math.sin(t * 0.55) * 0.34 + mouseX;
    if (humanModel) {
      humanModel.rotation.y += (targetYaw - humanModel.rotation.y) * Math.min(1, dt * 4);
    } else if (fallback) {
      fallback.rotation.y += (targetYaw - fallback.rotation.y) * Math.min(1, dt * 4);
    }
    ring.rotation.z = t * 0.16;
    renderer.render(scene, camera);
  }

  renderer.render(scene, camera);
  if (!reducedMotion) rafId = requestAnimationFrame(tick);

  return {
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
      if (humanModel) disposeHumanModel(humanModel);
      if (fallback) disposeGarment(fallback);
      ringGeo.dispose();
      ringMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
