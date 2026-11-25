import { PrismaClient } from "@prisma/client";

// Supabase transaction pooler configuration for seed
const connectionUrl = process.env.DATABASE_URL
  ? new URL(process.env.DATABASE_URL)
  : undefined;

if (connectionUrl?.hostname.endsWith(".pooler.supabase.com") && connectionUrl.port === "6543") {
  connectionUrl.searchParams.set("pgbouncer", "true");
  connectionUrl.searchParams.set("connection_limit", "5");
  connectionUrl.searchParams.set("connect_timeout", "10");
  connectionUrl.searchParams.set("pool_timeout", "10");
}

const prisma = new PrismaClient({
  datasourceUrl: connectionUrl?.toString(),
  log: [],
});

/**
 * Environment Guard: Strict verification before modifying database
 */
function verifyDevelopmentEnvironment() {
  const nodeEnv = process.env.NODE_ENV || "development";
  if (nodeEnv === "production") {
    throw new Error("SECURITY HALT: Seeding is strictly forbidden in production environment!");
  }

  const allowedTarget = process.env.DB_MIGRATION_TARGET;
  if (allowedTarget && allowedTarget !== "development" && allowedTarget !== "test") {
    throw new Error(`SECURITY HALT: Target '${allowedTarget}' is not an approved development target.`);
  }

  if (!connectionUrl) {
    throw new Error("SECURITY HALT: Missing DATABASE_URL configuration.");
  }

  // Validate hostname to ensure we are connecting to development database
  const host = connectionUrl.hostname;
  if (!host.includes("supabase.com") && !host.includes("localhost") && !host.includes("127.0.0.1")) {
    throw new Error(`SECURITY HALT: Target host '${host}' is not a recognized development target.`);
  }

  console.log(`[Environment Guard] Passed. Connected to development target: ${host}`);
}

async function main() {
  verifyDevelopmentEnvironment();
  console.log("=== Starting Idempotent Database Seed for G1GO-23 ===");

  // 1. Seed Test User
  console.log("\n1. Seeding Test User...");
  const testUser = await prisma.user.upsert({
    where: { username: "test_engineer" },
    update: {
      fullName: "Test Engineer",
      email: "test.engineer@assetmgmt.internal",
      isActive: true,
    },
    create: {
      username: "test_engineer",
      fullName: "Test Engineer",
      email: "test.engineer@assetmgmt.internal",
      isActive: true,
    },
  });
  console.log(`✓ Test User: id=${testUser.id}, username='${testUser.username}', email='${testUser.email}', active=${testUser.isActive}`);

  // 2. Seed Asset Category
  console.log("\n2. Seeding Asset Category...");
  const category = await prisma.assetCategory.upsert({
    where: { categoryCode: "LAPTOP" },
    update: {
      categoryName: "Máy tính xách tay",
      isActive: true,
    },
    create: {
      categoryCode: "LAPTOP",
      categoryName: "Máy tính xách tay",
      isActive: true,
    },
  });
  console.log(`✓ Asset Category: id=${category.id}, code='${category.categoryCode}', name='${category.categoryName}'`);

  // 3. Seed Manufacturer
  console.log("\n3. Seeding Manufacturer...");
  const manufacturer = await prisma.manufacturer.upsert({
    where: { manufacturerName: "Dell" },
    update: {
      isActive: true,
    },
    create: {
      manufacturerName: "Dell",
      isActive: true,
    },
  });
  console.log(`✓ Manufacturer: id=${manufacturer.id}, name='${manufacturer.manufacturerName}'`);

  // 4. Seed Specification Definitions for LAPTOP Category
  console.log("\n4. Seeding Specification Definitions...");
  const specDefs = [
    { key: "CPU", label: "Bộ vi xử lý", dataType: "STRING", isRequired: true, unit: null },
    { key: "RAM", label: "Bộ nhớ RAM", dataType: "NUMBER", isRequired: true, unit: "GB" },
    { key: "STORAGE", label: "Dung lượng ổ cứng", dataType: "NUMBER", isRequired: true, unit: "GB" },
    { key: "SCREEN_SIZE", label: "Kích thước màn hình", dataType: "NUMBER", isRequired: false, unit: "inch" },
  ];

  const createdSpecs = [];
  for (const s of specDefs) {
    const spec = await prisma.assetSpecDefinition.upsert({
      where: {
        categoryId_key: {
          categoryId: category.id,
          key: s.key,
        },
      },
      update: {
        label: s.label,
        dataType: s.dataType,
        isRequired: s.isRequired,
        unit: s.unit,
      },
      create: {
        categoryId: category.id,
        key: s.key,
        label: s.label,
        dataType: s.dataType,
        isRequired: s.isRequired,
        unit: s.unit,
      },
    });
    createdSpecs.push(spec);
    console.log(`✓ Spec Definition: id=${spec.id}, key='${spec.key}', type=${spec.dataType}, required=${spec.isRequired}, unit=${spec.unit ?? "none"}`);
  }

  // 5. Seed Asset Model (Idempotent find-or-create)
  console.log("\n5. Seeding Asset Model...");
  let model = await prisma.assetModel.findFirst({
    where: {
      categoryId: category.id,
      manufacturerId: manufacturer.id,
      modelCode: "LAT-5440",
    },
  });

  if (!model) {
    model = await prisma.assetModel.create({
      data: {
        categoryId: category.id,
        manufacturerId: manufacturer.id,
        modelCode: "LAT-5440",
        modelName: "Dell Latitude 5440",
        isActive: true,
      },
    });
    console.log(`✓ Created new Asset Model: id=${model.id}, code='${model.modelCode}', name='${model.modelName}'`);
  } else {
    model = await prisma.assetModel.update({
      where: { id: model.id },
      data: {
        modelName: "Dell Latitude 5440",
        isActive: true,
      },
    });
    console.log(`✓ Found existing Asset Model: id=${model.id}, code='${model.modelCode}', name='${model.modelName}'`);
  }

  console.log("\n=== Seed Complete: Summary of Test Baseline Entities ===");
  console.log(`- User ID: ${testUser.id}`);
  console.log(`- Category ID: ${category.id}`);
  console.log(`- Manufacturer ID: ${manufacturer.id}`);
  console.log(`- Model ID: ${model.id}`);
  console.log(`- Spec Definitions: ${createdSpecs.map(s => `${s.key}(id=${s.id})`).join(", ")}`);
  console.log("No Asset records were created. Baseline is ready for API testing.");
}

main()
  .catch((err) => {
    console.error("Seed execution failed:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

