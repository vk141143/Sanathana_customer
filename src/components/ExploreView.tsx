import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import type { Temple, SpiritualEvent, EmotionHealingCategory, NavTab } from '../types';
import type { SupabaseEmotion } from './EmotionDetailView';
import { EmotionHealingPage } from './healing/EmotionHealingPage';
import { supabase } from '../lib/supabase';
import { TextWizard } from './journey/TextWizard';
import { useAndroidBackHandler } from '../lib/androidBack';

interface ExploreViewProps {
  temples: Temple[];
  events: SpiritualEvent[];
  emotions: EmotionHealingCategory[];
  onOpenTempleMap: () => void;
  onTabChange: (tab: NavTab) => void;
}

const EmotionCardImage: React.FC<{ name: string; url: string | null }> = ({ name, url }) => {
  const [failed, setFailed] = useState(false);
  if (!url?.trim() || failed) {
    return (
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[12px] border border-[#d8b16a]/28 bg-[#21140e] text-2xl text-[#dfb862]" aria-label={`${name} placeholder`}>
        ॐ
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      onError={() => setFailed(true)}
      className="h-16 w-16 shrink-0 rounded-[12px] border border-[#d8b16a]/38 object-cover shadow-[0_4px_14px_rgba(0,0,0,.24)]"
    />
  );
};

export const ExploreView: React.FC<ExploreViewProps> = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedEmotion, setSelectedEmotion] = useState<SupabaseEmotion | null>(null);
  const [dbEmotions, setDbEmotions] = useState<SupabaseEmotion[]>([]);
  const [loadingEmotions, setLoadingEmotions] = useState(true);
  const [emotionError, setEmotionError] = useState(false);
  const [retry, setRetry] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useAndroidBackHandler(() => {
    if (!searchOpen) return false;
    setSearchOpen(false);
    return true;
  }, searchOpen, 900);

  useEffect(() => {
    if (searchOpen) {
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const timer = window.setTimeout(() => searchInputRef.current?.focus(), reducedMotion ? 0 : 850);
      return () => window.clearTimeout(timer);
    }
  }, [searchOpen]);

  const openEmotion = async (emotion: SupabaseEmotion) => {
    const { data } = await supabase
      .from('emotions')
      .select('banner_image_url')
      .eq('id', emotion.id)
      .eq('is_active', true)
      .maybeSingle();
    setSelectedEmotion({
      ...emotion,
      banner_image_url: typeof data?.banner_image_url === 'string' ? data.banner_image_url : null,
    });
  };

  useEffect(() => {
    let cancelled = false;
    setLoadingEmotions(true);
    setEmotionError(false);
    void supabase
      .from('emotions')
      .select('id,name,tagline,outside_image_url,card_image_url,banner_image_url,gita_sanskrit,gita_reference,gita_transliteration,gita_translation,gita_image_url,what_it_means,example_text,how_to_overcome,mantra_sanskrit,mantra_transliteration,mantra_meaning,is_active,sort_order')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return;
        setEmotionError(Boolean(error));
        setDbEmotions(data ? (data as SupabaseEmotion[]) : []);
        setLoadingEmotions(false);
      }, () => {
        if (!cancelled) {
          setEmotionError(true);
          setLoadingEmotions(false);
        }
      });

    return () => { cancelled = true; };
  }, [retry]);

  if (selectedEmotion) {
    return (
      <EmotionHealingPage
        key={selectedEmotion.id}
        emotion={selectedEmotion}
        onBack={() => setSelectedEmotion(null)}
      />
    );
  }

  const query = searchQuery.trim().toLowerCase();
  const filteredEmotions = dbEmotions.filter(emotion =>
    `${emotion.name} ${emotion.tagline ?? ''}`.toLowerCase().includes(query)
  );

  return (
    <div className="min-h-[calc(100dvh-100px)] bg-[radial-gradient(circle_at_top,#28180f_0%,#140d09_38%,#090706_100%)] text-[#f8ebd2] pb-28 tablet-page max-w-lg mx-auto overflow-x-hidden">
      <main>
        <header className="relative h-[300px] overflow-hidden bg-[#130d09]">
          <img
            src="/em.webp"
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-[center_44%]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,7,6,.08)_0%,rgba(9,7,6,.02)_38%,rgba(17,11,8,.72)_78%,#140d09_100%)]" />
          <div className="absolute inset-x-0 bottom-0 px-5 pb-[18px] text-center">
            <div className="mx-auto mb-1 text-[27px] leading-none text-[#e0b85b] drop-shadow-[0_2px_10px_rgba(255,184,73,.34)]">♡</div>
            <h1 className="font-cinzel text-[29px] leading-tight font-bold text-[#f1d792] drop-shadow-[0_2px_12px_rgba(0,0,0,.75)]">
              <TextWizard text="Emotions & Healing" />
            </h1>
            <p className="mx-auto mt-1 max-w-[320px] text-[length:var(--font-secondary)] leading-5 text-[#dccbb0]">
              Find inner balance through the wisdom of Sanatana Dharma.
            </p>
            <div className="mx-auto mt-3 flex max-w-[280px] items-center" aria-hidden="true">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#d8b16a]/70" />
              <span className="mx-2 text-sm text-[#e0b85b]">❧</span>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#d8b16a]/70" />
            </div>
          </div>
        </header>

        <div className="px-5 pt-3">
          <div className="relative mb-3 flex h-12 justify-end">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open emotion search"
              aria-expanded={searchOpen}
              className={`absolute right-0 top-0 grid h-12 w-12 place-items-center rounded-full border text-[#dfb862] transition-[opacity,transform,border-color] duration-[850ms] ease-in-out motion-reduce:duration-0 ${
                searchOpen
                  ? 'pointer-events-none scale-75 border-transparent opacity-0'
                  : 'border-[#d8b16a]/28 bg-[#24150f]/65 opacity-100'
              }`}
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>
            <div
              className={`absolute left-0 top-0 h-12 overflow-hidden transition-[width,opacity,border-color,background-color] ease-in-out motion-reduce:duration-0 ${
                searchOpen
                  ? 'w-full opacity-100 duration-[850ms]'
                  : 'w-12 opacity-0 pointer-events-none duration-[700ms]'
              }`}
            >
              <label className="relative block h-12 w-full">
                <Search aria-hidden="true" className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#d8b16a]/75" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={event => setSearchQuery(event.target.value)}
                  placeholder="Search an emotion..."
                  aria-label="Search an emotion"
                  className="h-12 w-full rounded-[16px] border border-[#d8b16a]/35 bg-[#24150f]/95 pl-11 pr-12 text-sm text-[#f8ebd2] outline-none placeholder:text-[#cbb79d]/65 focus:border-[#d8b16a]/75"
                />
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  aria-label="Close emotion search"
                  className="absolute right-1 top-1 grid h-10 w-10 place-items-center rounded-full text-[#d8b16a]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </label>
            </div>
          </div>

        {loadingEmotions && (
          <p role="status" className="py-10 text-center text-sm text-[#cbb79d]">Loading sacred guidance...</p>
        )}
        {emotionError && (
          <div role="alert" className="rounded-2xl border border-[#d8b16a]/20 px-5 py-7 text-center">
            <p className="text-sm text-[#cbb79d]">Unable to load guidance. Please try again.</p>
            <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-3 text-sm text-[#e4bd72] underline">
              Try Again
            </button>
          </div>
        )}
        {!loadingEmotions && !emotionError && (
          <section className="tablet-collection space-y-3" aria-label="Emotions">
            {filteredEmotions.map((emotion, index) => (
              <button
                type="button"
                key={emotion.id}
                onClick={() => { void openEmotion(emotion); }}
                className="emotion-list-card flex min-h-[78px] w-full items-center gap-4 rounded-[16px] border border-[#d8b16a]/32 bg-[linear-gradient(100deg,#321d14_0%,#20140f_72%,#17100d_100%)] px-4 py-3 text-left shadow-[0_10px_24px_rgba(0,0,0,.22)] transition-transform hover:border-[#d8b16a]/48 active:scale-[0.985]"
                style={{ animationDelay: `${Math.min(index * 55, 330)}ms` }}
              >
                <EmotionCardImage name={emotion.name} url={emotion.outside_image_url} />
                <span className="min-w-0 flex-1">
                  <span className="block font-cinzel text-[17px] font-bold text-[#f3dfa9]">{emotion.name}</span>
                  {emotion.tagline && (
                    <span className="mt-1 block text-xs leading-4 text-[#cbb79d]">{emotion.tagline}</span>
                  )}
                </span>
                <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-[#d8b16a]/75" />
              </button>
            ))}
            {filteredEmotions.length === 0 && (
              <p className="py-10 text-center text-sm text-[#bba98f]">
                {query ? 'No matching emotions found.' : 'No emotions have been published yet.'}
              </p>
            )}
          </section>
        )}
        </div>
      </main>
    </div>
  );
};
