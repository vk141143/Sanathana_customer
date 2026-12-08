export const SPLASH_FRAMES = Array.from({ length: 17 }, (_, index) => `/splash_screen/frame_${String(index + 1).padStart(3, '0')}.jpg`);
export const SPLASH_LOGO = '/splash_screen/lotuswithoutbg.png';
export const SPLASH_GIF = '/splash_screen/Blue Lotus Blooming Animation (1).gif';
export const SPLASH_DURATION = 5000;
export const CHARIOT_FRAME_MS = 2200 / SPLASH_FRAMES.length;
const LAST_FRAME = SPLASH_FRAMES.length - 1;
export const BLOOM_START = 1330;
export const BLOOM_DURATION = 2970;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const ease = (value: number) => 1 - (1 - clamp(value)) ** 3;

// Remove only the GIF loop extension in memory. Pixel data, disposal, transparency,
// and all nine original 330ms frame delays stay untouched; source files are unchanged.
export function singlePlayGif(bytes: Uint8Array): Blob {
  const marker = [0x21, 0xff, 0x0b, ...Array.from('NETSCAPE2.0', char => char.charCodeAt(0))];
  for (let i = 0; i < bytes.length - 19; i++) {
    if (marker.every((byte, offset) => bytes[i + offset] === byte) && bytes[i + 14] === 3 && bytes[i + 18] === 0) {
      return new Blob([bytes.slice(0, i), bytes.slice(i + 19)], { type: 'image/gif' });
    }
  }
  throw new Error(`Unexpected GIF loop metadata: ${SPLASH_GIF}`);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.decode().then(() => resolve(image), () => reject(new Error(`Cannot decode ${src}`)));
    image.onerror = () => reject(new Error(`Cannot load ${src}`));
    image.src = src;
  });
}
// Share pending loads across Strict Mode's setup/cleanup cycle, then release decoded frames.
let pendingAssets: Promise<{ frames: HTMLImageElement[]; gif: Blob }> | undefined;
function preload() {
  if (!pendingAssets) {
    const promise = Promise.all([
      Promise.all(SPLASH_FRAMES.map(loadImage)), loadImage(SPLASH_LOGO),
      fetch(SPLASH_GIF).then(async response => {
        if (!response.ok) throw new Error(`Cannot load ${SPLASH_GIF} (${response.status})`);
        const gif = singlePlayGif(new Uint8Array(await response.arrayBuffer()));
        const url = URL.createObjectURL(gif);
        try { await loadImage(url); } finally { URL.revokeObjectURL(url); }
        return gif;
      }),
    ]).then(([frames, , gif]) => ({ frames, gif }));
    pendingAssets = promise;
    void promise.finally(() => { if (pendingAssets === promise) pendingAssets = undefined; }).catch(() => {});
  }
  return pendingAssets;
}

export function splashState(ms: number) {
  return {
    frame: Math.min(LAST_FRAME, Math.floor(Math.max(0, ms) / CHARIOT_FRAME_MS)),
    hv: ease((ms - 9 * CHARIOT_FRAME_MS) / 200),
    spread: ease((ms - 1400) / 1500),
    inserted: ease((ms - 1650) / 1250),
    bloom: ease((ms - BLOOM_START) / 200),
    staticLogo: ease((ms - 4300) / 350),
    buttons: ease((ms - 4300) / 700),
  };
}

