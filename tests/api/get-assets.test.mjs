import assert from "node:assert/strict";
import { test, before, after, describe } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3005";
const RUN_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

let activeUser;
let activeModel;
let activeCategory;
let testAssetActive;
let testAssetSoftDeleted;
let testAssetMinFields;

// Helper to make GET requests to the API
async function getApi(path) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: {
      "accept": "application/json",
    },
  });

  const json = await response.json();
  return { status: response.status, data: json };
}

before(async () => {
  // 1. Query active user dynamically
  activeUser = await prisma.user.findFirst({
    where: { isActive: true },
  });
  assert.ok(activeUser, "Database must have at least one active user");

  // 2. Query active model with category and spec definitions
  activeModel = await prisma.assetModel.findFirst({
    where: {
      isActive: true,
      category: { isActive: true },
    },
    include: {
      category: {
        include: {
          specDefinitions: true,
        },
      },
    },
  });
  assert.ok(activeModel, "Database must have at least one active model");
  activeCategory = activeModel.category;

  // 3. Create a primary active asset with specifications for testing
  const activeCode = `TEST-AST-${RUN_ID}-ACT-${Math.random().toString(36).slice(2, 7)}`.toUpperCase();
  const activeSerial = `TEST-SN-${RUN_ID}-ACT-${Math.random().toString(36).slice(2, 7)}`.toUpperCase();

  testAssetActive = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: activeCode,
      assetName: `Active Test Asset ${RUN_ID}`,
      serialNumber: activeSerial,
      description: "Asset created for GET integration tests",
      receivedDate: new Date("2026-11-20T00:00:00.000Z"),
      warrantyExpiryDate: new Date("2028-11-20T00:00:00.000Z"),
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
    },
  });

  // Attach specifications if definitions exist
  if (activeCategory.specDefinitions && activeCategory.specDefinitions.length > 0) {
    for (const def of activeCategory.specDefinitions) {
      let val = "GET Test Spec Value";
      if (def.dataType === "NUMBER") val = "42";
      if (def.dataType === "BOOLEAN") val = "true";
      if (def.dataType === "DATE") val = "2026-11-20";

      await prisma.assetSpecification.create({
        data: {
          assetId: testAssetActive.id,
          definitionId: def.id,
          valueText: val,
        },
      });
    }
  }

  // Record history for active asset
  await prisma.assetHistory.create({
    data: {
      assetId: testAssetActive.id,
      changedBy: activeUser.id,
      eventType: "CREATED",
      fieldName: null,
      oldValue: null,
      newValue: JSON.stringify({
        assetCode: testAssetActive.assetCode,
        lifecycleStatus: testAssetActive.lifecycleStatus,
        conditionStatus: testAssetActive.conditionStatus,
      }),
      referenceType: "ASSET",
      referenceId: testAssetActive.id,
    },
  });

  // 4. Create a soft-deleted asset (deletedAt != null)
  const softDeletedCode = `TEST-AST-${RUN_ID}-DEL-${Math.random().toString(36).slice(2, 7)}`.toUpperCase();
  testAssetSoftDeleted = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: softDeletedCode,
      assetName: `Soft-Deleted Asset ${RUN_ID}`,
      serialNumber: `TEST-SN-${RUN_ID}-DEL-${Math.random().toString(36).slice(2, 7)}`.toUpperCase(),
      description: "Soft deleted asset for testing GET filters",
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
      deletedAt: new Date(),
    },
  });

  // 5. Create an asset with minimal fields (nulls for optional fields, no specs)
  const minCode = `TEST-AST-${RUN_ID}-MIN-${Math.random().toString(36).slice(2, 7)}`.toUpperCase();
  testAssetMinFields = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: minCode,
      assetName: `Min Fields Asset ${RUN_ID}`,
      serialNumber: null,
      description: null,
      receivedDate: null,
      warrantyExpiryDate: null,
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
    },
  });
});

after(async () => {
  try {
    // 1. Delete asset histories
    await prisma.assetHistory.deleteMany({
      where: {
        asset: {
          assetCode: {
            startsWith: `TEST-AST-${RUN_ID}`,
            mode: "insensitive",
          },
        },
      },
    });

    // 2. Delete asset specifications
    await prisma.assetSpecification.deleteMany({
      where: {
        asset: {
          assetCode: {
            startsWith: `TEST-AST-${RUN_ID}`,
            mode: "insensitive",
          },
        },
      },
    });

    // 3. Delete assets
    await prisma.asset.deleteMany({
      where: {
        assetCode: {
          startsWith: `TEST-AST-${RUN_ID}`,
          mode: "insensitive",
        },
      },
    });
  } catch (err) {
    console.error("Cleanup error in after():", err);
  } finally {
    await prisma.$disconnect();
  }
});

