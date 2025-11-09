// Lidor's Basketball Game

///////////////////////////////////////////////////////////////////////////
// IMPORTS:
///////////////////////////////////////////////////////////////////////////

import { OrbitControls } from "./OrbitControls.js";

///////////////////////////////////////////////////////////////////////////
// CONSTANTS:
///////////////////////////////////////////////////////////////////////////

// Physics constants
const GRAVITY = new THREE.Vector3(0, -9.8, 0);
const ballMass = 0.6;
const magnusCoeff = 0.05;
const MAX_WIND_STRENGTH = 5;

// Wind labels
const DIR_NAMES = [
  "↑ North",
  "↗ Northeast",
  "→ East",
  "↘ Southeast",
  "↓ South",
  "↙ Southwest",
  "← West",
  "↖ Northwest",
];

// Ball & court dimensions
const floorOffset = 0.105;
const ballRadius = 0.3;
const ballInitialY = ballRadius + floorOffset;
const minThrowSpeed = 2;
const maxThrowSpeed = 20;
const MIN_X = -7 + ballRadius;
const MAX_X = 7 - ballRadius;
const MIN_Z = -14 + ballRadius;
const MAX_Z = 14 - ballRadius;
const courtHalfZ = 14;
const threeRadius = 6.75;

// Manual-control parameters
const manualAccel = 400;
const manualFric = 4;
const maxManualSpeed = 40;

// Bounce & power settings
const restitution = 0.7;
const minPower = 0;
const maxPower = 100;
const powerStep = 1;

// Scene collections & records
const backboardBoxes = [];
const rimRings = [];
const cyls = [];
const hoops = [];
const netSegmentsPerHoop = [];
const particles = [];
const modePoints = { default: 0, free: 0, timed: 0, three: 0 };
const bestTimed = {
  30: { made: 0, attempts: 0, points: 0 },
  60: { made: 0, attempts: 0, points: 0 },
  90: { made: 0, attempts: 0, points: 0 },
  120: { made: 0, attempts: 0, points: 0 },
};

// Particles
const PARTICLE_GEO = new THREE.SphereGeometry(0.04, 8, 8);
const PARTICLE_MAT = new THREE.MeshBasicMaterial({
  color: 0xffff00,
  transparent: true,
  opacity: 1,
});
const particlePool = [];

// Trail
const DEFAULT_TRAIL_COLOR = 0xffa500;
const MADE_TRAIL_COLOR = 0x00ff00;
const SWISH_TRAIL_COLOR = 0x00ffff;

// Animation
const ENV_UPDATE_RATE = 60;

///////////////////////////////////////////////////////////////////////////
// GLOBAL VARIABLES:
///////////////////////////////////////////////////////////////////////////

// Physics toggles
let enableAirResistance = false;
let enableSpinEffects = false;
let enableWind = false;

// Wind state
let currentWind = new THREE.Vector3();
let needWindRefresh = false;
let ballSpin = new THREE.Vector3(0, 10, 0);
let ballAngularVelocity = new THREE.Vector3();
let windDiv;

// Manual control
let manualVelocity = new THREE.Vector3();

// Shot flags
let hasScoredThisShot = false;
let shotWentAboveHoop = false;
let bouncedOnGround = false;
let enteredFromBelow = false;

// Core objects
let ballMesh;
let ballVelocity = new THREE.Vector3();
let ballInFlight = false;

// Power & stats
let shotPower = 50;
let attempts = 0;
let madeShots = 0;
let combo = 0;
let lastPoints = 0;
let lastBonus = 0;
let maxCombo = 0;
let lastPointsThree = 0;

// Scoring
let homeScore = 0;
let awayScore = 0;
let touchedRim = false;
let touchedBackboard = false;
let aimMode = "auto";
let currentPeriod = 1;

// Mode scores
let freeHomeScore = 0;
let freeAwayScore = 0;
let timedHomeScore = 0;
let timedAwayScore = 0;
let threeHomeScore = 0;
let threeAwayScore = 0;

// Net state
let prevBallPos = new THREE.Vector3();
let netSwingActive = -1;
let swingStartTime = 0;

// Feedback
let _currentFeedback = null;

// UI elements
let startBtn, challengeSelect;
let nameInput, submitScoreBtn, viewLbBtn;

// Challenge state
let challengeActive = false;
let challengeDuration = 60;
let challengeTimeLeft = 0;
let challengeIntervalId = null;
let challengeAttempts = 0;
let challengeMade = 0;
let challengePoints = 0;
let lastChallengePoints = 0;

// Game mode
let currentMode = "default";

// Period state
const periods = {
  default: 1,
  free: 1,
  timed: 1,
  three: 1,
};

// Three-point setup
let threeSide = "home";
let threeAngle = (3 * Math.PI) / 2;
let lastThreeSide;
let lastThreeAngle;

// Trail toggle
let trailEnabled = true;

// UI update flag
let uiDirty = true;

// Animation state
let lastTime = performance.now();
let elapsedTime = 0;

// Frame count
let frameCount = 0;

//////////////////////////////////////////////////////////////////////////
// HELPER FUNCTIONS:
//////////////////////////////////////////////////////////////////////////

function degreesToRadians(deg) {
  return deg * (Math.PI / 180);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function makeLine(pts, mat) {
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
}

function makeRing(inner, outer, seg = 64) {
  return new THREE.Mesh(new THREE.RingGeometry(inner, outer, seg), WHITE_LINE);
}

function closestPointOnSegment(p, a, b) {
  const ab = b.clone().sub(a),
    t = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return a.clone().add(ab.multiplyScalar(t));
}

function updateBallOnArc() {
  const s = threeSide === "home" ? 1 : -1;
  const x = threeRadius * Math.cos(threeAngle);
  const y = ballInitialY;
  const z = s * (courtHalfZ + threeRadius * Math.sin(threeAngle));
  ballMesh.position.set(x, y, z);
}

function getRandomWind() {
  const θ = Math.random() * 2 * Math.PI;
  const s = Math.random() * MAX_WIND_STRENGTH;
  return new THREE.Vector3(Math.cos(θ) * s, 0, Math.sin(θ) * s);
}

function describeWind(vec) {
  const windNorth = -vec.x;
  const windEast = -vec.z;

  let angle = Math.atan2(windEast, windNorth);
  if (angle < 0) angle += 2 * Math.PI;

  const octant = Math.round(angle / (Math.PI / 4)) % 8;
  const dirName = DIR_NAMES[octant];

  const mag = vec.length();
  const bars = Math.ceil((mag / MAX_WIND_STRENGTH) * 5);
  const strength = "▁▂▃▅▇".slice(bars - 1, bars);

  return `${dirName} at strength ${bars}/5 ${strength}`;
}

function saveScore(name, score, duration) {
  const key = "bb_leaderboard";
  const board = JSON.parse(localStorage.getItem(key)) || [];
  board.push({ name, score, duration });
  localStorage.setItem(key, JSON.stringify(board));
}

function isBallSettled() {
  const nearlyZeroVel = ballVelocity.lengthSq() < 1e-4;
  const onGround = ballMesh.position.y <= ballInitialY + 1e-2;
  return !ballInFlight && nearlyZeroVel && onGround;
}

function detectEntryFromBelow() {
  hoops.forEach((h) => {
    const dx = ballMesh.position.x - h.center.x;
    const dz = ballMesh.position.z - h.center.z;
    const dist2d = Math.hypot(dx, dz);
    const crossedUp =
      prevBallPos.y < h.center.y &&
      ballMesh.position.y >= h.center.y &&
      ballVelocity.y > 0 &&
      dist2d <= h.radius - ballRadius * 0.1;
    if (crossedUp) enteredFromBelow = true;
  });
}

function markUI() {
  uiDirty = true;
}

function performWindRefreshIfNeeded() {
  if (needWindRefresh && isBallSettled()) {
    currentWind.copy(getRandomWind());
    windDiv.textContent = describeWind(currentWind);
    needWindRefresh = false;
  }
}

//////////////////////////////////////////////////////////////////////////
// SCENE, CAMERA, RENDERER, LISTENER:
//////////////////////////////////////////////////////////////////////////

// Scene setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const reflectables = [];

// Renderer setup
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
document.body.appendChild(renderer.domElement);

// Camera setup
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);

// Audio listener
const listener = new THREE.AudioListener();
window.listener = listener;
camera.add(listener);

// Override play & stop
const _origAudioPlay = THREE.Audio.prototype.play;
const _origAudioStop = THREE.Audio.prototype.stop;

THREE.Audio.prototype.stop = function () {
  if (this.source) {
    _origAudioStop.call(this);
  }
};

THREE.Audio.prototype.play = function () {
  if (this.isPlaying) {
    this.stop();
  }
  const ctx = this.context || listener.context;
  if (ctx.state === "suspended") {
    ctx.resume().then(() => {
      _origAudioPlay.call(this);
    });
  } else {
    _origAudioPlay.call(this);
  }
};

// Audio resume handlers
function resumeAudio() {
  if (listener.context.state === "suspended") {
    listener.context.resume();
  }
}
window.resumeAudio = resumeAudio;

// Unlock WebAudio on the first user interaction
window.addEventListener("click", resumeAudio, { once: true });
window.addEventListener("keydown", resumeAudio, { once: true });
window.addEventListener("touchstart", resumeAudio, { once: true });
window.addEventListener("pointerdown", resumeAudio, { once: true });

//////////////////////////////////////////////////////////////////////////
// SOUNDS:
//////////////////////////////////////////////////////////////////////////

// Audio loader
const audioLoader = new THREE.AudioLoader();

// Sound objects
const shootSound = new THREE.Audio(listener);
const bounceSound = new THREE.Audio(listener);
const scoreSound = new THREE.Audio(listener);
const chainSound = new THREE.Audio(listener);

window.shootSound = shootSound;
window.bounceSound = bounceSound;
window.scoreSound = scoreSound;
window.chainSound = chainSound;

// Load shoot effect
audioLoader.load(
  "/sounds/shoot.mp3",
  (b) => {
    shootSound.setBuffer(b);
    shootSound.setVolume(0.35);
  },
  undefined,
  (err) => console.error("Error loading shoot.mp3:", err)
);

// Load bounce effect
audioLoader.load(
  "/sounds/bounce.mp3",
  (b) => {
    bounceSound.setBuffer(b);
    bounceSound.setVolume(0.35);
  },
  undefined,
  (err) => console.error("Error loading bounce.mp3:", err)
);

