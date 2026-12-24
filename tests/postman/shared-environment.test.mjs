import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext, Script } from 'node:vm';
import { test } from 'node:test';

const read = name => JSON.parse(readFileSync(new URL('../../postman/' + name, import.meta.url), 'utf8'));
const files = readdirSync(new URL('../../postman/', import.meta.url)).filter(name => name.endsWith('.postman_collection.json'));
const collections = files.map(read);
const environment = read('IPS-Shared.template.json');
const defaults = Object.fromEntries(environment.values.map(value => [value.key, value.value]));
const rootScript = (collection, listen) => collection.event.find(event => event.listen === listen).script.exec.join('\n');
const code = rootScript(collections[0], 'prerequest');
const postCode = rootScript(collections[0], 'test');
const profiles = read('auth-profiles.json');
const now = () => Math.floor(Date.now() / 1000);
const session = (overrides = {}) => ({ success: true, data: {
    accessToken: 'offline.valid.signature', refreshToken: 'offline-refresh', tokenType: 'Bearer',
    expiresAt: now() + 3600, user: { id: '10' }, ...overrides,
} });
const response = (body = session(), code = 200) => ({ code, json: () => body, headers: { get: key => key.toLowerCase() === 'content-type' ? 'application/json' : null } });
function harness(input = {}, options = {}) {
    const store = options.store ?? new Map(Object.entries({ ...defaults, assetId: '101', ...input }));
    const local = new Map(); const calls = []; const pending = []; const warnings = []; const failures = [];
    let skipped = false; let requestBody;
    const pm = {
        environment: { get: key => store.get(key), set: (key, value) => store.set(key, value), unset: key => store.delete(key) },
        variables: {
            get: key => local.has(key) ? local.get(key) : store.has(key) ? store.get(key) : options.globals?.[key],
            set: (key, value) => local.set(key, value), unset: key => local.delete(key), replaceIn: () => 'offline-run',
        },
        request: {
            method: options.method ?? 'GET', url: { toString: () => options.url ?? '{{baseUrl}}/api/assets' },
            auth: options.auth, body: { update: value => { requestBody = value; } },
        },
        execution: { skipRequest: () => { skipped = true; } },
        sendRequest: (request, callback) => {
            calls.push(request);
            pending.push(Promise.resolve().then(() => callback(options.error ?? null, options.response ?? response())));
        },
        test: (name, callback) => { try { callback(); } catch (error) { failures.push({ name, error }); } },
        expect: value => ({ to: { equal: expected => assert.equal(value, expected), be: { an: type => assert.equal(typeof value, type) } } }),
    };
    const context = { pm, URL, console: { warn: value => warnings.push(value) } };
    return {
        store, local, calls, warnings, failures, pm,
        get skipped() { return skipped; }, get requestBody() { return requestBody; },
        async run(source = code) { runInNewContext(source, context); await Promise.all(pending); },
        post(reply = response()) { pm.response = reply; runInNewContext(postCode, context); },
    };
}
const bearer = key => ({ type: 'bearer', bearer: [{ key: 'token', value: '{{' + key + '}}' }] });

