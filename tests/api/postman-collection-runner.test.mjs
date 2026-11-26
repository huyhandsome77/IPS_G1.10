import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test, before, after, describe } from "node:test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3005";
const RUN_ID = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);

// Environment store simulating Postman environment
const envStore = new Map();

before(async () => {
  // Load base environment
  const envPath = path.join(process.cwd(), "postman", "Asset-Management-Development.postman_environment.json");
  const envJson = JSON.parse(fs.readFileSync(envPath, "utf-8"));
  for (const v of envJson.values) {
    if (v.enabled) envStore.set(v.key, v.value);
  }
  envStore.set("baseUrl", BASE_URL);

  // Fetch real active user and model from database
  const activeUser = await prisma.user.findFirst({ where: { isActive: true } });
  assert.ok(activeUser, "Must have active user");
  envStore.set("testUserId", activeUser.id.toString());

  const activeModel = await prisma.assetModel.findFirst({
    where: { isActive: true, category: { isActive: true } },
  });
  assert.ok(activeModel, "Must have active model");
  envStore.set("modelId", activeModel.id.toString());
});

after(async () => {
  try {
    await prisma.assetHistory.deleteMany({
      where: {
        asset: {
          assetCode: { startsWith: `TEST-AST-${RUN_ID.toUpperCase()}` },
        },
      },
    });
    await prisma.assetSpecification.deleteMany({
      where: {
        asset: {
          assetCode: { startsWith: `TEST-AST-${RUN_ID.toUpperCase()}` },
        },
      },
    });
    await prisma.asset.deleteMany({
      where: {
        assetCode: { startsWith: `TEST-AST-${RUN_ID.toUpperCase()}` },
      },
    });
  } catch (err) {
    console.error("Cleanup error in after():", err);
  } finally {
    await prisma.$disconnect();
  }
});

describe("Postman Collection: 4.1 Asset Creation", () => {
  test("Create Asset - Valid Request (201 Created)", async () => {
    const randomSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
    const code = `TEST-AST-${RUN_ID.toUpperCase()}-${randomSuffix}`;
    const serial = `TEST-SN-${RUN_ID.toUpperCase()}-${randomSuffix}`;

    const payload = {
      modelId: envStore.get("modelId"),
      assetCode: code,
      assetName: "Dell Latitude 5420 Workstation",
      serialNumber: serial,
      description: "Automated Postman test asset created for verification",
      receivedDate: "2026-11-20",
      warrantyExpiryDate: "2028-11-20",
      specifications: [
        { definitionId: "1", value: "Intel Core i7-1185G7" },
        { definitionId: "2", value: 16 },
        { definitionId: "3", value: 512 },
      ],
    };

    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 201);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(typeof json.data.id, "string");
    assert.match(json.data.id, /^[1-9]\d*$/);
    assert.equal(json.data.lifecycleStatus, "IN_STOCK");
    assert.equal(json.data.conditionStatus, "UNKNOWN");

    // Save variables for downstream requests
    envStore.set("createdAssetId", json.data.id);
    envStore.set("assetId", json.data.id);
    envStore.set("assetCode", json.data.assetCode);
    envStore.set("lowercaseAssetCode", json.data.assetCode.toLowerCase());
    envStore.set("serialNumber", json.data.serialNumber);
  });

  test("Create Asset - Missing Required Field (400 VALIDATION_ERROR)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify({
        modelId: envStore.get("modelId"),
        serialNumber: "MISSING-NAME-SN",
      }),
    });

    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "VALIDATION_ERROR");
  });

  test("Create Asset - Invalid Model ID (404 MODEL_NOT_FOUND)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify({
        modelId: "9223372036854770000",
        assetCode: `TEST-INVALID-MODEL-${Date.now()}`,
        assetName: "Invalid Model Asset",
        specifications: [],
      }),
    });

    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "MODEL_NOT_FOUND");
  });

  test("Create Asset - Invalid Specification (400 INVALID_SPECIFICATION_VALUE)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify({
        modelId: envStore.get("modelId"),
        assetCode: `TEST-INV-SPEC-${Date.now()}`,
        assetName: "Invalid Spec Asset",
        specifications: [
          {
            definitionId: "1",
            value: "",
          },
        ],
      }),
    });

    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.ok(
      ["INVALID_SPECIFICATION_VALUE", "SPECIFICATION_NOT_IN_CATEGORY", "VALIDATION_ERROR"].includes(
        json.error.code
      )
    );
  });

  test("Create Asset - Duplicate Asset Code (409 ASSET_CODE_DUPLICATE)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify({
        modelId: envStore.get("modelId"),
        assetCode: envStore.get("assetCode"),
        assetName: "Duplicate Code Asset",
        specifications: [
          { definitionId: "1", value: "Intel Core i7-1185G7" },
          { definitionId: "2", value: 16 },
          { definitionId: "3", value: 512 },
        ],
      }),
    });

    assert.equal(res.status, 409);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "ASSET_CODE_DUPLICATE");
  });

  test("Create Asset - Duplicate Serial Number (409 SERIAL_NUMBER_DUPLICATE)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": envStore.get("testUserId"),
      },
      body: JSON.stringify({
        modelId: envStore.get("modelId"),
        assetCode: `UNIQUE-CODE-${Date.now()}`,
        assetName: "Duplicate Serial Asset",
        serialNumber: envStore.get("serialNumber"),
        specifications: [
          { definitionId: "1", value: "Intel Core i7-1185G7" },
          { definitionId: "2", value: 16 },
          { definitionId: "3", value: 512 },
        ],
      }),
    });

    assert.equal(res.status, 409);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "SERIAL_NUMBER_DUPLICATE");
  });
});

