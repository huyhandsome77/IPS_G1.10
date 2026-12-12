import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const Ajv = require('ajv');
const specification = yaml.load(readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
const schemaId = 'https://allocation.invalid/openapi.json';
function resolveReference(value) {
  if (!value?.$ref) return value;
  let target = specification;
  for (const part of value.$ref.slice(2).split('/')) target = target?.[part.replaceAll('~1', '/').replaceAll('~0', '~')];
  assert.notEqual(target, undefined, value.$ref);
  return target;
}
// Current schema vocabulary is a draft-07-compatible subset of OAS 3.1 JSON
// Schema. Do NOT enable Ajv's OpenAPI 3.0 nullable extension to mask mismatches.
const validator = new Ajv({ allErrors: true, logger: false });
// OAS password is a display hint; min/max and Zod validate its value.
validator.addFormat('password', () => true);
validator.addSchema({ ...specification, $id: schemaId });

test('FB-03: OpenAPI 3.1 examples validate without the OpenAPI 3.0 nullable extension', () => {
  let examples = 0;
  for (const [path, item] of Object.entries(specification.paths)) for (const [method, operation] of Object.entries(item)) {
    if (!['get', 'post', 'patch', 'delete'].includes(method)) continue;
    for (const body of [operation.requestBody, ...Object.values(operation.responses ?? {})]) {
      const content = resolveReference(body)?.content?.['application/json'];
      if (!content?.schema) continue;
      const validate = validator.compile({ ...content.schema, components: specification.components });
      for (const example of [...('example' in content ? [content.example] : []),
        ...Object.values(content.examples ?? {}).map(resolveReference).filter((e) => 'value' in e).map((e) => e.value)]) {
        assert.ok(validate(example), `${method} ${path}: ${JSON.stringify(validate.errors)}`); examples++;
      }
    }
  }
  assert.ok(examples > 0);
});

test('OpenAPI local references resolve, component schemas compile and asset operations require Bearer', () => {
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if ('$ref' in value) {
      assert.ok(value.$ref.startsWith('#/'));
      let target = specification;
      for (const part of value.$ref.slice(2).split('/')) target = target?.[part.replaceAll('~1', '/').replaceAll('~0', '~')];
      assert.notEqual(target, undefined, value.$ref);
    }
    for (const child of Object.values(value)) walk(child);
  };
  walk(specification);
  for (const name of Object.keys(specification.components.schemas)) validator.compile({ $ref: `${schemaId}#/components/schemas/${name}` });
  for (const [path, item] of Object.entries(specification.paths)) {
    if (!/^\/api\/(assets|allocations|handovers|transfers|recoveries|movements)(\/|$)/.test(path)) continue;
    for (const [method, operation] of Object.entries(item)) {
      if (!['get', 'post', 'patch', 'delete'].includes(method)) continue;
      assert.deepEqual(operation.security, [{ SupabaseBearer: [] }]);
      assert.ok(!operation.parameters?.some((p) => p.name === 'x-user-id'));
    }
  }
  assert.ok(!Object.keys(specification.paths).some((path) => /^\/api\/(allocations|handovers)\/.*\/cancel$/.test(path)));
});
