import "./style.css";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createTemperatureLabels } from "./temperature-labels";
import { createDetailPanel } from "./detail-panel";
import {
  createCpuView,
  findPart,
  createGpuView,
  findGpuPart,
  createRamView,
  findRamPart,
  createNvmeView,
  findNvmePart,
} from "./part-view";
import { startSensors, onStatus } from "./sensors";
import { isAdvancedMode } from "./mode-switch";

// ======================================================
// 0. AJUSTES DE RENDIMIENTO
// ======================================================

/// Fotogramas por segundo objetivo. Se ajusta al refresco de la pantalla
/// con un divisor entero (a 144 Hz: 72 FPS; a 60 Hz: 60 FPS).
const TARGET_FPS = 60;

/// Ticks de requestAnimationFrame que se miden al arrancar para saber el refresco
const CALIBRATION_TICKS = 45;

/// Fotogramas extra que se redibujan las etiquetas tras un cambio
const LABEL_FLUSH_FRAMES = 3;

// ======================================================
// 1. ESCENA
// ======================================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a1a);

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.01,
  1000
);

camera.position.set(0, 8, 12);

// ======================================================
// 2. RENDERER
// ======================================================

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

document.body.appendChild(renderer.domElement);

const temperatureLabels = createTemperatureLabels();
const detailPanel = createDetailPanel();
const cpuView = createCpuView();
const gpuView = createGpuView();
const ramView = createRamView();
const nvmeView = createNvmeView();
void startSensors();

// Componentes que se dividen en piezas con zoom (CPU, GPU, RAM y NVMe)
interface PartView {
  attach(model: THREE.Group): void;
  detach(): void;
  setFocus(part: string | null): void;
  partObject(part: string): THREE.Object3D | undefined;
  partBox?(part: string): THREE.Box3 | undefined;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  resize(width: number, height: number): void;
}

interface PartConfig {
  view: PartView;
  find: (obj: THREE.Object3D | null) => string | null;
  zoomable: string[];
}

const PART_VIEWS: Record<string, PartConfig> = {
  cpu: {
    view: cpuView,
    find: findPart,
    zoomable: ["ccd1", "iod"],
  },
  gpu: {
    view: gpuView,
    find: findGpuPart,
    zoomable: ["core", "ram", "power", "pcb", "pcie", "hdmi"],
  },
  ram: {
    view: ramView,
    find: findRamPart,
    zoomable: ["chips", "pcb", "dimm"],
  },
  nvme: {
    view: nvmeView,
    find: findNvmePart,
    zoomable: ["controller", "m2", "dram", "nand1", "nand2", "pcb"],
  },
};

// ======================================================
// 3. CONTROLES
// ======================================================

const controls = new OrbitControls(camera, renderer.domElement);

controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.target.set(0, 0, 0);

// ======================================================
// 4. ILUMINACIÓN
// ======================================================

scene.add(new THREE.AmbientLight(0xffffff, 2.0));

const d1 = new THREE.DirectionalLight(0xffffff, 2.4);
d1.position.set(8, 12, 6);
scene.add(d1);

const d2 = new THREE.DirectionalLight(0xffffff, 2.7);
d2.position.set(-6, 6, -4);
scene.add(d2);

// ======================================================
// 5. CARGADOR Y MODELOS
// ======================================================

const loader = new GLTFLoader();

let placa: THREE.Group | null = null;
let activeModel: THREE.Group | null = null;

// Caché de modelos individuales
const modelCache = new Map<string, Promise<THREE.Group>>();

const COMPONENT_NAMES = [
  "cpu",
"gpu",
"ram",
"nvme",
];

let selectedComponent: string | null = null;
let componentMode = false;

// Dentro de un componente: pieza con zoom, o null
let focusedPart: string | null = null;

// ======================================================
// 5b. ETIQUETAS DOM: SOLO SE REDIBUJAN CUANDO HACE FALTA
// ======================================================

