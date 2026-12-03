/* Sign-in screen, application shell (sidebar, top bar, shop switcher, theme) and start-up. */
(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  /* ---------- theme ---------- */
  const THEME_KEY = 'mm.theme';
  function currentTheme() {
    try { const saved = window.localStorage.getItem(THEME_KEY); if (saved === 'dark' || saved === 'light') return saved; } catch { /* ignore */ }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme(theme) { document.documentElement.setAttribute('data-theme', theme); }
  MM.toggleTheme = function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    try { window.localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    applyTheme(next);
    return next;
  };
  applyTheme(currentTheme());

  /* ---------- sign in ---------- */
  function showLogin(message) {
    const app = document.getElementById('app');
    const error = h('div', { class: 'callout bad', role: 'alert', hidden: !message }, message || '');
    const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, autofocus: true, placeholder: 'you@example.com' });
    const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
    const submit = h('button', { class: 'btn primary block', type: 'submit' }, 'Sign in');
    const form = h('form', { novalidate: true, onsubmit: async event => {
      event.preventDefault();
      error.hidden = true;
      if (!email.value.trim() || !password.value) { error.textContent = 'Enter your email and password.'; error.hidden = false; return; }
      submit.disabled = true; submit.textContent = 'Signing in…';
      try {
        const data = await MM.api('POST', '/api/admin/auth/login', { body: { email: email.value.trim(), password: password.value }, anonymous: true });
        MM.session.save({ token: data.token, expiresAt: data.expiresAt, user: data.user });
        MM.session.setShopId(null);
        window.location.hash = '#/';
        startApp();
      } catch (err) {
        error.textContent = err.message; error.hidden = false;
        submit.disabled = false; submit.textContent = 'Sign in'; password.value = ''; password.focus();
      }
    } },
      ui.field({ label: 'Email', control: email }), ui.field({ label: 'Password', control: password }), error, h('div', { class: 'mt' }, submit));
    app.replaceChildren(h('main', { class: 'login' }, h('div', { class: 'login-card' },
      h('img', { src: 'assets/logo.webp', alt: 'M&M Luxe House' }),
      h('h1', null, 'Luxe ', h('em', null, 'Admin')),
      h('p', { class: 'lede' }, 'Sign in to manage your shop.'),
      form,
      h('p', { class: 'login-foot' }, 'M&M LUXE HOUSE · PRIVATE ADMINISTRATION'))));
    document.title = 'Sign in · M&M Luxe House';
  }
  MM.onSessionEnded = message => {
    showLogin(message);
  };

  /* ---------- shell ---------- */
  const NAV = [
    { label: 'Overview', items: [{ path: '/', text: 'Dashboard', icon: 'grid', permission: null }] },
    { label: 'Sales', items: [
      { path: '/orders', text: 'Orders', icon: 'bag', permission: 'orders:read' },
      { path: '/reports', text: 'Reports', icon: 'trend', permission: 'reports:read' },
      { path: '/products', text: 'Products', icon: 'box', permission: 'products:read' },
      { path: '/images', text: 'Image library', icon: 'layers', permission: 'products:read' },
      { path: '/brands', text: 'Brands', icon: 'layers', permission: 'products:read' },
      { path: '/categories', text: 'Categories', icon: 'layers', permission: 'products:read' },
      { path: '/inventory', text: 'Inventory', icon: 'stock', permission: 'inventory:read' },
      { path: '/customers', text: 'Customers', icon: 'user', permission: 'customers:read' }
    ] },
    { label: 'Store', items: [
      { path: '/delivery', text: 'Delivery', icon: 'truck', permission: 'delivery:read' },
      { path: '/settings', text: 'Settings', icon: 'sliders', permission: 'settings:manage' }
    ] },
    { label: 'Administration', items: [
      { path: '/team', text: 'Team', icon: 'users', roles: ['super_admin', 'shop_admin'] },
      { path: '/shops', text: 'Shops', icon: 'store', roles: ['super_admin'] },
      { path: '/audit', text: 'Audit log', icon: 'shield', roles: ['super_admin', 'shop_admin'] },
      { path: '/account', text: 'My account', icon: 'user', permission: null }
    ] }
  ];
  const allowed = item => (!item.permission || MM.session.can(item.permission)) && (!item.roles || item.roles.includes((MM.session.user() || {}).role));

  function buildShell() {
    const user = MM.session.user();
    const sidebar = h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Main navigation' });
    const backdrop = h('div', { class: 'backdrop', hidden: true, onclick: () => closeMenu() });
    const closeMenu = () => { sidebar.classList.remove('open'); backdrop.hidden = true; };
    const links = [];
    sidebar.appendChild(h('div', { class: 'side-brand' }, h('img', { src: 'assets/logo.webp', alt: '' }), h('div', null, h('strong', null, 'M&M Luxe House'), h('small', null, 'Administration'))));
    const nav = h('nav', { class: 'nav' });
    NAV.forEach(group => {
      const items = group.items.filter(allowed);
      if (!items.length) return;
      const section = h('section', { class: 'nav-section' }, h('div', { class: 'nav-label' }, group.label));
      items.forEach(item => {
        const link = h('a', { href: `#${item.path}`, dataset: { path: item.path }, onclick: closeMenu, title: item.text }, MM.icon(item.icon), h('span', null, item.text));
        links.push(link); section.appendChild(link);
      });
      nav.appendChild(section);
    });
    sidebar.appendChild(nav);
    sidebar.appendChild(h('div', { class: 'side-foot' },
      h('div', { class: 'side-user' }, h('span', { class: 'side-user-avatar' }, MM.initials(user.name)), h('span', { class: 'side-user-copy' }, h('strong', null, user.name), h('small', null, user.role.replaceAll('_', ' ')))),
      h('span', { class: 'side-foot-note' }, 'SECURE ADMIN WORKSPACE')));

    const themeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Toggle light and dark mode', onclick: () => { const t = MM.toggleTheme(); themeBtn.replaceChildren(MM.icon(t === 'dark' ? 'sun' : 'moon')); } }, MM.icon(currentTheme() === 'dark' ? 'sun' : 'moon'));
    const storefrontBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Open storefront', 'aria-label': 'Open storefront', onclick: async () => {
      const fallback = (MM.config.storefrontBase || '').replace(/\/$/, '') || 'http://localhost:3000';
      try {
        const data = await MM.api('GET', '/api/admin/shops');
        const shop = data.shops.find(item => item.id === MM.session.shopId()) || data.shops.find(item => item.isDefault) || data.shops[0] || null;
        const preferred = shop && Array.isArray(shop.domains) && shop.domains.length ? `https://${shop.domains[0]}` : fallback;
        window.open(preferred, '_blank', 'noopener,noreferrer');
      } catch {
        window.open(fallback, '_blank', 'noopener,noreferrer');
      }
    } }, MM.icon('external'));
    const shopSlot = h('div', { id: 'shop-slot' });
    const avatar = h('button', { class: 'avatar', type: 'button', 'aria-haspopup': 'true', 'aria-label': 'Account menu', onclick: event => { event.stopPropagation(); toggleMenu(); } }, MM.initials(user.name));
    let pop = null;
    const closePop = () => { if (pop) { pop.remove(); pop = null; document.removeEventListener('click', closePop); } };
    const toggleMenu = () => {
      if (pop) return closePop();
      pop = h('div', { class: 'menu-pop', role: 'menu', onclick: event => event.stopPropagation() },
        h('div', { class: 'who' }, h('strong', null, user.name), h('span', null, user.email)),
        h('a', { href: '#/account', role: 'menuitem', onclick: closePop }, MM.icon('user'), 'My account'),
        h('button', { type: 'button', role: 'menuitem', onclick: () => { closePop(); signOut(); } }, MM.icon('logout'), 'Sign out'));
      document.querySelector('.topbar').appendChild(pop);
      setTimeout(() => document.addEventListener('click', closePop), 0);
    };
    const context = h('div', { class: 'topbar-context' },
      h('span', { class: 'topbar-kicker' }, 'M&M LUXE HOUSE'),
      h('strong', { class: 'topbar-title' }, 'Administration'),
      h('span', { class: 'topbar-subtitle' }, 'Store operations and insights'));
    const topbar = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn menu-btn', type: 'button', 'aria-label': 'Open menu', onclick: () => { sidebar.classList.add('open'); backdrop.hidden = false; } }, MM.icon('menu')),
      context, h('div', { class: 'grow' }), shopSlot, storefrontBtn, themeBtn, avatar);
    const main = h('div', { class: 'main' }, topbar, h('main', { class: 'content', id: 'view' }));
    document.getElementById('app').replaceChildren(h('div', { class: 'app' }, sidebar, backdrop, main));
    MM.shell = {
      highlight(path) {
        links.forEach(link => {
          const target = link.dataset.path;
          const on = target === '/' ? path === '/' : path === target || path.startsWith(`${target}/`);
          if (on) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
        });
      },
      shopSlot
    };
    if (MM.session.isSuper()) loadShopSwitcher(shopSlot);
  }

  // Super administrators choose which shop they are working in; everyone else is fixed to their own shop.
  async function loadShopSwitcher(slot) {
    try {
      const data = await MM.api('GET', '/api/admin/shops');
      if (data.shops.length < 2) return;
      const active = MM.session.shopId() || data.activeShopId;
      const select = h('select', { class: 'shop-select', 'aria-label': 'Active shop', value: active, onchange: () => { MM.session.setShopId(select.value); MM.render(); } },
        data.shops.filter(shop => shop.active).map(shop => h('option', { value: shop.id }, shop.name)));
      select.value = active;
      slot.replaceChildren(select);
    } catch { /* the switcher is optional */ }
  }

  async function signOut() {
    try { await MM.api('POST', '/api/admin/auth/logout'); } catch { /* the session may already be gone */ }
    MM.session.clear();
    showLogin('You have been signed out.');
  }
  MM.signOut = signOut;

  function startApp() {
    if (!MM.session.get()) {
      showLogin();
      return;
    }
    buildShell();
    MM.render();
  }
  window.addEventListener('hashchange', () => { if (MM.session.get() && document.getElementById('view')) MM.render(); });
  MM.start = startApp;
  document.addEventListener('DOMContentLoaded', startApp);
})();
