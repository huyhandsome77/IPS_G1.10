import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../lib/security/password-policy";

const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,49}$/;
const JWT_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const PHONE_INPUT_REGEX = /^\+?[0-9][0-9\s().-]{7,19}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizePhone(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  const normalized = hasPlus ? `+${digits}` : digits;
  return normalized.length <= 20 ? normalized : null;
}

export function looksLikePhoneIdentifier(value: string): boolean {
  const trimmed = value.trim();
  return PHONE_INPUT_REGEX.test(trimmed) && normalizePhone(trimmed) !== null;
}

const PhoneFieldSchema = z
  .string()
  .trim()
  .max(25)
  .refine((val) => val === "" || (PHONE_INPUT_REGEX.test(val) && normalizePhone(val) !== null), {
    message: "Invalid phone number format.",
  })
  .transform((val) => (val === "" ? null : normalizePhone(val)));

export const RegisterSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3)
      .max(50)
      .transform(normalizeUsername)
      .refine((val) => USERNAME_REGEX.test(val), {
        message: "Username must be 3-50 lowercase letters, numbers, dots, underscores, or hyphens.",
      }),
    fullName: z.string().trim().min(2).max(150),
    email: z.string().trim().pipe(z.email().max(150)).transform(normalizeEmail),
    phone: PhoneFieldSchema.nullable().optional(),
    password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    confirmPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Password confirmation does not match.",
  });

export type RegisterInput = z.infer<typeof RegisterSchema>;

// Backward-compatible LoginSchema: accepts legacy { email, password } OR { identifier, password }.
export const LoginSchema = z
  .object({
    email: z.string().trim().pipe(z.email().max(254)).optional(),
    identifier: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1).max(1024),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasEmail = data.email !== undefined;
    const hasIdentifier = data.identifier !== undefined;
    if (!hasEmail && !hasIdentifier) {
      ctx.addIssue({
        code: "custom",
        path: ["identifier"],
        message: "Either email or identifier is required.",
      });
    }
    if (hasEmail && hasIdentifier) {
      ctx.addIssue({
        code: "custom",
        path: ["identifier"],
        message: "Provide either email or identifier, not both.",
      });
    }
  });

export type LoginInput = z.infer<typeof LoginSchema>;

export const ForgotPasswordSchema = z
  .object({
    email: z.string().trim().pipe(z.email().max(254)).transform(normalizeEmail),
  })
  .strict();

export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

const ResetByTokenHashSchema = z
  .object({
    tokenHash: z.string().trim().min(16).max(512),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    confirmPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict();

const ResetByRecoverySessionSchema = z
  .object({
    recoveryAccessToken: z.string().trim().regex(JWT_REGEX, "Invalid recovery access token format."),
    recoveryRefreshToken: z.string().trim().min(1).max(8192),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    confirmPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict();

export const ResetPasswordSchema = z
  .union([ResetByTokenHashSchema, ResetByRecoverySessionSchema])
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Password confirmation does not match.",
  });

export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(1024),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    confirmPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Password confirmation does not match.",
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current password.",
  });

export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;

export const RefreshSchema = z.object({ refreshToken: z.string().min(1).max(8192) }).strict();
export type RefreshInput = z.infer<typeof RefreshSchema>;
