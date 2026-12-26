import type { VerifiedRangeContext, SkipRangeProof } from "../../src/modules/maintenance/maintenance.range";
import type { VirtualGapCalculationResult } from "../../src/modules/maintenance/maintenance.range.types";
import type {VerifiedMetadataContext,ResumeContextProof} from "../../src/modules/maintenance/maintenance-context-proof";
import type {GlobalObligationCertificate} from "../../src/modules/maintenance/maintenance-end-assessment.proof";
declare const raw: VirtualGapCalculationResult;
// @ts-expect-error Raw math is not a verified context with private provenance.
const context: VerifiedRangeContext = raw;
// @ts-expect-error Raw math is not an opaque classified range proof.
const proof: SkipRangeProof = raw;
void context; void proof;
// @ts-expect-error Arithmetic has no private DB producer provenance.
const databaseContext:VerifiedMetadataContext=raw;
// @ts-expect-error Arithmetic cannot become a Resume proof.
const resume:ResumeContextProof=raw;
// @ts-expect-error Arithmetic cannot become a global End certificate.
const end:GlobalObligationCertificate=raw;
void databaseContext;void resume;void end;