// Load score effect
audioLoader.load(
  "/sounds/score.mp3",
  (b) => {
    scoreSound.setBuffer(b);
    scoreSound.setVolume(0.7);
  },
  undefined,
  (err) => console.error("Error loading score.mp3:", err)
);

// Load chain effect
audioLoader.load(
  "/sounds/chain.mp3",
  (b) => {
    chainSound.setBuffer(b);
    chainSound.setVolume(0.5);
  },
  undefined,
  (err) => console.error("Error loading chain.mp3:", err)
);

//////////////////////////////////////////////////////////////////////////
// LIGHTING:
//////////////////////////////////////////////////////////////////////////

// Ambient light
scene.add(new THREE.AmbientLight(0xffffff, 0.45));

// Main directional light
const mainLight = new THREE.DirectionalLight(0xffffff, 0.75);
mainLight.position.set(12, 20, 10);
mainLight.castShadow = true;
mainLight.shadow.mapSize.set(2048, 2048);
mainLight.shadow.camera.near = 0.5;
mainLight.shadow.camera.far = 50;
mainLight.shadow.camera.left = -15;
mainLight.shadow.camera.right = 15;
mainLight.shadow.camera.top = 15;
mainLight.shadow.camera.bottom = -15;
scene.add(mainLight);

// Fill directional light
const fillLight = new THREE.DirectionalLight(0xffffff, 0.35);
fillLight.position.set(-10, 15, -12);
fillLight.castShadow = true;
fillLight.shadow.mapSize.set(1024, 1024);
fillLight.shadow.camera.near = 0.5;
fillLight.shadow.camera.far = 50;
fillLight.shadow.camera.left = -15;
fillLight.shadow.camera.right = 15;
fillLight.shadow.camera.top = 15;
fillLight.shadow.camera.bottom = -15;
scene.add(fillLight);

// Spotlights around court
[
  [-6, 25, -8],
  [6, 25, -8],
  [-6, 25, 8],
  [6, 25, 8],
].forEach(([x, y, z]) => {
  const spot = new THREE.SpotLight(0xffffff, 0.08, 100, Math.PI / 6, 0.2, 1);
  spot.position.set(x, y, z);
  spot.target.position.set(0, 0, 0);
  spot.castShadow = true;
  scene.add(spot, spot.target);
});

//////////////////////////////////////////////////////////////////////////
// ENVIRONMENT MAP:
//////////////////////////////////////////////////////////////////////////

// Environment map for reflections
const cubeRT = new THREE.WebGLCubeRenderTarget(256, {
  format: THREE.RGBAFormat,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
});
const cubeCam = new THREE.CubeCamera(0.1, 1000, cubeRT);
scene.add(cubeCam);

//////////////////////////////////////////////////////////////////////////
// TEXTURES:
//////////////////////////////////////////////////////////////////////////

// Wood grain for court floor
function makeWoodTexture() {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#c68642";
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = `hsl(30,50%,${45 + Math.random() * 10}%)`;
    ctx.fillRect(0, y, size, 32);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 8);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

// Basketball Bumpy orange texture
function makeBallTexture() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#d35400";
  ctx.fillRect(0, 0, size, size);

  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 20 - 10;
    img.data[i] = THREE.MathUtils.clamp(img.data[i] + v, 0, 255);
    img.data[i + 1] = THREE.MathUtils.clamp(img.data[i + 1] + v, 0, 255);
    img.data[i + 2] = THREE.MathUtils.clamp(img.data[i + 2] + v, 0, 255);
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

// Transparent backboard decal
function makeBackboardTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.fillRect(0, 0, w, h);
  ctx.font = "bold 48px sans-serif";
  ctx.fillStyle = "#333";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("🏀 Lidor's Basketball", w / 2, 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

// Striped plastic bleachers
function makePlasticTexture() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#FFF8B0";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#EDE2A8";
  const stripeH = 64;
  for (let y = 0; y < size; y += stripeH * 2) {
    ctx.fillRect(0, y, size, stripeH);
  }

  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 30 - 15;
    img.data[i] = THREE.MathUtils.clamp(img.data[i] + v, 0, 255);
    img.data[i + 1] = THREE.MathUtils.clamp(img.data[i + 1] + v, 0, 255);
    img.data[i + 2] = THREE.MathUtils.clamp(img.data[i + 2] + v, 0, 255);
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.encoding = THREE.sRGBEncoding;
  return tex;
}

// Bump map for plastic seats
function makePlasticBump() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#888";
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 64) {
    for (let x = 0; x < size; x += 64) {
      ctx.beginPath();
      ctx.arc(x + 32, y + 32, 12, 0, Math.PI * 2);
      ctx.fillStyle = "#aaa";
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

//////////////////////////////////////////////////////////////////////////
// MATERIALS:
//////////////////////////////////////////////////////////////////////////

// Floor with wood grain
const floorMat = new THREE.MeshPhongMaterial({ map: makeWoodTexture() });

// Basketball physical material
const ballMat = new THREE.MeshPhysicalMaterial({
  map: makeBallTexture(),
  bumpMap: makeBallTexture(),
  bumpScale: 0.02,
  roughness: 1,
  metalness: 0,
  envMap: cubeRT.texture,
  envMapIntensity: 0.3,
});

// Transparent backboard
const BACKBOARD_MAT = new THREE.MeshPhongMaterial({
  map: makeBackboardTexture(),
  transparent: true,
});

// Line materials
const WHITE_LINE = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  side: THREE.DoubleSide,
});
const RECT_LINE = new THREE.LineBasicMaterial({
  color: 0xffffff,
  linewidth: 8,
});

// Bleacher seats
const bleacherMat = new THREE.MeshPhysicalMaterial({
  map: makePlasticTexture(),
  bumpMap: makePlasticBump(),
  bumpScale: 0.6,
  roughness: 0.5,
  metalness: 0,
  clearcoat: 0.1,
  clearcoatRoughness: 0.5,
  envMap: cubeRT.texture,
  envMapIntensity: 0.2,
});

//////////////////////////////////////////////////////////////////////////
// COURT:
//////////////////////////////////////////////////////////////////////////

function createBasketballCourt() {
  const W = 14;
  const L = 28;
  const y = floorOffset;
  const hw = W / 2;
  const hl = L / 2;

  // Floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.2, L), floorMat);
  floor.receiveShadow = true;
  scene.add(floor);

  // Boundary rectangle
  scene.add(
    makeLine(
      [
        new THREE.Vector3(-hw, y, -hl),
        new THREE.Vector3(hw, y, -hl),
        new THREE.Vector3(hw, y, hl),
        new THREE.Vector3(-hw, y, hl),
        new THREE.Vector3(-hw, y, -hl),
      ],
      WHITE_LINE
    )
  );

  // Half-court line
  scene.add(
    makeLine(
      [new THREE.Vector3(-hw, y, 0), new THREE.Vector3(hw, y, 0)],
      WHITE_LINE
    )
  );

  // Center circle
  const cc = makeRing(1.75, 1.85);
  cc.rotation.x = degreesToRadians(90);
  cc.position.set(0, y, 0);
  scene.add(cc);

  // Three-point arcs
  const tpR = 6.75;
  ["front", "back"].forEach((side) => {
    const s = side === "front" ? 1 : -1;
    const shape = new THREE.Shape();
    shape.absarc(
      0,
      0,
      tpR,
      s > 0 ? Math.PI : 0,
      s > 0 ? 2 * Math.PI : Math.PI,
      false
    );

    const arc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(shape.getPoints(100)),
      WHITE_LINE
    );
    arc.rotation.x = degreesToRadians(90);
    arc.position.set(0, y, s * hl);
    scene.add(arc);
  });

  // Free-throw lanes
  const keyW = 3.5;
  const ftD = 4.8;
  const ftR = 1.5;
  ["front", "back"].forEach((side) => {
    const s = side === "front" ? 1 : -1;
    const baseZ = s * hl,
      ftZ = baseZ - s * ftD,
      hw2 = keyW / 2;

    // Rectangle
    scene.add(
      makeLine(
        [
          new THREE.Vector3(-hw2, y, baseZ),
          new THREE.Vector3(-hw2, y, ftZ),
          new THREE.Vector3(hw2, y, ftZ),
          new THREE.Vector3(hw2, y, baseZ),
          new THREE.Vector3(-hw2, y, baseZ),
        ],
        WHITE_LINE
      )
    );

    // Free-throw circle
    const ftS = new THREE.Shape();
    ftS.absarc(
      0,
      0,
      ftR,
      s > 0 ? Math.PI : 0,
      s > 0 ? 2 * Math.PI : Math.PI,
      false
    );
    const ftArc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(ftS.getPoints(60)),
      WHITE_LINE
    );
    ftArc.rotation.x = degreesToRadians(90);
    ftArc.position.set(0, y, ftZ);
    scene.add(ftArc);
  });
}

//////////////////////////////////////////////////////////////////////////
// BLEACHERS:
//////////////////////////////////////////////////////////////////////////

function createBleachers(sign = 1) {
  const L = 28;
  const rows = 6;
  const seatsPerRow = 18;
  const spacing = 0.5;
  const rowH = 0.25;
  // moved 1 unit closer (was L/2 + 4)
  const baseZ = sign * (L / 2 + 3);

  // Base geometry & material
  const seatGeo = new THREE.BoxGeometry(0.4, 0.1, 0.4);
  const seatMat = bleacherMat;

  // Total instances
  const count = rows * seatsPerRow;
  const instancedSeats = new THREE.InstancedMesh(seatGeo, seatMat, count);
  instancedSeats.castShadow = true;
  instancedSeats.receiveShadow = true;

  // Temporary object for positioning
  const dummy = new THREE.Object3D();
  let idx = 0;

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < seatsPerRow; i++) {
      dummy.position.set(
        (i - (seatsPerRow - 1) / 2) * spacing,
        0.2 + r * rowH,
        baseZ + r * 0.3 * sign
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      instancedSeats.setMatrixAt(idx++, dummy.matrix);
    }
  }

  instancedSeats.instanceMatrix.needsUpdate = true;
  scene.add(instancedSeats);
  reflectables.push(instancedSeats);
}

//////////////////////////////////////////////////////////////////////////
// HOOP:
//////////////////////////////////////////////////////////////////////////

