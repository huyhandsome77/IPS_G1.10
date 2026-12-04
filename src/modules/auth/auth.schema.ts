import { z } from "zod";

export const LoginSchema = z.object({ email: z.email().trim().max(254), password: z.string().min(1).max(1024) }).strict();
export const RefreshSchema = z.object({ refreshToken: z.string().min(1).max(8192) }).strict();
