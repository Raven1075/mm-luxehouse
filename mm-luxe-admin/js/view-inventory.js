(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;
  const inventory = (MM.inventory = {});

  const KIND = {
    adjustment: ['Adjustment', ''], set: ['Set to a count', ''], tracking_started: ['Tracking started', 'info'], tracking_stopped: ['Tracking stopped', 'plain'],
    order_placed: ['Order placed', 'new'], order_cancelled: ['Order cancelled', 'ok']
  };
  const REASONS = ['Stocktake', 'Supplier delivery', 'Damaged or faulty', 'Returned by customer', 'Lost or missing', 'Given as a sample'];

  const stockCell = (quantity, threshold = 5) => quantity === null || quantity === undefined ? h('span', { class: 'muted' }, 'Not tracked')
    : quantity === 0 ? ui.badge('Out of stock', 'bad') : quantity <= threshold ? ui.badge(`${quantity} left`, 'warn') : h('span', { class: 'mono' }, String(quantity));

  /* One dialog for every stock change. Every change needs a reason and is recorded in the history. */
  inventory.updateStock = function updateStock(product, onDone) {
    const tracked = product.stockQuantity !== null && product.stockQuantity !== undefined;
    const modes = tracked ? [['adjust', 'Add or remove units'], ['set', 'Set an exact count'], ['stop', 'Stop tracking stock']] : [['set', 'Start tracking with a count']];
    const mode = h('select', { 'aria-label': 'What do you want to do?', value: modes[0][0] }, modes.map(([value, label]) => h('option', { value }, label)));
    const direction = h('select', { 'aria-label': 'Add or remove', value: 'add' }, [h('option', { value: 'add' }, 'Add units'), h('option', { value: 'remove' }, 'Remove units')]);
    const amount = h('input', { type: 'number', min: '0', step: '1', inputmode: 'numeric', value: '' });
    const reason = h('input', { type: 'text', maxlength: '240', list: 'reason-list', placeholder: 'Why is this changing?' });
    const preview = h('p', { class: 'muted small' });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const amountField = ui.field({ label: 'Quantity', control: amount });
    const dirField = ui.field({ label: 'Change', control: direction });
    const sync = () => {
      dirField.hidden = mode.value !== 'adjust';
      amountField.hidden = mode.value === 'stop';
      amountField.querySelector('label').textContent = mode.value === 'set' ? 'New stock count' : 'Units';
      const value = Number(amount.value);
      if (mode.value === 'stop') preview.textContent = 'Customers will be able to order this product without a stock limit.';
      else if (!amount.value || !Number.isInteger(value) || value < 0) preview.textContent = tracked ? `Current stock: ${product.stockQuantity}` : 'Not tracked yet.';
      else if (mode.value === 'set') preview.textContent = tracked ? `${product.stockQuantity} → ${value}` : `Will start tracking at ${value}.`;
      else { const next = product.stockQuantity + (direction.value === 'add' ? value : -value); preview.textContent = next < 0 ? 'That would make stock negative.' : `${product.stockQuantity} → ${next}`; }
    };
    [mode, direction, amount].forEach(el => el.addEventListener('input', sync)); sync();

    const content = h('div', null, error, h('p', { class: 'muted' }, `${product.name} · ${tracked ? `${product.stockQuantity} in stock` : 'stock not tracked'}`),
      ui.field({ label: 'Action', control: mode }), dirField, amountField, preview,
      h('div', { class: 'field mt' }, h('label', { for: 'why' }, 'Reason'), (reason.id = 'why', reason), h('span', { class: 'hint' }, 'Kept in the stock history with your name.')),
      h('datalist', { id: 'reason-list' }, REASONS.map(text => h('option', { value: text }))));

    ui.modal({ title: 'Update stock', content, actions: [
      { label: 'Cancel', onClick: close => close() },
      { label: 'Save', kind: 'primary', onClick: async close => {
        error.hidden = true;
        const value = Number(amount.value);
        try {
          if (mode.value === 'adjust') {
            if (!amount.value || !Number.isInteger(value) || value < 1) throw new Error('Enter a whole number of units.');
            await MM.api('POST', `/api/admin/inventory/${product._id}/adjustments`, { body: { adjustment: direction.value === 'add' ? value : -value, reason: reason.value } });
          } else if (mode.value === 'set') {
            if (!amount.value || !Number.isInteger(value) || value < 0) throw new Error('Enter a whole number, zero or more.');
            await MM.api('PUT', `/api/admin/inventory/${product._id}`, { body: { stockQuantity: value, reason: reason.value, expectedQuantity: tracked ? product.stockQuantity : null } });
          } else {
            await MM.api('PUT', `/api/admin/inventory/${product._id}`, { body: { stockQuantity: null, reason: reason.value, expectedQuantity: product.stockQuantity } });
          }
          close(); ui.toast('Stock updated.'); onDone();
        } catch (err) { ui.showError(err, error); if (err.status === 409) onDone(); return true; }
      } }] });
  };

  /* ---------- stock list ---------- */
  MM.route('/inventory', { title: 'Inventory', permission: 'inventory:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const [summary, data] = await Promise.all([
      MM.api('GET', '/api/admin/inventory/summary'),
      MM.api('GET', '/api/admin/inventory', { query: { page, limit: 20, q: q.q, stock: q.stock, sort: q.sort } })
    ]);
    const canManage = MM.session.can('inventory:manage');
    const search = h('input', { type: 'search', placeholder: 'Search products', value: q.q || '', 'aria-label': 'Search products', oninput: MM.debounce(() => MM.setQuery({ q: search.value.trim(), page: '' }), 350) });
    const select = (name, options, label) => h('select', { 'aria-label': label, value: q[name] || '', onchange: event => MM.setQuery({ [name]: event.target.value, page: '' }) }, options.map(([value, text]) => h('option', { value }, text)));
    const stat = (label, value, note, link) => h(link ? 'a' : 'div', { class: 'card stat', href: link, role: link ? 'link' : null }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), h('div', { class: 's' }, note));
    const filtered = q.q || q.stock;

    const rows = data.inventory.map(row => h('tr', null,
      h('td', { class: 'nolabel' }, h('div', { class: 'actions' }, h('img', { class: 'thumb', src: row.image, alt: '', loading: 'lazy' }), h('div', null, h('a', { class: 'cell-main', href: `#/products/${row._id}` }, row.name), h('div', { class: 'small muted' }, `${row.sku || 'Code pending'} · ${row.category}`)))),
      h('td', { 'data-label': 'Stock' }, stockCell(row.stockQuantity, data.lowStockThreshold)),
      h('td', { 'data-label': 'Value', class: 'num nowrap' }, row.stockQuantity ? MM.money(row.stockQuantity * row.price) : '—'),
      h('td', { 'data-label': 'Status' }, row.available ? ui.badge('Available', 'ok') : ui.badge('Unavailable', 'warn')),
      h('td', { class: 'nolabel' }, h('div', { class: 'actions' },
        canManage ? h('button', { class: 'btn sm', type: 'button', onclick: () => inventory.updateStock(row, () => MM.render()) }, row.stockQuantity === null ? 'Start tracking' : 'Update') : null,
        h('a', { class: 'btn sm ghost', href: `#/inventory/history?productId=${row._id}` }, 'History')))));

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Sales'), h('h1', null, 'Inventory'), h('p', null, 'Tracked products stop selling when they run out. Products that are not tracked can always be ordered.')),
        h('a', { class: 'btn', href: '#/inventory/history' }, 'Stock history')),
      h('div', { class: 'grid cols-4 mb' },
        stat('Tracked products', `${summary.tracked}`, `${summary.untracked} not tracked`),
        stat('Low stock', `${summary.low}`, `${summary.lowStockThreshold} or fewer left`, '#/inventory?stock=low'),
        stat('Out of stock', `${summary.out}`, 'cannot be ordered', '#/inventory?stock=out'),
        stat('Stock value', MM.money(summary.value), `${summary.units} units at selling price`)),
      h('div', { class: 'toolbar' }, h('div', { class: 'search' }, MM.icon('search'), search),
        select('stock', [['', 'All products'], ['attention', 'Needs attention'], ['low', 'Low stock'], ['out', 'Out of stock'], ['tracked', 'Tracked'], ['untracked', 'Not tracked']], 'Stock filter'),
        select('sort', [['', 'Name'], ['stock', 'Lowest stock first']], 'Sort'),
        filtered ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.go('/inventory') }, 'Clear filters') : null),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' },
        h('thead', null, h('tr', null, ['Product', 'Stock', 'Value', 'Status', ''].map((label, index) => h('th', { class: index === 2 ? 'num' : '' }, label)))), h('tbody', null, rows)))
        : ui.empty(filtered ? 'No products match these filters' : 'No products yet', filtered ? 'Try clearing a filter.' : 'Add products first, then track their stock here.'),
        ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
  } });

  /* ---------- stock history ---------- */
  MM.route('/inventory/history', { title: 'Stock history', permission: 'inventory:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const data = await MM.api('GET', '/api/admin/inventory/adjustments', { query: { page, limit: 25, kind: q.kind, productId: q.productId } });
    const kind = h('select', { 'aria-label': 'Type of change', value: q.kind || '', onchange: () => MM.setQuery({ kind: kind.value, page: '' }) }, [h('option', { value: '' }, 'All changes'), ...Object.entries(KIND).map(([value, [label]]) => h('option', { value }, label))]);
    const change = entry => entry.kind === 'tracking_started' ? h('span', null, `start at ${entry.nextQuantity}`) : entry.kind === 'tracking_stopped' ? h('span', { class: 'muted' }, 'no longer tracked')
      : h('span', { class: `mono ${entry.adjustment < 0 ? '' : ''}` }, `${entry.adjustment > 0 ? '+' : ''}${entry.adjustment}`, h('span', { class: 'muted' }, `  (${entry.previousQuantity} → ${entry.nextQuantity})`));
    const rows = data.adjustments.map(entry => h('tr', null,
      h('td', { 'data-label': 'When', class: 'nowrap' }, MM.when(entry.createdAt)),
      h('td', { 'data-label': 'Product' }, h('span', { class: 'cell-main' }, entry.productName)),
      h('td', { 'data-label': 'Type' }, ui.badge(KIND[entry.kind] ? KIND[entry.kind][0] : entry.kind, KIND[entry.kind] ? KIND[entry.kind][1] : '')),
      h('td', { 'data-label': 'Change', class: 'nowrap' }, change(entry)),
      h('td', { 'data-label': 'Reason' }, entry.reason),
      h('td', { 'data-label': 'By' }, entry.actorName)));
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, h('a', { href: '#/inventory' }, 'Inventory')), h('h1', null, 'Stock history'), h('p', null, q.productId ? 'Changes for one product.' : 'Every change to tracked stock, including sales and cancellations.'))),
      h('div', { class: 'toolbar' }, kind, q.productId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.setQuery({ productId: '', page: '' }) }, 'Show all products') : null),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['When', 'Product', 'Type', 'Change', 'Reason', 'By'].map(label => h('th', null, label)))), h('tbody', null, rows))) : ui.empty('Nothing recorded yet', 'Stock changes will appear here.'),
        ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
  } });
})();
