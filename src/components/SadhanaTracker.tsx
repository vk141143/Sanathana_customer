import { ContentSkeleton } from './ContentSkeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { Bell, ChartNoAxesCombined, ChevronLeft, ChevronRight, Award, Flower2, Flame, Heart, BookOpen, Sparkles } from 'lucide-react';
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { SadhanaTask, NavTab, UserProfile, ReadingProgress } from '../types';
import { SadhanaPracticesView } from './SadhanaPracticesView';
import { JourneyView } from './JourneyView';
import { useSadhanaOverview } from './sadhana/useSadhanaOverview';
import { currentSnapshot, currentStreak, streakFromDates } from './sadhana/overview';
import { calculateDailyProgress } from '../services/sadhana/SadhanaProgressEngine';
import type { SadhanaProgress } from '../services/sadhana/progressTypes';
import { useUnifiedSadhana } from './sadhana/UnifiedSadhanaContext';
import { phase2Features } from '../lib/phase2Features';
import { fetchActiveSadhanaPractices, getPracticeTarget, type PracticeCategory, type SadhanaPractice } from '../services/sadhana/practiceCatalog';
import { buildMonthCalendar, dateInTimezone, shiftDate, shiftMonth, weightedCompletion } from './sadhana/dashboard';
import type { CategoryStreak } from '../services/sadhana/integration/contracts';

type CategoryKey = 'meditation' | 'japa' | 'mantra' | 'gratitude' | 'scripture_reading';

const categoryLabels: Record<CategoryKey, string> = {
  meditation: 'Meditation',
  japa: 'Japa',
  mantra: 'Mantra',
  gratitude: 'Gratitude',
  scripture_reading: 'Scripture Reading',
};

const categoryIcons = {
  meditation: Flower2,
  japa: Sparkles,
  mantra: Flame,
  gratitude: Heart,
  scripture_reading: BookOpen,
};

interface SadhanaTrackerProps {
  onToggleBookmark?: (id: string) => void;
  onReadingProgressChange?: (progress: ReadingProgress) => void;
  tasks: SadhanaTask[];
  user: UserProfile;
  onToggleTask: (taskId: string) => void;
  onOpenGratitudeModal: () => void;
  onOpenChantingModal: () => void;
  onOpenAddTaskModal: () => void;
  streakDays: number;
  onTabChange: (tab: NavTab) => void;
}

