(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  const ROLE_LABEL = { super_admin: 'Super admin', shop_admin: 'Shop admin', staff: 'Staff' };
  const PERMS = [['orders:read', 'View orders'], ['orders:manage', 'Manage orders'], ['products:read', 'View products'], ['products:manage', 'Manage products'], ['inventory:read', 'View inventory'], ['inventory:manage', 'Manage inventory'], ['customers:read', 'View customers'], ['customers:manage', 'Edit customers'], ['reports:read', 'View reports'], ['delivery:read', 'View delivery'], ['delivery:manage', 'Manage delivery'], ['settings:manage', 'Manage settings']];

  function generatePassword() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint32Array(18);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, value => alphabet[value % alphabet.length]).join('');
  }

  /* ---------- team ---------- */
  function userModal(user, shops, onDone) {
    const editing = !!user;
    const me = MM.session.user();
    const isSuper = me.role === 'super_admin';
    const name = h('input', { type: 'text', value: user ? user.name : '', maxlength: '100' });
    const email = h('input', { type: 'email', value: user ? user.email : '', disabled: editing, autocomplete: 'off' });
    const roles = isSuper ? ['super_admin', 'shop_admin', 'staff'] : ['staff'];
    const role = h('select', { value: user ? user.role : 'staff' }, roles.map(value => h('option', { value }, ROLE_LABEL[value])));
    const shop = h('select', { value: user && user.shopId ? user.shopId : (shops[0] ? shops[0].id : '') }, shops.map(item => h('option', { value: item.id }, item.name)));
    const permBoxes = PERMS.map(([value, label]) => ({ value, box: h('input', { type: 'checkbox', checked: !!(user && user.permissions.includes(value)) }), label }));
    const password = h('input', { type: 'text', autocomplete: 'new-password', spellcheck: 'false', placeholder: editing ? 'Leave blank to keep the current password' : 'At least 12 characters' });
    const active = h('input', { type: 'checkbox', checked: user ? user.active : true });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const shopField = ui.field({ label: 'Shop', control: shop });
    const permField = h('div', { class: 'field' }, h('span', { class: 'label' }, 'Permissions'), h('div', { class: 'perm-grid' }, permBoxes.map(item => h('label', { class: 'check' }, item.box, item.label))));
    const sync = () => { shopField.hidden = !isSuper || role.value === 'super_admin'; permField.hidden = role.value !== 'staff'; };
    role.addEventListener('change', sync); sync();

    const content = h('div', null, error,
      ui.field({ label: 'Full name', control: name }), ui.field({ label: 'Email', control: email }),
      ui.field({ label: 'Role', control: role, hint: 'Shop admins manage their whole shop. Staff only get the permissions you tick.' }),
      shopField, permField,
      h('div', { class: 'field' }, h('label', { for: 'pw' }, editing ? 'Reset password' : 'Password'), (password.id = 'pw', password),
        h('div', null, h('button', { class: 'btn sm', type: 'button', onclick: () => { password.value = generatePassword(); } }, 'Generate a strong password')),
        h('span', { class: 'hint' }, editing ? 'Changing it signs the person out everywhere.' : 'Share it with them securely; they can change it from My account.')),
      editing ? h('label', { class: 'check' }, active, 'Account is active') : null);

    ui.modal({ title: editing ? `Edit ${user.name}` : 'Add administrator', content, wide: true, actions: [
      { label: 'Cancel', onClick: close => close() },
      { label: editing ? 'Save changes' : 'Create account', kind: 'primary', onClick: async (close) => {
        error.hidden = true;
        const body = { name: name.value, role: role.value, permissions: permBoxes.filter(item => item.box.checked).map(item => item.value) };
        if (isSuper && role.value !== 'super_admin') body.shopId = shop.value;
        if (isSuper && role.value === 'super_admin') body.shopId = null;
        if (password.value) body.password = password.value;
        try {
          if (editing) { body.active = active.checked; await MM.api('PATCH', `/api/admin/users/${user.id}`, { body }); }
          else { body.email = email.value; await MM.api('POST', '/api/admin/users', { body }); }
          close(); ui.toast(editing ? 'Account updated.' : 'Account created.'); onDone();
        } catch (err) { ui.showError(err, error); return true; }
      } }] });
  }

  MM.route('/team', { title: 'Team', roles: ['super_admin', 'shop_admin'], async render() {
    const me = MM.session.user();
    const [{ users }, shopData] = await Promise.all([MM.api('GET', '/api/admin/users'), MM.api('GET', '/api/admin/shops')]);
    const shops = shopData.shops.filter(shop => shop.active);
    const shopName = id => (shopData.shops.find(shop => shop.id === id) || {}).name || '—';
    const rows = users.map(user => h('tr', null,
      h('td', { 'data-label': 'Name' }, h('span', { class: 'cell-main' }, user.name), h('div', { class: 'small muted' }, user.email)),
      h('td', { 'data-label': 'Role' }, ROLE_LABEL[user.role]),
      me.role === 'super_admin' ? h('td', { 'data-label': 'Shop' }, user.role === 'super_admin' ? 'All shops' : shopName(user.shopId)) : null,
      h('td', { 'data-label': 'Access' }, user.role === 'staff' ? `${user.permissions.length} permission${user.permissions.length === 1 ? '' : 's'}` : 'Full access'),
      h('td', { 'data-label': 'Status' }, user.active ? ui.badge('Active', 'ok') : ui.badge('Disabled', 'plain')),
      h('td', { 'data-label': 'Last sign-in', class: 'nowrap' }, user.lastLoginAt ? MM.when(user.lastLoginAt) : 'Never'),
      h('td', { class: 'nolabel' }, h('button', { class: 'btn sm', type: 'button', onclick: () => userModal(user, shops, () => MM.render()) }, 'Edit'))));
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Administration'), h('h1', null, 'Team'), h('p', null, 'Everyone who can sign in to this admin. There is no public registration.')),
        h('button', { class: 'btn primary', type: 'button', onclick: () => userModal(null, shops, () => MM.render()) }, MM.icon('plus'), 'Add administrator')),
      h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['Name', 'Role', me.role === 'super_admin' ? 'Shop' : null, 'Access', 'Status', 'Last sign-in', ''].filter(label => label !== null).map(label => h('th', null, label)))), h('tbody', null, rows)))));
  } });

  /* ---------- shops ---------- */
  function shopModal(shop, onDone) {
    const editing = !!shop;
    const name = h('input', { type: 'text', value: shop ? shop.name : '', maxlength: '120' });
    const slug = h('input', { type: 'text', value: shop ? shop.slug : '', disabled: editing, placeholder: 'lowercase-with-dashes' });
    const domains = h('textarea', { placeholder: 'shop.example.com' }, shop ? shop.domains.join('\n') : '');
    const active = h('input', { type: 'checkbox', checked: shop ? shop.active : true, disabled: shop && shop.isDefault });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    ui.modal({ title: editing ? `Edit ${shop.name}` : 'Add shop', content: h('div', null, error,
      ui.field({ label: 'Shop name', control: name }), ui.field({ label: 'Short name (slug)', control: slug, hint: editing ? 'Cannot be changed.' : 'Lowercase letters, digits and dashes.' }),
      ui.field({ label: 'Domains', control: domains, hint: 'One per line. The storefront shows this shop on these addresses.' }),
      editing ? h('label', { class: 'check' }, active, shop.isDefault ? 'Active (the default shop cannot be deactivated)' : 'Active') : null),
    actions: [{ label: 'Cancel', onClick: close => close() }, { label: editing ? 'Save changes' : 'Create shop', kind: 'primary', onClick: async close => {
      error.hidden = true;
      const list = domains.value.split(/\s+/).map(item => item.trim()).filter(Boolean);
      try {
        if (editing) await MM.api('PATCH', `/api/admin/shops/${shop.id}`, { body: { name: name.value, domains: list, active: active.checked } });
        else await MM.api('POST', '/api/admin/shops', { body: { name: name.value, slug: slug.value, domains: list } });
        close(); ui.toast(editing ? 'Shop updated.' : 'Shop created.'); onDone();
      } catch (err) { ui.showError(err, error); return true; }
    } }] });
  }

  MM.route('/shops', { title: 'Shops', roles: ['super_admin'], async render() {
    const { shops } = await MM.api('GET', '/api/admin/shops');
    const rows = shops.map(shop => h('tr', null,
      h('td', { 'data-label': 'Shop' }, h('span', { class: 'cell-main' }, shop.name), shop.isDefault ? [' ', ui.badge('Default', 'new')] : null, h('div', { class: 'small muted' }, shop.slug)),
      h('td', { 'data-label': 'Domains' }, shop.domains.length ? shop.domains.join(', ') : h('span', { class: 'muted' }, 'None')),
      h('td', { 'data-label': 'Status' }, shop.active ? ui.badge('Active', 'ok') : ui.badge('Inactive', 'plain')),
      h('td', { class: 'nolabel' }, h('button', { class: 'btn sm', type: 'button', onclick: () => shopModal(shop, () => MM.render()) }, 'Edit'))));
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Administration'), h('h1', null, 'Shops'), h('p', null, 'Each shop has its own products, orders, customers and settings.')),
        h('button', { class: 'btn primary', type: 'button', onclick: () => shopModal(null, () => MM.render()) }, MM.icon('plus'), 'Add shop')),
      h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['Shop', 'Domains', 'Status', ''].map(label => h('th', null, label)))), h('tbody', null, rows)))));
  } });

  /* ---------- audit log ---------- */
  const ACTIONS = ['admin.login', 'admin.logout', 'admin.password_changed', 'admin_user.created', 'admin_user.updated', 'order.updated', 'order_note.created', 'product.created', 'product.updated', 'product.archived', 'product.restored', 'product.bulk_updated', 'category.created', 'category.updated', 'category.deleted', 'category.reordered', 'inventory.adjusted', 'inventory.quantity_set', 'customer.updated', 'report.exported', 'delivery_location.created', 'delivery_location.updated', 'delivery_location.restored', 'delivery_location.imported', 'delivery_location.bulk_updated', 'delivery_settings.updated', 'shop.created', 'shop.updated'];
  const humanise = action => action.replace(/[._]/g, ' ').replace(/^./, char => char.toUpperCase());

  MM.route('/audit', { title: 'Audit log', roles: ['super_admin', 'shop_admin'], async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const data = await MM.api('GET', '/api/admin/audit', { query: { page, limit: 25, action: q.action } });
    const select = h('select', { 'aria-label': 'Filter by action', value: q.action || '', onchange: () => MM.setQuery({ action: select.value, page: '' }) }, [h('option', { value: '' }, 'All actions'), ...ACTIONS.map(action => h('option', { value: action }, humanise(action)))]);
    const rows = data.entries.map(entry => h('tr', null,
      h('td', { 'data-label': 'When', class: 'nowrap' }, MM.when(entry.createdAt)),
      h('td', { 'data-label': 'Who' }, entry.actorUserId ? entry.actorUserId.name : '—'),
      h('td', { 'data-label': 'Action' }, h('span', { class: 'cell-main' }, humanise(entry.action))),
      h('td', { 'data-label': 'Item' }, entry.entityType, entry.entityId ? h('div', { class: 'small muted mono' }, String(entry.entityId).slice(-8)) : null),
      h('td', { 'data-label': 'Details' }, entry.metadata && Object.keys(entry.metadata).length ? h('details', { class: 'raw' }, h('summary', null, 'View'), h('pre', null, JSON.stringify(entry.metadata, null, 2))) : h('span', { class: 'muted' }, '—'))));
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Administration'), h('h1', null, 'Audit log'), h('p', null, 'A record of sensitive actions taken in this admin.'))),
      h('div', { class: 'toolbar' }, select),
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, ['When', 'Who', 'Action', 'Item', 'Details'].map(label => h('th', null, label)))), h('tbody', null, rows))) : ui.empty('Nothing recorded', 'No matching actions yet.'),
        ui.pager({ page: data.page, limit: data.limit, total: data.total, pages: data.pages }, next => MM.setQuery({ page: String(next) }))));
  } });

  /* ---------- account ---------- */
  MM.route('/account', { title: 'My account', async render() {
    const me = (await MM.api('GET', '/api/admin/auth/me'));
    const user = me.user;
    const current = h('input', { type: 'password', autocomplete: 'current-password' });
    const next = h('input', { type: 'password', autocomplete: 'new-password' });
    const confirm = h('input', { type: 'password', autocomplete: 'new-password' });
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Change password');
    const form = h('form', { novalidate: true, onsubmit: async event => {
      event.preventDefault(); error.hidden = true;
      if (next.value !== confirm.value) { error.textContent = 'The new passwords do not match.'; error.hidden = false; return; }
      submit.disabled = true;
      try {
        await MM.api('POST', '/api/admin/auth/password', { body: { currentPassword: current.value, newPassword: next.value } });
        current.value = next.value = confirm.value = '';
        ui.toast('Password changed. Your other sessions were signed out.');
      } catch (err) { ui.showError(err, error); }
      submit.disabled = false;
    } }, error, ui.field({ label: 'Current password', control: current }), ui.field({ label: 'New password', control: next, hint: 'At least 12 characters. A long phrase is best.' }), ui.field({ label: 'Confirm new password', control: confirm }), submit);
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Administration'), h('h1', null, 'My account'))),
      h('div', { class: 'grid cols-2' },
        h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Profile'), h('dl', { class: 'kv' },
          h('dt', null, 'Name'), h('dd', null, user.name), h('dt', null, 'Email'), h('dd', null, user.email), h('dt', null, 'Role'), h('dd', null, ROLE_LABEL[user.role]),
          h('dt', null, 'Shop'), h('dd', null, me.activeShop ? me.activeShop.name : 'All shops'),
          h('dt', null, 'Last sign-in'), h('dd', null, user.lastLoginAt ? MM.when(user.lastLoginAt) : '—')),
          h('hr', { class: 'divider' }), h('button', { class: 'btn', type: 'button', onclick: () => MM.signOut() }, MM.icon('logout'), 'Sign out')),
        h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Change password'), form)));
  } });
})();
