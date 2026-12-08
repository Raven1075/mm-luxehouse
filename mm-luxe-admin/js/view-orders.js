(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  /* ---------- list ---------- */
  MM.route('/orders', { title: 'Orders', permission: 'orders:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const [summaryResult, dataResult] = await Promise.all([
      MM.api('GET', '/api/admin/orders/summary').then(data => ({ data }), error => ({ error })),
      MM.api('GET', '/api/admin/orders', { query: { page, limit: 20, status: q.status, paymentStatus: q.paymentStatus, query: q.query, from: q.from, to: q.to, sort: q.sort } }).then(data => ({ data }), error => ({ error }))
    ]);
    if (!dataResult.data) throw dataResult.error;
    const summary = summaryResult.data || { byStatus: {}, total: dataResult.data.pagination.total };
    const data = dataResult.data;
    const total = summaryResult.data ? summary.total : data.pagination.total;
    const snapshot = payload => JSON.stringify((payload.orders || []).map(order => [order._id, order.updatedAt, order.status, order.payment && order.payment.status]));
    let latestSnapshot = snapshot(data);
    let checkingUpdates = false;
    const checkForNewOrders = async () => {
      if (checkingUpdates || document.visibilityState === 'hidden') return;
      checkingUpdates = true;
      try {
        const updated = await MM.api('GET', '/api/admin/orders', { query: { page, limit: 20, status: q.status, paymentStatus: q.paymentStatus, query: q.query, from: q.from, to: q.to, sort: q.sort } });
        const nextSnapshot = snapshot(updated);
        if (nextSnapshot !== latestSnapshot) {
          latestSnapshot = nextSnapshot;
          MM.render();
        }
      } catch { /* Keep the current order list visible during a brief connection issue. */ }
      finally { checkingUpdates = false; }
    };
    const poll = window.setInterval(checkForNewOrders, 20000);
    const onVisible = () => { if (document.visibilityState === 'visible') checkForNewOrders(); };
    document.addEventListener('visibilitychange', onVisible);
    ctx.onCleanup(() => { window.clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); });

    const search = h('input', { type: 'search', placeholder: 'Search order, name, phone or email', value: q.query || '', 'aria-label': 'Search orders', oninput: MM.debounce(() => MM.setQuery({ query: search.value.trim(), page: '' }), 350) });
    const select = (name, options, label) => h('select', { 'aria-label': label, value: q[name] || '', onchange: event => MM.setQuery({ [name]: event.target.value, page: '' }) }, options.map(([value, text]) => h('option', { value }, text)));
    const date = (name, label) => h('input', { type: 'date', 'aria-label': label, value: q[name] || '', onchange: event => MM.setQuery({ [name]: event.target.value, page: '' }) });
    const chip = (value, label, count) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String((q.status || '') === value), onclick: () => MM.setQuery({ status: value, page: '' }) }, label, h('b', null, count));

    const filtered = q.status || q.paymentStatus || q.query || q.from || q.to;
    const table = data.orders.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' },
      h('thead', null, h('tr', null, ['Order', 'Placed', 'Customer', 'Items', 'Total', 'Payment', 'Status'].map((label, index) => h('th', { class: index === 4 ? 'num' : '' }, label)))),
      h('tbody', null, data.orders.map(order => h('tr', { class: 'click', tabindex: '0', onclick: () => MM.go(`/orders/${order._id}`), onkeydown: event => { if (event.key === 'Enter') MM.go(`/orders/${order._id}`); } },
        h('td', { 'data-label': 'Order' }, h('span', { class: 'cell-main' }, order.orderNumber)),
        h('td', { 'data-label': 'Placed', class: 'nowrap' }, MM.when(order.createdAt)),
        h('td', { 'data-label': 'Customer' }, h('div', null, h('div', null, order.customer.name), h('div', { class: 'small muted' }, order.customer.phone))),
        h('td', { 'data-label': 'Items' }, order.items.reduce((sum, item) => sum + item.qty, 0)),
        h('td', { 'data-label': 'Total', class: 'num nowrap' }, MM.money(order.total), order.delivery && order.delivery.feePending ? h('div', { class: 'small muted' }, '+ delivery TBC') : null),
        h('td', { 'data-label': 'Payment' }, MM.paymentBadge(order.payment.status)),
        h('td', { 'data-label': 'Status' }, MM.statusBadge(order.status)))))))
      : ui.empty(filtered ? 'No orders match these filters' : 'No orders yet', filtered ? 'Try clearing a filter.' : 'Orders placed on the storefront will appear here.');

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Sales'), h('h1', null, 'Orders'), h('p', null, `${total} order${total === 1 ? '' : 's'} in total · updates automatically`)),
        h('button', { class: 'btn', type: 'button', onclick: () => MM.render() }, 'Refresh orders')),
      summaryResult.error ? ui.errorBox(summaryResult.error) : null,
      h('div', { class: 'toolbar' }, h('div', { class: 'chips' }, chip('', 'All', total), Object.keys(MM.STATUS).map(status => chip(status, MM.STATUS[status][0], summary.byStatus[status] || 0)))),
      h('div', { class: 'toolbar' },
        h('div', { class: 'search' }, MM.icon('search'), search),
        select('paymentStatus', [['', 'Any payment'], ['pending', 'Awaiting payment'], ['pay_on_delivery', 'Pay on delivery'], ['paid', 'Paid'], ['expired', 'Payment expired'], ['cancelled', 'Payment cancelled']], 'Payment status'),
        date('from', 'From date'), date('to', 'To date'),
        select('sort', [['', 'Newest first'], ['oldest', 'Oldest first'], ['total', 'Highest total']], 'Sort'),
        filtered ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.go('/orders') }, 'Clear filters') : null),
      h('div', { class: 'card' }, table, ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
  } });

  /* ---------- detail ---------- */
  const PAY_HINT = {
    cod: 'Cash on delivery can be marked as paid once the order is delivered.',
    cancelled: 'A cancelled order cannot be marked as paid.'
  };

  MM.route('/orders/:id', { title: 'Order', permission: 'orders:read', async render(ctx) {
    const load = async () => (await MM.api('GET', `/api/admin/orders/${ctx.params.id}`)).order;
    let order = await load();
    const canManage = MM.session.can('orders:manage');
    const host = h('div');

    const refresh = async () => { order = await load(); draw(); };
    const act = async (body, success) => {
      try {
        const result = await MM.api('PATCH', `/api/admin/orders/${order._id}`, { body: { expectedStatus: order.status, ...body } });
        ui.toast(success);
        if (result.warning) ui.toast(result.warning, 'bad');
        if (result.restocked && result.restocked.length) ui.toast(`Stock returned for ${result.restocked.length} item${result.restocked.length === 1 ? '' : 's'}.`);
        await refresh();
      } catch (error) {
        ui.toast(error.message, 'bad');
        if (error.status === 409) await refresh();
      }
    };

    function actionsCard() {
      if (!canManage) return h('div', { class: 'card card-pad' }, h('h3', null, 'Actions'), h('p', { class: 'muted' }, 'You can view this order but not change it.'));
      const next = MM.NEXT_STATUS[order.status];
      const body = [];
      if (next && !(order.payment?.method === 'paystack' && order.payment.status !== 'paid' && ['processing', 'dispatched', 'delivered'].includes(next))) {
        body.push(h('button', { class: 'btn primary block', type: 'button', onclick: () => act({ status: next }, `Order marked ${MM.STATUS[next][0].toLowerCase()}.`) }, `Mark as ${MM.STATUS[next][0].toLowerCase()}`));
      } else if (next && order.payment?.method === 'paystack' && order.payment.status !== 'paid') {
        body.push(h('p', { class: 'muted small' }, 'Further fulfilment steps unlock after verified M-Pesa payment.'));
      } else {
        body.push(h('p', { class: 'muted' }, order.status === 'delivered' ? 'This order is complete.' : 'This order was cancelled and is closed.'));
      }
      if (['new', 'confirmed', 'processing'].includes(order.status)) {
        body.push(h('button', { class: 'btn danger block mt', type: 'button', onclick: async () => {
          const ok = await ui.confirm({ title: `Cancel ${order.orderNumber}?`, message: 'The order will be closed and any tracked stock returned to inventory. Any pending M-Pesa request will be blocked from reopening this order if a late confirmation arrives.', confirmLabel: 'Cancel order', danger: true });
          if (ok) act({ status: 'cancelled' }, 'Order cancelled.');
        } }, 'Cancel order'));
      }
      return h('div', { class: 'card card-pad' }, h('h3', null, 'Order status'), h('div', { class: 'mb' }, MM.statusBadge(order.status)), body);
    }

    function paymentCard() {
      const payment = order.payment;
      const head = [h('h3', null, 'Payment'), h('div', { class: 'mb' }, MM.paymentBadge(payment.status))];
      const method = h('dl', { class: 'kv' }, h('dt', null, 'Method'), h('dd', null, payment.method === 'mpesa' ? 'M-Pesa (manual)' : payment.method === 'paystack' ? 'M-Pesa via Paystack' : 'Pay on delivery'));
      if (payment.lateSuccessAt) head.push(h('p', { class: 'notice danger small' }, `Late Paystack payment detected (${payment.lateSuccessReference || 'reference unavailable'}). Reconciliation/refund review required; this cancelled order was not reopened.`));
      if (payment.status === 'paid') {
        method.append(h('dt', null, 'Confirmed'), h('dd', null, `${MM.when(payment.paidAt)}${payment.confirmedByName ? ` by ${payment.confirmedByName}` : ''}`));
        if (payment.reference) method.append(h('dt', null, 'Reference'), h('dd', { class: 'mono' }, payment.reference));
        return h('div', { class: 'card card-pad' }, head, method);
      }
      let reason = '';
      if (order.status === 'cancelled') reason = PAY_HINT.cancelled;
      else if (payment.method !== 'paystack' && payment.status !== 'pending' && order.status !== 'delivered') reason = PAY_HINT.cod;
      const reference = h('input', { type: 'text', maxlength: '20', placeholder: 'e.g. SBK4X9Q2AB', 'aria-label': 'M-Pesa reference' });
      const blocks = [head, method];
      if (reason) blocks.push(h('p', { class: 'muted small mt' }, reason));
      else if (payment.method === 'paystack' && payment.status !== 'paid') blocks.push(h('p', { class: 'muted small mt' }, payment.status === 'failed' ? 'The M-Pesa request was not completed. The customer must place a new order to retry.' : 'Waiting for verified Paystack M-Pesa confirmation. This status cannot be changed manually.'));
      else if (canManage && payment.method !== 'paystack') {
        blocks.push(h('div', { class: 'mt' }));
        if (payment.method === 'mpesa') blocks.push(ui.field({ label: 'M-Pesa reference (optional)', control: reference, hint: '6 to 20 letters or digits from the M-Pesa confirmation message.' }));
        blocks.push(h('button', { class: 'btn block', type: 'button', onclick: async () => {
          const ok = await ui.confirm({ title: 'Mark as paid?', message: 'A paid order cannot be changed back.', confirmLabel: 'Mark as paid' });
          if (ok) act({ paymentStatus: 'paid', paymentReference: reference.value.trim() }, 'Payment recorded.');
        } }, 'Mark as paid'));
      }
      return h('div', { class: 'card card-pad' }, blocks);
    }

    function notesCard() {
      const input = h('textarea', { maxlength: '500', placeholder: 'Add an internal note (not visible to the customer)', 'aria-label': 'New note' });
      const form = canManage ? h('div', { class: 'mt' }, input, h('div', { class: 'mt' }, h('button', { class: 'btn sm', type: 'button', onclick: async event => {
        if (!input.value.trim()) return;
        event.currentTarget.disabled = true;
        try { await MM.api('POST', `/api/admin/orders/${order._id}/notes`, { body: { body: input.value } }); ui.toast('Note added.'); await refresh(); }
        catch (error) { ui.toast(error.message, 'bad'); event.target.disabled = false; }
      } }, 'Add note'))) : null;
      return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Internal notes'),
        order.notes.length ? [...order.notes].reverse().map(note => h('div', { class: 'note' }, note.body, h('small', null, `${note.authorName} · ${MM.when(note.createdAt)}`))) : h('p', { class: 'muted' }, 'No notes yet.'), form);
    }

    function timelineCard() {
      const events = [h('li', null, h('strong', null, 'Order placed'), h('small', null, MM.when(order.createdAt)))];
      order.statusHistory.forEach(entry => events.push(h('li', null, h('strong', null, `Marked ${MM.STATUS[entry.to] ? MM.STATUS[entry.to][0].toLowerCase() : entry.to}`), h('small', null, `${entry.changedByName || (entry.system ? 'System' : '')} · ${MM.when(entry.createdAt)}`))));
      if (order.payment.status === 'paid' && order.payment.paidAt) events.push(h('li', null, h('strong', null, 'Payment confirmed'), h('small', null, `${order.payment.confirmedByName || ''} · ${MM.when(order.payment.paidAt)}`)));
      return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Timeline'), h('ul', { class: 'timeline' }, events));
    }

    function itemsCard() {
      const delivery = order.delivery || {};
      return h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'Items')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'rt' },
          h('thead', null, h('tr', null, h('th', null, 'Product'), h('th', null, 'Options'), h('th', { class: 'num' }, 'Price'), h('th', { class: 'num' }, 'Qty'), h('th', { class: 'num' }, 'Total'))),
          h('tbody', null, order.items.map(item => h('tr', null,
            h('td', { 'data-label': 'Product' }, h('span', { class: 'cell-main' }, item.name), h('div', { class: 'small muted' }, item.category)),
            h('td', { 'data-label': 'Options' }, [item.color, item.variant || item.model].filter(Boolean).join(' · ') || '—'),
            h('td', { 'data-label': 'Price', class: 'num' }, MM.money(item.unitPrice)),
            h('td', { 'data-label': 'Qty', class: 'num' }, item.qty),
            h('td', { 'data-label': 'Total', class: 'num' }, MM.money(item.lineTotal))))))),
        h('div', { class: 'totals' },
          h('div', null, h('span', { class: 'muted' }, 'Subtotal'), h('span', { class: 'mono' }, MM.money(order.subtotal))),
          h('div', null, h('span', { class: 'muted' }, 'Delivery'), h('span', { class: 'mono' }, delivery.feePending ? 'To be confirmed' : MM.money(delivery.fee))),
          h('div', { class: 'grand' }, h('span', null, 'Total'), h('span', { class: 'mono' }, MM.money(order.total)))));
    }

    function customerCard() {
      const phone = order.customer.phone || '';
      const digits = phone.replace(/\D/g, '');
      return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Customer'), h('dl', { class: 'kv' },
        h('dt', null, 'Name'), h('dd', null, order.customer.name),
        h('dt', null, 'Phone'), h('dd', null, h('a', { href: `tel:${phone}` }, phone), digits ? [' · ', h('a', { href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp')] : null),
        h('dt', null, 'Email'), h('dd', null, order.customer.email ? h('a', { href: `mailto:${order.customer.email}` }, order.customer.email) : '—')));
    }

    function deliveryCard() {
      const d = order.delivery || {};
      const methods = { nairobi_direct: 'Nairobi direct delivery', parcel: 'Parcel / courier', manual_review: 'To be arranged' };
      const gps = d.gps && d.gps.latitude != null ? h('a', { href: `https://www.google.com/maps?q=${d.gps.latitude},${d.gps.longitude}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Maps ', MM.icon('external')) : null;
      return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Delivery'), h('dl', { class: 'kv' },
        h('dt', null, 'Method'), h('dd', null, methods[d.method] || d.method || '—'),
        h('dt', null, 'Area'), h('dd', null, [d.locationName, d.region].filter(Boolean).join(', ') || '—'),
        h('dt', null, 'Estate'), h('dd', null, d.estate || '—'),
        h('dt', null, 'Street'), h('dd', null, d.street || '—'),
        d.landmark ? [h('dt', null, 'Landmark'), h('dd', null, d.landmark)] : null,
        d.instructions ? [h('dt', null, 'Instructions'), h('dd', null, d.instructions)] : null,
        h('dt', null, 'Fee'), h('dd', null, d.feePending ? 'To be confirmed' : MM.money(d.fee)),
        gps ? [h('dt', null, 'GPS'), h('dd', null, gps)] : null));
    }

    function trackingCard() {
      const delivery = order.delivery || {};
      if (!canManage) return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Customer tracking details'),
        h('p', { class: 'muted small' }, delivery.courierName || delivery.trackingReference ? [delivery.courierName, delivery.trackingReference].filter(Boolean).join(' · ') : 'No courier details added.'),
        delivery.trackingUrl ? h('a', { href: delivery.trackingUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Open tracking link') : null,
        delivery.customerUpdate ? h('p', null, delivery.customerUpdate) : null);
      const courier = h('input', { type: 'text', maxlength: '100', value: delivery.courierName || '', placeholder: 'e.g. G4S, Fargo Courier' });
      const reference = h('input', { type: 'text', maxlength: '100', value: delivery.trackingReference || '', placeholder: 'Courier tracking reference' });
      const url = h('input', { type: 'url', maxlength: '500', value: delivery.trackingUrl || '', placeholder: 'https://courier.example/track/…' });
      const update = h('textarea', { maxlength: '300', rows: '2', placeholder: 'Optional update visible to the customer' }, delivery.customerUpdate || '');
      const save = h('button', { class: 'btn block', type: 'button', onclick: async event => {
        event.currentTarget.disabled = true;
        try {
          await MM.api('PATCH', `/api/admin/orders/${order._id}/tracking`, { body: { courierName: courier.value, trackingReference: reference.value, trackingUrl: url.value, customerUpdate: update.value } });
          ui.toast('Customer tracking details saved.');
          await refresh();
        } catch (error) { ui.toast(error.message, 'bad'); event.currentTarget.disabled = false; }
      } }, 'Save tracking details');
      return h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Customer tracking details'),
        h('p', { class: 'muted small' }, 'Optional details appear to the customer once the order is dispatched.'),
        ui.field({ label: 'Courier / delivery partner', control: courier }),
        ui.field({ label: 'Tracking reference', control: reference }),
        ui.field({ label: 'Courier tracking link', control: url }),
        ui.field({ label: 'Customer update', control: update }), save);
    }

    function draw() {
      host.replaceChildren(
        h('div', { class: 'page-head' }, h('div', null,
          h('p', { class: 'eyebrow' }, h('a', { href: '#/orders' }, 'Orders')),
          h('h1', null, order.orderNumber),
          h('p', null, `Placed ${MM.when(order.createdAt)}`)),
          h('div', { class: 'actions' }, MM.statusBadge(order.status), MM.paymentBadge(order.payment.status))),
        h('div', { class: 'split' }, h('div', { class: 'stack' }, itemsCard(), h('div', { class: 'grid cols-2' }, customerCard(), deliveryCard()), trackingCard(), notesCard()),
          h('div', { class: 'stack' }, actionsCard(), paymentCard(), timelineCard())));
    }
    draw();
    return host;
  } });
})();
