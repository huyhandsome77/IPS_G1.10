import { AuthClient, isAuthError, isAuthRetryableFetchError } from "@supabase/auth-js";
import type { AuthResponse } from "@supabase/auth-js";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "../../app/api/_lib/prisma";
import { bearerToken, resolveAuthenticatedUserId } from "../../lib/auth";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import {
  ENABLED_RUNTIME_PERMISSIONS,
  loadEffectivePermissionCatalog,
  type PermissionGrantSource,
  type SecurityDb,
} from "../../lib/security/grants";
import { databaseGrantSource } from "../../lib/security/database-grants";
import { assertPasswordPolicy } from "../../lib/security/password-policy";
import {
  AUTH_RATE_LIMITS,
  AuthRateLimiter,
  defaultAuthRateLimiter,
} from "../../lib/security/rate-limiter";
import {
  authPolicyConfig,
  createSupabaseIdentityProvider,
  resolvePasswordResetRedirectUrl,
  supabaseAdminConfig,
  supabaseConfig,
  type AuthPolicyConfig,
  type IdentityProvider,
} from "../../lib/security/supabase";
import {
  looksLikePhoneIdentifier,
  normalizeEmail,
  normalizePhone,
  normalizeUsername,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type RefreshInput,
  type RegisterInput,
  type ResetPasswordInput,
} from "./auth.schema";

const ACCESS_TOKEN_EXPIRY_NOTICE =
  "Refresh tokens for the revoked scope have been invalidated; previously issued stateless access tokens may remain valid until expiry unless live provider verification rejects them.";

export function authSessionClient() {
  const config = supabaseConfig();
  // Never share a mutable session client across users/requests.
  return new AuthClient({
    url: `${config.url}/auth/v1`,
    headers: { apikey: config.key },
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(10000) }),
  });
}

export type AuthClientInstance = InstanceType<typeof AuthClient>;

export function authAdminClient(): AuthClientInstance | null {
  const config = supabaseAdminConfig();
  if (!config) return null;
  return new AuthClient({
    url: `${config.url}/auth/v1`,
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
    },
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(10000) }),
  });
}

type AuthDb = SecurityDb & {
  user: {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findUnique?: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    create?: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
  userRole?: {
    findMany: (args: Record<string, unknown>) => Promise<Array<{ role?: { roleCode?: string } }>>;
  };
};

export interface AuthServiceOptions {
  rateLimiter?: AuthRateLimiter;
  policy?: () => AuthPolicyConfig;
  redirectUrl?: () => string;
  adminClient?: () => AuthClientInstance | null;
  identity?: IdentityProvider;
}

function mapUniqueConflictError(error: unknown): ConflictError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return null;
  }
  const target = Array.isArray(error.meta?.target)
    ? error.meta.target.join(",").toLowerCase()
    : String(error.meta?.target ?? error.message ?? "").toLowerCase();
  if (target.includes("username")) {
    return new ConflictError("Username is already registered.", "USERNAME_ALREADY_EXISTS");
  }
  if (target.includes("email")) {
    return new ConflictError("Email is already registered.", "EMAIL_ALREADY_EXISTS");
  }
  if (target.includes("phone")) {
    return new ConflictError("Phone number is already registered.", "PHONE_ALREADY_EXISTS");
  }
  return new ConflictError("Account already exists.", "ACCOUNT_ALREADY_EXISTS");
}

export class AuthService {
  private readonly rateLimiter: AuthRateLimiter;
  private readonly policy: () => AuthPolicyConfig;
  private readonly redirectUrl: () => string;
  private readonly adminClientFactory: () => AuthClientInstance | null;
  private readonly identity: IdentityProvider;

  constructor(
    private readonly db: AuthDb = prisma as unknown as AuthDb,
    private readonly authenticate = resolveAuthenticatedUserId,
    private readonly client = authSessionClient,
    private readonly grants: PermissionGrantSource = databaseGrantSource,
    options: AuthServiceOptions = {}
  ) {
    this.rateLimiter = options.rateLimiter ?? new AuthRateLimiter();
    this.policy = options.policy ?? authPolicyConfig;
    this.redirectUrl = options.redirectUrl ?? resolvePasswordResetRedirectUrl;
    this.adminClientFactory = options.adminClient ?? authAdminClient;
    this.identity = options.identity ?? createSupabaseIdentityProvider();
  }

