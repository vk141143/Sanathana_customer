import { randomUUID } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { categories, type ConfirmedCompletion } from '../../src/services/sadhana/integration/contracts';
import { parseActivity } from '../../src/services/sadhana/integration/validators';
import { dateInTimezone, isTimezone } from '../../src/services/sadhana/integration/timezone';
import { LEVELS } from '../../src/services/sadhana/progressConfig';
import { newUnlocks, projectProgress } from './projection';
import { SadhanaError, type AcceptedActivity, type RewardConfiguration, type SadhanaRepository, type ValidatedSource, type VerifiedCustomer } from './contract';

/** Server-only verifier. No account UID, issuer or service credential comes from the body. */
export async function verifySadhanaCustomer(token: string): Promise<VerifiedCustomer> {
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.VITE_FIREBASE_PROJECT_ID;
  if (!projectId) throw new SadhanaError('AUTH_UNAVAILABLE', 'Sign-in verification is not configured.', 503);
  const app = getApps().find(item => item.name === 'sadhana') ?? initializeApp({ projectId }, 'sadhana');
  try {
    const decoded = await getAuth(app).verifyIdToken(token, true);
    if (!decoded.uid || decoded.aud !== projectId || decoded.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Invalid principal.');
    return { uid: decoded.uid, firebaseProjectId: projectId };
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code && !['auth/argument-error', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token', 'auth/user-disabled', 'auth/user-not-found'].includes(code)) throw new SadhanaError('AUTH_UNAVAILABLE', 'Sign-in verification is temporarily unavailable.', 503);
    throw new SadhanaError('AUTH_INVALID', 'Sign in again to confirm this activity.', 401);
  }
}
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const integer = (v: unknown) => finite(v) && Number.isSafeInteger(v);
function configurationValid(config: RewardConfiguration): void {
  if (!config.approved) throw new SadhanaError('CONFIGURATION_UNAPPROVED', 'Reward rules have not been approved.', 503);
  if (!config.version || !integer(config.minimumXp) || !integer(config.dailyAwardLimit) || config.dailyAwardLimit < 1 ||
      !integer(config.averageWindowDays) || config.averageWindowDays < 1 || config.averageWindowDays > 1000 ||
      config.mantraMinimumRatio !== 0.8 ||
      config.meditationMinimumRatio !== null && (!finite(config.meditationMinimumRatio) || config.meditationMinimumRatio <= 0 || config.meditationMinimumRatio > 1) ||
      ![null, 'verse', 'chapter'].includes(config.readingRewardUnit) ||
      categories.some(category => config.baseXp[category] !== null && !integer(config.baseXp[category])) ||
      config.levels.length !== 10 || config.levels.some((level, i) => level.level !== LEVELS[i].level || level.name !== LEVELS[i].name || level.requiredXp !== LEVELS[i].xpRequired || !integer(level.consistencyDays) || !finite(level.averagePercent) || level.averagePercent > 100 || !finite(config.multipliers[level.level])) ||
      new Set(config.eternal.map(item => item.code)).size !== config.eternal.length || config.eternal.some(item => !item.code || !item.name || !integer(item.days) || item.days < 1 || item.averagePercent !== null && (!finite(item.averagePercent) || item.averagePercent > 100))) {
    throw new SadhanaError('CONFIGURATION_INVALID', 'Reward configuration is invalid.', 503);
  }
}
function eligible(source: ValidatedSource, config: RewardConfiguration): void {
  if (!source.closed || source.provenance !== 'trusted_session' || !source.legacyRewardsReconciled) throw new SadhanaError('SOURCE_UNVERIFIED', 'This activity does not yet have verified completion evidence.');
  const metrics = [source.plannedSeconds, source.verifiedActiveSeconds, source.targetRepetitions, source.verifiedRepetitions, source.mediaDurationSeconds, source.verifiedListenedSeconds, source.requiredEntries, source.validatedEntries];
  if (metrics.some(v => !finite(v))) throw new SadhanaError('SOURCE_INVALID', 'Invalid trusted session measurements.', 503);
  let qualifies = false;
  switch (source.category) {
    case 'meditation':
      if (config.meditationMinimumRatio === null) throw new SadhanaError('RULE_UNAPPROVED', 'Meditation eligibility is awaiting approval.', 503);
      qualifies = source.method === 'duration' && source.plannedSeconds > 0 && source.verifiedActiveSeconds / source.plannedSeconds >= config.meditationMinimumRatio; break;
    case 'japa': qualifies = source.method === 'repetitions' && Number.isSafeInteger(source.targetRepetitions) && Number.isSafeInteger(source.verifiedRepetitions) && source.targetRepetitions > 0 && source.verifiedRepetitions >= source.targetRepetitions; break;
    case 'mantra': qualifies = source.method === 'listening' && source.mediaDurationSeconds > 0 && source.verifiedListenedSeconds / source.mediaDurationSeconds >= config.mantraMinimumRatio; break;
    case 'gratitude': qualifies = source.method === 'entries' && Number.isSafeInteger(source.requiredEntries) && Number.isSafeInteger(source.validatedEntries) && source.requiredEntries > 0 && source.validatedEntries >= source.requiredEntries; break;
    case 'scripture_reading':
      if (config.readingRewardUnit === null) throw new SadhanaError('RULE_UNAPPROVED', 'Reading rewards are awaiting approval.', 503);
      qualifies = source.method === 'reading' && source.verifiedReadingUnits.length > 0 && source.verifiedReadingUnits.every(unit => unit.kind === config.readingRewardUnit && !!unit.chapterId && (unit.kind !== 'verse' || !!unit.verseId)); break;
  }
  if (!qualifies) throw new SadhanaError('NOT_ELIGIBLE', 'The verified activity has not met its completion requirement.');
}
const unitKey = (unit: ValidatedSource['verifiedReadingUnits'][number]) => JSON.stringify([unit.kind, unit.chapterId, unit.kind === 'verse' ? unit.verseId : null]);

/** Authoritative algorithm, UNMOUNTED. No production repository is implemented.
 * Tests use an explicitly fake transactional repository, never Supabase.
 */
export function createSadhanaProcessor(repository: SadhanaRepository | null, verify = verifySadhanaCustomer) {
  return {
    async submit(authorization: string | undefined, raw: unknown): Promise<ConfirmedCompletion> {
      const token = authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (!token) throw new SadhanaError('AUTH_REQUIRED', 'Sign in to confirm this activity.', 401);
      const customer = await verify(token);
      if (!customer.uid || !customer.firebaseProjectId) throw new SadhanaError('AUTH_INVALID', 'Invalid customer identity.', 401);
      const request = parseActivity(raw);
      if (request.actor.uid !== customer.uid) throw new SadhanaError('IDENTITY_MISMATCH', 'Activity belongs to another account.', 403);
      if (!repository) throw new SadhanaError('DATABASE_CONTRACT_UNVERIFIED', 'Reward confirmation is not available until the database contract is verified.', 503);
      return repository.transaction(customer, async tx => {
        const prior = await tx.findRequest(request.idempotencyKey);
        if (prior) {
          if (prior.sourceKind !== request.sourceKind || prior.sourceId !== request.sourceSessionId || prior.practiceId !== request.practiceId || prior.category !== request.category) throw new SadhanaError('IDEMPOTENCY_CONFLICT', 'This request key belongs to a different activity.', 409);
          return { ...prior.response, replayed: true };
        }
        const source = await tx.loadSource(request.sourceKind, request.sourceSessionId);
        if (!source || source.firebaseUid !== customer.uid) throw new SadhanaError('SOURCE_NOT_FOUND', 'Activity not found for this account.', 404);
        if (source.kind !== request.sourceKind || source.id !== request.sourceSessionId || source.practiceId !== request.practiceId || source.category !== request.category) throw new SadhanaError('SOURCE_MISMATCH', 'Activity mapping does not match the saved source.');
        const priorSource = await tx.findSourceResult(source.kind, source.id);
        if (priorSource) { await tx.bindRequest(request, priorSource); return { ...priorSource, replayed: true }; }
        configurationValid(tx.configuration);
        eligible(source, tx.configuration);
        if (!isTimezone(tx.timezone) || !Number.isFinite(Date.parse(tx.now))) throw new SadhanaError('TIMEZONE_UNVERIFIED', 'Saved timezone and server time must be verified.', 503);
        const history = await tx.loadHistory();
        if (!integer(history.openingXp) || !integer(history.highestUnlockedLevel) || history.highestUnlockedLevel < 1 || history.highestUnlockedLevel > 10) throw new SadhanaError('HISTORY_INVALID', 'Historical balance must be reconciled.', 503);
        const before = projectProgress(customer, history, tx.configuration, tx.now, tx.timezone);
        const localDate = dateInTimezone(tx.now, tx.timezone);
        if (source.category === 'scripture_reading') {
          const recorded = new Set(history.activities.flatMap(item => item.readingUnits.map(unitKey)));
          if (new Set(source.verifiedReadingUnits.map(unitKey)).size !== source.verifiedReadingUnits.length || source.verifiedReadingUnits.some(unit => recorded.has(unitKey(unit)))) throw new SadhanaError('READING_ALREADY_RECORDED', 'A reading unit has already been credited.');
        }
        const base = tx.configuration.baseXp[source.category];
        if (base === null) throw new SadhanaError('RULE_UNAPPROVED', 'XP for this activity is awaiting approval.', 503);
        const awardsToday = history.activities.filter(item => item.localDate === localDate && item.category === source.category && item.xp > 0).length;
        const xp = awardsToday >= tx.configuration.dailyAwardLimit || base === 0 ? 0 : Math.max(tx.configuration.minimumXp, Math.round(base * tx.configuration.multipliers[before.currentLevel]));
        if (!Number.isSafeInteger(xp)) throw new SadhanaError('CONFIGURATION_INVALID', 'XP exceeds the supported range.', 503);
        const id = randomUUID();
        const activity: AcceptedActivity = { id, firebaseUid: customer.uid, sourceKind: source.kind, sourceId: source.id, practiceId: source.practiceId, category: source.category,
          acceptedAt: tx.now, timezone: tx.timezone, localDate, minutes: source.verifiedActiveSeconds / 60,
          readingUnits: source.category === 'scripture_reading' ? structuredClone(source.verifiedReadingUnits) : [], xp, configurationVersion: tx.configuration.version };
        const snapshot = projectProgress(customer, { ...history, activities: [...history.activities, activity] }, tx.configuration, tx.now, tx.timezone);
        const achievements = newUnlocks(snapshot, tx.configuration);
        snapshot.achievements.push(...achievements);
        const response: ConfirmedCompletion = { status: 'confirmed', submissionId: id, replayed: false,
          award: xp > 0 ? { xpEventId: id, xpAwarded: xp, lifetimeXp: snapshot.lifetimeXp, dailyXp: snapshot.daily.find(day => day.date === localDate)!.xp } : null,
          localPracticeDate: localDate, timezone: tx.timezone, progressRevision: snapshot.revision, newlyUnlockedAchievementIds: achievements.map(item => item.id) };
        await tx.commit({ request, activity, snapshot, newAchievements: achievements, response,
          event: { id, customer, sourceKind: source.kind, sourceId: source.id, practiceId: source.practiceId, category: source.category,
            idempotencyKey: request.idempotencyKey, xp, configurationVersion: tx.configuration.version, acceptedAt: tx.now, timezone: tx.timezone, localDate } });
        return response;
      });
    },
  };
}