describe("PHASE 4: GET /api/assets (List)", () => {
  test("TC-GL-01: Trả về HTTP 200 với danh sách tài sản theo cấu trúc uniform api-response", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(typeof res.data.message, "string");
    assert.ok(Array.isArray(res.data.data), "data must be an array");
    assert.ok(res.data.data.length > 0, "Array should contain assets");
  });

  test("TC-GL-02: Bỏ qua tài sản đã soft-deleted (deletedAt != null)", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const items = res.data.data;
    const deletedFound = items.find(
      (a) => a.id === testAssetSoftDeleted.id.toString() || a.assetCode === testAssetSoftDeleted.assetCode
    );
    assert.equal(deletedFound, undefined, "Soft-deleted asset must not appear in GET /api/assets list");
  });

  test("TC-GL-03: Sắp xếp theo thứ tự createdAt DESC", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const items = res.data.data;
    assert.ok(items.length >= 2, "Need at least 2 items to verify sorting");

    for (let i = 0; i < items.length - 1; i++) {
      const currentCreatedAt = new Date(items[i].createdAt).getTime();
      const nextCreatedAt = new Date(items[i + 1].createdAt).getTime();
      assert.ok(
        currentCreatedAt >= nextCreatedAt,
        `Items must be sorted descending: item[${i}] (${items[i].createdAt}) >= item[${i + 1}] (${items[i + 1].createdAt})`
      );
    }
  });

  test("TC-GL-04: Chứa Model và Category qua Model (không có category_id trực tiếp trên Asset)", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const target = res.data.data.find((a) => a.id === testAssetActive.id.toString());
    assert.ok(target, "Active test asset should be found in list");

    assert.ok(target.model, "Asset must include model");
    assert.equal(typeof target.model.id, "string");
    assert.equal(typeof target.model.modelCode, "string");
    assert.equal(typeof target.model.modelName, "string");

    assert.ok(target.model.category, "Model must include category");
    assert.equal(typeof target.model.category.id, "string");
    assert.equal(typeof target.model.category.categoryCode, "string");
    assert.equal(typeof target.model.category.categoryName, "string");

    // Asset DTO must not expose category_id directly
    assert.equal(target.categoryId, undefined, "Asset must not have direct categoryId property");
    assert.equal(target.category_id, undefined, "Asset must not have direct category_id property");
  });

  test("TC-GL-05: Chứa Specifications và Thông tin Definition tương ứng", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const target = res.data.data.find((a) => a.id === testAssetActive.id.toString());
    assert.ok(target, "Active test asset should be found");
    assert.ok(Array.isArray(target.specifications), "specifications must be an array");

    if (target.specifications.length > 0) {
      const spec = target.specifications[0];
      assert.equal(typeof spec.definitionId, "string");
      assert.match(spec.definitionId, /^[1-9]\d*$/);
      assert.equal(typeof spec.key, "string");
      assert.equal(typeof spec.label, "string");
      assert.equal(typeof spec.dataType, "string");
    }
  });

  test("TC-GL-06: Tất cả BigInt IDs được serialize dạng chuỗi số an toàn", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const target = res.data.data.find((a) => a.id === testAssetActive.id.toString());
    assert.ok(target);

    assert.equal(typeof target.id, "string");
    assert.match(target.id, /^[1-9]\d*$/);

    assert.equal(typeof target.createdBy, "string");
    assert.match(target.createdBy, /^[1-9]\d*$/);

    assert.equal(typeof target.model.id, "string");
    assert.match(target.model.id, /^[1-9]\d*$/);

    assert.equal(typeof target.model.category.id, "string");
    assert.match(target.model.category.id, /^[1-9]\d*$/);

    for (const spec of target.specifications) {
      assert.equal(typeof spec.definitionId, "string");
      assert.match(spec.definitionId, /^[1-9]\d*$/);
    }
  });

  test("TC-GL-07: Định dạng Date (YYYY-MM-DD) và DateTime (ISO 8601)", async () => {
    const res = await getApi("/api/assets");
    assert.equal(res.status, 200);
    const target = res.data.data.find((a) => a.id === testAssetActive.id.toString());
    assert.ok(target);

    assert.match(target.receivedDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(target.warrantyExpiryDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!isNaN(Date.parse(target.createdAt)), "createdAt must be valid ISO date");
    assert.ok(!isNaN(Date.parse(target.updatedAt)), "updatedAt must be valid ISO date");
  });
});