  private providerFailure(error: unknown, fallbackCode = "AUTH_INVALID_CREDENTIALS"): never {
    if (isAuthError(error) && error.status === 429) {
      throw new AppError("Too many authentication attempts.", 429, "AUTH_RATE_LIMITED");
    }
    if (isAuthRetryableFetchError(error) || (isAuthError(error) && (error.status ?? 0) >= 500)) {
      throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    }
    throw new UnauthorizedError("Credentials or session are invalid.", fallbackCode);
  }

  private async user(actorId: bigint) {
    const user = (await this.db.user.findFirst({
      where: { id: actorId, isActive: true },
      select: { id: true, username: true, fullName: true, email: true, phone: true, departmentId: true },
    })) as {
      id: bigint;
      username?: string;
      fullName: string;
      email: string;
      phone?: string | null;
      departmentId: bigint | null;
    } | null;
    if (!user) throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
    return {
      id: user.id.toString(),
      ...(user.username !== undefined ? { username: user.username } : {}),
      fullName: user.fullName,
      email: user.email,
      ...(user.phone !== undefined ? { phone: user.phone } : {}),
      departmentId: user.departmentId?.toString() ?? null,
    };
  }

  private async loadActiveRoleCodes(actorId: bigint): Promise<string[]> {
    if (typeof this.db.userRole?.findMany !== "function") return [];
    const now = new Date();
    const rows = await this.db.userRole.findMany({
      where: {
        userId: actorId,
        isActive: true,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        role: { isActive: true },
      },
      select: { role: { select: { roleCode: true } } },
    });
    return [
      ...new Set(
        rows
          .map((row) => row?.role?.roleCode)
          .filter((code): code is string => typeof code === "string")
      ),
    ].sort();
  }

  private async revokeOrphanSession(
    accessToken: string,
    reasonCode: string,
    scope: "local" | "global" | "others" = "local"
  ) {
    try {
      const revoked = await this.client().admin.signOut(accessToken, scope);
      if (revoked.error) {
        console.warn("[auth] Failed to revoke session.", {
          reasonCode,
          scope,
          providerStatus: isAuthError(revoked.error) ? (revoked.error.status ?? null) : null,
        });
      }
    } catch {
      console.warn("[auth] Compensation signOut threw while revoking session.", { reasonCode, scope });
    }
  }

  private async compensateNewAuthUser(authUserId: string, reasonCode: string): Promise<boolean> {
    const admin = this.adminClientFactory();
    if (!admin) {
      console.warn("[auth] Register compensation skipped: no server admin client configured for orphan Auth user cleanup.", {
        reasonCode,
      });
      return false;
    }
    try {
      const deleted = await admin.admin.deleteUser(authUserId);
      if (deleted.error) {
        console.warn("[auth] Register compensation deleteUser failed.", {
          reasonCode,
          providerStatus: isAuthError(deleted.error) ? (deleted.error.status ?? null) : null,
        });
        return false;
      }
      return true;
    } catch {
      console.warn("[auth] Register compensation deleteUser threw.", { reasonCode });
      return false;
    }
  }

