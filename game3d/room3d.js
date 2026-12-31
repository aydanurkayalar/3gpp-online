// 3GPP Online: meeting room in 3D (Three.js). Same data and director as the 2D prototype:
// every line said in the room comes from data/scenes.js (Chair Notes / TDocs), voices from Kokoro.
import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const D = window.GAME_DATA;
// which meeting is in the room: ?m=RAN2%23136&s=<scene id>, default = the latest meeting
const mtgNum = (m) => { const x = /#(\d+)(bis)?/.exec(m) || []; return +(x[1] || 0) + (x[2] ? 0.5 : 0); };
const MEETINGS = [...new Set(D.scenes.map((x) => x.meeting))].sort((a, b) => mtgNum(b) - mtgNum(a));
const PARAMS = new URLSearchParams(location.search);
const CLASSROOM = false;                       // lessons are parked: true brings back the door, its sign and the lesson
const MEETING = MEETINGS.includes(PARAMS.get("m")) ? PARAMS.get("m") : MEETINGS[0];
const SCENES = D.scenes.filter((x) => x.meeting === MEETING);
const WG = MEETING.split("#")[0] || "RAN2";  // RAN1 or RAN2: who chairs the room
let SC = SCENES[0];
const START_SCENE = Math.max(0, SCENES.findIndex((x) => x.id === PARAMS.get("s")));
const agendaOf = (x) => (x.chair_notes && x.chair_notes.section) || (x.steps[0].screen && x.steps[0].screen.title) || x.agenda;
const $ = (id) => document.getElementById(id);
const FONT = '"Segoe UI", system-ui, sans-serif';
const SHORT = { "LG Electronics": "LG", "Rakuten Mobile": "Rakuten", "Jio Platforms": "Jio", "NTT DOCOMO": "DOCOMO", "InterDigital": "IDC" };
const PALETTE = [0x534AB7, 0x0F6E56, 0x993C1D, 0x185FA5, 0x993556, 0x3B6D11, 0x854F0B, 0x5F5E5A, 0x1D9E75, 0x7F77DD, 0xD85A30, 0x378ADD, 0xD4537E];
const SKIN = [0xF6D9BE, 0xEDC29A, 0xD49C70, 0xA8734B, 0x7C5236];
const HAIR = [0x2B2118, 0x4A3020, 0x161616, 0x8A6A3B, 0x5B5B5B, 0xB9B4AA, 0x6B3F22];
const JACKET = [0x2C3442, 0x3A3F4B, 0x1F2733, 0x55606E, 0x6E5A48, 0x37474F, 0xD9D4CB, 0x4B5A7A];
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = (arr, s) => arr[hash(s) % arr.length];
const colorOf = (c) => PALETTE[hash(c) % PALETTE.length];
const hex = (n) => "#" + n.toString(16).padStart(6, "0");
const STANCE_LABEL = { present: "presents", support: "supports", oppose: "objects", concern: "concern", partial: "partly agrees", question: "asks", reply: "replies", chair: "chair", decision: "decision" };
const SRC_NOTE = {
  "CN136 §9.4.1": "Chair Notes RAN2#136, agenda 9.4.1 (Early synchronization)",
  "CN133 agreement 2": "RAN2#133 agreement: shortcomings of 5G early DL/UL sync, incl. unnecessary syncs",
  "CN136 §9.4.2": "Chair Notes RAN2#136, agenda 9.4.2 (Measurements)",
};

// ------------------------------------------------------------------ layout (metres)
// the room grows with the number of delegates: 8 seats per row (two blocks of 4)
const N_ROWS = Math.max(5, Math.ceil(SCENES[0].attendees.length / 8));
const ROWS = Array.from({ length: N_ROWS }, (_, i) => 5.5 + i * 2.3);   // table front edge z
const ROOM = { x0: -8.5, x1: 8.5, z0: 0, z1: ROWS[ROWS.length - 1] + 2.8, h: 4.6 };
const STAGE_H = 0.35;
const BLOCKS = [[-7.4, -1.2], [1.2, 7.4]];                     // centre aisle at x = 0
const MICS = ROWS.slice(0, 4).map((z) => ({ x: 0, z: z + 1.75, queue: [] }));
const QUEUE_GAP = 0.62, QUEUE_MAX = 3;

const state = { sceneIdx: 0, sceneStart: null, paused: false, speed: 1, sound: false, step: -1, pinned: null, run: 0, follow: true, showNames: false, speaking: null, abort: false, startAt: 0 };
const people = {};
let chair, mainScreen, agendaScreen;

// ------------------------------------------------------------------ renderer, scene, camera
const host = $("game");
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1e25);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
const HOME = { pos: new THREE.Vector3(-10.5, 11.5, 24), target: new THREE.Vector3(0, 0.8, 7.5) };
camera.position.copy(HOME.pos);
const controls = new MapControls(camera, renderer.domElement);
controls.target.copy(HOME.target);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.screenSpacePanning = false; controls.maxPolarAngle = 1.45; controls.minDistance = 2.5; controls.maxDistance = 45;
// left-drag turns the view (Shift/Ctrl + left-drag or right-drag moves it), wheel zooms; touch: 1 finger turns, 2 fingers move/zoom
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
controls.rotateSpeed = 0.7;
controls.listenToKeyEvents(window); controls.keyPanSpeed = 18;

// camera moves: smooth fly to a viewpoint, or orbit by a fixed angle
const fly = { on: false, pos: new THREE.Vector3(), target: new THREE.Vector3() };
function flyTo(pos, target) { setFollow(false); fly.pos.copy(pos); fly.target.copy(target); fly.on = true; }
function orbitBy(angle) {
  const off = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  flyTo(controls.target.clone().add(off), controls.target.clone());
}
const VIEWS = {
  overview: [HOME.pos, HOME.target],
  stage: [new THREE.Vector3(0, 3.2, 15.5), new THREE.Vector3(0, 1.6, 2.5)],      // from the back rows towards the chair
  chair: [new THREE.Vector3(0, 2.6, 0.9), new THREE.Vector3(0, 0.8, 11)],        // what the chair sees
  side: [new THREE.Vector3(14, 7.5, 9), new THREE.Vector3(0, 0.8, 8.5)],
  top: [new THREE.Vector3(0.01, 26, 9), new THREE.Vector3(0, 0, 9)],
};
controls.addEventListener("start", () => { setFollow(false); fly.on = false; });
function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(host); resize();

// lights: warm room light, sun-like key light with soft shadows, blue accent wash (as in the photo)
scene.add(new THREE.HemisphereLight(0xfff4e6, 0x2a2f3a, 1.25));
const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
key.position.set(-6, 14, 12); key.target.position.set(0, 0, 8);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 });
key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const blue = new THREE.PointLight(0x4c6ef5, 28, 14, 1.6); blue.position.set(7.6, 3.2, 1.2); scene.add(blue);
const stageLight = new THREE.SpotLight(0xfff6e8, 40, 16, 0.6, 0.5, 1.4); stageLight.position.set(0, 4.4, 6); stageLight.target.position.set(0, 0.6, 2); scene.add(stageLight, stageLight.target);

// ------------------------------------------------------------------ helpers
const mats = {};
function mat(color, opts = {}) {
  const k = color + JSON.stringify(opts);
  return (mats[k] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...opts }));
}
function mesh(geo, m, { x = 0, y = 0, z = 0, cast = true, receive = true, parent = scene } = {}) {
  const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = receive; parent.add(o); return o;
}
function boxAt(w, h, d, color, x, y, z, parent = scene, opts = {}) { return mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts), { x, y, z, parent }); }
function rboxAt(w, h, d, r, color, x, y, z, parent = scene, opts = {}) { return mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat(color, opts), { x, y, z, parent }); }

