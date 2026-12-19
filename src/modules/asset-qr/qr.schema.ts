import { z } from "zod";
import { BadRequestError } from "../../lib/errors";

export const QrTokenSchema = z.uuidv4();
export const QrAssetIdSchema = z.string().regex(/^[1-9]\d{0,18}$/)
  .refine((value) => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807"));
export const QrImageQuerySchema = z.strictObject({
  format: z.enum(["png", "svg"]).default("png"),
  download: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
});

export function parseQrValue<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestError("Invalid QR path or query parameters.", "VALIDATION_ERROR");
  return result.data;
}

export function parseQrQuery(params: URLSearchParams, image = false) {
  const values: Record<string, string> = Object.create(null);
  for (const [key, value] of params) {
    if (Object.hasOwn(values, key)) throw new BadRequestError("Duplicate query parameters.", "VALIDATION_ERROR");
    values[key] = value;
  }
  return image ? parseQrValue(QrImageQuerySchema, values)
    : (parseQrValue(z.strictObject({}), values), { format: "png" as const, download: false });
}
