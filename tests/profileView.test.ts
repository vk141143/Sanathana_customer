import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

test('profile uses the supplied background, authenticated identity, and one shared internal card', () => {
  const profile = readFileSync('src/components/ProfileView.tsx', 'utf8');
  const contact = readFileSync('src/components/ContactView.tsx', 'utf8');
  const wizard = readFileSync('src/components/journey/TextWizard.tsx', 'utf8');
  const app = readFileSync('src/App.tsx', 'utf8');

  for (const value of [
    "backgroundImage: \"url('/pr.webp')\"",
    'bg-cover bg-center',
    "bg-[linear-gradient(180deg,rgba(18,9,4,.06)_0%,rgba(18,9,4,.14)_48%,rgba(15,8,4,.52)_100%)]",
    'h-[min(660px,49dvh)]',
    'bg-[rgba(83,51,27,.30)]',
    'backdrop-blur-[24px]',
    "import { TextWizard } from './journey/TextWizard'",
    'const sweepRefs = useRef<Array<HTMLDivElement | null>>([])',
    'profile-sweep-champagne',
    'profile-sweep-bronze',
    'gsap.set(champagne, { xPercent: forward ? 0 : 100, opacity: 0 })',
    'xPercent: forward ? 100 : 0',
    'duration: 0.96',
    'duration={0.58}',
    "const returnToProfile = () => transitionTo('profile', 'reverse')",
    "screenRef.current = nextScreen",
    'variant="cinematic"',
    'wizardText(user.name.trim()',
    'wizardText(user.email?.trim()',
    "screen === 'profile'",
    "screen === 'bookmarks'",
    "screen === 'contact'",
    "screen === 'signout'",
    "screen === 'delete-account'",
    'await onSignOut()',
    'await onDeleteAccount()',
    'checked={deleteConfirmed}',
    'onRemoveBookmark(bookmarkId)',
    '<ContactView',
    'embedded',
  ]) assert.ok(profile.includes(value), value);

  assert.ok(contact.includes("embedded ? 'flex h-full min-h-0 flex-col overflow-hidden'"));
  assert.ok(contact.includes("We're here to help you"));
  assert.ok(contact.includes('variant="cinematic"'));
  assert.ok(contact.includes("wizardText('Contact Us')"));
  assert.ok(wizard.includes('active = true, delay = 0'));
  assert.ok(wizard.includes('duration = 0.72'));
  assert.ok(wizard.includes('[text, onRevealed, delay, duration]'));
  assert.ok(!profile.includes("onTabChange('home')"));
  assert.ok(!profile.includes('profileWaveCorners'));
  assert.ok(!profile.includes('strokeDashoffset'));
  assert.ok(!profile.includes('strokeDasharray'));
  assert.ok(!profile.includes('aria-label="Close profile"'));
  assert.ok(!contact.includes('aria-label="Close profile"'));
  assert.equal((profile.match(/aria-label="Back to profile"/g) ?? []).length, 1);
  assert.equal((contact.match(/aria-label="Back to profile"/g) ?? []).length, 2);
  assert.ok(profile.includes('onBack={returnToProfile}'));
  assert.ok(!contact.includes('onClose'));
  assert.ok(profile.indexOf('}, [], 0.98);') > profile.indexOf('duration: 0.22'));
  assert.ok(app.includes('verses={GITA_VERSES}'));
  assert.ok(app.includes('onRemoveBookmark={handleToggleBookmark}'));
});
