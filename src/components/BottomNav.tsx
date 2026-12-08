import React, { useLayoutEffect, useRef, useState } from 'react';
import { NavTab } from '../types';
import type { HomeRevealPhase } from '../lib/homeHeroSession';

interface BottomNavProps {
  currentTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  homeRevealState?: HomeRevealPhase;
}

interface IconProps {
  active: boolean;
}

/* ---------------- Home Icon ---------------- */

const HomeIcon: React.FC<IconProps> = ({ active }) => (
  <img
    src="/home2.png"
    alt=""
    className="h-[30px] w-[30px] object-contain"
    style={{
      opacity: active ? 1 : 0.75,
      filter: active ? 'drop-shadow(0 0 4px rgba(212,175,55,0.4))' : 'none',
    }}
  />
);

/* ---------------- Library Icon ---------------- */

const LibraryIcon: React.FC<IconProps> = ({ active }) => (
  <img
    src="/libeary2.png"
    alt=""
    className="h-[30px] w-[30px] object-contain"
    style={{
      opacity: active ? 1 : 0.75,
      filter: active ? 'drop-shadow(0 0 4px rgba(212,175,55,0.4))' : 'none',
    }}
  />
);

/* ---------------- Lotus Icon ---------------- */

const LotusIcon: React.FC<IconProps> = ({ active }) => (
  <img
    src="/lotus.png"
    alt=""
    className="h-[42px] w-[42px] object-contain"
    style={{
      opacity: active ? 1 : 0.92,
      filter: active
        ? 'drop-shadow(0 0 8px rgba(255, 177, 52, 1)) drop-shadow(0 0 18px rgba(255, 145, 0, 0.75))'
        : 'drop-shadow(0 0 7px rgba(244, 174, 69, 0.45))',
    }}
  />
);

/* ---------------- Meditation Icon ---------------- */

const MeditationIcon: React.FC<IconProps> = ({ active }) => (
  <img
    src="/2.png"
    alt=""
    className="h-[34px] w-[34px] object-contain"
    style={{
      opacity: active ? 1 : 0.82,
      filter: active
        ? 'drop-shadow(0 0 4px rgba(255, 177, 52, 0.4))'
        : 'none',
    }}
  />
);

/* ---------------- Profile Icon ---------------- */

const ProfileIcon: React.FC<IconProps> = ({ active }) => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="7" r="4" />
    <path d="M4 21c0-4.3 3.55-7.2 8-7.2s8 2.9 8 7.2H4Z" />
  </svg>
);

const items = [
  { tab: 'home', label: 'Home', Icon: HomeIcon },
  { tab: 'library', label: 'Scriptures', Icon: LibraryIcon },
  { tab: 'explore', label: 'Explore', accessibleLabel: 'Explore divine guidance', Icon: LotusIcon },
  { tab: 'pravachanalu', label: 'Pravachanas', Icon: MeditationIcon },
  { tab: 'profile', label: 'Profile', Icon: ProfileIcon },
] as const;

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onTabChange, homeRevealState = 'settled' }) => {
  const surfaceRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(430);
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(surface);
    return () => observer.disconnect();
  }, [currentTab === 'auth']);
  const centre = width / 2;
  // A fixed-size circular recess keeps the lotus clearance identical at every width.
  const contour = `M24 1 H${centre - 57} C${centre - 46} 1 ${centre - 46} 9 ${centre - 40} 20 C${centre - 24} 48 ${centre + 24} 48 ${centre + 40} 20 C${centre + 46} 9 ${centre + 46} 1 ${centre + 57} 1 H${width - 24} Q${width - 1} 1 ${width - 1} 24 V65 H1 V24 Q1 1 24 1 Z`;
  if (currentTab === 'auth') return null;
  const selectedTab = currentTab === 'achievements' ? 'profile' : currentTab;
  const hidden = currentTab === 'home' && homeRevealState === 'pending';
  return <nav className="bottom-nav" aria-label="Main navigation"
    data-home-reveal={currentTab !== 'home' ? 'inactive' : homeRevealState}
    aria-hidden={hidden} ref={element => { if (element) element.inert = hidden; }}>
    <svg ref={surfaceRef} className="bottom-nav-surface" width="100%" height="66" viewBox={`0 0 ${width} 66`} aria-hidden="true">
      <path d={contour} />
    </svg>
    <div className="bottom-nav-row">
      {items.map(({ tab, label, Icon, ...item }) => {
        const active = selectedTab === tab;
        const isLotus = tab === 'explore';
        return <button key={tab} type="button" className={`bottom-nav-item${isLotus ? ' bottom-nav-centre' : ''}`}
          aria-label={'accessibleLabel' in item ? item.accessibleLabel : label}
          aria-current={active ? 'page' : undefined}
          onClick={() => {
            if (currentTab !== tab) onTabChange(tab);
          }}>
          <span className={`bottom-nav-icon${tab === 'explore' ? ' bottom-nav-lotus' : ''}`}><Icon active={active} /></span>
        </button>;
      })}
    </div>
  </nav>;
};
