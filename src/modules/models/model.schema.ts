import { z } from "zod";
import { BIGINT_STRING_REGEX } from "./model.constants";

export const CreateModelSchema = z
  .object({
    categoryId: z
      .string()
      .regex(BIGINT_STRING_REGEX, "categoryId phải là chuỗi số nguyên dương BigInt."),
    manufacturerId: z
      .string()
      .regex(BIGINT_STRING_REGEX, "manufacturerId phải là chuỗi số nguyên dương BigInt.")
      .nullable()
      .optional(),
    modelCode: z
      .string()
      .trim()
      .max(100, "Mã mẫu tài sản tối đa 100 ký tự.")
      .regex(/^[A-Za-z0-9_.-]+$/, "Mã model chỉ chấp nhận chữ cái, số, dấu chấm, gạch ngang và gạch dưới.")
      .nullable()
      .optional(),
    modelName: z
      .string()
      .trim()
      .min(1, "Tên mẫu tài sản không được để trống.")
      .max(150, "Tên mẫu tài sản tối đa 150 ký tự."),
    isActive: z.boolean().optional().default(true),
  })
  .strict();