// Los CSS2DRenderer reescriben el transform de cada etiqueta en cada render.
// En WebKitGTK eso es caro, así que solo se llaman cuando cambia algo.
let labelFlush = LABEL_FLUSH_FRAMES;

function requestLabelRender() {
  labelFlush = LABEL_FLUSH_FRAMES;
}

// Un dato nuevo de los sensores cambia el texto de las etiquetas
onStatus(() => {
  requestLabelRender();
});

// Detección de movimiento de cámara sin asignar memoria por fotograma
const lastCameraMatrix = new Float64Array(16);

function cameraMoved(): boolean {
  const e = camera.matrixWorld.elements;
  let changed = false;

  for (let i = 0; i < 16; i++) {
    if (e[i] !== lastCameraMatrix[i]) {
      lastCameraMatrix[i] = e[i];
      changed = true;
    }
  }

  return changed;
}

// ======================================================
// 6. GUARDAR LA CÁMARA
// ======================================================

interface SavedView {
  position: THREE.Vector3;
  target: THREE.Vector3;
  minDistance: number;
  maxDistance: number;
  enablePan: boolean;
}

let savedView: SavedView | null = null;
let savedPartView: SavedView | null = null;

function captureView(): SavedView {
  return {
    position: camera.position.clone(),
    target: controls.target.clone(),
    minDistance: controls.minDistance,
    maxDistance: controls.maxDistance,
    enablePan: controls.enablePan,
  };
}

function applyView(view: SavedView) {
  camera.position.copy(view.position);
  controls.target.copy(view.target);
  controls.minDistance = view.minDistance;
  controls.maxDistance = view.maxDistance;
  controls.enablePan = view.enablePan;
  controls.update();
}

// ======================================================
// 7. CARGAR PLACA BASE
// ======================================================

loader.load(
  "/models/placa.glb",

  (gltf) => {
    placa = gltf.scene;

    placa.rotation.set(Math.PI / 2, 0, 0);

    const box = new THREE.Box3().setFromObject(placa);
    const center = box.getCenter(new THREE.Vector3());

    placa.position.sub(center);

    scene.add(placa);

    temperatureLabels.attach(placa);
    requestLabelRender();

    console.log("Placa cargada correctamente.");
  },

  undefined,

  (error) => {
    console.error("Error cargando placa.glb:", error);
  }
);

// ======================================================
// 8. BUSCAR COMPONENTES EN LA PLACA
// ======================================================

function findComponent(
  obj: THREE.Object3D | null
): string | null {

  while (obj !== null) {
    const name = (obj.name || "").toLowerCase().trim();

    if (COMPONENT_NAMES.includes(name)) {
      return name;
    }

    obj = obj.parent;
  }

  return null;
}

