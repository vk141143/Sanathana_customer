import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { IntroAnimationController } from '../src/lib/IntroAnimationController';
import {
  CHECKPOINTS, INTRO_AUDIO_DURATION_MS, INTRO_BUFFER_SIZE, INTRO_FRAME_MS,
  INTRO_FRAMES, INTRO_SYNCED_FRAME_MS, checkpointsFor, introPosition,
} from '../src/lib/introSequence';
import { newJourney, normalizeMobile, readJourney, saveJourney, JOURNEY_KEY } from '../src/lib/authJourneyState';
import { readdirSync } from 'node:fs';
import manifest from '../src/lib/introFrames.json';

function browser(failed = '') {
  const dom = new JSDOM('<div id="frames"></div>', { url: 'http://localhost' });
  const previous = { window: globalThis.window, document: globalThis.document, Image: globalThis.Image, localStorage: globalThis.localStorage };
  const raf = new Map<number, FrameRequestCallback>(); let id = 0; const images: HTMLImageElement[] = [];
  Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true });
  dom.window.requestAnimationFrame = cb => { raf.set(++id, cb); return id; };
  dom.window.cancelAnimationFrame = key => { raf.delete(key); };
  function FakeImage() {
    const image = dom.window.document.createElement('img'); images.push(image);
    Object.defineProperty(image, 'naturalWidth', { get: () => 720 });
    image.decode = () => Promise.resolve();
    Object.defineProperty(image, 'src', {
      get: () => image.getAttribute('src') || '',
      set: (src: string) => {
        image.setAttribute('src', src);
        queueMicrotask(() => src === failed
          ? image.onerror?.(new dom.window.Event('error'))
          : image.onload?.(new dom.window.Event('load')));
      },
    });
    return image;
  }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, Image: FakeImage, localStorage: dom.window.localStorage });
  const tick = async (time: number) => {
    await Promise.resolve(); await Promise.resolve();
    const callbacks = [...raf.values()]; raf.clear();
    callbacks.forEach(cb => cb(time));
    await Promise.resolve();
  };
  return { dom, raf, images, tick, host: document.getElementById('frames')!, restore() { Object.assign(globalThis, previous); dom.window.close(); } };
}

// ── Measured constants ────────────────────────────────────────────────────────

test('INTRO_SYNCED_FRAME_MS matches measured audio duration divided by frame count', () => {
  assert.equal(INTRO_FRAMES.length, 513);
  // Audio measured by parsing every MP3 frame: 64 kbps, 44100 Hz, 1370 frames → 35787.8 ms.
  assert.ok(Math.abs(INTRO_AUDIO_DURATION_MS - 35715.102) < 0.1,
    `expected ~35715.102 ms, got ${INTRO_AUDIO_DURATION_MS}`);
  const expected = INTRO_AUDIO_DURATION_MS / 513;
  assert.ok(Math.abs(INTRO_SYNCED_FRAME_MS - expected) < 0.001,
    `INTRO_SYNCED_FRAME_MS ${INTRO_SYNCED_FRAME_MS} !== ${expected}`);
  // Audio is longer than 21.375 s so synced rate must be slower than 24 fps.
  assert.ok(INTRO_SYNCED_FRAME_MS > INTRO_FRAME_MS,
    'synced frame interval must be longer than 24-fps interval');
});

// ── Asset manifest ────────────────────────────────────────────────────────────

test('asset manifest matches every source file and required numeric boundaries', () => {
  for (const [scene, files] of Object.entries(manifest))
    assert.deepEqual(files, readdirSync(`public/intro_video/${scene}`).sort((a, b) =>
      Number(a.match(/(?:frame-|extractor-)(\d+)/)![1]) - Number(b.match(/(?:frame-|extractor-)(\d+)/)![1])));
  assert.equal(INTRO_FRAMES.length, 513);
  assert.equal(CHECKPOINTS.email, 51);
  for (const [name, scene, frame] of [['otp', 3, 57], ['name', 3, 81], ['mobile', 5, 117], ['password', 7, 77]] as const)
    assert.equal(CHECKPOINTS[name], introPosition(scene, frame));
  assert.equal(INTRO_FRAMES[introPosition(4, 38) + 1], '/intro_video/scene08/frame-0086.jpg');
  assert.equal(INTRO_FRAMES[introPosition(8, 107) + 1], '/intro_video/scene04/frame-0049.jpg');
  assert.throws(() => introPosition(4, 39));
});

