import { BadRequestError } from "../errors";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

export interface PasswordPersonalInfo {
  username?: string | null;
  email?: string | null;
  fullName?: string | null;
  phone?: string | null;
}

export interface PasswordValidationResult {
  valid: boolean;
  violations: string[];
}

// Curated denylist of common / weak passwords (normalized lowercase, stripped of simple leet/punctuation variants).
const COMMON_PASSWORDS = new Set<string>([
  "password",
  "password1",
  "password123",
  "password1234",
  "passw0rd",
  "p@ssword",
  "p@ssw0rd",
  "p@ssw0rd1",
  "p@ssword1",
  "p@ssword123",
  "password1!",
  "password@1",
  "password@123",
  "qwerty",
  "qwerty123",
  "qwerty123!",
  "qwertyuiop",
  "12345678",
  "123456789",
  "1234567890",
  "12345678a",
  "12345678a!",
  "abc12345",
  "abc12345!",
  "abcd1234",
  "abcd1234!",
  "admin123",
  "admin123!",
  "admin@123",
  "admin@1234",
  "administrator",
  "welcome1",
  "welcome1!",
  "welcome123",
  "welcome@123",
  "letmein1",
  "letmein1!",
  "iloveyou",
  "changeme",
  "changeme1!",
  "default1!",
  "test1234",
  "test1234!",
  "test@123",
  "user1234",
  "user@123",
  "security1!",
  "ips12345",
  "ips@1234",
  "ipsg110!",
  "vietnam1!",
  "saigon123",
  "hanoi123",
  "matkhau1!",
  "matkhau123",
]);

function normalizeForCommonCheck(value: string): string {
  return value.toLowerCase();
}

function normalizeLeetBase(value: string): string {
  return value
    .toLowerCase()
    .replaceAll("@", "a")
    .replaceAll("4", "a")
    .replaceAll("3", "e")
    .replaceAll("0", "o")
    .replaceAll("$", "s")
    .replaceAll("5", "s")
    .replaceAll("7", "t")
    .replace(/[^a-z0-9]/g, "");
}

function normalizeLeetAlpha(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9@$!]/g, "")
    .replaceAll("@", "a")
    .replaceAll("4", "a")
    .replaceAll("3", "e")
    .replaceAll("0", "o")
    .replaceAll("$", "s")
    .replaceAll("5", "s")
    .replaceAll("7", "t")
    .replace(/[0-9!]+$/g, "")
    .replaceAll("1", "i")
    .replace(/[^a-z]/g, "");
}

function extractPersonalTokens(info?: PasswordPersonalInfo): string[] {
  if (!info) return [];
  const tokens = new Set<string>();

  if (info.username) {
    const clean = info.username.trim().toLowerCase();
    if (clean.length >= 3) tokens.add(clean);
    for (const part of clean.split(/[._-]+/)) {
      if (part.length >= 3) tokens.add(part);
    }
  }

  if (info.email) {
    const email = info.email.trim().toLowerCase();
    const localPart = email.split("@")[0] ?? "";
    if (localPart.length >= 3) tokens.add(localPart);
    for (const part of localPart.split(/[._+-]+/)) {
      if (part.length >= 3) tokens.add(part);
    }
  }

  if (info.fullName) {
    // Fold Vietnamese diacritics for ASCII comparison so e.g. "Nguyễn" blocks "nguyen" too.
    const folded = info.fullName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/gi, "d")
      .trim()
      .toLowerCase();
    const compact = folded.replace(/\s+/g, "");
    if (compact.length >= 4) tokens.add(compact);
    for (const word of folded.split(/\s+/)) {
      if (word.length >= 3) tokens.add(word);
    }
  }

  if (info.phone) {
    const digits = info.phone.replace(/\D/g, "");
    if (digits.length >= 6) {
      tokens.add(digits);
      // Also check local 9-digit suffix (e.g. without +84/0 prefix)
      if (digits.length >= 9) tokens.add(digits.slice(-9));
    }
  }

  return [...tokens];
}

export function validatePasswordPolicy(
  password: string,
  personalInfo?: PasswordPersonalInfo
): PasswordValidationResult {
  const violations: string[] = [];

  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    violations.push(`Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`);
  }
  if (/\s/.test(password)) {
    violations.push("Password must not contain whitespace.");
  }
  if (!/[A-Z]/.test(password)) {
    violations.push("Password must contain at least one uppercase letter.");
  }
  if (!/[a-z]/.test(password)) {
    violations.push("Password must contain at least one lowercase letter.");
  }
  if (!/[0-9]/.test(password)) {
    violations.push("Password must contain at least one digit.");
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    violations.push("Password must contain at least one special character.");
  }

  const lower = normalizeForCommonCheck(password);
  const leetBase = normalizeLeetBase(password);
  const leetAlpha = normalizeLeetAlpha(password);
  const strippedAlpha = lower.replace(/[^a-z]/g, "");
  if (
    COMMON_PASSWORDS.has(lower) ||
    COMMON_PASSWORDS.has(leetBase) ||
    (leetAlpha.length >= 6 && COMMON_PASSWORDS.has(leetAlpha)) ||
    (strippedAlpha.length >= 6 && COMMON_PASSWORDS.has(strippedAlpha))
  ) {
    violations.push("Password is too common and not permitted.");
  }

  const personalTokens = extractPersonalTokens(personalInfo);
  if (personalTokens.some((token) => lower.includes(token))) {
    violations.push("Password must not contain your personal information (username, email, name, or phone).");
  }

  return { valid: violations.length === 0, violations };
}

export function assertPasswordPolicy(
  password: string,
  personalInfo?: PasswordPersonalInfo,
  field = "password"
): void {
  const result = validatePasswordPolicy(password, personalInfo);
  if (!result.valid) {
    const error = new BadRequestError(
      `Password does not meet security policy: ${result.violations[0]}`,
      "WEAK_PASSWORD"
    ) as BadRequestError & { field?: string; details?: { violations: string[] } };
    error.field = field;
    error.details = { violations: result.violations };
    throw error;
  }
}
