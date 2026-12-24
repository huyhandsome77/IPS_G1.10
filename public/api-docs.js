(function (root) {
  'use strict';
  const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

  function resolve(spec, value, seen = new Set()) {
    if (!value?.$ref?.startsWith('#/') || seen.has(value.$ref)) return value ?? {};
    const next = new Set(seen); next.add(value.$ref);
    const target = value.$ref.slice(2).split('/').reduce((part, key) => part?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], spec);
    const metadata = { ...value }; delete metadata.$ref;
    return { ...resolve(spec, target, next), ...metadata };
  }

  function operations(spec) {
    return Object.entries(spec.paths ?? {}).flatMap(([path, item]) => Object.entries(item)
      .filter(([method]) => methods.has(method))
      .map(([method, operation]) => ({ path, method, operation, id: operation.operationId,
        tag: operation.tags?.[0] ?? 'API', summary: operation.summary ?? path, order: operation['x-order'] ?? 100 })));
  }

  function normalize(value) {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').replaceAll('Đ', 'D').toLowerCase();
  }

  function matches(operation, query) {
    const text = normalize([operation.summary, operation.method, operation.path, operation.tag].join(' '));
    return normalize(query).trim().split(/\s+/).every((word) => text.includes(word));
  }

  function groups(spec, list) {
    const tags = [...(spec.tags ?? [])];
    for (const operation of list) if (!tags.some((tag) => tag.name === operation.tag)) tags.push({ name: operation.tag });
    return tags.map((tag) => ({ ...tag, label: tag['x-displayName'] ?? tag.name,
      operations: list.filter((op) => op.tag === tag.name).sort((a, b) => a.order - b.order) }))
      .filter((tag) => tag.operations.length);
  }

  function schemaType(spec, value) {
    const schema = resolve(spec, value);
    const alternatives = schema.anyOf ?? schema.oneOf;
    if (alternatives) return [...new Set(alternatives.map((s) => schemaType(spec, s)))].join(' | ');
    if (Array.isArray(schema.type)) return schema.type.join(' | ');
    if (schema.type === 'array') return schemaType(spec, schema.items) + '[]';
    return schema.type ?? (schema.properties ? 'object' : '—');
  }

  function bodyFields(spec, value) {
    const schema = resolve(spec, value);
    const properties = { ...(schema.properties ?? {}) }; const required = new Set(schema.required ?? []);
    const conditional = new Set((schema.allOf ?? []).flatMap(part => part.then?.required ?? []));
    for (const part of schema.allOf ?? []) {
      const parent = resolve(spec, part);
      Object.assign(properties, parent.properties);
      for (const field of parent.required ?? []) required.add(field);
    }
    return Object.entries(properties).map(([name, value]) => {
      const field = resolve(spec, value);
      const leaf = resolve(spec, (field.anyOf ?? field.oneOf ?? []).find((s) => s.type !== 'null') ?? field);
      const notes = leaf['x-maximum-decimal-string']
        ? ['ID dạng chuỗi số nguyên dương (BIGINT)']
        : [field.description, leaf !== field ? leaf.description : ''].filter(Boolean);
      if (leaf.enum) notes.push('Enum: ' + leaf.enum.join(', '));
      if (leaf.format) notes.push('Format: ' + leaf.format);
      for (const key of ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'])
        if (leaf[key] !== undefined) notes.push(key + ': ' + leaf[key]);
      if (field.default !== undefined) notes.push('Mặc định: ' + JSON.stringify(field.default));
      return { name, type: schemaType(spec, field), required: required.has(name), conditional: conditional.has(name), description: [...new Set(notes.map(note => note.trim().replace(/[.\s]+$/, '')))].join('. ') };
    });
  }

  function operationOrder(a, b) {
    const read = (entry) => entry.get('operation')?.get('x-order') ?? 100;
    return read(a) - read(b);
  }

  function parameterFields(spec, parameters, location) {
    return parameters.map((p) => resolve(spec, p)).filter((p) => p.in === location).map((p) => {
      const field = bodyFields(spec, { properties: { [p.name]: p.schema }, required: p.required ? [p.name] : [] })[0];
      return { ...field, description: [...new Set([p.description, field.description].filter(Boolean).map(note => note.trim().replace(/[.\s]+$/, '')))].join('. ') };
    });
  }

  // Pure helpers are exported for docs tests, never for runtime identity/policy injection.
  if (typeof module === 'object' && module.exports && typeof window === 'undefined') {
    module.exports = { resolve, operations, groups, matches, bodyFields, parameterFields, schemaType, operationOrder };
    return;
  }

  root.addEventListener('load', function () {
    const mount = document.getElementById('swagger-ui');
    const nav = document.getElementById('docs-nav');
    const search = document.getElementById('docs-search');
    const sidebar = document.getElementById('docs-sidebar');
    const toggle = document.getElementById('docs-nav-toggle');
    const status = document.getElementById('docs-status');
    const closed = new Set();
    let spec; let list = []; let frame; let pendingOperation; let scrollObserver; let scrollTimer;

    function element(tag, text, className) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    }

    function notice(message) {
      const toast = document.getElementById('gc-toast'); toast.textContent = message; toast.className = 'show';
      setTimeout(() => { toast.className = ''; }, 2200);
    }

    function copyButton(label, content) {
      const button = element('button', label, 'docs-copy'); button.type = 'button';
      button.addEventListener('click', async (event) => {
        event.stopPropagation();
        try { await navigator.clipboard.writeText(content()); notice('Đã sao chép'); }
        catch { notice('Không thể sao chép tự động. Hãy chọn và sao chép nội dung.'); }
      });
      return button;
    }

    function active() {
      let hash;
      try { hash = decodeURIComponent(root.location.hash); } catch { return; }
      for (const link of nav.querySelectorAll('a[data-operation]')) {
        const selected = decodeURIComponent(link.getAttribute('href')) === hash;
        link.classList.toggle('active', selected);
        if (selected) { link.setAttribute('aria-current', 'page'); link.closest('details').open = true; }
        else link.removeAttribute('aria-current');
      }
    }

    function operationHash(op) {
      return '#/' + encodeURIComponent(op.tag) + '/' + encodeURIComponent(op.id);
    }

    function revealOperation(op) {
      scrollObserver?.disconnect(); scrollObserver = undefined; clearTimeout(scrollTimer);
      pendingOperation = op;
      const tagKey = ['operations-tag', op.tag];
      const operationKey = ['operations', op.tag, op.id];
      if (!root.ui.layoutSelectors.isShown(tagKey, true)) root.ui.layoutActions.show(tagKey, true);
      if (!root.ui.layoutSelectors.isShown(operationKey, false)) root.ui.layoutActions.show(operationKey, true);
      scheduleEnhance();
    }

    function navigateToHash() {
      let hash;
      try { hash = decodeURIComponent(root.location.hash); } catch { return; }
      const op = list.find((op) => decodeURIComponent(operationHash(op)) === hash);
      if (op) revealOperation(op);
      active();
    }

    function bindOperationLink(link, op) {
      link.href = operationHash(op);
      link.addEventListener('click', (event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        sidebar.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false');
        revealOperation(op);
        if (root.location.hash !== link.hash) root.history.pushState(null, '', link.hash);
        active();
      });
    }

    function renderNavigation() {
      nav.replaceChildren();
      const filtered = list.filter((op) => matches(op, search.value));
      for (const group of groups(spec, filtered)) {
        const section = element('details', undefined, 'docs-module'); section.open = search.value.trim() !== '' || !closed.has(group.name);
        const summary = element('summary', group.label); section.append(summary);
        for (const op of group.operations) {
          const link = element('a', undefined, 'gc-sidebar-link'); bindOperationLink(link, op);
          link.dataset.operation = op.id; link.title = op.method.toUpperCase() + ' ' + op.path;
          link.append(element('span', op.method.toUpperCase(), 'gc-method-pill gc-pill-' + op.method), element('span', op.summary));
          section.append(link);
        }
        section.addEventListener('toggle', () => {
          if (section.isConnected && !search.value.trim()) { if (section.open) closed.delete(group.name); else closed.add(group.name); }
        });
        nav.append(section);
      }
      if (!filtered.length) nav.append(element('p', 'Không tìm thấy endpoint phù hợp.', 'docs-empty'));
      active(); applyFilters();
    }

    function applyFilters() {
      const filtered = list.filter((op) => matches(op, search.value));
      const keys = new Set(filtered.map((op) => op.method + ' ' + op.path));
      for (const block of mount.querySelectorAll('.opblock')) {
        const method = block.querySelector('.opblock-summary-method')?.textContent.trim().toLowerCase();
        const pathNode = block.querySelector('.opblock-summary-path');
        const path = pathNode?.getAttribute('data-path') ?? pathNode?.textContent.trim();
        block.hidden = !keys.has(method + ' ' + path);
      }
      for (const section of mount.querySelectorAll('.opblock-tag-section')) {
        const name = section.querySelector('[data-tag]')?.getAttribute('data-tag');
        section.hidden = !filtered.some((op) => op.tag === name);
      }
      const message = search.value.trim() && !filtered.length ? 'Không có kết quả. Thử tên API, method hoặc path khác.' : '';
      if (status.textContent !== message) status.textContent = message;
    }

    function renderWorkflow() {
      const workflow = spec['x-workflow'];
      const panel = document.getElementById('docs-workflow');
      if (!workflow?.steps?.length) { panel.hidden = true; return; }
      for (const child of [...panel.children]) if (child.tagName !== 'SUMMARY') child.remove();
      panel.querySelector('summary').textContent = workflow.title;
      const table = element('table', undefined, 'docs-fields');
      const head = element('tr');
      for (const label of ['Bước / API', 'Đầu vào', 'Kết quả / bước tiếp theo']) head.append(element('th', label));
      const thead = element('thead'); thead.append(head); table.append(thead);
      const body = element('tbody');
      for (const step of workflow.steps) {
        const op = list.find((candidate) => candidate.id === step.operationId); if (!op) continue;
        const row = element('tr'); const api = element('td');
        const link = element('a', op.summary); bindOperationLink(link, op);
        api.append(link, element('code', op.method.toUpperCase() + ' ' + op.path));
        const input = element('td', step.input);
        if (step.example) input.append(copyButton('Copy request', () => JSON.stringify(resolve(spec, { $ref: step.example }).value, null, 2)));
        row.append(api, input, element('td', step.output)); body.append(row);
      }
      table.append(body); panel.append(table);
      if (workflow.note) panel.append(element('p', workflow.note));
    }

    function fieldsTable(fields, title, className) {
      const wrapper = element('div', undefined, 'docs-table-scroll');
      const table = element('table', undefined, 'docs-fields docs-schema-fields ' + className);
      const caption = element('caption', title); table.append(caption);
      const columns = element('colgroup');
      for (let index = 0; index < 4; index++) columns.append(element('col'));
      table.append(columns);
      const thead = element('thead'); const header = element('tr');
      for (const label of ['Field', 'Type', 'Required', 'Description']) {
        const cell = element('th', label); cell.scope = 'col'; header.append(cell);
      }
      thead.append(header); table.append(thead); const body = element('tbody');
      for (const field of fields) {
        const row = element('tr'); row.append(element('td', field.name), element('td', field.type),
          element('td', field.required ? 'Có' : field.conditional ? 'Theo điều kiện' : 'Không'), element('td', field.description)); body.append(row);
      }
      table.append(body); wrapper.append(table); return wrapper;
    }

    function enhance() {
      let scrollTarget;
      for (const block of mount.querySelectorAll('.opblock')) {
        const method = block.querySelector('.opblock-summary-method')?.textContent.trim().toLowerCase();
        const pathNode = block.querySelector('.opblock-summary-path');
        const path = pathNode?.getAttribute('data-path') ?? pathNode?.textContent.trim();
        const op = list.find((candidate) => candidate.method === method && candidate.path === path); if (!op) continue;
        const summary = block.querySelector('.opblock-summary');
        if (summary && !summary.querySelector('.docs-copy')) summary.append(copyButton('Copy endpoint', () => root.location.origin + op.path));
        if (!block.classList.contains('is-open')) continue;
        if (op === pendingOperation) scrollTarget = block;
        const request = resolve(spec, op.operation.requestBody);
        const fields = bodyFields(spec, request.content?.['application/json']?.schema);
        const requestSection = block.querySelector('.opblock-section-request-body');
        if (fields.length && requestSection && !requestSection.querySelector('.docs-body-fields'))
          requestSection.insertBefore(fieldsTable(fields, 'Request body fields', 'docs-body-fields'), requestSection.children[1] ?? null);
        const parameters = op.operation.parameters ?? [];
        const originalParameters = block.querySelector('.parameters-container');
        const editing = Boolean(block.querySelector('.try-out__btn.cancel'));
        if (parameters.length && originalParameters) {
          let tables = block.querySelector('.docs-parameter-tables');
          if (!tables) {
            tables = element('div', undefined, 'docs-parameter-tables');
            for (const location of ['path', 'query', 'header', 'cookie']) {
              const rows = parameterFields(spec, parameters, location);
              if (rows.length) tables.append(fieldsTable(rows, location[0].toUpperCase() + location.slice(1) + ' parameters', 'docs-parameter-fields'));
            }
            originalParameters.before(tables);
          }
          tables.hidden = editing; originalParameters.hidden = !editing;
        }
        if (!(op.operation.parameters?.length)) {
          const empty = block.querySelector('.parameters-container'); if (empty) empty.hidden = true;
          const title = block.querySelector('.opblock-section-header h4'); if (title?.textContent.trim() === 'Parameters') title.hidden = true;
        }
        for (const pre of block.querySelectorAll('pre.microlight')) {
          const host = pre.parentElement;
          if (!host.querySelector(':scope > .docs-copy-json')) {
            const button = copyButton('Copy JSON', () => host.querySelector('pre.microlight')?.textContent ?? '');
            button.classList.add('docs-copy-json'); host.append(button);
          }
        }
      }
      applyFilters();
      if (scrollTarget && !scrollTarget.hidden && !scrollObserver) {
        const op = pendingOperation;
        // Swagger renders response examples after opening the operation.
        // Wait for its size to settle before calculating the scroll position.
        scrollObserver = new ResizeObserver(() => {
          clearTimeout(scrollTimer);
          scrollTimer = setTimeout(() => {
            scrollObserver.disconnect(); scrollObserver = undefined;
            if (pendingOperation !== op) return;
            pendingOperation = undefined;
            scrollTarget.scrollIntoView({
              behavior: 'instant',
              block: 'start',
            });
          }, 120);
        });
        scrollObserver.observe(scrollTarget);
      }
    }

    function scheduleEnhance() {
      if (frame) return;
      frame = root.requestAnimationFrame(() => { frame = undefined; enhance(); });
    }

    toggle.addEventListener('click', () => {
      const open = sidebar.classList.toggle('is-open'); toggle.setAttribute('aria-expanded', String(open));
    });
    if (root.history && 'scrollRestoration' in root.history) root.history.scrollRestoration = 'manual';
    search.addEventListener('input', () => { if (spec) renderNavigation(); });
    root.addEventListener('hashchange', navigateToHash);
    document.getElementById('copy-base-url').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(root.location.origin); notice('Đã sao chép Base URL'); }
      catch { notice(root.location.origin); }
    });
    if (!root.SwaggerUIBundle) { status.textContent = 'Không tải được Swagger UI. Kiểm tra kết nối CDN và tải lại trang.'; return; }
    root.ui = root.SwaggerUIBundle({
      url: mount.dataset.specUrl, dom_id: '#swagger-ui', deepLinking: true, filter: false,
      presets: [root.SwaggerUIBundle.presets.apis, root.SwaggerUIStandalonePreset],
      plugins: [root.SwaggerUIBundle.plugins.DownloadUrl], layout: 'StandaloneLayout',
      docExpansion: 'list', defaultModelsExpandDepth: -1, defaultModelExpandDepth: 1,
      defaultModelRendering: 'example', persistAuthorization: false, requestSnippetsEnabled: true,
      operationsSorter: operationOrder,
      onComplete() {
        spec = root.ui.specSelectors.specJson().toJS(); list = operations(spec);
        renderNavigation(); renderWorkflow(); enhance();
        new MutationObserver(scheduleEnhance).observe(mount, { childList: true, subtree: true });
        navigateToHash();
      },
    });
  });
})(typeof window === 'undefined' ? globalThis : window);