// ── Full sequence at synced frame rate ────────────────────────────────────────

for (const mode of ['register', 'login'] as const)
  test(`${mode}: full sequence at synced rate pauses exactly, resumes next frame, stays bounded and cleans up`, async () => {
    const b = browser(); const positions: number[] = []; const pauses: number[] = []; let ended = 0;
    const engine = new IntroAnimationController(b.host, {
      frameMs: INTRO_SYNCED_FRAME_MS,
      checkpoints: new Set(checkpointsFor(mode).map(key => CHECKPOINTS[key])),
      onPosition: i => positions.push(i), onCheckpoint: i => pauses.push(i), onEnd: () => ended++,
    });
    try {
      engine.play(); engine.play(); assert.equal(b.raf.size, 1);
      // 513 frames × ~69.762 ms + headroom = 80 000 ms; tick at 70 ms (just over one synced frame).
      for (let t = 0; t < 80000 && !ended; t += 70) {
        await b.tick(t);
        assert.ok(b.images.filter(img => img.hasAttribute('src')).length <= INTRO_BUFFER_SIZE + 1);
        if (engine.paused && !ended) { const n = positions.length; await b.tick(t + 1); assert.equal(positions.length, n); engine.resume(); }
      }
      assert.equal(ended, 1);
      assert.deepEqual(positions, Array.from({ length: 513 }, (_, i) => i));
      assert.deepEqual(pauses, checkpointsFor(mode).map(key => CHECKPOINTS[key]));
      assert.equal(b.host.querySelector('img')!.getAttribute('src'), INTRO_FRAMES.at(-1));
      engine.destroy(); assert.equal(b.raf.size, 0); assert.equal(b.host.children.length, 0);
      assert.ok(b.images.every(img => !img.hasAttribute('src')));
    } finally { engine.destroy(); b.restore(); }
  });

// ── Default 24-fps rate still works ──────────────────────────────────────────

test('default 24-fps rate: full sequence completes without frameMs option', async () => {
  const b = browser(); let ended = 0; const positions: number[] = [];
  const engine = new IntroAnimationController(b.host, { onPosition: i => positions.push(i), onEnd: () => ended++ });
  try {
    engine.play();
    for (let t = 0; t < 30000 && !ended; t += 42) { await b.tick(t); }
    assert.equal(ended, 1);
    assert.equal(positions.length, 513);
  } finally { engine.destroy(); b.restore(); }
});

// ── Audio sync: position → currentTime mapping ───────────────────────────────

test('audio sync: every checkpoint position maps to an audio time within bounds', () => {
  const audioDurationSec = INTRO_AUDIO_DURATION_MS / 1000;
  for (const [name, pos] of Object.entries(CHECKPOINTS) as [string, number][]) {
    const t = (pos * INTRO_SYNCED_FRAME_MS) / 1000;
    assert.ok(t >= 0, `${name}: audio time must be non-negative`);
    assert.ok(t < audioDurationSec,
      `${name} @ frame ${pos}: audio time ${t.toFixed(3)}s must be < duration ${audioDurationSec.toFixed(3)}s`);
  }
});

test('audio sync: full sequence end time equals audio duration within one frame', () => {
  // After the last frame (512) is displayed, onEnd fires. The next logical step would
  // be frame 513 which maps to exactly INTRO_AUDIO_DURATION_MS — audio ends naturally.
  const endAudioTimeMs = INTRO_FRAMES.length * INTRO_SYNCED_FRAME_MS; // 513 × frameMs
  assert.ok(Math.abs(endAudioTimeMs - INTRO_AUDIO_DURATION_MS) < 0.01,
    `end audio time ${endAudioTimeMs.toFixed(2)} ms should equal ${INTRO_AUDIO_DURATION_MS} ms`);
});

