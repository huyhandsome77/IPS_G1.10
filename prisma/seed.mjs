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

  // =========================================================================
  // 6. Seed GTel OTS Security Equipment Baseline (FR-01 Table 6.2 & Baseline Data)
  // =========================================================================
  console.log("\n=== Seeding GTel OTS Security Asset Management Baseline (FR-01) ===");

  // 6.1. Departments
  const deptTech = await prisma.department.upsert({
    where: { departmentCode: "DEPT_TECH" },
    update: { departmentName: "Kỹ thuật", isActive: true },
    create: { departmentCode: "DEPT_TECH", departmentName: "Kỹ thuật", isActive: true },
  });
  const deptSec = await prisma.department.upsert({
    where: { departmentCode: "DEPT_SEC" },
    update: { departmentName: "Bảo vệ", isActive: true },
    create: { departmentCode: "DEPT_SEC", departmentName: "Bảo vệ", isActive: true },
  });

  // 6.2. Locations
  const locWarehouse = await prisma.location.upsert({
    where: { locationCode: "LOC_WAREHOUSE" },
    update: { locationName: "Kho thiết bị", locationType: "WAREHOUSE", isActive: true },
    create: { locationCode: "LOC_WAREHOUSE", locationName: "Kho thiết bị", locationType: "WAREHOUSE", isActive: true },
  });
  const locTechRoom = await prisma.location.upsert({
    where: { locationCode: "LOC_TECH_ROOM" },
    update: { locationName: "Phòng kỹ thuật", locationType: "ROOM", isActive: true },
    create: { locationCode: "LOC_TECH_ROOM", locationName: "Phòng kỹ thuật", locationType: "ROOM", isActive: true },
  });
  const locMainGate = await prisma.location.upsert({
    where: { locationCode: "LOC_MAIN_GATE" },
    update: { locationName: "Cổng chính", locationType: "AREA", isActive: true },
    create: { locationCode: "LOC_MAIN_GATE", locationName: "Cổng chính", locationType: "AREA", isActive: true },
  });

  // 6.3. Manufacturers
  const mfgNames = ["Hikvision", "Dahua", "Cisco", "Dell", "Motorola", "Honeywell", "ZKTeco"];
  const mfgMap = new Map();
  for (const name of mfgNames) {
    const m = await prisma.manufacturer.upsert({
      where: { manufacturerName: name },
      update: { isActive: true },
      create: { manufacturerName: name, isActive: true },
    });
    mfgMap.set(name, m);
  }

  // 6.4. 5 Parent Security Categories & 14 Sub-categories with Spec Definitions (FR-01 Table 6.2)
  const parentGroups = [
    { code: "GRP_CAMERA", name: "Camera giám sát" },
    { code: "GRP_SENSOR", name: "Cảm biến và thiết bị cảnh báo" },
    { code: "GRP_COMM", name: "Thiết bị truyền tin" },
    { code: "GRP_SERVER", name: "Máy chủ và thiết bị lưu trữ" },
    { code: "GRP_SPECIAL", name: "Thiết bị an ninh chuyên dụng" },
  ];

  const parentMap = new Map();
  for (const g of parentGroups) {
    const p = await prisma.assetCategory.upsert({
      where: { categoryCode: g.code },
      update: { categoryName: g.name, isActive: true, parentId: null },
      create: { categoryCode: g.code, categoryName: g.name, isActive: true, parentId: null },
    });
    parentMap.set(g.code, p);
  }

  const cameraSpecs = [
    { key: "resolution", label: "Độ phân giải", dataType: "STRING", isRequired: true, unit: null },
    { key: "connection_type", label: "Phương thức kết nối", dataType: "STRING", isRequired: true, unit: null },
    { key: "ip_address", label: "Địa chỉ IP", dataType: "STRING", isRequired: false, unit: null },
    { key: "mac_address", label: "Địa chỉ MAC", dataType: "STRING", isRequired: false, unit: null },
    { key: "codec", label: "Chuẩn nén hình ảnh", dataType: "STRING", isRequired: false, unit: null },
  ];

  const sensorSpecs = [
    { key: "detection_type", label: "Đại lượng / Sự kiện phát hiện", dataType: "STRING", isRequired: true, unit: null },
    { key: "connection_type", label: "Phương thức kết nối", dataType: "STRING", isRequired: true, unit: null },
    { key: "detection_range", label: "Phạm vi phát hiện", dataType: "STRING", isRequired: false, unit: "m" },
    { key: "power_source", label: "Nguồn cấp / Loại pin", dataType: "STRING", isRequired: false, unit: null },
  ];

  const commSpecs = [
    { key: "transmission_type", label: "Phương thức truyền / Kết nối chính", dataType: "STRING", isRequired: true, unit: null },
    { key: "port_count", label: "Số cổng kết nối", dataType: "STRING", isRequired: false, unit: "cổng" },
    { key: "frequency_band", label: "Băng tần hoạt động", dataType: "STRING", isRequired: false, unit: null },
    { key: "ip_address", label: "Địa chỉ IP", dataType: "STRING", isRequired: false, unit: null },
  ];

  const serverSpecs = [
    { key: "storage_capacity", label: "Dung lượng lưu trữ tổng", dataType: "STRING", isRequired: true, unit: null },
    { key: "cpu_model", label: "Cấu hình CPU", dataType: "STRING", isRequired: false, unit: null },
    { key: "ram_size", label: "Dung lượng RAM", dataType: "STRING", isRequired: false, unit: null },
    { key: "channel_or_bay_count", label: "Số kênh / Số khay", dataType: "STRING", isRequired: false, unit: null },
  ];

  const specialSpecs = [
    { key: "auth_method", label: "Phương thức xác thực chính", dataType: "STRING", isRequired: true, unit: null },
    { key: "voltage", label: "Điện áp hoạt động", dataType: "STRING", isRequired: false, unit: "V" },
    { key: "interface_protocol", label: "Chuẩn giao tiếp ngoại vi", dataType: "STRING", isRequired: false, unit: null },
  ];

  const subCategoriesConfig = [
    // Camera giám sát
    {
      code: "CAT_CAM_IP",
      name: "Camera IP",
      parentCode: "GRP_CAMERA",
      specs: cameraSpecs,
      models: [
        { code: "DS-2CD2043G2-I", name: "DS-2CD2043G2-I", mfg: "Hikvision" },
        { code: "GEN-CAM-IP", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_CAM_PTZ",
      name: "Camera PTZ",
      parentCode: "GRP_CAMERA",
      specs: cameraSpecs,
      models: [
        { code: "SD6CE445XA-HNR", name: "SD6CE445XA-HNR", mfg: "Dahua" },
        { code: "GEN-CAM-PTZ", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_CAM_THERMAL",
      name: "Camera nhiệt / thân trụ",
      parentCode: "GRP_CAMERA",
      specs: cameraSpecs,
      models: [
        { code: "DS-2TD2617B", name: "DS-2TD2617B", mfg: "Hikvision" },
        { code: "GEN-CAM-THERMAL", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    // Cảm biến và thiết bị cảnh báo
    {
      code: "CAT_SEN_MOTION",
      name: "Cảm biến chuyển động / cửa",
      parentCode: "GRP_SENSOR",
      specs: sensorSpecs,
      models: [
        { code: "PIR-MOTION-01", name: "PIR Motion Sensor", mfg: "Honeywell" },
        { code: "GEN-SEN-MOTION", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_SEN_SMOKE",
      name: "Cảm biến khói / nhiệt",
      parentCode: "GRP_SENSOR",
      specs: sensorSpecs,
      models: [
        { code: "HW-SMOKE-S1", name: "Honeywell Smoke Detector", mfg: "Honeywell" },
        { code: "GEN-SEN-SMOKE", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_SEN_ALARM",
      name: "Nút nhấn khẩn cấp / Còi báo",
      parentCode: "GRP_SENSOR",
      specs: sensorSpecs,
      models: [
        { code: "GEN-SEN-ALARM", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    // Thiết bị truyền tin
    {
      code: "CAT_COM_SWITCH",
      name: "Switch mạng / PoE Switch",
      parentCode: "GRP_COMM",
      specs: commSpecs,
      models: [
        { code: "CISCO-POE-24", name: "Cisco PoE Switch", mfg: "Cisco" },
        { code: "GEN-COM-SWITCH", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_COM_ROUTER",
      name: "Router / Firewall",
      parentCode: "GRP_COMM",
      specs: commSpecs,
      models: [
        { code: "CISCO-ISR-4321", name: "Cisco ISR 4321 Router", mfg: "Cisco" },
        { code: "GEN-COM-ROUTER", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_COM_RADIO",
      name: "Gateway / Bộ đàm",
      parentCode: "GRP_COMM",
      specs: commSpecs,
      models: [
        { code: "MOTO-CP1300", name: "Bộ đàm Motorola CP1300", mfg: "Motorola" },
        { code: "GEN-COM-RADIO", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    // Máy chủ và thiết bị lưu trữ
    {
      code: "CAT_SRV_SERVER",
      name: "Máy chủ (Server)",
      parentCode: "GRP_SERVER",
      specs: serverSpecs,
      models: [
        { code: "PE-R740", name: "PowerEdge R740", mfg: "Dell" },
        { code: "GEN-SRV-SERVER", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_SRV_NVR",
      name: "Đầu ghi hình (NVR / DVR)",
      parentCode: "GRP_SERVER",
      specs: serverSpecs,
      models: [
        { code: "DS-7732NI-I4", name: "Hikvision NVR 32 kênh", mfg: "Hikvision" },
        { code: "GEN-SRV-NVR", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_SRV_STORAGE",
      name: "Thiết bị lưu trữ (NAS / SAN)",
      parentCode: "GRP_SERVER",
      specs: serverSpecs,
      models: [
        { code: "GEN-SRV-STORAGE", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    // Thiết bị an ninh chuyên dụng
    {
      code: "CAT_SPC_ACCESS",
      name: "Thiết bị kiểm soát ra vào (Access Control)",
      parentCode: "GRP_SPECIAL",
      specs: specialSpecs,
      models: [
        { code: "ZK-SPEEDFACE-V5L", name: "ZKTeco SpeedFace V5L", mfg: "ZKTeco" },
        { code: "GEN-SPC-ACCESS", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
    {
      code: "CAT_SPC_GATE",
      name: "Cổng từ / Thiết bị chuyên dụng khác",
      parentCode: "GRP_SPECIAL",
      specs: specialSpecs,
      models: [
        { code: "GEN-SPC-GATE", name: "Model chung / Chưa xác định", mfg: null },
      ],
    },
  ];

  const subCatMap = new Map();
  const modelByCodeMap = new Map();
  const specDefByCatAndKey = new Map();

  for (const sub of subCategoriesConfig) {
    const parent = parentMap.get(sub.parentCode);
    const cat = await prisma.assetCategory.upsert({
      where: { categoryCode: sub.code },
      update: {
        categoryName: sub.name,
        parentId: parent.id,
        isActive: true,
      },
      create: {
        categoryCode: sub.code,
        categoryName: sub.name,
        parentId: parent.id,
        isActive: true,
      },
    });
    subCatMap.set(sub.code, cat);

    for (const s of sub.specs) {
      const def = await prisma.assetSpecDefinition.upsert({
        where: {
          categoryId_key: {
            categoryId: cat.id,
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
          categoryId: cat.id,
          key: s.key,
          label: s.label,
          dataType: s.dataType,
          isRequired: s.isRequired,
          unit: s.unit,
        },
      });
      specDefByCatAndKey.set(`${sub.code}:${s.key}`, def);
    }

    for (const m of sub.models) {
      const mfg = m.mfg ? mfgMap.get(m.mfg) : null;
      let existingMod = await prisma.assetModel.findFirst({
        where: {
          categoryId: cat.id,
          modelCode: m.code,
        },
      });

      if (!existingMod) {
        existingMod = await prisma.assetModel.create({
          data: {
            categoryId: cat.id,
            manufacturerId: mfg ? mfg.id : null,
            modelCode: m.code,
            modelName: m.name,
            isActive: true,
          },
        });
      } else {
        existingMod = await prisma.assetModel.update({
          where: { id: existingMod.id },
          data: {
            manufacturerId: mfg ? mfg.id : null,
            modelName: m.name,
            isActive: true,
          },
        });
      }
      modelByCodeMap.set(m.code, existingMod);
    }
  }

  // 6.5. Seed 6 Baseline Security Assets (matching UI mockData.ts)
  const baselineAssets = [
    {
      assetCode: "TS-0001",
      assetName: "Camera IP Hikvision",
      catCode: "CAT_CAM_IP",
      modelCode: "DS-2CD2043G2-I",
      serialNumber: "SN-CAM-0001",
      conditionStatus: "GOOD",
      lifecycleStatus: "IN_STOCK",
      locationId: locWarehouse.id,
      departmentId: null,
      custodianId: null,
      specs: { resolution: "4 MP", connection_type: "PoE", ip_address: "192.168.1.101" },
    },
    {
      assetCode: "TS-0002",
      assetName: "Camera PTZ Dahua",
      catCode: "CAT_CAM_PTZ",
      modelCode: "SD6CE445XA-HNR",
      serialNumber: "SN-CAM-0002",
      conditionStatus: "GOOD",
      lifecycleStatus: "IN_USE",
      locationId: locMainGate.id,
      departmentId: deptSec.id,
      custodianId: testUser.id,
      specs: { resolution: "4 MP", connection_type: "PoE" },
    },
    {
      assetCode: "TS-0003",
      assetName: "Cảm biến chuyển động cổng chính",
      catCode: "CAT_SEN_MOTION",
      modelCode: "PIR-MOTION-01",
      serialNumber: null,
      conditionStatus: "GOOD",
      lifecycleStatus: "IN_USE",
      locationId: locMainGate.id,
      departmentId: deptSec.id,
      custodianId: null,
      specs: { detection_type: "Chuyển động", connection_type: "Zigbee", detection_range: "12m" },
    },
    {
      assetCode: "TS-0004",
      assetName: "Máy chủ lưu trữ Dell R740",
      catCode: "CAT_SRV_SERVER",
      modelCode: "PE-R740",
      serialNumber: "SN-SRV-7401",
      conditionStatus: "DEGRADED",
      lifecycleStatus: "IN_USE",
      locationId: locTechRoom.id,
      departmentId: deptTech.id,
      custodianId: testUser.id,
      specs: { storage_capacity: "10 TB", cpu_model: "Intel Xeon Silver 4210", ram_size: "64 GB" },
    },
    {
      assetCode: "TS-0005",
      assetName: "Bộ đàm tuần tra Motorola",
      catCode: "CAT_COM_RADIO",
      modelCode: "MOTO-CP1300",
      serialNumber: null,
      conditionStatus: "UNKNOWN",
      lifecycleStatus: "IN_STOCK",
      locationId: locWarehouse.id,
      departmentId: null,
      custodianId: null,
      specs: { transmission_type: "UHF/VHF", frequency_band: "403-447 MHz" },
    },
    {
      assetCode: "TS-0006",
      assetName: "Switch mạng lõi Cisco PoE",
      catCode: "CAT_COM_SWITCH",
      modelCode: "CISCO-POE-24",
      serialNumber: "SN-SW-2401",
      conditionStatus: "BROKEN",
      lifecycleStatus: "IN_USE",
      locationId: locTechRoom.id,
      departmentId: deptTech.id,
      custodianId: null,
      specs: { transmission_type: "Gigabit Ethernet", port_count: "24 cổng" },
    },
  ];

  for (const b of baselineAssets) {
    const mod = modelByCodeMap.get(b.modelCode);
    if (!mod) continue;

    const existingAsset = await prisma.asset.findUnique({
      where: { assetCode: b.assetCode },
    });

    if (!existingAsset) {
      const created = await prisma.asset.create({
        data: {
          assetCode: b.assetCode,
          assetName: b.assetName,
          modelId: mod.id,
          serialNumber: b.serialNumber,
          conditionStatus: b.conditionStatus,
          lifecycleStatus: b.lifecycleStatus,
          locationId: b.locationId,
          departmentId: b.departmentId,
          custodianId: b.custodianId,
          createdBy: testUser.id,
          receivedDate: new Date("2026-11-20T00:00:00.000Z"),
        },
      });

      for (const [k, v] of Object.entries(b.specs)) {
        const def = specDefByCatAndKey.get(`${b.catCode}:${k}`);
        if (def) {
          await prisma.assetSpecification.create({
            data: {
              assetId: created.id,
              definitionId: def.id,
              valueText: v,
            },
          });
        }
      }

      await prisma.assetHistory.create({
        data: {
          assetId: created.id,
          changedBy: testUser.id,
          eventType: "CREATED",
          newValue: JSON.stringify({
            assetCode: created.assetCode,
            lifecycleStatus: created.lifecycleStatus,
            conditionStatus: created.conditionStatus,
          }),
          referenceType: "ASSET",
          referenceId: created.id,
        },
      });
    }
  }

  console.log(`✓ Seeded 5 security parent groups, 14 sub-categories, models, and 6 baseline assets (TS-0001..TS-0006).`);
}

main()
  .catch((err) => {
    console.error("Seed execution failed:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

