import assert from "node:assert/strict";
import { test, before, after, describe } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3005";
const RUN_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

let existingCategory;
let existingModel;
const createdCategoryIds = [];
const createdModelIds = [];

// Helper functions
async function getApi(path) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: { accept: "application/json" },
  });
  const json = await response.json();
  return { status: response.status, data: json };
}

async function postApi(path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, data: json };
}

before(async () => {
  existingCategory = await prisma.assetCategory.findFirst({
    where: { isActive: true },
    include: { specDefinitions: true },
  });
  assert.ok(existingCategory, "Database must have at least one active category");

  existingModel = await prisma.assetModel.findFirst({
    where: { isActive: true, categoryId: existingCategory.id },
  });
  assert.ok(existingModel, "Database must have at least one active model");
});

after(async () => {
  if (createdModelIds.length > 0) {
    await prisma.assetModel.deleteMany({
      where: { id: { in: createdModelIds } },
    });
  }

  if (createdCategoryIds.length > 0) {
    await prisma.assetSpecDefinition.deleteMany({
      where: { categoryId: { in: createdCategoryIds } },
    });
    await prisma.assetCategory.deleteMany({
      where: { id: { in: createdCategoryIds } },
    });
  }

  await prisma.$disconnect();
});

describe("API Danh mục tài sản — /api/categories", () => {
  test("GET /api/categories — Lấy danh sách danh mục (200 OK)", async () => {
    const res = await getApi("/api/categories");
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.ok(Array.isArray(res.data.data));
    assert.ok(res.data.data.length > 0);

    const first = res.data.data[0];
    assert.equal(typeof first.id, "string");
    assert.equal(typeof first.categoryCode, "string");
    assert.equal(typeof first.categoryName, "string");
  });

  test("GET /api/categories?includeSpecs=true — Lấy danh mục kèm thông số kỹ thuật động", async () => {
    const res = await getApi("/api/categories?includeSpecs=true");
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);

    const catWithSpecs = res.data.data.find((c) => c.id === existingCategory.id.toString());
    assert.ok(catWithSpecs);
    assert.ok(Array.isArray(catWithSpecs.specDefinitions));
  });

  test("GET /api/categories/[id] — Xem chi tiết danh mục kèm thông số kỹ thuật và models", async () => {
    const res = await getApi(`/api/categories/${existingCategory.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, existingCategory.id.toString());
    assert.ok(Array.isArray(res.data.data.specDefinitions));
    assert.ok(Array.isArray(res.data.data.models));
  });

  test("GET /api/categories/[id] — Trả về 404 khi ID không tồn tại", async () => {
    const res = await getApi("/api/categories/999999999999");
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "CATEGORY_NOT_FOUND");
  });

  test("GET /api/categories/[id] — Trả về 400 khi ID sai định dạng", async () => {
    const res = await getApi("/api/categories/abc");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_CATEGORY_ID");
  });

  test("POST /api/categories — Tạo mới danh mục kèm thông số kỹ thuật (201 Created)", async () => {
    const categoryCode = `CAT-${RUN_ID}-NEW`.toUpperCase();
    const payload = {
      categoryCode,
      categoryName: `Test Category ${RUN_ID}`,
      specDefinitions: [
        {
          key: "STORAGE_CAPACITY",
          label: "Dung lượng ổ cứng",
          dataType: "NUMBER",
          unit: "GB",
          isRequired: true,
        },
        {
          key: "COLOR",
          label: "Màu sắc",
          dataType: "STRING",
          unit: null,
          isRequired: false,
        },
      ],
    };

    const res = await postApi("/api/categories", payload);
    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.categoryCode, categoryCode);
    assert.equal(res.data.data.specDefinitions.length, 2);

    createdCategoryIds.push(BigInt(res.data.data.id));
  });

  test("POST /api/categories — Trả về 409 khi trùng lặp categoryCode", async () => {
    const payload = {
      categoryCode: existingCategory.categoryCode,
      categoryName: "Duplicate Category Code",
    };

    const res = await postApi("/api/categories", payload);
    assert.equal(res.status, 409);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "CATEGORY_CODE_DUPLICATE");
  });
});

describe("API Mẫu tài sản — /api/models", () => {
  test("GET /api/models — Lấy danh sách mẫu tài sản (200 OK)", async () => {
    const res = await getApi("/api/models");
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.ok(Array.isArray(res.data.data));
    assert.ok(res.data.data.length > 0);

    const first = res.data.data[0];
    assert.equal(typeof first.id, "string");
    assert.equal(typeof first.modelName, "string");
    assert.equal(typeof first.categoryId, "string");
    assert.ok(first.category);
    assert.equal(typeof first.category.id, "string");
  });

  test("GET /api/models?categoryId=... — Lọc danh sách mẫu tài sản theo Category ID", async () => {
    const res = await getApi(`/api/models?categoryId=${existingCategory.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.ok(Array.isArray(res.data.data));

    for (const model of res.data.data) {
      assert.equal(model.categoryId, existingCategory.id.toString());
    }
  });

  test("GET /api/models/[id] — Xem chi tiết mẫu tài sản kèm thông số Category (200 OK)", async () => {
    const res = await getApi(`/api/models/${existingModel.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.id, existingModel.id.toString());
    assert.ok(res.data.data.category);
    assert.ok(Array.isArray(res.data.data.specDefinitions));
  });

  test("GET /api/models/[id] — Trả về 404 khi ID không tồn tại", async () => {
    const res = await getApi("/api/models/999999999999");
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "MODEL_NOT_FOUND");
  });

  test("GET /api/models/[id] — Trả về 400 khi ID sai định dạng", async () => {
    const res = await getApi("/api/models/abc");
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "INVALID_MODEL_ID");
  });

  test("POST /api/models — Tạo mới mẫu tài sản hợp lệ (201 Created)", async () => {
    const modelCode = `MDL-${RUN_ID}-NEW`.toUpperCase();
    const payload = {
      categoryId: existingCategory.id.toString(),
      modelCode,
      modelName: `ThinkPad X1 Carbon Gen ${RUN_ID}`,
    };

    const res = await postApi("/api/models", payload);
    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.modelCode, modelCode);
    assert.equal(res.data.data.categoryId, existingCategory.id.toString());
    assert.ok(Array.isArray(res.data.data.specDefinitions));

    createdModelIds.push(BigInt(res.data.data.id));
  });

  test("POST /api/models — Trả về 404 khi categoryId không tồn tại", async () => {
    const payload = {
      categoryId: "999999999999",
      modelName: "Model With Invalid Category",
    };

    const res = await postApi("/api/models", payload);
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
    assert.equal(res.data.error.code, "CATEGORY_NOT_FOUND");
  });
});