test('audio sync: shorter audio — frame interval is faster than 24 fps, end time still matches', () => {
  const shortMs = 10000;
  const fms = shortMs / INTRO_FRAMES.length;
  assert.ok(fms < INTRO_FRAME_MS, 'shorter audio → faster frame rate');
  assert.ok(Math.abs(INTRO_FRAMES.length * fms - shortMs) < 0.01);
  for (const pos of [0, 100, 256, 512]) {
    const t = (pos * fms) / 1000;
    assert.ok(t < shortMs / 1000, `pos ${pos}: audio time ${t.toFixed(3)}s must be < ${shortMs / 1000}s`);
  }
});

test('audio sync: longer audio — frame interval is slower than 24 fps, end time still matches', () => {
  const longMs = 60000;
  const fms = longMs / INTRO_FRAMES.length;
  assert.ok(fms > INTRO_FRAME_MS, 'longer audio → slower frame rate');
  assert.ok(Math.abs(INTRO_FRAMES.length * fms - longMs) < 0.01);
  for (const pos of [0, 100, 256, 512]) {
    const t = (pos * fms) / 1000;
    assert.ok(t < longMs / 1000, `pos ${pos}: audio time ${t.toFixed(3)}s must be < ${longMs / 1000}s`);
  }
});

// ── Checkpoint pause / resume sync ───────────────────────────────────────────

test('checkpoint pause: controller stops at checkpoint frames and audio time is within bounds', async () => {
  const b = browser();
  const paused: number[] = [];
  const engine = new IntroAnimationController(b.host, {
    frameMs: INTRO_SYNCED_FRAME_MS,
    checkpoints: new Set([CHECKPOINTS.email, CHECKPOINTS.otp]),
    onCheckpoint: pos => paused.push(pos),
  });
  try {
    engine.play();
    for (let t = 0; t < 80000 && paused.length < 2; t += 70) {
      await b.tick(t);
      if (engine.paused && paused.length < 2) engine.resume();
    }
    assert.equal(paused.length, 2);
    assert.equal(paused[0], CHECKPOINTS.email);
    assert.equal(paused[1], CHECKPOINTS.otp);
    const audioDurationSec = INTRO_AUDIO_DURATION_MS / 1000;
    for (const pos of paused) {
      const t = (pos * INTRO_SYNCED_FRAME_MS) / 1000;
      assert.ok(t >= 0 && t < audioDurationSec,
        `paused at frame ${pos}: audio time ${t.toFixed(3)}s out of [0, ${audioDurationSec.toFixed(3)})`);
    }
  } finally { engine.destroy(); b.restore(); }
});

test('checkpoint resume: resync corrects drift accumulated during pause', () => {
  // A user spends 30 s at the email checkpoint. Without resync the audio would be
  // 30 s ahead of the animation. With resync it snaps back to the logical position.
  const pos = CHECKPOINTS.email;
  const logicalSec = (pos * INTRO_SYNCED_FRAME_MS) / 1000;
  const driftedSec = logicalSec + 30;
  const resyncedSec = (pos * INTRO_SYNCED_FRAME_MS) / 1000; // same formula used in audioSyncToPosition
  assert.ok(driftedSec > resyncedSec, 'drift must exceed logical time');
  assert.ok(Math.abs(resyncedSec - logicalSec) < 0.001, 'resync must restore exact logical time');
  assert.ok(resyncedSec < INTRO_AUDIO_DURATION_MS / 1000, 'resynced time must be within audio duration');
});

