let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
let ready = false;

function noiseBuffer(ac: AudioContext): AudioBuffer {
  const n = ac.sampleRate * 2;
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = last * 0.86 + (Math.random() * 2 - 1) * 0.14;
    d[i] = last;
  }
  return buf;
}

export function unlockWaterAudio(): void {
  if (ready) return;
  const ac = ctx ?? new AudioContext();
  ctx = ac;
  void ac.resume();
  if (gain) {
    ready = ac.state === "running";
    return;
  }
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  src.loop = true;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 920;
  lp.Q.value = 0.7;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 480;
  bp.Q.value = 0.55;
  const g = ac.createGain();
  g.gain.value = 0;
  src.connect(lp);
  lp.connect(bp);
  bp.connect(g);
  g.connect(ac.destination);
  src.start();
  gain = g;
  ready = true;
}

export function tickWaterAudio(proximity: number): void {
  if (!gain || !ctx) return;
  if (ctx.state === "suspended") void ctx.resume();
  const v = proximity <= 0.02 ? 0 : proximity * proximity * 0.28;
  gain.gain.setTargetAtTime(v, ctx.currentTime, 0.12);
}