// ======================================================
// 9. RAYCASTING (solo al hacer clic; no hay picking por fotograma)
// ======================================================

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function aimRay(clientX: number, clientY: number) {
  const rect = renderer.domElement.getBoundingClientRect();

  mouse.x =
  ((clientX - rect.left) / rect.width) * 2 - 1;

  mouse.y =
  -((clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
}

function getComponentAt(
  clientX: number,
  clientY: number
): string | null {

  if (!placa || componentMode) return null;

  aimRay(clientX, clientY);

  const intersects = raycaster.intersectObject(placa, true);

  for (const hit of intersects) {
    const component = findComponent(hit.object);

    if (component) {
      return component;
    }
  }

  return null;
}

/// Pieza (ccd1, iod, core, chips, nand1...) bajo el cursor
function getPartAt(
  clientX: number,
  clientY: number
): string | null {

  if (!activeModel || !selectedComponent) return null;

  const config = PART_VIEWS[selectedComponent];

  if (!config) return null;

  aimRay(clientX, clientY);

  const intersects = raycaster.intersectObject(activeModel, true);

  for (const hit of intersects) {
    const part = config.find(hit.object);

    if (part) {
      return part;
    }
  }

  return null;
}

// ======================================================
// 10. CARGAR Y PREPARAR MODELO INDIVIDUAL
// ======================================================

async function getComponentModel(
  component: string
): Promise<THREE.Group> {

  const cached = modelCache.get(component);

  if (cached) {
    return cached;
  }

  const modelPromise = loader
  .loadAsync(`/models/${component}.glb`)
  .then((gltf) => {

    // Creamos un contenedor para centrar el modelo
    const wrapper = new THREE.Group();

    wrapper.add(gltf.scene);

    wrapper.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(wrapper);
    const center = box.getCenter(new THREE.Vector3());

    wrapper.position.sub(center);

    wrapper.updateMatrixWorld(true);

    console.log(
      `Modelo ${component}.glb cargado correctamente.`
    );

    return wrapper;
  })
  .catch((error) => {

    modelCache.delete(component);

    throw error;
  });

  modelCache.set(component, modelPromise);

  return modelPromise;
}

// ======================================================
// 11. ENCUADRAR UNA CAJA U OBJETO (componente entero o una pieza)
// ======================================================

function frameBox(box: THREE.Box3) {

  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());

  const radius = Math.max(sphere.radius, 0.1);

  const fov = THREE.MathUtils.degToRad(camera.fov);

  const distance =
  (radius / Math.sin(fov / 2)) * 1.35;

  // Dirección desde la que observaremos el objeto
  const direction = new THREE.Vector3(1, 0.65, 1).normalize();

  camera.position
  .copy(center)
  .add(direction.multiplyScalar(distance));

  camera.lookAt(center);

  controls.target.copy(center);

  // Límites de zoom adaptados al tamaño
  controls.minDistance = radius * 0.25;
  controls.maxDistance = distance * 8;

  // Evitamos el desplazamiento lateral con clic derecho
  controls.enablePan = false;

  controls.update();
}

function frameObject(target: THREE.Object3D) {

  target.updateMatrixWorld(true);

  frameBox(new THREE.Box3().setFromObject(target));
}

// ======================================================
// 12. ENTRAR EN LA VISTA INDIVIDUAL
// ======================================================

let loadToken = 0;

async function enterComponent(component: string) {

  if (!COMPONENT_NAMES.includes(component)) return;
  if (componentMode) return;
  if (!placa) return;

  console.log(`Abriendo componente: ${component.toUpperCase()}`);

  selectedComponent = component;
  componentMode = true;

  const currentToken = ++loadToken;

  // Guardamos la vista actual de la placa
  savedView = captureView();

  // Ocultamos la placa
  scene.remove(placa);
  requestLabelRender();

  try {

    const model = await getComponentModel(component);

    // Evitar añadir modelos de solicitudes antiguas
    if (
      !componentMode ||
      currentToken !== loadToken ||
      selectedComponent !== component
    ) {
      return;
    }

    activeModel = model;

    scene.add(activeModel);

    // Centrar y ajustar la cámara
    frameObject(activeModel);

    const config = PART_VIEWS[component];

    if (config) {
      // CPU, GPU, RAM y NVMe muestran sus datos sobre cada pieza
      config.view.attach(activeModel);
    } else {
      detailPanel.show(component);
    }

    requestLabelRender();

    console.log(
      `Vista individual de ${component.toUpperCase()} activa.`
    );

  } catch (error) {

    console.error(
      `Error cargando ${component}.glb:`,
      error
    );

    returnToBoard();
  }
}

// ======================================================
// 12b. ZOOM A UNA PIEZA
// ======================================================

function enterPart(part: string) {

  if (!activeModel || !selectedComponent) return;
  if (focusedPart) return;

  const config = PART_VIEWS[selectedComponent];

  if (!config || !config.zoomable.includes(part)) return;

  const obj = config.view.partObject(part);

  if (!obj) return;

  // Piezas formadas por varios objetos (p. ej. los chips de la RAM):
  // se encuadra la caja que los envuelve a todos
  const box = config.view.partBox?.(part);

  savedPartView = captureView();
  focusedPart = part;

  if (box && !box.isEmpty()) {
    frameBox(box);
  } else {
    frameObject(obj);
  }

  config.view.setFocus(part);
  requestLabelRender();

  console.log(`Zoom a ${part}.`);
}

function exitPart() {

  if (!focusedPart || !selectedComponent) return;

  if (savedPartView) {
    applyView(savedPartView);
  }

  savedPartView = null;
  focusedPart = null;

  PART_VIEWS[selectedComponent]?.view.setFocus(null);
  requestLabelRender();

  console.log("Vuelta a la vista del componente.");
}

// ======================================================
// 13. VOLVER A LA PLACA BASE
// ======================================================

function returnToBoard() {

  if (!componentMode) return;

  console.log("Regresando a la placa base...");

  // Invalidar cargas pendientes
  loadToken++;

  // Ocultar paneles y etiquetas del componente
  detailPanel.hide();

  for (const config of Object.values(PART_VIEWS)) {
    config.view.setFocus(null);
    config.view.detach();
  }

  focusedPart = null;
  savedPartView = null;

  // Retirar modelo individual
  if (activeModel) {
    scene.remove(activeModel);
    activeModel = null;
  }

  // Recuperar placa
  if (placa) {
    scene.add(placa);
  }

  // Recuperar cámara original
  if (savedView) {
    applyView(savedView);
  }

  savedView = null;

  selectedComponent = null;
  componentMode = false;

  requestLabelRender();

  console.log("Placa base restaurada.");
}

/// Clic derecho: sube un nivel (pieza -> componente -> placa)
function goBack() {

  if (focusedPart) {
    exitPart();
    return;
  }

  if (componentMode) {
    returnToBoard();
  }
}

// ======================================================
// 14. SELECCIÓN DE COMPONENTES
// ======================================================

function selectComponent(component: string | null) {

  if (!component) {
    if (componentMode) {
      returnToBoard();
    } else {
      selectedComponent = null;
      console.log("Ningún componente seleccionado.");
    }

    return;
  }

  void enterComponent(component);
}

// ======================================================
// 15. DETECTAR CLIC SIN CONFUNDIRLO CON ARRASTRE
// ======================================================

const CLICK_THRESHOLD = 5;

let pointerStart: THREE.Vector2 | null = null;

renderer.domElement.addEventListener(
  "pointerdown",
  (event) => {

    // Clic derecho: subir un nivel
    if (event.button === 2) {

      event.preventDefault();

      goBack();

      return;
    }

    if (event.button !== 0) return;

    // Se puede hacer clic en la placa, o en las piezas de un componente
    const canPick =
    !componentMode ||
    (selectedComponent !== null &&
    selectedComponent in PART_VIEWS &&
    !focusedPart);

    if (!canPick) return;

    pointerStart = new THREE.Vector2(
      event.clientX,
      event.clientY
    );
  }
);

// Desactivar el menú contextual del navegador
renderer.domElement.addEventListener(
  "contextmenu",
  (event) => {
    event.preventDefault();
  }
);

window.addEventListener(
  "pointerup",
  (event) => {

    if (!pointerStart) return;

    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;

    const distance = Math.sqrt(dx * dx + dy * dy);

    pointerStart = null;

    // Si hubo movimiento, era un arrastre
    if (distance > CLICK_THRESHOLD) return;

    const rect = renderer.domElement.getBoundingClientRect();

    const insideCanvas =
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom;

    if (!insideCanvas) return;

    // Dentro de un componente: clic en una pieza -> zoom
    if (componentMode) {

      if (selectedComponent && selectedComponent in PART_VIEWS && !focusedPart) {
        const part = getPartAt(event.clientX, event.clientY);

        if (part) {
          enterPart(part);
        }
      }

      return;
    }

    const component = getComponentAt(
      event.clientX,
      event.clientY
    );

    selectComponent(component);
  }
);

// ======================================================
// 16. ANIMACIÓN (bucle continuo con ritmo estable)
// ======================================================

// Calibración del refresco de la pantalla y ritmo de renderizado
let refreshHz = 60;
let tickSkip = 1;
let tickCount = 0;
let calibrated = false;
let lastTickAt = 0;
const tickIntervals: number[] = [];

function calibrate(now: number) {

  if (calibrated) return;

  if (lastTickAt > 0) {
    tickIntervals.push(now - lastTickAt);
  }

  lastTickAt = now;

  if (tickIntervals.length < CALIBRATION_TICKS) return;

  // La mediana ignora los tirones aislados
  tickIntervals.sort((a, b) => a - b);

  const median = tickIntervals[tickIntervals.length >> 1];

  if (median > 0) {
    refreshHz = 1000 / median;
    tickSkip = Math.max(1, Math.round(refreshHz / TARGET_FPS));
  }

  tickIntervals.length = 0;
  calibrated = true;

  console.log(
    `Refresco medido: ${refreshHz.toFixed(0)} Hz; se renderiza 1 de cada ${tickSkip} ticks.`
  );
}

// Medidor de fotogramas: buffer circular, sin asignar memoria por fotograma
const FRAME_SAMPLES = 120;
const frameTimes = new Float64Array(FRAME_SAMPLES);
let frameCount = 0;
let lastRenderAt = 0;

function recordFrame(now: number) {

  if (lastRenderAt > 0) {
    frameTimes[frameCount % FRAME_SAMPLES] = now - lastRenderAt;
    frameCount++;
  }

  lastRenderAt = now;
}

function perfSummary() {

  const n = Math.min(frameCount, FRAME_SAMPLES);

  if (n === 0) return null;

  let sum = 0;
  let max = 0;

  for (let i = 0; i < n; i++) {
    const v = frameTimes[i];
    sum += v;
    if (v > max) max = v;
  }

  const avg = sum / n;

  return {
    fps: Math.round(1000 / avg),
    avgMs: Number(avg.toFixed(2)),
    maxMs: Number(max.toFixed(1)),
    refreshHz: Math.round(refreshHz),
    tickSkip,
  };
}

function animate(now = 0) {

  // El bucle nunca se detiene: no hay "sueño" en reposo
  requestAnimationFrame(animate);

  // En modo avanzado el 3D no se ve: no se renderiza
  if (isAdvancedMode()) {
    lastTickAt = 0;
    lastRenderAt = 0;
    return;
  }

  calibrate(now);

  // Ritmo estable: se renderiza 1 de cada `tickSkip` ticks de la pantalla
  tickCount++;

  if (calibrated && tickCount % tickSkip !== 0) return;

  recordFrame(now);

  controls.update();

  renderer.render(scene, camera);

  // Las etiquetas DOM solo se redibujan si algo cambió
  if (cameraMoved()) {
    labelFlush = LABEL_FLUSH_FRAMES;
  }

  if (labelFlush > 0) {
    labelFlush--;

    temperatureLabels.render(scene, camera);

    for (const config of Object.values(PART_VIEWS)) {
      config.view.render(scene, camera);
    }
  }
}

animate();

// ======================================================
// 17. RESIZE
// ======================================================

window.addEventListener("resize", () => {

  camera.aspect = window.innerWidth / window.innerHeight;

  camera.updateProjectionMatrix();

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
  );

  temperatureLabels.resize(window.innerWidth, window.innerHeight);

  for (const config of Object.values(PART_VIEWS)) {
    config.view.resize(window.innerWidth, window.innerHeight);
  }

  requestLabelRender();
});

// ======================================================
// 18. API DE DEBUG
// ======================================================

(window as any).hardwareMonitor = {

  get placa() {
    return placa;
  },

  get activeModel() {
    return activeModel;
  },

  get selectedComponent() {
    return selectedComponent;
  },

  get componentMode() {
    return componentMode;
  },

  get focusedPart() {
    return focusedPart;
  },

  /// Fotogramas por segundo y tiempos de los últimos 120 fotogramas
  get perf() {
    return perfSummary();
  },

  selectComponent,
  returnToBoard,
  getComponentAt,

  scene,
  camera,
  renderer,
  controls,
};

console.log("Monitor 3D iniciado correctamente.");
