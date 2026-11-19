(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;
  MM.route('/brands', { title: 'Brands', permission: 'products:read', async render(ctx) {
    const query = ctx.query, canManage = MM.session.can('products:manage');
    const data = await MM.api('GET', '/api/admin/brands', { query: { q: query.q, active: query.active, page: query.page, limit: 25 } });
    const search = h('input', { type: 'search', value: query.q || '', placeholder: 'Search brands', oninput: MM.debounce(() => MM.setQuery({ q: search.value.trim(), page: '' }), 300) });
    const active = h('select', { value: query.active || '', onchange: () => MM.setQuery({ active: active.value, page: '' }) }, h('option', { value: '' }, 'All statuses'), h('option', { value: 'true' }, 'Active'), h('option', { value: 'false' }, 'Inactive'));
    const edit = brand => {
      const name = h('input', { type: 'text', value: brand?.name || '', maxlength: '100' });
      const category = h('input', { type: 'text', value: brand?.category || 'Watches', maxlength: '80' });
      const country = h('input', { type: 'text', value: brand?.country || '', maxlength: '80' });
      const logo = h('input', { type: 'url', value: brand?.logo || '', placeholder: 'https://…' });
      const description = h('textarea', { maxlength: '1000', rows: '4' }, brand?.description || '');
      const featured = h('input', { type: 'checkbox', checked: !!brand?.featured });
      const enabled = h('input', { type: 'checkbox', checked: brand?.active !== false });
      const order = h('input', { type: 'number', value: brand?.sortOrder || 0 });
      ui.modal({ title: brand ? `Edit ${brand.name}` : 'Add brand', content: h('div', null, ui.field({ label: 'Brand name', control: name }), ui.field({ label: 'Category', control: category }), ui.field({ label: 'Country of origin', control: country }), ui.field({ label: 'Logo URL', control: logo }), ui.field({ label: 'Description', control: description }), ui.field({ label: 'Display order', control: order }), h('label', { class: 'check' }, enabled, 'Active'), h('label', { class: 'check' }, featured, 'Featured')), actions: [{ label: 'Cancel', onClick: close => close() }, { label: 'Save brand', kind: 'primary', onClick: async close => { const body = { name: name.value, category: category.value, country: country.value, logo: logo.value, description: description.value, sortOrder: order.value, active: enabled.checked, featured: featured.checked }; await MM.api(brand ? 'PATCH' : 'POST', brand ? `/api/admin/brands/${brand._id}` : '/api/admin/brands', { body }); close(); ui.toast('Brand saved.'); MM.render(); } }] });
    };
    const rows = data.brands.map(brand => h('tr', null, h('td', null, brand.logo ? h('img', { class: 'thumb', src: MM.assetUrl(brand.logo), alt: '' }) : null, h('span', { class: 'cell-main' }, brand.name)), h('td', null, brand.category), h('td', null, brand.country || '—'), h('td', null, brand.featured ? ui.badge('Featured', 'ok') : ''), h('td', null, brand.active ? ui.badge('Active', 'ok') : ui.badge('Inactive', 'warn')), canManage ? h('td', null, h('div', { class: 'actions' }, h('button', { class: 'btn sm', type: 'button', onclick: () => edit(brand) }, 'Edit'), h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (!(await ui.confirm({ title: `Delete ${brand.name}?`, message: 'Brands used by products cannot be deleted.', confirmLabel: 'Delete', danger: true }))) return; try { await MM.api('DELETE', `/api/admin/brands/${brand._id}`); ui.toast('Brand deleted.'); MM.render(); } catch (error) { ui.toast(error.message, 'bad'); } } }, 'Delete'))) : null));
    return h('div', null, h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Catalogue'), h('h1', null, 'Brands'), h('p', null, 'Manage the brands available for product selection and storefront browsing.')), canManage ? h('button', { class: 'btn primary', type: 'button', onclick: () => edit(null) }, MM.icon('plus'), 'Add brand') : null), h('div', { class: 'toolbar' }, h('div', { class: 'search' }, MM.icon('search'), search), active), h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', null, 'Brand'), h('th', null, 'Category'), h('th', null, 'Country'), h('th', null, 'Featured'), h('th', null, 'Status'), canManage ? h('th', null, 'Actions') : null)), h('tbody', null, rows))) : ui.empty('No brands found', 'Try another search.'), ui.pager(data.pagination, page => MM.setQuery({ page: String(page) }))));
  } });
})();
