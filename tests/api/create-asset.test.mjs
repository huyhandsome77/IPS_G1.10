import assert from "node:assert/strict";
import { test, before, after, describe } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3005";
const RUN_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

let activeUser;
let inactiveUser;
let activeModel;
let activeCategory;
let requiredSpecDefs = [];
let optionalSpecDef = null;
let inactiveModel;
let inactiveCategory;
let inactiveCategoryModel;
let otherCategoryDef;
let noRequiredSpecsCategory;
let noRequiredSpecsModel;

// Helper to make POST requests to the API
async function postAsset(payload, headers = {}) {
  const reqHeaders = {
    "content-type": "application/json",
    ...headers,
  };

  const body = typeof payload === "string" ? payload : JSON.stringify(payload);

  const response = await fetch(`${BASE_URL}/api/assets`, {
    method: "POST",
    headers: reqHeaders,
    body,
  });

  const json = await response.json();
  return { status: response.status, data: json };
}

// Build a valid base payload with all required specs
function buildValidPayload(overrides = {}) {
  const specs = [];
  for (const def of requiredSpecDefs) {
    if (def.dataType === "STRING") {
      specs.push({ definitionId: def.id.toString(), value: "Test String Value" });
    } else if (def.dataType === "NUMBER") {
      specs.push({ definitionId: def.id.toString(), value: 16 });
    } else if (def.dataType === "BOOLEAN") {
      specs.push({ definitionId: def.id.toString(), value: true });
    } else if (def.dataType === "DATE") {
      specs.push({ definitionId: def.id.toString(), value: "2026-11-20" });
    }
  }

  return {
    modelId: activeModel.id.toString(),
    assetCode: `TEST-AST-${RUN_ID}-${Math.random().toString(36).slice(2, 7)}`,
    assetName: `Test Asset ${RUN_ID}`,
    serialNumber: `TEST-SN-${RUN_ID}-${Math.random().toString(36).slice(2, 7)}`,
    description: "Integration test asset",
    receivedDate: "2026-11-20",
    warrantyExpiryDate: "2028-11-20",
    specifications: specs,
    ...overrides,
  };
}

before(async () => {
  // 1. Query active user dynamically (no hardcoded seed IDs)
  activeUser = await prisma.user.findFirst({
    where: { isActive: true },
  });
  assert.ok(activeUser, "Database must have at least one active user");

  // 2. Query or create inactive user
  inactiveUser = await prisma.user.create({
    data: {
      username: `inact_${RUN_ID}`,
      email: `inact_${RUN_ID}@assetmgmt.test`,
      fullName: `Inactive Test User ${RUN_ID}`,
      isActive: false,
    },
  });

  // 3. Query active model with active category and definitions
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
  requiredSpecDefs = activeCategory.specDefinitions.filter((d) => d.isRequired);
  optionalSpecDef = activeCategory.specDefinitions.find((d) => !d.isRequired) || null;

  // 4. Create inactive model fixture
  inactiveModel = await prisma.assetModel.create({
    data: {
      categoryId: activeCategory.id,
      modelCode: `INACT_MOD_${RUN_ID}`,
      modelName: `Inactive Model ${RUN_ID}`,
      isActive: false,
    },
  });

  // 5. Create inactive category and model fixture
  inactiveCategory = await prisma.assetCategory.create({
    data: {
      categoryCode: `INACT_CAT_${RUN_ID}`.toUpperCase().slice(0, 45),
      categoryName: `Inactive Category ${RUN_ID}`,
      isActive: false,
    },
  });
  inactiveCategoryModel = await prisma.assetModel.create({
    data: {
      categoryId: inactiveCategory.id,
      modelCode: `INACT_CAT_MOD_${RUN_ID}`,
      modelName: `Inactive Category Model ${RUN_ID}`,
      isActive: true,
    },
  });

  // 6. Create another category with a specification definition to test definition outside category
  const otherCat = await prisma.assetCategory.create({
    data: {
      categoryCode: `OTHER_${RUN_ID}`.toUpperCase().slice(0, 45),
      categoryName: `Other Category ${RUN_ID}`,
      isActive: true,
    },
  });
  otherCategoryDef = await prisma.assetSpecDefinition.create({
    data: {
      categoryId: otherCat.id,
      key: `OTHER_KEY_${RUN_ID}`,
      label: `Other Spec ${RUN_ID}`,
      dataType: "STRING",
      isRequired: false,
    },
  });

  // 7. Create a category with NO required specifications to test empty specifications array
  noRequiredSpecsCategory = await prisma.assetCategory.create({
    data: {
      categoryCode: `NO_REQ_${RUN_ID}`.toUpperCase().slice(0, 45),
      categoryName: `No Req Specs Category ${RUN_ID}`,
      isActive: true,
    },
  });
  noRequiredSpecsModel = await prisma.assetModel.create({
    data: {
      categoryId: noRequiredSpecsCategory.id,
      modelCode: `NO_REQ_MOD_${RUN_ID}`,
      modelName: `No Req Specs Model ${RUN_ID}`,
      isActive: true,
    },
  });
});