// ------------------------------------------------------------------ city views (window + welcome screen), drawn, no photos
function paintCity(ctx, w, h) {
  const city = (SC.city || "").toLowerCase();
  const sky = (top, bot) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, top); g.addColorStop(1, bot); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); };
  if (city.includes("prague")) {
    sky("#f3c98b", "#fbe9cf");                                     // warm evening sky
    ctx.fillStyle = "#9aa58e"; ctx.beginPath(); ctx.moveTo(0, h * .55);          // castle hill
    ctx.quadraticCurveTo(w * .25, h * .3, w * .55, h * .42); ctx.lineTo(w * .55, h); ctx.lineTo(0, h); ctx.fill();
    ctx.fillStyle = "#d9cdb6"; ctx.fillRect(w * .08, h * .36, w * .42, h * .14);            // long castle front
    ctx.fillStyle = "#b8ab92"; for (let i = 0; i < 20; i++) ctx.fillRect(w * (.1 + i * .02), h * .4, w * .008, h * .04);
    ctx.fillStyle = "#4e5a52";                                     // cathedral with two gothic spires
    ctx.fillRect(w * .27, h * .2, w * .1, h * .18);
    [[.285, .06], [.355, .1]].forEach(([x, top]) => { ctx.beginPath(); ctx.moveTo(w * (x - .018), h * .21); ctx.lineTo(w * x, h * top); ctx.lineTo(w * (x + .018), h * .21); ctx.fill(); });
    ctx.fillStyle = "#6fa3c7"; ctx.fillRect(0, h * .74, w, h * .1);                      // river
    ctx.fillStyle = "#cbbf9f"; ctx.fillRect(w * .05, h * .7, w * .9, h * .035);            // stone bridge
    for (let i = 0; i < 9; i++) { ctx.fillStyle = "#cbbf9f"; ctx.fillRect(w * (.07 + i * .1), h * .735, w * .02, h * .1); }
    for (let i = 0; i < 18; i++) {                                 // red roofs of the old town
      const x = w * (.52 + i * .028), y = h * (.52 + ((i * 13) % 7) / 60), bw = w * .026;
      ctx.fillStyle = ["#efe3c9", "#e7d6b2", "#f2ead8"][i % 3]; ctx.fillRect(x, y, bw, h * .74 - y);
      ctx.fillStyle = "#b5523b"; ctx.beginPath(); ctx.moveTo(x - 2, y); ctx.lineTo(x + bw / 2, y - h * .06); ctx.lineTo(x + bw + 2, y); ctx.fill();
    }
    ctx.fillStyle = "#3f4a44"; ctx.fillRect(w * .78, h * .3, w * .02, h * .24);          // old town towers
    ctx.beginPath(); ctx.moveTo(w * .775, h * .31); ctx.lineTo(w * .79, h * .2); ctx.lineTo(w * .805, h * .31); ctx.fill();
    ctx.fillRect(w * .84, h * .32, w * .02, h * .22);
    ctx.beginPath(); ctx.moveTo(w * .835, h * .33); ctx.lineTo(w * .85, h * .23); ctx.lineTo(w * .865, h * .33); ctx.fill();
    return;
  }
  if (city.includes("dallas")) {                                   // flat plains, glass towers, a tower with a ball on top
    sky("#9fc9ec", "#f2e2c4");
    ctx.fillStyle = "#c9b98f"; ctx.fillRect(0, h * .82, w, h * .18);
    for (let i = 0; i < 30; i++) {
      const x = w * (.08 + i * .028), bh = h * (.18 + ((i * 53) % 29) / 60), bw = w * (.02 + (i % 3) * .004);
      ctx.fillStyle = ["#5d7590", "#6f8aa6", "#4f647c", "#7c95ad"][i % 4]; ctx.fillRect(x, h * .82 - bh, bw, bh);
      ctx.fillStyle = "rgba(255,255,255,.25)"; for (let k = 0; k < bh / 14; k++) ctx.fillRect(x + 2, h * .82 - bh + 6 + k * 14, bw - 4, 3);
    }
    ctx.fillStyle = "#3d4b5c"; ctx.fillRect(w * .73, h * .3, w * .012, h * .52);            // tower shaft
    ctx.beginPath(); ctx.arc(w * .736, h * .27, w * .028, 0, Math.PI * 2); ctx.fill();          // the ball
    ctx.fillStyle = "#f6d37a"; for (let k = 0; k < 8; k++) { ctx.beginPath(); ctx.arc(w * (.736 + .02 * Math.cos(k)), h * (.27 + .05 * Math.sin(k)), 3, 0, Math.PI * 2); ctx.fill(); }
    return;
  }
  if (city.includes("bengaluru")) {                                // August monsoon: soft clouds, domed granite legislature, palms and rain trees, tech towers
    sky("#a9bccb", "#eef0ea");
    ctx.fillStyle = "rgba(255,255,255,.7)"; [[.12, .16], [.38, .1], [.66, .18], [.9, .12]].forEach(([a, b]) => { ctx.beginPath(); ctx.ellipse(w * a, h * b, w * .1, h * .05, 0, 0, 7); ctx.fill(); });
    for (let i = 0; i < 16; i++) {                                   // glass offices behind
      const x = w * (.02 + i * .062), bh = h * (.16 + ((i * 11) % 7) / 28);
      ctx.fillStyle = ["#8fa9bb", "#a7bccb", "#7f9aae"][i % 3]; ctx.fillRect(x, h * .66 - bh, w * .042, bh);
    }
    ctx.fillStyle = "#cfc3ae"; ctx.fillRect(w * .26, h * .46, w * .48, h * .24);           // long granite front
    ctx.fillStyle = "#b9ab93"; ctx.fillRect(w * .43, h * .38, w * .14, h * .32);
    ctx.fillStyle = "#8e816b"; for (let i = 0; i < 22; i++) ctx.fillRect(w * (.27 + i * .021), h * .52, w * .009, h * .13);
    const dome = (x, y, r) => { ctx.fillStyle = "#d9cfbb"; ctx.beginPath(); ctx.arc(w * x, h * y, h * r, Math.PI, 0); ctx.fill(); ctx.fillRect(w * x - 2, h * (y - r) - h * .05, 4, h * .05); };
    dome(.5, .38, .11); dome(.28, .46, .05); dome(.72, .46, .05);
    ctx.fillStyle = "#5d8a4e"; ctx.fillRect(0, h * .7, w, h * .3);                         // park lawn
    for (let i = 0; i < 14; i++) {                                   // rain trees
      const x = w * (i < 7 ? .01 + i * .035 : .76 + (i - 7) * .035);
      ctx.fillStyle = "#5a4634"; ctx.fillRect(x, h * .64, 5, h * .1); ctx.fillStyle = ["#3f7a45", "#4d8b4c", "#356b3f"][i % 3];
      ctx.beginPath(); ctx.ellipse(x, h * .61, w * .028, h * .07, 0, 0, 7); ctx.fill();
    }
    [.24, .76].forEach(x => { ctx.strokeStyle = "#6b563e"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(w * x, h * .8); ctx.lineTo(w * x + 6, h * .42); ctx.stroke();      // palms
      ctx.strokeStyle = "#3b7a3f"; ctx.lineWidth = 5; for (let k = 0; k < 7; k++) { const a = Math.PI * (1 + k / 6); ctx.beginPath(); ctx.moveTo(w * x + 6, h * .42); ctx.quadraticCurveTo(w * x + 6 + Math.cos(a) * 30, h * .42 - 26, w * x + 6 + Math.cos(a) * 58, h * .42 + Math.sin(a) * 14 + 14); ctx.stroke(); } });
    return;
  }
  if (city.includes("gothenburg")) {                               // winter harbour: river mouth, cranes, red-white tower, ochre quays
    sky("#b9c7d6", "#eef1f4");
    ctx.fillStyle = "#8d9aa6"; ctx.beginPath(); ctx.moveTo(0, h * .62);                  // low rocky hills across the river
    [[.15, .55], [.3, .6], [.48, .52], [.66, .58], [.84, .53], [1, .6]].forEach(([a, b]) => ctx.lineTo(w * a, h * b)); ctx.lineTo(w, h * .7); ctx.lineTo(0, h * .7); ctx.fill();
    ctx.fillStyle = "#f4f6f8"; [[.15, .55], [.48, .52], [.84, .53]].forEach(([a, b]) => ctx.fillRect(w * (a - .05), h * b, w * .1, h * .012));   // snow on the hills
    ctx.fillStyle = "#5f7d95"; ctx.fillRect(0, h * .7, w, h * .14);                       // river
    ctx.fillStyle = "rgba(255,255,255,.35)"; for (let i = 0; i < 14; i++) ctx.fillRect(w * (i * .075), h * (.74 + (i % 3) * .03), w * .04, 2);
    for (let i = 0; i < 4; i++) {                                    // harbour cranes
      const x = w * (.08 + i * .11); ctx.strokeStyle = "#c2472f"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, h * .7); ctx.lineTo(x, h * .36); ctx.lineTo(x + w * .07, h * .36); ctx.moveTo(x, h * .42); ctx.lineTo(x + w * .05, h * .36); ctx.stroke();
    }
    const tx = w * .6;                                               // red-white tower
    for (let k = 0; k < 10; k++) { ctx.fillStyle = k % 2 ? "#f2f2f2" : "#c8323b"; ctx.fillRect(tx, h * (.2 + k * .05), w * .045, h * .05); }
    ctx.fillStyle = "#c8323b"; ctx.fillRect(tx + w * .015, h * .14, w * .015, h * .06);
    for (let i = 0; i < 12; i++) {                                   // quay buildings in ochre and brick
      const x = w * (.68 + i * .027), bh = h * (.12 + ((i * 17) % 9) / 60);
      ctx.fillStyle = ["#d9a441", "#b5523b", "#e8d6a8", "#8c6b4f"][i % 4]; ctx.fillRect(x, h * .7 - bh, w * .025, bh);
      ctx.fillStyle = "#4a4f57"; ctx.beginPath(); ctx.moveTo(x - 1, h * .7 - bh); ctx.lineTo(x + w * .0125, h * .7 - bh - h * .035); ctx.lineTo(x + w * .026, h * .7 - bh); ctx.fill();
    }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(w * .36, h * .66, w * .14, h * .05);          // a ferry
    ctx.fillStyle = "#c2472f"; ctx.fillRect(w * .36, h * .7, w * .14, h * .02); ctx.fillStyle = "#33404d"; ctx.fillRect(w * .44, h * .62, w * .02, h * .04);
    return;
  }
  if (city.includes("dalian")) {                                   // May on the Yellow Sea: green hills, a long sea-crossing bridge, modern towers
    sky("#9cc8ec", "#eef4f8");
    ctx.fillStyle = "#7fa37a"; ctx.beginPath(); ctx.moveTo(0, h * .58);                 // green hills behind the city
    [[.12, .46], [.25, .52], [.4, .44], [.55, .5], [.7, .42], [.85, .5], [1, .46]].forEach(([a, b]) => ctx.lineTo(w * a, h * b)); ctx.lineTo(w, h * .62); ctx.lineTo(0, h * .62); ctx.fill();
    for (let i = 0; i < 26; i++) {                                   // towers along the shore
      const x = w * (.02 + i * .038), bh = h * (.14 + ((i * 41) % 23) / 70), bw = w * (.022 + (i % 3) * .005);
      ctx.fillStyle = ["#8da2b8", "#b7c4d1", "#6f8399", "#d3dbe3"][i % 4]; ctx.fillRect(x, h * .64 - bh, bw, bh);
      ctx.fillStyle = "rgba(255,255,255,.3)"; for (let k = 0; k < bh / 12; k++) ctx.fillRect(x + 2, h * .64 - bh + 5 + k * 12, bw - 4, 2);
    }
    ctx.fillStyle = "#4f86b4"; ctx.fillRect(0, h * .64, w, h * .36);                     // sea
    ctx.fillStyle = "rgba(255,255,255,.3)"; for (let i = 0; i < 16; i++) ctx.fillRect(w * ((i * .067) % 1), h * (.72 + (i % 4) * .06), w * .05, 2);
    ctx.strokeStyle = "#e9e3d6"; ctx.lineWidth = 5;                                        // long sea-crossing bridge with two towers and cables
    ctx.beginPath(); ctx.moveTo(w * .05, h * .8); ctx.quadraticCurveTo(w * .5, h * .74, w * .98, h * .8); ctx.stroke();
    [.36, .62].forEach((x) => {
      ctx.fillStyle = "#d9d2c4"; ctx.fillRect(w * x - 4, h * .58, 8, h * .2);
      ctx.strokeStyle = "rgba(240,235,225,.9)"; ctx.lineWidth = 1.5;
      for (let k = 1; k <= 6; k++) { ctx.beginPath(); ctx.moveTo(w * x, h * .59); ctx.lineTo(w * (x - k * .022), h * .77); ctx.moveTo(w * x, h * .59); ctx.lineTo(w * (x + k * .022), h * .77); ctx.stroke(); }
    });
    return;
  }
  if (city.includes("malta") || city.includes("julian")) {         // spring Mediterranean bay: limestone town, church dome, fishing boats
    sky("#7fc1ee", "#e9f4fb");
    ctx.fillStyle = "#2f7fb0"; ctx.fillRect(0, h * .62, w, h * .38);                      // sea
    ctx.fillStyle = "rgba(255,255,255,.35)"; for (let i = 0; i < 18; i++) ctx.fillRect(w * ((i * .061) % 1), h * (.68 + (i % 4) * .06), w * .05, 2);
    ctx.fillStyle = "#d8c08a"; ctx.beginPath(); ctx.moveTo(0, h * .62);                   // limestone headland
    [[.12, .5], [.3, .46], [.5, .48], [.62, .55], [.7, .62]].forEach(([a, b]) => ctx.lineTo(w * a, h * b)); ctx.lineTo(0, h * .62); ctx.fill();
    for (let i = 0; i < 22; i++) {                                   // honey-coloured flat-roofed houses with balconies
      const x = w * (.02 + i * .03), base = h * (.6 - Math.sin(i / 3) * .03), bh = h * (.06 + ((i * 7) % 5) / 60);
      ctx.fillStyle = ["#e8d3a0", "#dcc28a", "#f0e1b8"][i % 3]; ctx.fillRect(x, base - bh, w * .028, bh);
      ctx.fillStyle = ["#2f6f9e", "#3c8a4e", "#b5523b"][i % 3]; ctx.fillRect(x + w * .006, base - bh * .6, w * .016, h * .012);
    }
    ctx.fillStyle = "#cdb47c"; ctx.fillRect(w * .36, h * .32, w * .06, h * .16);          // church with dome and bell tower
    ctx.beginPath(); ctx.arc(w * .39, h * .32, w * .03, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#b9a06a"; ctx.fillRect(w * .43, h * .26, w * .018, h * .22);
    ctx.beginPath(); ctx.moveTo(w * .428, h * .26); ctx.lineTo(w * .439, h * .21); ctx.lineTo(w * .45, h * .26); ctx.fill();
    [[.62, .74], [.74, .82], [.86, .7]].forEach(([a, b], k) => {     // colourful fishing boats
      ctx.fillStyle = ["#e0b63c", "#3a8fd0", "#d4453a"][k]; ctx.beginPath();
      ctx.moveTo(w * a, h * b); ctx.lineTo(w * (a + .07), h * b); ctx.lineTo(w * (a + .06), h * (b + .03)); ctx.lineTo(w * (a + .01), h * (b + .03)); ctx.fill();
    });
    return;
  }
  if (city.includes("maastricht")) {                               // late-summer Maas: old stone arch bridge, red church tower, brick gables
    sky("#9fcdf0", "#f1f6f9");
    ctx.fillStyle = "#8fae6e"; ctx.fillRect(0, h * .56, w, h * .08);                      // green river banks
    for (let i = 0; i < 24; i++) {                                   // brick and white step-gabled houses
      const x = w * (.01 + i * .041), bh = h * (.1 + ((i * 13) % 7) / 60), bw = w * .036;
      ctx.fillStyle = ["#a6513a", "#e9e2d2", "#8c4a36", "#c9a77c"][i % 4]; ctx.fillRect(x, h * .62 - bh, bw, bh);
      ctx.beginPath(); ctx.moveTo(x, h * .62 - bh); ctx.lineTo(x + bw / 2, h * .62 - bh - h * .04); ctx.lineTo(x + bw, h * .62 - bh); ctx.fill();
      ctx.fillStyle = "rgba(40,45,55,.55)"; for (let k = 0; k < 3; k++) ctx.fillRect(x + w * .006, h * .62 - bh + h * (.02 + k * .03), w * .009, h * .015);
    }
    ctx.fillStyle = "#b5462f"; ctx.fillRect(w * .7, h * .2, w * .04, h * .36);           // red church tower with spire
    ctx.beginPath(); ctx.moveTo(w * .695, h * .2); ctx.lineTo(w * .72, h * .1); ctx.lineTo(w * .745, h * .2); ctx.fill();
    ctx.fillStyle = "#e9e2d2"; ctx.fillRect(w * .712, h * .26, w * .016, h * .03);
    ctx.fillStyle = "#4f7ea3"; ctx.fillRect(0, h * .64, w, h * .36);                      // river Maas
    ctx.fillStyle = "rgba(255,255,255,.3)"; for (let i = 0; i < 16; i++) ctx.fillRect(w * ((i * .067) % 1), h * (.74 + (i % 4) * .05), w * .05, 2);
    ctx.fillStyle = "#b9ad97"; ctx.fillRect(w * .05, h * .63, w * .9, h * .035);          // stone arch bridge
    ctx.fillStyle = "#4f7ea3"; for (let k = 0; k < 8; k++) { ctx.beginPath(); ctx.ellipse(w * (.11 + k * .111), h * .67, w * .042, h * .025, 0, Math.PI, 0); ctx.fill(); }
    return;
  }
  if (city.includes("jeju")) {                                     // October on Jeju: Hallasan volcano, basalt coast, tuff cone, autumn trees
    sky("#8ec5ee", "#eef5fa");
    ctx.fillStyle = "#6f8a6a"; ctx.beginPath(); ctx.moveTo(0, h * .6);                   // broad shield volcano (Hallasan)
    ctx.quadraticCurveTo(w * .35, h * .2, w * .48, h * .22); ctx.quadraticCurveTo(w * .62, h * .2, w, h * .58); ctx.lineTo(w, h * .62); ctx.lineTo(0, h * .62); ctx.fill();
    ctx.fillStyle = "#9aa592"; ctx.fillRect(w * .44, h * .215, w * .08, h * .012);          // crater rim
    for (let i = 0; i < 30; i++) {                                   // autumn trees on the slopes
      ctx.fillStyle = ["#c8602e", "#d99a2b", "#a8432c", "#5e7d4a"][i % 4];
      ctx.beginPath(); ctx.arc(w * (.03 + i * .033), h * (.57 + (i % 3) * .015), w * .014, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 14; i++) {                                   // low town houses with blue and orange roofs
      const x = w * (.05 + i * .045); ctx.fillStyle = "#e9e4da"; ctx.fillRect(x, h * .6, w * .035, h * .04);
      ctx.fillStyle = ["#3d6fa8", "#d1683a"][i % 2]; ctx.fillRect(x - 2, h * .595, w * .035 + 4, h * .01);
    }
    ctx.fillStyle = "#3f7fb2"; ctx.fillRect(0, h * .64, w, h * .36);                      // sea
    ctx.fillStyle = "rgba(255,255,255,.35)"; for (let i = 0; i < 16; i++) ctx.fillRect(w * ((i * .067) % 1), h * (.72 + (i % 4) * .05), w * .05, 2);
    ctx.fillStyle = "#2b2b2e"; for (let i = 0; i < 10; i++) { ctx.beginPath(); ctx.arc(w * (.02 + i * .05), h * .645, w * .012, Math.PI, 0); ctx.fill(); }   // black basalt rocks
    ctx.fillStyle = "#7c8f5c"; ctx.beginPath(); ctx.moveTo(w * .74, h * .66);               // Seongsan tuff cone rising from the sea
    ctx.lineTo(w * .78, h * .5); ctx.lineTo(w * .9, h * .5); ctx.lineTo(w * .94, h * .66); ctx.fill();
    ctx.fillStyle = "#5f6f47"; ctx.fillRect(w * .785, h * .5, w * .11, h * .012);
    return;
  }
  sky("#8fc3ea", "#d6ebf8");                                       // Calgary (and default): Rockies + downtown
  ctx.fillStyle = "#7e91aa"; ctx.beginPath(); ctx.moveTo(0, h * .8);
  [[.1, .45], [.2, .62], [.33, .28], [.45, .55], [.57, .35], [.7, .6], [.82, .4], [.93, .58], [1, .5]].forEach(([a, b]) => ctx.lineTo(w * a, h * b)); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
  ctx.fillStyle = "#fff"; [[.1, .45], [.33, .28], [.57, .35], [.82, .4]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(w * (a - .035), h * (b + .08)); ctx.lineTo(w * a, h * b); ctx.lineTo(w * (a + .035), h * (b + .08)); ctx.fill(); });
  ctx.fillStyle = "#566880";
  for (let i = 0; i < 26; i++) { const x = w * (.18 + i * .025), bh = h * (.12 + ((i * 37) % 23) / 70); ctx.fillRect(x, h - bh, w * .018, bh); }
  ctx.fillRect(w * .48, h * .42, 8, h * .58); ctx.fillStyle = "#c0392b"; ctx.fillRect(w * .48 - 8, h * .42, 24, 18);
}
function canvasTex(w, h, paint) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d"); paint(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repaint = (fn) => { ctx.clearRect(0, 0, w, h); fn(ctx, w, h); t.needsUpdate = true; };
  return t;
}
function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const t = line ? line + " " + word : word;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}
function drawFitted(ctx, text, x, y, w, h, max, min, color, weight = 400) {
  let fs = max, lines;
  for (; fs >= min; fs -= 1) { ctx.font = `${weight} ${fs}px ${FONT}`; lines = wrapLines(ctx, text, w); if (lines.length * fs * 1.25 <= h) break; }
  fs = Math.max(fs, min); ctx.font = `${weight} ${fs}px ${FONT}`; lines = wrapLines(ctx, text, w);
  const keep = Math.max(1, Math.floor(h / (fs * 1.25))); if (lines.length > keep) { lines = lines.slice(0, keep); lines[keep - 1] += " …"; }
  ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "top";
  const y0 = y + (h - lines.length * fs * 1.25) / 2;
  lines.forEach((l, i) => ctx.fillText(l, x + w / 2, y0 + i * fs * 1.25));
}
function signSprite(text, bg, fg = "#fff", scale = 0.9) {
  const t = canvasTex(512, 128, (ctx, w, h) => {
    ctx.font = `700 64px ${FONT}`; const tw = ctx.measureText(text).width + 60;
    ctx.fillStyle = bg; roundRect(ctx, (w - tw) / 2, 14, tw, h - 28, 24); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, w / 2, h / 2 + 2);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(scale * 4, scale, 1); return s;
}
function signPlane(text, bg, fg = "#fff", scale = 0.9) {   // a flat sign that stays on its wall
  const s = signSprite(text, bg, fg, scale);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(scale * 4, scale), new THREE.MeshBasicMaterial({ map: s.material.map, transparent: true, depthWrite: false, toneMapped: false }));
  return p;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ------------------------------------------------------------------ room
const walls = [];
function buildRoom() {
  // carpet
  const carpet = canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#4b5666"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#566273"; ctx.lineWidth = 3;
    for (let i = -w; i < w * 2; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke(); ctx.beginPath(); ctx.moveTo(i + h, 0); ctx.lineTo(i, h); ctx.stroke(); }
    for (let x = 32; x < w; x += 64) for (let y = 0; y < h; y += 64) { ctx.fillStyle = "#5f6c7e"; ctx.fillRect(x - 3, y - 3, 6, 6); }
  });
  carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping; carpet.repeat.set(8, 8);
  const floor = mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0), new THREE.MeshStandardMaterial({ map: carpet, roughness: 0.95 }), { x: 0, y: 0, z: (ROOM.z0 + ROOM.z1) / 2, cast: false });
  floor.rotation.x = -Math.PI / 2;

  // walls (each knows its inward normal so it can hide when the camera is outside it: dollhouse view)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xdcd5ca, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a7450, roughness: 0.55 });
  const addWall = (w, x, z, rotY, normal) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
    mesh(new THREE.PlaneGeometry(w, ROOM.h), wallMat, { y: ROOM.h / 2, parent: g, cast: false });
    mesh(new THREE.BoxGeometry(w, 0.14, 0.04), mat(0x5b5348), { y: 0.07, z: 0.02, parent: g });                      // skirting
    mesh(new THREE.BoxGeometry(w, 0.3, 0.05), mat(0x3a3f4a), { y: ROOM.h - 0.15, z: 0.02, parent: g });              // top band
    for (let u = -w / 2 + 1.5; u < w / 2; u += 1.5) mesh(new THREE.BoxGeometry(0.02, ROOM.h - 0.5, 0.02), mat(0xc9c1b4), { x: u, y: ROOM.h / 2, z: 0.01, parent: g, cast: false });
    mesh(new THREE.BoxGeometry(w, 1.0, 0.03), woodMat, { y: 0.6, z: 0.016, parent: g, cast: false });                 // warm wood panelling
    mesh(new THREE.BoxGeometry(w, 0.05, 0.06), mat(0x6e5139, { roughness: 0.5 }), { y: 1.12, z: 0.03, parent: g, cast: false });   // chair rail
    for (let u = -w / 2 + 0.9; u < w / 2; u += 0.9) mesh(new THREE.BoxGeometry(0.014, 0.86, 0.035), mat(0x6e5139), { x: u, y: 0.6, z: 0.02, parent: g, cast: false });
    walls.push({ g, point: new THREE.Vector3(x, 0, z), normal });
    return g;
  };
  const W = ROOM.x1 - ROOM.x0, Dp = ROOM.z1 - ROOM.z0;
  const front = addWall(W, 0, ROOM.z0, 0, new THREE.Vector3(0, 0, 1));
  const left = addWall(Dp, ROOM.x0, Dp / 2, Math.PI / 2, new THREE.Vector3(1, 0, 0));
  const right = addWall(Dp, ROOM.x1, Dp / 2, -Math.PI / 2, new THREE.Vector3(-1, 0, 0));
  const back = addWall(W, 0, ROOM.z1, Math.PI, new THREE.Vector3(0, 0, -1));
  // warm wall sconces with a soft glow (emissive only, no extra real lights: costs nothing per frame)
  const glow = canvasTex(128, 160, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h * 0.38, 4, w / 2, h * 0.45, w * 0.62);
    g.addColorStop(0, "rgba(255,214,150,.85)"); g.addColorStop(0.45, "rgba(255,200,130,.28)"); g.addColorStop(1, "rgba(255,200,130,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  const glowMat = new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const sconce = (wallG, u) => {
    mesh(new THREE.PlaneGeometry(1.3, 1.6), glowMat, { x: u, y: 3.05, z: 0.03, parent: wallG, cast: false });
    rboxAt(0.34, 0.16, 0.12, 0.04, 0xf3e2c4, u, 3.0, 0.08, wallG, { emissive: 0xffd9a0, emissiveIntensity: 1.1 });
    boxAt(0.06, 0.06, 0.06, 0x8a6a4d, u, 3.0, 0.02, wallG);
  };
  for (let u = -Dp / 2 + 3; u < Dp / 2 - 1; u += 3.6) sconce(right, u);
  [-6.8, -2.3, 2.3, 6.8].forEach((u) => sconce(back, u));
  coffeeCorner(back, W);
  // blue accent strip and wash on the front wall
  mesh(new THREE.BoxGeometry(W, 0.06, 0.03), new THREE.MeshStandardMaterial({ color: 0x4c6ef5, emissive: 0x4c6ef5, emissiveIntensity: 1.2 }), { y: ROOM.h - 0.34, z: 0.05, parent: front, cast: false });

  // three screens on the front wall
  const screen = (w, h, x, y, cw, ch, paint) => {
    mesh(new RoundedBoxGeometry(w + 0.22, h + 0.22, 0.1, 2, 0.04), mat(0x15181d), { x, y, z: 0.06, parent: front });
    const t = canvasTex(cw, ch, paint);
    t.plane = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }), { x, y, z: 0.12, parent: front, cast: false });
    return t;
  };
  screen(3.1, 1.9, -6.0, 2.9, 620, 380, (ctx, w, h) => {
    paintCity(ctx, w, h); ctx.fillStyle = "rgba(255,255,255,.72)"; ctx.fillRect(0, 0, w, 120);
    drawFitted(ctx, `Welcome to ${SC.city.split(",")[0]}`, 20, 18, w - 40, 90, 56, 20, "#1f2733", 700);
  });
  agendaScreen = screen(3.1, 1.9, 6.0, 2.9, 620, 380, () => {});
  mainScreen = screen(7.4, 3.7, 0, 2.75, 1480, 740, () => {});

  // window with a view of the meeting's city (left wall), curtains, city tag
  const view = canvasTex(1024, 420, (ctx, w, h) => paintCity(ctx, w, h));
  mesh(new THREE.BoxGeometry(6.4, 2.5, 0.08), mat(0xf4f1ea), { x: 4.0 + 3.2 - 7.2, y: 2.4, z: 0.02, parent: left });
  const win = mesh(new THREE.PlaneGeometry(6.1, 2.2), new THREE.MeshBasicMaterial({ map: view, toneMapped: false }), { x: 0, y: 2.4, z: 0.07, parent: left, cast: false });
  win.position.x = -1.75 + 0; // centred around z = 6.5 on the left wall
  left.children.slice(-2).forEach((o) => { o.position.x = Dp / 2 - 6.6; });
  mesh(new THREE.BoxGeometry(0.06, 2.2, 0.06), mat(0xf4f1ea), { x: Dp / 2 - 6.6, y: 2.4, z: 0.1, parent: left });
  [-3.4, 3.4].forEach((dx) => rboxAt(0.55, 2.9, 0.12, 0.05, 0x7a2e3a, Dp / 2 - 6.6 + dx, 2.3, 0.12, left));
  const cityTag = signPlane(SC.city, "rgba(0,0,0,0)", "#4b443a", 0.32); cityTag.position.set(Dp / 2 - 6.6, 1.0, 0.15); left.add(cityTag);

  // library shelf on the left wall, at the back; the classroom door (with sign and exit light) only when CLASSROOM is on
  if (CLASSROOM) {
    const door = rboxAt(1.3, 2.3, 0.1, 0.03, 0x8a5a3b, Dp / 2 - 15.6, 1.15, 0.06, left);
    mesh(new THREE.SphereGeometry(0.05), mat(0xe7c36a, { metalness: 0.6, roughness: 0.3 }), { x: Dp / 2 - 15.1, y: 1.1, z: 0.14, parent: left });
    door.userData.click = openLesson;
    const cs = signPlane("Classroom", "#2f7d4f", "#fff", 0.45); cs.position.set(Dp / 2 - 15.6, 2.65, 0.2); cs.userData.click = openLesson; left.add(cs);
    boxAt(0.5, 0.18, 0.04, 0x2f9e44, 0, 2.95, 0.08, left, { emissive: 0x2f9e44, emissiveIntensity: 0.8 }).position.x = Dp / 2 - 15.6;
  }
  const shelf = new THREE.Group(); shelf.position.set(Dp / 2 - 13.2, 0, 0.25); left.add(shelf);
  boxAt(1.6, 2.4, 0.4, 0x6b4e37, 0, 1.2, 0, shelf);
  for (let r = 0; r < 4; r++) {
    boxAt(1.5, 0.04, 0.38, 0x8a6a4d, 0, 0.3 + r * 0.55, 0.02, shelf);
    for (let i = 0; i < 9; i++) boxAt(0.12, 0.34 + ((i * 7 + r) % 4) * 0.03, 0.26, [0x534AB7, 0x0F6E56, 0x993C1D, 0x185FA5, 0x854F0B, 0xC9A227][(i + r) % 6], -0.62 + i * 0.155, 0.5 + r * 0.55, 0.06, shelf);
  }
  shelf.traverse((o) => { o.userData.click = openLibrary; });
  const ls = signPlane("Library", "#22598f", "#fff", 0.45); ls.position.set(0, 2.75, 0.21); ls.userData.click = openLibrary; shelf.add(ls);

  // stage, podium, head table (dark cloth), name plates
  rboxAt(ROOM.x1 - ROOM.x0, STAGE_H, 3.4, 0.03, 0x474c59, 0, STAGE_H / 2, 1.7);
  mesh(new THREE.BoxGeometry(ROOM.x1 - ROOM.x0, 0.03, 0.03), new THREE.MeshStandardMaterial({ color: 0x4c6ef5, emissive: 0x4c6ef5, emissiveIntensity: 1.5 }), { y: STAGE_H - 0.02, z: 3.41, cast: false });
  rboxAt(0.8, 1.15, 0.6, 0.04, 0x262a31, -6.4, STAGE_H + 0.58, 2.1);
  boxAt(0.6, 0.4, 0.02, 0x4c6ef5, -6.4, STAGE_H + 0.75, 2.41, scene, { emissive: 0x2b4ae0, emissiveIntensity: 0.6 });
  rboxAt(6.6, 0.76, 0.7, 0.03, 0x1e1b23, 0, STAGE_H + 0.38, 2.55);
  [-1.9, 0, 1.9].forEach((x, i) => {
    boxAt(0.62, 0.16, 0.04, 0xffffff, x, STAGE_H + 0.84, 2.92);
    boxAt(0.5, 0.05, 0.045, i === 1 ? 0x4c6ef5 : 0x6b7280, x, STAGE_H + 0.86, 2.93);
    laptop(x, STAGE_H + 0.76, 2.45, Math.PI);
  });

  // plants in the corners
  [[-7.9, ROOM.z1 - 0.6], [7.9, 4.0], [7.9, ROOM.z1 - 0.6]].forEach(([x, z]) => plant(x, z));
}

