import { z } from "zod";

// Regex issues do not abort refinements; guard BigInt and reject trailing whitespace.
export const AdminIdSchema = z.string().regex(/^[1-9]\d{0,18}$/).refine(
  value => value.trim() === value && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807")
);
export const AdminPermissionQuerySchema = z.object({
  search: z.string().trim().max(100).default(""),
  userId: AdminIdSchema.optional(),
  userPage: z.coerce.number().int().min(1).max(100000).default(1),
  grantPage: z.coerce.number().int().min(1).max(100000).default(1),
}).strict();

export const CreateGrantSchema = z.object({
  userRoleId: AdminIdSchema,
  permission: z.string().min(1).max(100),
  scope: z.enum(["ALL", "SELF", "DEPARTMENT", "DEPARTMENT_TREE", "LOCATION", "LOCATION_TREE"]),
  departmentId: AdminIdSchema.optional(),
  locationId: AdminIdSchema.optional(),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
}).strict().superRefine((input, context) => {
  const department = input.scope.startsWith("DEPARTMENT"), location = input.scope.startsWith("LOCATION");
  if (department !== Boolean(input.departmentId)) context.addIssue({ code: "custom", path: ["departmentId"], message: "Chọn đơn vị phù hợp với phạm vi." });
  if (location !== Boolean(input.locationId)) context.addIssue({ code: "custom", path: ["locationId"], message: "Chọn vị trí phù hợp với phạm vi." });
});

export type AdminPermissionQuery = z.infer<typeof AdminPermissionQuerySchema>;
export type GrantInput = z.infer<typeof CreateGrantSchema>;