function createHoop(z) {
  const rimH = 3.05;
  const bbH = 1.1;
  const bottomY = 0.1;
  const bbHalf = bbH / 2;
  const bbOffY = -0.2;
  const boardY = rimH + bbHalf + bbOffY;
  const poleLen = boardY - bottomY;
  const s = Math.sign(z);
  const rimOff = 0.3;
  const boardOff = 0.1;
  const boardZ = z + Math.sign(z) * (0.28 - boardOff);
  const rimZ = z - Math.sign(z) * rimOff;

  // Backboard
  const bb = new THREE.Mesh(new THREE.BoxGeometry(2, bbH, 0.05), BACKBOARD_MAT);
  bb.position.set(0, boardY, boardZ);
  bb.castShadow = bb.receiveShadow = true;
  scene.add(bb);
  backboardBoxes.push({
    center: bb.position.clone(),
    halfWidth: 1,
    halfHeight: bbHalf,
    normal: new THREE.Vector3(0, 0, -s),
  });

  // Rim
  const rimM = new THREE.Mesh(
    new THREE.TorusGeometry(0.45, 0.02, 16, 100),
    new THREE.MeshPhongMaterial({ color: 0xff5500 })
  );
  rimM.rotation.x = degreesToRadians(90);
  rimM.position.set(0, rimH, rimZ);
  rimM.castShadow = true;
  scene.add(rimM);
  rimRings.push({
    center: new THREE.Vector3(0, rimH, rimZ),
    ringRadius: 0.45,
    tube: 0.02,
  });

  // Net chains
  const linkGeo = new THREE.TorusGeometry(0.02, 0.008, 8, 16);
  const chainMat = new THREE.MeshStandardMaterial({
    color: 0xaaaaaa,
    metalness: 1,
    roughness: 0.2,
    envMap: cubeRT.texture,
    envMapIntensity: 1,
  });
  const topY = rimH;
  const botY = 2.1;
  const topR = 0.45;
  const botR = 0.3;
  const linksPerSeg = 10;
  const thisNet = [];
  for (let i = 0; i < 8; i++) {
    const ang = degreesToRadians((i / 8) * 360);
    const pT = new THREE.Vector3(
      topR * Math.cos(ang),
      topY,
      rimZ + topR * Math.sin(ang)
    );
    const pB = new THREE.Vector3(
      botR * Math.cos(ang),
      botY,
      rimZ + botR * Math.sin(ang)
    );
    const seg = new THREE.Group();
    seg.position.copy(pT);
    seg.userData = { pT: pT.clone(), pB: pB.clone() };
    const inst = new THREE.InstancedMesh(linkGeo, chainMat, linksPerSeg);
    inst.castShadow = true;
    const dummy = new THREE.Object3D();
    for (let j = 0; j < linksPerSeg; j++) {
      const t = (j + 0.5) / linksPerSeg;
      const pos = pT.clone().lerp(pB, t).sub(pT);
      dummy.position.copy(pos);
      const axis =
        j % 2 === 0
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
      dummy.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        axis.normalize()
      );
      dummy.updateMatrix();
      inst.setMatrixAt(j, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    seg.add(inst);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        pB.clone().sub(pT),
      ]),
      WHITE_LINE
    );
    seg.add(line);
    seg.userData.swingOffset = Math.random() * Math.PI * 2;
    thisNet.push(seg);
    scene.add(seg);
    reflectables.push(seg);
  }
  netSegmentsPerHoop.push(thisNet);

  // Support rectangle
  {
    const rw = 1;
    const rh = 0.5;
    const hz = boardZ - 0.026 * s;
    const y0 = rimH;
    const y1 = rimH + rh;
    const xh = rw / 2;
    scene.add(
      makeLine(
        [
          new THREE.Vector3(-xh, y0, hz),
          new THREE.Vector3(xh, y0, hz),
          new THREE.Vector3(xh, y1, hz),
          new THREE.Vector3(-xh, y1, hz),
          new THREE.Vector3(-xh, y0, hz),
        ],
        RECT_LINE
      )
    );
  }

  // Pole
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, poleLen, 16),
    new THREE.MeshStandardMaterial({
      color: 0x888888,
      metalness: 1,
      roughness: 0.3,
      envMap: cubeRT.texture,
      envMapIntensity: 1,
    })
  );
  pole.position.set(0, bottomY + poleLen / 2, z + 0.4 * s);
  pole.castShadow = true;
  scene.add(pole);
  reflectables.push(pole);
  cyls.push({
    a: new THREE.Vector3(0, bottomY, z + 0.4 * s),
    b: new THREE.Vector3(0, bottomY + poleLen, z + 0.4 * s),
    radius: 0.1,
  });

  // Support arms
  const A = new THREE.Vector3(0, boardY, z + 0.4 * s - 0.02);
  const hw2 = 0.9;
  [-hw2, hw2].forEach((x) => {
    const tgt = new THREE.Vector3(x, boardY, boardZ);
    const dir = tgt.clone().sub(A);
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, dir.length(), 8),
      pole.material.clone()
    );
    arm.position.copy(A.clone().add(tgt).multiplyScalar(0.5));
    arm.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    arm.castShadow = true;
    scene.add(arm);
    reflectables.push(arm);
  });

  // 3-point arc near hoop
  const ra = 1.25;
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const th = Math.PI * (i / 40);
    const x = ra * Math.cos(th);
    const zp = rimZ - s * ra * Math.sin(th);
    pts.push(new THREE.Vector3(x, floorOffset, zp));
  }
  scene.add(
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), WHITE_LINE)
  );

  hoops.push({ center: new THREE.Vector3(0, rimH, rimZ), radius: 0.45 });
}

//////////////////////////////////////////////////////////////////////////
// Ball:
//////////////////////////////////////////////////////////////////////////

function createBasketball() {
  const r = ballRadius;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 64), ballMat);
  ball.name = "basketball";
  ball.position.set(0, r + floorOffset, 0);
  ball.castShadow = ball.receiveShadow = true;
  scene.add(ball);
  ballMesh = ball;
  reflectables.push(ball);

  // Seams
  const seamGeo = new THREE.TorusGeometry(r, 0.008, 12, 100);
  const seamMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  ["x", "y", "d1", "d2"].forEach((axis) => {
    const seam = new THREE.Mesh(seamGeo, seamMat);
    if (axis === "x") seam.rotation.x = degreesToRadians(90);
    else if (axis === "y") seam.rotation.y = degreesToRadians(90);
    else if (axis === "d1")
      seam.rotation.set(degreesToRadians(90), degreesToRadians(45), 0);
    else seam.rotation.set(degreesToRadians(90), -degreesToRadians(45), 0);
    ball.add(seam);
  });
}

//////////////////////////////////////////////////////////////////////////
// SCOREBOARD:
//////////////////////////////////////////////////////////////////////////

// Create canvas for drawing scoreboard
const sbCanvas = document.createElement("canvas");
sbCanvas.width = sbCanvas.height = 512;
const sbCtx = sbCanvas.getContext("2d");
const sbTex = new THREE.CanvasTexture(sbCanvas);
sbTex.encoding = THREE.sRGBEncoding;
let scoreboardFaces = [];

// Scoreboard drawing
function drawScoreboard(h = 0, a = 0) {
  // Background gradient
  const grad = sbCtx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#cc0000");
  grad.addColorStop(1, "#990000");
  sbCtx.fillStyle = grad;
  sbCtx.fillRect(0, 0, 512, 512);

  // Title
  sbCtx.font = "bold 48px sans-serif";
  sbCtx.fillStyle = "#fff";
  sbCtx.textAlign = "center";
  sbCtx.textBaseline = "top";
  sbCtx.fillText("🏀 Lidor's Basketball", 256, 20);

  // Team labels
  sbCtx.font = "48px sans-serif";
  sbCtx.fillText("HOME", 128, 160);
  sbCtx.fillText("AWAY", 384, 160);

  // Score
  sbCtx.font = "bold 72px monospace";
  sbCtx.fillText(`${h} - ${a}`, 256, 280);

  // Period label
  sbCtx.font = "48px sans-serif";
  const p = periods[currentMode] || 1;
  sbCtx.fillText(`PERIOD ${p}`, 256, 440);

  // Mark the texture
  sbTex.needsUpdate = true;
}

// Builds four planes around the court
function createScoreboard() {
  const size = 4;
  const half = size / 2;
  const yPos = 7.5;
  const geom = new THREE.PlaneGeometry(size, size);
  const mat = new THREE.MeshBasicMaterial({
    map: sbTex,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
  });

  // Positions, rotations, and normals for each face
  [
    { pos: [0, yPos, half], rotY: 0, norm: [0, 0, 1] },
    { pos: [half, yPos, 0], rotY: Math.PI / 2, norm: [1, 0, 0] },
    { pos: [0, yPos, -half], rotY: Math.PI, norm: [0, 0, -1] },
    { pos: [-half, yPos, 0], rotY: -Math.PI / 2, norm: [-1, 0, 0] },
  ].forEach((d) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(...d.pos);
    m.rotation.y = d.rotY;
    m.frustumCulled = false;
    scene.add(m);
    scoreboardFaces.push({ mesh: m, normal: new THREE.Vector3(...d.norm) });
  });

  updateScoreboard();
}

// Shows only the side facing the camera
function updateScoreboardVisibility() {
  const camDir = camera.position
    .clone()
    .sub(new THREE.Vector3(0, 7.5, 0))
    .normalize();
  let best = 0;
  let maxDot = -Infinity;
  scoreboardFaces.forEach((f, i) => {
    const d = f.normal.dot(camDir);
    if (d > maxDot) {
      maxDot = d;
      best = i;
    }
  });

  scoreboardFaces.forEach((f, i) => (f.mesh.visible = i === best));
}

// Chooses which scores to draw based on game mode
function updateScoreboard() {
  resumeAudio();
  switch (currentMode) {
    case "default":
      drawScoreboard(homeScore, awayScore);
      break;
    case "free":
      drawScoreboard(freeHomeScore, freeAwayScore);
      break;
    case "timed":
      drawScoreboard(timedHomeScore, timedAwayScore);
      break;
    case "three":
      drawScoreboard(threeHomeScore, threeAwayScore);
      break;
  }
}

//////////////////////////////////////////////////////////////////////////
// FEEDBACK:
//////////////////////////////////////////////////////////////////////////

