import assert from 'node:assert/strict';

// Test-only instrumentation: hold the first real lock, start the second lock
// request, and observe PostgreSQL's wait graph before releasing the first.
// The second transaction never waits at an after-lock barrier.
export async function proveContention(db, db2, observer, table, first, second) {
  const acquired = Promise.withResolvers();
  const attempted = Promise.withResolvers();
  const release = Promise.withResolvers();
  let ownerPid, waiterPid;
  function instrument(client, owner) {
    return new Proxy(client, { get(target, key) {
      if (key !== '$transaction') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
      return (run, options) => target.$transaction((tx) => run(new Proxy(tx, { get(inner, prop) {
        if (prop !== '$queryRaw') return typeof inner[prop] === 'function' ? inner[prop].bind(inner) : inner[prop];
        return async (parts, ...values) => {
          if (!parts.join(' ').includes(`public.${table}`) || !parts.join(' ').includes('FOR UPDATE'))
            return inner.$queryRaw(parts, ...values);
          const [{ pid }] = await inner.$queryRaw`SELECT pg_backend_pid() AS pid`;
          if (owner) {
            ownerPid = pid;
            const result = await inner.$queryRaw(parts, ...values);
            acquired.resolve(); await release.promise; return result;
          }
          waiterPid = pid; attempted.resolve(); return inner.$queryRaw(parts, ...values);
        };
      } })), options);
    } });
  }
  const a = first(instrument(db, true));
  let b;
  const cannotFinishEarly = (p) => p.then(() => { throw new Error('Operation finished before lock contention was observed'); });
  try {
    await Promise.race([acquired.promise, cannotFinishEarly(a)]);
    b = second(instrument(db2, false));
    await Promise.race([attempted.promise, cannotFinishEarly(b)]);
    assert.notEqual(ownerPid, waiterPid, 'Independent backend connections are required');
    let blocked = false;
    for (let i = 0; i < 200; i++) {
      const [{ blockers }] = await observer.$queryRaw`SELECT pg_blocking_pids(${waiterPid}::int) AS blockers`;
      if (blockers.includes(ownerPid)) { blocked = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(blocked, 'The second PostgreSQL transaction must actually wait for the first');
  } catch (error) {
    release.resolve(); await Promise.allSettled([a, ...(b ? [b] : [])]); throw error;
  } finally { release.resolve(); }
  return Promise.allSettled([a, b]);
}
