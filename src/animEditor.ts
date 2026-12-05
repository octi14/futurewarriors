/** Editor de clips (mismo flujo que threeprueba/animEditor). */
import bakedAnims from "./data/fw-anims.json";

export const BONES: [string, string][] = [
  ["Hips", "Cadera"],
  ["Abdomen", "Abdomen"],
  ["Torso", "Torso"],
  ["Neck", "Cuello"],
  ["ShoulderR", "Hombro D"],
  ["UpperArmR", "Brazo D"],
  ["LowerArmR", "Codo D"],
  ["PalmR", "Mano D"],
  ["ShoulderL", "Hombro I"],
  ["UpperArmL", "Brazo I"],
  ["LowerArmL", "Codo I"],
  ["PalmL", "Mano I"],
  ["UpperLegR", "Muslo D"],
  ["LowerLegR", "Pierna D"],
  ["FootR", "Pie D"],
  ["UpperLegL", "Muslo I"],
  ["LowerLegL", "Pierna I"],
  ["FootL", "Pie I"],
];

export const POSES: [string, string][] = [
  ["idle", "Idle"],
  ["walk", "Caminar"],
  ["run", "Correr"],
  ["jump", "Salto"],
  ["punch", "Piña"],
  ["slash", "Espadazo"],
  ["twohand", "2 manos"],
];

export type PoseMap = Record<string, [number, number, number]>;
export type AnimKey = { u: number; pose: PoseMap };
export type AnimClip = { speed: number; swing: number; ease: "smooth" | "lerp"; keys: AnimKey[] };

const STORE = "fw.anims";

function emptyPose(): PoseMap {
  const p: PoseMap = {};
  for (const [id] of BONES) p[id] = [0, 0, 0];
  return p;
}

function defaultClip(): AnimClip {
  return {
    speed: 1,
    swing: 1,
    ease: "smooth",
    keys: [
      { u: 0, pose: emptyPose() },
      { u: 0.45, pose: emptyPose() },
      { u: 0.99, pose: emptyPose() },
    ],
  };
}

function defaultClips(): Record<string, AnimClip> {
  const o: Record<string, AnimClip> = {};
  for (const [id] of POSES) o[id] = defaultClip();
  return o;
}

function poseEmpty(p: PoseMap | undefined): boolean {
  if (!p) return true;
  return BONES.every(([id]) => {
    const r = p[id];
    return !r || r.every((v) => Math.abs(v) < 0.015);
  });
}

function clipEmpty(c: AnimClip | undefined): boolean {
  return !c?.keys?.length || c.keys.every((k) => poseEmpty(k.pose));
}

export function pickSavedClip(
  swinging: boolean,
  moving: boolean,
  running: boolean,
  airborne: boolean,
  lastAnim: string,
  stance: string,
): string | null {
  const all = getAnimClips();
  const ok = (n: string) => !clipEmpty(all[n]);
  if (swinging) {
    if (lastAnim === "punch" && ok("punch")) return "punch";
    if ((lastAnim === "twohand" || stance === "twohand") && ok("twohand")) return "twohand";
    if (ok("slash")) return "slash";
    if (ok("twohand")) return "twohand";
    return null;
  }
  if (airborne) return ok("jump") ? "jump" : null;
  if (moving && running) return ok("run") ? "run" : ok("walk") ? "walk" : null;
  if (moving) return ok("walk") ? "walk" : null;
  return ok("idle") ? "idle" : null;
}

function sampleUs(id: string): number[] {
  if (id === "walk" || id === "run") return [0, 0.2, 0.4, 0.6, 0.8, 0.99];
  if (id === "idle") return [0, 0.5, 0.99];
  return [0, 0.22, 0.45, 0.7, 0.99];
}

function mergeSaved(base: Record<string, AnimClip>, saved: Record<string, AnimClip> | null): void {
  if (!saved) return;
  for (const k of Object.keys(base)) {
    if (saved[k]?.keys?.length && !clipEmpty(saved[k])) base[k] = saved[k]!;
  }
}