function plant(x, z) {
  rboxAt(0.5, 0.45, 0.5, 0.05, 0x8c6e54, x, 0.225, z);
  [[0, 0.95, 0, 0.32], [-0.2, 0.75, 0.1, 0.25], [0.2, 0.78, -0.1, 0.25], [0, 1.2, 0.05, 0.22]].forEach(([dx, y, dz, r], i) =>
    mesh(new THREE.IcosahedronGeometry(r, 1), mat([0x2f7d4f, 0x3a8f5c, 0x276b42][i % 3], { flatShading: true }), { x: x + dx, y, z: z + dz }));
}

function coffeeCorner(back, W) {                              // break station: coffee urns, cups, water, cookies (back wall, right side seen from the stage)
  const g = new THREE.Group(); g.position.set(-4.6, 0, 0.4); back.add(g);
  rboxAt(3.0, 0.06, 0.62, 0.02, 0xefe6d6, 0, 0.9, 0, g);                                   // table top
  boxAt(2.94, 0.84, 0.5, 0x3c3a40, 0, 0.45, -0.02, g);                                      // skirted base
  boxAt(2.96, 0.05, 0.52, 0x9a7450, 0, 0.89, 0, g);
  const steel = mat(0xc8ccd2, { metalness: 0.8, roughness: 0.25 });
  [-1.15, -0.65].forEach((x) => {                                                            // coffee urns with a tap
    mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.46, 18), steel, { x, y: 1.16, z: 0.02, parent: g });
    mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 18), mat(0x2b2b30), { x, y: 1.41, z: 0.02, parent: g });
    boxAt(0.04, 0.05, 0.08, 0x2b2b30, x, 1.0, 0.19, g);
  });
  const cup = mat(0xffffff, { roughness: 0.4 });
  for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++)                                   // stacked cups
    mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.09, 10), cup, { x: -0.25 + i * 0.12, y: 0.98 + k * 0.05, z: 0.12, parent: g, cast: false });
  [0.35, 0.6].forEach((x) => {                                                               // water jugs with lemon slices
    mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.3, 16), new THREE.MeshStandardMaterial({ color: 0xcfeefc, transparent: true, opacity: 0.55, roughness: 0.05 }), { x, y: 1.08, z: 0.0, parent: g, cast: false });
    mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.01, 12), mat(0xf2d34a), { x, y: 1.1, z: 0.0, parent: g, cast: false });
  });
  for (let i = 0; i < 6; i++) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 10), new THREE.MeshStandardMaterial({ color: 0xbfe3f5, transparent: true, opacity: 0.6 }), { x: 0.85 + (i % 3) * 0.09, y: 0.97, z: -0.05 + Math.floor(i / 3) * 0.1, parent: g, cast: false });
  mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 20), mat(0xffffff), { x: 1.2, y: 0.94, z: 0.05, parent: g, cast: false });   // cookie plate
  for (let i = 0; i < 5; i++) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 10), mat(0xc58b4c), { x: 1.15 + (i % 3) * 0.05, y: 0.96 + Math.floor(i / 3) * 0.012, z: 0.03 + (i % 2) * 0.05, parent: g, cast: false });
  const sign = signPlane("Coffee & water", "#5b4636", "#fff", 0.32); sign.position.set(0, 1.85, 0.0); g.add(sign);
}

function laptop(x, y, z, yaw = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; scene.add(g);
  boxAt(0.36, 0.02, 0.25, 0x3b3f47, 0, 0.01, 0, g);
  const lid = new THREE.Group(); lid.position.set(0, 0.02, -0.12); lid.rotation.x = -0.32; g.add(lid);
  boxAt(0.36, 0.25, 0.015, 0x23262c, 0, 0.125, 0, lid);
  const scr = laptop.tex ||= canvasTex(256, 176, (ctx, w, h) => {
    ctx.fillStyle = "#eef3fb"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "#4f6fb0"; ctx.fillRect(0, 0, w, 18);
    ctx.fillStyle = "#9db4d6"; for (let i = 0; i < 7; i++) ctx.fillRect(16, 30 + i * 19, 150 + ((i * 41) % 70), 7);
  });
  mesh(new THREE.PlaneGeometry(0.32, 0.21), new THREE.MeshBasicMaterial({ map: scr, toneMapped: false }), { x: 0, y: 0.125, z: 0.009, parent: lid, cast: false });
  return g;
}

function bottle(x, y, z) {
  mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), new THREE.MeshStandardMaterial({ color: 0xbfe3f5, transparent: true, opacity: 0.7, roughness: 0.1 }), { x, y: y + 0.11, z });
  mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 12), mat(0x4dabf7), { x, y: y + 0.12, z, cast: false });
  mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 10), mat(0xe9ecef), { x, y: y + 0.235, z, cast: false });
}

// office chair seen from behind in the photo: dark seat, chrome-rimmed backrest
function officeChair(x, z, yaw = 0, y0 = 0) {
  const g = new THREE.Group(); g.position.set(x, y0, z); g.rotation.y = yaw; scene.add(g);
  const chrome = mat(0xc9ced6, { metalness: 0.8, roughness: 0.25 });
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; const leg = mesh(new THREE.BoxGeometry(0.04, 0.03, 0.28), chrome, { x: Math.sin(a) * 0.13, y: 0.04, z: Math.cos(a) * 0.13, parent: g }); leg.rotation.y = a; }
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10), chrome, { y: 0.21, parent: g });
  rboxAt(0.48, 0.08, 0.46, 0.03, 0x2a2d33, 0, 0.42, 0, g);
  rboxAt(0.46, 0.46, 0.06, 0.03, 0x2a2d33, 0, 0.72, 0.24, g);
  const rim = mesh(new THREE.TorusGeometry(0.22, 0.016, 6, 24, Math.PI), chrome, { y: 0.72, z: 0.275, parent: g });
  rim.scale.set(1.08, 1.05, 1);
  return g;
}

function buildRows() {
  const seats = [];
  for (const rz of ROWS) for (const [x0, x1] of BLOCKS) {
    const len = x1 - x0, cx = (x0 + x1) / 2;
    rboxAt(len, 0.05, 0.7, 0.015, 0xe8e2d8, cx, 0.74, rz + 0.35);                                    // table top
    boxAt(len - 0.1, 0.62, 0.04, 0x2a2b30, cx, 0.4, rz + 0.08);                                       // modesty panel (front)
    [x0 + 0.08, x1 - 0.08].forEach((lx) => boxAt(0.05, 0.72, 0.6, 0x2a2b30, lx, 0.36, rz + 0.35));   // legs
    for (let k = 0; k < 4; k++) {                                                                       // 4 seats per block, 40 in the room
      const sx = x0 + len * (k + 0.5) / 4;
      laptop(sx, 0.765, rz + 0.38, 0);                                                                // screen faces the delegate (+z)
      if ((k + ROWS.indexOf(rz)) % 2 === 0) bottle(sx + 0.42, 0.765, rz + 0.22);
      const ch = officeChair(sx, rz + 1.12);
      seats.push({ x: sx, z: rz + 1.12, row: rz, chair: ch });
    }
  }
  // fill from the front rows, nearest the aisle first
  return seats.sort((a, b) => a.row - b.row || Math.abs(a.x) - Math.abs(b.x));
}

function buildMics() {
  MICS.forEach((m) => {
    const g = new THREE.Group(); g.position.set(m.x, 0, m.z); scene.add(g);
    const dark = mat(0x2b2a33, { metalness: 0.4, roughness: 0.4 });
    mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.03, 20), dark, { y: 0.015, parent: g });
    mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.35, 8), dark, { y: 0.7, parent: g });
    const arm = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 8), dark, { y: 1.42, z: 0.1, parent: g }); arm.rotation.x = -1.0;
    mesh(new THREE.CapsuleGeometry(0.035, 0.07, 4, 10), mat(0x6c717c), { y: 1.5, z: 0.22, parent: g }).rotation.x = -1.0;
  });
}

// ------------------------------------------------------------------ delegates (chibi, jointed so we can animate them)
class Person {
  constructor(name, { color, jacket, hair, label, seatY = 0, facing = 0 } = {}) {
    this.name = name;
    const comp = color ?? colorOf(name);
    const skin = pick(SKIN, name + "s"), hairC = hair ?? pick(HAIR, name + "h"), jack = jacket ?? pick(JACKET, name + "j");
    const style = hash(name + "st") % 5;                    // 0 short, 1 side part, 2 long, 3 bald crown, 4 bun
    const root = this.root = new THREE.Group(); scene.add(root);
    const pelvis = this.pelvis = new THREE.Group(); root.add(pelvis);
    const M = (c) => mat(c);
    // legs: thigh + knee + shin + shoe
    this.legs = [-0.1, 0.1].map((lx) => {
      const hip = new THREE.Group(); hip.position.set(lx, 0, 0); pelvis.add(hip);
      mesh(new THREE.CapsuleGeometry(0.075, 0.14, 4, 10), M(0x23262d), { y: -0.11, parent: hip });
      const knee = new THREE.Group(); knee.position.y = -0.22; hip.add(knee);
      mesh(new THREE.CapsuleGeometry(0.07, 0.12, 4, 10), M(0x23262d), { y: -0.1, parent: knee });
      mesh(new RoundedBoxGeometry(0.13, 0.07, 0.22, 2, 0.03), M(0x15161a), { y: -0.22, z: -0.04, parent: knee });
      return { hip, knee };
    });
    // torso
    const torso = this.torso = new THREE.Group(); pelvis.add(torso);
    mesh(new RoundedBoxGeometry(0.46, 0.46, 0.3, 4, 0.12), M(jack), { y: 0.25, parent: torso });
    // shirt + badge in front (-z), lanyard strap
    boxAt(0.12, 0.2, 0.02, 0xf8f9fa, 0, 0.38, -0.15, torso);
    boxAt(0.12, 0.08, 0.02, 0xffffff, 0, 0.22, -0.16, torso);
    boxAt(0.1, 0.02, 0.022, comp, 0, 0.245, -0.162, torso);
    const strap = mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 20), M(comp), { y: 0.44, parent: torso }); strap.rotation.x = Math.PI / 2 - 0.35;
    // arms
    this.arms = [-0.29, 0.29].map((ax) => {
      const sh = new THREE.Group(); sh.position.set(ax, 0.42, 0); torso.add(sh);
      mesh(new THREE.CapsuleGeometry(0.065, 0.2, 4, 10), M(Math.max(0, jack - 0x0a0a0a)), { y: -0.15, parent: sh });
      mesh(new THREE.SphereGeometry(0.06, 12, 8), M(skin), { y: -0.3, parent: sh });
      return sh;
    });
    // head
    const head = this.head = new THREE.Group(); head.position.y = 0.78; torso.add(head);
    mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10), M(skin), { y: -0.2, parent: head });
    const skull = mesh(new THREE.SphereGeometry(0.27, 28, 20), M(skin), { parent: head });
    const outline = new THREE.Mesh(skull.geometry, new THREE.MeshBasicMaterial({ color: 0x1e1b22, side: THREE.BackSide })); outline.scale.setScalar(1.045); head.add(outline);
    [-0.27, 0.27].forEach((ex) => mesh(new THREE.SphereGeometry(0.06, 10, 8), M(skin), { x: ex, y: -0.01, parent: head }));     // ears
    const eyeM = new THREE.MeshBasicMaterial({ color: 0x2b2a33 });
    [-0.095, 0.095].forEach((ex) => {
      const e = mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeM, { x: ex, y: 0.02, z: -0.25, parent: head, cast: false }); e.scale.set(1, 1.25, 0.6);
      mesh(new THREE.SphereGeometry(0.011, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), { x: ex + 0.012, y: 0.04, z: -0.27, parent: head, cast: false });
      const bl = mesh(new THREE.CircleGeometry(0.035, 12), new THREE.MeshBasicMaterial({ color: 0xf08c8c, transparent: true, opacity: 0.5 }), { x: ex * 1.75, y: -0.06, z: -0.235, parent: head, cast: false });
      bl.rotation.y = Math.PI + ex * 3;
    });
    this.mouth = mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: 0x6b2f2a }), { y: -0.1, z: -0.255, parent: head, cast: false });
    this.mouth.scale.set(1.3, 0.35, 0.5);
    const hm = M(hairC);
    if (style !== 3) mesh(new THREE.SphereGeometry(0.285, 28, 14, 0, Math.PI * 2, 0, 1.05), hm, { y: 0.02, parent: head });
    mesh(new THREE.SphereGeometry(0.283, 28, 16, 0, Math.PI, style === 3 ? 1.0 : 0.2, style === 3 ? 0.9 : 1.55), hm, { y: 0.0, parent: head });
    if (style === 1) { const f = mesh(new THREE.SphereGeometry(0.16, 12, 8), hm, { x: -0.1, y: 0.18, z: -0.17, parent: head }); f.scale.set(1.4, 0.55, 0.8); }
    if (style === 2) rboxAt(0.46, 0.42, 0.14, 0.06, hairC, 0, -0.22, 0.17, head);
    if (style === 4) mesh(new THREE.SphereGeometry(0.11, 14, 10), hm, { y: 0.24, z: 0.12, parent: head });
    // name tag above the head
    this.tag = signSprite(label ?? (SHORT[name] || name), hex(comp), "#fff", 0.3); this.tag.position.y = 2.05; root.add(this.tag);
    root.traverse((o) => { o.userData.person = this; });
    this.tag.userData.person = null;
    // state
    this.sit = 1; this.walkPhase = 0; this.moving = false; this.yaw = facing; root.rotation.y = facing;
    this.seatY = seatY; this.approve = 0; this.talk = 0; this.gesture = 0; this.nod = 0; this.shake = 0; this.bob = Math.random() * 6; this.hover = false;
    this.at = "seat"; this.mic = -1;
  }
  get pos() { return this.root.position; }
  headWorld() { const v = new THREE.Vector3(); this.head.getWorldPosition(v); return v; }
  update(dt, t) {
    const sit = this.sit, walk = this.moving ? 1 : 0;
    this.pelvis.position.y = THREE.MathUtils.lerp(0.53, 0.47, sit) + (walk ? Math.abs(Math.sin(this.walkPhase)) * 0.03 : 0);
    this.pelvis.position.z = sit * 0.02;
    this.legs.forEach((L, i) => {
      const sw = walk ? Math.sin(this.walkPhase + i * Math.PI) * 0.55 : 0;
      L.hip.rotation.x = THREE.MathUtils.lerp(sw, Math.PI / 2, sit);
      L.knee.rotation.x = THREE.MathUtils.lerp(walk ? Math.max(0, -Math.sin(this.walkPhase + i * Math.PI)) * 0.6 : 0, -Math.PI / 2, sit);
    });
    const breathe = Math.sin(t * 1.6 + this.bob) * 0.012;
    this.torso.position.y = breathe;
    this.torso.rotation.x = sit * 0.05;
    this.arms.forEach((A, i) => {
      const sw = walk ? -Math.sin(this.walkPhase + i * Math.PI) * 0.5 : 0;
      const typing = sit * (0.95 + Math.sin(t * 7 + i * 2 + this.bob) * 0.04);
      const gest = i === 1 ? this.gesture * (0.9 + Math.sin(t * 3.2 + this.bob) * 0.35) : this.gesture * 0.3;
      const appr = i === 1 ? this.approve * (1.28 + Math.max(0, Math.sin(t * 6)) * 0.45) : 0;   // chair: gavel taps on the table
      A.rotation.x = Math.max(sw, typing, gest, appr);
      A.rotation.z = (i ? -1 : 1) * (0.08 + this.gesture * 0.1);
    });
    if (this.gavel) this.gavel.visible = this.approve > 0.05;
    this.head.rotation.x = Math.sin(t * 9) * 0.22 * Math.max(this.nod, this.approve * 0.6) + (this.talk ? Math.sin(t * 2.3 + this.bob) * 0.04 : 0);
    this.head.rotation.y = Math.sin(t * 10) * 0.35 * this.shake;
    this.mouth.scale.y = this.talk ? 0.35 + Math.abs(Math.sin(t * 13 + this.bob)) * 0.9 : 0.35;
    const k = this.hover ? 1.06 : 1; this.pelvis.scale.setScalar(THREE.MathUtils.lerp(this.pelvis.scale.x, k, 0.2));
    this.root.position.y = this.seatY;
  }
}