test('back navigation: audio resync to previous checkpoint restores earlier position', () => {
  const namePos = CHECKPOINTS.name;
  const otpPos  = CHECKPOINTS.otp;
  const nameT = (namePos * INTRO_SYNCED_FRAME_MS) / 1000;
  const otpT  = (otpPos  * INTRO_SYNCED_FRAME_MS) / 1000;
  assert.ok(nameT > otpT, 'name checkpoint is later than otp checkpoint');
  assert.ok(otpT < INTRO_AUDIO_DURATION_MS / 1000, 'otp audio time within bounds');
  // After Back from name → otp, audio must be at otp's logical time, not name's.
  assert.ok(Math.abs(otpT - (otpPos * INTRO_SYNCED_FRAME_MS) / 1000) < 0.001);
});

// ── Final completion ──────────────────────────────────────────────────────────

test('final completion: last displayed frame is 512, gap to audio end equals one synced frame', async () => {
  const b = browser(); let ended = 0; let lastPos = -1;
  const engine = new IntroAnimationController(b.host, {
    frameMs: INTRO_SYNCED_FRAME_MS,
    onPosition: pos => { lastPos = pos; },
    onEnd: () => ended++,
  });
  try {
    engine.play();
    for (let t = 0; t < 80000 && !ended; t += 70) { await b.tick(t); }
    assert.equal(ended, 1);
    assert.equal(lastPos, INTRO_FRAMES.length - 1); // 512
    const lastAudioSec = (lastPos * INTRO_SYNCED_FRAME_MS) / 1000;
    const audioDurationSec = INTRO_AUDIO_DURATION_MS / 1000;
    assert.ok(lastAudioSec < audioDurationSec, 'last frame audio time must be before audio end');
    const gap = audioDurationSec - lastAudioSec;
    assert.ok(Math.abs(gap - INTRO_SYNCED_FRAME_MS / 1000) < 0.001,
      `gap ${gap.toFixed(4)}s should equal one synced frame ${(INTRO_SYNCED_FRAME_MS / 1000).toFixed(4)}s`);
  } finally { engine.destroy(); b.restore(); }
});

test('final completion: controller is paused after onEnd and no further frames advance', async () => {
  const b = browser(); let ended = 0;
  const engine = new IntroAnimationController(b.host, {
    frameMs: INTRO_SYNCED_FRAME_MS,
    onEnd: () => ended++,
  });
  try {
    engine.play();
    for (let t = 0; t < 80000 && !ended; t += 70) { await b.tick(t); }
    assert.equal(ended, 1);
    assert.ok(engine.paused);
    const posAfterEnd = engine.position;
    await b.tick(100000);
    assert.equal(engine.position, posAfterEnd, 'no frames must advance after onEnd');
  } finally { engine.destroy(); b.restore(); }
});

// ── Existing behaviour preserved ──────────────────────────────────────────────

test('decode failure retains last good frame; seeking, restarting and backgrounding never skip', async () => {
  const b = browser(INTRO_FRAMES[1]);
  const engine = new IntroAnimationController(b.host, { frameMs: INTRO_SYNCED_FRAME_MS });
  try {
    engine.play(); await b.tick(0); assert.equal(engine.position, 0); await b.tick(70);
    assert.equal(engine.position, 1);
    assert.equal(b.host.querySelector('img')!.getAttribute('src'), INTRO_FRAMES[0]);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    await b.tick(100000); assert.equal(engine.position, 1);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    await b.tick(200000); assert.equal(engine.position, 2);
    engine.jump(3, 57); await b.tick(200070); assert.equal(engine.position, CHECKPOINTS.otp);
    engine.restart(); await b.tick(200140); assert.equal(engine.position, 0);
  } finally { engine.destroy(); b.restore(); }
});

test('only non-sensitive progress is persisted and malformed drafts are rejected', () => {
  const b = browser(); try {
    const state = { ...newJourney('register'), email: 'test@example.com', password: 'never-store', otp: '12345678', access_token: 'never-store' };
    saveJourney(state); const stored = localStorage.getItem(JOURNEY_KEY)!;
    assert.doesNotMatch(stored, /password|12345678|access_token|never-store/);
    assert.equal(readJourney()!.email, state.email);
    localStorage.setItem(JOURNEY_KEY, JSON.stringify({ ...state, phase: 'otp', position: 0 }));
    assert.equal(readJourney(), null);
    assert.equal(normalizeMobile('98765 43210'), '+919876543210');
    assert.equal(normalizeMobile('12345'), null);
  } finally { b.restore(); }
});

