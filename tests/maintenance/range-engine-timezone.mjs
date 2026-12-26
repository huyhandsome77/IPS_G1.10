import { engine as e, cal, C, D, daily, verified } from './range-engine.fixture.mjs';
const at = cal.businessDateFromInstant('2026-01-05T17:00:00.000Z');
const c = C({ revisions: [daily()], lifecycle: 'PAUSED', pauses: [{ from: D('2026-01-03'), through: null }] });
const v = verified(c, { asOfDate: at, request: { last: 10n } }), proof = e.classifyVirtualSkipRange(v, 3n);
const prep = e.classifyGenerationPurpose(v, 2n, 'RESUME_PREPARATION', { operationId: 6n, pauseId: 5n, phase: 'PREPARING', originalPauseDate: D('2026-01-03') });
process.stdout.write(JSON.stringify({ at, before: cal.businessDateFromInstant('2026-01-05T16:59:59.999Z'), proof: proof?.data(), prep }, (_, value) => typeof value === 'bigint' ? String(value) : value));
