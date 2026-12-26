import '../allocation/register.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const calendar = require('../../src/modules/maintenance/maintenance.calendar.ts');
export const revision = require('../../src/modules/maintenance/maintenance.revision.ts');
export const schedule = require('../../src/modules/maintenance/maintenance.schedule.ts');
export const D = calendar.businessDate;
export const budget = { maxResults: 50000, maxExamined: 50000 };
export const R = (extra = {}) => ({ id: 1n, planId: 1n, revisionNo: 1, anchorDate: D('2027-01-31'),
  interval: { unit: 'MONTH', value: 1 }, effectiveFrom: D('2027-02-01'), effectiveSequenceNo: 1n, firstOccurrenceIndex: 1n, ...extra });
export const P = (r, s, k, extra = {}) => ({ id: 100n + s, planId: 1n, revisionId: r.id, sequenceNo: s,
  occurrenceIndex: k, dueDate: calendar.occurrenceDate(r.anchorDate, r.interval, k), status: 'OPEN', works: [], ...extra });
export const C = (extra = {}) => ({ planId: 1n, lifecycle: 'ACTIVE', endedOn: null, assetEligible: true,
  metadataComplete: true, revisions: [R()], periods: [], pauses: [], ...extra });
export const error = code => e => e.name === 'ScheduleDomainError' && e.code === code;
export function freeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }

// Independent oracle: native UTC calendar with explicit setUTCFullYear handles
// years 1–99; clamp is computed independently of production ordinal arithmetic.
export function referenceDate(anchor, interval, index) {
  const [y, m, d] = anchor.split('-').map(Number);
  const value = Number(index) * interval.value;
  const out = new Date(0); out.setUTCHours(0, 0, 0, 0);
  if (interval.unit === 'DAY' || interval.unit === 'WEEK') {
    out.setUTCFullYear(y, m - 1, d); out.setUTCDate(out.getUTCDate() + value * (interval.unit === 'WEEK' ? 7 : 1));
  } else {
    const total = y * 12 + m - 1 + value * (interval.unit === 'YEAR' ? 12 : 1);
    const yy = Math.floor(total / 12), mm = total % 12;
    const last = new Date(0); last.setUTCFullYear(yy, mm + 1, 0); last.setUTCHours(0, 0, 0, 0);
    out.setUTCFullYear(yy, mm, Math.min(d, last.getUTCDate()));
  }
  const yy = out.getUTCFullYear();
  if (yy < 1 || yy > 9999) return null;
  return `${String(yy).padStart(4, '0')}-${String(out.getUTCMonth() + 1).padStart(2, '0')}-${String(out.getUTCDate()).padStart(2, '0')}`;
}
