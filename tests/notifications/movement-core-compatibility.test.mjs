import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { NotificationService } = require('../../src/modules/notifications/notification.service.ts');

// STEP 06 review reproduction, intentionally red until the explicitly reviewed
// Core extension exists. This is a unit compatibility gate, not PG/HTTP evidence.
// Fail before any business/database access; no owner or shared URL is used.
for (const referenceType of ['TRANSFER', 'RECOVERY']) {
  for (const suffix of ['HANDOVER_PENDING', 'RECEIVED', 'NOT_RECEIVED']) {
    const eventType = referenceType + '_' + suffix;
    test('STEP 06 approved event must reach persisted-reference validation: ' + eventType, async () => {
      const reached = new Error('PERSISTED_REFERENCE_BOUNDARY_REACHED');
      const tx = { $queryRaw() { throw Error('Unexpected SQL in unit gate'); } };
      const repository = { async lockAndFindBusinessReference(client, id) {
        assert.equal(client, tx); assert.equal(id, 25n); throw reached;
      } };
      const service = new NotificationService({ $transaction() { throw Error('Unexpected root transaction'); } }, repository);
      await assert.rejects(service.emitForBusinessEvent(tx, {
        eventType, referenceType, headerId: 25n, actorId: 13n,
      }), error => {
        assert.equal(error, reached, 'Business-approved movement event is still blocked by Core before persisted-state validation');
        return true;
      });
    });
  }
}