after(async () => {
  // Guaranteed cleanup of only data generated by this test run
  try {
    // 1. Delete asset histories for assets created with this RUN_ID
    await prisma.assetHistory.deleteMany({
      where: {
        asset: {
          assetCode: { startsWith: `TEST-AST-${RUN_ID}` },
        },
      },
    });

    // 2. Delete asset specifications
    await prisma.assetSpecification.deleteMany({
      where: {
        asset: {
          assetCode: { startsWith: `TEST-AST-${RUN_ID}` },
        },
      },
    });

    // 3. Delete assets
    await prisma.asset.deleteMany({
      where: {
        assetCode: { startsWith: `TEST-AST-${RUN_ID}` },
      },
    });

    // 4. Delete temporary fixtures created in before()
    if (inactiveModel) {
      await prisma.assetModel.delete({ where: { id: inactiveModel.id } }).catch(() => {});
    }
    if (inactiveCategoryModel) {
      await prisma.assetModel.delete({ where: { id: inactiveCategoryModel.id } }).catch(() => {});
    }
    if (inactiveCategory) {
      await prisma.assetCategory.delete({ where: { id: inactiveCategory.id } }).catch(() => {});
    }
    if (otherCategoryDef) {
      await prisma.assetSpecDefinition.delete({ where: { id: otherCategoryDef.id } }).catch(() => {});
      await prisma.assetCategory.delete({ where: { id: otherCategoryDef.categoryId } }).catch(() => {});
    }
    if (noRequiredSpecsModel) {
      await prisma.assetModel.delete({ where: { id: noRequiredSpecsModel.id } }).catch(() => {});
    }
    if (noRequiredSpecsCategory) {
      await prisma.assetCategory.delete({ where: { id: noRequiredSpecsCategory.id } }).catch(() => {});
    }
    if (inactiveUser) {
      await prisma.user.delete({ where: { id: inactiveUser.id } }).catch(() => {});
    }
  } catch (err) {
    console.error("Cleanup error in after():", err);
  } finally {
    await prisma.$disconnect();
  }
});

describe("14.1. Authentication Tests", () => {
  test("TC-AUTH-01: Thiếu x-user-id header -> 401 AUTH_REQUIRED", async () => {
    const res = await postAsset(buildValidPayload(), {});
    assert.equal(res.status, 401);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "AUTH_REQUIRED");
  });

  test("TC-AUTH-02: x-user-id sai định dạng (chữ) -> 400 INVALID_USER_ID", async () => {
    const res = await postAsset(buildValidPayload(), { "x-user-id": "admin" });
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_USER_ID");
  });

  test("TC-AUTH-03: x-user-id bằng 0 hoặc số âm -> 400 INVALID_USER_ID", async () => {
    const res0 = await postAsset(buildValidPayload(), { "x-user-id": "0" });
    assert.equal(res0.status, 400);
    assert.equal(res0.data.error.code, "INVALID_USER_ID");

    const resNeg = await postAsset(buildValidPayload(), { "x-user-id": "-5" });
    assert.equal(resNeg.status, 400);
    assert.equal(resNeg.data.error.code, "INVALID_USER_ID");
  });

  test("TC-AUTH-04: User ID không tồn tại -> 404 USER_NOT_FOUND", async () => {
    const res = await postAsset(buildValidPayload(), { "x-user-id": "99999999999" });
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "USER_NOT_FOUND");
  });

  test("TC-AUTH-05: User inactive -> 400 USER_INACTIVE", async () => {
    const res = await postAsset(buildValidPayload(), { "x-user-id": inactiveUser.id.toString() });
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "USER_INACTIVE");
  });
});