// ------------------------------------------------------------------ tiny tween system (respects pause, speed, jumps)
const tweens = new Set();
function tween(step) {               // step(dt) returns true when finished
  return new Promise((res) => tweens.add({ step, res }));
}
function runTweens(dt) {
  for (const tw of [...tweens]) {
    if (state.abort ? true : tw.step(dt)) { tweens.delete(tw); tw.res(!state.abort); }
  }
}
function animate(obj, key, to, secs) {
  const from = obj[key]; let t = 0;
  return tween((dt) => { t += dt / secs; obj[key] = from + (to - from) * Math.min(1, t); if (state.abort) obj[key] = to; return t >= 1; });
}
// Every person has ONE active movement: a new walk/sit command bumps P.moveId and older ones stop at once.
// (Two walks toward different targets used to cancel each other out, so the person froze and the meeting waited.)
function newMove(P) { P.moveId = (P.moveId || 0) + 1; return P.moveId; }
function walkTo(P, x, z, id = newMove(P)) {
  const target = new THREE.Vector3(x, P.pos.y, z);
  P.moving = true; let stale = false;
  return tween((dt) => {
    if (P.moveId !== id) { stale = true; return true; }
    const d = target.clone().sub(P.pos); d.y = 0; const dist = d.length();
    if (state.abort || dist < 0.03) { P.pos.x = x; P.pos.z = z; P.moving = false; return true; }
    d.normalize();
    let slow = 1;
    const rx = -d.z, rz = d.x;                                // my right-hand side
    if (dist > 0.5) for (const Q of Object.values(people)) {   // keep personal space: slow down and sidestep to the right
      if (Q === P || Q.static || Q.at === "seat") continue;
      const ox = Q.pos.x - P.pos.x, oz = Q.pos.z - P.pos.z, o2 = ox * ox + oz * oz;
      if (o2 > 0.36 || ox * d.x + oz * d.z <= 0) continue;    // only people close and ahead of me
      const o = Math.sqrt(o2), push = 1 - o / 0.6;
      d.x += rx * push * 1.2; d.z += rz * push * 1.2;
      slow = Math.min(slow, Math.max(0.3, (o - 0.25) / 0.35));
    }
    d.normalize();
    const want = Math.atan2(-d.x, -d.z);
    let diff = want - P.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    P.root.rotation.y += diff * Math.min(1, dt * 10);
    const stepLen = Math.min(dist, 1.35 * dt * slow);
    P.pos.addScaledVector(d, stepLen);
    P.walkPhase += dt * 9;
    return false;
  }).then((ok) => ok && !stale);
}
function faceTo(P, yaw) {
  const id = P.faceId = (P.faceId || 0) + 1;               // the newest turn wins, older ones stop
  return tween((dt) => {
    if (P.faceId !== id) return true;
    let diff = yaw - P.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (state.abort || Math.abs(diff) < 0.02) { P.root.rotation.y = yaw; return true; }
    P.root.rotation.y += diff * Math.min(1, dt * 8); return false;
  });
}
function sitTo(P, to, secs, id) {                           // stand up / sit down, cancelled by a newer move
  const from = P.sit; let t = 0, stale = false;
  return tween((dt) => {
    if (P.moveId !== id) { stale = true; return true; }
    t += dt / secs; P.sit = from + (to - from) * Math.min(1, t);
    if (state.abort) P.sit = to;
    return t >= 1;
  }).then((ok) => ok && !stale);
}
async function walkPath(P, pts, id = newMove(P)) {
  if (P.sit > 0 && !(await sitTo(P, 0, 0.45, id))) return false;
  for (const q of pts) { if (!(await walkTo(P, q.x, q.z, id))) return false; }
  return true;
}
function snapToSeat(P) {                                    // last resort: put a person back in the chair
  newMove(P);
  if (P.mic >= 0) { const q = MICS[P.mic].queue, j = q.indexOf(P.name); if (j >= 0) q.splice(j, 1); P.mic = -1; }
  P.pos.set(P.seat.x, 0, P.seat.z); P.root.rotation.y = 0; P.sit = 1; P.moving = false; P.at = "seat"; chairIn(P.seat);
}
function within(promise, ms) { return Promise.race([promise, wait(ms).then(() => "timeout")]); }

// ------------------------------------------------------------------ microphones: a queue of up to 3-4 behind each
function slotPos(mi, k) { return { x: MICS[mi].x, z: MICS[mi].z + 0.45 + k * QUEUE_GAP }; }
// leaving a seat: chair slides back, the delegate steps forward and sideways (towards the aisle), then into the lane behind the row
const LANE = 0.74, FRONT = 0.12, SIDE = 0.62, CHAIR_OUT = 0.2;
function chairTo(seat, out) {
  const ch = seat.chair; if (!ch) return Promise.resolve();
  const z0 = seat.z, to = z0 + (out ? CHAIR_OUT : 0), ry = out ? -Math.sign(seat.x) * 0.45 : 0;
  const fz = ch.position.z, fr = ch.rotation.y; let t = 0;
  return tween((dt) => { t = Math.min(1, t + dt / 0.35); ch.position.z = fz + (to - fz) * t; ch.rotation.y = fr + (ry - fr) * t; if (state.abort) { ch.position.z = to; ch.rotation.y = ry; } return t >= 1; });
}
function chairIn(seat) { if (seat.chair) { seat.chair.position.z = seat.z; seat.chair.rotation.y = 0; } }
function aisleFrom(seat) {
  const side = seat.x - Math.sign(seat.x) * SIDE, lane = seat.z + LANE;
  return [{ x: seat.x, z: seat.z - FRONT }, { x: side, z: seat.z - FRONT }, { x: side, z: lane }, { x: Math.sign(seat.x) * 0.55, z: lane }];
}
function reflow(mi) {
  MICS[mi].queue.forEach((n, k) => {
    const P = people[n]; if (P.at !== "queue") return;
    const s = slotPos(mi, k);
    if (Math.hypot(P.pos.x - s.x, P.pos.z - s.z) > 0.05) walkTo(P, s.x, s.z).then(() => faceTo(P, 0));
  });
}
function joinQueue(name, front = false) {
  const P = people[name]; if (!P) return Promise.resolve();
  if (P.mic >= 0) {                                         // already in a queue: maybe move to the front
    if (front) { const q = MICS[P.mic].queue; q.splice(q.indexOf(name), 1); q.unshift(name); reflow(P.mic); }
    return P.arrive || Promise.resolve();
  }
  const mi = MICS.map((m, i) => [m.queue.length, i]).sort((a, b) => a[0] - b[0])[0][1];
  if (!front && MICS[mi].queue.length >= QUEUE_MAX) return Promise.resolve();
  front ? MICS[mi].queue.unshift(name) : MICS[mi].queue.push(name);
  P.mic = mi; P.at = "walking";
  const k = MICS[mi].queue.indexOf(name), s = slotPos(mi, k);
  chairTo(P.seat, true);
  P.arrive = (async () => {
    const ok = await walkPath(P, [...aisleFrom(P.seat), { x: 0.0, z: s.z }]);
    if (ok && P.mic === mi) { P.at = "queue"; reflow(mi); await faceTo(P, 0); }
  })();
  if (front) reflow(mi);
  return P.arrive;
}
async function backToSeat(name) {
  const P = people[name]; if (!P || P.at === "seat") return;
  if (P.mic >= 0) { const q = MICS[P.mic].queue, j = q.indexOf(name); if (j >= 0) q.splice(j, 1); const mi = P.mic; P.mic = -1; reflow(mi); }
  P.at = "walking";
  const id = newMove(P);
  const path = [...aisleFrom(P.seat)].reverse(); path.unshift({ x: Math.sign(P.seat.x) * 0.55, z: P.pos.z });
  chairTo(P.seat, true);
  const ok = await walkPath(P, [...path, { x: P.seat.x, z: P.seat.z }], id);
  if (!ok || P.moveId !== id) return;                       // someone sent this person somewhere else meanwhile
  await faceTo(P, 0);
  if (await sitTo(P, 1, 0.45, id)) { P.at = "seat"; chairTo(P.seat, false); }
}
async function allBackToSeats() {                           // everyone sits down; nobody may block the meeting
  const away = Object.keys(people).filter((n) => !people[n].static && people[n].at !== "seat");
  await within(Promise.all(away.map(backToSeat)), 12000);
  if (!state.abort) away.forEach((n) => { if (people[n].at !== "seat") snapToSeat(people[n]); });
}

// ------------------------------------------------------------------ build everything
buildRoom();
const seats = buildRows();
buildMics();
SC.attendees.forEach((name, i) => {
  const seat = seats[i % seats.length];
  const P = new Person(name); P.seat = seat; P.pos.set(seat.x, 0, seat.z);
  people[name] = P;
});
[["Vice-chair", -1.9, 0x4a4e57], ["MCC", 1.9, 0x5c6370]].forEach(([lab, x, col]) => {
  officeChair(x, 1.75, Math.PI, STAGE_H);
  const o = new Person(lab, { color: col, jacket: col, hair: 0x3a3a3a, label: lab, seatY: STAGE_H, facing: Math.PI });
  o.pos.set(x, STAGE_H, 1.75); o.root.traverse((m) => { m.userData.person = null; });
  people["__" + lab] = o; o.static = true;
});
officeChair(0, 1.75, Math.PI, STAGE_H);
chair = new Person(`${WG} Chair`, { color: 0x4c6ef5, jacket: 0x1f2733, hair: 0x3a3a3a, label: `${WG} Chair`, seatY: STAGE_H, facing: Math.PI });
chair.gavel = (() => {                                       // wooden gavel held in the right fist, striking face down
  const g = new THREE.Group(); g.position.set(0, -0.32, 0); chair.arms[1].add(g);
  const wood = mat(0x7a4a2a, { roughness: 0.5 });
  mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.2, 8), wood, { y: -0.1, parent: g });            // handle continues the arm
  mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.13, 14), wood, { y: -0.21, parent: g }).rotation.x = Math.PI / 2;   // head across the swing
  mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.015, 14), mat(0xc9a227, { metalness: 0.6, roughness: 0.3 }), { y: -0.21, parent: g }).rotation.x = Math.PI / 2;
  g.visible = false; return g;
})();
chair.pos.set(0, STAGE_H, 1.75);

// ------------------------------------------------------------------ overlays: bubbles, emotes
let bubbleEl = null, bubbleP = null;
const emotes = [];
function project(P, lift = 0.55) {
  const v = P.headWorld(); v.y += lift; v.project(camera);
  const r = renderer.domElement.getBoundingClientRect(), st = $("stage").getBoundingClientRect();
  return { x: r.left - st.left + (v.x + 1) / 2 * r.width, y: r.top - st.top + (1 - v.y) / 2 * r.height, visible: v.z < 1 };
}
function placeOverlays() {
  if (bubbleEl && bubbleP) { const p = project(bubbleP, 0.45); bubbleEl.style.left = p.x + "px"; bubbleEl.style.top = p.y + "px"; bubbleEl.style.display = p.visible ? "" : "none"; }
  for (const e of emotes) { const p = project(e.P, 0.55); e.el.style.left = p.x + 22 + "px"; e.el.style.top = p.y + "px"; }
}
function say(P, who, kind, text, src) {
  clearBubble();
  const el = document.createElement("div");
  el.className = `bubble b-${kind}`;
  el.innerHTML = `<span class="who">${esc(who)} · ${STANCE_LABEL[kind] || kind}</span>${esc(text)}<span class="src">${(src || []).map(esc).join(" · ")}</span>`;
  el.addEventListener("click", () => openTranscript());
  $("overlay").appendChild(el);
  bubbleEl = el; bubbleP = P; state.speaking = who; P.talk = 1; P.gesture = kind === "chair" || kind === "decision" ? 0.4 : 0.8;
  $("ticker-text").textContent = `${who}: ${text}`;
  return speak(who, text).then(() => {
    P.talk = 0; P.gesture = 0;
    if (bubbleEl === el) { el.remove(); bubbleEl = null; bubbleP = null; state.speaking = null; }   // speech over: the bubble goes too
  });
}
function clearBubble() { if (bubbleEl) bubbleEl.remove(); if (bubbleP) { bubbleP.talk = 0; bubbleP.gesture = 0; } bubbleEl = null; bubbleP = null; }
function emote(name, kind) {
  const P = people[name]; if (!P) return;
  const el = document.createElement("div"); el.className = `emote e-${kind}`; el.textContent = kind === "agree" ? "✓" : "✗";
  $("overlay").appendChild(el);
  const item = { el, P }; emotes.push(item);
  if (kind === "agree") P.nod = 1; else P.shake = 1;
  setTimeout(() => { el.remove(); emotes.splice(emotes.indexOf(item), 1); P.nod = 0; P.shake = 0; }, 2600 / state.speed);
}

// ------------------------------------------------------------------ speech (pre-generated Kokoro voices)
const wait = (ms) => new Promise((res) => {
  let left = ms;
  const tick = () => { if (state.abort) return res(); if (!state.paused) left -= 50 * state.speed; left <= 0 ? res() : setTimeout(tick, 50); };
  setTimeout(tick, 50);
});
let currentAudio = null;
function speak(who, text) {
  const base = 900 + text.length * 48;
  const url = ((window.VOICE_LINES || {})[SC.id] || {})[String(state.step)];
  const run = state.run, step = state.step, scene = SC.id;
  const current = () => !state.abort && state.run === run && state.step === step && SC.id === scene;   // still this line?
  const play = () => new Promise((res) => {
    const a = new Audio("../game/" + url);
    a.playbackRate = state.speed; a.preservesPitch = true; currentAudio = a;
    let done = false;
    const fin = () => { if (!done) { done = true; clearInterval(watch); if (currentAudio === a) currentAudio = null; res(); } };
    a.onended = fin; a.onerror = () => { done = true; clearInterval(watch); wait(base).then(res); };
    const watch = setInterval(() => {
      if (!current() || !state.sound) { a.pause(); fin(); return; }
      if (state.paused && !a.paused) a.pause();
      if (!state.paused && a.paused && !a.ended) a.play().catch(() => {});
      if (a.playbackRate !== state.speed) a.playbackRate = state.speed;
    }, 120);
    a.play().catch(() => { clearInterval(watch); done = true; wait(base).then(res); });
  }).then(() => wait(300));
  if (state.sound && url) return play();
  return new Promise((res) => {                                // silent: wait, but switch to the voice if sound is turned on
    let left = base;
    const tick = () => {
      if (!current()) return res();                            // a skipped or restarted line never starts its voice later
      if (state.sound && url) return play().then(res);
      if (!state.paused) left -= 50 * state.speed;
      left <= 0 ? res() : setTimeout(tick, 50);
    };
    setTimeout(tick, 50);
  });
}

