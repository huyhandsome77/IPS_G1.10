import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { Prisma } = require('@prisma/client');
const { databaseUnavailableError } = require('../../src/lib/prisma-errors.ts');
const unavailable = "\nInvalid invocation\n\nCan't reach database server at `database.example.invalid:5432`\n\nPlease make sure your database server is running.";

test('Prisma mapper preserves structured P1001/P1002/P2024 and safely handles the verified 6.19.3 missing-code diagnostic', () => {
  for (const error of [
    new Prisma.PrismaClientInitializationError('internal diagnostic', '6.19.3', 'P1001'),
    new Prisma.PrismaClientInitializationError('internal diagnostic', '6.19.3', 'P1002'),
    new Prisma.PrismaClientKnownRequestError('internal diagnostic', { code: 'P2024', clientVersion: '6.19.3' }),
    new Prisma.PrismaClientInitializationError(unavailable, '6.19.3'),
    new Prisma.PrismaClientInitializationError(unavailable.replaceAll('\n', '\r\n'), '6.19.3'),
  ]) {
    const result = databaseUnavailableError(error);
    assert.equal(result.statusCode, 503); assert.equal(result.code, 'DATABASE_UNAVAILABLE');
    assert.doesNotMatch(result.message, /database\.example|5432|invocation|internal diagnostic/);
  }
});

test('Prisma missing-code fallback rejects generic/spoofed errors and does not reclassify other versions or coded initialization failures', () => {
  for (const error of [
    new Error(unavailable), { name: 'PrismaClientInitializationError', clientVersion: '6.19.3', message: unavailable },
    new Prisma.PrismaClientInitializationError(unavailable, '6.19.4'),
    new Prisma.PrismaClientInitializationError(unavailable, '6.19.3', 'P1000'),
    new Prisma.PrismaClientInitializationError(unavailable, '6.19.3', 'P1012'),
    new Prisma.PrismaClientInitializationError('Environment variable not found: DATABASE_URL', '6.19.3'),
    new Prisma.PrismaClientInitializationError('Invalid database URL', '6.19.3'),
    new Prisma.PrismaClientInitializationError('Authentication failed against database server', '6.19.3'),
    new Prisma.PrismaClientInitializationError('Query content: ' + unavailable.replaceAll('\n', ' '), '6.19.3'),
    new Prisma.PrismaClientInitializationError("Can't reach database server at `split\nhost`", '6.19.3'),
    new Prisma.PrismaClientKnownRequestError(unavailable, { code: 'P2002', clientVersion: '6.19.3' }),
    new Prisma.PrismaClientKnownRequestError(unavailable, { code: 'P2010', clientVersion: '6.19.3' }),
  ]) assert.equal(databaseUnavailableError(error), undefined);
});
