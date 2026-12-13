// Sound for the review video: a key stroke for every typed letter and a soft click for every pointer click.
// Key strokes are four single strokes cut from PPCode Recorder's own "ppcode" key sound; the click is made here.
import { readFileSync, writeFileSync } from "node:fs";

const SR = 48000;
const readWav = (path: string) => { // 16-bit stereo 48 kHz, as written by ffmpeg
  const b = readFileSync(path); let p = 12;
  while (b.toString("latin1", p, p + 4) !== "data") p += 8 + b.readUInt32LE(p + 4);
  const n = b.readUInt32LE(p + 4) / 4; const a = new Float32Array(n * 2);
  for (let i = 0; i < n * 2; i++) a[i] = b.readInt16LE(p + 8 + i * 2) / 32768;
  return a;
};
const tick = (hz: number, ms: number, gain: number) => { // one short damped tick
  const n = Math.round(SR * ms / 1000) * 6; const a = new Float32Array(n * 2); let seed = 7;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff; const noise = seed / 0x3fffffff - 1;
    const env = Math.exp(-i / (SR * ms / 1000)) * Math.min(1, i / 24);
    const v = gain * env * (0.75 * Math.sin(2 * Math.PI * hz * i / SR) + 0.25 * noise);
    a[i * 2] = v; a[i * 2 + 1] = v;
  }
  return a;
};

/** events: [kind, seconds from the first frame]; kind "k" = key, "c" = click */
export function mixSound(events: [string, number][], seconds: number, out: string) {
  const keys = [1, 2, 3, 4].map((i) => readWav(`scripts/review/sfx/key${i}.wav`));
  const down = tick(2100, 5, 0.16), up = tick(2700, 4, 0.09);
  const mix = new Float32Array(Math.ceil(seconds * SR) * 2);
  const add = (a: Float32Array, at: number, g = 1) => { const o = Math.round(at * SR) * 2; for (let i = 0; i < a.length && o + i < mix.length; i++) if (o + i >= 0) mix[o + i] += a[i] * g; };
  let k = 0;
  for (const [kind, t] of events) {
    if (kind === "k") { add(keys[(k * 7 + (k >> 2)) % 4], t - 0.004, 0.5 + 0.08 * ((k * 5) % 4)); k++; }
    else { add(down, t); add(up, t + 0.085); }
  }
  const pcm = Buffer.alloc(44 + mix.length * 2);
  pcm.write("RIFF", 0); pcm.writeUInt32LE(36 + mix.length * 2, 4); pcm.write("WAVEfmt ", 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write("data", 36); pcm.writeUInt32LE(mix.length * 2, 40);
  for (let i = 0; i < mix.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[i])) * 32767), 44 + i * 2);
  writeFileSync(out, pcm);
}
