import { z } from "zod";
import { BIGINT_STRING_REGEX } from "./category.constants";

export const CreateSpecDefinitionSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1, "Key thông số không được rỗng.")
    .max(100, "Key thông số tối đa 100 ký tự.")
    .regex(/^[A-Za-z0-9_]+$/, "Key thông số chỉ chấp nhận chữ cái, số và dấu gạch dưới (_)."),
  label: z
    .string()
    .trim()
    .min(1, "Tên nhãn (label) không được rỗng.")
    .max(150, "Tên nhãn tối đa 150 ký tự."),
  dataType: z.enum(["STRING", "NUMBER", "BOOLEAN", "DATE"], {
    message: "Kiểu dữ liệu chỉ chấp nhận STRING, NUMBER, BOOLEAN, DATE.",
  }),
  unit: z.string().trim().max(50, "Đơn vị đo tối đa 50 ký tự.").nullable().optional(),
  isRequired: z.boolean().optional().default(false),
});

export const CreateCategorySchema = z
  .object({
    categoryCode: z
      .string()
      .trim()
      .min(1, "Mã danh mục không được để trống.")
      .max(50, "Mã danh mục tối đa 50 ký tự.")
      .regex(/^[A-Za-z0-9_-]+$/, "Mã danh mục chỉ chấp nhận chữ cái, số, gạch ngang và gạch dưới."),
    categoryName: z
      .string()
      .trim()
      .min(1, "Tên danh mục không được để trống.")
      .max(150, "Tên danh mục tối đa 150 ký tự."),
    parentId: z
      .string()
      .regex(BIGINT_STRING_REGEX, "parentId phải là chuỗi số nguyên dương BigInt.")
      .nullable()
      .optional(),
    isActive: z.boolean().optional().default(true),
    specDefinitions: z.array(CreateSpecDefinitionSchema).optional().default([]),
  })
  .strict();
