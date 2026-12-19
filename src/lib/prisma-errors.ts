import { Prisma } from "@prisma/client";
import { AppError } from "./errors";

// Class-specific classification; never forward exception text or connection details.
export function databaseUnavailableError(error: unknown): AppError | undefined {
  const initialization = error instanceof Prisma.PrismaClientInitializationError
    && (error.errorCode === "P1001" || error.errorCode === "P1002"
      // Prisma 6.19.3 may omit P1001 on a lazily executed query. This narrowly
      // scoped fallback is pinned to the verified SDK version and exact vendor
      // diagnostic line; unknown initialization/configuration errors stay 500.
      || (error.clientVersion === "6.19.3" && error.errorCode === undefined
        && /^Can't reach database server at `[^`\r\n]+`\r?$/m.test(error.message)));
  const poolTimeout = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2024";
  return initialization || poolTimeout
    ? new AppError("Database is temporarily unavailable.", 503, "DATABASE_UNAVAILABLE") : undefined;
}
