import { useEffect, useRef, useState } from 'react';

export const HOME_HERO_FRAME_SOURCES: readonly string[] = Object.freeze(
  Array.from({ length: 30 }, (_, index) => `/home/frame_${String(index + 11).padStart(4, '0')}.jpg`),
);

export const HOME_HERO_FRAME_DURATION_MS = 1000 / 15;
export const HOME_HERO_PRELOAD_WINDOW = 3;

interface HomeHeroSequenceProps {
  finalImageUrl: string;
  onComplete?: () => void;
  playAnimation?: boolean;
}

type FrameStatus = 'loading' | 'ready' | 'failed';

interface FrameRecord {
  image: HTMLImageElement | null;
  status: FrameStatus;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export class HomeHeroFrameLoader {
  private readonly records = new Map<number, FrameRecord>();

  constructor(
    private readonly sources: readonly string[],
    private readonly windowSize = HOME_HERO_PRELOAD_WINDOW,
    private readonly createImage: () => HTMLImageElement = () => new Image(),
  ) {}

  preloadWindow(startIndex: number): void {
    const start = Math.max(0, Math.min(startIndex, this.sources.length));
    const end = Math.min(start + this.windowSize, this.sources.length);

    for (const index of this.records.keys()) {
      if (index < start || index >= end) this.release(index);
    }

    for (let index = start; index < end; index += 1) {
      if (!this.records.has(index)) this.load(index);
    }
  }

  getStatus(index: number): FrameStatus | 'missing' {
    return this.records.get(index)?.status ?? 'missing';
  }

  releaseAll(): void {
    for (const index of this.records.keys()) this.release(index);
  }

  private load(index: number): void {
    const image = this.createImage();
    const record: FrameRecord = { image, status: 'loading' };
    this.records.set(index, record);
    image.decoding = 'async';

    const settle = (loaded: boolean) => {
      if (this.records.get(index) !== record || record.status !== 'loading') return;
      image.onload = null;
      image.onerror = null;
      record.status = loaded ? 'ready' : 'failed';
      if (!loaded) {
        image.removeAttribute('src');
        record.image = null;
      }
    };

    if (typeof image.decode === 'function') {
      image.src = this.sources[index];
      let decoding: Promise<void>;
      try {
        decoding = image.decode();
      } catch {
        settle(false);
        return;
      }
      void decoding.then(
        () => settle(image.naturalWidth > 0),
        () => settle(false),
      );
      return;
    }

    image.onload = () => settle(image.naturalWidth > 0);
    image.onerror = () => settle(false);
    image.src = this.sources[index];
    if (image.complete) settle(image.naturalWidth > 0);
  }

  private release(index: number): void {
    const record = this.records.get(index);
    if (!record) return;
    if (record.image) {
      record.image.onload = null;
      record.image.onerror = null;
      record.image.removeAttribute('src');
      record.image = null;
    }
    this.records.delete(index);
  }
}

export function HomeHeroSequence({
  finalImageUrl,
  onComplete,
  playAnimation = true,
}: HomeHeroSequenceProps) {
  const finalFrame = HOME_HERO_FRAME_SOURCES[HOME_HERO_FRAME_SOURCES.length - 1];
  const [frameSource, setFrameSource] = useState(() =>
    playAnimation ? HOME_HERO_FRAME_SOURCES[0] : finalFrame
  );
  const reducedMotion = useRef(prefersReducedMotion()).current;
  const hasFinished = useRef(false);
  const hasSignaledCompletion = useRef(false);
  const onCompleteRef = useRef(onComplete);
  const finalImageUrlRef = useRef(finalImageUrl);
  onCompleteRef.current = onComplete;
  finalImageUrlRef.current = finalImageUrl;

  useEffect(() => {
    if (!playAnimation) {
      setFrameSource(finalFrame);
      return;
    }
    if (hasFinished.current) return;

    let cancelled = false;
    let animationFrame = 0;
    let frameIndex = 0;
    let nextFrameAt: number | null = null;
    let displayedFrame = false;
    const sources = reducedMotion ? [finalFrame] : HOME_HERO_FRAME_SOURCES;
    const loader = new HomeHeroFrameLoader(sources);

    const signalCompletion = () => {
      if (hasSignaledCompletion.current) return;
      hasSignaledCompletion.current = true;
      hasFinished.current = true;
      loader.releaseAll();
      onCompleteRef.current?.();
    };

    const finish = () => {
      if (!displayedFrame) setFrameSource(finalImageUrlRef.current || finalFrame);
      signalCompletion();
    };

    const advance = (timestamp: number) => {
      if (cancelled) return;
      loader.preloadWindow(frameIndex);

      if (frameIndex >= sources.length) {
        finish();
        return;
      }

      const status = loader.getStatus(frameIndex);
      if (status === 'failed') {
        frameIndex += 1;
        nextFrameAt = timestamp;
        loader.preloadWindow(frameIndex);
      } else if (
        status === 'ready' &&
        (reducedMotion || nextFrameAt === null || timestamp >= nextFrameAt)
      ) {
        setFrameSource(sources[frameIndex]);
        displayedFrame = true;
        frameIndex += 1;
        nextFrameAt = timestamp + HOME_HERO_FRAME_DURATION_MS;
        loader.preloadWindow(frameIndex);
      }

      if (frameIndex >= sources.length) {
        finish();
        return;
      }

      animationFrame = window.requestAnimationFrame(advance);
    };

    loader.preloadWindow(0);
    animationFrame = window.requestAnimationFrame(advance);

    return () => {
      cancelled = true;
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      loader.releaseAll();
    };
  }, [finalFrame, playAnimation, reducedMotion]);

  return (
    <img
      src={frameSource}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover object-center"
    />
  );
}
