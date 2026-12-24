import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const c = require('../../src/modules/maintenance/maintenance.calendar.ts');
const s = require('../../src/modules/maintenance/maintenance.schedule.ts');
const D = c.businessDate;
const error = code => e => e.name === 'ScheduleDomainError' && e.code === code;

test('Strict date-only Gregorian parser rejects normalization, coercion and year zero', () => {
  for (const value of ['2027-02-29', '2027-04-31', '1900-02-29', '2100-02-29', '0000-01-01', '10000-01-01',
    '2027-1-01', '2027-01-1', ' 2027-01-01', '2027-01-01\n', '2027-01-01T00:00:00Z', '', null, 20270101])
    assert.throws(() => D(value), error('INVALID_DATE'), String(value));
  for (const value of ['0001-01-01', '0099-12-31', '2000-02-29', '2028-02-29', '9999-12-31']) assert.equal(D(value), value);
});

test('Date ordinal conversion covers years 0001–0099 without JavaScript year offset', () => {
  assert.equal(c.dayNumber(D('0001-01-01')), 1); assert.equal(c.dateFromDay(3652059), '9999-12-31');
  for (let year = 1; year <= 99; year++) for (const suffix of ['01-01', '02-28', '03-01', '12-31']) {
    const date = D(`${String(year).padStart(4, '0')}-${suffix}`);
    assert.equal(c.dateFromDay(c.dayNumber(date)), date);
    const ref = new Date(0); ref.setUTCFullYear(year, Number(suffix.slice(0, 2)) - 1, Number(suffix.slice(3))); ref.setUTCHours(0, 0, 0, 0);
    assert.equal(Math.round(ref.getTime() / 86400000) + 719163, c.dayNumber(date));
  }
});

test('Direct anchor month/year calculations never accumulate clamping drift', () => {
  const cases = [
    ['2027-01-31', 'MONTH', 1, ['2027-02-28', '2027-03-31', '2027-04-30']],
    ['2028-01-31', 'MONTH', 1, ['2028-02-29', '2028-03-31']],
    ['2027-01-31', 'MONTH', 2, ['2027-03-31', '2027-05-31']],
    ['2028-02-29', 'YEAR', 1, ['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']],
    ['1899-02-28', 'YEAR', 1, ['1900-02-28']], ['1999-02-28', 'YEAR', 1, ['2000-02-28']],
    ['2096-02-29', 'YEAR', 4, ['2100-02-28']],
    ['0098-12-31', 'YEAR', 1, ['0099-12-31', '0100-12-31']],
    ['2027-12-31', 'DAY', 1, ['2028-01-01', '2028-01-02']],
    ['2027-12-28', 'WEEK', 1, ['2028-01-04', '2028-01-11']]
  ];
  for (const [anchor, unit, value, expected] of cases) expected.forEach((date, i) => assert.equal(c.occurrenceDate(D(anchor), { unit, value }, BigInt(i + 1)), date));
});

