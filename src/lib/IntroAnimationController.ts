import { INTRO_BUFFER_SIZE, INTRO_FRAME_MS, INTRO_FRAMES, introPosition } from './introSequence';

interface CachedFrame { image: HTMLImageElement; ready: boolean; failed: boolean; timer: number }
interface Options {
  audio?: HTMLAudioElement;
  holdAtStart?: boolean;
  onPlaybackBlocked?: (blocked: boolean) => void;
  start?: number;
  /** Override the per-frame display interval in ms. Defaults to INTRO_FRAME_MS (24 fps). */
  frameMs?: number;
  checkpoints?: ReadonlySet<number>;
  onCheckpoint?: (position: number) => void;
  onPosition?: (position: number) => void;
  onEnd?: () => void;
}

/** One owner of the frame clock. React only renders checkpoint changes. */
export class IntroAnimationController {
  private cache = new Map<number, CachedFrame>();
  private raf = 0;
  private deadline: number | null = null;
  private next: number;
  private stopped = false;
  private destroyed = false;
  private finished = false;
  private displayed = -1;
  private checkpointPending = false;
  private frameMs: number;
  private starting = false;
  private blocked = false;
  private aligned = false;
  constructor(private host: HTMLElement, private options: Options = {}) {
    this.next = options.start ?? 0;
    this.frameMs = options.frameMs ?? INTRO_FRAME_MS;
  }
  get position() { return this.displayed; }
  get paused() { return this.stopped; }
  play = () => {
    if (this.destroyed || this.finished) return;
    this.stopped = false;
    this.blocked = false;
    if (this.aligned && this.displayed >= 0 && !this.options.holdAtStart) this.startAudio();
    this.deadline = null;
    this.preload();
    this.schedule();
  };
  pause = () => {
    this.options.audio?.pause();
    this.stopped = true;
    window.cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.deadline = null;
  };
  resume = () => {
    this.options.holdAtStart = false;
    this.checkpointPending = false;
    this.play();
  };
  jump(scene: number, frame: number) { this.seek(introPosition(scene, frame)); }
  seek(position: number) {
    if (!Number.isInteger(position) || position < 0 || position >= INTRO_FRAMES.length) throw new Error('Invalid intro position.');
    this.pause();
    this.cache.forEach(entry => { if (entry.image !== this.host.firstChild) this.release(entry); });
    // Retain the last painted frame until the seek target decodes.
    const painted = [...this.cache].find(([, entry]) => entry.image === this.host.firstChild);
    this.cache.clear();
    if (painted) this.cache.set(painted[0], painted[1]);
    this.next = position;
    this.aligned = false;
    this.options.holdAtStart = false;
    this.finished = false;
    this.checkpointPending = false;
    this.play();
  }
  restart() { this.seek(0); }
  private startAudio() {
    const audio = this.options.audio;
    if (!audio || this.starting || this.blocked || !audio.paused || audio.ended) return;
    this.starting = true;
    void audio.play().then(() => {
      if (this.destroyed || this.stopped || document.hidden) audio.pause();
      else this.options.onPlaybackBlocked?.(false);
    }).catch(() => {
      if (!this.destroyed && !this.stopped) {
        this.blocked = true;
        this.options.onPlaybackBlocked?.(true);
      }
    }).finally(() => { this.starting = false; });
  }
  private schedule() {
    if (!this.raf && !this.stopped && !this.destroyed) this.raf = window.requestAnimationFrame(this.tick);
  }
  private release(entry: CachedFrame) {
    window.clearTimeout(entry.timer);
    entry.image.onload = entry.image.onerror = null;
    entry.image.removeAttribute('src');
  }
  private preload() {
    for (let i = this.next; i < Math.min(this.next + INTRO_BUFFER_SIZE, INTRO_FRAMES.length); i++) {
      if (this.cache.has(i)) continue;
      const image = new Image();
      const entry: CachedFrame = { image, ready: false, failed: false, timer: 0 };
      this.cache.set(i, entry);
      image.alt = '';
      image.draggable = false;
      image.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;position:absolute;inset:0';
      const settle = (failed: boolean) => {
        if (this.destroyed || entry.ready || this.cache.get(i) !== entry) return;
        window.clearTimeout(entry.timer);
        entry.failed = failed;
        entry.ready = true;
        if (failed) console.warn('Intro frame unavailable:', INTRO_FRAMES[i]);
      };
      image.onload = () => {
        if (typeof image.decode === 'function') image.decode().then(() => settle(false), () => settle(true));
        else settle(image.naturalWidth === 0);
      };
      image.onerror = () => settle(true);
      entry.timer = window.setTimeout(() => settle(true), 10000);
      image.src = INTRO_FRAMES[i];
    }
  }
  private tick = (now: number) => {
    this.raf = 0;
    if (this.destroyed || this.stopped) return;
    if (document.hidden) { this.deadline = null; this.schedule(); return; }
    const audio = this.options.audio;
    if (audio) {
      if (!(Number.isFinite(audio.duration) && audio.duration > 0) || audio.readyState < 2) {
        this.schedule(); return;
      }
      this.frameMs = audio.duration * 1000 / INTRO_FRAMES.length;
      if (!this.aligned) {
        audio.currentTime = this.next * this.frameMs / 1000;
        this.aligned = true;
      }
      if (this.displayed >= 0 && this.next !== this.displayed) {
        const boundary = this.next * this.frameMs / 1000;
        if (audio.currentTime + 0.000001 < boundary && !audio.ended) {
          this.startAudio(); this.schedule(); return;
        }
      }
    }
    if (!audio && this.deadline !== null && now < this.deadline) { this.schedule(); return; }
    if (this.checkpointPending) {
      this.pause();
      if (audio) audio.currentTime = Math.min(audio.duration, this.next * this.frameMs / 1000);
      this.options.onCheckpoint?.(this.displayed);
      return;
    }
    if (this.next >= INTRO_FRAMES.length) {
      this.finished = true;
      this.pause();
      this.options.onEnd?.();
      return;
    }
    const entry = this.cache.get(this.next);
    if (entry?.ready) {
      if (!entry.failed) this.host.replaceChildren(entry.image);
      this.displayed = this.next++;
      this.options.onPosition?.(this.displayed);
      this.checkpointPending = this.options.checkpoints?.has(this.displayed) ?? false;
      for (const [key, old] of this.cache) {
        if ((key < this.next || key >= this.next + INTRO_BUFFER_SIZE) && old.image !== this.host.firstChild) {
          this.release(old); this.cache.delete(key);
        }
      }
      this.deadline = this.deadline === null || now - this.deadline > this.frameMs
        ? now + this.frameMs : this.deadline + this.frameMs;
      this.preload();
      if (this.options.holdAtStart) {
        this.checkpointPending = true;
        this.pause();
        if (audio) audio.currentTime = this.next * this.frameMs / 1000;
        return;
      }
      this.startAudio();
    } else if (audio) {
      // Decode stalls stop the shared timeline; retain every frame.
      audio.pause();
      audio.currentTime = this.next * this.frameMs / 1000;
    }
    this.schedule();
  };
  destroy() {
    this.destroyed = true;
    this.pause();
    this.cache.forEach(entry => this.release(entry));
    this.cache.clear();
    this.host.replaceChildren();
  }
}
