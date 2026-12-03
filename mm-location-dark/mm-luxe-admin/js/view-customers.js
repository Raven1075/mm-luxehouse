(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  /* ---------- list ---------- */
  MM.route('/customers', { title: 'Customers', permission: 'customers:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const [summaryResult, dataResult] = await Promise.all([
      MM.api('GET', '/api/admin/customers/summary').then(data => ({ data }), error => ({ error })),
      MM.api('GET', '/api/admin/customers', { query: { page, limit: 20, query: q.query, sort: q.sort, repeat: q.repeat } }).then(data => ({ data }), error => ({ error }))
    ]);
    if (!dataResult.data) throw dataResult.error;
    const summary = summaryResult.data || { total: dataResult.data.pagination.total, repeat: 0, newThisMonth: 0, spend: 0 };
    const data = dataResult.data;
    const search = h('input', { type: 'search', placeholder: 'Search name, phone or email', value: q.query || '', 'aria-label': 'Search customers', oninput: MM.debounce(() => MM.setQuery({ query: search.value.trim(), page: '' }), 350) });
    const sort = h('select', { 'aria-label': 'Sort', value: q.sort || '', onchange: () => MM.setQuery({ sort: sort.value, page: '' }) }, [['', 'Most recent order'], ['spend', 'Highest spend'], ['orders', 'Most orders'], ['newest', 'Newest customers'], ['name', 'Name']].map(([value, text]) => h('option', { value }, text)));
    const repeat = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(q.repeat === 'true'), onclick: () => MM.setQuery({ repeat: q.repeat === 'true' ? '' : 'true', page: '' }) }, 'Repeat customers');
    const stat = (label, value, note) => h('div', { class: 'card stat' }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), h('div', { class: 's' }, note));
    const filtered = q.query || q.repeat;
    const rows = data.customers.map(customer => h('tr', { class: 'click', tabindex: '0', onclick: () => MM.go(`/customers/${customer._id}`), onkeydown: event => { if (event.key === 'Enter') MM.go(`/customers/${customer._id}`); } },
      h('td', { 'data-label': 'Customer' }, h('span', { class: 'cell-main' }, customer.name), customer.notes ? [' ', ui.badge('Note', 'plain')] : null, h('div', { class: 'small muted' }, customer.email || 'No email')),
      h('td', { 'data-label': 'Phone', class: 'nowrap' }, customer.phone),
      h('td', { 'data-label': 'Orders', class: 'num' }, customer.orderCount),
      h('td', { 'data-label': 'Spend', class: 'num nowrap' }, MM.money(customer.orderTotal)),
      h('td', { 'data-label': 'Last order', class: 'nowrap' }, customer.lastOrderAt ? MM.when(customer.lastOrderAt) : '—')));
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Sales'), h('h1', null, 'Customers'), h('p', null, 'Customers are created automatically when they place an order.'))),
      h('div', { class: 'grid cols-4 mb' }, stat('Customers', summary.total, 'all time'), stat('Repeat customers', summary.repeat, 'two or more orders'), stat('New this month', summary.newThisMonth, 'first order this month'), stat('Total spend', MM.money(summary.spend), 'excluding cancelled orders')),
      h('div', { class: 'toolbar' }, h('div', { class: 'search' }, MM.icon('search'), search), sort, repeat, filtered ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.go('/customers') }, 'Clear filters') : null),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['Customer', 'Phone', 'Orders', 'Spend', 'Last order'].map((label, index) => h('th', { class: index === 2 || index === 3 ? 'num' : '' }, label)))), h('tbody', null, rows)))
        : ui.empty(filtered ? 'No customers match' : 'No customers yet', filtered ? 'Try clearing a filter.' : 'They will appear here after their first order.'),
        ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
  } });

  /* ---------- detail ---------- */
  function editModal(customer, onDone) {
    const name = h('input', { type: 'text', value: customer.name, maxlength: '100' });
    const email = h('input', { type: 'email', value: customer.email || '', maxlength: '254' });
    const notes = h('textarea', { maxlength: '1000', placeholder: 'Internal note (never shown to the customer)' }, customer.notes || '');
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    ui.modal({ title: 'Edit customer', content: h('div', null, error, ui.field({ label: 'Name', control: name }), ui.field({ label: 'Email', control: email }),
      ui.field({ label: 'Phone', control: h('input', { type: 'text', value: customer.phone, disabled: true }), hint: 'The phone number identifies the customer and cannot be changed.' }),
      ui.field({ label: 'Internal notes', control: notes })),
    actions: [{ label: 'Cancel', onClick: close => close() }, { label: 'Save', kind: 'primary', onClick: async close => {
      error.hidden = true;
      try { await MM.api('PATCH', `/api/admin/customers/${customer._id}`, { body: { name: name.value, email: email.value, notes: notes.value } }); close(); ui.toast('Customer updated.'); onDone(); }
      catch (err) { ui.showError(err, error); return true; }
    } }] });
  }

  MM.route('/customers/:id', { title: 'Customer', permission: 'customers:read', async render(ctx) {
    const { customer, orders, stats } = await MM.api('GET', `/api/admin/customers/${ctx.params.id}`);
    const canEdit = MM.session.can('customers:manage');
    const canOrders = MM.session.can('orders:read');
    const digits = customer.phone.replace(/\D/g, '');
    const stat = (label, value, note) => h('div', { class: 'card stat' }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), h('div', { class: 's' }, note));

    const rows = orders.map(order => h('tr', { class: canOrders ? 'click' : '', onclick: canOrders ? () => MM.go(`/orders/${order._id}`) : null },
      h('td', { 'data-label': 'Order' }, h('span', { class: 'cell-main' }, order.orderNumber)),
      h('td', { 'data-label': 'Placed', class: 'nowrap' }, MM.when(order.createdAt)),
      h('td', { 'data-label': 'Items' }, order.items.reduce((sum, item) => sum + item.qty, 0)),
      h('td', { 'data-label': 'Total', class: 'num nowrap' }, MM.money(order.total)),
      h('td', { 'data-label': 'Status' }, MM.statusBadge(order.status))));

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, h('a', { href: '#/customers' }, 'Customers')), h('h1', null, customer.name), h('p', null, `Customer since ${MM.when(customer.createdAt)}`)),
        canEdit ? h('button', { class: 'btn', type: 'button', onclick: () => editModal(customer, () => MM.render()) }, MM.icon('edit'), 'Edit') : null),
      h('div', { class: 'grid cols-4 mb' }, stat('Orders', stats.orders, stats.cancelled ? `${stats.cancelled} cancelled` : 'none cancelled'), stat('Total spend', MM.money(stats.spend), 'excluding cancelled'), stat('Average order', MM.money(stats.average), 'per order'), stat('Last order', stats.lastOrderAt ? MM.day(stats.lastOrderAt) : '—', stats.firstOrderAt ? `first: ${MM.day(stats.firstOrderAt)}` : 'no orders yet')),
      h('div', { class: 'split' },
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Orders')),
          rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['Order', 'Placed', 'Items', 'Total', 'Status'].map((label, index) => h('th', { class: index === 3 ? 'num' : '' }, label)))), h('tbody', null, rows))) : ui.empty('No orders', '')),
        h('div', { class: 'stack' },
          h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Contact'), h('dl', { class: 'kv' },
            h('dt', null, 'Phone'), h('dd', null, h('a', { href: `tel:${customer.phone}` }, customer.phone), digits ? [' · ', h('a', { href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp')] : null),
            h('dt', null, 'Email'), h('dd', null, customer.email ? h('a', { href: `mailto:${customer.email}` }, customer.email) : '—'))),
          h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Internal notes'), customer.notes ? h('div', { class: 'note' }, customer.notes) : h('p', { class: 'muted' }, 'No notes yet.')))));
  } });
})();
