// =============================================================================
// GRATITUDE ENTRIES SERVICE
// File: src/services/sadhana/gratitudeEntries.ts
//
// Persists the three-question Gratitude reflection to public.gratitude_entries.
// Identity: customer_id = auth.uid() (Supabase Auth UUID).
// One entry per customer per day. Saving the same day overwrites via upsert.
// =============================================================================

import { getCustomerSupabase } from '../../lib/customerSupabase';
import { resolveCanonicalCustomer } from '../../lib/auth';

export const GRATITUDE_ENTRY_LIMIT = 500;

export interface GratitudeEntry {
  id: string;
  customer_id: string;
  gratitude_date: string; // 'YYYY-MM-DD'
  entry_one: string;
  entry_two: string;
  entry_three: string;
  created_at: string;
  updated_at: string;
}

export interface GratitudeEntryInput {
  entry_one: string;
  entry_two: string;
  entry_three: string;
}

const ENTRY_COLUMNS = 'id,customer_id,gratitude_date,entry_one,entry_two,entry_three,created_at,updated_at';

function isGratitudeEntry(value: unknown): value is GratitudeEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    typeof row.customer_id === 'string' &&
    typeof row.gratitude_date === 'string' &&
    typeof row.entry_one === 'string' &&
    typeof row.entry_two === 'string' &&
    typeof row.entry_three === 'string' &&
    typeof row.created_at === 'string' &&
    typeof row.updated_at === 'string'
  );
}

function parseEntry(value: unknown): GratitudeEntry {
  if (!isGratitudeEntry(value)) throw new Error('Gratitude storage returned an unexpected row shape.');
  return value;
}

function validateInput(input: GratitudeEntryInput): void {
  const fields: Array<keyof GratitudeEntryInput> = ['entry_one', 'entry_two', 'entry_three'];
  for (const field of fields) {
    const value = input[field].trim();
    if (value.length === 0) throw new Error('Please answer all three questions before saving.');
    if (input[field].length > GRATITUDE_ENTRY_LIMIT) {
      throw new Error(`Each answer must be ${GRATITUDE_ENTRY_LIMIT} characters or fewer.`);
    }
  }
}

async function requireCustomerId(): Promise<string> {
  const identity = await resolveCanonicalCustomer();
  if (!identity) throw new Error('Sign in to save your Gratitude reflection.');
  return identity.customerId;
}

/**
 * Returns today's entry for the signed-in customer, or null if none exists.
 * "Today" is the local calendar date in YYYY-MM-DD format.
 */
export async function getTodayGratitudeEntry(todayDate: string): Promise<GratitudeEntry | null> {
  const customerId = await requireCustomerId();
  const db = getCustomerSupabase();
  const { data, error } = await db
    .from('gratitude_entries')
    .select(ENTRY_COLUMNS)
    .eq('customer_id', customerId)
    .eq('gratitude_date', todayDate)
    .maybeSingle();
  if (error) throw new Error(`Gratitude entry could not be loaded (${error.code ?? 'database error'}).`);
  if (data === null) return null;
  const entry = parseEntry(data);
  if (entry.customer_id !== customerId) throw new Error('Gratitude entry did not match the signed-in account.');
  return entry;
}

/**
 * Returns all entries for the signed-in customer, newest first.
 * Page size: 100. Sufficient for the history/insights screens.
 */
export async function getGratitudeHistory(): Promise<GratitudeEntry[]> {
  const customerId = await requireCustomerId();
  const db = getCustomerSupabase();
  const { data, error } = await db
    .from('gratitude_entries')
    .select(ENTRY_COLUMNS)
    .eq('customer_id', customerId)
    .order('gratitude_date', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Gratitude history could not be loaded (${error.code ?? 'database error'}).`);
  const rows = Array.isArray(data) ? data.map(parseEntry) : [];
  if (rows.some(row => row.customer_id !== customerId)) {
    throw new Error('Gratitude history did not match the signed-in account.');
  }
  return rows;
}

/**
 * Saves (or overwrites) the reflection for the given date.
 * Uses upsert on (customer_id, gratitude_date) so re-saving the same day
 * updates the existing row rather than creating a duplicate.
 */
export async function saveGratitudeEntry(
  todayDate: string,
  input: GratitudeEntryInput,
): Promise<GratitudeEntry> {
  validateInput(input);
  const customerId = await requireCustomerId();
  const db = getCustomerSupabase();
  const { data, error } = await db
    .from('gratitude_entries')
    .upsert(
      {
        customer_id: customerId,
        gratitude_date: todayDate,
        entry_one: input.entry_one.trim(),
        entry_two: input.entry_two.trim(),
        entry_three: input.entry_three.trim(),
      },
      { onConflict: 'customer_id,gratitude_date' },
    )
    .select(ENTRY_COLUMNS)
    .single();
  if (error) throw new Error(`Gratitude reflection could not be saved (${error.code ?? 'database error'}).`);
  const entry = parseEntry(data);
  if (entry.customer_id !== customerId) throw new Error('Saved Gratitude entry did not match the signed-in account.');
  return entry;
}

/**
 * Updates an existing entry by ID. Verifies ownership via RLS and explicit
 * customer_id check. Only the three text fields can be changed.
 */
export async function updateGratitudeEntry(
  entryId: string,
  input: GratitudeEntryInput,
): Promise<GratitudeEntry> {
  validateInput(input);
  const customerId = await requireCustomerId();
  const db = getCustomerSupabase();
  const { data, error } = await db
    .from('gratitude_entries')
    .update({
      entry_one: input.entry_one.trim(),
      entry_two: input.entry_two.trim(),
      entry_three: input.entry_three.trim(),
    })
    .eq('id', entryId)
    .eq('customer_id', customerId)
    .select(ENTRY_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(`Gratitude reflection could not be updated (${error.code ?? 'database error'}).`);
  if (!data) throw new Error('Gratitude entry was not found or does not belong to this account.');
  const entry = parseEntry(data);
  if (entry.customer_id !== customerId) throw new Error('Updated Gratitude entry did not match the signed-in account.');
  return entry;
}

/**
 * Deletes an entry by ID. Verifies ownership via RLS and explicit customer_id.
 */
export async function deleteGratitudeEntry(entryId: string): Promise<void> {
  const customerId = await requireCustomerId();
  const db = getCustomerSupabase();
  const { error } = await db
    .from('gratitude_entries')
    .delete()
    .eq('id', entryId)
    .eq('customer_id', customerId);
  if (error) throw new Error(`Gratitude entry could not be deleted (${error.code ?? 'database error'}).`);
}
