import { AppError } from "../../lib/errors";

// Production authentication used to deny every profile write. Enabling verified
// identity must not accidentally open legacy writes without their own RBAC.
// Profile create/update/delete permissions are not defined in the approved
// Sprint 3 matrix. Do not borrow allocation permissions or invent role grants.
export async function requireAssetProfileWriteAuthorization(): Promise<void> {
  throw new AppError("Asset profile write permission mapping is not configured.", 403, "AUTHORIZATION_NOT_CONFIGURED");
}