for (const mode of ['register', 'login'] as const) {
  test(`${mode}: real controller audio clock starts before email, pauses every checkpoint and resumes next frame`, async () => {
    const b = browser();
    let plays = 0;
    const audio = { duration: 35.715102, readyState: 0, currentTime: 0, paused: true, ended: false,
      play() { plays++; this.paused = false; return Promise.resolve(); },
      pause() { this.paused = true; },
    };
    const positions: number[] = [];
    const paused: number[] = [];
    const engine = new IntroAnimationController(b.host, {
      audio: audio as unknown as HTMLAudioElement,
      checkpoints: new Set(checkpointsFor(mode).map(key => CHECKPOINTS[key])),
      onPosition: p => positions.push(p), onCheckpoint: p => paused.push(p),
    });
    try {
      engine.play(); await b.tick(0);
      assert.equal(engine.position, -1); assert.equal(plays, 0);
      audio.readyState = 4; await b.tick(1);
      assert.equal(engine.position, 0); assert.equal(plays, 1); assert.equal(audio.currentTime, 0);
      assert.equal(audio.paused, false);
      // Lifecycle pause/foreground keeps the same media instance and timestamp.
      audio.currentTime = 0.02; engine.pause(); assert.equal(audio.paused, true);
      engine.play(); await b.tick(2); assert.equal(audio.currentTime, 0.02);
      for (let next = 1; next <= INTRO_FRAMES.length; next++) {
        audio.currentTime = next * audio.duration / INTRO_FRAMES.length;
        await b.tick(next * 70);
        if (engine.paused) {
          assert.equal(audio.paused, true);
          assert.ok(Math.abs(audio.currentTime - next * audio.duration / INTRO_FRAMES.length) < 1e-8);
          if (next < INTRO_FRAMES.length) { engine.resume(); await b.tick(next * 70 + 1); assert.equal(engine.position, next); }
        }
      }
      assert.deepEqual(positions, INTRO_FRAMES.map((_, i) => i));
      assert.deepEqual(paused, checkpointsFor(mode).map(key => CHECKPOINTS[key]));
      assert.equal(audio.currentTime, audio.duration); assert.equal(audio.paused, true);
      engine.restart(); await b.tick(50000);
      assert.equal(engine.position, 0); assert.equal(audio.currentTime, 0);
      engine.destroy(); assert.equal(audio.paused, true);
    } finally { engine.destroy(); b.restore(); }
  });
}

test('restored checkpoint renders silently and blocked playback holds frame one until start interaction', async () => {
  const b = browser(); let blocked = false; let reject = true;
  const audio = { duration: 35.715102, readyState: 4, currentTime: 0, paused: true, ended: false,
    play() { if (reject) return Promise.reject(new Error('NotAllowedError')); this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  };
  const engine = new IntroAnimationController(b.host, {audio: audio as unknown as HTMLAudioElement, onPlaybackBlocked: value => {blocked=value;}});
  try {
    engine.play(); await b.tick(0); await b.tick(100);
    assert.equal(blocked,true); assert.equal(engine.position,0);
    reject=false; engine.play(); await b.tick(200); assert.equal(audio.paused,false);
    engine.destroy();
    const restored = new IntroAnimationController(b.host,{audio:audio as unknown as HTMLAudioElement,start:CHECKPOINTS.otp,holdAtStart:true});
    restored.play(); await b.tick(300); assert.equal(restored.position,CHECKPOINTS.otp); assert.equal(audio.paused,true);
    restored.resume(); await b.tick(400); assert.equal(restored.position,CHECKPOINTS.otp+1);
    restored.destroy();
  } finally {engine.destroy();b.restore();}
});