// ------------------------------------------------------------------ agenda: which discussion is on
function paintAgenda() {
  agendaScreen.repaint((ctx, w, h) => {
    ctx.fillStyle = "#fbfaf6"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "#1f2733"; ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = "#fff"; ctx.font = `700 28px ${FONT}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.fillText(`${SC.meeting} · Agenda`, 18, 28);
    const rowH = (h - 64) / SCENES.length;
    SCENES.forEach((x, k) => {
      const y = 60 + k * rowH, now = k === state.sceneIdx, done = k < state.sceneIdx;
      if (now) { ctx.fillStyle = "#e4eef9"; ctx.fillRect(6, y + 2, w - 12, rowH - 4); ctx.fillStyle = "#22598f"; ctx.fillRect(6, y + 2, 8, rowH - 4); }
      ctx.fillStyle = done ? "#9a958b" : now ? "#1f2733" : "#4b443a";
      ctx.font = `${now ? 700 : 500} ${Math.min(24, rowH * 0.42)}px ${FONT}`;
      let t = `${x.agenda}  ${x.topic}`; while (ctx.measureText(t).width > w - 70 && t.length > 8) t = t.slice(0, -2);
      if (t !== `${x.agenda}  ${x.topic}`) t += "…";
      ctx.fillText(t, 26, y + rowH / 2);
      if (done) { ctx.fillStyle = "#2f7d4f"; ctx.font = `700 ${Math.min(24, rowH * 0.42)}px ${FONT}`; ctx.fillText("✓", w - 36, y + rowH / 2); }
    });
  });
}
function setScene(k) {
  state.sceneIdx = k; SC = SCENES[k];
  $("agenda").textContent = `${SC.agenda} ${SC.topic}`;
  buildProgress(); paintAgenda(); buildAgendaStrip();
  if (!$("transcript").classList.contains("hidden")) openTranscript();
  if (!$("chairnotes").classList.contains("hidden")) openChairNotes();
}
function buildAgendaStrip() {                                // left flow: every topic of the meeting, top to bottom
  const el = $("flow"); el.innerHTML = "";
  let last = null;
  SCENES.forEach((x, k) => {
    const ag = agendaOf(x);
    if (ag !== last) { last = ag; el.insertAdjacentHTML("beforeend", `<div class="fl-ag">${esc(ag)}</div>`); }
    const d = x.steps.find((st) => st.type === "decision");
    const b = document.createElement("button");
    b.className = "fl-t" + (k === state.sceneIdx ? " now" : k < state.sceneIdx ? " done" : "");
    b.innerHTML = `<span class="fl-dot"><i></i></span><span class="fl-txt"><span class="fl-name">${esc(x.topic)}</span>
      <span class="fl-meta">${x.steps.length} turns${d ? ` · <span class="dk dk-${d.kind}">${d.kind}</span>` : ""}<span class="fl-turn"></span></span></span>`;
    b.onclick = () => jumpScene(k);
    el.appendChild(b);
  });
  updateFlow();
}
function updateFlow() {
  const now = document.querySelector("#flow .fl-t.now"); if (!now) return;
  const n = SC.steps.length, i = Math.min(Math.max(state.step, 0), n);
  now.style.setProperty("--p", `${Math.round((100 * i) / n)}%`);
  const t = now.querySelector(".fl-turn"); if (t) t.textContent = state.step >= 0 && state.step < n ? ` · now turn ${state.step + 1}` : "";
}

// ------------------------------------------------------------------ left menu: working group -> meeting -> agenda item
let NAV_WG = WG;
document.querySelectorAll(".nv-wg [data-wg]").forEach((b) => {
  b.disabled = !MEETINGS.some((x) => x.startsWith(b.dataset.wg + "#"));
  b.title = b.disabled ? `${b.dataset.wg} comes next` : `${b.dataset.wg} meetings`;
  b.classList.toggle("on", b.dataset.wg === WG);
  b.onclick = () => { NAV_WG = b.dataset.wg; document.querySelectorAll(".nv-wg [data-wg]").forEach((x) => x.classList.toggle("on", x === b)); openNav("meetings"); };
});
document.querySelectorAll(".wg").forEach((e) => { e.textContent = WG; });
function openNav(level = "meetings", mtg = MEETING) {
  const list = $("nav-list"), m = $("nav-menu");
  m.classList.remove("hidden");
  if (level === "meetings") {
    list.innerHTML = `<div class="nv-h">${NAV_WG} meetings · 6G</div>` + MEETINGS.filter((x) => x.startsWith(NAV_WG + "#")).map((x) => {
      const s0 = D.scenes.find((y) => y.meeting === x), n = D.scenes.filter((y) => y.meeting === x).length;
      return `<button class="nv-i${x === MEETING ? " on" : ""}" data-m="${esc(x)}"><b>${esc(x)}</b><span>${esc(s0.city)} · ${esc(s0.dates)} · ${n} topics</span></button>`;
    }).join("");
    list.querySelectorAll("[data-m]").forEach((b) => { b.onclick = () => openNav("agendas", b.dataset.m); });
  } else {
    const sc = D.scenes.filter((y) => y.meeting === mtg), groups = [];
    sc.forEach((x) => { const ag = agendaOf(x); let g = groups.find((q) => q.ag === ag); if (!g) groups.push(g = { ag, items: [] }); g.items.push(x); });
    list.innerHTML = `<button class="nv-back">‹ Meetings</button><div class="nv-h">${esc(mtg)} · agenda items</div>` + groups.map((g) =>
      `<button class="nv-i" data-s="${esc(g.items[0].id)}"><b>${esc(g.ag)}</b><span>${g.items.map((x) => esc(x.topic)).join(" · ")}</span></button>`).join("");
    list.querySelector(".nv-back").onclick = () => openNav("meetings");
    list.querySelectorAll("[data-s]").forEach((b) => { b.onclick = () => goTo(mtg, b.dataset.s); });
  }
}
function goTo(mtg, sceneId) {
  $("nav-menu").classList.add("hidden");
  if (mtg === MEETING) return jumpScene(SCENES.findIndex((x) => x.id === sceneId));
  location.search = `?m=${encodeURIComponent(mtg)}&s=${encodeURIComponent(sceneId)}`;   // another room: reload with that meeting
}
function jumpScene(k) {
  state.sceneStart = k; state.startAt = 0; state.abort = true; state.paused = false; syncButtons();
  if (currentAudio) currentAudio.pause();
}

// ------------------------------------------------------------------ main screen
function setScreen(title, text, kind) {
  const col = { agreement: ["#2f7d4f", "#e3f3e8"], conclusion: ["#22598f", "#e4eef9"], ffs: ["#8a5a07", "#fdf0d6"], drop: ["#a83a32", "#fbe7e4"] }[kind] || ["#4f45a6", "#ecebfb"];
  mainScreen.repaint((ctx, w, h) => {
    ctx.fillStyle = "#fbfaf6"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = col[1]; ctx.fillRect(0, 0, w, 150);
    if (kind) { ctx.fillStyle = col[0]; ctx.fillRect(0, 150, w, 10); }
    drawFitted(ctx, title, 40, 20, w - 80, 110, 78, 28, col[0], 700);
    drawFitted(ctx, text, 70, 190, w - 140, h - 230, 66, 24, "#2b2a33", kind ? 600 : 400);
  });
}

// ------------------------------------------------------------------ progress bar
const PHASE = { chair: "Opening", present: "Presentations", comment: "Discussion", decision: "Conclusion" };
const est = (st) => 900 + (st.say || "").length * 48 + (st.type === "present" || st.type === "comment" ? 1800 : 0);
function buildProgress() {
  const bar = $("prog-bar"); bar.innerHTML = "";
  SC.steps.forEach((st, i) => {
    const seg = document.createElement("div");
    seg.className = `seg k-${st.type === "comment" ? st.stance : st.type}`; seg.style.flexGrow = Math.round(est(st) / 100);
    seg.title = `${i + 1}. ${st.who || "Chair"}: ${st.say}`; seg.onclick = () => jumpTo(i);
    bar.appendChild(seg);
  });
}
function updateProgress() {
  updateFlow();
  const i = state.step, n = SC.steps.length;
  [...$("prog-bar").children].forEach((seg, k) => { seg.classList.toggle("done", k < i); seg.classList.toggle("now", k === i); });
  const left = SC.steps.slice(Math.max(0, i)).reduce((a, st) => a + est(st), 0) / state.speed / 1000;
  const mm = Math.floor(left / 60), ss = String(Math.round(left % 60)).padStart(2, "0");
  const tp = `Topic ${state.sceneIdx + 1}/${SCENES.length}`;
  $("prog-meta").textContent = i < 0 ? `${tp} · starting · ${n} turns` : i >= n ? `${tp} · finished`
    : `${tp} · ${PHASE[SC.steps[i].type === "chair" && i > 0 ? "comment" : SC.steps[i].type]} · turn ${i + 1}/${n} · ~${mm}:${ss} left`;
}
function jumpTo(i) {
  state.sceneStart = state.sceneIdx; state.startAt = i; state.abort = true; state.paused = false; syncButtons();
  state.step = i; updateProgress();
  if (currentAudio) currentAudio.pause();
}

// ------------------------------------------------------------------ director
async function director() {
  let from = 0;
  while (true) {
    const run = ++state.run;
    if (state.sceneStart !== null) { from = state.sceneStart; state.sceneStart = null; }
    const start = state.startAt; state.startAt = 0;
    resetRoom();
    await new Promise((r) => setTimeout(r, 60));            // let aborted tweens settle
    state.abort = false;
    for (let k = from; k < SCENES.length; k++) {
      setScene(k);
      const first = k === from ? start : 0;
      setScreen(`${SC.meeting} · ${SC.agenda}`, SC.topic);
      if (!first) await wait(1200);
      await playScene(run, first);
      if (state.abort || run !== state.run) break;
      await allBackToSeats();
      clearBubble(); state.speaking = null;
      state.step = SC.steps.length; updateProgress();
      const next = SCENES[k + 1];
      $("ticker-text").textContent = next ? `End of "${SC.topic}". Next topic: ${next.topic}` : "End of the session. It replays from the first topic in a few seconds.";
      await wait(next ? 3500 : 7000);
      if (state.abort) break;
    }
    if (!state.abort) from = 0;
  }
}

async function playScene(run, start) {
  const steps = SC.steps;
  const speakers = (from) => steps.slice(from).filter((s) => s.type === "present" || s.type === "comment").map((s) => s.who);
  for (let i = start; i < steps.length; i++) {
    if (run !== state.run || state.abort) return;
    state.step = i; markTranscript(); updateProgress();
    const st = steps[i];
    if (st.type === "chair") {
      if (st.screen) setScreen(st.screen.title, st.screen.text);
      lookAt(chair);
      await say(chair, `${WG} Chair`, "chair", st.say, st.src);
    } else if (st.type === "present" || st.type === "comment") {
      // the speaker goes to the front of a microphone queue; the next speakers line up behind the microphones
      const cur = joinQueue(st.who, true);
      [...new Set(speakers(i + 1).slice(0, 7))].forEach((w) => { if (w !== st.who && people[w] && people[w].at === "seat") joinQueue(w); });
      lookAt(people[st.who]);
      await within(cur, 15000);                              // never wait forever for a walk
      if (state.abort) return;
      lookAt(people[st.who]);
      if (st.type === "present") { const doc = D.docs[st.tdoc]; setScreen(`${st.tdoc} · ${st.who}`, doc ? doc.title : ""); }
      await say(people[st.who], st.who, st.type === "present" ? "present" : st.stance, st.say, st.src);
      Object.entries(st.react || {}).forEach(([w, k]) => emote(w, k));
      const again = speakers(i + 1).slice(0, 5).includes(st.who);
      const P = people[st.who];
      if (again && P.mic >= 0) { const q = MICS[P.mic].queue; q.splice(q.indexOf(st.who), 1); q.push(st.who); reflow(P.mic); }
      else backToSeat(st.who);
    } else if (st.type === "decision") {
      await allBackToSeats();
      lookAt(chair);
      await animate(chair, "sit", 0, 0.6);
      setScreen(st.kind.toUpperCase(), st.full ? st.full.replace(/^Agreements?:\s*/, "") : st.say, st.kind);
      animate(chair, "approve", 1, 0.35);
      await say(chair, `${WG} Chair`, "decision", st.say, st.src);
      await animate(chair, "approve", 0, 0.4);
      await wait(2100);
      await animate(chair, "sit", 1, 0.6);
    }
  }
}

function resetRoom() {
  state.abort = true;                                       // stop leftover walks from the previous run
  clearBubble();
  MICS.forEach((m) => { m.queue.length = 0; });
  for (const P of Object.values(people)) {
    if (P.static) continue;
    newMove(P); P.pos.set(P.seat.x, 0, P.seat.z); P.root.rotation.y = 0; P.sit = 1; P.moving = false; P.at = "seat"; P.mic = -1; P.arrive = null; P.talk = 0; P.gesture = 0;
    chairIn(P.seat);
  }
  chair.sit = 1; chair.talk = 0; chair.approve = 0;
}

// ------------------------------------------------------------------ camera follow
const followGoal = new THREE.Vector3();
let followOn = false;
function lookAt(P) { if (!state.follow || !P) return; followGoal.copy(P.pos); followGoal.y = 1.0; followOn = true; }
function setFollow(on) { state.follow = on; if (!on) followOn = false; }

// ------------------------------------------------------------------ picking: hover = name tag, click = card
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null, hovered = null;
function pickAt(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  let wall = Infinity;                                      // a solid mesh blocks what is clearly behind it,
  for (const h of ray.intersectObjects(scene.children, true)) {   // but not a screen set a few cm into its frame
    if (!shown(h.object)) continue;                         // hidden walls must not block clicks
    if (h.distance > wall + 0.25) break;
    const u = h.object.userData;
    if (u.person) return { person: u.person };
    if (u.click) return { click: u.click };
    if (h.object.isMesh && !h.object.isSprite && wall === Infinity) wall = h.distance;
  }
  return null;
}
renderer.domElement.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener("pointermove", (e) => {
  if (e.buttons) return;
  const hit = pickAt(e), p = hit && hit.person;
  if (hovered && hovered !== p) hovered.hover = false;
  hovered = p || null; if (hovered) hovered.hover = true;
  renderer.domElement.style.cursor = hit ? "pointer" : "grab";
});
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const hit = pickAt(e); if (!hit) return;
  if (hit.click) return hit.click();
  const P = hit.person;
  if (P === chair) { state.pinned = "chair"; showChairCard(e, true); }
  else if (P && !P.static) { state.pinned = P.name; showCard(P.name, e, true); }
});

// ------------------------------------------------------------------ render loop
const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
function frame() {
  const raw = Math.min(0.05, clock.getDelta());
  const dt = state.paused ? 0 : raw * state.speed;
  const t = clock.elapsedTime;
  runTweens(dt);
  for (const [n, P] of Object.entries(people)) {
    P.update(dt, t);
    if (!P.static) P.tag.visible = state.showNames || P.at !== "seat" || P.hover || state.pinned === n || state.speaking === n;
  }
  chair.update(dt, t);
  if (followOn) {
    tmp.copy(followGoal).sub(controls.target).multiplyScalar(Math.min(1, raw * 2.2));
    controls.target.add(tmp); camera.position.add(tmp);
    if (tmp.lengthSq() < 1e-6) followOn = false;
  }
  if (fly.on) {
    const k = Math.min(1, raw * 3.2);
    camera.position.lerp(fly.pos, k); controls.target.lerp(fly.target, k);
    if (camera.position.distanceToSquared(fly.pos) < 1e-4) fly.on = false;
  }
  controls.update();
  for (const w of walls) {                                    // hide walls between the camera and the room
    tmp.copy(camera.position).sub(w.point);
    w.g.visible = tmp.dot(w.normal) > 0;
  }
  renderer.render(scene, camera);
  placeOverlays();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ panels (same as 2D)
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function chips(srcs) { return (srcs || []).map((s) => `<span class="chip" data-src="${esc(s)}">${esc(s)}</span>`).join(""); }
function wireChips(root) {
  root.querySelectorAll(".chip").forEach((ch) => ch.addEventListener("click", (e) => {
    e.stopPropagation(); const s = ch.dataset.src;
    if (/^R2-\d{7}$/.test(s)) openDoc(s); else openTranscript(s);
  }));
}
function placePanel(el, ev) {
  el.style.left = Math.min(window.innerWidth - 360, (ev?.clientX ?? 200) + 16) + "px";
  el.style.top = Math.min(window.innerHeight - 280, Math.max(60, (ev?.clientY ?? 200) - 40)) + "px";
}
function showCard(name, ev) {
  const info = D.companies[name] || {}, el = $("card");
  const lines = SC.steps.filter((s) => s.who === name);
  const hist = ((info.history || {})[SC.id] || []).filter((h) => h.meeting !== SC.meeting).slice(-5);
  el.innerHTML = `
    <div class="p-head"><div><div class="p-title">${esc(name)} delegate</div>
    <div class="p-sub">${esc((info.types || []).join(", ").replace(/_/g, " "))} · ${info.tdocs_total || 0} 6G mobility TDocs</div></div>
    <button class="x" id="card-x" aria-label="Close">✕</button></div>
    <button class="lb-open" id="card-co">Company page in the library →</button>
    <div class="p-sec">In this discussion</div>
    ${lines.length ? lines.map((s) => `<div class="line"><span class="tag t-${s.stance || s.type}">${STANCE_LABEL[s.stance || s.type] || s.type}</span>${esc(s.full || s.say)}<br>${chips(s.src)}</div>`).join("") : '<div class="line p-sub">Listening. No recorded statement on this item.</div>'}
    <div class="p-sec">Earlier on this topic (${esc(SC.topic)})</div>
    ${hist.length ? hist.map((h) => `<div class="line"><span class="tag t-${h.stance}">${esc(h.stance)}</span><b>${esc(h.meeting.replace("RAN2#", "#"))}</b> · ${esc(h.idea)}: ${esc(h.text)}</div>`).join("") : '<div class="line p-sub">No recorded position in earlier meetings.</div>'}`;
  el.classList.remove("hidden"); placePanel(el, ev); wireChips(el);
  $("card-x").onclick = () => { state.pinned = null; hideCard(); };
  $("card-co").onclick = () => { hideCard(); openLibrary("companies", name); };
}
function showChairCard(ev) {
  const el = $("card");
  el.innerHTML = `<div class="p-head"><div><div class="p-title">${WG} Chair</div><div class="p-sub">Runs the session and states the conclusions</div></div><button class="x" id="card-x">✕</button></div>
    ${SC.steps.filter((s) => s.type === "chair" || s.type === "decision").map((s) => `<div class="line"><span class="tag t-${s.type === "decision" ? "decision" : "chair"}">${s.type === "decision" ? "decision" : "chair"}</span>${esc(s.full || s.say)}<br>${chips(s.src)}</div>`).join("")}`;
  el.classList.remove("hidden"); placePanel(el, ev); wireChips(el);
  $("card-x").onclick = () => { state.pinned = null; hideCard(); };
}
function hideCard() { $("card").classList.add("hidden"); }
function openDoc(t) {
  const d = D.docs[t], el = $("docpanel");
  if (!d) { toast(`${t} is not in the prototype data yet.`); return; }
  el.innerHTML = `<div class="p-head"><div><div class="p-title">${esc(t)}</div><div class="p-sub">${esc(d.title)}</div></div><button class="x" id="doc-x">✕</button></div>
    <div class="p-sub">${esc(d.source)} · ${esc(d.meeting)} · agenda ${esc(d.agenda)} · ${esc(d.status)}</div>
    <div class="p-sec">Proposals and observations</div>
    <ol class="items">${d.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <a href="${esc(d.url)}" target="_blank" rel="noopener">Original document on 3GPP FTP</a>`;
  el.classList.remove("hidden");
  $("doc-x").onclick = () => el.classList.add("hidden");
}
function openTranscript(src) {
  const el = $("transcript");
  const head = src && SRC_NOTE[src] && src !== "CN136 §9.4.1" ? `<div class="line p-sub">${esc(SRC_NOTE[src])}</div>` : "";
  el.innerHTML = `<div class="p-head"><div><div class="p-title">Chair Notes · ${esc(SC.meeting)} · ${esc(SC.agenda)}</div><div class="p-sub">${esc(SC.topic)} · ${esc(SC.city)}, ${esc(SC.dates)}</div></div><button class="x" id="tr-x">✕</button></div>${head}
    ${SC.steps.map((s, i) => `<div class="line" data-i="${i}"><span class="tag t-${s.type === "comment" ? s.stance : s.type}">${esc(s.who || "Chair")}</span>${esc(s.full || s.say)} ${chips(s.src.filter((x) => !/^CN136/.test(x)))}</div>`).join("")}`;
  el.classList.remove("hidden");
  $("tr-x").onclick = () => el.classList.add("hidden");
  wireChips(el); markTranscript();
}
// ------------------------------------------------------------------ Chair Notes view (same layout as the document)
function openChairNotes() {
  const cn = SC.chair_notes, el = $("chairnotes");
  if (!cn) { toast("Chair Notes for this topic are not in the data yet."); return; }
  const stepOf = {};                                           // Chair Notes line -> first scene step that uses it
  SC.steps.forEach((st, i) => (st.lines || []).forEach((r) => { if (!(r in stepOf)) stepOf[r] = i; }));
  const tdocLink = (s) => esc(s).replace(/R[12]-\d{7}/g, (t) => `<a class="td" data-t="${t}">${t}</a>`);
  const row = ([id, k, t, use]) => {
    const at = id in stepOf ? ` data-i="${stepOf[id]}" title="Jump to this moment in the meeting"` : "";
    const cls = use ? " use" : "";
    let body;
    if (k === "T") {
      const c = t.split("\t").filter((x) => x.trim());
      body = `<span class="c0">${tdocLink(c[0] || "")}</span><span class="c1">${esc(c[1] || "")}</span><span class="c2">${esc(c.slice(2).join(" · "))}</span>`;
    } else if (k === "X") body = t.split(" | ").map((c) => `<div>${tdocLink(c)}</div>`).join("");
    else if (k === "C" || k === "M") {
      const j = t.indexOf(": ");
      body = `<span class="fl-who">${esc(t.slice(0, j))}</span><span class="fl-say">${tdocLink(t.slice(j + 2))}</span>`;
    } else body = tdocLink(t);
    return `<div class="cn-l k-${k}${cls}" data-id="${id}"${at}>${body}</div>`;
  };
  const rows = (ls) => {                                       // runs of table rows fold into one "Table" line
    let out = "", tab = [];
    const flush = () => { if (tab.length) out += `<details class="cn-tab"><summary>Table · ${tab.length - 1} rows</summary>${tab.map(row).join("")}</details>`; tab = []; };
    ls.forEach((l) => { if (/^\|/.test(l[2])) tab.push(l); else { flush(); out += row(l); } });
    flush(); return out;
  };
  const linksOnly = () => {                                    // shared copy: documents are linked, not copied (tools/build_site.py)
    const a = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`, f = cn.fl;
    return `<div class="fl-head">The full text is on the 3GPP site</div>
      <div class="cn-sub">This copy does not repeat 3GPP documents. Open the source and go to section ${esc(cn.section)}.</div>
      <p>Chair Notes: ${cn.url ? a(cn.url, cn.name || "document") : a(cn.folder, "meeting folder")}</p>
      ${f ? `<p>Feature lead summary with the written comments: ${a(f.url, f.tdoc)} · ${esc(f.source)}</p>` : ""}`;
  };
  const fl = cn.fl && cn.lines ? `<div class="fl-head">Feature lead summary <a href="${cn.fl.url}" target="_blank" rel="noopener">${esc(cn.fl.tdoc)}</a> · ${esc(cn.fl.source)} · ${esc(cn.fl.proposal)}</div>
    <div class="cn-sub">In RAN1 the discussion happens in writing: the feature lead posts a proposal, companies add their comments round by round. The meeting's dialogue is built from this table.</div>
    ${cn.fl.lines.filter((l) => l[1] === "P").map(row).join("")}
    <div class="fl-tab">${cn.fl.lines.filter((l) => l[1] !== "P").map(row).join("")}</div>` : "";
  const OUT = /^(agreements?|working assumption|observation|conclusion)\b/i;
  const item = ([id, k, t, use, v]) => {                       // one paragraph, indented by its Word list level
    const at = id in stepOf ? ` data-i="${stepOf[id]}" title="Jump to this moment in the meeting"` : "";
    return `<div class="cn-l r1-p lv${Math.min(v || 0, 3)}" data-id="${id}"${at}>${v ? "<span class=\"bu\">•</span>" : ""}${tdocLink(t)}</div>`;
  };
  const table = (ls) => {
    const cells = (t) => t.replace(/^\|\s*|\s*\|$/g, "").split(" | ");
    const [h, ...body] = ls;
    return `<details class="cn-tab"><summary>Show table (${body.length} rows)</summary><table class="r1-t"><tr>${cells(h[2]).map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${body.map((l) => `<tr>${cells(l[2]).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></details>`;
  };
  const paras = (ls) => {                                       // paragraphs, with runs of table rows as one table
    let out = "", tab = [];
    ls.forEach((l) => { if (/^\|/.test(l[2])) tab.push(l); else { if (tab.length) { out += table(tab); tab = []; } out += item(l); } });
    if (tab.length) out += table(tab);
    return out;
  };
  const r1Doc = () => {
    const cards = [], intro = [];
    cn.lines.forEach((l) => {
      if (OUT.test(l[2]) && l[2].length < 40) cards.push({ kind: l[2].replace(/:$/, ""), id: l[0], ls: [], use: l[3] });
      else if (cards.length && l[1] !== "H") { cards[cards.length - 1].ls.push(l); if (l[3]) cards[cards.length - 1].use = 1; }
      else intro.push(l);
    });
    const head = intro.filter((l) => /^#/.test(l[2])).map((l) => esc(l[2].replace(/^#+\s*/, "")))[0] || esc(cn.section);
    const dec = cards.map((c) => `<div class="r1-card${c.use ? " use" : ""}" data-id="${c.id}"><div class="r1-kind">${esc(c.kind)}${c.use ? ' <span class="r1-here">this topic</span>' : ""}</div>${paras(c.ls)}</div>`).join("");
    const f = cn.fl;
    const flPart = f ? f.rounds.map(([title, first], r) => {
      const next = f.rounds[r + 1] ? f.rounds[r + 1][1] : Infinity;
      const ls = f.lines.filter((l) => l[0] >= first && l[0] < next);
      return `<div class="r1-card fl"><div class="r1-kind">${esc(title.replace(/\s*\((Open|Closed|Hold)\)/, ""))} · proposed by the feature lead (${esc(f.source.replace(/^Moderator \(|\)$/g, ""))})</div>
        ${paras(ls.filter((l) => l[1] === "P"))}
        <div class="fl-tab"><div class="fl-th"><span class="fl-who">Company</span><span class="fl-say">Comment</span></div>${ls.filter((l) => l[1] !== "P").map(row).join("")}</div></div>`;
    }).join("") : "";
    return `<h3 class="r1-h">${head}</h3>
      <div class="fl-head">1 · What the RAN1 Chair recorded (all decisions of this agenda item)</div>
      <div class="cn-sub">From the final Chair Notes. The green card is the decision this topic leads to.</div>${dec}
      ${f ? `<div class="fl-head">2 · How it was discussed: the feature lead summary <a href="${f.url}" target="_blank" rel="noopener">${esc(f.tdoc)}</a></div>
      <div class="cn-sub">RAN1 discusses in writing: the feature lead posts a proposal, each company adds its comment in turn. The meeting scene is built from these comments.</div>${flPart}` : ""}`;
  };
  el.innerHTML = `<div class="cn-box">
    <div class="cn-head"><div><div class="cn-title">Chair Notes · ${esc(SC.meeting)} · ${esc(cn.section)}</div>
      <div class="cn-sub">Source document: ${cn.url ? `<a href="${cn.url}" target="_blank" rel="noopener">${esc(cn.name)}</a> (3GPP FTP, final Chair Notes)` : `final Chair Notes in the <a href="${cn.folder}" target="_blank" rel="noopener">meeting Inbox</a>`}</div>
      <div class="cn-sub">Topic: ${esc(SC.topic)}${cn.lines ? " · this agenda part only, text unchanged · yellow = the line being played · click a played line to jump the meeting there" : ""}</div></div>
      <div class="cn-btns"><button id="cn-now">Show current line</button><button id="cn-x">Back to the meeting</button></div></div>
    <div class="cn-doc">${!cn.lines ? linksOnly() : cn.fl !== undefined ? r1Doc() : cn.lines.map(row).join("")}</div></div>`;
  el.classList.remove("hidden");
  $("cn-x").onclick = () => el.classList.add("hidden");
  $("cn-now").onclick = () => { const l = el.querySelector(".cn-l.now"); if (l) l.scrollIntoView({ block: "center", behavior: "smooth" }); };
  el.onclick = (e) => {
    const a = e.target.closest("a.td"); if (a) { e.stopPropagation(); return openDoc(a.dataset.t); }
    if (e.target === el) return el.classList.add("hidden");
    const l = e.target.closest(".cn-l[data-i]"); if (l) jumpTo(+l.dataset.i);
  };
  markChairNotes();
}
function markChairNotes() {
  const el = $("chairnotes"); if (el.classList.contains("hidden")) return;
  const st = SC.steps[state.step], now = new Set((st && st.lines) || []);
  el.querySelectorAll(".cn-l").forEach((l) => l.classList.toggle("now", now.has(+l.dataset.id)));   // highlight only: reading is never scrolled away
}
function markTranscript() {
  markChairNotes();
  document.querySelectorAll("#transcript .line[data-i]").forEach((l) => l.classList.toggle("now", +l.dataset.i === state.step));
  const now = document.querySelector("#transcript .line.now"); if (now) now.scrollIntoView({ block: "nearest" });
}
function openLesson() {
  state.paused = true; syncButtons(); if (currentAudio) currentAudio.pause();
  $("lesson").classList.remove("hidden"); $("lesson-video").play().catch(() => {});
}
// ------------------------------------------------------------------ Library = the archive: Topics · Companies · Documents
function loadData(name, globalName, then) {                   // big data files load only when the library is opened
  if (window[globalName]) return then();
  const sc = document.createElement("script"); sc.src = `../game/data/${name}.js?v=57`;
  sc.onload = then; sc.onerror = () => toast(`${name}.js missing: run tools/build_scenes.py and tools/build_archive.py`);
  document.body.appendChild(sc);
}
function openLibrary(tab, arg) {
  state.lib = state.lib || { wg: WG, tab: "topics", by: "company", q: "", topic: null, company: null };
  if (tab) state.lib.tab = tab;
  if (tab === "topics" && arg) state.lib.topic = arg;
  if (tab === "companies" && arg) state.lib.company = arg;
  loadData("archive", "ARCHIVE", () => loadData("library", "LIBRARY", drawLibrary));
}
const STANCE_CLS = { support: "s-sup", oppose: "s-opp", partial: "s-par" };
const short = (m) => String(m || "").replace("RAN2#", "#");
const ftp = (t) => { const d = (window.LIBRARY && Object.values(LIBRARY.meetings).flatMap((m) => m.docs).find((x) => x.t === t)); return d ? d.url : (D.docs[t] && D.docs[t].url) || `https://www.3gpp.org/ftp/tsg_ran/${t.startsWith("R1-") ? "WG1_RL1" : "WG2_RL2"}/`; };
const tdocA = (t) => `<a href="${ftp(t)}" target="_blank" rel="noopener" class="td">${t}</a>`;
function ideaLabel(id) {
  const A = window.ARCHIVE;
  if (id.startsWith("@")) { const t = A.topics.find((x) => x.id === id.slice(1)); return (t ? t.name : id.slice(1)) + " (topic)"; }
  return (A.ideas[id] || {}).name || id;
}
// Library as large as the browser window (not the monitor: the browser itself stays as it is)
function setLibraryFull(on) {
  if (!state.lib) return;
  state.lib.full = on;
  const box = document.querySelector("#library .lb-box"), b = $("lb-full");
  if (box) box.classList.toggle("lb-full", on);
  if (b) setIcon("lb-full", on ? "small" : "full", on ? "Smaller window" : "Fill the window");
}
function drawLibrary() {
  const el = $("library"), L = state.lib;
  const tabs = { topics: "Topics", companies: "Companies", docs: "Documents" };
  const r1m = Object.keys(LIBRARY.meetings).filter((x) => LIBRARY.meetings[x].wg === "RAN1").sort((a, b) => mtgNum(a) - mtgNum(b));
  const sub = L.wg === "RAN1"
    ? `RAN1 6G initial access and mobility (agenda 10.5.1) and sensing (ISAC, agenda 10.8): Chair Notes, feature lead summaries and TDocs of ${[...new Set([...((window.ARCHIVE_RAN1 || {}).meetings || []), ...r1m])].sort((a, b) => mtgNum(a) - mtgNum(b)).map((x) => x.replace("RAN1", "")).join(", ") || "no meeting yet"}. Topic and company pages grow as the TDocs are read.`
    : `RAN2 6G mobility: Chair Notes, TDocs and curated notes of ${ARCHIVE.meetings.map(short).join(", ")}.`;
  el.innerHTML = `<div class="cn-box lb-box${L.full ? " lb-full" : ""}">
    <div class="lb-head"><div class="lb-row"><div class="lb-name">Library</div>
        <div class="lb-wgs">${["RAN1", "RAN2"].map((w) => `<button data-wg="${w}" class="${L.wg === w ? "on" : ""}">${w}</button>`).join("")}</div>
        <div class="lb-tools"><button id="lb-word" title="Download this page as a Word document">${ICON.down}<span>Word</span></button><button id="lb-pdf" title="Open a print view: choose 'Save as PDF'">${ICON.down}<span>PDF</span></button>
          <i></i><button id="lb-full"></button><button id="lb-x" title="Back to the meeting" aria-label="Back to the meeting">${ICON.close}</button></div></div>
      <div class="lb-sub">${sub} Documents are linked to the 3GPP FTP, never copied.</div>
      <div class="lb-tabs">${Object.entries(tabs).map(([k, v]) => `<button data-tab="${k}" class="${L.tab === k ? "on" : ""}">${esc(v)}</button>`).join("")}</div></div>
    <div id="lb-body" class="lb-body"></div></div>`;
  el.classList.remove("hidden");
  $("lb-x").onclick = () => { setLibraryFull(false); el.classList.add("hidden"); };
  $("lb-full").onclick = () => setLibraryFull(!L.full);
  setLibraryFull(!!L.full);
  $("lb-word").onclick = () => exportPage("word");
  $("lb-pdf").onclick = () => exportPage("pdf");
  el.onclick = (e) => {
    if (e.target === el) return el.classList.add("hidden");
    const go = e.target.closest("[data-go]"); if (!go) return;
    const [tab, arg] = go.dataset.go.split("|"); openLibrary(tab, arg);
  };
  el.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => openLibrary(b.dataset.tab); });
  el.querySelectorAll(".lb-wgs [data-wg]").forEach((b) => { b.onclick = () => { L.wg = b.dataset.wg; L.mtg = null; drawLibrary(); }; });
  if (L.wg === "RAN1" && L.tab !== "docs") {
    return loadData("archive_ran1", "ARCHIVE_RAN1", () => ({ topics: drawTopicsR1, companies: drawCompaniesR1 })[L.tab]($("lb-body")));
  }
  ({ topics: drawTopics, companies: drawCompanies, docs: drawDocs })[L.tab]($("lb-body"));
}

// ---------------- export the open page (topic / company / documents) as Word or PDF, all in the browser
function exportPage(kind) {
  const main = document.querySelector("#lb-body .lb-main") || document.querySelector("#lb-body");
  if (!main) return;
  const clone = main.cloneNode(true);
  clone.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));              // everything expanded
  clone.querySelectorAll("button, input, .tc-filter, .lb-bar button").forEach((b) => b.remove());
  clone.querySelectorAll(".hidden").forEach((b) => b.classList.remove("hidden"));
  clone.querySelectorAll("a[href]").forEach((a) => a.setAttribute("href", a.href));
  const title = (clone.querySelector("h2") || {}).textContent || `${SC.meeting} documents`;
  const stamp = new Date().toISOString().slice(0, 10);
  const css = `body{font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#111;margin:24px;line-height:1.45}
    h1{font-size:18pt;margin:0}h2{font-size:16pt}h3{font-size:13pt;border-bottom:1px solid #999;margin-top:18pt}
    .meta{color:#666;font-size:9pt;margin-bottom:12pt}summary{font-weight:bold;font-size:12pt;list-style:none;margin-top:8pt}
    .th-e,.lb-tl{border-left:3px solid #22598f;padding-left:10px;margin:8pt 0}.th-k{font-size:8.5pt;color:#777;text-transform:uppercase;margin-top:4pt}
    .tc-m,.dk,.st,.lb-idea,.lb-co,.lb-camp,.th-new{font-size:8.5pt;border:1px solid #bbb;border-radius:6px;padding:0 4px;margin-right:3px}
    .lb-small,.lb-refs,.lb-note{font-size:9pt;color:#666}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:3pt;vertical-align:top;font-size:10pt}
    a{color:#1155cc}`;
  const head = `<h1>${esc(title)}</h1><div class="meta">3GPP Online · ${state.lib.wg === "RAN1" ? "RAN1 6G initial access and mobility" : "RAN2 6G mobility"} archive · exported ${stamp} · notes are auto-generated from public 3GPP documents (review pending); TDocs are linked to the 3GPP FTP.</div>`;
  const html = `<html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${head}${clone.innerHTML}</body></html>`;
  const file = `${title.replace(/[^\w#.-]+/g, "_")}_${stamp}`;
  if (kind === "word") {                                      // Word opens HTML saved as .doc
    const blob = new Blob(["\ufeff", html.replace("<html>", '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">')], { type: "application/msword" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file + ".doc"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } else {                                                    // print view; the browser's "Save as PDF" makes the file
    const w = window.open("", "_blank");
    if (!w) { toast("Allow pop-ups to save as PDF."); return; }
    w.document.write(html.replace("</body>", "<script>setTimeout(()=>print(),300)<\/script></body>")); w.document.close();
  }
}

// ---------------- Topic door
function drawTopics(body) {
  const A = ARCHIVE, L = state.lib;
  const cur = A.topics.find((t) => t.id === L.topic) || A.topics.find((t) => t.id === "CMM.FRAMEWORK") || A.topics[0];
  L.topic = cur.id;
  const groups = r2Agendas(A), fam = (t) => t.parent || t.id;
  if (L.ag2 && L.ag2 !== "all" && fam(cur) !== L.ag2) L.ag2 = "all";          // opened from a link in another group
  const ag = L.ag2 = L.ag2 || "all";
  const kindB = (k) => `<span class="dk dk-${k}">${esc(k)}</span>`;
  const people = (arr, cls) => arr.map((c) => `<span class="lb-co ${cls}" data-go="companies|${esc(c)}">${esc(c)}</span>`).join("");
  const ideas = cur.ideas.map((i) => A.ideas[i]);
  body.innerHTML = `${agendaBar(groups, ag)}<div class="lb-split">
    <div class="lb-side">${groups.filter((g) => ag === "all" || g.id === ag).map((g) => `<div class="lb-gt">${esc(g.label)}</div>${A.topics.filter((t) => fam(t) === g.id).map((t) => `<button class="lb-ti${t.parent ? " sub" : ""}${t.id === cur.id ? " on" : ""}" data-go="topics|${t.id}">
      ${esc(t.parent ? t.name : "Overview: " + t.name)}<span>${t.started ? "since " + short(t.started) : "not yet discussed"}</span></button>`).join("")}`).join("")}</div>
    <div class="lb-main cn-doc">
      <h2>${esc(cur.name)}</h2>
      <div class="lb-lead">${esc(cur.summary)}</div>
      <div class="lb-facts">${cur.started ? `6G work started at <b>${short(cur.started)}</b> · latest decision at <b>${short(cur.now.meeting)}</b> · ${cur.timeline.reduce((n, m) => n + m.decisions.length, 0)} decisions · ${ideas.length} ideas` : "No 6G decision recorded on this topic yet."}
        <button id="bg5g" class="lb-5g">5G background</button></div>
      <div id="bg5g-box" class="lb-5gbox hidden"><b>What 5G already has</b> (the starting point 6G is compared with)
        <ul>${cur.bg5g.features.map((f) => `<li>${esc(f)}</li>`).join("") || "<li>none recorded</li>"}</ul>
        Specifications: ${cur.bg5g.specs.map((x) => `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.spec)}</a>`).join(" · ") || "none recorded"}</div>

      <h3>6G timeline</h3>
      ${cur.timeline.map((m) => `<div class="lb-tl"><div class="lb-tlm">${short(m.meeting)}</div><div>${m.decisions.map((d) =>
        `<div class="lb-dec">${kindB(d.kind)} ${esc(d.text)}<div class="lb-refs">${d.id}${d.refs.length ? " · " + d.refs.map(tdocA).join(" ") : ""}${d.ideas.length ? " · " + d.ideas.map((i) => esc(ideaLabel(i))).join(", ") : ""}</div></div>`).join("")}</div></div>`).join("") || '<div class="lb-empty">No decisions yet.</div>'}

      <h3>Ideas and where they went</h3>
      <table class="lb-tab"><tr><th>Idea</th><th>Status</th><th>Seen</th><th>Supporters</th><th>Against</th></tr>
      ${ideas.map((i) => `<tr><td><b>${esc(i.name)}</b><div class="lb-small">${esc(i.desc)}</div></td><td><span class="st st-${i.status.replace(" ", "")}">${i.status}</span></td>
        <td class="nw">${i.first ? short(i.first) + (i.last !== i.first ? " → " + short(i.last) : "") : "–"}</td>
        <td>${i.supporters.length ? `<details><summary>${i.supporters.length}</summary>${people(i.supporters, "s-sup")}</details>` : "–"}</td>
        <td>${people(i.opponents, "s-opp") || "–"}</td></tr>`).join("")}</table>

      <h3>Conflicts</h3>
      ${cur.conflicts.map((c) => `<div class="lb-conf"><b>${short(c.meeting)}</b> · ${esc(c.question)}
        <div class="lb-camps">${Object.entries(c.camps).map(([k, v]) => `<div><span class="lb-camp">${esc(k.replace(/_/g, " "))}</span>${people(v, "")}</div>`).join("")}</div>
        <div class="lb-small">Outcome: ${esc(c.outcome)}</div></div>`).join("") || '<div class="lb-empty">No recorded conflict.</div>'}

      <h3>Where it stands now</h3>
      ${cur.now ? `<div class="lb-small">Latest decisions (${short(cur.now.meeting)}):</div>${cur.now.decisions.map((d) => `<div class="lb-dec">${kindB(d.kind)} ${esc(d.text)}</div>`).join("")}` : '<div class="lb-empty">Not started.</div>'}

      <h3>Open questions</h3>
      ${cur.open.map((o) => `<div class="lb-dec"><b>${short(o.meeting)}</b> · ${esc(o.text)} <span class="lb-small">(${esc(ideaLabel(o.idea))}, from ${esc(o.from)})</span></div>`).join("") || '<div class="lb-empty">None recorded.</div>'}
      <div class="lb-note">Status per idea: agreed = part of an agreement · discussed = in a conclusion / FFS · dropped = a decision set it aside · proposed = only in TDocs.
      Supporters and opponents come from what companies said in the room and from their TDoc proposals (read by Claude, review pending).</div>
    </div></div>`;
  $("bg5g").onclick = () => $("bg5g-box").classList.toggle("hidden");
  body.querySelectorAll("[data-ag]").forEach((b) => { b.onclick = () => { L.ag2 = b.dataset.ag; if (L.ag2 !== "all" && fam(cur) !== L.ag2) L.topic = L.ag2; drawTopics(body); }; });
}

// ---------------- Company door: its thinking per topic, meeting by meeting, from full TDoc reading notes
// ---------------- RAN1 side of the Library: topic and company pages (window.ARCHIVE_RAN1, tools/build_archive_ran1.py)
const R1_STANCE = { support: "supports", oppose: "opposes", partial: "partly agrees", concern: "concern", question: "asks", reply: "comments" };
const r1Said = (s, who) => `<div class="th-e r1-said"><div class="th-eh"><span class="tc-m">${esc(s.meeting.replace("RAN1", ""))}</span>
    ${who ? `<b>${esc(who)}</b>` : ""} <span class="tag t-${esc(s.stance)}">${esc(R1_STANCE[s.stance] || s.stance)}</span>
    <button class="r1-go" data-scene="${esc(s.scene)}" data-mtg="${esc(s.meeting)}" title="Play this moment in the meeting room">${esc(s.scene_topic)} ▶</button></div>
    <div class="th-t">${esc(s.say)}</div>${s.full ? `<details class="r1-full"><summary>Exact comment in the FL summary ${s.fl ? esc(s.fl) : ""}</summary><div>${esc(s.full)}</div></details>` : ""}</div>`;
const r1Entry = (e) => `<div class="th-e"><div class="th-eh"><span class="tc-m">${esc(e.meeting.replace("RAN1", ""))}</span> ${tdocA(e.tdoc)} <b>${esc(e.label || "")}</b></div>
    <div class="th-t">${esc(e.thinking || "")}</div>
    ${(e.proposes || []).length ? `<div class="th-k">Proposes</div><ul>${e.proposes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${e.evidence ? `<div class="th-k">Evidence used</div><div class="th-s">${esc(e.evidence)}</div>` : ""}
    ${e.against ? `<div class="th-k">Argues against</div><div class="th-s">${esc(e.against)}</div>` : ""}
    ${e.change ? `<div class="th-k">Since the previous meeting</div><div class="th-s th-chg">${esc(e.change)}</div>` : ""}
    ${(e.refs || []).length ? `<div class="lb-small">In the TDoc: ${e.refs.map(esc).join(" · ")}</div>` : ""}</div>`;
function r1Wire(body) {
  body.querySelectorAll(".r1-go").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); $("library").classList.add("hidden"); goTo(b.dataset.mtg, b.dataset.scene); }; });
}
// "Strategy across the study" block, the same for RAN1 and RAN2 company pages
function strategyBlock(s) {
  if (!s) return "";
  const al = s.alliances || {};
  const chips = (xs) => (xs || []).map((x) => `<span class="sy-chip">${esc(x)}</span>`).join(" ");
        return `<div class="sy">
        <h3>Strategy across the study <span class="lb-small">${esc(s.scope || "")}</span></h3>
        <div class="sy-head">${esc(s.headline)}</div>
        <div class="th-t">${esc(s.summary)}</div>
        ${(s.pillars || []).map((p) => `<details class="th sy-p"><summary>${esc(p.title)}</summary>
          <div class="th-k">How it developed</div><div class="th-t">${esc(p.story)}</div>
          <div class="th-k">Where it stands</div><div class="th-s th-chg">${esc(p.outcome)}</div>
          ${(p.refs || []).length ? `<div class="lb-small">From: ${p.refs.map(tdocA).join(" ")}</div>` : ""}</details>`).join("")}
        ${(s.shifts || []).length ? `<div class="th-k">Turning points</div><ul>${s.shifts.map((x) => `<li><b>${esc(x.meeting)}</b> ${esc(x.what)}</li>`).join("")}</ul>` : ""}
        <div class="th-k">Co-signed with</div><div>${chips(al.cosigned_with)}</div>
        <div class="th-k">Usually on the same side in the room</div><div>${chips(al.aligned_in_room)}</div>
        <div class="th-k">Usually on the other side</div><div>${chips(al.opposed_in_room)}</div>
        ${s.evidence_style ? `<div class="th-k">How it argues</div><div class="th-s">${esc(s.evidence_style)}</div>` : ""}
        ${(s.open_bets || []).length ? `<div class="th-k">Still open</div><ul>${s.open_bets.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        <div class="lb-small">${esc(s.basis || "")} Written by Claude from the reading notes below (status: ${esc(s.status || "auto")}, review pending).</div>
      </div>`;
}
// Agenda selector shared by the Topics and Companies tabs. groups: [{id, label, note}]; the choice is kept per working group.
function agendaBar(groups, sel) {
  return `<div class="lb-ags"><b>Agenda item</b> <button data-ag="all" class="${sel === "all" ? "on" : ""}">All</button>${groups.map((g) =>
    `<button data-ag="${esc(g.id)}" class="${sel === g.id ? "on" : ""}">${esc(g.label)}${g.note ? `<span>${esc(g.note)}</span>` : ""}</button>`).join("")}</div>`;
}
function agendaWire(body, key, redraw) {
  body.querySelectorAll("[data-ag]").forEach((b) => { b.onclick = () => { state.lib[key] = b.dataset.ag; redraw(body); }; });
}
const r1Agendas = (A) => A.agendas.map((g) => ({ ...g, label: `${g.id} ${g.name}`, note: g.read ? `${g.read} of ${g.tdocs} TDocs read` : "not read yet" }));
const r1m_ = (m) => String(m || "").replace("RAN1", "");
const r1Go = (x, text) => `<button class="r1-go" data-scene="${esc(x.scene)}" data-mtg="${esc(x.meeting)}">${esc(text || x.scene_topic)} ▶</button>`;
function drawCompaniesR1(body) {
  const A = window.ARCHIVE_RAN1, L = state.lib, groups = r1Agendas(A), ag = L.ag1 = L.ag1 || "all", inAg = (x) => ag === "all" || x === ag,
    inDoc = (d) => inAg(d[2]) || (d[3] || []).includes(ag);   // #122-#123 papers cover several agenda items
  // numbers of a company inside the chosen agenda item
  const stat = (n) => { const c = A.companies[n], docs = Object.values(c.tdocs).flat().filter(inDoc), rd = new Set(c.read_tdocs);
    return { docs: docs.length, read: docs.filter((d) => rd.has(d[0])).length, said: c.said.filter((s) => inAg(s.agenda)).length }; };
  const st = Object.fromEntries(Object.keys(A.companies).map((n) => [n, stat(n)]));
  const names = Object.keys(st).filter((n) => st[n].docs || st[n].said)
    .sort((a, b) => st[b].read - st[a].read || st[b].docs - st[a].docs || a.localeCompare(b));
  const name = names.includes(L.company1) ? L.company1 : names[0]; L.company1 = name;
  const c = A.companies[name], my = st[name];
  const order = (k) => { const i = A.topics.findIndex((t) => t.id === k); return i < 0 ? 999 : i; };
  const threads = Object.entries(c.threads).map(([k, th]) => [k, { ...th, entries: th.entries.filter((e) => inAg(e.agenda)) }]).filter(([, th]) => th.entries.length)
    .sort((a, b) => order(a[0]) - order(b[0]));
  const said = c.said.filter((s) => !s.react && inAg(s.agenda)), agreed = c.said.filter((s) => s.react && inAg(s.agenda));
  const docs = Object.entries(c.tdocs).map(([m, l]) => [m, l.filter(inDoc)]).filter(([, l]) => l.length).sort((a, b) => mtgNum(a[0]) - mtgNum(b[0]));
  const syn = (c.syntheses || []).filter((s) => inAg(s.agenda));
  const conf = A.topics.filter((t) => inAg(t.agenda)).flatMap((t) => t.conflicts.flatMap((x) => Object.entries(x.camps).filter(([, v]) => v.includes(name)).map(([camp]) => ({ ...x, camp }))))
    .sort((a, b) => mtgNum(a.meeting) - mtgNum(b.meeting));
  body.innerHTML = `${agendaBar(groups, ag)}<div class="lb-split">
    <div class="lb-side"><input id="co-q" placeholder="Find a company…" value="">
      <div id="co-list">${names.map((n) => `<button class="lb-ti${n === name ? " on" : ""}" data-c1="${esc(n)}">${esc(n)}<span>${st[n].docs} TDocs${st[n].read ? ` · ${st[n].read} read` : ""}${st[n].said ? ` · ${st[n].said} remarks` : ""}</span></button>`).join("")}</div></div>
    <div class="lb-main cn-doc">
      <h2>${esc(name)}</h2>
      <div class="lb-facts">${ag === "all" ? "RAN1 initial access" : esc(ag)} · ${my.docs} TDocs (${docs.map(([m, l]) => `${esc(r1m_(m))}: ${l.length}`).join(", ") || "none"}) · ${my.read} read in full so far · ${said.length} remarks in the feature lead discussions</div>

      ${syn.length ? syn.map(strategyBlock).join("") : `<h3>Strategy across the study</h3><div class="lb-empty">${my.read ? "Not written yet: it follows when all papers of this company up to RAN1#127 are read." : "Not written yet: no paper of this company in this agenda item has been read in full."}</div>`}

      <h3>Its thinking, topic by topic <span class="lb-small">click a topic to open it</span></h3>
      ${threads.length ? threads.map(([k, th]) => `<details class="th"><summary>${esc(th.name)}
          <span class="lb-small">${th.entries.length} entr${th.entries.length > 1 ? "ies" : "y"} · ${[...new Set(th.entries.map((e) => r1m_(e.meeting)))].join(", ")}</span></summary>${th.entries.map(r1Entry).join("")}</details>`).join("")
        : `<div class="lb-empty">None of its TDocs here has been read in full yet.</div>`}

      <h3>Its TDocs, meeting by meeting</h3>
      ${docs.map(([m, l]) => l.map(([t, ti, a]) => `<div class="th-doc"><span class="tc-m">${esc(r1m_(m))}</span> ${tdocA(t)} <span class="lb-small">${esc(a)}</span> ${esc(ti)}${c.read_tdocs.includes(t) ? ' <span class="lb-nn">read</span>' : ""}</div>`).join("")).join("")}

      <details class="lb-more"><summary>What it said in the discussion (${said.length})</summary>
      ${said.map((s) => r1Said(s)).join("") || '<div class="lb-empty">No remark in the scenes built so far.</div>'}
      ${agreed.length ? `<div class="lb-small">Also agreed briefly with others in: ${agreed.map((s) => esc(s.scene_topic)).join(" · ")}</div>` : ""}</details>
      <details class="lb-more"><summary>Conflicts it took part in (${conf.length})</summary>
      ${conf.map((x) => `<div class="lb-dec"><b>${esc(r1m_(x.meeting))}</b> · ${esc(x.question)} <span class="lb-camp">${esc(x.camp)}</span></div>`).join("") || '<div class="lb-empty">None recorded.</div>'}</details>
    </div></div>`;
  body.querySelectorAll("[data-c1]").forEach((b) => { b.onclick = () => { const y = body.querySelector(".lb-side").scrollTop; L.company1 = b.dataset.c1; drawCompaniesR1(body); body.querySelector(".lb-side").scrollTop = y; }; });
  $("co-q").oninput = (e) => { const q = e.target.value.toLowerCase(); body.querySelectorAll(".lb-side [data-c1]").forEach((b) => { b.style.display = b.dataset.c1.toLowerCase().includes(q) ? "" : "none"; }); };
  agendaWire(body, "ag1", drawCompaniesR1); r1Wire(body);
}
function drawTopicsR1(body) {
  const A = window.ARCHIVE_RAN1, L = state.lib, groups = r1Agendas(A), ag = L.ag1 = L.ag1 || "all";
  const shown = groups.filter((g) => ag === "all" || g.id === ag), pool = A.topics.filter((x) => shown.some((g) => g.id === x.agenda));
  const t = pool.find((x) => x.id === L.topic1) || pool.find((x) => x.id === "IA.SSB_STRUCT") || pool[0];
  const side = shown.map((g) => { const ts = A.topics.filter((x) => x.agenda === g.id); return `<div class="lb-gt">${esc(g.label)}</div>${ts.map((x) =>
    `<button class="lb-ti${t && x.id === t.id ? " on" : ""}" data-t1="${esc(x.id)}">${esc(x.name)}<span>${x.decisions.length} decisions · ${x.ideas.length} ideas</span></button>`).join("")
    || `<div class="lb-small" style="padding:2px 8px">No topics yet: its ${g.tdocs} TDocs are listed under Documents and have not been read.</div>`}`; }).join("");
  if (!t) {
    const g = shown[0];
    body.innerHTML = `${agendaBar(groups, ag)}<div class="lb-split"><div class="lb-side">${side}</div><div class="lb-main cn-doc"><h2>${esc(g.label)}</h2>
      <div class="lb-empty">This agenda item has not been read yet. Its ${g.tdocs} company TDocs are in the Documents tab. Topics, timeline, ideas and conflicts appear here once the TDocs and the Chair Notes are processed.</div></div></div>`;
    return agendaWire(body, "ag1", drawTopicsR1);
  }
  L.topic1 = t.id;
  const kindB = (k) => `<span class="dk dk-${esc(k)}">${esc(k)}</span>`;
  const people = (arr, cls) => arr.map((c) => `<span class="lb-co ${cls}" data-c1="${esc(c)}">${esc(c)}</span>`).join("");
  const mts = [...new Set([...t.decisions, ...t.talks].map((d) => d.meeting))].sort((a, b) => mtgNum(a) - mtgNum(b));
  const last = t.decisions.length ? t.decisions[t.decisions.length - 1].meeting : null;
  const start = [...mts, ...t.views.map((v) => v.meeting)].sort((a, b) => mtgNum(a) - mtgNum(b))[0];
  const ideasOf = (sc) => t.ideas.filter((i) => i.decisions.includes(sc)).map((i) => i.name);
  const line = (d) => { const first = t.decisions.find((z) => z.scene === d.scene) === d, ids = first ? ideasOf(d.scene) : [];     // ideas of a scene once, at its first decision
    return `<div class="lb-dec">${kindB(d.kind)} ${esc(d.say)}<div class="lb-refs">${r1Go(d)}${ids.length ? " · " + ids.map(esc).join(", ") : ""}</div></div>`; };
  const byCo = {};
  t.views.forEach((v) => (byCo[v.company] = byCo[v.company] || []).push(v));
  body.innerHTML = `${agendaBar(groups, ag)}<div class="lb-split">
    <div class="lb-side">${side}</div>
    <div class="lb-main cn-doc">
      <h2>${esc(t.name)}</h2>
      <div class="lb-lead">${esc(t.summary)}</div>
      <div class="lb-facts">6G work started at <b>${esc(r1m_(start))}</b> · ${last ? `latest decision at <b>${esc(r1m_(last))}</b>` : "no decision yet"} · ${t.decisions.length} decisions · ${t.ideas.length} ideas · agenda ${esc(t.agenda)}</div>

      <h3>6G timeline</h3>
      ${mts.map((m) => { const ds = t.decisions.filter((d) => d.meeting === m), tk = t.talks.filter((d) => d.meeting === m);
        return `<div class="lb-tl"><div class="lb-tlm">${esc(r1m_(m))}</div><div>${ds.map(line).join("")}
          ${tk.length ? `<div class="r1-talk">Discussed without agreement: ${tk.map((x) => r1Go(x)).join(" ")}</div>` : ""}</div></div>`; }).join("") || '<div class="lb-empty">Not discussed yet.</div>'}

      <h3>Ideas and where they went</h3>
      <table class="lb-tab"><tr><th>Idea</th><th>Status</th><th>Seen</th><th>Supporters</th><th>Against</th></tr>
      ${t.ideas.map((i) => `<tr><td><b>${esc(i.name)}</b><div class="lb-small">${esc(i.desc)}</div></td><td><span class="st st-${esc(i.status)}">${esc(i.status)}</span></td>
        <td class="nw">${i.first ? r1m_(i.first) + (i.last !== i.first ? " → " + r1m_(i.last) : "") : "–"}</td>
        <td>${i.supporters.length ? `<details><summary>${i.supporters.length}</summary>${people(i.supporters, "s-sup")}</details>` : "–"}</td>
        <td>${people(i.opponents, "s-opp") || "–"}</td></tr>`).join("")}</table>

      <h3>Conflicts</h3>
      ${t.conflicts.map((c) => `<div class="lb-conf"><b>${esc(r1m_(c.meeting))}</b> · ${esc(c.question)} ${c.scene ? r1Go(c, "See the discussion") : ""}
        <div class="lb-camps">${Object.entries(c.camps).map(([k, v]) => `<div><span class="lb-camp">${esc(k)}</span>${people(v, "")}</div>`).join("")}</div>
        <div class="lb-small">Outcome: ${esc(c.outcome)}</div></div>`).join("") || '<div class="lb-empty">No recorded conflict.</div>'}

      <h3>Where it stands now</h3>
      <div class="lb-dec">${esc(t.now) || "Not started."}</div>
      ${last ? `<div class="lb-small">Latest decisions (${esc(r1m_(last))}):</div>${t.decisions.filter((d) => d.meeting === last).map((d) => `<div class="lb-dec">${kindB(d.kind)} ${esc(d.say)}</div>`).join("")}` : ""}

      <h3>Open questions</h3>
      ${t.open.map((o) => `<div class="lb-dec">${o.meeting ? `<b>${esc(r1m_(o.meeting))}</b> · ` : ""}${esc(o.text)} ${o.scene ? r1Go(o, "Source") : ""}</div>`).join("") || '<div class="lb-empty">None recorded.</div>'}
      <div class="lb-note">Status per idea: agreed = part of an agreement · assumed = in a working assumption · studied = an agreement keeps it as an option or study point · discussed = in the feature lead discussion, no agreement ·
      dropped = a later decision left it out · proposed = only in TDocs. Supporters and opponents come from the TDocs read so far and from comments in the feature lead summaries (read by Claude, review pending).</div>

      <details class="lb-more"><summary>Who argued what in the discussion (${t.room.length})</summary>
      ${t.room.map((s) => r1Said(s, s.company)).join("") || '<div class="lb-empty">No remark recorded.</div>'}</details>
      <details class="lb-more"><summary>Company positions from their TDocs (${Object.keys(byCo).length} companies)</summary>
      ${Object.entries(byCo).map(([co, vs]) => `<details class="th"><summary>${esc(co)} <span>${vs.length}</span></summary>${vs.map((v) =>
        `<div class="th-e"><div class="th-eh"><span class="tc-m">${esc(r1m_(v.meeting))}</span> ${tdocA(v.tdoc)} <b>${esc(v.label)}</b></div><div class="th-t">${esc(v.thinking)}</div></div>`).join("")}</details>`).join("") || '<div class="lb-empty">No TDoc on this topic read in full yet.</div>'}</details>
    </div></div>`;
  body.querySelectorAll("[data-t1]").forEach((b) => { b.onclick = () => { const y = body.querySelector(".lb-side").scrollTop; L.topic1 = b.dataset.t1; drawTopicsR1(body); body.querySelector(".lb-side").scrollTop = y; }; });
  body.querySelectorAll(".lb-co[data-c1]").forEach((b) => { b.onclick = () => { L.company1 = b.dataset.c1; openLibrary("companies"); }; });
  agendaWire(body, "ag1", drawTopicsR1); r1Wire(body);
}
// RAN2 agenda groups: one per topic family; the item numbers changed between meetings, so the latest one is shown
function r2Agendas(A) {
  return A.topics.filter((t) => !t.parent).map((f) => { const seen = {};
    A.topics.filter((t) => t.id === f.id || t.parent === f.id).forEach((t) => t.timeline.forEach((m) => m.decisions.forEach((d) => {
      const a = (A.decisions[d.id] || {}).agenda; if (a) { seen[a] = seen[a] || { m: 0, n: 0 }; seen[a].n += 1; seen[a].m = Math.max(seen[a].m, mtgNum(m.meeting)); } })));
    const nums = Object.entries(seen).sort((a, b) => b[1].m - a[1].m || b[1].n - a[1].n).map((x) => x[0]);
    return { id: f.id, label: `${nums[0] || ""} ${f.name}`.trim(), note: nums.length > 1 ? `earlier ${nums.slice(1).join(", ")}` : "" }; });
}
function drawCompanies(body) {
  const A = ARCHIVE, L = state.lib;
  const names = Object.keys(A.companies).sort((a, b) => A.companies[b].n_tdocs - A.companies[a].n_tdocs || a.localeCompare(b));
  const name = A.companies[L.company] ? L.company : names[0]; L.company = name;
  const c = A.companies[name];
  const mOf = (t) => (A.cards[t] || {}).m || "";
  const all = Object.values(c.tdocs).flat().map(([t]) => t).sort((x, y) => mtgNum(mOf(x)) - mtgNum(mOf(y)) || x.localeCompare(y));
  const read = new Set(c.read_tdocs);
  const topicOrder = (k) => { const i = A.topics.findIndex((t) => t.id === k); return i < 0 ? 999 : i; };
  const groups = r2Agendas(A), ag = L.ag2 = L.ag2 || "all", inAg = (k) => ag === "all" || k.split(".")[0] === ag;
  const threads = Object.entries(c.threads).filter(([k]) => inAg(k)).sort((a, b) => topicOrder(a[0]) - topicOrder(b[0]) || a[1].name.localeCompare(b[1].name));
  const entry = (e) => `<div class="th-e"><div class="th-eh"><span class="tc-m">${short(e.meeting)}</span> ${tdocA(e.tdoc)} <b>${esc(e.label || "")}</b></div>
      <div class="th-t">${esc(e.thinking || "")}</div>
      ${(e.proposes || []).length ? `<div class="th-k">Proposes</div><ul>${e.proposes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${e.evidence ? `<div class="th-k">Evidence used</div><div class="th-s">${esc(e.evidence)}</div>` : ""}
      ${e.against ? `<div class="th-k">Argues against</div><div class="th-s">${esc(e.against)}</div>` : ""}
      ${e.change ? `<div class="th-k">Since the previous meeting</div><div class="th-s th-chg">${esc(e.change)}</div>` : ""}
      ${(e.refs || []).length ? `<div class="lb-small">In the TDoc: ${e.refs.map(esc).join(" · ")}</div>` : ""}</div>`;
  body.innerHTML = `${agendaBar(groups, ag)}<div class="lb-split">
    <div class="lb-side"><input id="co-q" placeholder="Find a company…" value="">
      <div id="co-list">${names.map((n) => `<button class="lb-ti${n === name ? " on" : ""}" data-go="companies|${esc(n)}">${esc(n)}<span>${A.companies[n].n_tdocs} TDocs${A.companies[n].read_tdocs.length ? ` · ${A.companies[n].read_tdocs.length} read` : ""}</span></button>`).join("")}</div></div>
    <div class="lb-main cn-doc">
      <h2>${esc(name)}</h2>
      <div class="lb-facts">${esc((c.types || "").replace(/_/g, " ").replace(/,/g, ", ")) || "type not recorded"} · ${c.n_tdocs} 6G mobility TDocs · ${read.size} read in full so far · cited in ${c.cited_in.length} decisions</div>

      ${strategyBlock(c.synthesis)}

      <h3>Its thinking, topic by topic <span class="lb-small">${ag === "all" ? "" : esc(groups.find((g) => g.id === ag).label) + " · "}click a topic to open it</span></h3>
      ${threads.length ? threads.map(([k, th]) => `<details class="th"><summary>${esc(th.name)}${k.startsWith("NEW:") ? ' <span class="th-new">topic not in the tree yet</span>' : ""}
          <span class="lb-small">${th.entries.length} entr${th.entries.length > 1 ? "ies" : "y"} · ${[...new Set(th.entries.map((e) => short(e.meeting)))].join(", ")}</span></summary>
          ${th.entries.map(entry).join("")}</details>`).join("")
        : '<div class="lb-empty">None of its TDocs has been read in full yet. Notes are added meeting by meeting.</div>'}

      <h3>Its TDocs, meeting by meeting</h3>
      ${all.map((t) => { const x = A.cards[t] || {}; return `<div class="th-doc"><span class="tc-m">${short(x.m)}</span> ${tdocA(t)} <b>${esc(x.title || "")}</b>
        ${read.has(t) ? `<div class="th-s">${esc(x.overview)}</div>` : '<span class="lb-small"> · not read yet</span>'}</div>`; }).join("")}
      <div class="lb-small">Notes are written by Claude from the full text of each TDoc (status: auto, review pending). Every entry names the TDoc section it comes from.</div>

      <details class="lb-more"><summary>What it said in the room (${c.positions.length})</summary>
      ${c.positions.map((p) => `<div class="lb-dec"><span class="lb-idea ${STANCE_CLS[p.stance] || ""}">${esc(p.stance)}</span> <b>${short(p.meeting)}</b> · ${esc(ideaLabel(p.idea))}: ${esc(p.text)}</div>`).join("") || '<div class="lb-empty">No recorded statement.</div>'}</details>
      <details class="lb-more"><summary>Conflicts it took part in (${c.conflicts.length})</summary>
      ${c.conflicts.map((x) => `<div class="lb-dec"><b>${short(x.meeting)}</b> · ${esc(x.question)} <span class="lb-camp">${esc(x.camp.replace(/_/g, " "))}</span></div>`).join("") || '<div class="lb-empty">None recorded.</div>'}</details>
      <details class="lb-more"><summary>Decisions that cite its TDocs (${c.cited_in.length})</summary>
      ${c.cited_in.map((d) => { const x = A.decisions[d]; return `<div class="lb-dec"><span class="dk dk-${x.kind}">${x.kind}</span> <b>${short(x.meeting)}</b> · ${esc(x.text)}</div>`; }).join("") || '<div class="lb-empty">None.</div>'}</details>
    </div></div>`;
  $("co-q").oninput = (e) => { const q = e.target.value.toLowerCase(); $("co-list").querySelectorAll(".lb-ti").forEach((b) => { b.style.display = b.textContent.toLowerCase().includes(q) ? "" : "none"; }); };
  agendaWire(body, "ag2", drawCompanies);
}

// ---------------- Documents door (this meeting)
function drawDocs(body) {
  const L = LIBRARY, all = Object.keys(L.meetings).filter((x) => L.meetings[x].wg === state.lib.wg).sort((a, b) => mtgNum(a) - mtgNum(b));
  if (!state.lib.mtg || !all.includes(state.lib.mtg)) state.lib.mtg = all.includes(SC.meeting) ? SC.meeting : all[all.length - 1];
  const MK = state.lib.mtg, M = L.meetings[MK];
  if (!M) { body.innerHTML = `<div class="lb-empty">No documents yet.</div>`; return; }
  if (!state.lib.byFor || state.lib.byFor !== MK) { state.lib.by = M.wg === "RAN1" ? "agenda" : state.lib.by || "company"; state.lib.byFor = MK; }
  const picker = [state.lib.wg].map((wg) => {
    const ms = all.filter((x) => L.meetings[x].wg === wg).sort((a, b) => mtgNum(a) - mtgNum(b));
    return ms.length ? `<div class="lb-wg"><b>${wg}</b>${ms.map((x) => `<button data-mtg="${esc(x)}" class="${x === MK ? "on" : ""}">${esc(x.replace(wg, ""))}${L.meetings[x].notes ? ` <span class="lb-nn" title="TDocs with Claude's full reading notes">${L.meetings[x].notes} read</span>` : ""}</button>`).join("")}</div>` : "";
  }).join("");
  const noteHtml = (n) => !n ? "" : `<div class="lb-note"><div class="lb-note-h">Reading note (full text read by Claude, review pending)</div>
      <div class="lb-note-o">${esc(n.overview)}</div>${n.topics.map((t) => `<details class="lb-note-t"><summary>${esc(t.label)}</summary>
      <div>${esc(t.thinking)}</div>${t.proposes.length ? `<ul>${t.proposes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${t.evidence ? `<div class="lb-small">Evidence: ${esc(t.evidence)}</div>` : ""}${t.change ? `<div class="lb-small">Change: ${esc(t.change)}</div>` : ""}</details>`).join("")}</div>`;
  const docHtml = (d) => `<details class="lb-doc"><summary>${tdocA(d.t)}
      <span class="lb-title">${esc(d.title)}${d.note ? ' <span class="lb-nn">read</span>' : ""}</span><span class="lb-src">${esc(d.source)}</span></summary>
      <div class="lb-meta">${esc(d.type || "")} · agenda ${esc(d.agenda || "")} · ${esc(d.status || "")} · ${d.props.length} proposals/observations · <a href="${d.url}" target="_blank" rel="noopener">3GPP FTP</a></div>
      ${noteHtml(d.note)}
      ${d.props.map((p) => `<div class="lb-p"><b>${esc(p.n)}</b> ${esc(p.text)}${p.ideas.length ? `<div class="lb-ideas">${p.ideas.map(([i, st]) =>
        `<span class="lb-idea ${STANCE_CLS[st]}" title="${st}">${st === "oppose" ? "against: " : st === "partial" ? "partly: " : ""}${esc(ideaLabel(i))}</span>`).join("")}</div>` : ""}</div>`).join("")}</details>`;
  body.innerHTML = `<div class="lb-pick">${picker}</div><div class="lb-bar"><span>${esc(MK)} · ${M.docs.length} TDocs${M.chair_notes ? ` · Chair Notes: <a href="${M.chair_notes.url}" target="_blank" rel="noopener">${esc(M.chair_notes.name)}</a>` : ""} · Group by</span>
      ${["company", "agenda", "all"].map((b) => `<button data-by="${b}" class="${state.lib.by === b ? "on" : ""}">${{ company: "Company", agenda: "Agenda item", all: "No grouping" }[b]}</button>`).join("")}
      <input id="lb-q" placeholder="Search: company, TDoc, word…" value="${esc(state.lib.q)}"></div>
    <div class="lb-small" style="padding:0 20px">${M.wg === "RAN1" ? "Proposals and observations are extracted automatically from each TDoc. 'read' = Claude has read the full text and written a reading note." : M.read ? "Coloured tags = the idea each proposal supports (green) or opposes (red): read by Claude, review pending." : "Proposals of this meeting are not yet linked to ideas."}</div>
    <div id="lb-list" class="cn-doc"></div>`;
  const render = () => {
    const q = state.lib.q.toLowerCase();
    const docs = M.docs.filter((d) => !q || JSON.stringify(d).toLowerCase().includes(q));
    const key = { company: (d) => d.source || "?", agenda: (d) => d.agenda || "?", all: () => "All documents" }[state.lib.by];
    const groups = {};
    docs.forEach((d) => (key(d).split(/,\s*/).slice(0, state.lib.by === "company" ? 9 : 1)).forEach((k) => (groups[k] = groups[k] || []).push(d)));
    const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length || a.localeCompare(b));
    $("lb-list").innerHTML = names.map((k) => `<div class="lb-g"><div class="lb-gh">${esc(k)} <span>${groups[k].length}</span></div>${groups[k].map(docHtml).join("")}</div>`).join("")
      || `<div class="lb-empty">Nothing matches "${esc(state.lib.q)}".</div>`;
  };
  body.querySelectorAll("[data-mtg]").forEach((b) => { b.onclick = () => { state.lib.mtg = b.dataset.mtg; drawDocs(body); }; });
  body.querySelectorAll("[data-by]").forEach((b) => { b.onclick = () => { state.lib.by = b.dataset.by; body.querySelectorAll("[data-by]").forEach((x) => x.classList.toggle("on", x === b)); render(); }; });
  $("lb-q").oninput = (e) => { state.lib.q = e.target.value; render(); };
  render();
}
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 3200); }

// ------------------------------------------------------------------ HUD
const svg = (inner) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const SPEAKER = '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/>';
const ICON = {
  pause: svg('<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3.4"/>'),
  play: svg('<path d="M8 5.2v13.6L19 12z" fill="currentColor"/>'),
  soundOff: svg(SPEAKER + '<path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  full: svg('<path d="M4.5 9V4.5H9M15 4.5h4.500V9M19.500 15v4.500H15M9 19.500H4.500V15"/>'),
  small: svg('<path d="M9 4.500V9H4.500M19.500 9H15V4.500M15 19.500V15h4.500M4.500 15H9v4.500"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  down: svg('<path d="M12 4.500v10M7.500 10.500l4.500 4.500 4.500-4.500M5 19.500h14"/>'),
  soundOn: svg(SPEAKER + '<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.3a8 8 0 0 1 0 11.4"/>'),
};
function setIcon(id, icon, label) { const b = $(id); b.innerHTML = ICON[icon]; b.title = label; b.setAttribute("aria-label", label); }
function syncButtons() {
  setIcon("btn-pause", state.paused ? "play" : "pause", state.paused ? "Resume" : "Pause");
  $("btn-speed").textContent = state.speed + "×";
  setIcon("btn-sound", state.sound ? "soundOn" : "soundOff", state.sound ? "Turn sound off" : "Turn sound on");
}
function hud() {
  $("mtg").textContent = WG === "RAN2" ? `Meeting ${SC.meeting.replace("RAN2", "")}` : `${WG} meeting ${SC.meeting.replace(WG, "")}`;
  $("city").textContent = `${SC.city} · ${SC.dates}`;
  $("agenda").textContent = `${SC.agenda} ${SC.topic}`;
  $("btn-pause").onclick = () => { state.paused = !state.paused; if (state.paused && currentAudio) currentAudio.pause(); syncButtons(); };
  $("btn-speed").onclick = () => { state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 0.5 : 1; syncButtons(); updateProgress(); };
  $("btn-sound").onclick = () => { state.sound = !state.sound; if (!state.sound && currentAudio) currentAudio.pause(); syncButtons(); };
  $("btn-transcript").onclick = () => openTranscript();
  $("btn-library").onclick = () => openLibrary();
  $("btn-names").onclick = () => { state.showNames = !state.showNames; $("btn-names").classList.toggle("on", state.showNames); };
  $("btn-view").onclick = () => flyTo(...VIEWS.overview);
  window.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea")) return;
    if (e.key === "q" || e.key === "Q") orbitBy(Math.PI / 8);
    if (e.key === "e" || e.key === "E") orbitBy(-Math.PI / 8);
  });
  $("lesson-close").onclick = () => { $("lesson").classList.add("hidden"); $("lesson-video").pause(); state.paused = false; syncButtons(); };
  $("nav-btn").onclick = () => ($("nav-menu").classList.contains("hidden") ? openNav() : $("nav-menu").classList.add("hidden"));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { $("nav-menu").classList.add("hidden"); state.pinned = null; hideCard(); ["docpanel", "transcript", "chairnotes", "library"].forEach((id) => $(id).classList.add("hidden")); } });
  setScene(0); updateProgress(); setFollow(true); syncButtons();
}

hud();
setScreen(`${SC.meeting} · ${SC.agenda}`, SC.topic);
agendaScreen.userData = {};
mainScreen.plane.userData.click = openChairNotes;            // the big screen behind the chair opens the Chair Notes
frame();
if (START_SCENE > 0) state.sceneStart = START_SCENE;
director();
