import { AuthClient, isAuthRetryableFetchError } from "@supabase/auth-js";
import { z } from "zod";
import { AppError, UnauthorizedError } from "../errors";

export interface IdentityProvider { verify(token: string): Promise<{ subject: string }> }
export interface SupabaseConfig { url: string; key: string }
export interface SupabaseAdminConfig { url: string; serviceRoleKey: string }
export interface AuthPolicyConfig {
  registrationEnabled: boolean;
  requireEmailVerified: boolean;
  strictEmailVerifiedTimestamp: boolean;
}
const claimsSchema = z.object({ sub: z.uuid(), iss: z.string(), aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number().int(), nbf: z.number().int().optional() });
export function supabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig {
  const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    ?? env.SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new AppError("Supabase URL and publishable/anon key are required.", 503, "AUTH_NOT_CONFIGURED");
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new AppError("Supabase configuration is invalid.", 503, "AUTH_NOT_CONFIGURED"); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if ((!local && parsed.protocol !== "https:") || !["https:", "http:"].includes(parsed.protocol)
    || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/")
    throw new AppError("Supabase configuration is invalid.", 503, "AUTH_NOT_CONFIGURED");
  return { url: parsed.origin, key };
}

/**
 * Optional server-only Supabase admin config used exclusively for verified newly-created
 * Auth user compensation when internal user persistence fails. Never exposed to clients.
 */
export function supabaseAdminConfig(env: NodeJS.ProcessEnv = process.env): SupabaseAdminConfig | null {
  const serviceRoleKey = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) return null;
  const base = supabaseConfig(env);
  return { url: base.url, serviceRoleKey };
}

export function authPolicyConfig(env: NodeJS.ProcessEnv = process.env): AuthPolicyConfig {
  // Public registration stays disabled by default until explicitly enabled by server config.
  const registrationEnabled = env.AUTH_REGISTRATION_ENABLED === "true";
  const requireEmailVerified = env.AUTH_REQUIRE_EMAIL_VERIFIED !== "false";
  const strictEmailVerifiedTimestamp = env.AUTH_REQUIRE_EMAIL_VERIFIED === "true";
  return { registrationEnabled, requireEmailVerified, strictEmailVerifiedTimestamp };
}

/**
 * Resolves and validates the server-side password recovery redirect URL against an explicit allowlist.
 * Client requests must never supply arbitrary redirect URLs.
 */
export function resolvePasswordResetRedirectUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.AUTH_PASSWORD_RESET_REDIRECT_URL?.trim();
  if (!raw) {
    throw new AppError(
      "Password recovery redirect URL is not configured on the server.",
      503,
      "AUTH_RECOVERY_NOT_CONFIGURED"
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError("Password recovery redirect URL is invalid.", 503, "AUTH_RECOVERY_NOT_CONFIGURED");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    (!local && parsed.protocol !== "https:") ||
    !["https:", "http:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    throw new AppError("Password recovery redirect URL is not permitted.", 503, "AUTH_RECOVERY_NOT_CONFIGURED");
  }

  const allowlistRaw = env.AUTH_ALLOWED_REDIRECT_ORIGINS ?? env.NEXTAUTH_URL ?? "";
  const allowedOrigins = allowlistRaw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        return new URL(entry).origin;
      } catch {
        return null;
      }
    })
    .filter((origin): origin is string => origin !== null);

  if (allowedOrigins.length === 0 || !allowedOrigins.includes(parsed.origin)) {
    throw new AppError(
      "Password recovery redirect URL is outside the server allowlist.",
      503,
      "AUTH_RECOVERY_NOT_CONFIGURED"
    );
  }
  return parsed.toString();
}
type AuthVerifier = Pick<InstanceType<typeof AuthClient>, "getClaims" | "getUser">;
export function createSupabaseIdentityProvider(
  config: () => SupabaseConfig = supabaseConfig,
  createClient: (config: SupabaseConfig) => AuthVerifier = (c) => new AuthClient({ url: `${c.url}/auth/v1`,
    headers: { apikey: c.key }, autoRefreshToken: false, persistSession: false, detectSessionInUrl: false,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(10000) }),
  }),
): IdentityProvider {
  let cached: { config: SupabaseConfig; client: AuthVerifier } | undefined;
  return { async verify(token) {
    const c = config();
    if (!cached || cached.config.url !== c.url || cached.config.key !== c.key) cached = { config: c, client: createClient(c) };
    try {
      // Official SDK verifies the signature/expiry via project JWKS, or Auth
      // server validation for symmetric keys. Never use decode-only/getSession.
      const verified = await cached.client.getClaims(token);
      if (verified.error) {
        if (isAuthRetryableFetchError(verified.error)) throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
        throw new UnauthorizedError("Invalid access token.", "AUTH_INVALID_TOKEN");
      }
      const parsed = claimsSchema.safeParse(verified.data?.claims);
      const now = Math.floor(Date.now() / 1000);
      if (!parsed.success || parsed.data.iss !== `${c.url}/auth/v1`
        || !(Array.isArray(parsed.data.aud) ? parsed.data.aud.includes("authenticated") : parsed.data.aud === "authenticated")
        || parsed.data.exp <= now || (parsed.data.nbf !== undefined && parsed.data.nbf > now))
        throw new UnauthorizedError("Invalid access token claims.", "AUTH_INVALID_TOKEN");
      // Fetch authoritative current account state before any business row lock.
      const account = await cached.client.getUser(token);
      if (account.error) {
        if (isAuthRetryableFetchError(account.error)) throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
        throw new UnauthorizedError("Auth account is unavailable.", "AUTH_INVALID_TOKEN");
      }
      const user = account.data.user;
      if (!user || user.id !== parsed.data.sub || (user.banned_until
        && (!Number.isFinite(Date.parse(user.banned_until)) || Date.parse(user.banned_until) > Date.now())))
        throw new UnauthorizedError("Auth account is unavailable.", "AUTH_INVALID_TOKEN");
      return { subject: parsed.data.sub };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new UnauthorizedError("Access token verification failed.", "AUTH_INVALID_TOKEN");
    }
  } };
}
