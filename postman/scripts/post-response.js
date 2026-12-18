// Generated into every collection by scripts/sync-postman.mjs. Edit this source.
/* global pm, __IPS_AUTH_PROFILES__ */
(() => {
    const profiles = __IPS_AUTH_PROFILES__;
    const contentType = pm.response.headers.get('Content-Type') || '';
    if (/\bapplication\/json\b/i.test(contentType)) {
        pm.test('[Chung] Phản hồi JSON hợp lệ', () => {
            pm.expect(pm.response.json()).to.be.an('object');
        });
    }
    const endpoint = pm.variables.get('ipsRequestPath');
    if (pm.response.code === 401) {
        const selected = profiles.find(item => item.id === pm.variables.get('ipsAuthProfileId'));
        const context = selected && pm.environment.get(selected.tokens[0] + 'AuthContext');
        for (const profile of profiles) {
            const key = profile.tokens[0];
            if (selected && (profile.id === selected.id || (context && pm.environment.get(key + 'AuthContext') === context))) {
                for (const token of profile.tokens) { pm.environment.unset(token); pm.variables.unset(token); }
                pm.environment.unset(key + 'AuthContext'); pm.environment.unset(key + 'ExpiresAt');
                if (profile.id === 'default') pm.environment.unset('refreshToken');
            }
        }
    }
    if (endpoint === '/api/auth/login' || endpoint === '/api/auth/refresh') {
        let body;
        try { body = pm.response.json(); } catch { body = null; }
        const session = body?.data;
        const expiresAt = Number(session?.expiresAt) || Math.floor(Date.now() / 1000) + Number(session?.expiresIn);
        const valid = pm.response.code === 200 && body?.success === true && session?.tokenType === 'Bearer' &&
            typeof session?.accessToken === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(session.accessToken) &&
            typeof session?.refreshToken === 'string' && session.refreshToken && typeof session?.user?.id === 'string' &&
            Number.isFinite(expiresAt) && expiresAt > Math.floor(Date.now() / 1000) + 30;
        if (pm.response.code === 200) pm.test('[Bảo mật] Phiên đăng nhập hợp lệ', () => pm.expect(Boolean(valid)).to.equal(true));
        if (valid) {
            pm.environment.set('accessToken', session.accessToken);
            pm.environment.set('refreshToken', session.refreshToken);
            pm.environment.set('accessTokenExpiresAt', String(expiresAt));
            const context = endpoint === '/api/auth/refresh'
                ? pm.environment.get('accessTokenAuthContext')
                : pm.variables.get('ipsAuthRequestContext');
            pm.environment.set('accessTokenAuthContext', context || pm.variables.get('ipsBaseOrigin') + '\n[manual]');
        } else {
            const context = pm.environment.get('accessTokenAuthContext');
            for (const profile of profiles) {
                const key = profile.tokens[0];
                if (context && pm.environment.get(key + 'AuthContext') === context) {
                    for (const token of profile.tokens) pm.environment.unset(token);
                    pm.environment.unset(key + 'AuthContext'); pm.environment.unset(key + 'ExpiresAt');
                }
            }
            for (const key of ['accessToken', 'refreshToken', 'accessTokenExpiresAt', 'accessTokenAuthContext']) pm.environment.unset(key);
        }
    }
    if (endpoint === '/api/auth/logout' && pm.response.code === 200) {
        const context = pm.environment.get('accessTokenAuthContext');
        for (const profile of profiles) {
            const key = profile.tokens[0];
            if (profile.id === 'default' || (context && pm.environment.get(key + 'AuthContext') === context)) {
                for (const token of profile.tokens) pm.environment.unset(token);
                pm.environment.unset(key + 'ExpiresAt');
                pm.environment.unset(key + 'AuthContext');
            }
        }
        pm.environment.unset('refreshToken');
    }
})();
