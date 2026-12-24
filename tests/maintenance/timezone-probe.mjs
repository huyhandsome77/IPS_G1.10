import '../allocation/register.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const c = require('../../src/modules/maintenance/maintenance.calendar.ts');
console.log(JSON.stringify({ dates: ['2026-12-22T16:59:59.999Z', '2026-12-22T17:00:00.000Z',
  '0001-01-01T00:00:00+07:00', '2028-02-29T23:59:59-05:00'].map(c.businessDateFromInstant),
  occurrence: c.occurrenceDate(c.businessDate('2028-01-31'), { value: 1, unit: 'MONTH' }, 2n),
  days: c.dayDifference(c.businessDate('2028-02-28'), c.businessDate('2028-03-01')) }));
