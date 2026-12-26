import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const section = document.getElementById('modelSection');
const container = document.getElementById('modelContainer');
const statusEl = document.getElementById('modelStatus');
const assembleButton = document.querySelector('[data-model-action="assemble"]');
const explodeButton = document.querySelector('[data-model-action="explode"]');
const resetButton = document.querySelector('[data-model-action="reset"]');
const zoomInButton = document.querySelector('[data-model-action="zoom-in"]');
const zoomOutButton = document.querySelector('[data-model-action="zoom-out"]');

if (section && container) {
  initModelViewer();
}

function initModelViewer() {
  const modelUrl = section.dataset.model;

  const setStatus = (text) => {
    if (!statusEl) return;
    if (text) {
      statusEl.textContent = text;
      statusEl.hidden = false;
    } else {
      statusEl.hidden = true;
    }
  };

  const fail = (message, error) => {
    setStatus(message);
    if (error) console.error('[model-viewer]', error);
  };

  if (!modelUrl) {
    fail('Не удалось загрузить 3D-модель: не указан файл модели.');
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (error) {
    fail('3D-модель недоступна в этом браузере.', error);
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-label', 'Интерактивная 3D-модель');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);

  const hemisphereLight = new THREE.HemisphereLight(0xffffff, 0x17304f, 2.4);
  scene.add(hemisphereLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
  keyLight.position.set(6, 9, 10);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x8fd8ff, 1.4);
  fillLight.position.set(-8, -5, -7);
  scene.add(fillLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.rotateSpeed = 0.8;
  controls.zoomSpeed = 0.8;

  const reduceMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ANIMATION_DURATION = reduceMotion ? 0 : 950;
  const EPSILON = 1e-12;

  let parts = [];
  let animation = null;
  let fitState = null;
  let userMovedCamera = false;
  let targetExploded = false;
  let isReady = false;
  let inView = true;
  let rafId = 0;

  controls.addEventListener('start', () => {
    userMovedCamera = true;
  });

  const syncSize = () => {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const distanceForRadius = (radius, aspect) => {
    const halfVertical = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * aspect);
    return (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * 1.05;
  };

  const applyFit = () => {
    if (!fitState) return;
    const assembledDistance = distanceForRadius(fitState.radiusAssembled, camera.aspect);
    const explodedDistance = distanceForRadius(fitState.radiusExploded, camera.aspect);
    const distance = targetExploded ? explodedDistance : assembledDistance;

    camera.position.copy(fitState.center).addScaledVector(fitState.viewDir, distance);
    camera.near = Math.max(assembledDistance / 100, 0.001);
    camera.far = explodedDistance * 100;
    camera.updateProjectionMatrix();

    controls.target.copy(fitState.center);
    controls.minDistance = assembledDistance * 0.25;
    controls.maxDistance = explodedDistance * 2.5;
    controls.update();
  };

  const zoomBy = (factor) => {
    if (!isReady || !fitState || animation) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    if (distance < EPSILON) return;
    const nextDistance = THREE.MathUtils.clamp(
      distance * factor,
      controls.minDistance,
      controls.maxDistance
    );
    if (Math.abs(nextDistance - distance) < EPSILON) return;
    userMovedCamera = true;
    offset.setLength(nextDistance);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  };

  const resetView = () => {
    if (!isReady || !fitState) return;
    animation = null;
    controls.enabled = true;
    targetExploded = false;
    if (parts.length >= 2) {
      parts.forEach((part) => {
        part.object.position.copy(part.assembled);
      });
    }
    userMovedCamera = false;
    applyFit();
  };

  const hasMesh = (object) => {
    let found = false;
    object.traverse((node) => {
      if (node.isMesh) found = true;
    });
    return found;
  };

  const pickComponents = (root) => {
    let current = root;
    for (let depth = 0; depth < 16; depth += 1) {
      const children = current.children.filter(hasMesh);
      if (children.length === 1 && !children[0].isMesh) {
        current = children[0];
        continue;
      }
      if (children.length >= 1) return children;
      break;
    }
    return [];
  };

  const fallbackDirection = (index, total) => {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const y = 1 - ((index + 0.5) / Math.max(total, 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * index;
    return new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
  };

  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  const boxRadiusFromCenter = (box, center) => {
    let maxSquared = 0;
    [box.min.x, box.max.x].forEach((x) => {
      [box.min.y, box.max.y].forEach((y) => {
        [box.min.z, box.max.z].forEach((z) => {
          const dx = x - center.x;
          const dy = y - center.y;
          const dz = z - center.z;
          const squared = dx * dx + dy * dy + dz * dz;
          if (squared > maxSquared) maxSquared = squared;
        });
      });
    });
    return Math.sqrt(maxSquared);
  };

  const prepareParts = (root, components) => {
    root.updateMatrixWorld(true);

    const modelBox = new THREE.Box3().setFromObject(root);
    if (modelBox.isEmpty()) return null;

    const centerWorld = modelBox.getCenter(new THREE.Vector3());
    const modelSize = modelBox.getSize(new THREE.Vector3());
    const maxDimension = Math.max(modelSize.x, modelSize.y, modelSize.z) || 1;

    const items = components.map((object, index) => {
      const box = new THREE.Box3().setFromObject(object);
      const boxCenter = box.getCenter(new THREE.Vector3());
      const direction = boxCenter.clone().sub(centerWorld);
      if (direction.lengthSq() < EPSILON) {
        direction.copy(fallbackDirection(index, components.length));
      }
      direction.normalize();
      return {
        object,
        box,
        boxCenter,
        direction,
        assembled: object.position.clone(),
        exploded: null
      };
    });

    const maxDistance = items.reduce((max, item) => (
      Math.max(max, item.boxCenter.distanceTo(centerWorld))
    ), 0);
    const extraOffset = Math.max(maxDistance, maxDimension * 0.25) * 0.95;
    const explodedBox = new THREE.Box3();

    items.forEach((item) => {
      const targetWorld = item.boxCenter.clone().addScaledVector(item.direction, extraOffset);
      item.exploded = item.object.parent.worldToLocal(targetWorld.clone());
      explodedBox.union(item.box.clone().translate(item.direction.clone().multiplyScalar(extraOffset)));
    });

    return {
      items,
      centerWorld,
      radiusAssembled: boxRadiusFromCenter(modelBox, centerWorld),
      radiusExploded: boxRadiusFromCenter(explodedBox, centerWorld)
    };
  };

  const setExploded = (exploded) => {
    if (!isReady || parts.length < 2 || !fitState) return;
    if (!animation && exploded === targetExploded) return;

    targetExploded = exploded;
    const from = parts.map((part) => part.object.position.clone());
    const to = parts.map((part) => (exploded ? part.exploded : part.assembled).clone());

    const viewDirection = camera.position.clone().sub(controls.target);
    if (viewDirection.lengthSq() < EPSILON) {
      viewDirection.copy(fitState.viewDir);
    } else {
      viewDirection.normalize();
    }
    const startDistance = camera.position.distanceTo(controls.target);
    const targetDistance = distanceForRadius(
      exploded ? fitState.radiusExploded : fitState.radiusAssembled,
      camera.aspect
    );

    if (ANIMATION_DURATION === 0) {
      parts.forEach((part, index) => part.object.position.copy(to[index]));
      camera.position.copy(fitState.center).addScaledVector(viewDirection, targetDistance);
      controls.update();
      animation = null;
      return;
    }

    animation = {
      start: performance.now(),
      duration: ANIMATION_DURATION,
      from,
      to,
      viewDirection,
      startDistance,
      targetDistance
    };
    controls.enabled = false;
  };

  if (assembleButton) {
    assembleButton.addEventListener('click', () => setExploded(false));
  }
  if (explodeButton) {
    explodeButton.addEventListener('click', () => setExploded(true));
  }
  if (resetButton) {
    resetButton.addEventListener('click', resetView);
  }
  if (zoomInButton) {
    zoomInButton.addEventListener('click', () => zoomBy(0.8));
  }
  if (zoomOutButton) {
    zoomOutButton.addEventListener('click', () => zoomBy(1.25));
  }

  const renderFrame = (now) => {
    rafId = requestAnimationFrame(renderFrame);
    if (!inView || document.hidden) return;

    if (animation) {
      const progress = Math.min((now - animation.start) / animation.duration, 1);
      const eased = easeInOutCubic(progress);
      parts.forEach((part, index) => {
        part.object.position.lerpVectors(animation.from[index], animation.to[index], eased);
      });
      const distance = THREE.MathUtils.lerp(animation.startDistance, animation.targetDistance, eased);
      camera.position.copy(fitState.center).addScaledVector(animation.viewDirection, distance);
      if (progress >= 1) {
        animation = null;
        controls.enabled = true;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  };

  const startRendering = () => {
    if (!rafId) rafId = requestAnimationFrame(renderFrame);
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
    }, { threshold: 0.01 });
    observer.observe(section);
  }

  syncSize();

  if ('ResizeObserver' in window) {
    const resizeObserver = new ResizeObserver(() => {
      syncSize();
      if (!userMovedCamera && !animation) applyFit();
    });
    resizeObserver.observe(container);
  } else {
    window.addEventListener('resize', () => {
      syncSize();
      if (!userMovedCamera && !animation) applyFit();
    });
  }

  const loader = new GLTFLoader();

  loader.load(
    modelUrl,
    (gltf) => {
      const root = gltf.scene;
      scene.add(root);
      root.updateMatrixWorld(true);

      const components = pickComponents(root);
      if (components.length === 0) {
        fail('В 3D-модели не найдено частей для отображения.');
        return;
      }

      const prepared = prepareParts(root, components);
      if (!prepared) {
        fail('Не удалось определить размеры 3D-модели.');
        return;
      }

      parts = prepared.items;
      fitState = {
        center: prepared.centerWorld.clone(),
        viewDir: new THREE.Vector3(0.5, 0.35, 1).normalize(),
        radiusAssembled: Math.max(prepared.radiusAssembled, 0.001),
        radiusExploded: Math.max(prepared.radiusExploded, 0.001)
      };
      targetExploded = false;

      syncSize();
      applyFit();
      startRendering();

      isReady = true;

      if (resetButton) resetButton.disabled = false;
      if (zoomInButton) zoomInButton.disabled = false;
      if (zoomOutButton) zoomOutButton.disabled = false;

      if (parts.length < 2) {
        setStatus('Для разборки модель должна состоять из нескольких частей.');
        return;
      }

      setStatus(null);
      if (assembleButton) assembleButton.disabled = false;
      if (explodeButton) explodeButton.disabled = false;
    },
    (event) => {
      if (!event || !event.total || !statusEl || statusEl.hidden) return;
      const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
      statusEl.textContent = `Загрузка 3D-модели… ${percent}%`;
    },
    (error) => {
      fail('Не удалось загрузить 3D-модель. Проверьте файл модели.', error);
    }
  );
}
