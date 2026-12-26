import type { ScheduleContext } from "../../src/modules/maintenance/maintenance.types";
import type { VerifiedRangeContext, SkipRangeProof } from "../../src/modules/maintenance/maintenance.range";
import type { RangeLoadResult } from "../../src/modules/maintenance/maintenance.range.types";
import { classifyVirtualSkipRange } from "../../src/modules/maintenance/maintenance.range";

export function compileTimeBoundaries(verified: VerifiedRangeContext, full: ScheduleContext, result: RangeLoadResult, proof: SkipRangeProof) {
  // @ts-expect-error A verified bounded range is not a full legacy context.
  const legacy: ScheduleContext = verified;
  // @ts-expect-error A full context has no private verified-range provenance.
  const manufactured: VerifiedRangeContext = full;
  // @ts-expect-error PARTIAL/UNKNOWN union is not a verified handle.
  classifyVirtualSkipRange(result, BigInt(1));
  // @ts-expect-error Public proof data cannot manufacture the opaque proof.
  const fakeProof: SkipRangeProof = proof.data();
  return { legacy, manufactured, fakeProof };
}
