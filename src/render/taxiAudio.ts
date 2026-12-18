/** Motor de taxi procedural (Web Audio). */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let osc: OscillatorNode | null = null;
let osc2: OscillatorNode | null = null;
let noiseGain: GainNode | null = null;
let ready = false;

function noiseBuf(ac: AudioContext): AudioBuffer {
  const n = ac.sampleRate * 1.5;
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = last * 0.92 + (Math.random() * 2 - 1) * 0.08;
    d[i] = last;
  }
  return buf;
}

export function unlockTaxiAudio(): void {
  if (ready && ctx?.state === "running") return;
  const ac = ctx ?? new AudioContext();
  ctx = ac;
  void ac.resume();
  if (master) {
    ready = ac.state === "running";
    return;
  }
  master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);

  osc = ac.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.value = 48;
  const oscG = ac.createGain();
  oscG.gain.value = 0.12;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  osc.connect(oscG);
  oscG.connect(lp);
  lp.connect(master);

  osc2 = ac.createOscillator();
  osc2.type = "square";
  osc2.frequency.value = 24;
  const osc2G = ac.createGain();
  osc2G.gain.value = 0.04;
  osc2.connect(osc2G);
  osc2G.connect(lp);

  const src = ac.createBufferSource();
  src.buffer = noiseBuf(ac);
  src.loop = true;
  noiseGain = ac.createGain();
  noiseGain.gain.value = 0.05;
  const nLp = ac.createBiquadFilter();
  nLp.type = "bandpass";
  nLp.frequency.value = 180;
  nLp.Q.value = 0.6;
  src.connect(nLp);
  nLp.connect(noiseGain);
  noiseGain.connect(master);

  osc.start();
  osc2.start();
  src.start();
  ready = true;
}

/** rpmNorm 0..1, on = motor encendido. */
export function tickTaxiAudio(on: boolean, rpmNorm: number, throttle: number): void {
  if (!master || !ctx || !osc || !osc2 || !noiseGain) return;
  if (ctx.state === "suspended") void ctx.resume();
  const t = ctx.currentTime;
  if (!on) {
    master.gain.setTargetAtTime(0, t, 0.08);
    return;
  }
  const rpm = Math.max(0.08, Math.min(1, rpmNorm));
  const thr = Math.max(0, throttle);
  osc.frequency.setTargetAtTime(42 + rpm * 220 + thr * 40, t, 0.06);
  osc2.frequency.setTargetAtTime(21 + rpm * 110, t, 0.08);
  noiseGain.gain.setTargetAtTime(0.03 + rpm * 0.07 + thr * 0.04, t, 0.08);
  master.gain.setTargetAtTime(0.1 + rpm * 0.22 + thr * 0.08, t, 0.07);
}

export function stopTaxiAudio(): void {
  if (!master || !ctx) return;
  master.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
}
