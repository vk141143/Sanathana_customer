import React, { useState } from 'react';
import { TextWizard } from './journey/TextWizard';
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
      filter: active ? 'drop-shadow(0 0 7px rgba(212,175,55,0.75))' : 'none',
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
      filter: active ? 'drop-shadow(0 0 7px rgba(212,175,55,0.75))' : 'none',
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
        ? 'drop-shadow(0 0 9px rgba(255, 177, 52, 0.95))'
        : 'drop-shadow(0 0 5px rgba(244, 174, 69, 0.35))',
    }}
  />
);

/* ---------------- Profile Icon ---------------- */

const ProfileIcon: React.FC<IconProps> = ({ active }) => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 24 24"
    fill={active ? 'currentColor' : 'none'}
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
  const [hasSelected, setHasSelected] = useState(false);
  if (currentTab === 'auth') return null;
  const selectedTab = currentTab === 'achievements' ? 'profile' : currentTab;
  const hidden = currentTab === 'home' && homeRevealState === 'pending';
  return <nav className="bottom-nav" aria-label="Main navigation"
    data-home-reveal={currentTab !== 'home' ? 'inactive' : homeRevealState}
    aria-hidden={hidden} ref={element => { if (element) element.inert = hidden; }}>
    <div className="bottom-nav-row">
      {items.map(({ tab, label, Icon, ...item }) => {
        const active = selectedTab === tab;
        const expanded = active && hasSelected;
        return <button key={tab} type="button" className="bottom-nav-item"
          aria-label={'accessibleLabel' in item ? item.accessibleLabel : label}
          aria-current={active ? 'page' : undefined} data-expanded={expanded}
          onClick={() => {
            setHasSelected(true);
            if (currentTab !== tab) onTabChange(tab);
          }}>
          <span className={`bottom-nav-icon${tab === 'explore' ? ' bottom-nav-lotus' : ''}`}><Icon active={active} /></span>
          <span className="bottom-nav-label" aria-hidden="true">
            <TextWizard text={label} variant="navigation" active={expanded} />
          </span>
        </button>;
      })}
    </div>
  </nav>;
};
