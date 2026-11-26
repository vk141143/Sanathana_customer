import { readFileSync } from 'fs';
const buf = readFileSync('public/intro_video/b8711a52-8a99-4946-b87e-b23063bb520e.mp3');
console.log('File size:', buf.length, 'bytes');

// Skip ID3v2 tag if present
let pos = 0;
if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
  const sz = ((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14) | ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F);
  pos = 10 + sz;
  console.log('ID3v2 tag found, audio data starts at byte', pos);
}

// MPEG1 Layer3 bitrate table (kbps index 1-14)
const BR_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
// MPEG1 sample rates
const SR_V1 = [44100, 48000, 32000];

let frameCount = 0;
let totalDurationSec = 0;
let firstFrameLogged = false;

while (pos < buf.length - 3) {
  // Sync word: 0xFF followed by 0xE? (top 3 bits of next byte set)
  if (buf[pos] === 0xFF && (buf[pos + 1] & 0xE0) === 0xE0) {
    const b1 = buf[pos + 1];
    const b2 = buf[pos + 2];
    const version    = (b1 >> 3) & 3;  // 3 = MPEG1
    const layer      = (b1 >> 1) & 3;  // 1 = Layer III
    const bitrateIdx = (b2 >> 4) & 0xF;
    const srIdx      = (b2 >> 2) & 3;
    const padding    = (b2 >> 1) & 1;

    if (version === 3 && layer === 1 && bitrateIdx > 0 && bitrateIdx < 15 && srIdx < 3) {
      const bitrate    = BR_V1_L3[bitrateIdx] * 1000; // bits/sec
      const sampleRate = SR_V1[srIdx];                 // Hz
      // MPEG1 L3: 1152 samples/frame
      const frameBytes = Math.floor(144 * bitrate / sampleRate) + padding;

      if (!firstFrameLogged) {
        console.log(`First MP3 frame at byte ${pos}: ${bitrate/1000} kbps, ${sampleRate} Hz, ${frameBytes} bytes/frame`);
        firstFrameLogged = true;
      }

      totalDurationSec += 1152 / sampleRate;
      frameCount++;
      pos += frameBytes;
      continue;
    }
  }
  pos++;
}

const animFrames = 513;
const animFps    = 24;
const animDurSec = animFrames / animFps;

console.log('');
console.log('=== MEASUREMENT RESULTS ===');
console.log(`MP3 frames parsed:        ${frameCount}`);
console.log(`Audio duration:           ${totalDurationSec.toFixed(4)} s  (${(totalDurationSec * 1000).toFixed(1)} ms)`);
console.log(`Animation frames:         ${animFrames} @ ${animFps} fps`);
console.log(`Animation duration:       ${animDurSec.toFixed(4)} s  (${(animDurSec * 1000).toFixed(1)} ms)`);
console.log(`Difference (audio-anim):  ${(totalDurationSec - animDurSec).toFixed(4)} s`);
console.log(`Required frame interval to match audio: ${(totalDurationSec * 1000 / animFrames).toFixed(4)} ms/frame`);

// Xing counts exclude the metadata frame; the encoder tag carries gapless trimming.
const xing = buf.indexOf(Buffer.from('Xing'));
const encoder = buf.indexOf(Buffer.from('Lavc'));
if (xing >= 0 && encoder >= 0) {
  const frames = buf.readUInt32BE(xing + 8);
  const trimming = buf.readUIntBE(encoder + 21, 3);
  const delay = trimming >>> 12, padding = trimming & 4095;
  const duration = (frames * 1152 - delay - padding) / 44100;
  console.log({ frames, delay, padding, gaplessSeconds: duration, frameMs: duration * 1000 / animFrames });
}