test('all eight collections share generated scripts and one blank-secret environment, retaining 151 existing plus35 Notification plus24 Maintenance requests', () => {
    assert.equal(files.length, 8);
    assert.ok(readdirSync(new URL('../../postman/', import.meta.url)).filter(name => name.endsWith('.postman_environment.json')).every(name => name === 'IPS-Shared.postman_environment.json'));
    assert.equal(new Set(environment.values.map(value => value.key)).size, environment.values.length);
    for (const value of environment.values.filter(value => /token|password|email/i.test(value.key))) assert.equal(value.value, '', value.key);
    assert.equal(defaults.allowWriteTests, 'false'); assert.equal(defaults.databaseIsolatedConfirmed, 'false');
    assert.equal(defaults.testTarget, 'unverified'); assert.equal(defaults.autoLogin, 'true');
    const counts = [];
    for (const collection of collections) {
        assert.equal(rootScript(collection, 'prerequest'), code);
        assert.equal(rootScript(collection, 'test'), postCode);
        assert.equal(collection.variable, undefined);
        assert.equal(collection.auth.bearer[0].value, '{{accessToken}}');
        const items = [];
        function walk(list) { for (const item of list) { if (item.item) walk(item.item); else items.push(item); } }
        walk(collection.item); counts.push(items.length);
        for (const item of items) {
            assert.match(item.name, /^[A-Z][A-Z0-9-]*-\d+: (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \| /);
            assert.equal(typeof item.request.url.raw, 'string');
            assert.deepEqual(item.event.map(event => event.listen), ['prerequest', 'test']);
            for (const event of item.event) new Script(event.script.exec.join('\n'));
        }
    }
    // Preserve all seven existing request inventories; extend with Maintenance.
    assert.deepEqual(counts.sort((a, b) => a - b), [5, 23, 24, 25, 28, 30, 35, 40]);
    execFileSync(process.execPath, ['scripts/sync-postman.mjs', '--check']);
});

test('local email/password are safely JSON encoded and one valid token is reused across collections', async () => {
    const password = '  quote" slash\\ newline\n  ';
    const first = harness({ authEmail: ' user@example.invalid ', authPassword: password });
    await first.run();
    assert.equal(first.skipped, false); assert.equal(first.calls.length, 1);
    assert.equal(first.calls[0].url, 'http://localhost:3000/api/auth/login');
    assert.deepEqual(JSON.parse(first.calls[0].body.raw), { email: 'user@example.invalid', password });
    assert.equal(first.store.get('accessToken'), 'offline.valid.signature');
    assert.equal(first.store.get('refreshToken'), 'offline-refresh');
    const second = harness({}, { store: first.store, url: '{{baseUrl}}/api/assets/{{assetId}}/qr' });
    await second.run(rootScript(read('Asset-QR-Sprint5-API.postman_collection.json'), 'prerequest'));
    assert.equal(second.calls.length, 0); assert.equal(second.skipped, false);
    assert.equal(second.local.get('accessToken'), 'offline.valid.signature');
    assert.ok(!first.warnings.join(' ').includes(password));
});

test('credentials must come from local environment, never globals or iteration overrides', async () => {
    const ctx = harness({}, { globals: { authEmail: 'global@example.invalid', authPassword: 'global-password' } });
    await ctx.run(); assert.equal(ctx.skipped, true); assert.equal(ctx.calls.length, 0);
});

test('positive manager/creator/handover profiles can share the default login without extra sessions', async () => {
    const first = harness({ authEmail: 'manager@example.invalid', authPassword: 'local-password' });
    await first.run();
    for (const key of ['nvqltsToken', 'creatorAccessToken', 'handoverAccessToken']) {
        const ctx = harness({}, { store: first.store, auth: bearer(key) });
        await ctx.run(); assert.equal(ctx.calls.length, 0); assert.equal(ctx.local.get(key), 'offline.valid.signature');
    }
});

test('role/scope negative profiles never borrow default credentials or token', async () => {
    for (const profile of profiles.filter(profile => profile.id !== 'default' && !profile.defaultCredentials)) {
        const ctx = harness({ authEmail: 'manager@example.invalid', authPassword: 'local-password', accessToken: 'offline.manager.signature' }, { auth: bearer(profile.tokens[0]) });
        await ctx.run(); assert.equal(ctx.skipped, true, profile.id); assert.equal(ctx.calls.length, 0, profile.id);
        assert.ok(!ctx.store.get(profile.tokens[0]), profile.id);
    }
});

test('admin aliases and receiver aliases automatically share only their dedicated identity', async () => {
    for (const [emailKey, passwordKey, firstKey, alias] of [
        ['adminEmail', 'adminPassword', 'adminToken', 'adminAccessToken'],
        ['recipientEmail', 'recipientPassword', 'receiverToken', 'recipientAccessToken'],
    ]) {
        const ctx = harness({ [emailKey]: 'actor@example.invalid', [passwordKey]: 'local-password' }, { auth: bearer(firstKey) });
        await ctx.run(); assert.equal(ctx.calls.length, 1); assert.equal(ctx.store.get(alias), 'offline.valid.signature');
        const next = harness({}, { store: ctx.store, auth: bearer(alias) });
        await next.run(); assert.equal(next.calls.length, 0); assert.equal(next.skipped, false);
    }
});

test('changing the host, changing the user or reaching expiry requires a new login', async () => {
    for (const changes of [{ baseUrl: 'http://localhost:3005' }, { authEmail: 'second@example.invalid' }, { accessTokenExpiresAt: String(now() + 10) }]) {
        const ctx = harness({ authEmail: 'first@example.invalid', authPassword: 'local-password' });
        await ctx.run(); for (const [key, value] of Object.entries(changes)) ctx.store.set(key, value);
        const next = harness({}, { store: ctx.store }); await next.run(); assert.equal(next.calls.length, 1);
    }
});

test('partial actor credentials block rather than switching to the default account', async () => {
    const ctx = harness({ authEmail: 'default@example.invalid', authPassword: 'local-password', creatorEmail: 'creator@example.invalid', creatorAccessToken: 'stale.creator.signature' }, { auth: bearer('creatorAccessToken') });
    await ctx.run(); assert.equal(ctx.skipped, true); assert.equal(ctx.calls.length, 0);
    assert.equal(ctx.store.has('creatorAccessToken'), false);
});

test('login HTTP failure, network failure and malformed sessions cannot reuse an old token', async () => {
    const cases = [
        { response: response({ success: false }, 401) }, { error: new Error('network') },
        { response: { code: 200, json() { throw new Error('not JSON'); } } },
        { response: response(session({ accessToken: 'not-a-jwt' })) },
        { response: response(session({ expiresAt: now() - 1 })) },
        { response: response(session({ refreshToken: '' })) },
    ];
    for (const options of cases) {
        const ctx = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password', accessToken: 'stale.old.signature' }, options);
        await ctx.run(); assert.equal(ctx.skipped, true); assert.equal(ctx.store.has('accessToken'), false);
        assert.equal(ctx.store.has('refreshToken'), false);
    }
});

test('noauth and deliberately invalid literal JWT cases never trigger auto-login', async () => {
    for (const auth of [{ type: 'noauth' }, { type: 'bearer', bearer: [{ key: 'token', value: 'invalid.jwt.signature' }] }]) {
        const ctx = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password' }, { auth });
        await ctx.run(); assert.equal(ctx.skipped, false); assert.equal(ctx.calls.length, 0);
        assert.ok(!ctx.store.get('accessTokenAuthContext'));
    }
});

test('SDK-style auth parameters resolve the same actor as JSON auth arrays', async () => {
    const ctx = harness({ adminEmail: 'admin@example.invalid', adminPassword: 'local-password' }, { auth: { type: 'bearer', bearer: { get: () => '{{adminToken}}' } } });
    await ctx.run(); assert.equal(ctx.calls.length, 1); assert.equal(ctx.store.get('adminToken'), 'offline.valid.signature');
});

test('autoLogin=false keeps raw manual tokens and binds them to the current host', async () => {
    const ctx = harness({ autoLogin: 'false', accessToken: 'manual.valid.signature', authEmail: 'actor@example.invalid', authPassword: 'local-password' });
    await ctx.run(); assert.equal(ctx.calls.length, 0); assert.equal(ctx.skipped, false);
    ctx.store.set('baseUrl', 'http://localhost:3005');
    const changed = harness({}, { store: ctx.store }); await changed.run(); assert.equal(changed.skipped, true);
    const bad = harness({ autoLogin: 'false', accessToken: 'Bearer manual.valid.signature' });
    await bad.run(); assert.equal(bad.skipped, true);
});

test('manual negative auth profiles have separate cache contexts; expired-token 401 cannot erase inactive/unmapped/default fixtures', async () => {
    const input = { accessToken: 'manual.default.signature', notificationExpiredToken: 'manual.expired.signature',
        notificationInactiveToken: 'manual.inactive.signature', notificationUnmappedToken: 'manual.unmapped.signature',
        notificationExpiredTokenAuthContext: 'http://localhost:3000\n[manual]' };
    const first = harness(input); await first.run(); assert.equal(first.skipped, false);
    let expired;
    for (const kind of ['Expired', 'Inactive', 'Unmapped']) {
        const ctx = harness({}, { store: first.store, auth: bearer('notification' + kind + 'Token') });
        await ctx.run(); assert.equal(ctx.skipped, false); assert.equal(ctx.calls.length, 0);
        assert.equal(ctx.store.get('notification' + kind + 'TokenAuthContext'), 'http://localhost:3000\n[manual:notification' + kind + ']');
        if (kind === 'Expired') expired = ctx;
    }
    expired.post(response({ success: false }, 401));
    assert.equal(first.store.has('notificationExpiredToken'), false);
    assert.equal(first.store.get('notificationInactiveToken'), input.notificationInactiveToken);
    assert.equal(first.store.get('notificationUnmappedToken'), input.notificationUnmappedToken);
    assert.equal(first.store.get('accessToken'), input.accessToken);
});

test('every collection blocks business writes before auth unless isolation controls all match', async () => {
    const flags = { allowWriteTests: 'true', databaseIsolatedConfirmed: 'true', testTarget: 'isolated-test', isolatedTestBaseUrl: 'http://localhost:3000' };
    for (const collection of collections) {
        for (const changes of [{ allowWriteTests: 'false' }, { databaseIsolatedConfirmed: 'false' }, { testTarget: 'unverified' }, { isolatedTestBaseUrl: 'http://localhost:3005' }, { baseUrl: 'https://shared.invalid', isolatedTestBaseUrl: 'https://shared.invalid' }]) {
            const ctx = harness({ ...flags, ...changes, authEmail: 'actor@example.invalid', authPassword: 'local-password' }, { method: 'POST' });
            await ctx.run(rootScript(collection, 'prerequest')); assert.equal(ctx.skipped, true); assert.equal(ctx.calls.length, 0);
        }
    }
    const allowed = harness({ ...flags, authEmail: 'actor@example.invalid', authPassword: 'local-password' }, { method: 'POST' });
    await allowed.run(); assert.equal(allowed.skipped, false); assert.equal(allowed.calls.length, 1);
});

test('missing fixtures and invalid/cross-origin URLs stop before credentials are sent', async () => {
    for (const [input, options] of [
        [{ assetId: '' }, { url: '{{baseUrl}}/api/assets/{{assetId}}/qr' }],
        [{ baseUrl: 'http://remote.invalid' }, {}], [{ baseUrl: 'https://user:pass@example.invalid' }, {}],
        [{ baseUrl: 'https://example.invalid/api' }, {}], [{}, { url: 'https://other.invalid/api/assets' }],
    ]) {
        const ctx = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password', ...input }, options);
        await ctx.run(); assert.equal(ctx.skipped, true); assert.equal(ctx.calls.length, 0);
    }
});

test('explicit login JSON-encodes credentials and invalidates older same-user alias caches', async () => {
    const context = 'http://localhost:3000\nactor@example.invalid';
    const ctx = harness({ authEmail: 'actor@example.invalid', authPassword: '"\\\n', accessToken: 'old.valid.signature', accessTokenAuthContext: context, nvqltsToken: 'old.valid.signature', nvqltsTokenAuthContext: context }, { method: 'POST', url: '{{baseUrl}}/api/auth/login', auth: { type: 'noauth' } });
    await ctx.run(); assert.equal(ctx.calls.length, 0); assert.equal(ctx.skipped, false);
    assert.equal(ctx.store.has('nvqltsToken'), false);
    assert.deepEqual(JSON.parse(ctx.requestBody), { email: 'actor@example.invalid', password: '"\\\n' });
    ctx.post(); assert.equal(ctx.store.get('accessTokenAuthContext'), context); assert.equal(ctx.failures.length, 0);
});

test('refresh does not stamp a token belonging to the old user with a newly typed email', async () => {
    const context = 'http://localhost:3000\nold@example.invalid';
    const ctx = harness({ authEmail: 'new@example.invalid', refreshToken: 'existing-refresh', accessTokenAuthContext: context }, { method: 'POST', url: '{{baseUrl}}/api/auth/refresh', auth: { type: 'noauth' } });
    await ctx.run(); assert.equal(ctx.calls.length, 0); ctx.post();
    assert.equal(ctx.store.get('accessTokenAuthContext'), context);
    const next = harness({ authPassword: 'local-password' }, { store: ctx.store });
    ctx.store.set('authPassword', 'local-password'); await next.run(); assert.equal(next.calls.length, 1);
});

test('failed refresh clears same-user aliases and logout never creates a new login', async () => {
    const context = 'http://localhost:3000\nactor@example.invalid';
    const input = { authEmail: 'actor@example.invalid', authPassword: 'local-password', accessToken: 'old.valid.signature', refreshToken: 'old-refresh', accessTokenAuthContext: context, creatorAccessToken: 'old.valid.signature', creatorAccessTokenAuthContext: context, adminToken: 'other.valid.signature', adminTokenAuthContext: 'http://localhost:3000\nadmin@example.invalid' };
    const refresh = harness(input, { method: 'POST', url: '{{baseUrl}}/api/auth/refresh', auth: { type: 'noauth' } });
    await refresh.run(); refresh.post(response({ success: false }, 401));
    assert.equal(refresh.store.has('creatorAccessToken'), false); assert.equal(refresh.store.has('accessToken'), false);
    assert.equal(refresh.store.get('adminToken'), 'other.valid.signature');
    const logout = harness(input, { method: 'POST', url: '{{baseUrl}}/api/auth/logout' });
    await logout.run(); assert.equal(logout.calls.length, 0); logout.post(response({ success: true }));
    assert.equal(logout.store.has('creatorAccessToken'), false); assert.equal(logout.store.has('refreshToken'), false);
    assert.equal(logout.store.get('adminToken'), 'other.valid.signature');
    const absent = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password' }, { method: 'POST', url: '{{baseUrl}}/api/auth/logout' });
    await absent.run(); assert.equal(absent.calls.length, 0); assert.equal(absent.skipped, true);
});

test('401 clears bound cached aliases for the next request without retrying business operations', async () => {
    const first = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password' });
    await first.run();
    const alias = harness({}, { store: first.store, auth: bearer('nvqltsToken') }); await alias.run();
    alias.post(response({ success: false }, 401));
    assert.equal(alias.calls.length, 0); assert.equal(alias.store.has('accessToken'), false);
    assert.equal(alias.store.has('nvqltsToken'), false);
    const next = harness({}, { store: first.store }); await next.run(); assert.equal(next.calls.length, 1);
});

test('putting an auth path in a query cannot bypass the business write guard', async () => {
    const ctx = harness({ authEmail: 'actor@example.invalid', authPassword: 'local-password' }, { method: 'POST', url: '{{baseUrl}}/api/assets?redirect=/api/auth/logout' });
    await ctx.run(); assert.equal(ctx.skipped, true); assert.equal(ctx.calls.length, 0);
});