  private async session(result: AuthResponse, options: { checkEmailVerified?: boolean } = {}) {
    if (result.error) {
      if (isAuthError(result.error) && (result.error as { code?: string }).code === "email_not_confirmed") {
        throw new ForbiddenError("Email address must be verified before signing in.", "EMAIL_NOT_VERIFIED");
      }
      this.providerFailure(result.error);
    }
    const session = result.data.session;
    if (!session?.access_token || !session.refresh_token || !session.expires_at) {
      throw new AppError("Identity provider returned an invalid session.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    }

    const policy = this.policy();
    const providerUser = result.data.user;
    if (options.checkEmailVerified && policy.requireEmailVerified && providerUser) {
      const confirmed = (providerUser as { email_confirmed_at?: string | null }).email_confirmed_at;
      if (confirmed === null || (policy.strictEmailVerifiedTimestamp && !confirmed)) {
        await this.revokeOrphanSession(session.access_token, "EMAIL_NOT_VERIFIED");
        throw new ForbiddenError("Email address must be verified before signing in.", "EMAIL_NOT_VERIFIED");
      }
    }

    try {
      // Distinguish inactive/pending internal account (403) ONLY AFTER Supabase verified the password.
      if (providerUser?.id && typeof this.db.user.findUnique === "function") {
        const mapped = await this.db.user.findUnique({
          where: { authUserId: providerUser.id },
          select: { id: true, isActive: true },
        });
        if (mapped && !mapped.isActive) {
          throw new ForbiddenError(
            "Account is inactive or awaiting administrator activation.",
            "ACCOUNT_INACTIVE"
          );
        }
      }

      const actor = await this.authenticate(
        new NextRequest("http://internal.invalid/api/auth/me", {
          headers: { authorization: `Bearer ${session.access_token}` },
        })
      );
      const [user, roles, permissions] = await Promise.all([
        this.user(actor),
        this.loadActiveRoleCodes(actor),
        loadEffectivePermissionCatalog(this.db, this.grants, actor, ENABLED_RUNTIME_PERMISSIONS),
      ]);
      return {
        accessToken: session.access_token,
        refreshToken: session.refresh_token,
        tokenType: "Bearer",
        expiresIn: session.expires_in,
        expiresAt: session.expires_at,
        user,
        roles,
        permissions,
      };
    } catch (error) {
      const reasonCode = error instanceof AppError ? error.code : "INTERNAL_ERROR";
      await this.revokeOrphanSession(session.access_token, reasonCode);
      throw error;
    }
  }

  async register(input: RegisterInput, clientIp = "internal") {
    const policy = this.policy();
    if (!policy.registrationEnabled) {
      throw new ForbiddenError(
        "Self-registration is currently disabled by server configuration.",
        "REGISTRATION_DISABLED"
      );
    }

    const normalizedEmail = normalizeEmail(input.email);
    const normalizedUsername = normalizeUsername(input.username);
    const normalizedPhone = normalizePhone(input.phone);

    this.rateLimiter.consumeOrThrow("register:ip", clientIp, AUTH_RATE_LIMITS.registerIp);
    this.rateLimiter.consumeOrThrow("register:identifier", normalizedEmail, AUTH_RATE_LIMITS.registerIdentifier);

    assertPasswordPolicy(
      input.password,
      {
        username: normalizedUsername,
        email: normalizedEmail,
        fullName: input.fullName,
        phone: normalizedPhone,
      },
      "password"
    );

    // Pre-check existing unique internal identifiers before creating a Supabase Auth account.
    const existing = (await this.db.user.findFirst({
      where: {
        OR: [
          { username: normalizedUsername },
          { email: { equals: normalizedEmail, mode: "insensitive" } },
          ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
        ],
      },
      select: { username: true, email: true, phone: true },
    })) as { username?: string | null; email?: string | null; phone?: string | null } | null;
    if (existing) {
      if (existing.username?.toLowerCase() === normalizedUsername) {
        throw new ConflictError("Username is already registered.", "USERNAME_ALREADY_EXISTS");
      }
      if (existing.email?.toLowerCase() === normalizedEmail) {
        throw new ConflictError("Email is already registered.", "EMAIL_ALREADY_EXISTS");
      }
      if (normalizedPhone && existing.phone === normalizedPhone) {
        throw new ConflictError("Phone number is already registered.", "PHONE_ALREADY_EXISTS");
      }
      throw new ConflictError("Account already exists.", "ACCOUNT_ALREADY_EXISTS");
    }

    const authClient = this.client();
    const signUpResult = await authClient.signUp({
      email: normalizedEmail,
      password: input.password,
      options: {
        data: {
          username: normalizedUsername,
          full_name: input.fullName,
        },
      },
    });

    if (signUpResult.error) {
      const errCode = (signUpResult.error as { code?: string }).code ?? "";
      const errMsg = signUpResult.error.message?.toLowerCase() ?? "";
      if (isAuthError(signUpResult.error) && signUpResult.error.status === 429) {
        throw new AppError("Too many registration attempts.", 429, "AUTH_RATE_LIMITED");
      }
      if (
        errCode === "user_already_exists" ||
        errCode === "email_exists" ||
        errMsg.includes("already registered")
      ) {
        throw new ConflictError("Email is already registered.", "EMAIL_ALREADY_EXISTS");
      }
      if (errCode === "weak_password") {
        throw new AppError("Password does not meet authentication provider policy.", 400, "WEAK_PASSWORD");
      }
      if (errMsg.includes("email") && (errMsg.includes("send") || errMsg.includes("smtp"))) {
        throw new AppError("Unable to send verification email.", 503, "AUTH_EMAIL_DELIVERY_FAILED");
      }
      throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    }

    const createdAuthUser = signUpResult.data.user;
    if (!createdAuthUser?.id) {
      throw new AppError("Identity provider returned an invalid registration result.", 503, "AUTH_PROVIDER_UNAVAILABLE");
    }

    // Supabase returns an obfuscated existing user with identities=[] when Confirm Email is ON.
    // Never delete or claim ownership of a pre-existing Auth user!
    const isNewlyCreated =
      Array.isArray(createdAuthUser.identities) && createdAuthUser.identities.length > 0;
    if (!isNewlyCreated) {
      throw new ConflictError("Email is already registered.", "EMAIL_ALREADY_EXISTS");
    }

    // Never issue a usable session for a newly registered account awaiting Admin activation.
    if (signUpResult.data.session?.access_token) {
      await this.revokeOrphanSession(signUpResult.data.session.access_token, "REGISTER_PENDING_ACTIVATION");
    }

    if (typeof this.db.user.create !== "function") {
      await this.compensateNewAuthUser(createdAuthUser.id, "USER_CREATE_UNAVAILABLE");
      throw new AppError("Internal user creation is unavailable.", 503, "REGISTRATION_FAILED");
    }

    try {
      const internalUser = (await this.db.user.create({
        data: {
          authUserId: createdAuthUser.id,
          username: normalizedUsername,
          fullName: input.fullName,
          email: normalizedEmail,
          phone: normalizedPhone,
          passwordHash: null,
          isActive: false,
        },
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          phone: true,
          isActive: true,
        },
      })) as {
        id: bigint;
        username: string;
        fullName: string;
        email: string;
        phone: string | null;
        isActive: boolean;
      };

      return {
        user: {
          id: internalUser.id.toString(),
          username: internalUser.username,
          fullName: internalUser.fullName,
          email: internalUser.email,
          phone: internalUser.phone,
          isActive: internalUser.isActive,
        },
        accountStatus: "PENDING_EMAIL_VERIFICATION_AND_ADMIN_ACTIVATION",
        emailVerificationRequired: policy.requireEmailVerified,
        adminActivationRequired: true,
        roles: [],
        permissions: [],
      };
    } catch (error) {
      const conflict = mapUniqueConflictError(error);
      const reasonCode = conflict ? conflict.code : "INTERNAL_USER_CREATE_FAILED";
      await this.compensateNewAuthUser(createdAuthUser.id, reasonCode);
      if (conflict) throw conflict;
      const unavailable = databaseUnavailableError(error);
      if (unavailable) throw unavailable;
      throw new AppError("Registration could not be completed.", 503, "REGISTRATION_FAILED");
    }
  }

  private async resolveLoginEmail(input: LoginInput): Promise<{ loginEmail: string | null; identifierKey: string }> {
    const raw = (input.email ?? input.identifier ?? "").trim();
    if (input.email !== undefined || raw.includes("@")) {
      const email = normalizeEmail(raw);
      return { loginEmail: email, identifierKey: `email:${email}` };
    }

    const isPhone = looksLikePhoneIdentifier(raw);
    const normalizedPhone = isPhone ? normalizePhone(raw) : null;
    const normalizedUsername = normalizeUsername(raw);
    const identifierKey = normalizedPhone ? `phone:${normalizedPhone}` : `username:${normalizedUsername}`;

    const match = (await this.db.user.findFirst({
      where: normalizedPhone
        ? { OR: [{ phone: normalizedPhone }, { username: normalizedUsername }] }
        : { username: normalizedUsername },
      select: { email: true },
    })) as { email?: string | null } | null;

    return { loginEmail: match?.email ? normalizeEmail(match.email) : null, identifierKey };
  }

  async login(input: LoginInput, clientIp = "internal") {
    this.rateLimiter.consumeOrThrow("login:ip", clientIp, AUTH_RATE_LIMITS.loginIp);

    const { loginEmail, identifierKey } = await this.resolveLoginEmail(input);
    const emailKey = loginEmail ? `email:${loginEmail}` : null;
    this.rateLimiter.assertNotBlocked("login:failed", identifierKey, AUTH_RATE_LIMITS.loginFailedIdentifier);
    if (emailKey && emailKey !== identifierKey) {
      this.rateLimiter.assertNotBlocked("login:failed", emailKey, AUTH_RATE_LIMITS.loginFailedIdentifier);
    }

    if (!loginEmail) {
      this.rateLimiter.recordFailure("login:failed", identifierKey, AUTH_RATE_LIMITS.loginFailedIdentifier);
      throw new UnauthorizedError("Credentials or session are invalid.", "AUTH_INVALID_CREDENTIALS");
    }

    try {
      const result = await this.client().signInWithPassword({ email: loginEmail, password: input.password });
      const authenticated = await this.session(result, { checkEmailVerified: true });
      this.rateLimiter.reset("login:failed", identifierKey);
      if (emailKey && emailKey !== identifierKey) {
        this.rateLimiter.reset("login:failed", emailKey);
      }
      return authenticated;
    } catch (error) {
      if (error instanceof AppError && error.code === "AUTH_INVALID_CREDENTIALS") {
        this.rateLimiter.recordFailure("login:failed", identifierKey, AUTH_RATE_LIMITS.loginFailedIdentifier);
        if (emailKey && emailKey !== identifierKey) {
          this.rateLimiter.recordFailure("login:failed", emailKey, AUTH_RATE_LIMITS.loginFailedIdentifier);
        }
      }
      throw error;
    }
  }

  async forgotPassword(input: ForgotPasswordInput, clientIp = "internal") {
    const normalizedEmail = normalizeEmail(input.email);
    this.rateLimiter.consumeOrThrow("forgot:ip", clientIp, AUTH_RATE_LIMITS.forgotPasswordIp);
    this.rateLimiter.consumeOrThrow("forgot:email", normalizedEmail, AUTH_RATE_LIMITS.forgotPasswordEmail);

    const redirectTo = this.redirectUrl();
    const result = await this.client().resetPasswordForEmail(normalizedEmail, { redirectTo });
    if (result.error) {
      if (isAuthError(result.error) && result.error.status === 429) {
        throw new AppError("Too many password recovery requests.", 429, "AUTH_RATE_LIMITED");
      }
      if (isAuthRetryableFetchError(result.error) || (isAuthError(result.error) && (result.error.status ?? 0) >= 500)) {
        throw new AppError("Identity provider unavailable.", 503, "AUTH_PROVIDER_UNAVAILABLE");
      }
      // Deliberately swallow 4xx user-not-found style responses to prevent account enumeration.
    }

    return {
      accepted: true,
      message: "If an account with that email exists, password recovery instructions have been sent.",
    };
  }

  async resetPassword(input: ResetPasswordInput, clientIp = "internal") {
    this.rateLimiter.consumeOrThrow("reset:ip", clientIp, AUTH_RATE_LIMITS.resetPasswordIp);
    assertPasswordPolicy(input.newPassword, undefined, "newPassword");

    const recoveryClient = this.client();
    let recoveryAccessToken: string;
    let recoverySubject: string;

    if ("tokenHash" in input) {
      const verified = await recoveryClient.verifyOtp({
        token_hash: input.tokenHash,
        type: "recovery",
      });
      if (verified.error) {
        this.providerFailure(verified.error, "AUTH_INVALID_RECOVERY_TOKEN");
      }
      const session = verified.data.session;
      const user = verified.data.user;
      if (!session?.access_token || !user?.id) {
        throw new UnauthorizedError("Recovery token is invalid or expired.", "AUTH_INVALID_RECOVERY_TOKEN");
      }
      recoveryAccessToken = session.access_token;
      recoverySubject = user.id;
    } else {
      let verifiedIdentity: { subject: string };
      try {
        verifiedIdentity = await this.identity.verify(input.recoveryAccessToken);
      } catch (error) {
        if (error instanceof AppError && error.statusCode >= 500) throw error;
        throw new UnauthorizedError("Recovery session is invalid or expired.", "AUTH_INVALID_RECOVERY_TOKEN");
      }
      const setRes = await recoveryClient.setSession({
        access_token: input.recoveryAccessToken,
        refresh_token: input.recoveryRefreshToken,
      });
      if (setRes.error || !setRes.data.session?.access_token) {
        if (setRes.error) this.providerFailure(setRes.error, "AUTH_INVALID_RECOVERY_TOKEN");
        throw new UnauthorizedError("Recovery session is invalid or expired.", "AUTH_INVALID_RECOVERY_TOKEN");
      }
      recoveryAccessToken = setRes.data.session.access_token;
      recoverySubject = verifiedIdentity.subject;
    }

    try {
      const internalUser = (
        typeof this.db.user.findUnique === "function"
          ? await this.db.user.findUnique({
              where: { authUserId: recoverySubject },
              select: { id: true, username: true, fullName: true, email: true, phone: true, isActive: true },
            })
          : await this.db.user.findFirst({
              where: { authUserId: recoverySubject },
              select: { id: true, username: true, fullName: true, email: true, phone: true, isActive: true },
            })
      ) as {
        id: bigint;
        username?: string | null;
        fullName?: string | null;
        email?: string | null;
        phone?: string | null;
        isActive: boolean;
      } | null;

      if (!internalUser) {
        throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
      }
      if (!internalUser.isActive) {
        throw new ForbiddenError(
          "Account is inactive or locked and cannot complete password recovery.",
          "ACCOUNT_INACTIVE"
        );
      }

      assertPasswordPolicy(
        input.newPassword,
        {
          username: internalUser.username,
          email: internalUser.email,
          fullName: internalUser.fullName,
          phone: internalUser.phone,
        },
        "newPassword"
      );

      const updated = await recoveryClient.updateUser({ password: input.newPassword });
      if (updated.error) {
        if (isAuthError(updated.error) && (updated.error as { code?: string }).code === "weak_password") {
          throw new AppError("Password does not meet authentication provider policy.", 400, "WEAK_PASSWORD");
        }
        this.providerFailure(updated.error, "AUTH_INVALID_RECOVERY_TOKEN");
      }

      await this.revokeOrphanSession(recoveryAccessToken, "PASSWORD_RESET_GLOBAL_SIGN_OUT", "global");
      return {
        passwordReset: true,
        sessionsRevokedScope: "global",
        accessTokenNotice: ACCESS_TOKEN_EXPIRY_NOTICE,
      };
    } catch (error) {
      await this.revokeOrphanSession(recoveryAccessToken, "PASSWORD_RESET_ABORTED", "local");
      throw error;
    }
  }

  async changePassword(request: NextRequest, input: ChangePasswordInput, clientIp = "internal") {
    const actorId = await this.authenticate(request);
    const currentAccessToken = bearerToken(request);

    this.rateLimiter.consumeOrThrow("change-password:ip", clientIp, AUTH_RATE_LIMITS.changePasswordIp);
    this.rateLimiter.consumeOrThrow("change-password:user", actorId.toString(), AUTH_RATE_LIMITS.changePasswordUser);

    const internalUser = (await this.db.user.findFirst({
      where: { id: actorId, isActive: true },
      select: { id: true, authUserId: true, username: true, fullName: true, email: true, phone: true, isActive: true },
    })) as {
      id: bigint;
      authUserId: string | null;
      username?: string | null;
      fullName?: string | null;
      email: string;
      phone?: string | null;
      isActive: boolean;
    } | null;
    if (!internalUser || !internalUser.isActive || !internalUser.authUserId) {
      throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
    }

    assertPasswordPolicy(
      input.newPassword,
      {
        username: internalUser.username,
        email: internalUser.email,
        fullName: internalUser.fullName,
        phone: internalUser.phone,
      },
      "newPassword"
    );

    // Re-authenticate current password via Supabase Auth (never compare password hashes in PostgreSQL).
    const reauthClient = this.client();
    const reauth = await reauthClient.signInWithPassword({
      email: normalizeEmail(internalUser.email),
      password: input.currentPassword,
    });
    if (reauth.error) {
      this.providerFailure(reauth.error, "AUTH_INVALID_CREDENTIALS");
    }
    const reauthSession = reauth.data.session;
    const reauthUser = reauth.data.user;
    if (!reauthSession?.access_token || !reauthUser?.id || reauthUser.id !== internalUser.authUserId) {
      if (reauthSession?.access_token) {
        await this.revokeOrphanSession(reauthSession.access_token, "CHANGE_PASSWORD_SUBJECT_MISMATCH", "local");
      }
      throw new UnauthorizedError("Current password verification failed.", "AUTH_INVALID_CREDENTIALS");
    }

    try {
      const updated = await reauthClient.updateUser({ password: input.newPassword });
      if (updated.error) {
        if (isAuthError(updated.error) && (updated.error as { code?: string }).code === "weak_password") {
          throw new AppError("Password does not meet authentication provider policy.", 400, "WEAK_PASSWORD");
        }
        this.providerFailure(updated.error, "AUTH_INVALID_CREDENTIALS");
      }
    } catch (error) {
      await this.revokeOrphanSession(reauthSession.access_token, "CHANGE_PASSWORD_FAILED", "local");
      throw error;
    }

    // Global session revocation after password change forces fresh login on all devices.
    await this.revokeOrphanSession(reauthSession.access_token, "PASSWORD_CHANGED_GLOBAL_SIGN_OUT", "global");
    if (currentAccessToken !== reauthSession.access_token) {
      await this.revokeOrphanSession(currentAccessToken, "PASSWORD_CHANGED_CURRENT_SIGN_OUT", "local");
    }

    return {
      passwordChanged: true,
      sessionsRevokedScope: "global",
      reauthenticationRequired: true,
      accessTokenNotice: ACCESS_TOKEN_EXPIRY_NOTICE,
    };
  }

  async refresh(input: RefreshInput, clientIp = "internal") {
    this.rateLimiter.consumeOrThrow("refresh:ip", clientIp, AUTH_RATE_LIMITS.refreshIp);
    return this.session(await this.client().refreshSession({ refresh_token: input.refreshToken }));
  }

  async logout(request: NextRequest) {
    await this.authenticate(request);
    const result = await this.client().admin.signOut(bearerToken(request), "local");
    if (result.error) this.providerFailure(result.error);
    // Supabase revokes the local session/refresh token; do not assume stateless JWT
    // expiry is bypassed without live provider verification.
    return {
      signedOut: true,
      scope: "local",
      accessTokenNotice: ACCESS_TOKEN_EXPIRY_NOTICE,
    };
  }

  async me(request: NextRequest) {
    const actor = await this.authenticate(request);
    const [user, roles, permissions] = await Promise.all([
      this.user(actor),
      this.loadActiveRoleCodes(actor),
      loadEffectivePermissionCatalog(this.db, this.grants, actor, ENABLED_RUNTIME_PERMISSIONS),
    ]);
    return { user, roles, permissions };
  }
}

export const authService = new AuthService(
  prisma as unknown as AuthDb,
  resolveAuthenticatedUserId,
  authSessionClient,
  databaseGrantSource,
  { rateLimiter: defaultAuthRateLimiter }
);
