import assert from "node:assert/strict";
import { test, before, after, describe } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3005";
const RUN_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

let activeUser;
let activeModel;
let activeCategory;
let testAssetForPatch;
let testAssetForDelete;
let testAssetInUse;
let anotherAssetForSerialConflict;

// Helper to make PATCH requests
async function patchApi(path, body, userId = null) {
  const headers = {
    "content-type": "application/json",
    "accept": "application/json",
  };
  if (userId) {
    headers["x-user-id"] = String(userId);
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method: "PATCH",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

  const json = await response.json();
  return { status: response.status, data: json };
}

// Helper to make DELETE requests
async function deleteApi(path, userId = null) {
  const headers = {
    "accept": "application/json",
  };
  if (userId) {
    headers["x-user-id"] = String(userId);
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method: "DELETE",
    headers,
  });

  const json = await response.json();
  return { status: response.status, data: json };
}

// Helper to make GET requests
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
  // 1. Query active user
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

  // 3. Find or create a department and location for the in-use asset
  let department = await prisma.department.findFirst({
    where: { isActive: true },
  });
  let location = await prisma.location.findFirst({
    where: { isActive: true },
  });

  // 4. Create an asset dedicated for PATCH testing
  const patchCode = `TEST-AST-${RUN_ID}-PATCH`.toUpperCase();
  const patchSerial = `TEST-SN-${RUN_ID}-PATCH`.toUpperCase();

  testAssetForPatch = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: patchCode,
      assetName: "Asset For Patch Testing",
      serialNumber: patchSerial,
      description: "Initial description",
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
      receivedDate: new Date("2026-11-20T00:00:00.000Z"),
      warrantyExpiryDate: new Date("2028-11-20T00:00:00.000Z"),
    },
  });

  // Add initial specification if available
  if (activeCategory.specDefinitions.length > 0) {
    const firstDef = activeCategory.specDefinitions[0];
    let initialVal = "Initial Value";
    if (firstDef.dataType === "NUMBER") initialVal = "16";
    else if (firstDef.dataType === "BOOLEAN") initialVal = "true";
    else if (firstDef.dataType === "DATE") initialVal = "2026-11-20";

    await prisma.assetSpecification.create({
      data: {
        assetId: testAssetForPatch.id,
        definitionId: firstDef.id,
        valueText: initialVal,
      },
    });
  }

  // 5. Create an asset dedicated for conflict serial testing
  const conflictCode = `TEST-AST-${RUN_ID}-CONF`.toUpperCase();
  const conflictSerial = `TEST-SN-${RUN_ID}-CONF`.toUpperCase();

  anotherAssetForSerialConflict = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: conflictCode,
      assetName: "Asset For Conflict Serial",
      serialNumber: conflictSerial,
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
    },
  });

  // 6. Create an asset dedicated for DELETE testing
  const deleteCode = `TEST-AST-${RUN_ID}-DEL`.toUpperCase();
  const deleteSerial = `TEST-SN-${RUN_ID}-DEL`.toUpperCase();

  testAssetForDelete = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: deleteCode,
      assetName: "Asset For Delete Testing",
      serialNumber: deleteSerial,
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
    },
  });

  // 7. Create an asset that is IN_USE / assigned (cannot be deleted)
  const inUseCode = `TEST-AST-${RUN_ID}-INUSE`.toUpperCase();
  testAssetInUse = await prisma.asset.create({
    data: {
      modelId: activeModel.id,
      createdBy: activeUser.id,
      assetCode: inUseCode,
      assetName: "Asset In Use / Allocated",
      lifecycleStatus: location ? "IN_USE" : "IN_STOCK",
      conditionStatus: "GOOD",
      departmentId: department ? department.id : null,
      locationId: location ? location.id : null,
      custodianId: activeUser.id, // Assigned to activeUser
    },
  });
});

after(async () => {
  // Cleanup test assets
  const assetIds = [
    testAssetForPatch?.id,
    anotherAssetForSerialConflict?.id,
    testAssetForDelete?.id,
    testAssetInUse?.id,
  ].filter(Boolean);

  if (assetIds.length > 0) {
    await prisma.assetHistory.deleteMany({
      where: { assetId: { in: assetIds } },
    });
    await prisma.assetSpecification.deleteMany({
      where: { assetId: { in: assetIds } },
    });
    await prisma.asset.deleteMany({
      where: { id: { in: assetIds } },
    });
  }

  await prisma.$disconnect();
});

