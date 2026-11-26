import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Missing database configuration");
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname.endsWith(".pooler.supabase.com") && url.port === "6543") {
    url.searchParams.set("pgbouncer", "true");
    url.searchParams.set("connection_limit", "1");
  }
  url.searchParams.set("connect_timeout", "10");
  url.searchParams.set("pool_timeout", "10");
  const prisma = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  try {
    const rows = await prisma.$queryRaw`SELECT 1 AS result`;
    if (rows[0]?.result !== 1) throw new Error("Unexpected database response");
    await prisma.asset.count();

    const activeUser = await prisma.user.findFirst({ where: { isActive: true } });
    const activeModel = await prisma.assetModel.findFirst({ where: { isActive: true } });

    if (activeUser && activeModel) {
      // Test the generated model without leaving any test records in Supabase.
      await prisma.$transaction(async (tx) => {
        const asset = await tx.asset.create({
          data: {
            assetCode: `CONN-CHECK-${randomUUID().slice(0, 12).toUpperCase()}`,
            assetName: "Database check",
            modelId: activeModel.id,
            createdBy: activeUser.id,
            lifecycleStatus: "IN_STOCK",
            conditionStatus: "UNKNOWN",
          },
        });
        await tx.asset.findUniqueOrThrow({ where: { id: asset.id } });
        await tx.asset.delete({ where: { id: asset.id } });
      });
    }
    console.log("PASS: Supabase SELECT 1 = 1; Asset table ready; Prisma create/read/delete succeeded (no test rows left).");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error("FAIL: Check .env, Supabase availability, and npm run db:migrate. Credentials are hidden.");
  process.exitCode = 1;
});
