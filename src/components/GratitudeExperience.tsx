import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Flower2,
  Heart,
  NotebookPen,
  Quote,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { TextWizard } from './journey/TextWizard';
import './gratitudeExperience.css';
import {
  getTodayGratitudeEntry,
  getGratitudeHistory,
  saveGratitudeEntry,
  updateGratitudeEntry,
  type GratitudeEntry,
} from '../services/sadhana/gratitudeEntries';

type Screen = 'home' | 'questions' | 'writing' | 'completed' | 'summary' | 'history' | 'insights';
type InsightTab = 'overview' | 'entries' | 'themes';
type CompletionStage = 'loading' | 'circle-complete' | 'tick' | 'complete';

const GRATITUDE_ANSWER_LIMIT = 500;
const GRATITUDE_QUESTIONS = [
  'What are three things you are grateful for today?',
  'Who made a positive difference in your life today?',
  'What is one thing you appreciate about yourself?',
] as const;
const GRATITUDE_QUESTION_ICONS = [Flower2, Users, Heart] as const;
const GRATITUDE_SUMMARY_LABELS = [
  "Three things I'm grateful for",
  "A person I'm grateful for",
  'Something I appreciate about myself',
] as const;

interface GratitudeRecord {
  id: string;
  date: string;
  answers: [string, string, string];
  // entryId is set when the record is persisted to gratitude_entries.
  entryId?: string;
}

function entryToRecord(entry: GratitudeEntry): GratitudeRecord {
  return {
    id: entry.id,
    date: entry.gratitude_date,
    answers: [entry.entry_one, entry.entry_two, entry.entry_three],
    entryId: entry.id,
  };
}

type SplitTextMode = 'word' | 'letter' | 'line';

function SplitTextReveal({
  text,
  mode = 'word',
  delayMs = 0,
  staggerMs = 65,
}: {
  text: string;
  mode?: SplitTextMode;
  delayMs?: number;
  staggerMs?: number;
}) {
  const accessibleText = text.replace(/\s+/g, ' ').trim();
  const pieces = mode === 'line'
    ? text.split('\n')
    : mode === 'letter'
      ? Array.from(text)
      : text.split(/\s+/);

  return (
    <span className="gratitude-split-text" role="text" aria-label={accessibleText}>
      <span className={`gratitude-split-visual gratitude-split-${mode}`} aria-hidden="true">
        {pieces.map((piece, index) => (
          <span
            className="gratitude-split-piece"
            key={`${index}-${piece}`}
            style={{ animationDelay: `${delayMs + index * staggerMs}ms` }}
          >
            {mode === 'letter' && piece === ' ' ? '\u00a0' : piece}
            {mode === 'word' && index < pieces.length - 1 ? ' ' : ''}
          </span>
        ))}
      </span>
    </span>
  );
}

interface GratitudeMetric {
  label: string;
  percentage: number;
  detail: string;
}

function AnimatedProgressMetric({ metric, delayMs }: { metric: GratitudeMetric; delayMs: number }) {
  const [percentage, setPercentage] = useState(0);

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion || typeof window.requestAnimationFrame !== 'function') {
      setPercentage(metric.percentage);
      return;
    }

    setPercentage(0);
    let frame = 0;
    let startTime: number | null = null;
    const duration = 850;
    const animate = (now: number) => {
      if (startTime === null) startTime = now + delayMs;
      if (now < startTime) {
        frame = window.requestAnimationFrame(animate);
        return;
      }
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setPercentage(Math.round(metric.percentage * eased));
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [delayMs, metric.percentage]);

  return (
    <div className="gratitude-progress-metric gratitude-blur-reveal" style={{ animationDelay: `${delayMs}ms` }}>
      <div className="gratitude-progress-label">
        <span>{metric.label}</span>
        <strong>{percentage}%</strong>
      </div>
      <div className="gratitude-progress-track" role="progressbar" aria-label={metric.label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage}>
        <span className="gratitude-progress-fill" style={{ width: `${percentage}%` }} />
      </div>
      <small>{metric.detail}</small>
    </div>
  );
}

interface GratitudeExperienceProps {
  onClose: () => void;
  onDraftChange?: (hasDraft: boolean) => void;
}

const EMPTY_ANSWERS: [string, string, string] = ['', '', ''];
const MONTH_LABEL = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