export function startSplash(root: HTMLElement, completed: { current: boolean }, reportError: (message: string) => void) {
  let disposed = false;
  let raf = 0;
  let loadTimer = 0;
  let playbackUrl = '';
  let assets: Awaited<ReturnType<typeof preload>> | undefined;
  let started: number | undefined;
  const canvas = root.querySelector('canvas')!;
  const context = canvas.getContext('2d');
  const bloom = root.querySelector<HTMLImageElement>('.splash-bloom')!;
  const logo = root.querySelector<HTMLElement>('.splash-static')!;
  const letters = Array.from(root.querySelectorAll<HTMLElement>('[data-letter]'));
  const actions = root.querySelector<HTMLElement>('.splash-actions')!;
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(root.clientWidth * ratio);
    canvas.height = Math.round(root.clientHeight * ratio);
  };
  resize();
  function draw(image: HTMLImageElement, alpha = 1) {
    if (!context) return;
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    context.globalAlpha = alpha;
    context.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    context.globalAlpha = 1;
  }
  function render(ms: number) {
    const state = splashState(ms);
    root.dataset.elapsed = String(Math.round(ms));
    root.dataset.frame = String(state.frame + 1);
    if (assets && ms <= 2200) {
      const fade = clamp((ms % CHARIOT_FRAME_MS) / 65);
      draw(assets.frames[Math.max(0, state.frame - 1)]);
      draw(assets.frames[state.frame], state.frame === 0 ? 1 : fade);
    }
    letters.forEach((letter, index) => {
      const anchor = index === 0 || index === 4;
      // H and V remain the same DOM nodes throughout the expansion.
      const origin = index === 0 ? 2.75 : index === 4 ? 3.85 : index * 1.1;
      letter.style.transform = `translateX(${origin + (index * 1.1 - origin) * state.spread}em)`;
      letter.style.opacity = String(anchor ? state.hv : state.inserted);
      const sweep = Math.sin(Math.PI * clamp((ms - 1800 - index * 100) / 500));
      letter.style.filter = `brightness(${1 + sweep * 0.2})`;
    });
    if (assets && ms >= BLOOM_START && !playbackUrl && ms < 4650) {
      playbackUrl = URL.createObjectURL(assets.gif);
      bloom.src = playbackUrl;
    }
    bloom.style.opacity = String(state.bloom * (1 - state.staticLogo));
    logo.style.opacity = String(state.staticLogo);
    actions.style.opacity = String(state.buttons);
    actions.style.transform = `translateY(${10 * (1 - state.buttons)}px)`;
    actions.inert = ms < 4300;
    actions.setAttribute('aria-hidden', String(ms < 4300));
    if (ms >= 4650 && playbackUrl) {
      bloom.removeAttribute('src');
      URL.revokeObjectURL(playbackUrl);
      playbackUrl = '';
    }
  }
  function finish() {
    cancelAnimationFrame(raf);
    root.style.backgroundImage = `url("${SPLASH_FRAMES[LAST_FRAME]}")`;
    if (assets) draw(assets.frames[LAST_FRAME]);
    else canvas.style.opacity = '0';
    render(SPLASH_DURATION);
    root.dataset.stage = 'complete';
    completed.current = true;
    assets = undefined;
  }
  function tick(now: number) {
    if (disposed) return;
    started ??= now;
    const elapsed = Math.min(SPLASH_DURATION, now - started);
    render(elapsed);
    if (elapsed >= SPLASH_DURATION) finish();
    else raf = requestAnimationFrame(tick);
  }
  function motionChange() { if (media.matches) finish(); }
  function onResize() {
    resize();
    if (completed.current) canvas.style.opacity = '0';
    else if (assets) draw(assets.frames[splashState(started === undefined ? 0 : performance.now() - started).frame]);
  }
  window.addEventListener('resize', onResize);
  media.addEventListener('change', motionChange);
  if (media.matches || completed.current) finish();
  else {
    // Do not let a missing/stalled asset block authentication indefinitely.
    loadTimer = window.setTimeout(() => {
      if (!disposed && !started) { reportError('Splash assets could not load in time. You can still log in or register.'); finish(); }
    }, 15000);
    void preload().then(loaded => {
      clearTimeout(loadTimer);
      if (disposed || completed.current) return;
      assets = loaded;
      root.dataset.stage = 'playing';
      raf = requestAnimationFrame(tick);
    }).catch(error => {
      clearTimeout(loadTimer);
      if (!disposed) { reportError(error instanceof Error ? error.message : 'Splash assets unavailable.'); finish(); }
    });
  }
  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    clearTimeout(loadTimer);
    window.removeEventListener('resize', onResize);
    media.removeEventListener('change', motionChange);
    if (playbackUrl) URL.revokeObjectURL(playbackUrl);
    bloom.removeAttribute('src');
    assets = undefined;
  };
}
