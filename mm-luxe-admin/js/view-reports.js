(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;
  const charts = (MM.charts = {});

  const labelFmt = { day: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), month: new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) };
  const label = (key, group) => (group === 'month' ? labelFmt.month : labelFmt.day).format(new Date(`${key}T12:00:00Z`));
  const compact = value => (value >= 1000000 ? `${(value / 1000000).toFixed(1)}M` : value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(value));

  // Bars for sales over time: a tooltip per bar, the highest value on the axis, and a few date labels.
  charts.bars = function bars(series, group) {
    const max = Math.max(1, ...series.map(row => row.sales));
    const holder = h('div', { class: 'chart', role: 'img', 'aria-label': `Sales per ${group}, highest ${MM.money(max)}` },
      h('span', { class: 'y' }, `KSh ${compact(max)}`),
      h('div', { class: 'bars' }, series.map(row => h('div', { class: 'bar', title: `${label(row.date, group)}${group === 'week' ? ' (week)' : ''}: ${MM.money(row.sales)} from ${row.orders} order${row.orders === 1 ? '' : 's'}` }, h('i', { dataset: { h: String(Math.round((row.sales / max) * 100)) } })))),
      h('div', { class: 'x' }, [series[0], series[Math.floor((series.length - 1) / 2)], series[series.length - 1]].filter(Boolean).map(row => h('span', null, label(row.date, group)))));
    setTimeout(() => holder.querySelectorAll('.bar i').forEach(bar => { bar.style.height = `${bar.dataset.h}%`; }), 0);
    return holder;
  };

  charts.delta = function delta(percent, previousLabel) {
    if (percent === null || percent === undefined) return h('div', { class: 'delta' }, 'no earlier data to compare');
    return h('div', { class: `delta ${percent > 0 ? 'up' : percent < 0 ? 'down' : ''}` }, `${percent > 0 ? '▲' : percent < 0 ? '▼' : '–'} ${Math.abs(percent)}% ${previousLabel || 'vs previous period'}`);
  };

  const stat = (labelText, value, note) => h('div', { class: 'card stat' }, h('div', { class: 'k' }, labelText), h('div', { class: 'v' }, value), note);
  const table = (heads, rows, numeric = []) => h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, heads.map((text, index) => h('th', { class: numeric.includes(index) ? 'num' : '' }, text)))), h('tbody', null, rows)));
  const cell = (labelText, content, numeric) => h('td', { 'data-label': labelText, class: numeric ? 'num nowrap' : '' }, content);

  /* ---------- date presets ---------- */
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const shift = (day, count) => new Date(new Date(`${day}T12:00:00Z`).getTime() + count * 86400000).toISOString().slice(0, 10);
  const PRESETS = [
    ['today', 'Today', () => [today(), today()]], ['7', 'Last 7 days', () => [shift(today(), -6), today()]], ['30', 'Last 30 days', () => [shift(today(), -29), today()]],
    ['month', 'This month', () => [`${today().slice(0, 7)}-01`, today()]], ['90', 'Last 90 days', () => [shift(today(), -89), today()]],
    ['lastmonth', 'Last month', () => { const first = `${today().slice(0, 7)}-01`; const end = shift(first, -1); return [`${end.slice(0, 7)}-01`, end]; }]
  ];
  const rangeOf = q => { const preset = PRESETS.find(item => item[0] === (q.range || '30')); if (q.from && q.to) return [q.from, q.to, 'custom']; const [from, to] = (preset || PRESETS[2])[2](); return [from, to, preset ? preset[0] : '30']; };

  const EXPORTS = [['orders', 'Orders', 'orders:read'], ['order-items', 'Order items', 'orders:read'], ['customers', 'Customers', 'customers:read'], ['inventory', 'Inventory now', 'inventory:read'], ['stock-history', 'Stock history', 'inventory:read']];

  MM.route('/reports', { title: 'Reports', permission: 'reports:read', async render(ctx) {
    const q = ctx.query;
    const [from, to, active] = rangeOf(q);
    const tabs = [['sales', 'Sales'], ['products', 'Products'], ...(MM.session.can('customers:read') ? [['customers', 'Customers']] : []), ['delivery', 'Delivery']];
    const tab = tabs.some(item => item[0] === q.tab) ? q.tab : 'sales';
    const group = ['day', 'week', 'month'].includes(q.group) ? q.group : 'day';
    const params = { from, to };

    const host = h('div');
    const exportBox = h('div', { class: 'card card-pad mb' }, h('div', { class: 'actions between' }, h('div', null, h('strong', null, 'Export to CSV'), h('div', { class: 'small muted' }, 'Opens in Excel or Google Sheets. Orders, order items and stock history use the dates above; customers and inventory are as they are today.')),
      h('div', { class: 'actions' }, EXPORTS.filter(item => MM.session.can(item[2])).map(([type, text]) => h('button', { class: 'btn sm', type: 'button', onclick: async event => {
        const btn = event.currentTarget; btn.disabled = true;
        try { const done = await MM.download(`/api/admin/reports/export/${type}`, params); ui.toast(`Downloaded ${done.filename}`); } catch (err) { ui.toast(err.message, 'bad'); }
        btn.disabled = false;
      } }, MM.icon('download'), text)))));

    const presetRow = h('div', { class: 'chips' }, PRESETS.map(([key, text]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(active === key), onclick: () => MM.setQuery({ range: key, from: '', to: '' }) }, text)));
    const fromInput = h('input', { type: 'date', value: from, 'aria-label': 'From date', max: today() });
    const toInput = h('input', { type: 'date', value: to, 'aria-label': 'To date', max: today() });
    const applyCustom = () => { if (fromInput.value && toInput.value) MM.setQuery({ from: fromInput.value, to: toInput.value, range: 'custom' }); };
    fromInput.addEventListener('change', applyCustom); toInput.addEventListener('change', applyCustom);

    const body = h('div');
    const tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([key, text]) => h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(tab === key), onclick: () => MM.setQuery({ tab: key }) }, text)));

    host.append(
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Sales'), h('h1', null, 'Reports'), h('p', null, `${MM.day(`${from}T12:00:00+03:00`)} to ${MM.day(`${to}T12:00:00+03:00`)} · Nairobi time · cancelled orders are not counted as sales`))),
      h('div', { class: 'toolbar' }, presetRow, h('span', { class: 'muted small' }, 'or'), fromInput, toInput),
      tabBar, body);

    try {
      if (tab === 'sales') {
        const data = await MM.api('GET', '/api/admin/reports/sales', { query: { ...params, group } });
        const t = data.totals;
        const groupSel = h('select', { 'aria-label': 'Group by', value: group, onchange: () => MM.setQuery({ group: groupSel.value }) }, [['day', 'By day'], ['week', 'By week'], ['month', 'By month']].map(([value, text]) => h('option', { value }, text)));
        const periodRows = [...data.series].reverse().map(row => h('tr', null, cell('Period', `${label(row.date, group)}${group === 'week' ? ' (week)' : ''}`), cell('Orders', row.orders, true), cell('Items', row.items, true), cell('Product sales', MM.money(row.sales), true), cell('Delivery fees', MM.money(row.deliveryFees), true)));
        const status = Object.entries(data.byStatus).map(([key, row]) => h('tr', null, cell('Status', MM.statusBadge(key)), cell('Orders', row.orders, true), cell('Value', MM.money(row.value), true)));
        const pay = data.byPayment.map(row => h('tr', null, cell('Method', row.method === 'mpesa' ? 'M-Pesa' : 'Pay on delivery'), cell('Payment', MM.paymentBadge(row.status)), cell('Orders', row.orders, true), cell('Sales', MM.money(row.sales), true)));
        body.append(exportBox,
          h('div', { class: 'grid cols-4 mb' }, stat('Product sales', MM.money(t.sales), h('div', { class: 'delta' }, 'Excludes delivery / parcel fees')), stat('Orders', t.orders, h('div', { class: 'delta' }, `${t.items} items sold`)), stat('Average order', MM.money(t.average), null), stat('Delivery fees', MM.money(t.deliveryFees), h('div', { class: 'delta' }, 'charged on these orders'))),
          h('div', { class: 'card card-pad mb' }, h('div', { class: 'actions between mb' }, h('h2', null, 'Sales over time'), groupSel), t.orders ? charts.bars(data.series, group) : ui.empty('No sales in this period', 'Try a longer date range.')),
          h('div', { class: 'grid cols-2 mb' }, h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Orders by status')), status.length ? table(['Status', 'Orders', 'Value'], status, [1, 2]) : ui.empty('No orders', '')), h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Payments')), pay.length ? table(['Method', 'Payment', 'Orders', 'Sales'], pay, [2, 3]) : ui.empty('No orders', ''))),
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'By period')), table(['Period', 'Orders', 'Items', 'Sales', 'Delivery fees'], periodRows, [1, 2, 3, 4])));
      } else if (tab === 'products') {
        const data = await MM.api('GET', '/api/admin/reports/products', { query: params });
        const max = Math.max(1, ...data.products.map(row => row.revenue));
        const rows = data.products.map((row, index) => h('tr', null, cell('Rank', index + 1), h('td', { class: 'nolabel' }, h('span', { class: 'cell-main' }, row.name), h('div', { class: 'small muted' }, row.category || '')), cell('Units', row.units, true), cell('Orders', row.orders, true), cell('Revenue', MM.money(row.revenue), true), cell('Cost', MM.money(row.cost), true), cell('Gross profit', MM.money(row.profit), true), h('td', { class: 'nolabel' }, h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { dataset: { w: String(Math.round((row.revenue / max) * 100)) } })))));
        body.append(exportBox, h('div', { class: 'grid cols-4 mb' }, stat('Product sales', MM.money(data.totals.revenue), null), stat('Cost of goods', MM.money(data.totals.cost), h('div', { class: 'delta' }, `${data.totals.costRecordedUnits} units have cost recorded`)), stat('Gross profit', MM.money(data.totals.profit), h('div', { class: 'delta' }, 'Product sales minus product cost')), stat('Units sold', data.totals.units, null), stat('Products sold', data.products.length, null)),
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Best sellers')), rows.length ? table(['#', 'Product', 'Units', 'Orders', 'Revenue', 'Cost', 'Gross profit', ''], rows, [2, 3, 4, 5, 6]) : ui.empty('No sales in this period', '')));
        setTimeout(() => body.querySelectorAll('.meter i').forEach(bar => { bar.style.width = `${bar.dataset.w}%`; }), 0);
      } else if (tab === 'customers') {
        const data = await MM.api('GET', '/api/admin/reports/customers', { query: params });
        const t = data.totals;
        const rows = data.top.map(row => h('tr', { class: row.customerId ? 'click' : '', onclick: row.customerId ? () => MM.go(`/customers/${row.customerId}`) : null }, h('td', { class: 'nolabel' }, h('span', { class: 'cell-main' }, row.name), row.isNew ? [' ', ui.badge('New', 'new')] : null, !row.linked ? [' ', ui.badge('Unlinked', 'plain')] : null, h('div', { class: 'small muted' }, row.phone)), cell('Orders', row.orders, true), cell('Spend', MM.money(row.spend), true), cell('Last order', MM.when(row.lastOrderAt))));
        body.append(exportBox, h('div', { class: 'grid cols-4 mb' }, stat('Customers who ordered', t.customers, null), stat('New customers', t.newCustomers, h('div', { class: 'delta' }, 'first ever order in this period')), stat('Returning customers', t.returningCustomers, h('div', { class: 'delta' }, `${t.repeatBuyers} bought more than once`)), stat('Spend', MM.money(t.spend), null)),
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Top customers')), rows.length ? table(['Customer', 'Orders', 'Spend', 'Last order'], rows, [1, 2]) : ui.empty('No customers ordered in this period', '')));
      } else {
        const data = await MM.api('GET', '/api/admin/reports/delivery', { query: params });
        const t = data.totals;
        const methodName = { nairobi_direct: 'Nairobi direct', parcel: 'Parcel / courier', manual_review: 'Manual review', unknown: 'Unknown' };
        const bucketRows = (list, nameOf) => list.map(row => h('tr', null, cell('Group', nameOf(row.key)), cell('Orders', row.orders, true), cell('Product sales', MM.money(row.sales), true), cell('Delivery fees', MM.money(row.fees), true)));
        const areaRows = data.areas.map(row => h('tr', null, cell('Area', h('span', { class: 'cell-main' }, row.name)), cell('Zone', row.zone || '—'), cell('Orders', row.orders, true), cell('Product sales', MM.money(row.sales), true), cell('Delivery fees', row.feesPending ? `${MM.money(row.fees)} + TBC` : MM.money(row.fees), true)));
        body.append(h('div', { class: 'grid cols-4 mb' }, stat('Delivered orders value', MM.money(t.sales), null), stat('Orders', t.orders, null), stat('Delivery fees', MM.money(t.fees), null), stat('Fees to confirm', t.feesPending, h('div', { class: 'delta' }, 'orders with no fee yet'))),
          h('div', { class: 'grid cols-2 mb' }, h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'By delivery type')), t.orders ? table(['Type', 'Orders', 'Sales', 'Fees'], bucketRows(data.byMethod, key => methodName[key] || key), [1, 2, 3]) : ui.empty('No orders', '')), h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'By zone')), t.orders ? table(['Zone', 'Orders', 'Sales', 'Fees'], bucketRows(data.byZone, key => key.charAt(0).toUpperCase() + key.slice(1)), [1, 2, 3]) : ui.empty('No orders', ''))),
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Top areas')), areaRows.length ? table(['Area', 'Zone', 'Orders', 'Sales', 'Delivery fees'], areaRows, [2, 3, 4]) : ui.empty('No orders in this period', '')));
      }
    } catch (error) { body.replaceChildren(ui.errorBox(error, () => MM.render())); }
    return host;
  } });
})();
