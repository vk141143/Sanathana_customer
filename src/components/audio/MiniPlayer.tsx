import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { SharedAudioState } from './audioManager';
import { AlbumArtwork } from './musicUi';
import {
  DEFAULT_PLAYER_POSITION,
  clampPlayerPosition,
  positionFromNormalized,
  normalizePlayerPosition,
  type NormalizedPlayerPosition,
  type PlayerPosition,
  type PlayerPositionBounds,
} from './floatingPlayerPosition';

const PLAYER_SIZE = 80;
const EDGE_GAP = 12;
const NAV_GAP = 12;
const DRAG_THRESHOLD = 8;

interface Props {
  playerState: SharedAudioState;
  userId: string;
  route: string;
  positionError?: string | null;
  onExpand: () => void;
}

function readSafeAreaInsets() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  const styles = window.getComputedStyle(probe);
  const insets = {
    top: Number.parseFloat(styles.paddingTop) || 0,
    right: Number.parseFloat(styles.paddingRight) || 0,
    bottom: Number.parseFloat(styles.paddingBottom) || 0,
    left: Number.parseFloat(styles.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
}

function measureBounds(): PlayerPositionBounds {
  const viewport = window.visualViewport;
  const leftEdge = viewport?.offsetLeft ?? 0;
  const topEdge = viewport?.offsetTop ?? 0;
  const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth);
  const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
  const safeArea = readSafeAreaInsets();
  const nav = document.querySelector<HTMLElement>('.bottom-nav');
  const navRect = nav?.getBoundingClientRect();
  const usableBottom = navRect && navRect.height > 0
    ? Math.min(bottomEdge - safeArea.bottom, navRect.top)
    : bottomEdge - safeArea.bottom;
  const minLeft = leftEdge + safeArea.left + EDGE_GAP;
  const minTop = topEdge + safeArea.top + EDGE_GAP;

  return {
    minLeft,
    maxLeft: Math.max(minLeft, rightEdge - safeArea.right - EDGE_GAP - PLAYER_SIZE),
    minTop,
    maxTop: Math.max(minTop, usableBottom - NAV_GAP - PLAYER_SIZE),
  };
}

function isNormalizedPosition(value: unknown): value is NormalizedPlayerPosition {
  if (!value || typeof value !== 'object') return false;
  const point = value as { x?: unknown; y?: unknown };
  return typeof point.x === 'number' && Number.isFinite(point.x) &&
    typeof point.y === 'number' && Number.isFinite(point.y);
}