function loadAll(): Record<string, AnimClip> {
  const base = defaultClips();
  mergeSaved(base, bakedAnims as unknown as Record<string, AnimClip>);
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) mergeSaved(base, JSON.parse(raw) as unknown as Record<string, AnimClip>);
  } catch {
    /* ignore */
  }
  return base;
}

let liveClips = loadAll();

export function getAnimClips(): Record<string, AnimClip> {
  return liveClips;
}

export function commitAnimClips(next: Record<string, AnimClip>): void {
  liveClips = next;
}

export { clipEmpty };

function wrapPi(a: number): number {
  const t = Math.PI * 2;
  return ((((a + Math.PI) % t) + t) % t) - Math.PI;
}

function mixPose(a: PoseMap, b: PoseMap, t: number, swing: number): PoseMap {
  const out: PoseMap = {};
  for (const [id] of BONES) {
    const pa = a[id] || [0, 0, 0];
    const pb = b[id] || [0, 0, 0];
    out[id] = [
      wrapPi(pa[0] + wrapPi(pb[0] - pa[0]) * t) * swing,
      wrapPi(pa[1] + wrapPi(pb[1] - pa[1]) * t) * swing,
      wrapPi(pa[2] + wrapPi(pb[2] - pa[2]) * t) * swing,
    ];
  }
  return out;
}

export function evalClip(clip: AnimClip, time: number, once = false): PoseMap {
  if (!clip?.keys?.length) return emptyPose();
  const keys = [...clip.keys].sort((x, y) => x.u - y.u);
  const speed = clip.speed || 1;
  let u = time * speed;
  if (once) u = Math.min(Math.max(u, 0), 0.99999);
  else {
    u = u % 1;
    if (u < 0) u += 1;
  }
  const swing = clip.swing ?? 1;
  if (once) {
    if (u <= keys[0]!.u) return mixPose(keys[0]!.pose, keys[0]!.pose, 0, swing);
    const last = keys[keys.length - 1]!;
    if (u >= last.u) return mixPose(last.pose, last.pose, 0, swing);
  }
  let i = keys.length - 1;
  for (let k = 0; k < keys.length; k++) {
    if (keys[k]!.u > u) {
      i = k - 1;
      break;
    }
  }
  const a = keys[i < 0 ? (once ? 0 : keys.length - 1) : i]!;
  const b = keys[once ? Math.min(i + 1, keys.length - 1) : (i + 1) % keys.length]!;
  let ua = a.u;
  let ub = b.u;
  let t: number;
  if (!once && ub <= ua) {
    const span = 1 - ua + ub;
    const x = u >= ua ? u - ua : 1 - ua + u;
    t = span < 1e-6 ? 0 : x / span;
  } else t = ub <= ua ? 1 : (u - ua) / (ub - ua);
  if (clip.ease === "smooth") t = t * t * (3 - 2 * t);
  return mixPose(a.pose, b.pose, t, swing);
}

export function poseToOverlay(pose: PoseMap): Record<string, { x: number; y: number; z: number }> {
  const o: Record<string, { x: number; y: number; z: number }> = {};
  for (const [id] of BONES) {
    const r = pose[id] || [0, 0, 0];
    o[id] = { x: r[0], y: r[1], z: r[2] };
  }
  return o;
}

export type EditorTick = {
  clip: string;
  u: number;
  playing: boolean;
  overlay: Record<string, { x: number; y: number; z: number }>;
};

export type AnimEditorHandle = {
  open: boolean;
  tick: (dt: number) => EditorTick | null;
  setOpen: (on: boolean) => void;
  setArmed: (weapon: boolean, twohand?: boolean) => void;
  seedFrom: (sampler: (clip: string, u: number) => PoseMap) => void;
};

