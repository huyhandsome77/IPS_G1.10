// Generated into every collection by scripts/sync-postman.mjs. Edit this source.
/* global pm, __IPS_AUTH_PROFILES__ */
(() => {
    const profiles = __IPS_AUTH_PROFILES__;
    const env = key => pm.environment.get(key);
    const variable = key => pm.variables.get(key);
    const empty = value => value === undefined || value === null || String(value).trim() === '' || /\{\{.+?\}\}/.test(String(value));
    const rawJwt = value => typeof value === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
    function skip(reason) {
        console.warn('[BỎ QUA] ' + reason);
        if (typeof pm.execution?.skipRequest !== 'function') throw new Error('Cần Postman hỗ trợ pm.execution.skipRequest.');
        pm.execution.skipRequest();
    }
    // Works in Postman/Newman sandboxes that do not expose the browser URL global.
    function origin(value) {
        const match = String(value || '').match(/^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?\/?$/i);
        if (!match || (match[3] && (Number(match[3]) < 1 || Number(match[3]) > 65535))) throw new Error('Invalid origin');
        const protocol = match[1].toLowerCase() + ':';
        const hostname = match[2].toLowerCase();
        const port = match[3] && !((protocol === 'http:' && Number(match[3]) === 80) || (protocol === 'https:' && Number(match[3]) === 443)) ? ':' + Number(match[3]) : '';
        return { origin: protocol + '//' + hostname + port, protocol, hostname };
    }
    const method = pm.request.method.toUpperCase();
    pm.variables.unset('ipsAuthProfileId');
    pm.variables.unset('ipsAuthRequestContext');
    pm.variables.unset('ipsBaseOrigin');
    pm.variables.unset('ipsRequestPath');
    const rawUrl = pm.request.url.toString();
    const authSession = /^(?:\{\{baseUrl\}\}|https?:\/\/[^/?#]+)\/api\/auth\/(login|refresh|logout)(?:\?|$)/.test(rawUrl);
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !authSession) {
        let isolated = false;
        try {
            const base = origin(variable('baseUrl'));
            const target = origin(variable('isolatedTestBaseUrl'));
            isolated = base.origin === target.origin && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
        } catch { isolated = false; }
        if (variable('allowWriteTests') !== 'true' || variable('databaseIsolatedConfirmed') !== 'true' ||
            variable('testTarget') !== 'isolated-test' || !isolated) {
            return skip('Thao tác ghi chỉ chạy khi đủ ba cờ xác nhận và đúng máy chủ localhost dùng DB cô lập.');
        }
    }
    let base;
    let endpoint;
    try {
        base = origin(variable('baseUrl'));
        if (!(base.protocol === 'https:' || (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) throw new Error('Invalid origin');
        const requestUrl = rawUrl.replace(/^\{\{baseUrl\}\}/, base.origin);
        const match = requestUrl.match(/^(https?:\/\/(?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::[0-9]{1,5})?)(\/[^#]*)?$/i);
        if (!match || requestUrl.includes('\\') || origin(match[1]).origin !== base.origin) throw new Error('Wrong origin');
        endpoint = (match[2] || '/').split('?')[0];
        pm.variables.set('ipsBaseOrigin', base.origin);
        pm.variables.set('ipsRequestPath', endpoint);
    } catch { return skip('baseUrl phải là gốc URL HTTPS hoặc localhost và yêu cầu phải cùng máy chủ.'); }
    const code = variable('assetCode');
    if (code) pm.variables.set('lowercaseAssetCode', String(code).toLowerCase());
    const runId = variable('testRunId');
    if (empty(runId) || runId === '{{$timestamp}}') pm.variables.set('testRunId', pm.variables.replaceIn('{{$timestamp}}'));
    const required = [...rawUrl.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1]);
    const missing = required.filter(key => empty(variable(key)));
    if (missing.length) return skip('Thiếu biến dữ liệu: ' + [...new Set(missing)].join(', ') + '.');
    if (endpoint === '/api/auth/login') {
        if (empty(env('authEmail')) || empty(env('authPassword'))) return skip('Điền authEmail và authPassword trong giá trị local của environment.');
        const previous = env('accessTokenAuthContext');
        for (const item of profiles) {
            const key = item.tokens[0];
            if (item.id === 'default' || (previous && env(key + 'AuthContext') === previous)) {
                for (const token of item.tokens) { pm.environment.unset(token); pm.variables.unset(token); }
                pm.environment.unset(key + 'AuthContext'); pm.environment.unset(key + 'ExpiresAt');
            }
        }
        pm.environment.unset('refreshToken');
        pm.variables.set('ipsAuthRequestContext', base.origin + '\n' + String(env('authEmail')).trim());
        pm.request.body.update(JSON.stringify({ email: String(env('authEmail')).trim(), password: String(env('authPassword')) }));
        return;
    }
    if (endpoint === '/api/auth/refresh') {
        if (empty(env('refreshToken'))) return skip('Chưa có refreshToken; đăng nhập trước khi làm mới phiên.');
        pm.request.body.update(JSON.stringify({ refreshToken: env('refreshToken') }));
        return;
    }
    const auth = pm.request.auth;
    if (auth?.type === 'noauth') return;
    let tokenRef = '{{accessToken}}';
    if (auth?.type === 'bearer') {
        const entries = auth.bearer;
        tokenRef = Array.isArray(entries) ? entries.find(entry => entry.key === 'token')?.value : entries?.get?.('token');
        if (!tokenRef) tokenRef = auth.parameters?.().get?.('token');
    }
    const match = String(tokenRef ?? '').match(/^\{\{(\w+)\}\}$/);
    // Literal tokens are intentional invalid-token cases. Never replace them with a login.
    if (!match) return;
    const tokenKey = match[1];
    const profile = profiles.find(item => item.tokens.includes(tokenKey));
    if (!profile) return skip('Chưa khai báo cấu hình tài khoản cho ' + tokenKey + '.');
    pm.variables.set('ipsAuthProfileId', profile.id);
    const contextKey = item => item.tokens[0] + 'AuthContext';
    const expiryKey = item => item.tokens[0] + 'ExpiresAt';
    function clear(item) {
        for (const key of item.tokens) { pm.environment.unset(key); pm.variables.unset(key); }
        pm.environment.unset(contextKey(item));
        pm.environment.unset(expiryKey(item));
        if (item.id === 'default') pm.environment.unset('refreshToken');
    }
    function use(item, token, context, expiresAt) {
        for (const key of item.tokens) { pm.environment.set(key, token); pm.variables.set(key, token); }
        pm.environment.set(contextKey(item), context);
        pm.environment.set(expiryKey(item), String(expiresAt));
    }
    let email = env(profile.email);
    let password = env(profile.password);
    if (profile.defaultCredentials && empty(email) && empty(password)) {
        email = env('authEmail'); password = env('authPassword');
    }
    const existing = env(tokenKey) || profile.tokens.map(env).find(value => !empty(value));
    const previousContext = env(contextKey(profile));
    if (endpoint === '/api/auth/logout' || variable('autoLogin') === 'false' || (empty(email) && empty(password))) {
        if (!rawJwt(existing)) return skip('Thiếu JWT thô hợp lệ cho ' + tokenKey + '; điền tài khoản local tương ứng.');
        if (previousContext && !String(previousContext).startsWith(base.origin + '\n')) { clear(profile); return skip('Máy chủ đã đổi; cần đăng nhập lại tài khoản tương ứng.'); }
        if (!previousContext || previousContext === base.origin + '\n[manual]')
            pm.environment.set(contextKey(profile), base.origin + '\n[manual:' + profile.id + ']');
        for (const key of profile.tokens) pm.variables.set(key, existing);
        return;
    }
    if (empty(email) || empty(password)) { clear(profile); return skip('Điền đủ ' + profile.email + ' và ' + profile.password + '; không thay bằng tài khoản khác.'); }
    const context = base.origin + '\n' + String(email).trim();
    const now = Math.floor(Date.now() / 1000);
    const cached = profiles.find(item => env(contextKey(item)) === context && Number(env(expiryKey(item))) > now + 30 && rawJwt(env(item.tokens[0])));
    if (cached) { use(profile, env(cached.tokens[0]), context, env(expiryKey(cached))); return; }
    clear(profile);
    // pm.sendRequest callbacks complete before request-level pre-request scripts run.
    pm.sendRequest({
        url: base.origin + '/api/auth/login', method: 'POST',
        header: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: { mode: 'raw', raw: JSON.stringify({ email: String(email).trim(), password: String(password) }) }
    }, (error, response) => {
        let body;
        try { body = response?.json(); } catch { body = null; }
        const session = body?.data;
        const expiresAt = Number(session?.expiresAt) || now + Number(session?.expiresIn);
        if (error || response?.code !== 200 || body?.success !== true || session?.tokenType !== 'Bearer' ||
            !rawJwt(session?.accessToken) || typeof session?.refreshToken !== 'string' || !session.refreshToken ||
            typeof session?.user?.id !== 'string' || !Number.isFinite(expiresAt) || expiresAt <= now + 30) {
            clear(profile);
            return skip('Không lấy được phiên hợp lệ cho ' + profile.id + '. Kiểm tra tài khoản local và cấu hình máy chủ.');
        }
        use(profile, session.accessToken, context, expiresAt);
        if (profile.id === 'default') pm.environment.set('refreshToken', session.refreshToken);
    });
})();
