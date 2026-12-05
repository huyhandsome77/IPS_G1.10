// Test-only evaluator for the Prisma predicate subset exercised by this module.
// Fail on unsupported operators rather than silently accepting a missing scope.
function matches(row, where) {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === 'AND') return (Array.isArray(value) ? value : [value]).every((v) => matches(row, v));
    if (key === 'OR') return value.some((v) => matches(row, v));
    if (key === 'NOT') return (Array.isArray(value) ? value : [value]).every((v) => !matches(row, v));
    const actual = row?.[key];
    if (value === null || typeof value !== 'object' || value instanceof Date) return actual instanceof Date && value instanceof Date ? +actual === +value : actual === value;
    return Object.entries(value).every(([op, arg]) => {
      if (arg === undefined || op === 'mode') return true;
      const normal = (v) => value.mode === 'insensitive' && typeof v === 'string' ? v.toLowerCase() : v;
      if (op === 'equals') return normal(actual) === normal(arg);
      if (op === 'in') return arg.includes(actual);
      if (op === 'not') return !matches({ value: actual }, { value: arg });
      if (op === 'contains') return typeof actual === 'string' && normal(actual).includes(normal(arg));
      if (op === 'startsWith') return typeof actual === 'string' && normal(actual).startsWith(normal(arg));
      if (op === 'gte') return actual >= arg;
      if (op === 'lt') return actual < arg;
      if (op === 'some') return actual?.some((v) => matches(v, arg)) ?? false;
      if (op === 'none') return !(actual?.some((v) => matches(v, arg)) ?? false);
      if (op === 'every') return actual?.every((v) => matches(v, arg)) ?? false;
      if (op === 'is') return matches(actual, arg);
      if (['AND', 'OR', 'NOT'].includes(op)) return matches(actual, { [op]: arg });
      if (actual && Object.hasOwn(actual, op)) return matches(actual, { [op]: arg });
      if (actual === undefined) return false;
      throw new Error(`Unsupported fixture predicate: ${key}.${op}`);
    });
  });
}
function selectRows(rows, query) {
  const result = rows.filter((r) => matches(r, query.where));
  const orders = Array.isArray(query.orderBy) ? query.orderBy : query.orderBy ? [query.orderBy] : [];
  const compare = (a, b, order) => {
    for (const [key, direction] of Object.entries(order)) {
      const c = typeof direction === 'object' ? compare(a[key], b[key], direction)
        : a[key] === b[key] ? 0 : (a[key] > b[key] ? 1 : -1) * (direction === 'desc' ? -1 : 1);
      if (c) return c;
    }
    return 0;
  };
  result.sort((a, b) => { for (const order of orders) { const c = compare(a, b, order); if (c) return c; } return 0; });
  return result.slice(query.skip ?? 0, query.take === undefined ? undefined : (query.skip ?? 0) + query.take);
}
module.exports = { matches, selectRows };
