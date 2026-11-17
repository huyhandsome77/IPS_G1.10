import "dotenv/config";
import { createPrismaClient } from "../src/lib/database";

async function main() {
  const prisma = createPrismaClient();
  try {
    const rows = await prisma.$queryRaw<{ result: number }[]>`SELECT 1 AS result`;
    if (rows[0]?.result !== 1) throw new Error("Unexpected query response");
    // Verify the migration and generated model, leaving no probe rows behind.
    await prisma.$transaction(async (tx) => {
      const probe = await tx.connectionCheck.create({ data: {} });
      await tx.connectionCheck.findUniqueOrThrow({ where: { id: probe.id } });
      await tx.connectionCheck.delete({ where: { id: probe.id } });
    });
    console.log("PASS: PostgreSQL SELECT 1 = 1; Prisma create/read/delete succeeded.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error("FAIL: Check DATABASE_URL, PostgreSQL availability, and run npm run db:migrate. Credentials are not logged.");
  process.exitCode = 1;
});
