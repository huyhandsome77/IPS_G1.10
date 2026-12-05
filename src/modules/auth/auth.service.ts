import { AuthClient, isAuthError, isAuthRetryableFetchError } from "@supabase/auth-js";
import type { AuthResponse } from "@supabase/auth-js";
import { NextRequest } from "next/server";
import { prisma } from "../../app/api/_lib/prisma";
import { bearerToken, resolveAuthenticatedUserId } from "../../lib/auth";
import { AppError, UnauthorizedError } from "../../lib/errors";
import { PERMISSIONS, loadEffectivePermissionCatalog, type PermissionGrantSource, type SecurityDb } from "../../lib/security/grants";
import { databaseGrantSource } from "../../lib/security/database-grants";
import { supabaseConfig } from "../../lib/security/supabase";

export function authSessionClient() {
  const config = supabaseConfig();
  // Never share a mutable session client across users/requests.
  return new AuthClient({ url: `${config.url}/auth/v1`, headers: { apikey: config.key },
    autoRefreshToken: false, persistSession: false, detectSessionInUrl: false,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(10000) }) });
}
export class AuthService {
  constructor(private readonly db: SecurityDb = prisma,
    private readonly authenticate = resolveAuthenticatedUserId,
    private readonly client = authSessionClient,
    private readonly grants: PermissionGrantSource = databaseGrantSource) {}

  private providerFailure(error: unknown): never {
    if (isAuthError(error) && error.status === 429) throw new AppError("Too many authentication attempts.", 429, "AUTH_RATE_LIMITED");
    if (isAuthRetryableFetchError(error) || (isAuthError(error) && (error.status ?? 0) >= 500))
      throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    throw new UnauthorizedError("Credentials or session are invalid.", "AUTH_INVALID_CREDENTIALS");
  }
  private async user(actorId: bigint) {
    const user = await this.db.user.findFirst({ where: { id: actorId, isActive: true },
      select: { id: true, fullName: true, email: true, departmentId: true } });
    if (!user) throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
    return { id: user.id.toString(), fullName: user.fullName, email: user.email, departmentId: user.departmentId?.toString() ?? null };
  }
  private async revokeOrphanSession(accessToken: string, reasonCode: string) {
    try {
      const revoked = await this.client().admin.signOut(accessToken, "local");
      if (revoked.error) {
        console.warn("[auth] Failed to revoke rejected local session.", {
          reasonCode,
          providerStatus: isAuthError(revoked.error) ? (revoked.error.status ?? null) : null,
        });
      }
    } catch {
      console.warn("[auth] Compensation signOut threw while revoking rejected local session.", { reasonCode });
    }
  }
  private async session(result: AuthResponse) {
    if (result.error) this.providerFailure(result.error);
    const session = result.data.session;
    if (!session?.access_token || !session.refresh_token || !session.expires_at)
      throw new AppError("Identity provider returned an invalid session.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    try {
      const actor = await this.authenticate(new NextRequest("http://internal.invalid/api/auth/me", {
        headers: { authorization: `Bearer ${session.access_token}` },
      }));
      const user = await this.user(actor);
      return { accessToken: session.access_token, refreshToken: session.refresh_token, tokenType: "Bearer",
        expiresIn: session.expires_in, expiresAt: session.expires_at, user };
    } catch (error) {
      const reasonCode = error instanceof AppError ? error.code : "INTERNAL_ERROR";
      await this.revokeOrphanSession(session.access_token, reasonCode);
      throw error;
    }
  }
  async login(input: { email: string; password: string }) {
    return this.session(await this.client().signInWithPassword(input));
  }
  async refresh(input: { refreshToken: string }) {
    return this.session(await this.client().refreshSession({ refresh_token: input.refreshToken }));
  }
  async logout(request: NextRequest) {
    await this.authenticate(request);
    const result = await this.client().admin.signOut(bearerToken(request), "local");
    if (result.error) this.providerFailure(result.error);
    // Supabase revokes the local session/refresh token; do not assume stateless JWT
    // expiry is bypassed without live provider verification.
    return { signedOut: true, scope: "local" };
  }
  async me(request: NextRequest) {
    const actor = await this.authenticate(request);
    const activePermissions = PERMISSIONS.filter(code => code !== "asset.allocation.cancel");
    const [user, permissions] = await Promise.all([
      this.user(actor),
      loadEffectivePermissionCatalog(this.db, this.grants, actor, activePermissions),
    ]);
    return { user, permissions };
  }
}
export const authService = new AuthService();
