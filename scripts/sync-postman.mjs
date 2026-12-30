import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const check = process.argv.includes('--check');
const profiles = JSON.parse(readFileSync('postman/auth-profiles.json', 'utf8'));
const environment = JSON.parse(readFileSync('postman/IPS-Shared.template.json', 'utf8'));
const keys = new Set(environment.values.map(value => value.key));
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
const titles = {
    'Auth-API': ['AUTH', 'Xác thực tài khoản'],
    'Asset-Management-API': ['ASSET', 'Hồ sơ tài sản'],
    'Asset-Allocation-Handover-API': ['ALLOC', 'Phân bổ và bàn giao tài sản'],
    'Asset-Movement-Sprint4-API': ['MOVE', 'Biến động tài sản'],
    'Asset-QR-Sprint5-API': ['QR', 'Mã QR tài sản'],
    'Backend-Authorization': ['RBAC', 'Kiểm thử phân quyền'],
    'Notification-API': ['NOTIF', 'Thông báo cá nhân'],
    'Maintenance-API': ['MAINT', 'Kế hoạch và chu kỳ bảo trì'],
    'Maintenance-Work-Result-API': ['MWR', 'Công việc và kết quả bảo trì'],
    'Repair-API': ['REPAIR', 'Sửa chữa tài sản'],
};
function format(source) {
    const parsed = ts.createSourceFile('postman.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    assert.equal(parsed.parseDiagnostics.length, 0, 'Invalid Postman JavaScript');
    const result = ts.transform(parsed, [context => {
        function visit(node) {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(parsed) === 'pm' && node.expression.name.text === 'test' && ts.isStringLiteral(node.arguments[0])) {
                const title = node.arguments[0].text;
                if (!/^\[(?:HTTP|Dữ liệu|Bảo mật|Chung)\]/.test(title)) {
                    const category = /HTTP|status|\b[1-5]\d{2}\b/i.test(title) ? 'HTTP' : /header|cache|Vary|nosniff|Bearer|security|JWT|leak|quyền|bảo mật/i.test(title) ? 'Bảo mật' : 'Dữ liệu';
                    return ts.factory.updateCallExpression(node, node.expression, node.typeArguments, [ts.factory.createStringLiteral('[' + category + '] ' + title), ...node.arguments.slice(1)]);
                }
            }
            return ts.visitEachChild(node, visit, context);
        }
        return node => ts.visitNode(node, visit);
    }]);
    try { return printer.printFile(result.transformed[0]).trimEnd().split('\n'); }
    finally { result.dispose(); }
}
function event(listen, source) { return { listen, script: { type: 'text/javascript', exec: format(source) } }; }
const shared = Object.fromEntries(['prerequest', 'test'].map((listen, i) => [listen, readFileSync('postman/scripts/' + (i === 0 ? 'pre-request' : 'post-response') + '.js', 'utf8').replace('const profiles = __IPS_AUTH_PROFILES__;', 'const profiles = ' + JSON.stringify(profiles) + ';')]));
let requestCount = 0;
for (const file of readdirSync('postman').filter(file => file.endsWith('.postman_collection.json'))) {
    const before = readFileSync('postman/' + file, 'utf8');
    const collection = JSON.parse(before);
    const [prefix, title] = titles[file.replace('.postman_collection.json', '')];
    collection.info.name = title;
    const common = '**Môi trường dùng chung:** import IPS-Shared.postman_environment.json và điền authEmail/authPassword ở giá trị local. Tự đăng nhập trước request, dùng lại token còn hạn; tài khoản khác dùng cặp email/mật khẩu tương ứng. Xem postman/README.md. Không nhập token thủ công nếu đã điền tài khoản. Mặc định chặn ghi nghiệp vụ; chỉ bật trên DB localhost cô lập đã xác nhận. Các ca noauth/token sai giữ nguyên.\n\n';
    let description = collection.info.description || '';
    if (description.startsWith('**Môi trường dùng chung:**')) description = description.slice(description.indexOf('\n\n') + 2);
    description = description.replace(/Dùng chung environment Asset-Management-Development hoặc Asset-Allocation-Handover-API\./g, 'Dùng một environment chung cho mọi collection.').replace(/Với luồng nhiều actor ở Sprint 3, đăng nhập từng tài khoản và gán thủ công vào `creatorAccessToken`, `handoverAccessToken`, `recipientAccessToken`\./g, 'Với nhiều người thao tác, điền creatorEmail/creatorPassword, handoverEmail/handoverPassword và recipientEmail/recipientPassword; token tự động cập nhật.').replace(/import environment đi kèm/gi, 'import environment dùng chung').replace(/hoặc điền accessToken từ phiên đăng nhập \(không gồm Bearer\)/g, 'hoặc dùng chức năng tự đăng nhập từ tài khoản local');
    description = description.replace('Import environment, dùng Auth-API collection để login hoặc dùng chức năng tự đăng nhập từ tài khoản local.', 'Chọn environment dùng chung và điền tài khoản local; token được lấy tự động.').replace('Cấp Bearer token thật và quyền/scope tương ứng.', 'Điền tài khoản local có đúng quyền/phạm vi; token được lấy tự động.').replace('Dùng Auth-API collection để lấy token.', 'Có thể dùng collection Xác thực tài khoản để thao tác phiên tường minh.').replace('**Cách dùng:**', '**Thao tác phiên tường minh (tùy chọn):**');
    collection.info.description = common + description;
    delete collection.variable;
    collection.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] };
    collection.event = [event('prerequest', shared.prerequest), event('test', shared.test)];
    let index = 0;
    function walk(items) {
        for (const item of items ?? []) {
            if (item.item) {
                item.event = (item.event ?? []).map(e => event(e.listen, e.script.exec.join('\n')));
                if (!item.event.length) delete item.event;
                walk(item.item); continue;
            }
            index++; requestCount++;
            const request = item.request;
            if (typeof request.url === 'string') {
                const raw = request.url;
                const relative = raw.replace(/^\{\{baseUrl\}\}\//, '');
                const [pathname, query] = relative.split('?');
                request.url = { raw, host: ['{{baseUrl}}'], path: pathname.split('/') };
                if (query) request.url.query = [...new URLSearchParams(query)].map(([key, value]) => ({ key, value }));
            }
            const id = item.name.match(/^([A-Z][A-Z0-9-]*-\d+):\s*/)?.[1] || prefix + '-' + String(index).padStart(2, '0');
            const name = item.name.replace(/^(?:[A-Z][A-Z0-9-]*-\d+:\s*|\d{2}\s+)/, '').replace(/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\|\s*/, '');
            item.name = id + ': ' + request.method.toUpperCase() + ' | ' + name;
            request.header ??= [];
            if (!request.header.some(header => header.key.toLowerCase() === 'accept')) request.header.push({ key: 'Accept', value: request.url.path.at(-1) === 'image' ? 'image/png, image/svg+xml, application/json' : 'application/json' });
            if (request.body?.mode === 'raw' && request.body.options?.raw?.language === 'json' && !request.header.some(header => header.key.toLowerCase() === 'content-type')) request.header.push({ key: 'Content-Type', value: 'application/json' });
            const previous = item.event ?? [];
            item.event = ['prerequest', 'test'].map(listen => {
                let source = previous.filter(e => e.listen === listen).map(e => e.script.exec.join('\n')).join('\n');
                if (prefix === 'AUTH' && listen === 'test' && ['login', 'refresh'].includes(request.url.path.at(-1))) {
                    const parsed = ts.createSourceFile('session.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
                    source = parsed.statements.filter(statement => !(ts.isIfStatement(statement) && statement.expression.getText(parsed).includes('pm.response.code') && statement.getText(parsed).includes('pm.environment.'))).map(statement => statement.getFullText(parsed)).join('\n');
                }
                return event(listen, source || '// Chuẩn bị/xác thực và kiểm tra chung nằm ở cấp collection.');
            });
            for (const [, key] of JSON.stringify(item).matchAll(/\{\{(\w+)\}\}/g)) assert.ok(keys.has(key), 'Missing shared environment variable: ' + key);
        }
    }
    walk(collection.item);
    const after = JSON.stringify(collection, null, 2) + '\n';
    if (check) assert.equal(before, after, 'Postman collection is out of sync: ' + file);
    else if (before !== after) writeFileSync('postman/' + file, after);
}
console.log(JSON.stringify({ mode: check ? 'check' : 'write', collections: Object.keys(titles).length, requests: requestCount, profiles: profiles.length }));
