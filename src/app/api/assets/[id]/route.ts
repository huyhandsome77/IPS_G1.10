import { Prisma, AssetStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { prisma } from "../../_lib/prisma";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const asset = await prisma.asset.findUnique({ where: { id } });

  if (!asset) {
    return NextResponse.json({ error: "Asset not found." }, { status: 404 });
  }

  return NextResponse.json(asset);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const data: {
    assetCode?: string;
    name?: string;
    category?: string;
    serial?: string | null;
    macAddress?: string | null;
    ipAddress?: string | null;
    location?: string | null;
    description?: string | null;
    status?: AssetStatus;
  } = {};

  for (const field of ["assetCode", "name", "category"] as const) {
    if (field in body) {
      if (typeof body[field] !== "string" || !body[field].trim()) {
        return NextResponse.json(
          { error: `${field} must be a non-empty string.` },
          { status: 400 },
        );
      }
      data[field] = body[field].trim();
    }
  }

  for (const field of [
    "serial",
    "macAddress",
    "ipAddress",
    "location",
    "description",
  ] as const) {
    if (field in body) {
      if (body[field] !== null && typeof body[field] !== "string") {
        return NextResponse.json(
          { error: `${field} must be a string or null.` },
          { status: 400 },
        );
      }
      data[field] =
        typeof body[field] === "string" ? body[field].trim() || null : null;
    }
  }

  if ("status" in body) {
    if (
      typeof body.status !== "string" ||
      !Object.values(AssetStatus).includes(body.status as AssetStatus)
    ) {
      return NextResponse.json(
        { error: "Invalid asset status." },
        { status: 400 },
      );
    }
    data.status = body.status as AssetStatus;
  }

  try {
    const asset = await prisma.asset.update({ where: { id }, data });
    return NextResponse.json(asset);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return NextResponse.json({ error: "Asset not found." }, { status: 404 });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Asset violates a unique constraint." },
        { status: 409 },
      );
    }
    throw error;
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;

  try {
    await prisma.asset.delete({ where: { id } });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      return NextResponse.json({ error: "Asset not found." }, { status: 404 });
    }
    throw error;
  }
}
