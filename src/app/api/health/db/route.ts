import { connection, NextResponse } from "next/server";

import { prisma } from "../../_lib/prisma";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    const [rows] = await prisma.$transaction([
      prisma.$queryRaw<{ result: number }[]>`SELECT 1 AS result`,
      // Verify that the Asset migration exists as well as the connection.
      prisma.asset.count(),
    ]);
    if (rows[0]?.result !== 1) throw new Error("Unexpected database response");
    return NextResponse.json(
      { status: "ok", database: "connected", schema: "ready", result: 1 },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { status: "error", database: "unavailable_or_schema_missing" },
      { status: 503, headers },
    );
  }
}