export const MiniPlayer: React.FC<Props> = ({ playerState, userId, route, positionError, onExpand }) => {
  const reducedMotion = useReducedMotion();
  const { album, track, isPlaying, currentSec, durationSec, loading } = playerState;
  const storageKey = `harived:audio-player:position:v1:${userId}`;
  const [position, setPosition] = useState<PlayerPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const boundsRef = useRef<PlayerPositionBounds | null>(null);
  const positionRef = useRef<PlayerPosition | null>(null);
  const normalizedRef = useRef<NormalizedPlayerPosition>(DEFAULT_PLAYER_POSITION);
  const dragRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    left: number;
    top: number;
    dragging: boolean;
  } | null>(null);
  const suppressClickUntil = useRef(0);

  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (!isNormalizedPosition(parsed)) throw new Error('Stored player position is invalid.');
        normalizedRef.current = {
          x: Math.min(1, Math.max(0, parsed.x)),
          y: Math.min(1, Math.max(0, parsed.y)),
        };
      } else {
        normalizedRef.current = DEFAULT_PLAYER_POSITION;
      }
      setStorageError(null);
    } catch {
      normalizedRef.current = DEFAULT_PLAYER_POSITION;
      setStorageError('The floating player position could not be restored; using its default position.');
    }

    const updatePosition = () => {
      const bounds = measureBounds();
      boundsRef.current = bounds;
      const next = positionFromNormalized(normalizedRef.current, bounds);
      positionRef.current = next;
      setPosition(next);
    };
    let frame = 0;
    const schedulePositionUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updatePosition);
    };
    updatePosition();
    window.addEventListener('resize', schedulePositionUpdate);
    window.addEventListener('orientationchange', schedulePositionUpdate);
    window.visualViewport?.addEventListener('resize', schedulePositionUpdate);
    window.visualViewport?.addEventListener('scroll', schedulePositionUpdate);

    const nav = document.querySelector<HTMLElement>('.bottom-nav');
    const observer = nav && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(schedulePositionUpdate)
      : null;
    if (nav && observer) observer.observe(nav);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedulePositionUpdate);
      window.removeEventListener('orientationchange', schedulePositionUpdate);
      window.visualViewport?.removeEventListener('resize', schedulePositionUpdate);
      window.visualViewport?.removeEventListener('scroll', schedulePositionUpdate);
      observer?.disconnect();
    };
  }, [route, storageKey]);

  if (!album || !track || !position) return null;
  const progress = durationSec > 0 ? Math.min(1, Math.max(0, currentSec / durationSec)) : 0;
  const displayedPositionError = storageError ?? positionError;

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    dragRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      left: position.left,
      top: position.top,
      dragging: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const bounds = boundsRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !bounds) return;
    const deltaX = event.clientX - drag.clientX;
    const deltaY = event.clientY - drag.clientY;
    if (!drag.dragging && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) return;
    drag.dragging = true;
    event.preventDefault();
    const next = clampPlayerPosition({ left: drag.left + deltaX, top: drag.top + deltaY }, bounds);
    positionRef.current = next;
    setPosition(next);
    setIsDragging(true);
  };

  const finishPointer = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.dragging) {
      suppressClickUntil.current = performance.now() + 350;
      const finalPosition = positionRef.current;
      const bounds = boundsRef.current;
      if (finalPosition && bounds) {
        const normalized = normalizePlayerPosition(finalPosition, bounds);
        normalizedRef.current = normalized;
        try {
          localStorage.setItem(storageKey, JSON.stringify(normalized));
          setStorageError(null);
        } catch {
          setStorageError('The floating player position could not be saved on this device.');
        }
      }
    }
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onActivate = () => {
    if (performance.now() <= suppressClickUntil.current) return;
    onExpand();
  };

  return <motion.button type="button" className="music-orb music-theme" layoutId="global-audio-shell"
    aria-label={`Show player controls for ${track.title}`}
    data-playing={isPlaying} data-loading={loading} data-dragging={isDragging}
    initial={false}
    animate={{ x: position.left, y: position.top, scale: isDragging ? 1.04 : 1 }}
    transition={{ duration: reducedMotion || isDragging ? 0 : .18, ease: [.22, 1, .36, 1] }}
    onClick={onActivate}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove}
    onPointerUp={finishPointer} onPointerCancel={finishPointer} onLostPointerCapture={finishPointer}>
    <motion.div className="music-orb-art" layoutId="global-audio-artwork"
      transition={{ duration: reducedMotion ? 0 : .42, ease: [.22, 1, .36, 1] }}>
      <AlbumArtwork album={{ ...album, cover_url: track.cover_url || album.cover_url }} />
    </motion.div>
    <svg className="music-orb-progress" viewBox="0 0 80 80" role="progressbar" aria-label="Track progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
      <circle cx="40" cy="40" r="37" className="music-orb-track" />
      <circle cx="40" cy="40" r="37" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - progress * 100} className="music-orb-elapsed" />
    </svg>
    {loading && <span className="music-orb-loading" role="status" aria-label="Loading audio" />}
    {playerState.error && <span className="sr-only" role="alert">{playerState.error}</span>}
    {displayedPositionError && <span className="sr-only" role="status">{displayedPositionError}</span>}
  </motion.button>;
};
