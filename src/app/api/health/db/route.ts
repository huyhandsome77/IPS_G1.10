import { connection, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";

export async function GET() {
  // Request-time execution with cacheComponents; Node.js is the default runtime.
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    const rows = await getPrisma().$queryRaw<{ result: number }[]>`SELECT 1 AS result`;
    if (rows[0]?.result !== 1) throw new Error("Unexpected database response");
    return NextResponse.json(
      { status: "ok", database: "connected", result: 1 },
      { headers },
    );
  } catch {
    // Never expose connection strings, credentials, or driver errors to callers.
    return NextResponse.json(
      { status: "error", database: "unavailable" },
      { status: 503, headers },
    );
  }
}