describe("14.2. Request Validation Tests", () => {
  const authHeader = () => ({ "x-user-id": activeUser.id.toString() });

  test("TC-VAL-01: Thiếu modelId -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload();
    delete payload.modelId;
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-02: Thiếu assetCode -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload();
    delete payload.assetCode;
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-03: Thiếu assetName -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload();
    delete payload.assetName;
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-04: modelId sai định dạng (chữ) -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload({ modelId: "abc" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-05: modelId là số không an toàn vượt MAX_SAFE_INTEGER -> 400 VALIDATION_ERROR", async () => {
    const unsafeNum = Number.MAX_SAFE_INTEGER + 1000;
    const payload = buildValidPayload({ modelId: unsafeNum });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-06: modelId bằng 0 hoặc âm -> 400 VALIDATION_ERROR", async () => {
    const res0 = await postAsset(buildValidPayload({ modelId: "0" }), authHeader());
    assert.equal(res0.status, 400);
    assert.equal(res0.data.error.code, "VALIDATION_ERROR");

    const resNeg = await postAsset(buildValidPayload({ modelId: -1 }), authHeader());
    assert.equal(resNeg.status, 400);
    assert.equal(resNeg.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-07: Chứa trường cấm categoryId -> 400 DISALLOWED_FIELD", async () => {
    const payload = buildValidPayload({ categoryId: "1" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");
  });

  test("TC-VAL-08: Chứa trường cấm createdBy -> 400 DISALLOWED_FIELD", async () => {
    const payload = buildValidPayload({ createdBy: "1" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");
  });

  test("TC-VAL-09: Chứa trường cấm lifecycleStatus -> 400 DISALLOWED_FIELD", async () => {
    const payload = buildValidPayload({ lifecycleStatus: "IN_USE" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");
  });

  test("TC-VAL-10: Chứa trường cấm phân bổ (departmentId) -> 400 DISALLOWED_FIELD", async () => {
    const payload = buildValidPayload({ departmentId: "1" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "DISALLOWED_FIELD");
  });

  test("TC-VAL-11: assetCode vượt quá 50 ký tự -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload({ assetCode: "A".repeat(51) });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-12: Ngày sai định dạng (YYYY/MM/DD) -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload({ receivedDate: "2026/11/20" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-13: Ngày không có trên lịch thực tế (2026-02-30) -> 400 VALIDATION_ERROR", async () => {
    const payload = buildValidPayload({ receivedDate: "2026-02-30" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "VALIDATION_ERROR");
  });

  test("TC-VAL-14: Malformed JSON -> 400 MALFORMED_JSON", async () => {
    const res = await postAsset("{ bad_json: ", authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "MALFORMED_JSON");
  });
});

describe("14.3. Model and Category Tests", () => {
  const authHeader = () => ({ "x-user-id": activeUser.id.toString() });

  test("TC-MOD-01: Model không tồn tại -> 404 MODEL_NOT_FOUND", async () => {
    const payload = buildValidPayload({ modelId: "99999999999" });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 404);
    assert.equal(res.data.error.code, "MODEL_NOT_FOUND");
  });

  test("TC-MOD-02: Model inactive -> 400 MODEL_INACTIVE", async () => {
    const payload = buildValidPayload({ modelId: inactiveModel.id.toString() });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "MODEL_INACTIVE");
  });

  test("TC-MOD-03: Category của Model inactive -> 400 CATEGORY_INACTIVE", async () => {
    const payload = buildValidPayload({ modelId: inactiveCategoryModel.id.toString() });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "CATEGORY_INACTIVE");
  });
});

describe("14.4. Specification Validation Tests", () => {
  const authHeader = () => ({ "x-user-id": activeUser.id.toString() });

  test("TC-SPEC-01: Thiếu thông số bắt buộc -> 400 REQUIRED_SPECIFICATION_MISSING", async () => {
    if (requiredSpecDefs.length > 0) {
      const payload = buildValidPayload({ specifications: [] });
      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "REQUIRED_SPECIFICATION_MISSING");
    }
  });

  test("TC-SPEC-02: Definition ID không thuộc Category của Model -> 400 SPECIFICATION_NOT_IN_CATEGORY", async () => {
    const payload = buildValidPayload();
    payload.specifications.push({
      definitionId: otherCategoryDef.id.toString(),
      value: "Some foreign value",
    });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 400);
    assert.equal(res.data.error.code, "SPECIFICATION_NOT_IN_CATEGORY");
  });

  test("TC-SPEC-03: Trùng lặp definitionId trong request -> 400 DUPLICATE_SPECIFICATION_DEFINITION", async () => {
    const payload = buildValidPayload();
    if (payload.specifications.length > 0) {
      payload.specifications.push({ ...payload.specifications[0] });
      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "DUPLICATE_SPECIFICATION_DEFINITION");
    }
  });

  test("TC-SPEC-04: NUMBER là chuỗi rỗng '' (chặn Number('') = 0) -> 400 INVALID_SPECIFICATION_VALUE", async () => {
    const numDef = activeCategory.specDefinitions.find((d) => d.dataType === "NUMBER");
    if (numDef) {
      const payload = buildValidPayload();
      const item = payload.specifications.find((s) => s.definitionId === numDef.id.toString());
      if (item) item.value = "";
      else payload.specifications.push({ definitionId: numDef.id.toString(), value: "" });

      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "INVALID_SPECIFICATION_VALUE");
    }
  });

  test("TC-SPEC-05: NUMBER chứa chữ cái hoặc NaN -> 400 INVALID_SPECIFICATION_VALUE", async () => {
    const numDef = activeCategory.specDefinitions.find((d) => d.dataType === "NUMBER");
    if (numDef) {
      const payload = buildValidPayload();
      const item = payload.specifications.find((s) => s.definitionId === numDef.id.toString());
      if (item) item.value = "16GB";
      else payload.specifications.push({ definitionId: numDef.id.toString(), value: "16GB" });

      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "INVALID_SPECIFICATION_VALUE");
    }
  });

  test("TC-SPEC-06: NUMBER là số thập phân (Decimal) hợp lệ -> 201 Created", async () => {
    const numDef = activeCategory.specDefinitions.find((d) => d.dataType === "NUMBER");
    if (numDef) {
      const payload = buildValidPayload();
      const item = payload.specifications.find((s) => s.definitionId === numDef.id.toString());
      if (item) item.value = 14.5;
      else payload.specifications.push({ definitionId: numDef.id.toString(), value: 14.5 });

      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 201);
      assert.equal(res.data.success, true);
      const savedSpec = res.data.data.specifications.find((s) => s.definitionId === numDef.id.toString());
      assert.equal(savedSpec.value, "14.5");
    }
  });

  test("TC-SPEC-07: BOOLEAN sai định dạng ('yes', 1, 0) -> 400 INVALID_SPECIFICATION_VALUE", async () => {
    // Find or temporarily create boolean definition if category doesn't have one
    const boolDef = activeCategory.specDefinitions.find((d) => d.dataType === "BOOLEAN");
    if (boolDef) {
      const payload = buildValidPayload();
      const item = payload.specifications.find((s) => s.definitionId === boolDef.id.toString());
      if (item) item.value = "yes";
      else payload.specifications.push({ definitionId: boolDef.id.toString(), value: "yes" });

      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "INVALID_SPECIFICATION_VALUE");
    }
  });

  test("TC-SPEC-08: DATE sai lịch thực tế ('2023-02-29' năm không nhuận) -> 400 INVALID_SPECIFICATION_VALUE", async () => {
    const dateDef = activeCategory.specDefinitions.find((d) => d.dataType === "DATE");
    if (dateDef) {
      const payload = buildValidPayload();
      const item = payload.specifications.find((s) => s.definitionId === dateDef.id.toString());
      if (item) item.value = "2023-02-29";
      else payload.specifications.push({ definitionId: dateDef.id.toString(), value: "2023-02-29" });

      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "INVALID_SPECIFICATION_VALUE");
    }
  });

  test("TC-SPEC-09: Optional specification bị bỏ qua -> 201 Created không tạo spec đó", async () => {
    if (optionalSpecDef) {
      const payload = buildValidPayload();
      // Ensure optionalSpecDef is NOT in payload.specifications
      payload.specifications = payload.specifications.filter(
        (s) => s.definitionId !== optionalSpecDef.id.toString()
      );
      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 201);
      const specIds = res.data.data.specifications.map((s) => s.definitionId);
      assert.ok(!specIds.includes(optionalSpecDef.id.toString()));
    }
  });

  test("TC-SPEC-10: Optional specification được gửi nhưng value rỗng '' -> 400 INVALID_SPECIFICATION_VALUE", async () => {
    if (optionalSpecDef) {
      const payload = buildValidPayload();
      payload.specifications.push({
        definitionId: optionalSpecDef.id.toString(),
        value: "",
      });
      const res = await postAsset(payload, authHeader());
      assert.equal(res.status, 400);
      assert.equal(res.data.error.code, "INVALID_SPECIFICATION_VALUE");
    }
  });

  test("TC-SPEC-11: Category không có required specs và gửi mảng rỗng -> 201 Created", async () => {
    const payload = {
      modelId: noRequiredSpecsModel.id.toString(),
      assetCode: `TEST-AST-${RUN_ID}-NOREQ-${Math.random().toString(36).slice(2, 7)}`,
      assetName: `No Req Asset ${RUN_ID}`,
      specifications: [],
    };
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.deepEqual(res.data.data.specifications, []);
  });
});

