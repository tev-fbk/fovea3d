import * as THREE from '../vendor/three/three.module.min.js';
import {OrbitControls} from '../vendor/three/OrbitControls.js';

const assetRoot = new URL('../pointclouds/', import.meta.url);
const byId = id => document.getElementById(id);
const labels = {qwen: 'Fovea3D · Qwen3.5-9B', vicuna: 'Fovea3D · Vicuna1.5-7B', baseline: '3D-LLaVA · Vicuna1.5-7B', reference: 'Annotated reference', rgb: 'Original scan colours'};
const colours = {qwen: '#d72f68', vicuna: '#d72f68', baseline: '#c97516', reference: '#188c65'};

async function fetchFile(name, json = false) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(new URL(name, assetRoot), {signal: controller.signal});
    if (!response.ok) throw new Error(`Could not load ${name}: ${response.status}`);
    return await (json ? response.json() : response.arrayBuffer());
  } finally { clearTimeout(timeout); }
}

export async function initViewer({focus = false} = {}) {
  const manifest = await fetchFile('manifest.json', true);
  const stage = byId('viewer-stage');
  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.setClearColor('#f7f8fb');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.localClippingEnabled = true;
  const canvas = renderer.domElement;
  // Keep the real result preview visible until the first 3D frame is ready.
  canvas.style.visibility = 'hidden';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Interactive 3D point cloud. Drag to rotate and scroll to zoom.');
  canvas.setAttribute('aria-describedby', 'viewer-help viewer-status');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 200);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 0.15;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.94;
  controls.listenToKeyEvents(canvas);
  const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 2);
  const material = new THREE.PointsMaterial({vertexColors: true, size: 2.5, sizeAttenuation: false, clippingPlanes: [clip]});
  let geometry, cloud, active, positions, originalColours, bits, currentScene;
  let requestId = 0;
  const cache = new Map();
  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const width = stage.clientWidth, height = stage.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  controls.addEventListener('change', render);

  function frame(targetOnly = false) {
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = 0; i < bits.length; i++) {
      if (!targetOnly || (bits[i] & 1)) bounds.expandByPoint(point.fromArray(positions, i * 3));
    }
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const fitFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
    const distance = Math.max(sphere.radius, 0.2) / Math.sin(fitFov) * 1.08;
    const direction = new THREE.Vector3(0.7, 1.1, 1.0).normalize();
    controls.target.copy(sphere.center);
    camera.position.copy(sphere.center).addScaledVector(direction, distance);
    camera.updateProjectionMatrix();
    controls.update();
    render();
  }

  function setHeight() {
    const height = Number(byId('viewer-height').value);
    const full = height >= Number(byId('viewer-height').max);
    clip.constant = full ? 100 : height;
    byId('viewer-height-value').textContent = full ? 'Full' : `${height.toFixed(2)} m`;
    byId('viewer-height').setAttribute('aria-valuetext', full ? 'Full scene height' : `${height.toFixed(2)} metres above the lowest scan point`);
    render();
  }

  function paint() {
    if (!active) return;
    const mode = byId('mask-choice').value;
    const mask = active.mask_bits[mode] || 0;
    const highlight = new THREE.Color(colours[mode] || '#ffffff');
    const values = geometry.getAttribute('color');
    const targetIndices = [];
    for (let i = 0; i < bits.length; i++) {
      const selected = (bits[i] & mask) !== 0;
      if (selected) {
        values.setXYZ(i, highlight.r, highlight.g, highlight.b);
        targetIndices.push(i);
      } else {
        // Lift the context toward the light canvas without obscuring its colours.
        const mix = mode === 'rgb' ? 0 : 0.18;
        values.setXYZ(i, originalColours[i * 3] * (1 - mix) + mix, originalColours[i * 3 + 1] * (1 - mix) + mix, originalColours[i * 3 + 2] * (1 - mix) + mix);
      }
    }
    values.needsUpdate = true;
    geometry.setIndex(byId('viewer-context').checked || mode === 'rgb' ? null : targetIndices);
    byId('viewer-context').disabled = mode === 'rgb';
    const count = manifest.scenes[active.scene].count.toLocaleString();
    byId('viewer-status').textContent = `${labels[mode]} · ${active.benchmark} · ${active.scene} · ${count} original points. ${mode === 'rgb' ? 'No mask overlay.' : `${targetIndices.length.toLocaleString()} points in this mask, highlighted in ${mode === 'baseline' ? 'orange' : mode === 'reference' ? 'green' : 'pink'}.`}`;
    canvas.setAttribute('aria-label', `${labels[mode]} for ${active.label}. Interactive point cloud; navigation instructions below.`);
    render();
  }

  async function selectExample(index) {
    const id = ++requestId;
    const example = manifest.examples[index];
    byId('viewer-status').textContent = `Loading ${example.label}…`;
    const descriptor = manifest.scenes[example.scene];
    try {
      let data = cache.get(example.scene);
      const [buffer, masks] = await Promise.all([
        data ? Promise.resolve(null) : fetchFile(descriptor.file), fetchFile(example.masks)
      ]);
      if (id !== requestId) return;
      if (!data) {
        if (buffer.byteLength !== descriptor.count * 15) throw new Error('Unexpected point-cloud length');
        const xyz = new Float32Array(buffer, 0, descriptor.count * 3);
        const rgb = new Uint8Array(buffer, descriptor.count * 12, descriptor.count * 3);
        const linearRGB = new Float32Array(rgb.length);
        for (let i = 0; i < rgb.length; i++) {
          const c = rgb[i] / 255;
          linearRGB[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        }
        data = {xyz, linearRGB};
        cache.set(example.scene, data);
      }
      if (masks.byteLength !== descriptor.count) throw new Error('Mask and point counts differ');
      const changedScene = currentScene !== example.scene;
      active = example;
      currentScene = example.scene;
      positions = data.xyz;
      originalColours = data.linearRGB;
      bits = new Uint8Array(masks);
      if (cloud) scene.remove(cloud);
      if (geometry) geometry.dispose();
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(originalColours.slice(), 3));
      geometry.computeBoundingSphere();
      cloud = new THREE.Points(geometry, material);
      scene.add(cloud);
      byId('viewer-request').textContent = `“${example.instruction}”`;
      byId('viewer-scores').replaceChildren(...['qwen', 'vicuna', 'baseline'].map(variant => {
        const item = document.createElement('span');
        item.textContent = `${labels[variant]}: IoU ${example.scores[variant].toFixed(3)}`;
        return item;
      }));
      if (changedScene) {
        byId('viewer-height').max = (Math.ceil(descriptor.height * 20) / 20).toString();
        byId('viewer-height').value = Math.min(1.8, Number(byId('viewer-height').max)).toString();
        setHeight();
        frame();
      }
      document.querySelectorAll('#scene-choices button').forEach(button => {
        button.setAttribute('aria-pressed', String(Number(button.dataset.example) === index));
      });
      paint();
    } catch (error) {
      if (id !== requestId) return;
      byId('viewer-status').textContent = 'This example could not load. Select another example or try this one again.';
      if (!active) throw error;
      console.error(error);
    }
  }

  document.querySelectorAll('#scene-choices button').forEach(button => {
    button.title = manifest.examples[Number(button.dataset.example)].label;
  });
  stage.append(canvas);
  resize();
  try { await selectExample(0); }
  catch (error) {
    controls.dispose(); material.dispose(); renderer.dispose(); canvas.remove();
    throw error;
  }
  canvas.style.visibility = '';
  stage.classList.add('is-ready');
  byId('pointcloud-viewer').classList.add('is-ready');
  observer.observe(stage);
  document.querySelectorAll('#pointcloud-viewer fieldset').forEach(fieldset => { fieldset.disabled = false; });
  document.querySelectorAll('#scene-choices button').forEach(button => {
    button.addEventListener('click', () => selectExample(Number(button.dataset.example)));
  });
  byId('mask-choice').addEventListener('change', paint);
  byId('viewer-context').addEventListener('change', paint);
  byId('viewer-height').addEventListener('input', setHeight);
  byId('viewer-reset').addEventListener('click', () => frame());
  byId('viewer-focus').addEventListener('click', () => frame(true));
  function rotate(angle) {
    const offset = camera.position.clone().sub(controls.target).applyAxisAngle(camera.up, angle);
    camera.position.copy(controls.target).add(offset);
    controls.update(); render();
  }
  function zoom(scale) {
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * scale, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(offset);
    controls.update(); render();
  }
  byId('viewer-left').addEventListener('click', () => rotate(Math.PI / 12));
  byId('viewer-right').addEventListener('click', () => rotate(-Math.PI / 12));
  byId('viewer-in').addEventListener('click', () => zoom(0.8));
  byId('viewer-out').addEventListener('click', () => zoom(1.25));
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    byId('viewer-status').textContent = 'The 3D graphics connection was interrupted. Reload the page to reopen the viewer; static examples are below.';
  });
  if (focus) canvas.focus({preventScroll: true});
}
