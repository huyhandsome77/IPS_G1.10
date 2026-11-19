import { AssetStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { prisma } from "../_lib/prisma";

const statuses = new Set(Object.values(AssetStatus));

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const status = searchParams.get("status");
  const category = searchParams.get("category");

  if (status && !statuses.has(status as AssetStatus)) {
    return NextResponse.json({ error: "Invalid asset status." }, { status: 400 });
  }

  const assets = await prisma.asset.findMany({
    where: {
      status: status ? (status as AssetStatus) : undefined,
      category: category || undefined,
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(assets);
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const assetCode = typeof body.assetCode === "string" ? body.assetCode.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";

  if (!assetCode || !name || !category) {
    return NextResponse.json(
      { error: "assetCode, name, and category are required." },
      { status: 400 },
    );
  }

  const status = body.status === undefined ? AssetStatus.ACTIVE : body.status;
  if (typeof status !== "string" || !statuses.has(status as AssetStatus)) {
    return NextResponse.json({ error: "Invalid asset status." }, { status: 400 });
  }

  const asset = await prisma.asset.create({
    data: {
      assetCode,
      name,
      category,
      serial: typeof body.serial === "string" ? body.serial.trim() || null : null,
      macAddress: typeof body.macAddress === "string" ? body.macAddress.trim() || null : null,
      ipAddress: typeof body.ipAddress === "string" ? body.ipAddress.trim() || null : null,
      location: typeof body.location === "string" ? body.location.trim() || null : null,
      description: typeof body.description === "string" ? body.description.trim() || null : null,
      status: status as AssetStatus,
    },
  });

  return NextResponse.json(asset, { status: 201 });
}