test('Interval/index/date overflow rejects unsafe or unsupported arithmetic explicitly', () => {
  for (const value of [0, 1001, NaN, Infinity, 1.5, '1', null]) assert.throws(() => c.validateInterval({ value, unit: 'DAY' }), error('INVALID_INTERVAL'));
  assert.throws(() => c.validateInterval({ value: 1, unit: 'HOUR' }), error('INVALID_INTERVAL'));
  for (const index of [0n, -1n, 2147483648n, 9007199254740993n, 1, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => c.occurrenceDate(D('2027-01-01'), { unit: 'DAY', value: 1 }, index), error('INDEX_OUT_OF_RANGE'));
  assert.throws(() => c.occurrenceDate(D('9999-12-31'), { unit: 'DAY', value: 1 }, 1n), error('CALENDAR_EXHAUSTED'));
  assert.throws(() => c.addDays(D('0001-01-01'), -1), error('CALENDAR_EXHAUSTED'));
  assert.throws(() => c.addDays(D('2027-01-01'), Number.MAX_SAFE_INTEGER), error('CALENDAR_EXHAUSTED'));
  assert.throws(() => c.dateFromDay(1.5), error('CALENDAR_EXHAUSTED'));
});

test('Bounded occurrence search is consistent at anchor, exact due, neighbors and exhaustion', () => {
  const interval = { value: 1, unit: 'MONTH' }, anchor = D('2027-01-31');
  assert.equal(c.firstOccurrenceOnOrAfter(anchor, interval, anchor).occurrenceIndex, 1n);
  assert.equal(c.lastOccurrenceOnOrBefore(anchor, interval, anchor), null);
  assert.equal(c.firstOccurrenceOnOrAfter(anchor, interval, D('2027-02-28')).occurrenceIndex, 1n);
  assert.equal(c.firstOccurrenceAfter(anchor, interval, D('2027-02-28')).dueDate, '2027-03-31');
  assert.equal(c.firstOccurrenceOnOrAfter(anchor, interval, D('2027-03-01')).occurrenceIndex, 2n);
  assert.equal(c.lastOccurrenceOnOrBefore(anchor, interval, D('2027-03-30')).occurrenceIndex, 1n);
  const far = c.searchOccurrence(D('0001-01-01'), { unit: 'DAY', value: 1 }, D('9999-12-31'), 'AT_OR_AFTER');
  assert.equal(far.occurrence.dueDate, '9999-12-31'); assert.ok(far.probes <= 22);
  assert.equal(c.firstOccurrenceAfter(D('9998-12-31'), { unit: 'YEAR', value: 1 }, D('9999-12-31')), null);
});

test('UTC+7 business instant conversion requires explicit valid offset and handles midnight', () => {
  assert.equal(c.businessDateFromInstant('2026-12-22T16:59:59.999Z'), '2026-12-22');
  assert.equal(c.businessDateFromInstant('2026-12-22T17:00:00.000Z'), '2026-12-23');
  assert.equal(c.businessDateFromInstant('2026-12-23T00:00:00+07:00'), '2026-12-23');
  assert.equal(c.businessDateFromInstant('0001-01-01T00:00:00+07:00'), '0001-01-01');
  for (const instant of ['2027-01-01T00:00:00', '2027-01-01', '2027-01-01T24:00:00Z', '2027-01-01T00:60:00Z',
    '2027-01-01T00:00:60Z', '2027-01-01T00:00:00+24:00', '2027-01-01T00:00:00+07:60', '2027-01-01T00:00:00Z\n'])
    assert.throws(() => c.businessDateFromInstant(instant), error('INVALID_INSTANT'), instant);
  assert.throws(() => c.businessDateFromInstant('9999-12-31T23:00:00Z'), error('CALENDAR_EXHAUSTED'));
});

test('Due-status boundaries and terminal lifecycle precedence are distinct from generation', () => {
  const today = D('2027-03-20');
  for (const [delta, expected] of [[8, 'NOT_DUE'], [7, 'UPCOMING'], [1, 'UPCOMING'], [0, 'DUE'], [-1, 'OVERDUE']])
    assert.equal(s.dueStatus('OPEN', c.addDays(today, delta), today), expected);
  assert.equal(s.dueStatus('COMPLETED', D('2027-01-01'), today), 'COMPLETED');
  assert.equal(s.dueStatus('NOT_APPLICABLE', D('2027-01-01'), today), 'NOT_APPLICABLE');
});

test('Q6 validates only k=1; anchor in past is allowed only when first due is not past', () => {
  const today = D('2027-03-25');
  for (const [anchor, interval, expected] of [
    ['2027-03-26', { unit: 'DAY', value: 1 }, true], ['2027-03-25', { unit: 'DAY', value: 1 }, true],
    ['2027-01-31', { unit: 'MONTH', value: 2 }, true], ['2027-02-25', { unit: 'MONTH', value: 1 }, true],
    ['2027-03-23', { unit: 'DAY', value: 1 }, false], ['0001-01-01', { unit: 'YEAR', value: 1 }, false]]) {
    const result = s.validateFirstOccurrence(D(anchor), interval, today); assert.equal(result.valid, expected); assert.equal(result.occurrenceIndex, 1n);
  }
  assert.throws(() => s.validateFirstOccurrence(D('9999-12-31'), { unit: 'MONTH', value: 1 }, today), error('CALENDAR_EXHAUSTED'));
});

test('Timezone independence: UTC, Ho_Chi_Minh, New_York and Tokyo produce identical outputs', () => {
  const outputs = [];
  for (const TZ of ['UTC', 'Asia/Ho_Chi_Minh', 'America/New_York', 'Asia/Tokyo']) {
    const child = spawnSync(process.execPath, ['tests/maintenance/timezone-probe.mjs'], { env: { ...process.env, TZ }, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.equal(child.status, 0, child.stderr); outputs.push(JSON.parse(child.stdout));
  }
  for (const output of outputs) assert.deepEqual(output, outputs[0]);
});