export const SadhanaTracker: React.FC<SadhanaTrackerProps> = ({ user, tasks, onReadingProgressChange, onToggleBookmark, onTabChange, onOpenGratitudeModal, onOpenChantingModal }) => {
  const data = useSadhanaOverview();
  const unified = useUnifiedSadhana();
  const progressHash = () => new URLSearchParams(window.location.hash.split('\u2014')[1] ?? '').get('view') === 'progress';
  const [journey, setJourney] = useState(window.history.state?.sadhanaView === 'progress' || progressHash());
  const [view, setView] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedCategory, setSelectedCategory] = useState<CategoryKey | 'all'>('meditation');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => dateInTimezone(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC').slice(0, 7));
  const [categoryToOpen, setCategoryToOpen] = useState<PracticeCategory | null>(null);
  const [periodSnapshot, setPeriodSnapshot] = useState<typeof unified.snapshot>(null);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [practices, setPractices] = useState<SadhanaPractice[]>([]);
  // XP system removed from customer UI — useProgressData no longer called here
  const reduced = useReducedMotion();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 400], [0, 32]);
  useEffect(() => {
    const back = () => { setJourney(window.history.state?.sadhanaView === 'progress' || progressHash()); data.refresh(); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [data.refresh]);

  useEffect(() => {
    let active = true;
    fetchActiveSadhanaPractices().then(result => { if (active) setPractices(result); }).catch(() => { if (active) setPractices([]); });
    return () => { active = false; };
  }, []);

  const timezone = unified.snapshot?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const today = unified.snapshot ? dateInTimezone(new Date(unified.snapshot.asOf), timezone) : dateInTimezone(new Date(), timezone);
  useEffect(() => {
    setCalendarMonth(today.slice(0, 7));
    setSelectedDate(null);
  }, [unified.snapshot?.firebaseUid, unified.snapshot?.timezone]);
  const calendarMonthLastDay = new Date(Date.UTC(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5, 7)), 0)).getUTCDate();
  const calendarMonthEnd = `${calendarMonth}-${String(calendarMonthLastDay).padStart(2, '0')}`;
  const calendarThrough = calendarMonthEnd < today ? calendarMonthEnd : today;
  useEffect(() => {
    let active = true;
    if (!unified.client.configured || unified.status !== 'ready' || !unified.snapshot) {
      setPeriodSnapshot(null);
      setPeriodLoading(false);
      return;
    }
    const from = view === 'daily' ? today
      : view === 'weekly' ? shiftDate(today, -6)
      : `${calendarMonth}-01`;
    const through = view === 'monthly' ? calendarThrough : today;
    setPeriodLoading(true);
    setPeriodSnapshot(null);
    unified.client.readPeriod({ from, through }).then(result => {
      if (!active) return;
      setPeriodSnapshot(result.status === 'available' ? result.snapshot : null);
      setPeriodLoading(false);
    });
    return () => { active = false; };
  }, [unified.client, unified.client.configured, unified.snapshot?.firebaseUid, unified.snapshot?.revision, unified.status, today, view, calendarMonth, calendarThrough]);

  const openProgress = () => {
    window.history.pushState(
      { ...window.history.state, tab: 'sadhana', sadhanaView: 'progress', sadhanaProgressFromLanding: true },
      '',
      '#sadhana?view=progress',
    );
    setJourney(true); window.scrollTo(0, 0);
  };

  const closeProgress = () => {
    if (window.history.state?.sadhanaProgressFromLanding) {
      window.history.back();
      return;
    }
    window.history.replaceState({ tab: 'sadhana' }, '', '#sadhana');
    setJourney(false);
    window.scrollTo(0, 0);
  };

  const practiceMap = useMemo(() => {
    return Object.fromEntries(practices.map(practice => [practice.category, practice])) as Partial<Record<PracticeCategory, SadhanaPractice>>;
  }, [practices]);

  const legacyToday = currentSnapshot(data.progress);
  const confirmedDay = unified.status === 'ready' ? unified.snapshot?.daily.find(day => day.date === today) : undefined;
  const confirmedHistory = [...new Map([
    ...(unified.snapshot?.daily ?? []),
    ...(periodSnapshot?.daily ?? []),
  ].map(day => [day.date, day])).values()];
  const confirmedStreak = (category: CategoryKey | 'sadhana'): CategoryStreak | undefined =>
    phase2Features.streaks
      ? unified.snapshot?.streaks.find(item => item.kind === category)
      : undefined;
  const completedMeditation = (data.meditation?.sessions ?? []).filter(session => session.status === 'completed');
  const savedSessions = (category: Exclude<CategoryKey, 'meditation'>) =>
    data.practiceHistory?.[category]?.sessions.filter(session => session.status === 'completed') ?? [];
  const completedJapa = savedSessions('japa');
  const completedMantra = savedSessions('mantra');
  const completedGratitude = savedSessions('gratitude');
  const completedScripture = savedSessions('scripture_reading');
  const savedDates = (category: Exclude<CategoryKey, 'meditation'>) => savedSessions(category)
    .map(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone));
  const meditationDates = completedMeditation.map(session => dateInTimezone(new Date(session.started_at), timezone));
  const japaDates = savedDates('japa');
  const mantraDates = savedDates('mantra');
  const gratitudeDates = savedDates('gratitude');
  const scriptureDates = savedDates('scripture_reading');
  const meditationToday = completedMeditation.filter(session => dateInTimezone(new Date(session.started_at), timezone) === today);
  const japaToday = completedJapa.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === today);
  const meditationTodayMinutes = meditationToday.reduce((sum, session) => sum + session.active_duration_seconds / 60, 0);
  const japaTodayRepetitions = japaToday.reduce((sum, session) => sum + Math.max(0, session.repetition_count), 0);
  const gratitudeToday = completedGratitude.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === today)
    .reduce((sum, session) => sum + Math.max(0, session.submitted_entries), 0);
  const confirmedDates = (category: CategoryKey) => unified.snapshot
    ? confirmedHistory.filter(day => day.categories[category].complete).map(day => day.date)
    : category === 'meditation' ? meditationDates
    : category === 'japa' ? japaDates
    : category === 'mantra' ? mantraDates
    : category === 'gratitude' ? gratitudeDates
    : scriptureDates;
  const legacyFlags: Partial<Record<CategoryKey, boolean>> = legacyToday ? {
    meditation: legacyToday.today_meditation_done === true,
    japa: legacyToday.today_japa_done === true,
    mantra: legacyToday.today_mantra_done === true,
    gratitude: legacyToday.today_gratitude_done === true,
  } : {};
  const savedHistoryAvailable = (category: Exclude<CategoryKey, 'meditation'>) =>
    data.practiceHistoryStatus?.[category] === 'available';
  const savedHistoryLoading = (category: Exclude<CategoryKey, 'meditation'>) =>
    data.practiceHistoryStatus?.[category] === 'loading';
  const savedCompletedToday = (category: Exclude<CategoryKey, 'meditation'>) =>
    savedHistoryAvailable(category)
      ? savedSessions(category).some(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === today)
      : undefined;
  const todayFlags: Partial<Record<CategoryKey, boolean>> = confirmedDay
    ? Object.fromEntries((['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'] as const)
      .map(category => [category, confirmedDay.categories[category].complete])) as Partial<Record<CategoryKey, boolean>>
    : unified.client.configured ? {
      meditation: data.meditation ? meditationToday.length > 0 : undefined,
      japa: savedHistoryAvailable('japa') ? japaToday.length > 0 : undefined,
      mantra: savedCompletedToday('mantra'),
      gratitude: savedHistoryAvailable('gratitude') ? gratitudeToday > 0 : undefined,
      scripture_reading: savedCompletedToday('scripture_reading'),
    } : {
      ...legacyFlags,
      meditation: data.meditation ? meditationToday.length > 0 : legacyFlags.meditation,
      japa: savedHistoryAvailable('japa') ? japaToday.length > 0 : legacyFlags.japa,
      mantra: savedHistoryAvailable('mantra') ? savedCompletedToday('mantra') : legacyFlags.mantra,
      gratitude: savedHistoryAvailable('gratitude') ? gratitudeToday > 0 : legacyFlags.gratitude,
      scripture_reading: savedCompletedToday('scripture_reading'),
    };
  const dailyCompletion = unified.client.configured
    ? confirmedDay ? { percent: confirmedDay.completionPercent, complete: confirmedDay.complete }
      : null
    : weightedCompletion({
      meditation: data.meditation ? todayFlags.meditation : undefined,
      japa: savedHistoryAvailable('japa') ? todayFlags.japa : undefined,
      mantra: typeof todayFlags.mantra === 'boolean' ? todayFlags.mantra : undefined,
      gratitude: savedHistoryAvailable('gratitude') ? todayFlags.gratitude : undefined,
    });
  const dailyStreak = phase2Features.streaks
    ? confirmedStreak('sadhana')?.current ?? currentStreak(data.progress)
    : null;
  const categoryStreakValue = (category: CategoryKey, dates: string[], hasSource: boolean) =>
    phase2Features.streaks
      ? confirmedStreak(category)?.current ?? (hasSource ? streakFromDates(dates, today) : null)
      : null;
  const categoryStreakSource = (category: CategoryKey) => {
    if (confirmedStreak(category)) return 'Server-confirmed';
    if (category === 'meditation' && data.meditation) return 'From loaded session history';
    if (category !== 'meditation' && savedHistoryAvailable(category)) return 'From saved customer activity';
    return 'Unavailable';
  };
  const categoryLongestValue = (category: CategoryKey) =>
    phase2Features.streaks ? confirmedStreak(category)?.longest ?? null : null;
  const lastRecordedDate = (dates: string[]) => dates.filter(date => date <= today).sort().at(-1) ?? null;
  const totalCompletedToday = confirmedDay
    ? ['meditation', 'japa', 'mantra', 'gratitude'].filter(category => confirmedDay.categories[category as CategoryKey].complete).length
    :
    (['meditation', 'japa', 'mantra', 'gratitude'] as const).filter(category => todayFlags[category] === true).length;
  const pendingPractices = Math.max(0, 4 - totalCompletedToday);
  const milestoneFor = (streak: number | null) => phase2Features.streaks
    ? [3, 7, 14, 21, 30, 50, 100, 365].find(value => value > (streak ?? 0)) ?? null
    : null;

  const categoryCards = useMemo(() => {
    const medTarget = practiceMap.meditation ? getPracticeTarget(practiceMap.meditation) : null;
    const japaTarget = practiceMap.japa ? getPracticeTarget(practiceMap.japa) : null;
    const gratitudeTarget = practiceMap.gratitude ? getPracticeTarget(practiceMap.gratitude) : null;
    const todayProgress = (category: CategoryKey, measured: number | null, target: { value: number; unit: string } | null) => {
      const saved = todayFlags[category];
      if (target && measured !== null) {
        const unit = target.unit.toLowerCase();
        const actual = unit.startsWith('hour') ? measured / 60 : unit.startsWith('sec') ? measured * 60 : measured;
        return Math.min(100, Math.round(actual / target.value * 100));
      }
      return typeof saved === 'boolean' ? (saved ? 100 : 0) : null;
    };
    const mantraActiveDates = confirmedDates('mantra');
    const scriptureActiveDates = confirmedDates('scripture_reading');
    const mantraTodaySessions = completedMantra.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === today);
    const scriptureTodaySessions = completedScripture.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === today);
    const savedTotal = (category: Exclude<CategoryKey, 'meditation'>, value: number) =>
      savedHistoryAvailable(category) && !data.practiceHistory?.[category]?.hasMore ? value : null;
    return [
      { key: 'meditation' as const, title: 'Meditation', value: data.meditation ? Math.round(meditationTodayMinutes) : '—', metric: 'minutes today', summary: data.meditation ? `${meditationToday.length} ${meditationToday.length === 1 ? 'session' : 'sessions'} · ${Math.round(meditationTodayMinutes)} min` : 'Session history unavailable', streak: categoryStreakValue('meditation', meditationDates, !!data.meditation), streakSource: categoryStreakSource('meditation'), longest: categoryLongestValue('meditation'), total: data.meditation?.progress?.total_meditation_sessions ?? null, lastDate: lastRecordedDate(meditationDates), completion: data.meditation ? todayProgress('meditation', meditationTodayMinutes, medTarget?.unit.toLowerCase().startsWith('sec') ? { value: medTarget.value / 60, unit: 'minutes' } : medTarget) : null, target: medTarget ? `${medTarget.value} ${medTarget.unit}` : 'Unavailable', dates: meditationDates, historyLabel: 'completed sessions' },
      { key: 'japa' as const, title: 'Japa', value: savedHistoryAvailable('japa') ? japaTodayRepetitions : '—', metric: 'repetitions today', summary: savedHistoryAvailable('japa') ? `${japaToday.length} ${japaToday.length === 1 ? 'session' : 'sessions'} · ${japaTodayRepetitions.toLocaleString()} repetitions` : savedHistoryLoading('japa') ? 'Loading saved activity…' : 'Session history unavailable', streak: categoryStreakValue('japa', japaDates, savedHistoryAvailable('japa')), streakSource: categoryStreakSource('japa'), longest: categoryLongestValue('japa'), total: savedTotal('japa', completedJapa.length), lastDate: lastRecordedDate(japaDates), completion: savedHistoryAvailable('japa') ? todayProgress('japa', japaTodayRepetitions, japaTarget) : null, target: japaTarget ? `${japaTarget.value} ${japaTarget.unit}` : 'Unavailable', dates: japaDates, historyLabel: 'completed sessions' },
      { key: 'mantra' as const, title: 'Mantra', value: confirmedDay?.categories.mantra.complete || todayFlags.mantra ? 'Complete' : '—', metric: 'completed listening sessions', summary: savedHistoryAvailable('mantra') ? `${mantraTodaySessions.length} completed ${mantraTodaySessions.length === 1 ? 'session' : 'sessions'} today` : savedHistoryLoading('mantra') ? 'Loading saved activity…' : confirmedDay?.categories.mantra.complete ? 'Confirmed activity today' : 'History unavailable', streak: confirmedStreak('mantra')?.current ?? null, streakSource: categoryStreakSource('mantra'), longest: categoryLongestValue('mantra'), total: savedTotal('mantra', completedMantra.length), lastDate: lastRecordedDate(mantraActiveDates), completion: confirmedDay?.categories.mantra.completionPercent ?? (savedHistoryAvailable('mantra') ? todayFlags.mantra === undefined ? null : todayFlags.mantra ? 100 : 0 : null), target: practiceMap.mantra ? (getPracticeTarget(practiceMap.mantra) ? `${getPracticeTarget(practiceMap.mantra)!.value} ${getPracticeTarget(practiceMap.mantra)!.unit}` : 'Not configured') : 'Unavailable', dates: mantraActiveDates, historyLabel: 'completed sessions' },
      { key: 'gratitude' as const, title: 'Gratitude', value: savedHistoryAvailable('gratitude') ? gratitudeToday : '—', metric: 'saved entries today', summary: savedHistoryAvailable('gratitude') ? `${gratitudeToday} ${gratitudeToday === 1 ? 'entry' : 'entries'} today · journal text stays private` : savedHistoryLoading('gratitude') ? 'Loading saved activity…' : 'Saved entry history unavailable', streak: categoryStreakValue('gratitude', gratitudeDates, savedHistoryAvailable('gratitude')), streakSource: categoryStreakSource('gratitude'), longest: categoryLongestValue('gratitude'), total: savedTotal('gratitude', completedGratitude.reduce((sum, session) => sum + session.submitted_entries, 0)), lastDate: lastRecordedDate(gratitudeDates), completion: savedHistoryAvailable('gratitude') ? todayProgress('gratitude', gratitudeToday, gratitudeTarget) : null, target: gratitudeTarget ? `${gratitudeTarget.value} ${gratitudeTarget.unit}` : 'Unavailable', dates: gratitudeDates, historyLabel: 'saved entries' },
      { key: 'scripture_reading' as const, title: 'Scripture Reading', value: confirmedDay?.categories.scripture_reading.complete || todayFlags.scripture_reading ? 'Complete' : '—', metric: 'completed reading sessions', summary: savedHistoryAvailable('scripture_reading') ? `${scriptureTodaySessions.length} completed ${scriptureTodaySessions.length === 1 ? 'session' : 'sessions'} today` : savedHistoryLoading('scripture_reading') ? 'Loading saved activity…' : confirmedDay?.categories.scripture_reading.complete ? 'Confirmed reading activity today' : 'Completed reading history unavailable', streak: confirmedStreak('scripture_reading')?.current ?? null, streakSource: categoryStreakSource('scripture_reading'), longest: categoryLongestValue('scripture_reading'), total: savedTotal('scripture_reading', completedScripture.length), lastDate: lastRecordedDate(scriptureActiveDates), completion: confirmedDay?.categories.scripture_reading.completionPercent ?? (savedHistoryAvailable('scripture_reading') ? todayFlags.scripture_reading === undefined ? null : todayFlags.scripture_reading ? 100 : 0 : null), target: practiceMap.scripture_reading ? (getPracticeTarget(practiceMap.scripture_reading) ? `${getPracticeTarget(practiceMap.scripture_reading)!.value} ${getPracticeTarget(practiceMap.scripture_reading)!.unit}` : 'Not configured') : 'Unavailable', dates: scriptureActiveDates, historyLabel: 'completed reading sessions' },
    ];
  }, [confirmedDay, confirmedHistory, data.meditation, data.practiceHistory, data.practiceHistoryStatus, gratitudeToday, japaToday, japaTodayRepetitions, meditationToday, meditationTodayMinutes, practiceMap, today, todayFlags, unified.snapshot, timezone]);

  const selectedCard = categoryCards.find(card => card.key === selectedCategory) ?? categoryCards[0];
  const selectedTarget = selectedCategory !== 'all' && practiceMap[selectedCategory] ? getPracticeTarget(practiceMap[selectedCategory]!) : null;
  const streakRows = [
    { key: 'sadhana', name: 'Daily Sadhana', current: dailyStreak, source: confirmedStreak('sadhana') ? 'Server-confirmed' : data.progress ? 'From saved progress' : 'Unavailable', longest: confirmedStreak('sadhana')?.longest ?? data.progress?.longest_streak ?? null, lastDate: confirmedStreak('sadhana')?.lastCompletedDate ?? data.progress?.last_completed_date ?? null, activeDays: confirmedHistory.length ? confirmedHistory.filter(day => day.complete).length : null },
    ...categoryCards.map(card => ({
      key: card.key, name: card.title, current: card.streak, source: card.streakSource, longest: card.longest, lastDate: card.lastDate,
      activeDays: card.key === 'meditation' ? data.meditation ? new Set(card.dates.filter(date => date <= today)).size : null
        : card.key === 'japa' || card.key === 'mantra' || card.key === 'gratitude' || card.key === 'scripture_reading'
          ? savedHistoryAvailable(card.key) || unified.snapshot ? new Set(card.dates.filter(date => date <= today)).size : null
          : null,
    })),
  ];
  const availableDatesFor = (category: CategoryKey) => {
    return confirmedDates(category);
  };
  const monthCells = buildMonthCalendar(`${calendarMonth}-01`);
  const activityForDate = (date: string): CategoryKey[] => {
    const confirmed = confirmedHistory.find(day => day.date === date);
    if (confirmed) return (['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'] as const)
      .filter(category => confirmed.categories[category].complete);
    const categories: CategoryKey[] = [];
    if (meditationDates.includes(date)) categories.push('meditation');
    if (japaDates.includes(date)) categories.push('japa');
    if (mantraDates.includes(date)) categories.push('mantra');
    if (gratitudeDates.includes(date)) categories.push('gratitude');
    if (scriptureDates.includes(date)) categories.push('scripture_reading');
    if (date === today) {
      if (legacyFlags.mantra && !savedHistoryAvailable('mantra')) categories.push('mantra');
    }
    return categories;
  };
  const trackedOverall = (date: string) => {
    const confirmed = confirmedHistory.find(day => day.date === date);
    if (confirmed) return confirmed.completionPercent;
    if (legacyToday && date === legacyToday.today_date) {
      return calculateDailyProgress(legacyToday as SadhanaProgress).totalPercent;
    }
    return null;
  };
  const selectedDay = selectedDate ? confirmedHistory.find(day => day.date === selectedDate) : null;
  const selectedActivity = selectedDate ? activityForDate(selectedDate) : [];
  const allCategoryKeys: CategoryKey[] = ['meditation', 'japa', 'mantra', 'gratitude', 'scripture_reading'];
  const weeklyDays = Array.from({ length: 7 }, (_, index) => {
    const date = shiftDate(today, index - 6);
    return { date, label: new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${date}T12:00:00Z`)), percent: trackedOverall(date), categories: activityForDate(date) };
  });
  const displayedCalendarDates = monthCells.filter(cell => cell.inMonth);
  const monthlyActiveDays = displayedCalendarDates.filter(cell => {
    if (cell.date > today) return false;
    const selected = selectedCategory === 'all' ? activityForDate(cell.date).length > 0 : availableDatesFor(selectedCategory).includes(cell.date);
    return selected;
  }).length;
  const isConfirmedPeriod = !!periodSnapshot;
  const confirmedWeeklyDays = (periodSnapshot?.daily ?? []).filter(day => day.date >= shiftDate(today, -6) && day.date <= today);
  const bestDay = confirmedWeeklyDays.reduce<(typeof confirmedWeeklyDays)[number] | null>((best, day) => !best || day.completionPercent > best.completionPercent ? day : best, null);
  const completedWeeklyDays = confirmedWeeklyDays.filter(day => day.date < today || day.complete);
  const expectedWeeklyDays = 6 + (confirmedWeeklyDays.some(day => day.date === today && day.complete) ? 1 : 0);
  const weeklyAverage = completedWeeklyDays.length === expectedWeeklyDays && expectedWeeklyDays > 0
    ? Math.round(completedWeeklyDays.reduce((sum, day) => sum + day.completionPercent, 0) / completedWeeklyDays.length)
    : null;
  const confirmedMonthDays = (periodSnapshot?.daily ?? []).filter(day => day.date >= `${calendarMonth}-01` && day.date <= calendarThrough);
  const completedMonthDays = confirmedMonthDays.filter(day => day.date < today || day.complete);
  const expectedMonthDays = calendarMonthEnd < today ? calendarMonthLastDay : Math.max(0, Number(calendarThrough.slice(-2)) - 1 + (confirmedMonthDays.some(day => day.date === today && day.complete) ? 1 : 0));
  const monthlyAverage = completedMonthDays.length === expectedMonthDays && expectedMonthDays > 0
    ? Math.round(completedMonthDays.reduce((sum, day) => sum + day.completionPercent, 0) / completedMonthDays.length)
    : null;
  const monthlyCompletedDays = completedMonthDays.length === expectedMonthDays && expectedMonthDays > 0
    ? completedMonthDays.filter(day => day.complete).length
    : null;
  const monthlyActiveDayCount = data.loading || unified.client.configured && (!periodSnapshot || periodLoading) ? null : monthlyActiveDays;
  const recordedWeeklySessions = weeklyDays.reduce((count, day) =>
    count + completedMeditation.filter(session => dateInTimezone(new Date(session.started_at), timezone) === day.date).length
      + completedJapa.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === day.date).length
      + completedMantra.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === day.date).length
      + completedGratitude.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === day.date).length
      + completedScripture.filter(session => dateInTimezone(new Date(session.completed_at ?? session.started_at), timezone) === day.date).length, 0);

  const landingIntro = <>
    <section className="sadhana-hero">
      <motion.div className="sadhana-hero-art" style={{ y: reduced ? 0 : y }}><img src="/assets/sadhana/temple.webp" alt="Ancient temple steps illuminated by a golden sunrise" fetchPriority="high"/></motion.div>
      <div className="sadhana-light" aria-hidden="true"/>
      <header className="sadhana-topbar"><button onClick={() => onTabChange('profile')} aria-label="Open profile"><img src="/lotus.png" alt=""/></button><div><span>Harived</span><p>Your daily sacred space</p></div><button onClick={() => onTabChange('notifications')} aria-label="Notifications"><Bell size={20}/></button></header>
      <div className="sadhana-hero-copy"><span className="sadhana-eyebrow">A MOMENT FOR YOUR INNER SELF</span><h1>My Daily Sadhana</h1><p>{user.name ? `Welcome, ${user.name}` : 'Welcome to your sacred space'}</p><p>{new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${today}T12:00:00Z`))}</p><div className="sadhana-hero-rule"/></div>
    </section>
    <div className="sadhana-overview">
      <p className="sadhana-intention">Small acts of devotion. A deeper connection.</p>
      <div className="sadhana-shortcuts"><button onClick={openProgress}><ChartNoAxesCombined size={19}/><span>My Progress</span><ChevronRight size={16}/></button>{phase2Features.achievements && <button onClick={() => onTabChange('achievements')}><Award size={19}/><span>Achievements</span><ChevronRight size={16}/></button>}</div>
    </div>
  </>;

  const periodDays = view === 'weekly' ? confirmedWeeklyDays : confirmedMonthDays;
  const periodStart = view === 'weekly' ? shiftDate(today, -6) : `${calendarMonth}-01`;
  const periodEnd = view === 'monthly' ? calendarThrough : today;
  const expectedDays = Math.max(0, Math.round((Date.parse(periodEnd) - Date.parse(periodStart)) / 86400000) + 1);
  const completePeriod = !!periodSnapshot && periodDays.length === expectedDays;
  const achievements = unified.snapshot?.achievements ?? [];
  const periodAverage = completePeriod && expectedDays ? Math.round(periodDays.reduce((sum, day) => sum + day.completionPercent, 0) / expectedDays) : null;
  const allFlagsKnown = allCategoryKeys.every(key => typeof todayFlags[key] === 'boolean');
  const completedCount = allCategoryKeys.filter(key => todayFlags[key] === true).length;
  const timeline = allCategoryKeys.flatMap(category => category === 'meditation'
    ? completedMeditation.map(session => ({ id: session.id, category, at: session.started_at }))
    : savedSessions(category).map(session => ({ id: session.id, category, at: session.completed_at ?? session.started_at })))
    .filter(item => { const date = dateInTimezone(new Date(item.at), timezone); return date >= (view === 'daily' ? today : periodStart) && date <= periodEnd; })
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  const analytics = <div className="sadhana-tracker-shell compact-journey">
    <div className="sadhana-view-switcher" role="tablist" aria-label="Sadhana tracking view">
      {(['daily', 'weekly', 'monthly'] as const).map(period => <button key={period} role="tab" aria-selected={view === period} className={`sadhana-segment ${view === period ? 'is-active' : ''}`} onClick={() => setView(period)}>{period[0].toUpperCase() + period.slice(1)}</button>)}
    </div>
    <div role="tabpanel" aria-label={`${view} progress`}>
      {data.loading || periodLoading ? <ContentSkeleton /> : <>
      <div className="sadhana-dashboard-grid">
        {(view === 'daily' ? [
          ["Today's Completion", dailyCompletion ? `${dailyCompletion.percent}%` : '\u2014'],
          ['Completed Practices', allFlagsKnown ? completedCount : '\u2014'],
          ['Pending Practices', allFlagsKnown ? 5 - completedCount : '\u2014'],
          ['Daily Complete', dailyCompletion?.complete ? 'Yes \u2726' : dailyCompletion ? 'Not yet' : '\u2014'],
        ] : [
          [view === 'weekly' ? 'Weekly completion' : 'Monthly completion', periodAverage === null ? '\u2014' : `${periodAverage}%`],
          ['Active days', completePeriod ? periodDays.filter(day => allCategoryKeys.some(category => day.categories[category].complete)).length : '\u2014'],
          ['Completed days', completePeriod ? periodDays.filter(day => day.complete).length : '\u2014'],
        ]).map(([label, value]) => <article className="sadhana-panel sadhana-summary-card" key={label}><span className="sadhana-eyebrow">{label}</span><strong>{value}</strong></article>)}
      </div>
      {view === 'weekly' && <section className="sadhana-panel sadhana-chart-panel"><h2>Weekly activity</h2><div className="sadhana-chart-bars">{weeklyDays.map(day => <div className="sadhana-bar-wrap" key={day.date}><span className="sadhana-bar" style={{height: `${day.percent ?? 0}%`}}/><small>{day.label}</small><small>{day.percent === null ? '\u2014' : `${day.percent}%`}</small></div>)}</div>{!periodSnapshot && <p>Your weekly progress will appear as you complete practices.</p>}</section>}
      {view === 'monthly' && <section className="sadhana-panel sadhana-chart-panel"><div className="sadhana-chart-header"><button aria-label="Previous month" onClick={() => setCalendarMonth(shiftMonth(calendarMonth, -1))}><ChevronLeft/></button><h2>{calendarMonth}</h2><button aria-label="Next month" disabled={calendarMonth >= today.slice(0, 7)} onClick={() => setCalendarMonth(shiftMonth(calendarMonth, 1))}><ChevronRight/></button></div><div className="journey-heatmap">{monthCells.map(cell => { const day = periodSnapshot?.daily.find(day => day.date === cell.date); return <div key={cell.date} className={cell.inMonth ? '' : 'outside'} title={`${cell.date}: ${day ? `${day.completionPercent}%` : 'No confirmed details'}`} style={{background: day ? `rgba(196,161,85,${0.08 + day.completionPercent / 150})` : undefined}}><span>{Number(cell.date.slice(-2))}</span><small>{day ? `${day.completionPercent}%` : '\u2014'}</small></div>; })}</div></section>}
      <section className="progress-section"><h2>Practice performance</h2><div className="sadhana-category-grid">{categoryCards.map(card => { const Icon = categoryIcons[card.key]; return <article className="sadhana-category-card" key={card.key}><Icon size={21}/><h3>{card.title}</h3>{view === 'daily' ? <><strong>{card.value}</strong><p>{card.metric}</p></> : <><strong>{completePeriod ? periodDays.filter(day => day.categories[card.key].complete).length : '\u2014'}</strong><p>Active days</p></>}{card.key === 'scripture_reading' && <small>Tracked separately</small>}</article>; })}</div></section>
      {view !== 'monthly' && <section className="sadhana-panel journey-timeline"><h2>{view === 'daily' ? 'Daily activity' : 'Recent activity'}</h2>{timeline.length ? <ul>{timeline.map(item => <li key={item.id}><span>{categoryLabels[item.category]}</span><time dateTime={item.at}>{new Intl.DateTimeFormat(undefined, {timeZone: timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(new Date(item.at))}</time></li>)}</ul> : <p>{data.errors.length ? 'Progress details are temporarily unavailable.' : 'Your Sadhana journey starts here.'}</p>}</section>}
      {phase2Features.streaks && view !== 'weekly' && <section className="sadhana-panel journey-streaks"><h2>Your streaks</h2><div>{(['sadhana', ...allCategoryKeys] as const).map(key => {const streak = confirmedStreak(key); return <article key={key}><strong>{key === 'sadhana' ? 'Daily Sadhana' : categoryLabels[key]}</strong><span>{streak ? `${streak.current} current / ${streak.longest} longest` : '\u2014'}</span></article>; })}</div></section>}
      {phase2Features.achievements && view !== 'weekly' && <section className="sadhana-panel journey-achievements"><h2>Achievements</h2>{achievements.length ? achievements.slice(0, 4).map(item => <article key={item.id}><Award size={20}/><strong>{item.name}</strong><time dateTime={item.unlockedAt}>{new Date(item.unlockedAt).toLocaleDateString()}</time></article>) : <p>Your milestones will appear here as they are unlocked.</p>}</section>}
      </>}
    </div>
  </div>;

  if (journey) return <JourneyView user={user} tasks={tasks} onBack={closeProgress} period={view} analytics={analytics}/>;

  return <MotionConfig reducedMotion="user"><SadhanaPracticesView dashboardIntro={landingIntro}
    onReadingProgressChange={onReadingProgressChange} bookmarks={user.bookmarks} onToggleBookmark={onToggleBookmark}
    onTabChange={onTabChange} preferredLanguage={user.preferred_reading_language} onBack={() => onTabChange('home')}
    onPracticeReturn={data.refresh} onOpenJournal={onOpenGratitudeModal} onOpenSavedJapa={onOpenChantingModal}/></MotionConfig>;
};
