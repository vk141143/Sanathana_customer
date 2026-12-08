import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { SLOKA_SECTIONS } from './SlokaContent';
import type { SlokaSection } from './SlokaContent';
import './slokaContentMenu.css';

interface Props { section: SlokaSection; onSectionChange: (section: SlokaSection) => void; }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// Both reader entry points share this controller; section changes never own audio state.
export function SlokaContentMenu({ section, onSectionChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const position = useRef<{ x: number; y: number } | null>(null);
  const pointer = useRef<{ id: number; x: number; y: number; dx: number; dy: number; dragged: boolean } | null>(null);
  const frame = useRef(0);

  const layout = () => {
    if (!root.current || !button.current || !menu.current) return;
    const safe = getComputedStyle(root.current);
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft || 0) + parseFloat(safe.paddingLeft) + 12;
    const top = (viewport?.offsetTop || 0) + parseFloat(safe.paddingTop) + 12;
    const right = (viewport?.offsetLeft || 0) + (viewport?.width || innerWidth) - parseFloat(safe.paddingRight) - 12;
    const bottom = (viewport?.offsetTop || 0) + (viewport?.height || innerHeight) - parseFloat(safe.paddingBottom) - 12;
    const size = button.current.offsetWidth;
    const p = position.current || { x: left, y: bottom - size };
    p.x = clamp(p.x, left, right - size); p.y = clamp(p.y, top, bottom - size);
    position.current = p;
    button.current.style.transform = `translate3d(${p.x}px,${p.y}px,0)`;
    menu.current.style.width = `${Math.min(304, right - left)}px`;
    const width = menu.current.offsetWidth, height = menu.current.offsetHeight;
    const towardsRight = right - p.x - size >= p.x - left;
    const below = bottom - p.y - size >= p.y - top;
    // On narrow phones use an adjacent row, retaining all four full labels.
    const beside = Math.max(right - p.x - size, p.x - left) >= width + 8;
    const x = clamp(towardsRight ? p.x + (beside ? size + 8 : 0) : p.x + size - width - (beside ? size + 8 : 0), left, right - width);
    const y = clamp(below ? p.y + size + 8 : p.y - height - 8, top, bottom - height);
    menu.current.style.left = `${x}px`; menu.current.style.top = `${y}px`;
    menu.current.style.transformOrigin = `${clamp(p.x + size / 2 - x, 0, width)}px ${below ? 0 : height}px`;
    menu.current.dataset.horizontal = towardsRight ? 'right' : 'left';
    menu.current.dataset.vertical = below ? 'below' : 'above';
  };
  useLayoutEffect(() => { layout(); }, [open]);
  useEffect(() => {
    const resize = () => layout();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('scroll', resize);
    const observer = new ResizeObserver(resize);
    if (menu.current) observer.observe(menu.current);
    return () => {
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('scroll', resize);
      observer.disconnect(); cancelAnimationFrame(frame.current);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus({ preventScroll: true }); }
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [open]);
  const finish = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    if (pointer.current?.id !== event.pointerId) return;
    cancelAnimationFrame(frame.current);
    layout();
    // Mobile browsers may suppress compatibility clicks after a drag.
    const tapped = !pointer.current.dragged && !cancelled;
    pointer.current = null;
    if (tapped) setOpen(value => !value);
    button.current?.removeAttribute('data-dragging');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <div ref={root} className="sloka-floating-controls">
    <button ref={button} type="button" className="sloka-menu-toggle" aria-label={open ? 'Close Sloka sections' : 'Open Sloka sections'}
      aria-expanded={open} aria-controls="sloka-section-menu" title="Sloka sections. Use arrow keys to reposition."
      onPointerDown={event => {
        if (pointer.current || event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: event.clientX - rect.left, dy: event.clientY - rect.top, dragged: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const p = pointer.current;
        if (!p || p.id !== event.pointerId) return;
        if (!p.dragged && Math.hypot(event.clientX - p.x, event.clientY - p.y) < 5) return;
        p.dragged = true; event.currentTarget.dataset.dragging = 'true';
        position.current = { x: event.clientX - p.dx, y: event.clientY - p.dy };
        cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(layout);
      }}
      onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
      onClick={event => { if (event.detail === 0) setOpen(value => !value); }}
      onKeyDown={event => {
        const delta = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
        if (!delta || !position.current) return;
        event.preventDefault(); position.current = { x: position.current.x + delta[0], y: position.current.y + delta[1] }; layout();
      }}><span aria-hidden="true"><i /><i /><i /></span></button>
    <nav ref={menu} id="sloka-section-menu" className="sloka-content-menu" data-open={open} inert={!open} aria-hidden={!open} role="tablist" aria-label="Sloka sections">
      {SLOKA_SECTIONS.map(({ id, label, Icon }, index) => <button type="button" key={id} role="tab" id={`sloka-tab-${id}`}
        aria-selected={section === id} aria-controls="sloka-reader-content" tabIndex={section === id ? 0 : -1}
        onClick={() => onSectionChange(id)} onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? (index + 1) % 4 : event.key === 'ArrowLeft' ? (index + 3) % 4 : event.key === 'Home' ? 0 : event.key === 'End' ? 3 : -1;
          if (next < 0) return;
          event.preventDefault(); onSectionChange(SLOKA_SECTIONS[next].id);
          menu.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
        }}><Icon size={15} aria-hidden="true" /><span>{label}</span></button>)}
    </nav>
  </div>;
}
