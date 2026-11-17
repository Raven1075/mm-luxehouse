(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  MM.route('/', { title: 'Dashboard', async render(ctx) {
    const user = MM.session.user();
    const canOrders = MM.session.can('orders:read');
    const canReports = MM.session.can('reports:read');
    const days = [7, 30, 90].includes(Number(ctx.query.days)) ? Number(ctx.query.days) : 30;
    const [summaryResult, recentResult, stockResult, overviewResult] = await Promise.all([
      canOrders ? MM.api('GET', '/api/admin/orders/summary').then(data => ({ data }), error => ({ error })) : null,
      canOrders ? MM.api('GET', '/api/admin/orders', { query: { limit: 6 } }).then(data => ({ data }), error => ({ error })) : null,
      MM.session.can('inventory:read') ? MM.api('GET', '/api/admin/inventory', { query: { stock: 'attention', sort: 'stock', limit: 6 } }).then(data => ({ data }), error => ({ error })) : null,
      canReports ? MM.api('GET', '/api/admin/reports/overview', { query: { days } }).then(data => ({ data }), error => ({ error })) : null
    ]);
    const summary = summaryResult && summaryResult.data;
    const recent = recentResult && recentResult.data;
    const stock = stockResult && stockResult.data;
    const overview = overviewResult && overviewResult.data;

    const periods = h('div', { class: 'chips' }, [7, 30, 90].map(value => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(days === value), onclick: () => MM.setQuery({ days: String(value) }) }, `${value} days`)));
    const root = h('div', null, h('div', { class: 'page-head' }, h('div', null,
      h('p', { class: 'eyebrow' }, 'Overview'), h('h1', null, 'Welcome back, ', h('em', null, user.name.split(' ')[0])),
      h('p', null, new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Africa/Nairobi' }).format(new Date()))), overview ? periods : null));

    if (!summary && !overview && !recent && !stock) {
      const error = (recentResult && recentResult.error) || (summaryResult && summaryResult.error) || (overviewResult && overviewResult.error) || (stockResult && stockResult.error);
      root.appendChild(error ? ui.errorBox(error, () => MM.render()) : h('div', { class: 'card' }, ui.empty('Your account has no dashboard widgets', 'Use the menu to open the sections you have access to.')));
      return root;
    }
    const vs = `vs previous ${days} days`;

    if (overview) {
      const c = overview.current;
      root.appendChild(h('div', { class: 'grid cols-4 mb' },
        h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Sales'), h('div', { class: 'v' }, MM.money(c.sales)), MM.charts.delta(overview.change.sales, vs)),
        h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Orders'), h('div', { class: 'v' }, c.orders), MM.charts.delta(overview.change.orders, vs)),
        h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Average order'), h('div', { class: 'v' }, MM.money(c.average)), MM.charts.delta(overview.change.average, vs)),
        h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Not yet paid'), h('div', { class: 'v' }, MM.money(overview.payments.outstanding.sales)), h('div', { class: 'delta' }, `${overview.payments.outstanding.orders} order${overview.payments.outstanding.orders === 1 ? '' : 's'} · ${MM.money(overview.payments.paid.sales)} paid`))));
      root.appendChild(h('div', { class: 'card card-pad mb' }, h('div', { class: 'actions between mb' }, h('h2', null, 'Sales'), h('a', { class: 'btn sm', href: '#/reports' }, 'Full reports')),
        c.orders ? MM.charts.bars(overview.series, overview.grouped) : ui.empty('No sales in this period', 'Orders from the storefront will show up here.')));
    }

    if (summary) {
      if (!overview) {
        root.appendChild(h('div', { class: 'grid cols-4 mb' },
          h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'New orders'), h('div', { class: 'v' }, summary.byStatus.new), h('div', { class: 's' }, 'waiting to be confirmed')),
          h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Awaiting payment'), h('div', { class: 'v' }, summary.unpaid), h('div', { class: 's' }, 'live orders not yet paid')),
          h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Orders today'), h('div', { class: 'v' }, summary.today.orders), h('div', { class: 's' }, 'excluding cancelled')),
          h('div', { class: 'card stat' }, h('div', { class: 'k' }, 'Sales today'), h('div', { class: 'v' }, MM.money(summary.today.sales)), h('div', { class: 's' }, 'excluding cancelled'))));
      }
      root.appendChild(h('div', { class: 'card card-pad mb' }, h('h2', null, 'Order pipeline'), h('div', { class: 'gap-top pipeline' },
        Object.keys(MM.STATUS).map(status => h('a', { href: `#/orders?status=${status}` }, h('b', null, summary.byStatus[status]), h('span', null, MM.STATUS[status][0]))))));
    }

    const left = [], right = [];
    if (recent) {
      const rows = recent.orders.map(order => h('tr', { class: 'click', onclick: () => MM.go(`/orders/${order._id}`) },
        h('td', { 'data-label': 'Order' }, h('span', { class: 'cell-main' }, order.orderNumber)), h('td', { 'data-label': 'Customer' }, order.customer.name),
        h('td', { 'data-label': 'Total', class: 'num' }, MM.money(order.total)), h('td', { 'data-label': 'Status' }, MM.statusBadge(order.status))));
      left.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Recent orders'), h('a', { class: 'btn sm', href: '#/orders' }, 'View all')),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['Order', 'Customer', 'Total', 'Status'].map((text, index) => h('th', { class: index === 2 ? 'num' : '' }, text)))), h('tbody', null, rows))) : ui.empty('No orders yet', 'New orders from the storefront will appear here.')));
    } else if (recentResult && recentResult.error) left.push(h('div', { class: 'card card-pad' }, h('h3', null, 'Recent orders'), h('p', { class: 'muted' }, 'Order data is temporarily unavailable.')));
    if (overview) {
      right.push(h('div', { class: 'card card-pad' }, h('h2', { class: 'mb' }, 'Best sellers'), overview.topProducts.length ? h('ul', { class: 'timeline' }, overview.topProducts.map(row => h('li', null, h('strong', null, row.name), h('small', null, `${MM.money(row.revenue)} · ${row.units} sold`)))) : h('p', { class: 'muted' }, 'No sales in this period.')));
      right.push(h('div', { class: 'card card-pad' }, h('h2', { class: 'mb' }, 'Top delivery areas'), overview.topAreas.length ? h('ul', { class: 'timeline' }, overview.topAreas.map(row => h('li', null, h('strong', null, row.name), h('small', null, `${row.orders} order${row.orders === 1 ? '' : 's'} · ${MM.money(row.sales)}`)))) : h('p', { class: 'muted' }, 'No orders in this period.')));
    }
    if (stock) {
      right.push(h('div', { class: 'card card-pad' }, h('div', { class: 'actions between mb' }, h('h2', null, 'Low stock'), h('a', { class: 'btn sm', href: '#/inventory' }, 'Manage')),
        stock.inventory.length ? h('ul', { class: 'timeline' }, stock.inventory.map(row => h('li', null, h('strong', null, row.name), h('small', null, row.stockQuantity === 0 ? 'Out of stock' : `${row.stockQuantity} left`)))) : h('p', { class: 'muted' }, 'Nothing is running low.')));
    }
    const notifications = [];
    if (summary && summary.byStatus.new) notifications.push({ level: 'warn', title: `${summary.byStatus.new} new order${summary.byStatus.new === 1 ? '' : 's'} need attention`, detail: 'Review and confirm incoming orders.', href: '#/orders?status=new' });
    if (summary && summary.unpaid) notifications.push({ level: 'warn', title: `${summary.unpaid} order${summary.unpaid === 1 ? '' : 's'} awaiting payment`, detail: 'Check payment status and follow up where needed.', href: '#/orders?paymentStatus=pending' });
    if (stock && stock.inventory.length) notifications.push({ level: 'bad', title: `${stock.inventory.length} product${stock.inventory.length === 1 ? '' : 's'} low or out of stock`, detail: 'Review inventory levels before accepting more orders.', href: '#/inventory?stock=attention' });
    if (recentResult && recentResult.error) notifications.push({ level: 'plain', title: 'Recent orders could not be loaded', detail: recentResult.error.message || 'The orders service did not respond.', href: '#/orders' });
    if (summaryResult && summaryResult.error) notifications.push({ level: 'plain', title: 'Order totals could not be refreshed', detail: summaryResult.error.message || 'The order summary service did not respond.', href: '#/orders' });
    if (stockResult && stockResult.error) notifications.push({ level: 'plain', title: 'Inventory alerts could not be refreshed', detail: stockResult.error.message || 'The inventory service did not respond.', href: '#/inventory' });
    if (overviewResult && overviewResult.error) notifications.push({ level: 'plain', title: 'Sales report is temporarily unavailable', detail: overviewResult.error.message || 'The reports service did not respond.', href: '#/reports' });
    if (notifications.length) {
      root.insertBefore(h('section', { class: 'card card-pad mb', 'aria-label': 'Notifications' }, h('div', { class: 'actions between mb' }, h('h2', null, 'Notifications'), ui.badge(String(notifications.length), 'plain')),
        h('div', { class: 'stack' }, notifications.map(item => h('a', { class: `note ${item.level === 'bad' ? 'bad' : ''}`, href: item.href }, h('strong', null, item.title), h('div', { class: 'small muted' }, item.detail))))), root.children[1] || null);
    }
    root.appendChild(h('div', { class: 'split' }, h('div', { class: 'stack' }, left), h('div', { class: 'stack' }, right)));
    return root;
  } });
})();