function showFeedback(text, color, duration = 10000) {
  // Remove previous feedback if still on screen
  if (_currentFeedback) {
    clearTimeout(_currentFeedback._timeoutId);
    document.body.removeChild(_currentFeedback.element);
    _currentFeedback = null;
  }

  // Create new message
  const msg = document.createElement("div");
  msg.style.cssText = `
    position: absolute;
    bottom: 100px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 24px;
    font-family: Arial, sans-serif;
    color: ${color};
    text-shadow: 0 0 5px rgba(0,0,0,0.7);
  `;
  msg.textContent = text;
  document.body.appendChild(msg);

  // Schedule its removal
  const timeoutId = setTimeout(() => {
    document.body.removeChild(msg);
    _currentFeedback = null;
  }, duration);

  // Keep track so next call can clear it
  _currentFeedback = { element: msg, _timeoutId: timeoutId };
}

//////////////////////////////////////////////////////////////////////////
// UI:
//////////////////////////////////////////////////////////////////////////

function createUI() {
  const base = "position:absolute;color:white;font-family:Arial,sans-serif;";

  // Controls reference button
  const viewControlsBtn = document.createElement("button");
  viewControlsBtn.id = "viewControlsBtn";
  viewControlsBtn.textContent = "Controls";
  viewControlsBtn.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    padding: 8px 16px;
    font-size: 16px;
    font-weight: bold;
    cursor: pointer;
    border-radius: 6px;
    background: #555;
    color: #fff;
    border: none;
    z-index: 1002;
    transition: background-color 0.2s ease, transform 0.2s ease;
  `;
  document.body.appendChild(viewControlsBtn);
  viewControlsBtn.addEventListener("mouseover", () => {
    viewControlsBtn.style.backgroundColor = "#777";
    viewControlsBtn.style.transform = "scale(1.05)";
  });
  viewControlsBtn.addEventListener("mouseout", () => {
    viewControlsBtn.style.backgroundColor = "#555";
    viewControlsBtn.style.transform = "scale(1)";
  });

  // Controls modal dialog
  const controlsModal = document.createElement("div");
  controlsModal.id = "controlsModal";
  controlsModal.style.cssText = `
    position: fixed; top: 0; left: 0;
    width: 100%; height: 100%;
    display: none; align-items: center; justify-content: center;
    background: rgba(0,0,0,0.75); z-index: 1001;
  `;
  const controlsBox = document.createElement("div");
  controlsBox.style.cssText = `
    background: #222; color: #fff;
    padding: 20px; border-radius: 8px;
    width: 260px; max-height: 90vh; overflow-y: auto;
  `;
  controlsBox.innerHTML = `
  <h2 style="
      margin: 0 0 1rem;
      font-size: 1.5rem;
      text-align: center;
    ">
    🎮 Controls
  </h2>
  <div style="
      display: grid;
      grid-template-columns: 1fr;
      row-gap: 1rem;
      font-size: 0.95rem;
    ">
    <!-- Movement -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Movement
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>←↑↓→</kbd><span>Move</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>⇧</kbd><span>Sprint</span>
      </div>
    </div>

    <!-- Aim -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Aim
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>A / D</kbd><span>Home / Away</span>
      </div>      
      <div style="display:flex; justify-content: space-between;">
        <kbd>C</kbd><span>Auto-Aim</span>
      </div>
    </div>

    <!-- Power -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Power
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>W / S</kbd><span>Increase / Decrease</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>␣</kbd><span>Shoot</span>
      </div>
    </div>

    <!-- Physics -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Physics
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>J</kbd><span>Air Resistance</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>K</kbd><span>Spin Effects</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>L</kbd><span>Wind Simulation</span>
      </div>
    </div>

    <!-- Camera -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Camera
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>0-3</kbd><span>Preset Views</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>O</kbd><span>Toggle Orbit</span>
      </div>
    </div>

    <!-- Other -->
    <div style="font-weight: bold; text-transform: uppercase; border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      Other
    </div>
    <div style="border-bottom: 1px solid #555; padding-bottom: 0.5rem;">
      <div style="display:flex; justify-content: space-between;">
        <kbd>+</kbd><span>Period</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>T</kbd><span>Trail</span>
      </div>
      <div style="display:flex; justify-content: space-between;">
        <kbd>R</kbd><span>Reset</span>
      </div>
    </div>
  </div>

  <div style="text-align: center; margin-top: 1.5rem;">
    <button
      id="closeControlsBtn"
      style="
        padding: 0.5rem 1rem;
        font-size: 1rem;
        cursor: pointer;
        background: #444;
        border: none;
        color: #fff;
        border-radius: 0.25rem;
      "
    >Close</button>
  </div>
`;
  controlsModal.appendChild(controlsBox);
  document.body.appendChild(controlsModal);
  viewControlsBtn.addEventListener("click", () => {
    controlsModal.style.display = "flex";
  });
  controlsBox
    .querySelector("#closeControlsBtn")
    .addEventListener("click", () => {
      controlsModal.style.display = "none";
    });

  // Game mode selector
  const modeDiv = document.createElement("div");
  modeDiv.style.cssText =
    base + "bottom:25px;left:50%;transform:translateX(-50%);font-size:18px;";
  modeDiv.innerHTML = `
    Game Mode:
    <select id="modeSelect">
      <option value="default">Default</option>
      <option value="free">Free Shoot</option>
      <option value="timed">Timed Challenge</option>
      <option value="three">Three-Point</option>
    </select>
  `;
  document.body.appendChild(modeDiv);
  const modeSelect = modeDiv.querySelector("#modeSelect");
  modeSelect.tabIndex = -1;
  modeSelect.addEventListener("keydown", (e) => e.preventDefault());
  modeSelect.style.cssText = `
    font-size: 20px;
    padding: 6px 12px;
    min-width: 150px;
    height: auto;
  `;
  modeSelect.addEventListener("focus", function () {
    this.style.outline = "none";
  });

  // Settings: power, aim, toggles
  const settingsDiv = document.createElement("div");
  settingsDiv.id = "settingsDiv";
  settingsDiv.style.cssText = base + "bottom:20px;left:20px;font-size:16px;";
  document.body.appendChild(settingsDiv);

  // Stats display
  const statsDiv = document.createElement("div");
  statsDiv.id = "statsDiv";
  statsDiv.style.cssText = base + "top:20px;left:20px;font-size:16px;";
  document.body.appendChild(statsDiv);

  // Free-shoot panel
  const freeDiv = document.createElement("div");
  freeDiv.id = "freeDiv";
  freeDiv.style.cssText =
    base + "top:200px;left:20px;font-size:16px;display:none;";
  document.body.appendChild(freeDiv);

  // Best-scores panel
  const bestScoresDiv = document.createElement("div");
  bestScoresDiv.id = "bestScoresDiv";
  bestScoresDiv.style.cssText =
    base + "top:100px;left:20px;font-size:16px;display:none;";
  document.body.appendChild(bestScoresDiv);

  // Timed challenge controls
  const challengeDiv = document.createElement("div");
  challengeDiv.id = "challengeDiv";
  challengeDiv.style.cssText =
    base + "bottom:60px;right:50px;font-size:20px;display:none;";
  challengeDiv.innerHTML = `
    <table>
      <tr> 
        <td>
          <button id="viewLeaderboardBtn">View Leaderboard</button>
        </td>
      </tr>
      <tr>
        <td>
          <select id="challengeSelect">
            <option value="30">0:30</option>
            <option value="60">1:00</option>
            <option value="90">1:30</option>
            <option value="120">2:00</option>
          </select>
        </td>
        <td><button id="startBtn">Start</button></td>
      </tr>
    </table>
  `;
  document.body.appendChild(challengeDiv);
  challengeSelect = challengeDiv.querySelector("#challengeSelect");
  startBtn = challengeDiv.querySelector("#startBtn");
  viewLbBtn = challengeDiv.querySelector("#viewLeaderboardBtn");
  challengeSelect.style.cssText = `
    font-size: 18px;
    padding: 6px 10px;
    min-width: 100px;
  `;
  startBtn.style.cssText = `
    font-size: 12px;
    padding: 4px 8px;
    min-width: 60px;
    cursor: pointer;
    border-radius: 8px;
  `;
  viewLbBtn.style.cssText = `
    position: fixed;
    right: 75px;
    bottom: 105px;
    font-size: 12px;
    padding: 4px 8px;
    min-width: 60px;
    cursor: pointer;
    border-radius: 8px;
  `;
  challengeSelect.tabIndex = -1;
  challengeSelect.addEventListener("keydown", (e) => e.preventDefault());
  challengeSelect.addEventListener("focus", function () {
    this.style.outline = "none";
  });
  startBtn.addEventListener("mouseover", () => {
    startBtn.style.backgroundColor = "lightgreen";
  });
  startBtn.addEventListener("mouseout", () => {
    startBtn.style.backgroundColor = "";
  });
  viewLbBtn.addEventListener("mouseover", () => {
    viewLbBtn.style.backgroundColor = "gold";
  });
  viewLbBtn.addEventListener("mouseout", () => {
    viewLbBtn.style.backgroundColor = "";
  });

  // Name entry for timed mode
  nameInput = document.createElement("input");
  nameInput.id = "nameInput";
  nameInput.placeholder = "Enter your name";
  nameInput.style.cssText = `
    display: none;
    position: fixed;
    right: 110px;
    bottom: 150px;
    padding: 4px;
    width: 110px;
    font-size: 14px;
  `;
  challengeDiv.appendChild(nameInput);

  // Submit for timed mode
  submitScoreBtn = document.createElement("button");
  submitScoreBtn.id = "submitScoreBtn";
  submitScoreBtn.textContent = "Submit Score";
  submitScoreBtn.style.cssText = `
    display: none;
    position: fixed;
    right: 10px;
    bottom: 152px;
    padding: 4px 8px;
    min-width: 60px;
    cursor: pointer;
    border-radius: 8px;
  `;
  challengeDiv.appendChild(submitScoreBtn);
  submitScoreBtn.addEventListener("mouseover", () => {
    submitScoreBtn.style.backgroundColor = "deepskyblue";
  });
  submitScoreBtn.addEventListener("mouseout", () => {
    submitScoreBtn.style.backgroundColor = "";
  });
  submitScoreBtn.onclick = () => {
    const name = nameInput.value.trim();
    if (!name) return alert("Please enter a name to join the leaderboard.");
    saveScore(name, lastChallengePoints, challengeDuration);
    alert("Saved! 🎉");
    submitScoreBtn.disabled = true;
  };

  // Leaderboard modal
  const leaderboardModal = document.createElement("div");
  leaderboardModal.id = "leaderboardModal";
  leaderboardModal.style.cssText = `
    position: fixed; top:0; left:0;
    width:100%; height:100%;
    display:none; align-items:center; justify-content:center;
    background: rgba(0,0,0,0.75); z-index:1000;
  `;
  const modalBox = document.createElement("div");
  modalBox.style.cssText = `
    background:#222; color:#fff;
    padding:20px; border-radius:8px;
    width:300px; max-height:80%; overflow-y:auto;
  `;
  modalBox.innerHTML = `
    <h2 style="margin-top:0; margin-bottom:0.5em; font-size:1.5em; text-align:center;">
      🏆 Leaderboards
    </h2>
    <div id="modalContent" style="max-height:60vh; overflow-y:auto;"></div>
    <button
      id="closeLeaderboardBtn"
      style="
        display: block;
        margin: 1.5rem auto 0;
        padding: 0.5rem 1rem;
        font-size: 1rem;
        cursor: pointer;
        background: #444;
        border: none;
        color: #fff;
        border-radius: 0.25rem;
      "
    >Close</button>
  `;
  leaderboardModal.appendChild(modalBox);
  document.body.appendChild(leaderboardModal);

  // Render helper
  function renderLeaderboardInModal() {
    const all = JSON.parse(localStorage.getItem("bb_leaderboard")) || [];
    const durations = [30, 60, 90, 120];
    const container = modalBox.querySelector("#modalContent");
    container.innerHTML = durations
      .map((dur) => {
        const top = all
          .filter((e) => e.duration === dur)
          .sort((a, b) => b.score - a.score)
          .slice(0, 5);
        const rows = top.length
          ? top
              .map(
                (e) => `
              <tr>
                <td>${e.name}</td>
                <td style="text-align:right;">${e.score}</td>
              </tr>
            `
              )
              .join("")
          : `<tr><td colspan="2"><em>No entries</em></td></tr>`;
        return `
      <h3>${dur >= 60 ? dur / 60 + " min:" : dur + " sec:"}</h3>
      <table style="width:100%; margin-bottom:1em; border-collapse:collapse;">
        <thead>
          <tr>
            <th style="text-align:left;border-bottom:1px solid #666;">Name</th>
            <th style="text-align:right;border-bottom:1px solid #666;">Score</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    `;
      })
      .join("");
  }

  // Button handlers
  viewLbBtn.addEventListener("click", () => {
    renderLeaderboardInModal();
    leaderboardModal.style.display = "flex";
  });
  modalBox
    .querySelector("#closeLeaderboardBtn")
    .addEventListener("click", () => {
      leaderboardModal.style.display = "none";
    });

  // Timer display
  const timerDiv = document.createElement("div");
  timerDiv.id = "timerDiv";
  timerDiv.style.cssText =
    base + "bottom:20px;right:20px;font-size:16px;display:none;";
  document.body.appendChild(timerDiv);

  // Start button handler
  startBtn.onclick = () => {
    if (_currentFeedback) {
      clearTimeout(_currentFeedback._timeoutId);
      document.body.removeChild(_currentFeedback.element);
      _currentFeedback = null;
    }
    startBtn.disabled = true;
    challengeSelect.disabled = true;
    startChallenge();
  };

  // Best Scores Renderer
  function updateBestScoresUI() {
    let html = `
      <table>
        <tr>
          <th style="border:1px solid white;padding:4px;text-align:left;">Time:</th>
          <th style="border:1px solid white;padding:4px;text-align:left;">Shots:</th>
          <th style="border:1px solid white;padding:4px;text-align:left;">Points:</th>
        </tr>
    `;
    [30, 60, 90, 120].forEach((dur) => {
      const r = bestTimed[dur];
      html += `
        <tr>
          <td style="border:1px solid white;padding:4px;">${dur}s</td>
          <td style="border:1px solid white;padding:4px;">${r.made}/${r.attempts}</td>
          <td style="border:1px solid white;padding:4px;">${r.points}</td>
        </tr>
      `;
    });
    html += `</table>`;
    bestScoresDiv.innerHTML = html;
    bestScoresDiv.style.cssText = base + "top:20px;left:20px;font-size:16px;";
  }

  // Three point controls
  const threeControlsDiv = document.createElement("div");
  threeControlsDiv.id = "threeControlsDiv";
  threeControlsDiv.style.cssText =
    base + "bottom:20px;right:20px;font-size:16px;display:none;";
  document.body.appendChild(threeControlsDiv);

  // Persistent wind HUD
  windDiv = document.createElement("div");
  windDiv.id = "windDiv";
  windDiv.style.cssText = `
    position: absolute;
    bottom: 60px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 20px;
    font-family: Arial, sans-serif;
    color: lightblue;
    text-shadow: 0 0 5px rgba(0,0,0,0.7);
    pointer-events: none;
    display: none;
  `;
  document.body.appendChild(windDiv);

  function updateUI() {
    // Update power, aim, toggles
    settingsDiv.innerHTML = `
      <table style="border-collapse: separate; border-spacing: 20px 0;">
        <tr>
          <th style="text-align:left;">Power:</th>
          <td>${shotPower}%</td>
        </tr>
        <tr>
          <th style="text-align:left;">Aim:</th>
          <td>${aimMode[0].toUpperCase() + aimMode.slice(1)}</td>
        </tr>
        <tr>
          <th style="text-align:left;">Air:</th>
          <td>${enableAirResistance ? "On" : "Off"}</td>
        </tr>
        <tr>
          <th style="text-align:left;">Spin:</th>
          <td>${enableSpinEffects ? "On" : "Off"}</td>
        </tr>
        <tr>
          <th style="text-align:left;">Wind:</th>
          <td>${enableWind ? "On" : "Off"}</td>
        </tr>
      </table>
    `;

    // Hide every mode-specific panel
    statsDiv.style.display = "none";
    threeControlsDiv.style.display = "none";
    freeDiv.style.display = "none";
    challengeDiv.style.display = "none";
    timerDiv.style.display = "none";
    bestScoresDiv.style.display = "none";

    // Now show and populate the one we need
    if (currentMode === "default") {
      statsDiv.style.display = "";
      const accuracy =
        attempts > 0 ? ((madeShots / attempts) * 100).toFixed(1) + "%" : "0.0%";

      statsDiv.innerHTML = `
        <table style="border-collapse: separate; border-spacing: 20px 0;">
          <tr><th style="text-align:left;">Stats:</th><th style="text-align:left;">Value:</th></tr>
          <tr><td>Attempts</td><td>${attempts}</td></tr>
          <tr><td>Made</td><td>${madeShots}</td></tr>
          <tr><td>Accuracy</td><td>${accuracy}</td></tr>
          <tr><td>Max Combo</td><td>${maxCombo}</td></tr>
          <tr><td>Combo</td><td>${combo}</td></tr>
          <tr><td>Last Points</td><td>${lastPoints}</td></tr>
          <tr><td>Last Bonus</td><td>${lastBonus}</td></tr>
        </table>
      `;
    } else if (currentMode === "free") {
      freeDiv.style.display = "";
      freeDiv.innerHTML = `<b>Total Free Shoot Points:</b> ${modePoints.free}`;
      freeDiv.style.cssText = base + "top:20px;left:20px;font-size:18px;";
    } else if (currentMode === "timed") {
      challengeDiv.style.display = "";
      timerDiv.style.display = "";
      bestScoresDiv.style.display = "";
      updateBestScoresUI();
      timerDiv.textContent = `Time: ${challengeTimeLeft}s  |  Shots: ${challengeMade}/${challengeAttempts}  |  Points: ${challengePoints}`;
    } else if (currentMode === "three") {
      statsDiv.style.display = "";
      threeControlsDiv.style.display = "";
      statsDiv.innerHTML = `
        <table style="border-collapse: separate; border-spacing: 20px 0;">
          <tr><th style="text-align:left;">3-Point Stats:</th><th style="text-align:left;">Value:</th></tr>
          <tr><td>Total Points</td><td>${modePoints.three}</td></tr>
          <tr><td>Last Points</td><td>${lastPointsThree}</td></tr>
        </table>
      `;
      threeControlsDiv.innerHTML = `
        <table style="border-collapse: separate; border-spacing: 20px 0;">
          <tr><th style="text-align:left;">Control:</th><th style="text-align:left;">Use:</th></tr>
          <tr><td>← →</td><td>Move the ball on three-point line</td></tr>
          <tr><td>A / D</td><td>Change teams between Home / Away</td></tr>
        </table>
      `;
    }
  }

  // Mode change
  modeSelect.onchange = () => {
    resumeAudio();
    currentMode = modeSelect.value;
    trailPoints = [];
    trailGeo.setFromPoints(trailPoints);

    if (_currentFeedback) {
      clearTimeout(_currentFeedback._timeoutId);
      document.body.removeChild(_currentFeedback.element);
      _currentFeedback = null;
    }

    if (currentMode === "three") {
      aimMode = "home";
      threeSide = "home";
      threeAngle = (3 * Math.PI) / 2;
      updateBallOnArc();
    } else {
      ballMesh.position.set(0, ballInitialY, 0);
      ballVelocity.set(0, 0, 0);
      manualVelocity.set(0, 0, 0);
      ballInFlight = false;
    }

    if (currentMode === "timed" && !challengeActive) {
      challengeTimeLeft = challengeDuration;
      challengeAttempts = 0;
      challengeMade = 0;
      challengePoints = 0;
      startBtn.disabled = false;
    }

    updateUI();
    updateScoreboard();
  };

  // Duration Change
  challengeSelect.value = challengeDuration;
  challengeSelect.onchange = (e) => {
    nameInput.style.display = "none";
    submitScoreBtn.style.display = "none";
    challengeDuration = +e.target.value;
    if (currentMode === "timed") {
      challengeTimeLeft = challengeDuration;
      challengeAttempts = 0;
      challengeMade = 0;
      challengePoints = 0;
      startBtn.disabled = false;
      timerDiv.textContent = `Time: ${challengeTimeLeft}s  |  Shots: 0/0  |  Points: 0`;
    }
    updateUI();
  };

  // Initial setup
  modeSelect.value = currentMode;
  updateUI();

  return { updateUI };
}

//////////////////////////////////////////////////////////////////////////
// INIT & HOOKS:
//////////////////////////////////////////////////////////////////////////

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.1;

let orbitEnabled = true;

createBasketballCourt();

createBleachers(+1);
createBleachers(-1);

createHoop(13.5);
createHoop(-13.5);

createBasketball();

createScoreboard();

const ui = createUI();
ui.updateUI();
uiDirty = false;

camera.position.set(16.5, 7.5, 0);
camera.lookAt(0, 0, 0);

//////////////////////////////////////////////////////////////////////////
// INPUT HANDLING:
//////////////////////////////////////////////////////////////////////////

// Keep track of which keys are currently pressed
const keyState = {};
window.addEventListener("keydown", (e) => (keyState[e.code] = true));
window.addEventListener("keyup", (e) => (keyState[e.code] = false));

// Move the ball based on arrow keys, sprint, and current mode
function updateManualMovement(delta) {
  // In timed mode, require start
  if (currentMode === "timed" && !challengeActive) {
    showFeedback("Press 'Start' in order to play...", "orange");
    return;
  }

  // Don’t move if ball is flying or sliding
  if (!isBallSettled()) return;

  // Three-point mode: move along the arc
  if (currentMode === "three") {
    if (keyState["ArrowLeft"]) {
      threeAngle = clamp(threeAngle + delta * 2, Math.PI, 2 * Math.PI);
    }
    if (keyState["ArrowRight"]) {
      threeAngle = clamp(threeAngle - delta * 2, Math.PI, 2 * Math.PI);
    }
    updateBallOnArc();
    return;
  }

  // Compute directional input and sprint multiplier
  const sprint = keyState["ShiftLeft"] || keyState["ShiftRight"] ? 3 : 1;
  const input = new THREE.Vector3(
    (keyState["ArrowUp"] ? -1 : 0) + (keyState["ArrowDown"] ? 1 : 0),
    0,
    (keyState["ArrowRight"] ? -1 : 0) + (keyState["ArrowLeft"] ? 1 : 0)
  );
  if (input.lengthSq() > 0) input.normalize();

  // Apply acceleration and friction
  manualVelocity.x += input.x * manualAccel * sprint * delta;
  manualVelocity.z += input.z * manualAccel * sprint * delta;
  manualVelocity.x -= manualVelocity.x * manualFric * delta;
  manualVelocity.z -= manualVelocity.z * manualFric * delta;

  // Cap speed and update position within bounds
  const topSpeed = maxManualSpeed * sprint;
  if (manualVelocity.length() > topSpeed) {
    manualVelocity.setLength(topSpeed);
  }

  ballMesh.position.x = clamp(
    ballMesh.position.x + manualVelocity.x * delta,
    MIN_X,
    MAX_X
  );
  ballMesh.position.z = clamp(
    ballMesh.position.z + manualVelocity.z * delta,
    MIN_Z,
    MAX_Z
  );
}

// Handle key presses for shooting, power/aim, resets, and camera
window.addEventListener("keydown", (e) => {
  // Ignore if typing in input or textarea
  const active = document.activeElement;
  if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
    return;
  }

  // Prevent controlling ball if it hasn't settled
  const controlKeys = [
    "KeyW",
    "KeyS",
    "KeyA",
    "KeyD",
    "KeyC",
    "KeyJ",
    "KeyK",
    "KeyL",
    "KeyT",
    "KeyR",
    "Space",
  ];
  if (controlKeys.includes(e.code) && !isBallSettled()) {
    return;
  }

  const k = e.key.toLowerCase();
  const code = e.code;

  // Switch side in three-point mode
  if (!ballInFlight && currentMode === "three") {
    if (k === "a") {
      threeSide = "home";
      threeAngle = (3 * Math.PI) / 2;
      updateBallOnArc();
      markUI();
    }
    if (k === "d") {
      threeSide = "away";
      threeAngle = (3 * Math.PI) / 2;
      updateBallOnArc();
      markUI();
    }
  }

  // Only allow these when ball is at rest
  if (!ballInFlight) {
    // Power
    if (k === "w") {
      shotPower = Math.min(shotPower + powerStep, maxPower);
      markUI();
      showFeedback(`Power: ${shotPower}%`, "white", 3000);
    }
    if (k === "s") {
      shotPower = Math.max(shotPower - powerStep, minPower);
      markUI();
      showFeedback(`Power: ${shotPower}%`, "white", 3000);
    }

    // Aim
    if (k === "a") {
      aimMode = "home";
      markUI();
      showFeedback("Aim: Home", "white", 3000);
    }
    if (k === "d") {
      aimMode = "away";
      markUI();
      showFeedback("Aim: Away", "white", 3000);
    }
    if (k === "c") {
      aimMode = "auto";
      markUI();
      showFeedback("Aim: Auto", "white", 3000);
    }

    // Trail
    if (k === "t") {
      trailEnabled = !trailEnabled;
      trailLine.visible = trailEnabled;
      showFeedback(`Trail: ${trailEnabled ? "On" : "Off"}`, "white", 3000);
    }

    // Advanced physics
    if (k === "j") {
      enableAirResistance = !enableAirResistance;
      showFeedback(
        `Air Resistance: ${enableAirResistance ? "On" : "Off"}`,
        "white",
        3000
      );
      markUI();
    }
    if (k === "k") {
      enableSpinEffects = !enableSpinEffects;
      showFeedback(
        `Spin Effects: ${enableSpinEffects ? "On" : "Off"}`,
        "white",
        3000
      );
      markUI();
    }
    if (k === "l") {
      enableWind = !enableWind;
      if (enableWind) {
        needWindRefresh = true;
        windDiv.style.display = "";
      } else {
        windDiv.style.display = "none";
      }
      showFeedback(
        `Wind Simulation: ${enableWind ? "On" : "Off"}`,
        "white",
        3000
      );
      markUI();
    }

    // Shoot
    if (code === "Space") {
      if (currentMode === "timed" && !challengeActive) {
        return;
      }
      if (shotPower === 0) {
        return;
      }
      if (ballInFlight) {
        return;
      }

      hasScoredThisShot = false;
      shotWentAboveHoop = false;
      bouncedOnGround = false;

      spawnTrail();

      resumeAudio();
      shootSound.play();

      switch (currentMode) {
        case "default":
          attempts++;
          break;
        case "timed":
          challengeAttempts++;
          break;
      }

      touchedRim = false;
      touchedBackboard = false;

      // Compute horizontal to hoop
      let idx =
        aimMode === "away" ||
        (aimMode === "auto" &&
          Math.abs(ballMesh.position.z - hoops[1].center.z) <
            Math.abs(ballMesh.position.z - hoops[0].center.z))
          ? 1
          : 0;
      const h = hoops[idx];
      const dx = h.center.x - ballMesh.position.x;
      const dz = h.center.z - ballMesh.position.z;
      const d = Math.hypot(dx, dz);

      // Pick an angle
      const minAng = (60 * Math.PI) / 180;
      const maxAng = (89 * Math.PI) / 180;
      const maxDist = 14;
      const t = Math.min(d / maxDist, 1);

      const tBias = Math.pow(t, 0.2);
      const theta = maxAng - tBias * (maxAng - minAng);

      // Determine speed from shotPower
      const speed =
        minThrowSpeed + (shotPower / 100) * (maxThrowSpeed - minThrowSpeed);

      // Fire in that direction
      let dir = new THREE.Vector3(dx, 0, dz);
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      else dir.normalize();
      const horizV = speed * Math.cos(theta);
      ballVelocity.set(dir.x * horizV, speed * Math.sin(theta), dir.z * horizV);

      ballInFlight = true;
      enteredFromBelow = false;

      if (currentMode === "three") {
        lastThreeSide = threeSide;
        lastThreeAngle = threeAngle;
      }
    }

    // Reset
    if (k === "r") {
      // End any running challenge
      if (challengeActive) endChallenge();

      // Clear inputs and UI
      nameInput.value = "";
      nameInput.style.display = "none";
      submitScoreBtn.style.display = "none";
      submitScoreBtn.disabled = false;

      // Reset physics and ball position
      ballVelocity.set(0, 0, 0);
      manualVelocity.set(0, 0, 0);
      ballInFlight = false;
      ballMesh.position.set(0, ballInitialY, 0);
      ballMesh.rotation.set(0, 0, 0);
      ballMesh.quaternion.identity();

      // Reset camera
      camera.position.set(16.5, 7.5, 0);
      orbitEnabled = true;

      // Clear trail visuals
      trailPoints.length = 0;
      trailEnabled = true;
      trailLine.visible = true;
      trailPoints = [];
      trailGeo.setFromPoints(trailPoints);

      // Reset scores, combos, and UI
      shotPower = 50;
      attempts =
        madeShots =
        combo =
        lastPoints =
        lastPointsThree =
        lastBonus =
        maxCombo =
        homeScore =
        awayScore =
          0;
      freeHomeScore = freeAwayScore = 0;
      timedHomeScore = timedAwayScore = 0;
      threeHomeScore = threeAwayScore = 0;
      modePoints.free = modePoints.timed = modePoints.three = 0;
      touchedRim = false;
      touchedBackboard = false;
      netSwingActive = -1;
      aimMode = "auto";
      periods.default = periods.free = periods.timed = periods.three = 1;

      // Reset best‐timed records
      Object.keys(bestTimed).forEach((d) => {
        bestTimed[d].made = bestTimed[d].attempts = bestTimed[d].points = 0;
      });

      // Reset timed challenge settings
      challengeDuration = 60;
      challengeSelect.value = "60";
      challengeTimeLeft = 60;
      timerDiv.textContent = `Time: ${challengeTimeLeft}s  |  Shots: 0/0  |  Points: 0`;
      startBtn.disabled = false;

      // Back to default game mode
      currentMode = "default";
      document.getElementById("modeSelect").value = "default";

      // Disable advanced physics
      enableAirResistance = false;
      enableSpinEffects = false;
      enableWind = false;
      windDiv.style.display = "none";

      // Clear ground-bounce flag
      bouncedOnGround = false;

      markUI();
      updateScoreboard();
      showFeedback("Game Reset", "yellow", 3000);
    }
  }

  // Camera
  if (k === "o") {
    orbitEnabled = !orbitEnabled;
    showFeedback(`Orbit: ${orbitEnabled ? "On" : "Off"}`, "white", 3000);
  }
  if (["0", "1", "2", "3"].includes(e.key)) {
    if (e.key === "0") camera.position.set(16.5, 7.5, 0);
    if (e.key === "1") camera.position.set(5, 3.5, 17.5);
    if (e.key === "2") camera.position.set(0, 6, 18);
    if (e.key === "3") camera.position.set(0, 25, 0);
    camera.lookAt(0, 0, 0);
  }

  // Period change
  if (k === "+") {
    const m = currentMode;
    periods[m] = periods[m] < 4 ? periods[m] + 1 : 1;
    updateScoreboard();
    showFeedback(`Period: ${periods[m]}`, "white", 2000);
  }
});

// Adjust camera and renderer when window is resized
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

//////////////////////////////////////////////////////////////////////////
// COLLISION:
//////////////////////////////////////////////////////////////////////////

function handleCollisions() {
  // Backboard
  backboardBoxes.forEach((b) => {
    const P = ballMesh.position.clone();
    const d = P.clone().sub(b.center).dot(b.normal);
    if (Math.abs(d) < ballRadius) {
      const proj = P.clone().sub(b.normal.clone().multiplyScalar(d));
      const local = proj.clone().sub(b.center);
      const qx = clamp(local.x, -b.halfWidth, b.halfWidth);
      const qy = clamp(local.y, -b.halfHeight, b.halfHeight);
      const closest = b.center.clone().add(new THREE.Vector3(qx, qy, 0));
      const diff = P.clone().sub(closest),
        distSq = diff.lengthSq();
      if (distSq < ballRadius * ballRadius) {
        touchedBackboard = true;
        resumeAudio();
        bounceSound.play();
        const penetration = ballRadius - Math.sqrt(distSq);
        const normal = diff.normalize();
        ballVelocity.reflect(normal).multiplyScalar(restitution);
        ballMesh.position.add(normal.multiplyScalar(penetration));
      }
    }
  });
  // Rim
  rimRings.forEach((r, i) => {
    const pos = ballMesh.position;
    const dx = pos.x - r.center.x,
      dz = pos.z - r.center.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz > 0) {
      const ringX = (dx / horiz) * r.ringRadius + r.center.x;
      const ringZ = (dz / horiz) * r.ringRadius + r.center.z;
      const closest = new THREE.Vector3(ringX, r.center.y, ringZ);
      const diff = pos.clone().sub(closest);
      const dist = diff.length();
      const penetration = ballRadius + r.tube - dist;
      if (penetration > 0) {
        touchedRim = true;
        netSwingActive = i;
        swingStartTime = elapsedTime;
        resumeAudio();
        chainSound.play();
        const normal = diff.clone().normalize();
        const rimAxis = new THREE.Vector3(0, 1, 0);
        const v = ballVelocity.clone();
        const vRadial = normal.clone().multiplyScalar(v.dot(normal));
        const vTangent = v.clone().sub(vRadial);
        const vRadialReflected = vRadial.clone().multiplyScalar(-restitution);
        const tangentialFriction = 0.9;
        const vTangentSlowed = vTangent
          .clone()
          .multiplyScalar(tangentialFriction);
        ballVelocity.copy(vRadialReflected.add(vTangentSlowed));
        ballMesh.position.add(
          normal.clone().multiplyScalar(penetration + 1e-3)
        );
        const spinDir = rimAxis.clone().cross(normal).normalize();
        const spinStrength = vTangent.length() * 0.5;
        ballSpin.add(spinDir.multiplyScalar(spinStrength));
        return;
      }
    }
  });
  // Net chain
  netSegmentsPerHoop.forEach((segs, i) => {
    segs.forEach((seg) => {
      const c = closestPointOnSegment(
        ballMesh.position,
        seg.userData.pT,
        seg.userData.pB
      );
      if (c.distanceTo(ballMesh.position) < ballRadius + 0.02) {
        chainSound.stop();
        resumeAudio();
        chainSound.play();
        netSwingActive = i;
        swingStartTime = elapsedTime;
      }
    });
  });
  // Pole
  cyls.forEach((c) => {
    const closest = closestPointOnSegment(ballMesh.position, c.a, c.b);
    const diff = ballMesh.position.clone().sub(closest);
    const sum = ballRadius + c.radius;
    if (diff.lengthSq() < sum * sum) {
      resumeAudio();
      bounceSound.play();
      const penetration = sum - diff.length();
      const normal = diff.clone().normalize();
      ballVelocity.reflect(normal).multiplyScalar(restitution);
      ballMesh.position.add(normal.multiplyScalar(penetration));
    }
  });
}

//////////////////////////////////////////////////////////////////////////
// PHYSICS:
//////////////////////////////////////////////////////////////////////////

function applyAdvancedPhysics(delta) {
  // Air resistance
  if (enableAirResistance) {
    const rho = 1.225; // kg/m³
    const Cd = 0.3; // rough-sphere drag coeff
    const A = Math.PI * ballRadius * ballRadius * 0.8; // effective area
    const v = ballVelocity.clone();
    const speed = v.length();
    if (speed > 0) {
      // F_d = ½·ρ·C_d·A·v²
      const dragForce = 0.5 * rho * Cd * A * speed * speed;
      // a_d = F_d / m, opposite to velocity
      const dragAcc = v.normalize().multiplyScalar(-dragForce / ballMass);
      ballVelocity.addScaledVector(dragAcc, delta);
    }
  }

  // Spin effects
  if (enableSpinEffects && ballInFlight) {
    const magnus = ballSpin
      .clone()
      .cross(ballVelocity)
      .multiplyScalar(magnusCoeff * delta);
    ballVelocity.add(magnus);
  }

  // Wind simulation
  if (enableWind) {
    ballVelocity.add(currentWind.clone().multiplyScalar(delta));
  }
}

// Rotate the ball
function integratePhysics(delta) {
  ballVelocity.addScaledVector(GRAVITY, delta);
  ballMesh.position.addScaledVector(ballVelocity, delta);
  const rollAxis = new THREE.Vector3(
    ballVelocity.z,
    0,
    -ballVelocity.x
  ).normalize();
  const rollRate = ballVelocity.length() * 0.5;
  ballMesh.rotateOnAxis(rollAxis, rollRate * delta);
  ballAngularVelocity.copy(rollAxis).multiplyScalar(rollRate);
  if (enableSpinEffects) {
    const spinAxis = ballSpin.clone().normalize();
    const spinRate = ballSpin.length();
    ballMesh.rotateOnAxis(spinAxis, spinRate * delta * 3);
    ballSpin.multiplyScalar(0.99);
  }
  ballSpin.copy(ballAngularVelocity);
  ballMesh.quaternion.normalize();
  ballMesh.scale.set(1, 1, 1);
}

//////////////////////////////////////////////////////////////////////////
// MISS:
//////////////////////////////////////////////////////////////////////////

function handleGroundMiss() {
  const wasAbove = prevBallPos.y > ballInitialY;
  const isBelow = ballMesh.position.y <= ballInitialY;
  const wasFlying = ballInFlight;

  if (!isBelow) return;

  // First ground contact
  if (wasAbove) {
    bounceSound.stop();
    resumeAudio();
    bounceSound.play();

    // If it was flying, never scored, and we haven't already flagged a miss
    if (wasFlying && !hasScoredThisShot && !bouncedOnGround) {
      bouncedOnGround = true;

      // Mode specific handling
      if (currentMode === "default") {
        combo = 0;
        lastPoints = 0;
        lastBonus = 0;
      }
      if (currentMode === "three") {
        lastPointsThree = 0;
      }

      showFeedback("MISSED SHOT", "red", 5000);
      markUI();

      // Refresh wind indicator once
      if (enableWind) {
        needWindRefresh = true;
      }

      // Restore 3-point arc if needed
      if (currentMode === "three") {
        threeSide = lastThreeSide;
        threeAngle = lastThreeAngle;
        updateBallOnArc();
        ballVelocity.set(0, 0, 0);
        manualVelocity.set(0, 0, 0);
        ballInFlight = false;
        return;
      }
    }
  }

  // Clamp to floor
  ballMesh.position.y = ballInitialY;

  // Bounce physically if there's still vertical velocity
  if (Math.abs(ballVelocity.y) > 0.1) {
    ballVelocity.y = -ballVelocity.y * restitution;
    return;
  }

  // Final settle
  ballVelocity.set(0, 0, 0);
  manualVelocity.set(0, 0, 0);
  ballInFlight = false;
}

//////////////////////////////////////////////////////////////////////////
// OUT OF BOUNDS:
//////////////////////////////////////////////////////////////////////////

// Clamp ball back into court bounds and count out-of-bounds as misses
function handleOutOfBounds() {
  const x = ballMesh.position.x;
  const z = ballMesh.position.z;
  const wasFlying = ballInFlight;

  if (x < MIN_X || x > MAX_X || z < MIN_Z || z > MAX_Z) {
    // Only register a miss once per shot, and only if we haven't scored:
    if (wasFlying && !hasScoredThisShot && !bouncedOnGround) {
      bouncedOnGround = true;

      // Mode specific handling
      if (currentMode === "default") {
        combo = 0;
        lastPoints = 0;
        lastBonus = 0;
      }
      if (currentMode === "three") {
        lastPointsThree = 0;
      }

      // Show the miss feedback
      showFeedback("MISSED SHOT", "red", 5000);
      markUI();

      // Restore arc in three-point mode
      if (currentMode === "three") {
        threeSide = lastThreeSide;
        threeAngle = lastThreeAngle;
        updateBallOnArc();
      }

      // Refresh wind only once
      if (enableWind) {
        needWindRefresh = true;
      }
    }

    // Clamp ball back into bounds & settle it
    ballMesh.position.set(
      clamp(x, MIN_X, MAX_X),
      ballInitialY,
      clamp(z, MIN_Z, MAX_Z)
    );
    ballVelocity.set(0, 0, 0);
    manualVelocity.set(0, 0, 0);
    ballInFlight = false;
  }
}

//////////////////////////////////////////////////////////////////////////
// SCORE:
//////////////////////////////////////////////////////////////////////////

function handleScoring() {
  if (!ballInFlight || bouncedOnGround) {
    return;
  }

  hoops.forEach((h, i) => {
    const dx = ballMesh.position.x - h.center.x;
    const dz = ballMesh.position.z - h.center.z;
    const dist2d = Math.hypot(dx, dz);

    // Check downward crossing through hoop plane
    const crossedDown =
      prevBallPos.y > h.center.y &&
      ballMesh.position.y <= h.center.y &&
      ballVelocity.y < 0;

    if (
      !hasScoredThisShot &&
      shotWentAboveHoop &&
      crossedDown &&
      dist2d <= h.radius - ballRadius * 0.1 &&
      !enteredFromBelow
    ) {
      // Sound + net swing
      hasScoredThisShot = true;
      resumeAudio();
      scoreSound.play();
      resumeAudio();
      chainSound.play();
      netSwingActive = i;
      swingStartTime = elapsedTime;

      spawnParticleBurst(h.center.clone());

      const isSwish = !touchedRim && !touchedBackboard;
      const basePts = isSwish ? 3 : 2;

      // Set trail color
      const trailColor = isSwish ? SWISH_TRAIL_COLOR : MADE_TRAIL_COLOR;
      trailLine.material.color.setHex(trailColor);

      let bonus = 0;
      let total = basePts;

      // Update scores & stats
      switch (currentMode) {
        case "default":
          madeShots++;
          combo++;
          maxCombo = Math.max(maxCombo, combo);
          bonus = combo > 1 ? combo - 1 : 0;
          total = basePts + bonus;
          if (i === 0) awayScore += total;
          else homeScore += total;
          lastPoints = basePts;
          lastBonus = bonus;
          updateScoreboard();
          break;

        case "free":
          if (i === 0) freeAwayScore += basePts;
          else freeHomeScore += basePts;
          modePoints.free = freeHomeScore + freeAwayScore;
          updateScoreboard();
          markUI();
          break;

        case "timed":
          challengeMade++;
          challengePoints += basePts;
          if (i === 0) timedAwayScore += basePts;
          else timedHomeScore += basePts;
          updateScoreboard();
          updateTimerUI();
          break;

        case "three":
          if (i === 0) threeAwayScore += basePts;
          else threeHomeScore += basePts;
          modePoints.three += basePts;
          updateScoreboard();
          markUI();
          lastPointsThree = basePts;
          break;
      }

      // Feedback message
      const color = isSwish ? "cyan" : "green";
      showFeedback(
        `${isSwish ? "SWISH! " : "SHOT MADE! "}+${basePts} pts` +
          (bonus ? ` +${bonus} combo` : ``) +
          ` = ${total}`,
        color
      );

      markUI();

      ballVelocity.set(0, -2, 0);
      manualVelocity.set(0, 0, 0);
      ballInFlight = false;

      // Refresh wind if enabled
      if (enableWind) {
        needWindRefresh = true;
      }
    }
  });
}

//////////////////////////////////////////////////////////////////////////
// PARTICLES:
//////////////////////////////////////////////////////////////////////////

// Get a mesh from the pool or create a new one
function getParticleMesh() {
  const p = particlePool.pop() || new THREE.Mesh(PARTICLE_GEO, PARTICLE_MAT);
  p.rotation.set(0, 0, 0);
  p.scale.set(1, 1, 1);
  return p;
}

// Release a mesh back into the pool
function releaseParticleMesh(p) {
  scene.remove(p);
  p.userData = null;
  particlePool.push(p);
}

// Refactored burst
function spawnParticleBurst(center) {
  const count = 20;
  for (let i = 0; i < count; i++) {
    const p = getParticleMesh();
    p.position.copy(center);
    p.material.opacity = 1;

    // Random direction & speed
    const dir = new THREE.Vector3(
      Math.random() * 2 - 1,
      Math.random() + 0.5,
      Math.random() * 2 - 1
    ).normalize();
    const speed = 2 + Math.random() * 2;

    // Store velocity + lifespan
    p.userData = {
      velocity: dir.multiplyScalar(speed),
      age: 0,
      maxAge: 0.6 + Math.random() * 0.4,
    };

    scene.add(p);
    particles.push(p);
  }
}

// Updated cleanup in main loop
function updateParticles(delta) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.userData.age += delta;
    const t = p.userData.age / p.userData.maxAge;

    if (t >= 1) {
      // Time’s up, remove & recycle
      particles.splice(i, 1);
      releaseParticleMesh(p);
    } else {
      // Still alive, move & fade
      p.position.addScaledVector(p.userData.velocity, delta);
      p.material.opacity = 1 - t;
    }
  }
}

//////////////////////////////////////////////////////////////////////////
// NET ANIMATION:
//////////////////////////////////////////////////////////////////////////

// Animate net swing after collisions
function animateNets() {
  if (netSwingActive < 0) return;
  const t = elapsedTime - swingStartTime;
  const amp = 0.3 * Math.exp(-t * 1.5);
  if (amp < 0.01) {
    netSwingActive = -1;
  } else {
    netSegmentsPerHoop[netSwingActive].forEach((seg) => {
      seg.rotation.z =
        Math.sin(elapsedTime * 4 + seg.userData.swingOffset) * amp;
    });
  }
}

//////////////////////////////////////////////////////////////////////////
// TRAIL:
//////////////////////////////////////////////////////////////////////////

let trailPoints = [];
const trailGeo = new THREE.BufferGeometry();
const trailMat = new THREE.LineBasicMaterial({
  color: DEFAULT_TRAIL_COLOR,
  transparent: true,
  opacity: 0.6,
  linewidth: 2,
});
const trailLine = new THREE.Line(trailGeo, trailMat);
scene.add(trailLine);
trailLine.visible = trailEnabled;

function spawnTrail() {
  trailLine.material.color.setHex(DEFAULT_TRAIL_COLOR);
  trailPoints = [ballMesh.position.clone()];
  trailGeo.setFromPoints(trailPoints);
}

function updateTrail() {
  if (!ballInFlight) {
    return;
  }
  trailPoints.push(ballMesh.position.clone());
  trailGeo.setFromPoints(trailPoints);
}

//////////////////////////////////////////////////////////////////////////
// TIMED CHALLENGE:
//////////////////////////////////////////////////////////////////////////

// Timed challenge: initialize and start the countdown
function startChallenge() {
  // Hide name entry and submit button
  nameInput.style.display = "none";
  submitScoreBtn.style.display = "none";

  // Reset current‐challenge scoreboard to 0–0
  timedHomeScore = 0;
  timedAwayScore = 0;
  updateScoreboard();

  // Re-center the ball and stop any flight
  ballVelocity.set(0, 0, 0);
  manualVelocity.set(0, 0, 0);
  ballInFlight = false;
  ballMesh.position.set(0, ballInitialY, 0);

  // Clear out the old trail
  trailPoints = [];
  trailGeo.setFromPoints(trailPoints);

  // Don’t restart if already active
  if (challengeActive) {
    return;
  }
  challengeActive = true;

  // Reset counters
  challengeTimeLeft = challengeDuration;
  challengeAttempts = 0;
  challengeMade = 0;
  challengePoints = 0;

  // Show timer and begin ticking
  timerDiv.style.display = "";
  timerDiv.textContent = `Time: ${challengeTimeLeft}s`;

  challengeIntervalId = setInterval(() => {
    challengeTimeLeft--;
    updateTimerUI();
    if (challengeTimeLeft <= 0) endChallenge();
  }, 1000);
}

// Timed challenge: wrap up, record best score, and reveal UI
function endChallenge() {
  clearInterval(challengeIntervalId);
  challengeActive = false;
  challengeSelect.disabled = false;
  timerDiv.style.display = "none";

  // Update best-time record if beaten
  const rec = bestTimed[challengeDuration];
  if (challengePoints > rec.points) {
    rec.made = challengeMade;
    rec.attempts = challengeAttempts;
    rec.points = challengePoints;
  }

  // Accumulate into overall timed mode points
  modePoints.timed += challengePoints;
  markUI();

  lastChallengePoints = challengePoints;

  // Show final results
  showFeedback(
    `Challenge Over! ${challengeMade}/${challengeAttempts} shots, ${challengePoints} points`,
    "yellow",
    10000
  );

  // Re-enable start and name/submit UI
  startBtn.disabled = false;
  nameInput.style.display = "";
  submitScoreBtn.style.display = "";
  submitScoreBtn.disabled = false;
}

// Timed challenge: update the onscreen timer and stats
function updateTimerUI() {
  if (!challengeActive) return;
  timerDiv.textContent = `Time: ${challengeTimeLeft}s  |  Shots: ${challengeMade}/${challengeAttempts}  |  Points: ${challengePoints}`;
}

//////////////////////////////////////////////////////////////////////////
// MAIN LOOP:
//////////////////////////////////////////////////////////////////////////

function animate(now) {
  requestAnimationFrame(animate);
  prevBallPos.copy(ballMesh.position);

  // Compute elapsed time
  const rawMs = now - lastTime;
  const rawS = rawMs / 1000;
  const physDt = Math.min(rawS, 0.1);
  lastTime = now;
  elapsedTime += physDt;

  // Input, UI & particles
  updateManualMovement(physDt);
  updateTimerUI();
  updateParticles(physDt);

  // Camera controls
  controls.enabled = orbitEnabled;
  controls.update();

  // Physics & game logic
  if (
    ballInFlight ||
    ballVelocity.lengthSq() > 1e-4 ||
    ballMesh.position.y > ballInitialY
  ) {
    applyAdvancedPhysics(physDt);
    integratePhysics(physDt);
    handleCollisions();
    detectEntryFromBelow();
    if (ballMesh.position.y > hoops[0].center.y) {
      shotWentAboveHoop = true;
    }
    handleScoring();
    updateTrail();
  }

  // Bounce & net animations
  handleGroundMiss();
  handleOutOfBounds();
  animateNets();

  // Update reflection map
  if (++frameCount % ENV_UPDATE_RATE === 0) {
    reflectables.forEach((o) => (o.visible = false));
    cubeCam.position.copy(camera.position);
    cubeCam.update(renderer, scene);
    reflectables.forEach((o) => (o.visible = true));
  }

  // Update wind
  performWindRefreshIfNeeded();

  // Render the scene
  renderer.render(scene, camera);

  // Nearest scoreboard face is visible
  updateScoreboardVisibility();

  // UI
  if (uiDirty) {
    ui.updateUI();
    uiDirty = false;
  }
}

requestAnimationFrame(animate);
