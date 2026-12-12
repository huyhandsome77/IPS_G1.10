import type { NextRequest } from "next/server";
import { TooManyRequestsError } from "../errors";

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Pluggable rate-limiter store interface.
 * Default implementation uses bounded in-memory sliding windows (suitable for single-instance
 * deployments and local tests). Multi-instance production deployments MUST inject a shared
 * backing store (e.g. Redis or PostgreSQL) once approved by infrastructure governance.
 */
export interface RateLimiterStore {
  consume(key: string, rule: RateLimitRule, now?: number): RateLimitCheckResult;
  peek(key: string, rule: RateLimitRule, now?: number): RateLimitCheckResult;
  reset(key: string): void;
}

const MAX_IN_MEMORY_KEYS = 10_000;

export class InMemorySlidingWindowStore implements RateLimiterStore {
  private readonly buckets = new Map<string, number[]>();

  private prune(key: string, windowMs: number, now: number): number[] {
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    if (!existing) return [];
    const active = existing.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      this.buckets.delete(key);
    } else if (active.length !== existing.length) {
      this.buckets.set(key, active);
    }
    return active;
  }

  private evictIfFull(now: number, windowMs: number): void {
    if (this.buckets.size < MAX_IN_MEMORY_KEYS) return;
    // First remove expired entries across buckets
    for (const [k, timestamps] of this.buckets.entries()) {
      if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= now - windowMs) {
        this.buckets.delete(k);
      }
    }
    // If still full, evict oldest inserted keys (Map preserves insertion order)
    while (this.buckets.size >= MAX_IN_MEMORY_KEYS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  peek(key: string, rule: RateLimitRule, now = Date.now()): RateLimitCheckResult {
    const active = this.prune(key, rule.windowMs, now);
    if (active.length >= rule.limit) {
      const retryAfterMs = Math.max(1000, active[0] + rule.windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }
    return {
      allowed: true,
      remaining: Math.max(0, rule.limit - active.length),
      retryAfterSeconds: 0,
    };
  }

  consume(key: string, rule: RateLimitRule, now = Date.now()): RateLimitCheckResult {
    const active = this.prune(key, rule.windowMs, now);
    if (active.length >= rule.limit) {
      const retryAfterMs = Math.max(1000, active[0] + rule.windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }
    this.evictIfFull(now, rule.windowMs);
    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, rule.limit - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}

const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_REGEX = /^[0-9a-fA-F:]{2,45}$/;

function isValidIpLiteral(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 45) return false;
  if (IPV4_REGEX.test(trimmed)) return true;
  if (trimmed.includes(":") && IPV6_REGEX.test(trimmed)) return true;
  return false;
}

/**
 * Extracts client IP safely.
 * NEVER trusts client-supplied X-Forwarded-For / X-Real-IP unless AUTH_TRUSTED_PROXY=true
 * is explicitly configured by the deployment operator.
 */
export function extractClientIp(request?: NextRequest, env: NodeJS.ProcessEnv = process.env): string {
  if (!request) return "internal";
  const trustedProxy = env.AUTH_TRUSTED_PROXY === "true";
  if (trustedProxy) {
    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const hops = Math.max(1, Number.parseInt(env.AUTH_TRUSTED_PROXY_HOPS ?? "1", 10) || 1);
      const parts = xff.split(",").map((part) => part.trim()).filter(Boolean);
      const candidate = parts[Math.max(0, parts.length - hops)];
      if (candidate && isValidIpLiteral(candidate)) {
        return candidate;
      }
    }
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp && isValidIpLiteral(realIp)) {
      return realIp;
    }
  }
  const nextIp = (request as NextRequest & { ip?: string }).ip?.trim();
  if (nextIp && isValidIpLiteral(nextIp)) {
    return nextIp;
  }
  return "direct-untrusted";
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export const AUTH_RATE_LIMITS = {
  loginFailedIdentifier: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  loginIp: { limit: 20, windowMs: FIFTEEN_MINUTES_MS },
  registerIp: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  registerIdentifier: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  forgotPasswordIp: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  forgotPasswordEmail: { limit: 3, windowMs: FIFTEEN_MINUTES_MS },
  resetPasswordIp: { limit: 10, windowMs: FIFTEEN_MINUTES_MS },
  changePasswordUser: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  changePasswordIp: { limit: 15, windowMs: FIFTEEN_MINUTES_MS },
  refreshIp: { limit: 30, windowMs: FIFTEEN_MINUTES_MS },
} as const satisfies Record<string, RateLimitRule>;

export class AuthRateLimiter {
  constructor(
    private readonly store: RateLimiterStore = new InMemorySlidingWindowStore(),
    private readonly now: () => number = () => Date.now()
  ) {}

  consumeOrThrow(bucket: string, key: string, rule: RateLimitRule): void {
    const res = this.store.consume(`${bucket}:${key}`, rule, this.now());
    if (!res.allowed) {
      throw new TooManyRequestsError(
        "Too many authentication attempts. Please try again later.",
        "AUTH_RATE_LIMITED",
        res.retryAfterSeconds
      );
    }
  }

  assertNotBlocked(bucket: string, key: string, rule: RateLimitRule): void {
    const res = this.store.peek(`${bucket}:${key}`, rule, this.now());
    if (!res.allowed) {
      throw new TooManyRequestsError(
        "Too many failed authentication attempts. Please try again later.",
        "AUTH_RATE_LIMITED",
        res.retryAfterSeconds
      );
    }
  }

  recordFailure(bucket: string, key: string, rule: RateLimitRule): void {
    this.store.consume(`${bucket}:${key}`, rule, this.now());
  }

  reset(bucket: string, key: string): void {
    this.store.reset(`${bucket}:${key}`);
  }
}

export const defaultAuthRateLimiter = new AuthRateLimiter();
