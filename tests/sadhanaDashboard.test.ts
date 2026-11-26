import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMonthCalendar, dateInTimezone, shiftDate, shiftMonth, weightedCompletion } from '../src/components/sadhana/dashboard';

test('daily weighted completion uses the existing 35/35/20/10 model and 60% threshold', () => {
  assert.deepEqual(weightedCompletion({ meditation: true, japa: true, mantra: false, gratitude: false }), {
    percent: 70,
    complete: true,
  });
  assert.deepEqual(weightedCompletion({ meditation: true, japa: false, mantra: true, gratitude: false }), {
    percent: 55,
    complete: false,
  });
});

test('incomplete category data remains unavailable and Scripture is not an input to weighted completion', () => {
  assert.equal(weightedCompletion({ meditation: true, japa: true, gratitude: false }), null);
  const scriptureOnly = { meditation: false, japa: false, mantra: false, gratitude: false, scripture_reading: true };
  assert.deepEqual(weightedCompletion(scriptureOnly), { percent: 0, complete: false });
});

test('date boundaries follow the requested timezone and calendar arithmetic handles month edges', () => {
  assert.equal(dateInTimezone(new Date('2026-03-08T04:30:00Z'), 'America/Los_Angeles'), '2026-03-07');
  assert.equal(dateInTimezone(new Date('2026-03-08T08:30:00Z'), 'America/Los_Angeles'), '2026-03-08');
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  const february = buildMonthCalendar('2028-02-29');
  assert.ok(february.some(cell => cell.date === '2028-02-29' && cell.inMonth));
  assert.equal(february.filter(cell => cell.inMonth).length, 29);
  assert.ok(february.every(cell => cell.date <= '2028-03-04'));
});