describe("Postman Collection: 4.2 Asset Listing", () => {
  test("Get All Assets (200 OK)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.ok(Array.isArray(json.data));
  });

  test("Verify Soft Deleted Asset Excluded", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`);
    assert.equal(res.status, 200);
    const json = await res.json();
    json.data.forEach((asset) => {
      assert.equal(asset.deletedAt, undefined);
    });
  });

  test("Verify Model and Category", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`);
    assert.equal(res.status, 200);
    const json = await res.json();
    if (json.data.length > 0) {
      const item = json.data[0];
      assert.ok(item.model);
      assert.equal(typeof item.model.id, "string");
      assert.ok(item.model.category);
      assert.equal(typeof item.model.category.id, "string");
      assert.equal(item.categoryId, undefined);
    }
  });

  test("Verify BigInt Serialization", async () => {
    const res = await fetch(`${BASE_URL}/api/assets`);
    assert.equal(res.status, 200);
    const json = await res.json();
    json.data.forEach((item) => {
      assert.equal(typeof item.id, "string");
      assert.match(item.id, /^[1-9]\d*$/);
      assert.equal(typeof item.createdBy, "string");
      assert.match(item.createdBy, /^[1-9]\d*$/);
      assert.equal(typeof item.model.id, "string");
      assert.match(item.model.id, /^[1-9]\d*$/);
      assert.equal(typeof item.model.category.id, "string");
      assert.match(item.model.category.id, /^[1-9]\d*$/);
    });
  });
});

describe("Postman Collection: 4.3 Asset Detail", () => {
  test("Get Asset By Valid ID (200 OK)", async () => {
    const id = envStore.get("assetId");
    const res = await fetch(`${BASE_URL}/api/assets/${id}`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.id, id);
    assert.equal(json.data.assetCode, envStore.get("assetCode"));
  });

  test("Get Asset By Invalid ID (400 INVALID_ASSET_ID)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets/invalid-id-xyz`);
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "INVALID_ASSET_ID");
  });

  test("Get Asset By Non-existent ID (404 ASSET_NOT_FOUND)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets/9223372036854770000`);
    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "ASSET_NOT_FOUND");
  });

  test("Get Asset By Soft Deleted ID (404 ASSET_NOT_FOUND)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets/9223372036854771111`);
    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "ASSET_NOT_FOUND");
  });
});

describe("Postman Collection: 4.4 Asset Lookup", () => {
  test("Get Asset By Exact Asset Code (200 OK)", async () => {
    const code = envStore.get("assetCode");
    const res = await fetch(`${BASE_URL}/api/assets?assetCode=${encodeURIComponent(code)}`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.assetCode, code);
  });

  test("Get Asset By Lowercase Asset Code (200 OK case-insensitive)", async () => {
    const lowerCode = envStore.get("lowercaseAssetCode");
    const res = await fetch(`${BASE_URL}/api/assets?assetCode=${encodeURIComponent(lowerCode)}`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.assetCode, envStore.get("assetCode"));
  });

  test("Get Asset By Non-existent Asset Code (404 ASSET_NOT_FOUND)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets?assetCode=NON-EXISTENT-XYZ-999`);
    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "ASSET_NOT_FOUND");
  });

  test("Get Asset By Empty Asset Code (404 ASSET_NOT_FOUND)", async () => {
    const res = await fetch(`${BASE_URL}/api/assets?assetCode=`);
    assert.equal(res.status, 404);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.error.code, "ASSET_NOT_FOUND");
  });
});

describe("Documentation Endpoint: GET /api/docs", () => {
  test("GET /api/docs?format=yaml trả về OpenAPI 3.1 YAML hợp lệ", async () => {
    const res = await fetch(`${BASE_URL}/api/docs?format=yaml`);
    assert.equal(res.status, 200);
    const contentType = res.headers.get("content-type");
    assert.ok(contentType.includes("yaml"));
    const text = await res.text();
    assert.ok(text.includes("openapi: 3.1.0"));
    assert.ok(text.includes("Asset Management System"));
  });

  test("GET /api/docs trả về Swagger UI HTML standalone", async () => {
    const res = await fetch(`${BASE_URL}/api/docs`, {
      headers: { Accept: "text/html" },
    });
    assert.equal(res.status, 200);
    const contentType = res.headers.get("content-type");
    assert.ok(contentType.includes("html"));
    const html = await res.text();
    assert.ok(html.includes("SwaggerUIBundle"));
    assert.ok(html.includes("/api/docs?format=yaml"));
  });
});