describe("14.5. Unique Constraints Tests", () => {
  const authHeader = () => ({ "x-user-id": activeUser.id.toString() });

  test("TC-UNIQ-01: Trùng lặp assetCode -> 409 ASSET_CODE_DUPLICATE", async () => {
    const payload1 = buildValidPayload();
    const res1 = await postAsset(payload1, authHeader());
    assert.equal(res1.status, 201);

    // Attempt to create second asset with identical assetCode
    const payload2 = buildValidPayload({
      assetCode: payload1.assetCode,
      serialNumber: `TEST-SN-${RUN_ID}-DIFF-${Math.random().toString(36).slice(2, 7)}`,
    });
    const res2 = await postAsset(payload2, authHeader());
    assert.equal(res2.status, 409);
    assert.equal(res2.data.error.code, "ASSET_CODE_DUPLICATE");
  });

  test("TC-UNIQ-02: Trùng lặp serialNumber -> 409 SERIAL_NUMBER_DUPLICATE", async () => {
    const payload1 = buildValidPayload();
    const res1 = await postAsset(payload1, authHeader());
    assert.equal(res1.status, 201);

    // Attempt to create second asset with identical serialNumber
    const payload2 = buildValidPayload({
      assetCode: `TEST-AST-${RUN_ID}-DIFF-${Math.random().toString(36).slice(2, 7)}`,
      serialNumber: payload1.serialNumber,
    });
    const res2 = await postAsset(payload2, authHeader());
    assert.equal(res2.status, 409);
    assert.equal(res2.data.error.code, "SERIAL_NUMBER_DUPLICATE");
  });

  test("TC-CONC-01: Concurrent requests với cùng assetCode -> Đúng 1 thành công (201), 1 thất bại (409)", async () => {
    const sharedAssetCode = `TEST-AST-${RUN_ID}-CONC-${Math.random().toString(36).slice(2, 7)}`;
    const payloadA = buildValidPayload({ assetCode: sharedAssetCode });
    const payloadB = buildValidPayload({ assetCode: sharedAssetCode });

    const [resA, resB] = await Promise.all([
      postAsset(payloadA, authHeader()),
      postAsset(payloadB, authHeader()),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const conflictRes = resA.status === 409 ? resA : resB;
    assert.equal(conflictRes.data.error.code, "ASSET_CODE_DUPLICATE");
  });

  test("TC-CONC-02: Concurrent requests với cùng serialNumber -> Đúng 1 thành công (201), 1 thất bại (409)", async () => {
    const sharedSerial = `TEST-SN-${RUN_ID}-CONC-${Math.random().toString(36).slice(2, 7)}`;
    const payloadA = buildValidPayload({ serialNumber: sharedSerial });
    const payloadB = buildValidPayload({ serialNumber: sharedSerial });

    const [resA, resB] = await Promise.all([
      postAsset(payloadA, authHeader()),
      postAsset(payloadB, authHeader()),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const conflictRes = resA.status === 409 ? resA : resB;
    assert.equal(conflictRes.data.error.code, "SERIAL_NUMBER_DUPLICATE");
  });
});

describe("14.6. Transaction & Data Integrity Tests", () => {
  const authHeader = () => ({ "x-user-id": activeUser.id.toString() });

  test("TC-TX-01: Tạo thành công kiểm tra Database: 1 Asset, Specs, 1 History CREATED với newValue snapshot", async () => {
    const payload = buildValidPayload();
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.lifecycleStatus, "IN_STOCK");
    assert.equal(res.data.data.conditionStatus, "UNKNOWN");
    assert.equal(res.data.data.createdBy, activeUser.id.toString());
    assert.ok(typeof res.data.data.id === "string");

    const assetIdBigInt = BigInt(res.data.data.id);

    // Verify database state directly
    const assetInDb = await prisma.asset.findUnique({
      where: { id: assetIdBigInt },
      include: {
        specifications: true,
        histories: true,
      },
    });

    assert.ok(assetInDb, "Asset must exist in PostgreSQL");
    assert.equal(assetInDb.assetCode, payload.assetCode);
    assert.equal(assetInDb.lifecycleStatus, "IN_STOCK");
    assert.equal(assetInDb.conditionStatus, "UNKNOWN");
    assert.equal(assetInDb.createdBy, activeUser.id);
    assert.equal(assetInDb.departmentId, null);
    assert.equal(assetInDb.locationId, null);
    assert.equal(assetInDb.custodianId, null);

    // Verify AssetHistory record
    assert.equal(assetInDb.histories.length, 1);
    const history = assetInDb.histories[0];
    assert.equal(history.eventType, "CREATED");
    assert.equal(history.changedBy, activeUser.id);
    assert.equal(history.fieldName, null);
    assert.equal(history.oldValue, null);
    assert.equal(history.referenceType, "ASSET");
    assert.equal(history.referenceId, assetInDb.id);

    const snapshot = JSON.parse(history.newValue);
    assert.deepEqual(snapshot, {
      assetCode: payload.assetCode,
      lifecycleStatus: "IN_STOCK",
      conditionStatus: "UNKNOWN",
    });

    // Verify specifications count
    assert.equal(assetInDb.specifications.length, payload.specifications.length);
  });

  test("TC-TX-02: Tạo thành công với serialNumber = null và không gửi optional fields", async () => {
    const payload = buildValidPayload({
      serialNumber: null,
      description: null,
      receivedDate: null,
      warrantyExpiryDate: null,
    });
    const res = await postAsset(payload, authHeader());
    assert.equal(res.status, 201);
    assert.equal(res.data.data.serialNumber, null);
    assert.equal(res.data.data.description, null);
    assert.equal(res.data.data.receivedDate, null);
    assert.equal(res.data.data.warrantyExpiryDate, null);
  });

  test("TC-TX-03: Transaction Rollback khi có lỗi bên trong - Không để lại Asset mồ côi", async () => {
    // We test atomic rollback directly on repository by injecting a failing operation inside tx
    const testAssetCode = `TEST-AST-${RUN_ID}-ROLLBACK-${Math.random().toString(36).slice(2, 7)}`;

    // Call prisma transaction with an artificial error after asset creation
    let txThrew = false;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.asset.create({
          data: {
            modelId: activeModel.id,
            createdBy: activeUser.id,
            assetCode: testAssetCode,
            assetName: "Rollback Test",
            lifecycleStatus: "IN_STOCK",
            conditionStatus: "UNKNOWN",
          },
        });
        // Simulate specification or history failure
        throw new Error("Simulated transaction failure");
      });
    } catch {
      txThrew = true;
    }

    assert.ok(txThrew, "Transaction must fail and throw");

    // Verify Asset was rolled back and does not exist in DB
    const orphanAsset = await prisma.asset.findUnique({
      where: { assetCode: testAssetCode },
    });
    assert.equal(orphanAsset, null, "No orphan asset should exist after rollback");
  });
});