function localDateKey(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatLocalDate(date: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }): string {
  return new Intl.DateTimeFormat(undefined, options).format(new Date(`${date}T12:00:00`));
}

function getMonthCells(month: string): Array<number | null> {
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  return [...Array.from({ length: firstDay }, () => null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
}

function GratitudeQuestionIcon({ index }: { index: number }) {
  const Icon = GRATITUDE_QUESTION_ICONS[index];
  return Icon ? <Icon size={22} strokeWidth={1.7} aria-hidden="true" /> : null;
}

function ReflectionCard({
  index,
  answer,
  delayMs,
}: {
  index: number;
  answer: string;
  delayMs: number;
}) {
  const Icon = GRATITUDE_QUESTION_ICONS[index];
  return (
    <article className="gratitude-reflection-card gratitude-blur-reveal" style={{ animationDelay: `${delayMs}ms` }}>
      <div className="gratitude-reflection-icon gratitude-blur-reveal" style={{ animationDelay: `${delayMs + 70}ms` }}>
        <Icon size={18} aria-hidden="true" />
      </div>
      <div className="gratitude-reflection-content">
        <h3><SplitTextReveal text={GRATITUDE_SUMMARY_LABELS[index]} delayMs={delayMs + 80} staggerMs={45} /></h3>
        <p className="gratitude-blur-reveal" style={{ animationDelay: `${delayMs + 190}ms` }}>
          {answer.trim() || 'No response was written for this prompt.'}
        </p>
      </div>
    </article>
  );
}

export const GratitudeExperience: React.FC<GratitudeExperienceProps> = ({
  onClose,
  onDraftChange,
}) => {
  const [screen, setScreen] = useState<Screen>('home');
  const [insightTab, setInsightTab] = useState<InsightTab>('overview');
  const [records, setRecords] = useState<GratitudeRecord[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [answers, setAnswers] = useState<[string, string, string]>(EMPTY_ANSWERS);
  const saveInFlight = useRef(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedRecord, setSelectedRecord] = useState<GratitudeRecord | null>(null);
  const [summaryReturnTo, setSummaryReturnTo] = useState<Screen>('home');
  const [reflectionCompleted, setReflectionCompleted] = useState(false);
  const [completionStage, setCompletionStage] = useState<CompletionStage>('complete');
  const [completionRun, setCompletionRun] = useState(0);
  const [calendarMonth, setCalendarMonth] = useState(() => localDateKey(new Date()).slice(0, 7));
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);
  const [answerError, setAnswerError] = useState('');
  const today = localDateKey(new Date());
  const todayRecord = records.find(record => record.date === today) ?? null;
  const selectedDateRecord = selectedCalendarDate
    ? records.find(record => record.date === selectedCalendarDate) ?? null
    : null;
  const monthCells = useMemo(() => getMonthCells(calendarMonth), [calendarMonth]);
  const dateSet = useMemo(() => new Set(records.map(record => record.date)), [records]);
  const currentMonthRecords = records.filter(record => record.date.slice(0, 7) === today.slice(0, 7));
  const reflectionDateRange = useMemo(() => {
    if (!records.length) return null;
    const dates = records.map(record => record.date).sort();
    const format = (date: string) => formatLocalDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
    return dates[0] === dates[dates.length - 1]
      ? format(dates[0])
      : `${format(dates[0])} – ${format(dates[dates.length - 1])}`;
  }, [records]);
  const insightMetrics = useMemo<GratitudeMetric[]>(() => {
    if (!records.length) return [];
    const answerCount = records.reduce((sum, record) => sum + record.answers.filter(answer => answer.trim()).length, 0);
    const monthDays = new Set(currentMonthRecords.map(record => record.date)).size;
    const selfAppreciationCount = records.filter(record => record.answers[2].trim()).length;
    return [
      {
        label: 'Gratitude Practice',
        percentage: Math.round(answerCount / (records.length * GRATITUDE_QUESTIONS.length) * 100),
        detail: `${answerCount} of ${records.length * GRATITUDE_QUESTIONS.length} prompts answered`,
      },
      {
        label: 'Consistency',
        percentage: Math.min(100, Math.round(monthDays / 3 * 100)),
        detail: `${monthDays} reflection ${monthDays === 1 ? 'day' : 'days'} this month`,
      },
      {
        label: 'Self Awareness',
        percentage: Math.round(selfAppreciationCount / records.length * 100),
        detail: `${selfAppreciationCount} of ${records.length} self-appreciation ${records.length === 1 ? 'response' : 'responses'}`,
      },
    ];
  }, [currentMonthRecords, records, today]);
  const hasDraft = !reflectionCompleted && answers.some(answer => answer.trim().length > 0);

  useEffect(() => {
    onDraftChange?.(hasDraft);
  }, [hasDraft, onDraftChange]);

  // Load today's saved entry and full history on mount.
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [todayEntry, history] = await Promise.all([
          getTodayGratitudeEntry(today),
          getGratitudeHistory(),
        ]);
        if (!active) return;
        const loaded: GratitudeRecord[] = history.map(entryToRecord);
        // Ensure today's entry is at the front if present.
        if (todayEntry && !loaded.some(r => r.date === today)) {
          loaded.unshift(entryToRecord(todayEntry));
        }
        setRecords(loaded);
        // Restore today's answers into the writing state so the customer
        // can edit rather than re-enter if they reopen the screen.
        if (todayEntry) {
          setAnswers([todayEntry.entry_one, todayEntry.entry_two, todayEntry.entry_three]);
          setReflectionCompleted(true);
        }
      } catch {
        // Non-fatal: the experience works in-memory if the DB is unavailable.
      } finally {
        if (active) setHistoryLoaded(true);
      }
    };
    void load();
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (screen !== 'completed' || completionRun === 0) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reducedMotion) {
      setCompletionStage('complete');
      return;
    }
    let tickTimer = 0;
    let revealTimer = 0;
    const circleTimer = window.setTimeout(() => {
      setCompletionStage('circle-complete');
      tickTimer = window.setTimeout(() => {
        setCompletionStage('tick');
        revealTimer = window.setTimeout(() => setCompletionStage('complete'), 700);
      }, 650);
    }, 1000);
    return () => {
      window.clearTimeout(circleTimer);
      window.clearTimeout(tickTimer);
      window.clearTimeout(revealTimer);
    };
  }, [completionRun, screen]);

  const goBack = () => {
    setAnswerError('');
    if (screen === 'writing') setScreen('questions');
    else if (screen === 'questions' || screen === 'completed') setScreen('home');
    else if (screen === 'summary') setScreen(summaryReturnTo);
    else if (screen === 'history' || screen === 'insights') setScreen('home');
    else onClose();
  };

  const goToPreviousQuestion = () => {
    setAnswerError('');
    if (questionIndex > 0) setQuestionIndex(index => index - 1);
    else setScreen('questions');
  };

  const openToday = () => {
    if (todayRecord) {
      setSelectedRecord(todayRecord);
      setSummaryReturnTo('home');
      setScreen('summary');
      return;
    }
    setScreen('questions');
  };

  const openSummary = (record: GratitudeRecord, returnTo: Screen) => {
    setSelectedRecord(record);
    setSummaryReturnTo(returnTo);
    setScreen('summary');
  };

  const updateAnswer = (value: string) => {
    setAnswers(current => current.map((answer, index) => index === questionIndex ? value : answer) as [string, string, string]);
    setAnswerError('');
  };

  const goToNextQuestion = () => {
    if (!answers[questionIndex].trim()) {
      setAnswerError('Please add your reflection before continuing.');
      return;
    }
    if (questionIndex < GRATITUDE_QUESTIONS.length - 1) {
      setQuestionIndex(index => index + 1);
      setAnswerError('');
      return;
    }
    saveReflection();
  };

  const saveReflection = () => {
    const firstMissing = answers.findIndex(answer => !answer.trim());
    if (firstMissing !== -1) {
      setQuestionIndex(firstMissing);
      setScreen('writing');
      setAnswerError('Please answer all three questions before saving.');
      return;
    }
    if (answers.some(answer => answer.trim().length > GRATITUDE_ANSWER_LIMIT)) {
      setAnswerError(`Each answer must be ${GRATITUDE_ANSWER_LIMIT} characters or fewer.`);
      return;
    }
    if (saveInFlight.current) return;
    setAnswerError('');
    setSaveError('');
    // Optimistically update local state immediately so the completion
    // animation starts without waiting for the network.
    const optimisticRecord: GratitudeRecord = {
      id: `local-${today}`,
      date: today,
      answers: [answers[0].trim(), answers[1].trim(), answers[2].trim()],
    };
    setRecords(current => [optimisticRecord, ...current.filter(item => item.date !== today)]);
    setSelectedRecord(optimisticRecord);
    setReflectionCompleted(true);
    setCompletionStage('loading');
    setCompletionRun(run => run + 1);
    setScreen('completed');
    onDraftChange?.(false);
    // Persist to DB in the background. On success, replace the optimistic
    // record with the real one (so entryId is available for future edits).
    saveInFlight.current = true;
    const existingEntry = records.find(r => r.date === today);
    const input = {
      entry_one: answers[0].trim(),
      entry_two: answers[1].trim(),
      entry_three: answers[2].trim(),
    };
    const persist = existingEntry?.entryId
      ? updateGratitudeEntry(existingEntry.entryId, input)
      : saveGratitudeEntry(today, input);
    persist
      .then(saved => {
        const persisted = entryToRecord(saved);
        setRecords(current => [persisted, ...current.filter(item => item.date !== today)]);
        setSelectedRecord(prev => prev?.date === today ? persisted : prev);
      })
      .catch(() => {
        setSaveError('Your reflection was saved on this device but could not be stored to your account. It will be available this visit.');
      })
      .finally(() => { saveInFlight.current = false; });
  };

  const currentMonthLabel = useMemo(() => {
    const [year, month] = calendarMonth.split('-').map(Number);
    return MONTH_LABEL.format(new Date(year, month - 1, 1));
  }, [calendarMonth]);

  const changeMonth = (amount: number) => {
    const [year, month] = calendarMonth.split('-').map(Number);
    const next = new Date(year, month - 1 + amount, 1);
    const key = `${next.getFullYear().toString().padStart(4, '0')}-${(next.getMonth() + 1).toString().padStart(2, '0')}`;
    setCalendarMonth(key);
    setSelectedCalendarDate(null);
  };

  const renderHeader = (title: string, subtitle?: string) => (
    <header className="gratitude-topbar">
      {screen === 'home'
        ? <span className="gratitude-topbar-spacer" aria-hidden="true" />
        : <button type="button" className="gratitude-icon-button gratitude-blur-reveal" style={{ animationDelay: '0ms' }} onClick={goBack} aria-label="Go back">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>}
      <div className="gratitude-topbar-title">
        <Flower2 className="gratitude-blur-reveal" style={{ animationDelay: '30ms' }} size={18} strokeWidth={1.2} aria-hidden="true" />
        <span><SplitTextReveal text={title} delayMs={80} staggerMs={55} /></span>
        {subtitle && <small><SplitTextReveal text={subtitle} mode={subtitle.includes('\n') ? 'line' : 'word'} delayMs={180} staggerMs={45} /></small>}
      </div>
      <button type="button" className="gratitude-icon-button gratitude-blur-reveal" style={{ animationDelay: '90ms' }} onClick={onClose} aria-label="Close gratitude">
        <X size={19} aria-hidden="true" />
      </button>
    </header>
  );

  const renderHome = () => (
    <>
      <div className="gratitude-home-hero">
        <img className="gratitude-hero-art gratitude-art-reveal" src="/lot1.webp" alt="" />
        <div className="gratitude-hero-copy">
          <h1 aria-label="Gratitude"><span aria-hidden="true"><TextWizard text="Gratitude" variant="navigation" active /></span></h1>
          <p className="gratitude-home-subtitle">
            <TextWizard text="A practice of thankfulness," variant="cinematic" delay={0.82} duration={0.5} />
            <TextWizard text="awareness and inner contentment." variant="cinematic" delay={1.05} duration={0.5} />
          </p>
        </div>
        <button type="button" className="gratitude-icon-button gratitude-home-close gratitude-blur-reveal"
          style={{ animationDelay: '1450ms' }} onClick={onClose} aria-label="Close gratitude">
          <X size={19} aria-hidden="true" />
        </button>
      </div>
      <section className="gratitude-prompt-card gratitude-blur-reveal" style={{ animationDelay: '1580ms' }}>
        <div className="gratitude-prompt-heading gratitude-blur-reveal" style={{ animationDelay: '1650ms' }}><Quote size={17} aria-hidden="true" /><span>Today's Prompt</span></div>
        <p className="gratitude-prompt-copy">
          <TextWizard text="What is one blessing in your life today" variant="cinematic" delay={1.78} duration={0.5} />
          <TextWizard text="that you often take for granted?" variant="cinematic" delay={1.98} duration={0.5} />
        </p>
        <span className="gratitude-private-note"><Heart size={13} aria-hidden="true" /> Your reflections are saved to your account.</span>
      </section>
      <button type="button" className="gratitude-primary-button gratitude-blur-reveal" style={{ animationDelay: '2350ms' }} onClick={openToday}>
        {todayRecord ? 'View Today’s Reflection' : 'Start Today’s Gratitude'}
        <ArrowRight size={18} aria-hidden="true" />
      </button>
      <button type="button" className="gratitude-secondary-button gratitude-blur-reveal" style={{ animationDelay: '2480ms' }} onClick={() => setScreen('history')}>
        <BookOpen size={17} aria-hidden="true" /> My Reflections
      </button>
      <p className="gratitude-home-footnote gratitude-blur-reveal" style={{ animationDelay: '2610ms' }}>Three thoughtful questions. Your reflections are saved to your account.</p>
    </>
  );

  const renderQuestions = () => (
    <>
      {renderHeader('Today’s Gratitude', 'Reflect on these questions\nand write from your heart.')}
      <section className="gratitude-page-body">
        <div className="gratitude-question-list">
          {GRATITUDE_QUESTIONS.map((question, index) => (
            <button type="button" className="gratitude-question-card" key={question}
              onClick={() => { setQuestionIndex(index); setScreen('writing'); }}>
              <span className="gratitude-question-number gratitude-blur-reveal" style={{ animationDelay: `${300 + index * 190}ms` }}>
                <GratitudeQuestionIcon index={index} />
              </span>
              <span className="gratitude-question-text">
                <SplitTextReveal text={`${index + 1}. ${question}`} delayMs={390 + index * 190} staggerMs={35} />
              </span>
              {answers[index].trim()
                ? <Check className="gratitude-question-check" size={18} aria-label="Answered" />
                : <ArrowRight className="gratitude-question-arrow gratitude-blur-reveal" style={{ animationDelay: `${560 + index * 190}ms` }} size={17} aria-hidden="true" />}
            </button>
          ))}
        </div>
        <button type="button" className="gratitude-primary-button gratitude-blur-reveal" style={{ animationDelay: '1050ms' }} onClick={() => { setQuestionIndex(0); setScreen('writing'); }}>
          Begin Writing <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>
    </>
  );

  const renderWriting = () => (
    <>
      {renderHeader('Today’s Gratitude', `${questionIndex + 1} of ${GRATITUDE_QUESTIONS.length}`)}
      <section key={`question-${questionIndex}`} className="gratitude-page-body gratitude-writing-body">
        <div className="gratitude-writing-progress gratitude-blur-reveal" style={{ animationDelay: '0ms' }} role="progressbar"
          aria-label="Reflection progress" aria-valuemin={1} aria-valuemax={3} aria-valuenow={questionIndex + 1}>
          {GRATITUDE_QUESTIONS.map((question, index) => (
            <span key={question} className={index <= questionIndex ? 'is-active' : ''} />
          ))}
        </div>
        <div className="gratitude-writing-prompt gratitude-blur-reveal" style={{ animationDelay: '100ms' }}>
          <GratitudeQuestionIcon index={questionIndex} />
          <h1 className="gratitude-writing-question">
            <SplitTextReveal text={GRATITUDE_QUESTIONS[questionIndex]} delayMs={180} staggerMs={55} />
          </h1>
        </div>
        <p className="gratitude-writing-guidance gratitude-blur-reveal" style={{ animationDelay: '360ms' }}>Take a breath, then write in your own words.</p>
        <label className="gratitude-answer-label gratitude-visually-hidden" htmlFor="gratitude-answer">Your reflection</label>
        <textarea
          id="gratitude-answer"
          className="gratitude-answer-input gratitude-blur-reveal"
          style={{ animationDelay: '430ms' }}
          value={answers[questionIndex]}
          onChange={event => updateAnswer(event.target.value)}
          maxLength={GRATITUDE_ANSWER_LIMIT}
          rows={5}
          placeholder="Write your thoughts here..."
          aria-describedby={answerError ? 'gratitude-answer-error gratitude-answer-count' : 'gratitude-answer-count'}
          autoComplete="off"
        />
        <div className="gratitude-answer-meta gratitude-blur-reveal" style={{ animationDelay: '540ms' }}>
          {answerError
            ? <p id="gratitude-answer-error" className="gratitude-inline-error" role="alert">{answerError}</p>
            : <span />}
          <span id="gratitude-answer-count">{answers[questionIndex].length}/{GRATITUDE_ANSWER_LIMIT}</span>
        </div>
        <div className="gratitude-writing-actions gratitude-blur-reveal" style={{ animationDelay: '640ms' }}>
          <button type="button" className="gratitude-secondary-button" onClick={goToPreviousQuestion}>
            <ArrowLeft size={17} aria-hidden="true" /> Back
          </button>
          <button type="button" className="gratitude-primary-button" onClick={goToNextQuestion}>
            {questionIndex === GRATITUDE_QUESTIONS.length - 1 ? 'Save Reflection' : 'Next'}
            {questionIndex === GRATITUDE_QUESTIONS.length - 1 ? <Check size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
          </button>
        </div>
      </section>
    </>
  );

  const renderCompleted = () => (
    <>
      <section className="gratitude-page-body gratitude-completed-body">
        <div className={`gratitude-completion-mark is-${completionStage}`} data-stage={completionStage}
          role="status" aria-label={completionStage === 'complete' ? 'Gratitude completed' : `Gratitude completion ${completionStage}`}>
          <svg className="gratitude-completion-ring" viewBox="0 0 120 120" aria-hidden="true">
            <circle className="gratitude-completion-ring-track" cx="60" cy="60" r="49" />
            <circle className="gratitude-completion-ring-progress" cx="60" cy="60" r="49" />
          </svg>
          {(completionStage === 'tick' || completionStage === 'complete') && (
            <svg className="gratitude-completion-tick" viewBox="0 0 48 48" aria-hidden="true">
              <path d="M10 25.5 20 35l18-22" />
            </svg>
          )}
        </div>
        {completionStage === 'complete' && (
          <>
            <p className="gratitude-eyebrow gratitude-blur-reveal" style={{ animationDelay: '0ms' }}>A MOMENT WELL KEPT</p>
            <h1 className="gratitude-blur-reveal" style={{ animationDelay: '110ms' }}>Gratitude Completed</h1>
            <p className="gratitude-completed-copy gratitude-blur-reveal" style={{ animationDelay: '220ms' }}>
              Thank you for taking a quiet moment to notice what matters. Your reflection has been saved to your account.
            </p>
            {saveError && <p className="gratitude-inline-error gratitude-blur-reveal" role="alert" style={{ animationDelay: '280ms' }}>{saveError}</p>}
            <button type="button" className="gratitude-primary-button gratitude-blur-reveal" style={{ animationDelay: '330ms' }} onClick={() => {
              if (selectedRecord) openSummary(selectedRecord, 'completed');
            }}>
              View My Reflection <ArrowRight size={18} aria-hidden="true" />
            </button>
            <button type="button" className="gratitude-text-button gratitude-blur-reveal" style={{ animationDelay: '440ms' }} onClick={() => setScreen('home')}>Return to Gratitude</button>
          </>
        )}
      </section>
    </>
  );

  const renderSummary = () => (
    <>
      {renderHeader('My Reflection', selectedRecord ? formatLocalDate(selectedRecord.date) : undefined)}
      <section className="gratitude-page-body">
        <div className="gratitude-section-intro gratitude-blur-reveal">
          <span className="gratitude-eyebrow">A MOMENT TO REMEMBER</span>
          <h1><SplitTextReveal text={selectedRecord ? formatLocalDate(selectedRecord.date) : 'Reflection'} staggerMs={70} /></h1>
          <p>These are the words from this reflection.</p>
        </div>
        <div className="gratitude-reflection-list">
          {(selectedRecord?.answers ?? EMPTY_ANSWERS).map((answer, index) => (
            <div key={GRATITUDE_QUESTIONS[index]}>
              <ReflectionCard index={index} answer={answer} delayMs={index * 240} />
            </div>
          ))}
        </div>
        <button type="button" className="gratitude-secondary-button" onClick={goBack}>
          <ArrowLeft size={17} aria-hidden="true" /> Back
        </button>
      </section>
    </>
  );

  const renderHistory = () => (
    <>
      {renderHeader('My Reflections', `${records.length} ${records.length === 1 ? 'reflection' : 'reflections'}`)}
      <section className="gratitude-page-body">
        <div className="gratitude-section-intro gratitude-blur-reveal" style={{ animationDelay: '100ms' }}>
          <span className="gratitude-eyebrow">YOUR PRIVATE JOURNEY</span>
          <h1><SplitTextReveal text="Reflection History" delayMs={170} staggerMs={75} /></h1>
          <p>Choose a highlighted day to revisit a reflection.</p>
        </div>
        <div className="gratitude-calendar gratitude-blur-reveal" style={{ animationDelay: '200ms' }}>
          <div className="gratitude-calendar-heading">
            <button type="button" className="gratitude-calendar-nav" onClick={() => changeMonth(-1)} aria-label="Previous month">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <h2>{currentMonthLabel}</h2>
            <button type="button" className="gratitude-calendar-nav" onClick={() => changeMonth(1)} aria-label="Next month">
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="gratitude-calendar-grid gratitude-calendar-weekdays" aria-hidden="true">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}
          </div>
          <div className="gratitude-calendar-grid">
            {monthCells.map((day, index) => {
              if (!day) return <span className="gratitude-calendar-empty" key={`empty-${index}`} />;
              const date = `${calendarMonth}-${day.toString().padStart(2, '0')}`;
              const hasEntry = dateSet.has(date);
              return <button type="button" key={date}
                className={`gratitude-calendar-day gratitude-blur-reveal${hasEntry ? ' has-entry' : ''}${date === selectedCalendarDate ? ' is-selected' : ''}${date === today ? ' is-today' : ''}`}
                style={{ animationDelay: `${index * 22}ms` }}
                aria-label={`${formatLocalDate(date)}${hasEntry ? ', reflection saved' : ''}`}
                aria-pressed={date === selectedCalendarDate}
                onClick={() => setSelectedCalendarDate(date)}>
                {day}
                {hasEntry && <i aria-hidden="true" />}
              </button>;
            })}
          </div>
          <div className="gratitude-calendar-legend"><span /> Reflection saved</div>
        </div>
        {selectedCalendarDate && (
          <div className="gratitude-selected-date">
            <p>{selectedDateRecord
              ? `A reflection is saved for ${formatLocalDate(selectedCalendarDate)}.`
              : `No reflection found for ${formatLocalDate(selectedCalendarDate)}.`}</p>
            {selectedDateRecord && <button type="button" className="gratitude-inline-link"
              onClick={() => openSummary(selectedDateRecord, 'history')}>View reflection <ArrowRight size={15} aria-hidden="true" /></button>}
          </div>
        )}
        <button type="button" className="gratitude-secondary-button gratitude-blur-reveal" style={{ animationDelay: '300ms' }} onClick={() => { setInsightTab('entries'); setScreen('insights'); }}>
          <NotebookPen size={17} aria-hidden="true" /> All Reflections
        </button>
        {!historyLoaded && <p className="gratitude-empty-note gratitude-blur-reveal" style={{ animationDelay: '400ms' }}>Loading your reflections…</p>}
        {historyLoaded && records.length === 0 && <p className="gratitude-empty-note gratitude-blur-reveal" style={{ animationDelay: '400ms' }}>Your reflections will appear here after you complete one.</p>}
      </section>
    </>
  );

  const renderInsights = () => (
    <>
      {renderHeader('Gratitude Insights')}
      <section className="gratitude-page-body">
        <div className="gratitude-insight-tabs gratitude-blur-reveal" style={{ animationDelay: '0ms' }} role="tablist" aria-label="Reflection insights">
          {([
            ['overview', 'Overview'],
            ['entries', 'Entries'],
            ['themes', 'Themes'],
          ] as const).map(([tab, label]) => (
            <button type="button" key={tab} role="tab" aria-selected={insightTab === tab}
              className={insightTab === tab ? 'is-active' : ''} onClick={() => setInsightTab(tab)}>{label}</button>
          ))}
        </div>
        <div className="gratitude-insights-art gratitude-art-reveal">
          <img src="/lot2.webp" alt="" />
        </div>
        <p className="gratitude-insights-story-caption gratitude-blur-reveal" style={{ animationDelay: '100ms' }}>
          Your journey, gathered in one place
        </p>
        <div className="gratitude-insights-card gratitude-blur-reveal" style={{ animationDelay: '130ms' }}>
          {insightTab === 'overview' && (
            <div className="gratitude-insight-content" role="tabpanel">
              <h1><SplitTextReveal text="All Reflections" delayMs={130} staggerMs={75} /></h1>
              <p className="gratitude-insight-description">{reflectionDateRange
                ? `Reflections from ${reflectionDateRange}.`
                : 'Your reflections will appear here after you complete one.'}</p>
              {insightMetrics.length > 0
                ? <div className="gratitude-metrics">
                  {insightMetrics.map((metric, index) => (
                    <div key={metric.label}>
                      <AnimatedProgressMetric metric={metric} delayMs={index * 950} />
                    </div>
                  ))}
                </div>
                : <div className="gratitude-insight-empty">
                  <Flower2 size={24} strokeWidth={1.2} aria-hidden="true" />
                  <p>Your personal insights will appear after you complete a reflection.</p>
                </div>}
              <p className="gratitude-insight-summary">
                <CalendarDays size={17} aria-hidden="true" />
                <span>{records.length
                  ? `You have completed ${records.length} ${records.length === 1 ? 'reflection' : 'reflections'}.`
                  : 'No reflection data is available yet; no percentages are shown.'}</span>
              </p>
            </div>
          )}
          {insightTab === 'entries' && (
            <div className="gratitude-insight-content" role="tabpanel">
              <h1><SplitTextReveal text="All Reflections" delayMs={130} staggerMs={75} /></h1>
              {records.length > 0
                ? <div className="gratitude-entry-list">{records.map((record, index) => (
                  <button type="button" className="gratitude-entry-row gratitude-blur-reveal" style={{ animationDelay: `${index * 130}ms` }} key={record.id}
                    onClick={() => openSummary(record, 'insights')}>
                    <span className="gratitude-entry-date">{formatLocalDate(record.date, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                    <span className="gratitude-entry-preview">{record.answers[0].trim() || 'Reflection completed'}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ))}</div>
                : <p className="gratitude-empty-note">No reflections found.</p>}
            </div>
          )}
          {insightTab === 'themes' && (
            <div className="gratitude-insight-content" role="tabpanel">
              <h1><SplitTextReveal text="Themes in Your Practice" delayMs={130} staggerMs={65} /></h1>
              <p className="gratitude-insight-description">Prompt-based counts from your saved answers. No automated interpretation is applied.</p>
              <div className="gratitude-theme-list">
                {([
                  { index: 0, title: 'Everyday blessings', icon: Sun, description: 'What you are grateful for today.' },
                  { index: 1, title: 'People you appreciate', icon: Users, description: 'The people you chose to recognize.' },
                  { index: 2, title: 'Self-appreciation', icon: Heart, description: 'Qualities you appreciate in yourself.' },
                ] as const).map((theme, index) => {
                  const Icon = theme.icon;
                  const count = records.filter(record => record.answers[theme.index].trim()).length;
                  return <article className="gratitude-theme-card gratitude-blur-reveal" style={{ animationDelay: `${index * 150}ms` }} key={theme.title}>
                    <span className="gratitude-theme-icon"><Icon size={18} aria-hidden="true" /></span>
                    <div><h2>{theme.title}</h2><p>{theme.description}</p></div>
                    <strong>{count}</strong>
                  </article>;
                })}
              </div>
            </div>
          )}
        </div>
        <button type="button" className="gratitude-text-button" onClick={() => setScreen('history')}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to reflection history
        </button>
      </section>
    </>
  );

  return (
    <div className="gratitude-experience" role="dialog" aria-modal="false" aria-label="Gratitude reflection">
      <div className="gratitude-experience-inner">
        <main key={screen} className="gratitude-screen-content">
          {screen === 'home' && renderHome()}
          {screen === 'questions' && renderQuestions()}
          {screen === 'writing' && renderWriting()}
          {screen === 'completed' && renderCompleted()}
          {screen === 'summary' && renderSummary()}
          {screen === 'history' && renderHistory()}
          {screen === 'insights' && renderInsights()}
        </main>
      </div>
    </div>
  );
};
