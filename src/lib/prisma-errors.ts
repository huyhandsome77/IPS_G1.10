import { Prisma } from "@prisma/client";
import { AppError } from "./errors";

// Class-specific codes only; never forward exception text or connection details.
export function databaseUnavailableError(error: unknown): AppError | undefined {
  const initialization = error instanceof Prisma.PrismaClientInitializationError
    && (error.errorCode === "P1001" || error.errorCode === "P1002");
  const poolTimeout = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2024";
  return initialization || poolTimeout
    ? new AppError("Database is temporarily unavailable.", 503, "DATABASE_UNAVAILABLE") : undefined;
}