describe("PHASE 4: GET /api/assets/[id] (Detail)", () => {
  test("TC-GD-01: Lấy chi tiết tài sản thành công với ID hợp lệ trả về HTTP 200", async () => {
    const res = await getApi(`/api/assets/${testAssetActive.id.toString()}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, testAssetActive.id.toString());
    assert.equal(res.data.data.assetCode, testAssetActive.assetCode);
    assert.equal(res.data.data.assetName, testAssetActive.assetName);
  });

  test("TC-GD-02: Chi tiết tài sản có đầy đủ quan hệ Model, Category, Specifications", async () => {
    const res = await getApi(`/api/assets/${testAssetActive.id.toString()}`);
    assert.equal(res.status, 200);
    const asset = res.data.data;

    assert.ok(asset.model);
    assert.equal(asset.model.id, activeModel.id.toString());
    assert.ok(asset.model.category);
    assert.equal(asset.model.category.id, activeCategory.id.toString());
    assert.ok(Array.isArray(asset.specifications));
  });

  test("TC-GD-03: Trả về HTTP 404 ASSET_NOT_FOUND khi ID không tồn tại", async () => {
    const nonExistentId = "9223372036854770000";
    const res = await getApi(`/api/assets/${nonExistentId}`);
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("TC-GD-04: Trả về HTTP 404 ASSET_NOT_FOUND khi tài sản đã bị soft-deleted", async () => {
    const res = await getApi(`/api/assets/${testAssetSoftDeleted.id.toString()}`);
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("TC-GD-05: Trả về HTTP 400 INVALID_ASSET_ID khi ID không phải chuỗi số (e.g. abc)", async () => {
    const res = await getApi("/api/assets/abc");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });

  test("TC-GD-06: Trả về HTTP 400 INVALID_ASSET_ID khi ID là 0", async () => {
    const res = await getApi("/api/assets/0");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });

  test("TC-GD-07: Trả về HTTP 400 INVALID_ASSET_ID khi ID là số âm", async () => {
    const res = await getApi("/api/assets/-5");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });

  test("TC-GD-08: Trả về HTTP 400 INVALID_ASSET_ID khi ID có số thập phân", async () => {
    const res = await getApi("/api/assets/12.34");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });

  test("TC-GD-09: Trả về HTTP 400 INVALID_ASSET_ID khi ID vượt quá BigInt max", async () => {
    const overflowId = "9223372036854775808"; // POSTGRES_MAX_BIGINT + 1
    const res = await getApi(`/api/assets/${overflowId}`);
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });

  test("TC-GD-10: Xử lý tài sản có các trường tùy chọn null trả về đúng null", async () => {
    const res = await getApi(`/api/assets/${testAssetMinFields.id.toString()}`);
    assert.equal(res.status, 200);
    const asset = res.data.data;
    assert.equal(asset.serialNumber, null);
    assert.equal(asset.description, null);
    assert.equal(asset.receivedDate, null);
    assert.equal(asset.warrantyExpiryDate, null);
    assert.deepEqual(asset.specifications, []);
  });
});

describe("PHASE 4: GET /api/assets?assetCode=... (Lookup by assetCode)", () => {
  test("TC-AC-01: Tìm kiếm chính xác theo mã tài sản hợp lệ trả về HTTP 200", async () => {
    const res = await getApi(`/api/assets?assetCode=${encodeURIComponent(testAssetActive.assetCode)}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, testAssetActive.id.toString());
    assert.equal(res.data.data.assetCode, testAssetActive.assetCode);
  });

  test("TC-AC-02: Nhận diện case-insensitive match (tìm kiếm mã chữ thường)", async () => {
    const lowerCode = testAssetActive.assetCode.toLowerCase();
    const res = await getApi(`/api/assets?assetCode=${encodeURIComponent(lowerCode)}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, testAssetActive.id.toString());
    assert.equal(res.data.data.assetCode, testAssetActive.assetCode);
  });

  test("TC-AC-03: Trả về HTTP 404 ASSET_NOT_FOUND khi mã tài sản không tồn tại", async () => {
    const res = await getApi(`/api/assets?assetCode=NON-EXISTENT-CODE-XYZ`);
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("TC-AC-04: Bỏ qua và trả về HTTP 404 cho mã tài sản đã soft-deleted", async () => {
    const res = await getApi(`/api/assets?assetCode=${encodeURIComponent(testAssetSoftDeleted.assetCode)}`);
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("TC-AC-05: Trả về HTTP 404 ASSET_NOT_FOUND khi query param assetCode rỗng hoặc chỉ có khoảng trắng", async () => {
    const resEmpty = await getApi("/api/assets?assetCode=");
    assert.equal(resEmpty.status, 404);
    assert.equal(resEmpty.data.success, false);
    assert.equal(resEmpty.data.error.code, "ASSET_NOT_FOUND");

    const resWhitespace = await getApi("/api/assets?assetCode=%20%20%20");
    assert.equal(resWhitespace.status, 404);
    assert.equal(resWhitespace.data.success, false);
    assert.equal(resWhitespace.data.error.code, "ASSET_NOT_FOUND");
  });

  test("TC-AC-06: Chi tiết trả về từ lookup assetCode có đầy đủ relations và BigInt serialization", async () => {
    const res = await getApi(`/api/assets?assetCode=${encodeURIComponent(testAssetActive.assetCode)}`);
    assert.equal(res.status, 200);
    const asset = res.data.data;

    assert.equal(typeof asset.id, "string");
    assert.match(asset.id, /^[1-9]\d*$/);
    assert.ok(asset.model);
    assert.ok(asset.model.category);
    assert.ok(Array.isArray(asset.specifications));
  });
});
