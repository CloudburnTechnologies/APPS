import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/**
 * Connection globe.
 *  - 98% transparent glass shell (opacity 0.02) with a faint graticule and rim glow
 *  - Claude at the core; every connected app is a logo node on the shell;
 *    every account entered for that app orbits it as a small satellite
 *  - Arcs from the core to each node carry pulses whose rate = activity
 *  - "4D": the time slider replays 14 days of activity (pulse rate, arc brightness)
 *  - Free motion: drag to spin (inertia), right-drag/shift-drag to move, wheel to zoom,
 *    slow autonomous tumble when idle
 */

// Same status colors as styles.css (jade / amber / rose / plum-grey).
const HEALTH = { connected: 0x7ed3a8, not_configured: 0xe8bc6a, error: 0xf08a93, planned: 0x7c7388 };
const CHAMPAGNE = 0xd9c29a, IRIS = 0xa99bff;
const R = 5;

export function createGlobe(canvas, { onSelect } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
  camera.position.set(0, 2.5, 15.5);

  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.06, enablePan: true, screenSpacePanning: true, minDistance: 7, maxDistance: 30, autoRotate: true, autoRotateSpeed: 0.35 });
  let idleTimer; controls.addEventListener("start", () => { controls.autoRotate = false; clearTimeout(idleTimer); });
  controls.addEventListener("end", () => { idleTimer = setTimeout(() => (controls.autoRotate = true), 6000); });

  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const key = new THREE.PointLight(0xffe6c0, 40, 60); key.position.set(8, 10, 12); scene.add(key);

  const world = new THREE.Group(); scene.add(world);

  // --- glass shell: 98% transparent ---
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), new THREE.MeshPhysicalMaterial({
    color: 0xe8dcc8, transparent: true, opacity: 0.02, roughness: 0.1, transmission: 0.9, thickness: 0.4, depthWrite: false, side: THREE.DoubleSide,
  }));
  world.add(shell);

  // rim glow (fresnel)
  const rim = new THREE.Mesh(new THREE.SphereGeometry(R * 1.015, 64, 48), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Color(IRIS) } },
    vertexShader: "varying vec3 n; varying vec3 v; void main(){ n=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); v=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }",
    fragmentShader: "uniform vec3 c; varying vec3 n; varying vec3 v; void main(){ float f=pow(1.-abs(dot(n,v)),3.); gl_FragColor=vec4(c,f*0.35); }",
  }));
  world.add(rim);

  // graticule
  const g = [];
  for (let lat = -75; lat <= 75; lat += 15) for (let lon = 0; lon < 360; lon += 3) g.push(sph(lat, lon), sph(lat, lon + 3));
  for (let lon = 0; lon < 360; lon += 20) for (let lat = -90; lat < 90; lat += 3) g.push(sph(lat, lon), sph(lat + 3, lon));
  world.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(g), new THREE.LineBasicMaterial({ color: CHAMPAGNE, transparent: true, opacity: 0.09 })));

  // starfield
  const stars = new THREE.BufferGeometry();
  stars.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: 1500 }, () => (Math.random() - 0.5) * 160), 3));
  scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ size: 0.05, color: 0xd8cbe0, transparent: true, opacity: 0.5 })));

  const nodes = new Map(); // id -> { group, sprite, arc, pulses, ring, data, sats }
  const pickables = [];
  let activity = {}; let day = null; // null = live
  let logos = {};

  function sph(lat, lon, r = R) {
    const p = THREE.MathUtils.degToRad(90 - lat), t = THREE.MathUtils.degToRad(lon);
    return new THREE.Vector3(r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t));
  }

  function badgeTexture(svc) {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const x = c.getContext("2d");
    const draw = (img) => {
      x.clearRect(0, 0, 256, 256);
      x.beginPath(); x.arc(128, 110, 84, 0, Math.PI * 2); x.fillStyle = img ? "#ffffff" : svc.color; x.fill();
      x.lineWidth = 8; x.strokeStyle = "#" + (HEALTH[svc.health] ?? 0x888888).toString(16).padStart(6, "0"); x.stroke();
      if (img) { x.save(); x.beginPath(); x.arc(128, 110, 70, 0, Math.PI * 2); x.clip(); x.drawImage(img, 58, 40, 140, 140); x.restore(); }
      else { x.fillStyle = "#fff"; x.font = "600 64px \"Geist Mono Variable\", ui-monospace, monospace"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(svc.mark ?? svc.name.slice(0, 2), 128, 112); }
      x.fillStyle = "#efe9e4"; x.font = "500 28px \"Geist Variable\", system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillText(svc.name.split(" /")[0], 128, 236);
      tex.needsUpdate = true;
    };
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    draw(null);
    // Official logo if the admin dropped one into web/logos/
    if (logos[svc.id]) { const img = new Image(); img.onload = () => draw(img); img.src = logos[svc.id]; }
    return tex;
  }

  function fib(i, n) { const y = 1 - (i + 0.5) * (2 / n); const r = Math.sqrt(1 - y * y); const t = i * Math.PI * (3 - Math.sqrt(5)); return new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r).multiplyScalar(R * 1.04); }

  function build(services) {
    for (const n of nodes.values()) world.remove(n.group), world.remove(n.arc), n.pulses.forEach(p => world.remove(p));
    nodes.clear(); pickables.length = 0;
    const satellites = services.filter(s => s.id !== "claude");
    const core = services.find(s => s.id === "claude");

    if (core) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture(core), depthWrite: false }));
      sp.scale.set(2.2, 2.2, 1); sp.userData.id = "claude";
      const group = new THREE.Group(); group.add(sp);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.75, 32, 32), new THREE.MeshBasicMaterial({ color: CHAMPAGNE, transparent: true, opacity: 0.22 }));
      group.add(glow); world.add(group); pickables.push(sp);
      nodes.set("claude", { group, sprite: sp, arc: new THREE.Object3D(), pulses: [], data: core, sats: [] });
    }

    satellites.forEach((s, i) => {
      const pos = fib(i, satellites.length);
      const group = new THREE.Group(); group.position.copy(pos);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture(s), depthWrite: false, transparent: true, opacity: s.health === "planned" ? 0.55 : 1 }));
      sp.scale.set(1.35, 1.35, 1); sp.userData.id = s.id; group.add(sp); pickables.push(sp);

      // accounts as orbiting satellites
      const sats = (s.accounts ?? []).map((a, k) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(s.color) }));
        m.userData = { phase: (k / Math.max(1, s.accounts.length)) * Math.PI * 2, label: a };
        group.add(m); return m;
      });
      world.add(group);

      // curved arc core -> node
      const mid = pos.clone().multiplyScalar(0.5).add(new THREE.Vector3().randomDirection().multiplyScalar(1.4));
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(), mid, pos);
      const color = HEALTH[s.health] ?? 0x888888;
      const arcMat = s.health === "planned"
        ? new THREE.LineDashedMaterial({ color, transparent: true, opacity: 0.35, dashSize: 0.18, gapSize: 0.14 })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 });
      // stop the arc at the badge edges so lines don't cross the logos
      const pts = curve.getPoints(64).filter((_, k) => k >= 8 && k <= 56);
      const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
      if (s.health === "planned") arc.computeLineDistances();
      world.add(arc);

      const pulses = s.health === "planned" ? [] : Array.from({ length: 3 }, (_, k) => {
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff3dc, transparent: true }));
        p.userData = { t: k / 3, curve }; world.add(p); return p;
      });
      nodes.set(s.id, { group, sprite: sp, arc, pulses, data: s, sats });
    });
  }

  function rate(id) {
    const a = activity[id]; if (!a) return 0.15;
    const v = day == null ? a.slice(-3).reduce((x, y) => x + y, 0) / 3 : a[Math.min(day, a.length - 1)] ?? 0;
    return 0.12 + Math.min(1.5, v * 0.25);
  }

  // picking
  const ray = new THREE.Raycaster(); const mouse = new THREE.Vector2(); let down;
  canvas.addEventListener("pointerdown", e => (down = [e.clientX, e.clientY]));
  canvas.addEventListener("pointerup", e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(pickables)[0];
    onSelect?.(hit ? nodes.get(hit.object.userData.id)?.data : null);
  });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  const clock = new THREE.Clock();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    if (!reduced) {
      world.rotation.x = Math.sin(t * 0.07) * 0.12; // gentle free-motion tumble
      world.position.y = Math.sin(t * 0.4) * 0.08;
    }
    for (const [id, n] of nodes) {
      const r = rate(id);
      n.pulses.forEach(p => { p.userData.t = (p.userData.t + dt * r) % 1; p.position.copy(p.userData.curve.getPoint(0.12 + p.userData.t * 0.76)); p.material.opacity = 0.35 + 0.65 * Math.sin(p.userData.t * Math.PI); });
      if (n.arc.material) n.arc.material.opacity = n.data.health === "planned" ? 0.3 : 0.25 + Math.min(0.6, r * 0.4);
      n.sats.forEach(m => { const a = m.userData.phase + t * 0.8; m.position.set(Math.cos(a) * 0.95, Math.sin(a * 0.7) * 0.25, Math.sin(a) * 0.95); });
      if (id === "claude") n.group.children[1].scale.setScalar(1 + Math.sin(t * 2) * 0.08);
    }
    controls.update();
    renderer.render(scene, camera);
  });

  return {
    update(services, act, logoMap = {}) { logos = logoMap; activity = Object.fromEntries((act ?? []).map(a => [a.id, a.perDay])); build(services); },
    setDay(d) { day = d; },
  };
}