describe("PATCH /api/assets/[id] — Cập nhật một phần hồ sơ tài sản", () => {
  test("Cập nhật thành công các trường cơ bản (assetName, description, conditionStatus)", async () => {
    const assetId = testAssetForPatch.id.toString();
    const payload = {
      assetName: "Asset For Patch Testing (Updated)",
      description: "Updated description via PATCH",
      conditionStatus: "GOOD",
    };

    const res = await patchApi(`/api/assets/${assetId}`, payload, activeUser.id);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.assetName, payload.assetName);
    assert.equal(res.data.data.description, payload.description);
    assert.equal(res.data.data.conditionStatus, payload.conditionStatus);

    // Verify history entry was created with eventType UPDATED
    const history = await prisma.assetHistory.findFirst({
      where: {
        assetId: testAssetForPatch.id,
        eventType: "UPDATED",
      },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(history, "History record with event_type UPDATED must exist");
  });

  test("Cập nhật thành công thông số kỹ thuật động (specifications)", async () => {
    if (activeCategory.specDefinitions.length === 0) return;

    const assetId = testAssetForPatch.id.toString();
    const firstDef = activeCategory.specDefinitions[0];

    let updateVal = "Updated Spec Value";
    if (firstDef.dataType === "NUMBER") updateVal = 32;
    else if (firstDef.dataType === "BOOLEAN") updateVal = false;
    else if (firstDef.dataType === "DATE") updateVal = "2027-01-01";

    const payload = {
      specifications: [
        {
          definitionId: firstDef.id.toString(),
          value: updateVal,
        },
      ],
    };

    const res = await patchApi(`/api/assets/${assetId}`, payload, activeUser.id);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, true);

    const updatedSpec = res.data.data.specifications.find(
      (s) => s.definitionId === firstDef.id.toString()
    );
    assert.ok(updatedSpec, "Updated specification must be returned in response");
    assert.equal(updatedSpec.value, String(updateVal));
  });

  test("Cập nhật giữ nguyên serialNumber của chính nó không bị báo lỗi trùng lặp", async () => {
    const assetId = testAssetForPatch.id.toString();
    const currentAsset = await prisma.asset.findUnique({ where: { id: testAssetForPatch.id } });

    const payload = {
      serialNumber: currentAsset.serialNumber,
      description: "Keep same serial",
    };

    const res = await patchApi(`/api/assets/${assetId}`, payload, activeUser.id);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, true);
  });

  test("Từ chối nếu cập nhật serialNumber trùng với một tài sản khác (409 SERIAL_NUMBER_DUPLICATE)", async () => {
    const assetId = testAssetForPatch.id.toString();
    const duplicateSerial = anotherAssetForSerialConflict.serialNumber;

    const payload = {
      serialNumber: duplicateSerial,
    };

    const res = await patchApi(`/api/assets/${assetId}`, payload, activeUser.id);
    assert.equal(res.status, 409, `Expected 409, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "SERIAL_NUMBER_DUPLICATE");
  });

  test("Từ chối nếu body chứa các trường bất biến hoặc phân bổ (400 DISALLOWED_FIELD)", async () => {
    const assetId = testAssetForPatch.id.toString();

    // 1. Try updating assetCode
    let res = await patchApi(`/api/assets/${assetId}`, { assetCode: "NEW-CODE-999" }, activeUser.id);
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");

    // 2. Try updating lifecycleStatus
    res = await patchApi(`/api/assets/${assetId}`, { lifecycleStatus: "DISPOSED" }, activeUser.id);
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");

    // 3. Try updating custodianId
    res = await patchApi(`/api/assets/${assetId}`, { custodianId: "1" }, activeUser.id);
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");
  });

  test("Từ chối nếu body rỗng hoặc không có trường nào để cập nhật (400 NO_FIELDS_TO_UPDATE)", async () => {
    const assetId = testAssetForPatch.id.toString();

    const res = await patchApi(`/api/assets/${assetId}`, {}, activeUser.id);
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "NO_FIELDS_TO_UPDATE");
  });

  test("Từ chối nếu ID tài sản không tồn tại (404 ASSET_NOT_FOUND)", async () => {
    const nonExistentId = "999999999999";
    const res = await patchApi(`/api/assets/${nonExistentId}`, { assetName: "New Name" }, activeUser.id);
    assert.equal(res.status, 404);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("Từ chối nếu ID tài sản sai định dạng (400 INVALID_ASSET_ID)", async () => {
    const res = await patchApi(`/api/assets/abc`, { assetName: "New Name" }, activeUser.id);
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "INVALID_ASSET_ID");
  });
});

describe("DELETE /api/assets/[id] — Xóa mềm hồ sơ tài sản", () => {
  test("Từ chối xóa tài sản đang được phân bổ / sử dụng (400 ASSET_IN_USE)", async () => {
    const assetId = testAssetInUse.id.toString();

    const res = await deleteApi(`/api/assets/${assetId}`, activeUser.id);
    assert.equal(res.status, 400, `Expected 400, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "ASSET_IN_USE");
  });

  test("Xóa mềm thành công tài sản chưa phân bổ (200 OK)", async () => {
    const assetId = testAssetForDelete.id.toString();

    const res = await deleteApi(`/api/assets/${assetId}`, activeUser.id);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, assetId);
    assert.ok(res.data.data.deletedAt, "deletedAt must be populated in response");

    // Verify deletedAt is set in database
    const dbAsset = await prisma.asset.findUnique({
      where: { id: testAssetForDelete.id },
    });
    assert.ok(dbAsset.deletedAt !== null, "deletedAt must not be null in DB");

    // Verify history entry was created with eventType RETIRED
    const history = await prisma.assetHistory.findFirst({
      where: {
        assetId: testAssetForDelete.id,
        eventType: "RETIRED",
      },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(history, "History record with event_type RETIRED must exist for soft-delete");
  });

  test("Truy vấn GET /api/assets/[id] trên tài sản đã xóa mềm phải trả về 404 ASSET_NOT_FOUND", async () => {
    const assetId = testAssetForDelete.id.toString();

    const res = await getApi(`/api/assets/${assetId}`);
    assert.equal(res.status, 404);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("Thực hiện DELETE lại trên tài sản đã xóa mềm phải trả về 404 ASSET_NOT_FOUND", async () => {
    const assetId = testAssetForDelete.id.toString();

    const res = await deleteApi(`/api/assets/${assetId}`, activeUser.id);
    assert.equal(res.status, 404);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });

  test("Thực hiện PATCH trên tài sản đã xóa mềm phải trả về 404 ASSET_NOT_FOUND", async () => {
    const assetId = testAssetForDelete.id.toString();

    const res = await patchApi(`/api/assets/${assetId}`, { assetName: "Cannot update" }, activeUser.id);
    assert.equal(res.status, 404);
    assert.equal(res.data.error.code, "ASSET_NOT_FOUND");
  });
});
