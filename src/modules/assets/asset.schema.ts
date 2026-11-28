import { z } from "zod";
import { POSTGRES_MAX_BIGINT } from "./asset.constants";

/**
 * Checks whether a given string is a valid calendar date in YYYY-MM-DD format.
 * Prevents invalid dates such as 2026-02-30 or 2023-02-29 (non-leap year).
 */
export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Validates and safely parses an ID to a canonical string representing a PostgreSQL positive BigInt.
 * Guarantees no loss of precision:
 * - If string: must match /^[1-9]\d*$/ and be <= POSTGRES_MAX_BIGINT
 * - If number: must be Number.isSafeInteger(val) and val > 0
 */
export const SafeBigIntIdSchema = z
  .union([z.string(), z.number()])
  .refine(
    (val) => {
      if (typeof val === "number") {
        return Number.isSafeInteger(val) && val > 0;
      }
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (!/^[1-9]\d*$/.test(trimmed)) return false;
        try {
          const b = BigInt(trimmed);
          return b > BigInt(0) && b <= POSTGRES_MAX_BIGINT;
        } catch {
          return false;
        }
      }
      return false;
    },
    {
      message: "ID phải là số nguyên dương hợp lệ và không vượt quá giới hạn BigInt",
    }
  )
  .transform((val) => {
    if (typeof val === "number") return String(val);
    return val.trim();
  });

export const DateStringSchema = z
  .string()
  .trim()
  .refine(
    (val) => isValidCalendarDate(val),
    "Ngày phải có định dạng YYYY-MM-DD và hợp lệ trên lịch thực tế"
  )
  .nullable()
  .optional();

export const AssetSpecificationItemSchema = z
  .object({
    definitionId: SafeBigIntIdSchema,
    value: z.union([z.string(), z.number(), z.boolean()]),
  })
  .strict();

export const VALID_CONDITION_STATUSES = [
  "UNKNOWN",
  "GOOD",
  "DEGRADED",
  "BROKEN",
] as const;

export const CreateAssetSchema = z
  .object({
    modelId: SafeBigIntIdSchema,
    assetCode: z
      .string()
      .trim()
      .min(1, "assetCode không được để trống")
      .max(50, "assetCode tối đa 50 ký tự"),
    assetName: z
      .string()
      .trim()
      .min(1, "assetName không được để trống")
      .max(200, "assetName tối đa 200 ký tự"),
    serialNumber: z
      .string()
      .trim()
      .max(150, "serialNumber tối đa 150 ký tự")
      .transform((val) => (val === "" ? null : val))
      .nullable()
      .optional(),
    description: z
      .string()
      .trim()
      .max(2000, "description tối đa 2000 ký tự")
      .transform((val) => (val === "" ? null : val))
      .nullable()
      .optional(),
    conditionStatus: z
      .enum(VALID_CONDITION_STATUSES, {
        message:
          "conditionStatus phải thuộc một trong các giá trị: UNKNOWN, GOOD, DEGRADED, BROKEN",
      })
      .optional(),
    locationId: SafeBigIntIdSchema.nullable().optional(),
    receivedDate: DateStringSchema,
    warrantyExpiryDate: DateStringSchema,
    specifications: z.array(AssetSpecificationItemSchema).optional().default([]),
  })
  .strict();

export const UpdateAssetSchema = z
  .object({
    assetName: z
      .string()
      .trim()
      .min(1, "assetName không được để trống")
      .max(200, "assetName tối đa 200 ký tự")
      .optional(),
    serialNumber: z
      .string()
      .trim()
      .max(150, "serialNumber tối đa 150 ký tự")
      .transform((val) => (val === "" ? null : val))
      .nullable()
      .optional(),
    description: z
      .string()
      .trim()
      .max(2000, "description tối đa 2000 ký tự")
      .transform((val) => (val === "" ? null : val))
      .nullable()
      .optional(),
    receivedDate: DateStringSchema,
    warrantyExpiryDate: DateStringSchema,
    conditionStatus: z
      .string()
      .trim()
      .max(50, "conditionStatus tối đa 50 ký tự")
      .optional(),
    specifications: z.array(AssetSpecificationItemSchema).optional(),
  })
  .strict();
