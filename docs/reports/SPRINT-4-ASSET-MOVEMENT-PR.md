# feat(api): implement asset movement management

Base: `main` · Compare: `feat/asset-movement-api` · **Draft — DO NOT MERGE until BA/FE sign-off and deployment approval**.

## Summary

Implement the complete Sprint 4 backend on the latest `origin/main` baseline, with one branch and one PR. Transfers and recoveries now follow the five-state workflow with global PENDING reservations, designated-receiver receipts, exceptional cancellation and reconciliation. Independent location changes preserve assignment responsibility; unified history applies each permission's data scope.

- **G1GO-49:** transfer eligibility, draft/create/update/deliver/cancel/read/receipt.
- **G1GO-50:** recovery eligibility and workflows, including BROKEN assets and designated NVQLTS warehouse receivers.
- **G1GO-74:** location changes with source/destination authorization and immutable responsibility fields.
- **G1GO-75:** transfer/recovery/unified movement history and effective assignment timestamps.
- **G1GO-72 integration:** location scopes, FULL/PERSONAL projection and exactly 15 implemented FR-03 permissions.
- **Migration #8:** item inspection, cancellation/reconciliation audit, RECONCILED event, location department/type rules, LOCATION/LOCATION_TREE grant targets. No historical migration edits or fake audit backfills.

## 22 APIs

| ID | Method | Endpoint |
| --- | --- | --- |
| 01 | GET | /api/assets/eligible-for-transfer |
| 02 | POST | /api/transfers |
| 03 | GET | /api/transfers |
| 04 | GET | /api/transfers/{id} |
| 05 | POST | /api/transfers/{id}/receipt |
| 06 | GET | /api/assets/eligible-for-recovery |
| 07 | POST | /api/recoveries |
| 08 | GET | /api/recoveries |
| 09 | GET | /api/recoveries/{id} |
| 10 | POST | /api/recoveries/{id}/receipt |
| 11 | POST | /api/assets/{assetCode}/location-change |
| 12 | GET | /api/assets/{assetCode}/transfer-history |
| 13 | GET | /api/assets/{assetCode}/recovery-history |
| 14 | GET | /api/assets/{assetCode}/movement-history |
| 15 | PATCH | /api/transfers/{id} |
| 16 | POST | /api/transfers/{id}/deliver |
| 17 | POST | /api/transfers/{id}/cancel |
| 18 | PATCH | /api/recoveries/{id} |
| 19 | POST | /api/recoveries/{id}/deliver |
| 20 | POST | /api/recoveries/{id}/cancel |
| 21 | POST | /api/movements/{id}/reconcile |
| 22 | GET | /api/movements/options |

Route/schema/service/guard/OpenAPI/Postman/test mapping: [coverage matrix](../api/SPRINT-4-TEST-COVERAGE.md).

## Security and authorization

Bearer authentication, deny-by-default role ceilings, independent permission scopes and both source/destination checks. No ADMIN bypass, self-provisioning or asset.read escalation through expectedReceiverId. Keep retirement RESERVED_NOT_ENABLED, all five BLOCKED permissions and legacy allocations/options fail-closed. Options return minimal scoped fields and no email/phone/username/authUserId; hidden parents are redacted. Request schemas are strict and bounded; writes lock/recheck state, use atomic transactions and preserve audit/receipt metadata.

Final review fixes cover options disclosure/tree matching, receiver-evidence locking, service-level physical verification validation, unique-error discrimination and explicit negative calls for all 22 APIs. Ambiguous raw P2010/23505 errors map to generic conflict when Prisma removes the constraint details.

## Database compatibility

All seven historical migration SHA-256 values match origin/main. Fresh eight-migration deployment and 7→8 upgrade preserve historical rows; redeploy is a no-op. Catalog comparison covers SQL-only CHECKs, indexes, trigger/function definitions, RLS flags and auth.users FK. Non-owner runtime tests separately verify lock-only RBAC access, write denial and no-policy deny-by-default. No shared Supabase database was accessed or migrated.

## Test results

Final source verified on isolated PostgreSQL 17.6, Node 22.23.4, Prisma 6.19.3 and Next.js 16.4.6:

- Prisma validate/generate, typecheck, lint and production build: PASS.
- Offline: **369 PASS, 44 intentional SKIP** (43 DB-only cases plus one existing FR-02 cancellation placeholder).
- PostgreSQL regression: **29 PASS, 1 intentional SKIP** (`asset.allocation.cancel` remains BLOCKED).
- Movement migrations: **18 PASS**; movement unit/PostgreSQL: **20 PASS**; authorization: **39 PASS**.
- Movement live HTTP: **6 PASS**; non-owner: **7 PASS**, both asserting successful calls and 401/403 negatives for **22/22 operations**.
- Authorization HTTP: **26 PASS**; non-owner: **27 PASS**.

No failed/cancelled tests in final results. Postman scripts/variables are validated offline; live API execution uses the HTTP runner. See [final review](SPRINT-4-ASSET-MOVEMENT-FINAL-REVIEW.md) for findings, skip breakdown, checksum evidence and deployment procedure.

## Deployment prerequisites

Obtain separate target-specific migration approval, verify exact seven-migration baseline/checksums, backup and run `readOnlySprint4ExtensionPreflight`. After `assertSprint4PlanUnchanged`, deploy #8 with DATABASE_URL and DIRECT_URL bound to that same approved target. Verify SQL-only catalogs and strict non-owner RLS, generate client/build, then explicitly provision approved location/department grants. The old `db:migrate` runner is not a Sprint 4 deployment runner. This PR does not authorize shared Supabase migration.

## Known limitations and confirmation status

- Physical presence is an audited authorized-manager attestation under v1.1; only confirm verifiedAtSource after actual return to source.
- User-option candidate grants are deduplicated/filtered in memory; large-scale performance has not been benchmarked.
- **USER_APPROVED** design from the task. **BA_APPROVED / FE_APPROVED are pending**, requiring independent confirmation of DEC-BA-01..08 and DEC-FE-01..05, including redaction, IDs, state transitions and error handling.
- Keep this PR Draft; do not merge or deploy until the required sign-offs and deployment approval are recorded. No Authentication/account-management implementation or frontend changes are included.
