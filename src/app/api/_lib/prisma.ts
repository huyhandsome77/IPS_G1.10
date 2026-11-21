import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

// Supabase transaction pooler: use Prisma's PgBouncer-compatible query mode.
const connectionUrl = process.env.DATABASE_URL
  ? new URL(process.env.DATABASE_URL)
  : undefined;
if (connectionUrl?.hostname.endsWith(".pooler.supabase.com") && connectionUrl.port === "6543") {
  connectionUrl.searchParams.set("pgbouncer", "true");
  connectionUrl.searchParams.set("connection_limit", "5");
  connectionUrl.searchParams.set("connect_timeout", "10");
  connectionUrl.searchParams.set("pool_timeout", "10");
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: connectionUrl?.toString(),
    log: [],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