export function mountAnimEditor(opts?: {
  onMode?: (mode: "punch" | "slash" | "twohand") => void;
}): AnimEditorHandle {
  let open = false;
  let clips = loadAll();
  let poseName = "slash";
  let armed = false;
  let twohandArmed = false;
  let poseT = 0;
  let playing = true;
  let frame = 0;
  let bone = "UpperArmR";
  let sampler: ((clip: string, u: number) => PoseMap) | null = null;
  const root = document.createElement("div");
  root.id = "anim-editor";
  root.innerHTML = `
    <style>
      #anim-editor { display:none; position:fixed; inset:0; z-index:20; pointer-events:none; font-family:"Segoe UI",system-ui,sans-serif; color:#e6edf3; }
      #anim-editor.on { display:flex; flex-direction:column; }
      #ae-top, #ae-panel { pointer-events:auto; background:#0d1117ee; }
      #ae-top { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 12px; border-bottom:1px solid #30363d; }
      #ae-top h1 { margin:0; font-size:16px; }
      #ae-top button, #ae-top select, #ae-panel button, #ae-panel select { background:#21262d; color:#e6edf3; border:1px solid #30363d; border-radius:6px; padding:6px 10px; font-size:13px; }
      #ae-body { flex:1; display:flex; flex-direction:column; min-height:0; pointer-events:none; }
      @media (min-width:800px) { #ae-body { flex-direction:row; } }
      #ae-view { flex:1; pointer-events:none; }
      #ae-panel { width:100%; max-height:48vh; overflow:auto; padding:10px 12px 24px; border-top:1px solid #30363d; }
      @media (min-width:800px) { #ae-panel { width:min(380px,44vw); max-height:none; border-top:none; border-left:1px solid #30363d; margin-left:auto; } }
      #ae-panel h2 { font-size:11px; letter-spacing:.12em; text-transform:uppercase; opacity:.55; margin:12px 0 8px; }
      #ae-panel .row { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px; }
      #ae-panel label { display:flex; flex-direction:column; gap:4px; flex:1; min-width:88px; font-size:12px; }
      #ae-panel input[type=range] { width:100%; }
      #ae-panel input[type=number] { width:100%; box-sizing:border-box; background:#21262d; color:#e6edf3; border:1px solid #30363d; border-radius:6px; padding:6px 8px; font-size:16px; }
      #ae-bones { display:flex; flex-wrap:wrap; gap:6px; }
      #ae-bones button { border-radius:14px; padding:5px 10px; font-size:12px; }
      #ae-bones button.on { background:#1f6feb; border-color:#1f6feb; }
      #ae-tl { position:relative; height:36px; background:#21262d; border:1px solid #30363d; border-radius:8px; margin:6px 0 12px; }
      #ae-tl i#ae-head { position:absolute; top:0; bottom:0; width:2px; background:#58a6ff; pointer-events:none; }
      #ae-tl .ae-k { position:absolute; top:6px; width:12px; height:24px; margin-left:-6px; padding:0; border:0; border-radius:3px; background:#8b949e; cursor:pointer; }
      #ae-tl .ae-k.on { background:#3fb950; }
    </style>
    <div id="ae-top">
      <h1>Animaciones</h1>
      <select id="ae-pose"></select>
      <button type="button" id="ae-save">Guardar</button>
      <button type="button" id="ae-reset">Reset clip</button>
      <button type="button" id="ae-close">Cerrar (F3)</button>
      <span id="ae-status" style="font-size:12px;opacity:.7"></span>
    </div>
    <div id="ae-body">
      <div id="ae-view"></div>
      <div id="ae-panel">
        <div class="row">
          <label>Play<select id="ae-play"><option value="1">Loop</option><option value="0">Pausar / editar</option></select></label>
          <label>Curva<select id="ae-ease"><option value="smooth">Suave</option><option value="lerp">Lineal</option></select></label>
        </div>
        <div class="row">
          <label>Swing<input id="ae-swing" type="range" min="0.2" max="2.2" step="0.05" value="1" /></label>
          <label>Velocidad<input id="ae-spd" type="range" min="0.15" max="2.5" step="0.05" value="1" /></label>
        </div>
        <h2>Línea de tiempo <span id="ae-fi"></span></h2>
        <div id="ae-tl"></div>
        <div class="row">
          <label>Tiempo foto <span id="ae-kun">0</span><input id="ae-ku" type="range" min="0" max="0.99" step="0.01" /></label>
        </div>
        <div class="row">
          <button type="button" id="ae-add">+ Foto</button>
          <button type="button" id="ae-dup">Duplicar</button>
          <button type="button" id="ae-del">− Foto</button>
        </div>
        <h2>Hueso</h2>
        <div id="ae-bones"></div>
        <div class="row">
          <label>Rot X<input id="ae-rxn" type="number" min="-3.14" max="3.14" step="0.001" /><input id="ae-rx" type="range" min="-3.14" max="3.14" step="0.005" /></label>
          <label>Rot Y<input id="ae-ryn" type="number" min="-3.14" max="3.14" step="0.001" /><input id="ae-ry" type="range" min="-3.14" max="3.14" step="0.005" /></label>
          <label>Rot Z<input id="ae-rzn" type="number" min="-3.14" max="3.14" step="0.001" /><input id="ae-rz" type="range" min="-3.14" max="3.14" step="0.005" /></label>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const cur = () => {
    if (!clips[poseName]) clips[poseName] = defaultClip();
    return clips[poseName]!;
  };
  const setSt = (t: string) => {
    const el = root.querySelector("#ae-status");
    if (el) el.textContent = t;
  };
  const persist = () => {
    localStorage.setItem(STORE, JSON.stringify(clips));
    commitAnimClips(clips);
    void fetch("/__fw-anims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clips) });
    setSt(`Guardado ${poseName}`);
  };

  const ps = root.querySelector("#ae-pose")!;
  for (const [v, lab] of POSES) ps.appendChild(Object.assign(document.createElement("option"), { value: v, textContent: lab }));
  const bones = root.querySelector("#ae-bones")!;
  for (const [id, lab] of BONES) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.bone = id;
    b.textContent = lab;
    b.addEventListener("click", () => {
      bone = id;
      for (const x of bones.querySelectorAll("button")) x.classList.toggle("on", (x as HTMLElement).dataset.bone === bone);
      syncUi();
    });
    bones.appendChild(b);
  }
  bones.querySelector(`[data-bone="${bone}"]`)?.classList.add("on");

  function drawTl() {
    const bar = root.querySelector("#ae-tl")!;
    const c = cur();
    const uPlay = playing ? (((poseT * (c.speed || 1)) % 1) + 1) % 1 : (c.keys[frame]?.u ?? 0);
    bar.innerHTML = `<i id="ae-head" style="left:${(uPlay * 100).toFixed(2)}%"></i>`;
    c.keys.forEach((k, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ae-k" + (i === frame && !playing ? " on" : "");
      b.style.left = `${(k.u * 100).toFixed(2)}%`;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        playing = false;
        frame = i;
        syncUi();
      });
      bar.appendChild(b);
    });
  }

  function syncUi() {
    const c = cur();
    frame = Math.min(frame, Math.max(0, c.keys.length - 1));
    (root.querySelector("#ae-pose") as HTMLSelectElement).value = poseName;
    (root.querySelector("#ae-play") as HTMLSelectElement).value = playing ? "1" : "0";
    (root.querySelector("#ae-swing") as HTMLInputElement).value = String(c.swing ?? 1);
    (root.querySelector("#ae-spd") as HTMLInputElement).value = String(c.speed ?? 1);
    (root.querySelector("#ae-ease") as HTMLSelectElement).value = c.ease === "lerp" ? "lerp" : "smooth";
    const key = c.keys[frame];
    const rot = key?.pose?.[bone] || [0, 0, 0];
    (root.querySelector("#ae-rx") as HTMLInputElement).value = String(rot[0]);
    (root.querySelector("#ae-ry") as HTMLInputElement).value = String(rot[1]);
    (root.querySelector("#ae-rz") as HTMLInputElement).value = String(rot[2]);
    (root.querySelector("#ae-rxn") as HTMLInputElement).value = (+rot[0]).toFixed(3);
    (root.querySelector("#ae-ryn") as HTMLInputElement).value = (+rot[1]).toFixed(3);
    (root.querySelector("#ae-rzn") as HTMLInputElement).value = (+rot[2]).toFixed(3);
    (root.querySelector("#ae-ku") as HTMLInputElement).value = String(key?.u ?? 0);
    root.querySelector("#ae-kun")!.textContent = (key?.u ?? 0).toFixed(2);
    root.querySelector("#ae-fi")!.textContent = `${frame + 1}/${c.keys.length}`;
    drawTl();
  }

  function writeBone() {
    const key = cur().keys[frame];
    if (!key?.pose) return;
    const x = +(root.querySelector("#ae-rx") as HTMLInputElement).value;
    const y = +(root.querySelector("#ae-ry") as HTMLInputElement).value;
    const z = +(root.querySelector("#ae-rz") as HTMLInputElement).value;
    key.pose[bone] = [x, y, z];
    (root.querySelector("#ae-rxn") as HTMLInputElement).value = x.toFixed(3);
    (root.querySelector("#ae-ryn") as HTMLInputElement).value = y.toFixed(3);
    (root.querySelector("#ae-rzn") as HTMLInputElement).value = z.toFixed(3);
  }

  function emitMode(): void {
    const m = poseName === "punch" ? "punch" : poseName === "twohand" ? "twohand" : "slash";
    opts?.onMode?.(m);
  }

  function applyArmedGate(): void {
    if (armed && poseName === "punch") {
      poseName = twohandArmed ? "twohand" : "slash";
      poseT = 0;
      frame = 0;
      emitMode();
    }
    const punchOpt = [...ps.querySelectorAll("option")].find((o) => o.value === "punch");
    if (punchOpt) punchOpt.disabled = armed;
  }

  ps.addEventListener("change", () => {
    poseName = (ps as HTMLSelectElement).value;
    if (armed && poseName === "punch") poseName = twohandArmed ? "twohand" : "slash";
    poseT = 0;
    frame = 0;
    emitMode();
    syncUi();
  });
  root.querySelector("#ae-play")!.addEventListener("change", (e) => {
    playing = (e.target as HTMLSelectElement).value === "1";
    syncUi();
  });
  root.querySelector("#ae-swing")!.addEventListener("input", (e) => {
    cur().swing = +(e.target as HTMLInputElement).value;
  });
  root.querySelector("#ae-spd")!.addEventListener("input", (e) => {
    cur().speed = +(e.target as HTMLInputElement).value;
  });
  root.querySelector("#ae-ease")!.addEventListener("change", (e) => {
    cur().ease = (e.target as HTMLSelectElement).value === "lerp" ? "lerp" : "smooth";
  });
  root.querySelector("#ae-ku")!.addEventListener("input", (e) => {
    playing = false;
    const key = cur().keys[frame];
    if (key) key.u = +(e.target as HTMLInputElement).value;
    cur().keys.sort((a, b) => a.u - b.u);
    frame = cur().keys.indexOf(key!);
    syncUi();
  });
  for (const id of ["ae-rx", "ae-ry", "ae-rz"]) {
    root.querySelector("#" + id)!.addEventListener("input", () => {
      playing = false;
      writeBone();
      drawTl();
    });
  }
  const clampN = (el: HTMLInputElement, lo: number, hi: number) => {
    const v = Math.max(lo, Math.min(hi, +el.value || 0));
    el.value = String(v);
    return v;
  };
  for (const [n, r] of [
    ["ae-rxn", "ae-rx"],
    ["ae-ryn", "ae-ry"],
    ["ae-rzn", "ae-rz"],
  ] as const) {
    root.querySelector("#" + n)!.addEventListener("change", (e) => {
      playing = false;
      (root.querySelector("#" + r) as HTMLInputElement).value = String(clampN(e.target as HTMLInputElement, -3.14, 3.14));
      writeBone();
    });
  }
  root.querySelector("#ae-tl")!.addEventListener("click", (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const u = Math.min(0.99, Math.max(0, ((e as MouseEvent).clientX - r.left) / r.width));
    playing = false;
    const c = cur();
    let best = 0;
    let d = 9;
    c.keys.forEach((k, i) => {
      const x = Math.abs(k.u - u);
      if (x < d) {
        d = x;
        best = i;
      }
    });
    frame = best;
    syncUi();
  });
  root.querySelector("#ae-add")!.addEventListener("click", () => {
    const c = cur();
    const src = c.keys[frame]?.pose || emptyPose();
    const u = Math.min(0.99, (c.keys[c.keys.length - 1]?.u ?? 0) + 0.2);
    c.keys.push({ u, pose: JSON.parse(JSON.stringify(src)) as PoseMap });
    c.keys.sort((a, b) => a.u - b.u);
    frame = c.keys.length - 1;
    playing = false;
    syncUi();
  });
  root.querySelector("#ae-dup")!.addEventListener("click", () => {
    const c = cur();
    const src = c.keys[frame];
    if (!src) return;
    c.keys.push({ u: Math.min(0.99, src.u + 0.08), pose: JSON.parse(JSON.stringify(src.pose)) as PoseMap });
    c.keys.sort((a, b) => a.u - b.u);
    playing = false;
    syncUi();
  });
  root.querySelector("#ae-del")!.addEventListener("click", () => {
    const c = cur();
    if (c.keys.length < 2) return;
    c.keys.splice(frame, 1);
    frame = Math.max(0, frame - 1);
    syncUi();
  });
  function fillFromSample(id: string): AnimClip {
    if (!sampler) return defaultClip();
    return {
      speed: 1,
      swing: 1,
      ease: "smooth",
      keys: sampleUs(id).map((u) => ({ u, pose: sampler!(id, u) })),
    };
  }

  root.querySelector("#ae-reset")!.addEventListener("click", () => {
    clips[poseName] = fillFromSample(poseName);
    frame = 0;
    syncUi();
    setSt(`${poseName} a default`);
  });
  root.querySelector("#ae-save")!.addEventListener("click", persist);
  const setOpen = (on: boolean) => {
    open = on;
    root.classList.toggle("on", on);
    if (on) {
      playing = true;
      poseT = 0;
      applyArmedGate();
      syncUi();
    }
  };
  root.querySelector("#ae-close")!.addEventListener("click", () => setOpen(false));
  window.addEventListener("keydown", (e) => {
    if (e.code === "F3") {
      e.preventDefault();
      setOpen(!open);
    }
    if (!open) return;
    if (e.code === "Space" && (e.target as HTMLElement).tagName !== "INPUT") {
      e.preventDefault();
      playing = !playing;
      syncUi();
    }
  });
  syncUi();

  return {
    get open() {
      return open;
    },
    setOpen,
    setArmed(weapon: boolean, twohand = false) {
      armed = weapon;
      twohandArmed = twohand;
      applyArmedGate();
      if (open) syncUi();
    },
    seedFrom(fn) {
      sampler = fn;
      for (const [id] of POSES) {
        if (clipEmpty(clips[id])) clips[id] = fillFromSample(id);
      }
      if (open) syncUi();
    },
    tick(dt: number) {
      if (!open) return null;
      const c = cur();
      if (playing) {
        poseT += dt;
        drawTl();
        const u = (((poseT * (c.speed || 1)) % 1) + 1) % 1;
        return { clip: poseName, u, playing: true, overlay: poseToOverlay(evalClip(c, poseT)) };
      }
      const u = c.keys[frame]?.u ?? 0;
      return { clip: poseName, u, playing: false, overlay: poseToOverlay(c.keys[frame]?.pose || emptyPose()) };
    },
  };
}
