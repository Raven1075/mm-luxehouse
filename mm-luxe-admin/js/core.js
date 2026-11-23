/* Core runtime: safe DOM builder, API client, session, router and UI components. No innerHTML anywhere. */
(function () {
  'use strict';
  const MM = (window.MM = window.MM || {});
  MM.config = Object.assign({ apiBase: '' }, window.MM_CONFIG || {});
  MM.views = {};
  MM.assetUrl = function assetUrl(value) {
    if (typeof value === 'string' && value.startsWith('/uploads/products/')) return new URL(value, MM.config.apiBase || window.location.origin).href;
    return value;
  };

  /* ---------- DOM builder (text is always set as text, never as markup) ---------- */
  const SAFE_HREF = /^(https?:|mailto:|tel:|#|\/)/i;
  const SAFE_SRC = /^(https?:|blob:|data:image\/(png|jpeg|webp|gif);|\/|assets\/)/i;
  const BOOL = new Set(['checked', 'disabled', 'selected', 'readonly', 'required', 'multiple', 'hidden', 'autofocus']);

  function append(el, child) {
    if (child == null || child === false || child === true) return;
    if (Array.isArray(child)) return child.forEach(item => append(el, item));
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  MM.h = function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    let value;
    for (const [key, val] of Object.entries(attrs || {})) {
      if (val == null || val === false) continue;
      if (key === 'class') el.className = val;
      else if (key === 'dataset') Object.assign(el.dataset, val);
      else if (key === 'value') value = val;
      else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2), val);
      else if (BOOL.has(key)) el[key] = true;
      else if (key === 'href') { if (SAFE_HREF.test(String(val))) el.setAttribute('href', val); }
      else if (key === 'src') { if (SAFE_SRC.test(String(val))) el.setAttribute('src', val); }
      else el.setAttribute(key, val === true ? '' : String(val));
    }
    append(el, children);
    if (value !== undefined) el.value = value;     // after options exist, so selects pick the right one
    return el;
  };
  const h = MM.h;

  const ICONS = {
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
    bag: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z M3 6h18 M16 10a4 4 0 0 1-8 0',
    box: 'M21 8 12 3 3 8v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8',
    stock: 'M4 20V10 M10 20V4 M16 20v-8 M22 20H2',
    trend: 'M3 17l6-6 4 4 8-8 M14 7h7v7',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
    truck: 'M1 3h15v13H1z M16 8h4l3 3v5h-7z M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    sliders: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
    layers: 'M12 2 2 7l10 5 10-5z M2 17l10 5 10-5 M2 12l10 5 10-5',
    users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    store: 'M3 9l1-5h16l1 5 M3 9v11h18V9 M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0 M9 20v-6h6v6',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.22 4.22l1.42 1.42 M18.36 18.36l1.42 1.42 M1 12h2 M21 12h2 M4.22 19.78l1.42-1.42 M18.36 5.64l1.42-1.42',
    moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
    menu: 'M3 6h18 M3 12h18 M3 18h18',
    x: 'M18 6 6 18 M6 6l12 12',
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.35-4.35',
    left: 'M15 18l-6-6 6-6', right: 'M9 18l6-6-6-6',
    plus: 'M12 5v14 M5 12h14', check: 'M20 6 9 17l-5-5',
    alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01',
    external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14 21 3',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
    up: 'M18 15l-6-6-6 6', down: 'M6 9l6 6 6-6',
    trash: 'M3 6h18 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6 M10 11v6 M14 11v6 M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
    edit: 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
    pin: 'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z'
  };
  MM.icon = function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
    String(ICONS[name] || '').split(' M').forEach((part, index) => {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', (index ? 'M' : '') + part.replace(/^M/, index ? '' : 'M'));
      svg.appendChild(path);
    });
    return svg;
  };

  /* ---------- formatting ---------- */
  MM.money = value => `KSh ${Number(value || 0).toLocaleString('en-KE')}`;
  const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });
  const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Nairobi' });
  MM.when = value => (value ? dateFmt.format(new Date(value)) : '—');
  MM.day = value => dayFmt.format(new Date(value));
  MM.initials = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');
  MM.debounce = (fn, ms = 300) => { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); }; };

  /* ---------- session ---------- */
  const SESSION_KEY = 'mm.session', SHOP_KEY = 'mm.shop';
  const store = {
    get() { try { return JSON.parse(window.sessionStorage.getItem(SESSION_KEY)); } catch { return null; } },
    set(value) { try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch { /* storage unavailable */ } },
    clear() { try { window.sessionStorage.removeItem(SESSION_KEY); window.sessionStorage.removeItem(SHOP_KEY); } catch { /* ignore */ } }
  };
  MM.session = {
    get() { const s = store.get(); if (s && s.expiresAt && new Date(s.expiresAt) <= new Date()) { store.clear(); return null; } return s; },
    save(data) { store.set(data); },
    clear() { store.clear(); },
    token() { const s = MM.session.get(); return s ? s.token : null; },
    user() { const s = MM.session.get(); return s ? s.user : null; },
    shopId() { try { return window.sessionStorage.getItem(SHOP_KEY) || null; } catch { return null; } },
    setShopId(id) { try { id ? window.sessionStorage.setItem(SHOP_KEY, id) : window.sessionStorage.removeItem(SHOP_KEY); } catch { /* ignore */ } },
    // Convenience for hiding controls; the server enforces every permission regardless.
    can(permission) {
      const user = MM.session.user();
      if (!user) return false;
      return user.role === 'super_admin' || user.role === 'shop_admin' || (user.permissions || []).includes(permission);
    },
    isAdmin() { const user = MM.session.user(); return !!user && (user.role === 'super_admin' || user.role === 'shop_admin'); },
    isSuper() { const user = MM.session.user(); return !!user && user.role === 'super_admin'; }
  };

  /* ---------- API client ---------- */
  function customerFriendlyMessage(status, message, context = 'request') {
    const raw = String(message || '').trim();
    const technical = /\b(request failed|download failed|image upload failed|cannot reach the server|econn|enotfound|timeout|timed out|mongo|mongoose|redis|database|stack trace|internal server error|\bhttp\s*\d{3}|\bstatus\s*\d{3}|undefined|null reference|not configured|configuration error|cors|networkerror)\b/i.test(raw);
    if (status === 0 || /cannot reach|networkerror|econn|enotfound/i.test(raw)) return 'We couldn’t connect. Check your internet connection and try again.';
    if (status === 401) return 'Your sign-in has expired. Please sign in again.';
    if (status === 403) return 'You don’t have permission to do that. Contact the account administrator if you need access.';
    if (status === 404) return 'We couldn’t find what you were looking for. Refresh the page and try again.';
    if (status === 409) return raw && !technical ? raw : 'This change conflicts with the latest information. Refresh the page and try again.';
    if (status === 429) return 'There have been too many attempts. Please wait a moment and try again.';
    if (status >= 500 || technical) return context === 'upload' ? 'We couldn’t save that image just now. Please try again.' : context === 'download' ? 'We couldn’t prepare your download. Please try again.' : 'Something went wrong while saving your changes. Please try again.';
    return raw || 'We couldn’t complete that action. Please check your details and try again.';
  }
  class ApiError extends Error {
    constructor(status, message, body, context = 'request') {
      super(customerFriendlyMessage(status, message, context));
      this.name = 'ApiError'; this.status = status; this.body = body;
    }
  }
  MM.ApiError = ApiError;
  MM.api = async function api(method, path, options = {}) {
    const url = new URL(MM.config.apiBase.replace(/\/$/, '') + path, window.location.href);
    Object.entries(options.query || {}).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value); });
    const headers = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = MM.session.token();
    if (token && !options.anonymous) headers.Authorization = `Bearer ${token}`;
    const shopId = MM.session.shopId();
    if (token && shopId && MM.session.isSuper()) headers['X-Shop-Id'] = shopId;
    let response;
    try {
      response = await fetch(url.toString(), { method, headers, body: options.body !== undefined ? JSON.stringify(options.body) : undefined });
    } catch {
      throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
    }
    let data = null;
    if (response.status !== 204) { try { data = await response.json(); } catch { data = null; } }
    if (response.status === 401 && !options.anonymous) {
      MM.session.clear();
      if (MM.onSessionEnded) MM.onSessionEnded('Your session has ended. Please sign in again.');
    }
    if (!response.ok) throw new ApiError(response.status, (data && data.message) || `Request failed (${response.status}).`, data);
    return data;
  };

  MM.upload = async function upload(path, file) {
    const url = new URL(MM.config.apiBase.replace(/\/$/, '') + path, window.location.href);
    const headers = { Authorization: `Bearer ${MM.session.token()}`, 'Content-Type': file.type };
    const shopId = MM.session.shopId();
    if (shopId && MM.session.isSuper()) headers['X-Shop-Id'] = shopId;
    let response;
    try { response = await fetch(url.toString(), { method: 'POST', headers, body: file }); }
    catch { throw new ApiError(0, 'The image could not reach the server. Check your connection and try again.'); }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (response.status === 401) {
      MM.session.clear();
      if (MM.onSessionEnded) MM.onSessionEnded('Your session has ended. Please sign in again.');
    }
    if (!response.ok) throw new ApiError(response.status, (data && data.message) || `Image upload failed (${response.status}).`, data, 'upload');
    return data;
  };

  // Downloads a file the API produces (for example a CSV export). The token travels in the header, never in the URL.
  MM.download = async function download(path, query) {
    const url = new URL(MM.config.apiBase.replace(/\/$/, '') + path, window.location.href);
    Object.entries(query || {}).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value); });
    const headers = { Authorization: `Bearer ${MM.session.token()}` };
    if (MM.session.shopId() && MM.session.isSuper()) headers['X-Shop-Id'] = MM.session.shopId();
    let response;
    try { response = await fetch(url.toString(), { headers }); } catch { throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.'); }
    if (response.status === 401) { MM.session.clear(); if (MM.onSessionEnded) MM.onSessionEnded('Your session has ended. Please sign in again.'); }
    if (!response.ok) { let message = `Download failed (${response.status}).`; try { message = (await response.json()).message || message; } catch { /* not JSON */ } throw new ApiError(response.status, message, null, 'download'); }
    const blob = await response.blob();
    const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') || '');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name ? name[1] : 'export.csv';
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    return { filename: link.download, size: blob.size };
  };

  /* ---------- UI components ---------- */
  const ui = (MM.ui = {});
  ui.toast = function toast(message, kind) {
    let box = document.querySelector('.toasts');
    if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(box); }
    const item = h('div', { class: `toast${kind === 'bad' ? ' bad' : ''}` }, message);
    box.appendChild(item);
    setTimeout(() => item.remove(), kind === 'bad' ? 7000 : 4000);
  };

  ui.badge = (text, kind) => h('span', { class: `badge ${kind || ''}` }, text);
  ui.skeleton = () => h('div', { class: 'loading-skeleton', role: 'status', 'aria-label': 'Still loading' },
    h('div', { class: 'skeleton-heading shimmer' }),
    h('div', { class: 'skeleton-toolbar shimmer' }),
    h('div', { class: 'skeleton-grid' }, [1, 2, 3, 4].map(() => h('div', { class: 'skeleton-stat shimmer' }))),
    h('div', { class: 'skeleton-table' }, [1, 2, 3, 4, 5].map(() => h('div', { class: 'skeleton-row shimmer' }))));
  ui.empty = (title, text) => h('div', { class: 'empty' }, h('h3', null, title), text ? h('p', null, text) : null);
  ui.errorBox = (error, retry) => h('div', { class: 'card card-pad' }, h('div', { class: 'callout bad' }, error.message || 'We couldn’t complete that action. Please try again.'), retry ? h('p', null, h('button', { class: 'btn', type: 'button', onclick: retry }, 'Try again')) : null);

  ui.field = function field({ label, control, hint, error, id }) {
    const controlId = id || (control && control.id) || `f${Math.random().toString(36).slice(2, 8)}`;
    if (control && !control.id) control.id = controlId;
    return h('div', { class: 'field' }, h('label', { for: controlId }, label), control, hint ? h('span', { class: 'hint' }, hint) : null, error ? h('span', { class: 'err', role: 'alert' }, error) : null);
  };

  ui.modal = function modal({ title, content, actions = [], wide = false, onClose }) {
    const previous = document.activeElement;
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); if (previous && previous.focus) previous.focus(); if (onClose) onClose(); };
    const onKey = event => { if (event.key === 'Escape') close(); };
    const footer = actions.length ? h('footer', null, actions.map(action => h('button', {
      class: `btn ${action.kind || ''}`, type: 'button', disabled: action.disabled,
      onclick: async event => { const btn = event.currentTarget; btn.disabled = true; try { const keepOpen = await action.onClick(close, btn); if (keepOpen) btn.disabled = false; } catch (error) { btn.disabled = false; ui.toast(error.message, 'bad'); } }
    }, action.label))) : null;
    const back = h('div', { class: 'modal-back', onmousedown: event => { if (event.target === back) close(); } },
      h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('header', null, h('h2', null, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, MM.icon('x'))),
        h('div', { class: 'body' }, content), footer));
    document.body.appendChild(back);
    document.addEventListener('keydown', onKey);
    const focusable = back.querySelector('input,select,textarea,button.btn');
    if (focusable) focusable.focus();
    return { close, el: back };
  };

  ui.confirm = ({ title, message, confirmLabel = 'Confirm', danger = false }) => new Promise(resolve => {
    let settled = false;
    const done = value => { if (!settled) { settled = true; resolve(value); } };
    ui.modal({
      title, content: h('p', null, message), onClose: () => done(false),
      actions: [
        { label: 'Cancel', onClick: close => { close(); } },
        { label: confirmLabel, kind: danger ? 'danger' : 'primary', onClick: close => { done(true); close(); } }
      ]
    });
  });

  ui.pager = function pager(pagination, go) {
    if (!pagination || pagination.total === 0) return null;
    const { page, limit, total, pages } = pagination;
    const first = (page - 1) * limit + 1, last = Math.min(total, page * limit);
    return h('div', { class: 'pager' },
      h('span', null, `${first}–${last} of ${total}`),
      h('div', { class: 'btns' },
        h('button', { class: 'btn sm', type: 'button', disabled: page <= 1, onclick: () => go(page - 1), 'aria-label': 'Previous page' }, MM.icon('left'), 'Prev'),
        h('button', { class: 'btn sm', type: 'button', disabled: page >= pages, onclick: () => go(page + 1), 'aria-label': 'Next page' }, 'Next', MM.icon('right'))));
  };

  // Shows a server validation message on a form, or a toast for anything else.
  ui.showError = (error, slot) => { if (slot) { slot.textContent = error.message; slot.hidden = false; } else ui.toast(error.message, 'bad'); };

  /* ---------- labels shared by several screens ---------- */
  MM.STATUS = { new: ['New', 'new'], confirmed: ['Confirmed', 'info'], processing: ['Processing', 'warn'], dispatched: ['Shipped', 'info'], delivered: ['Delivered', 'ok'], cancelled: ['Cancelled', 'bad'] };
  MM.PAYMENT = { pay_on_delivery: ['Pay on delivery', 'plain'], pending: ['Awaiting M-Pesa', 'warn'], awaiting_delivery_confirmation: ['Awaiting confirmation', 'warn'], paid: ['Paid', 'ok'] };
  MM.statusBadge = status => { const [label, kind] = MM.STATUS[status] || [status, '']; return ui.badge(label, kind); };
  MM.paymentBadge = status => { const [label, kind] = MM.PAYMENT[status] || [status, '']; return ui.badge(label, kind); };
  MM.NEXT_STATUS = { new: 'confirmed', confirmed: 'processing', processing: 'dispatched', dispatched: 'delivered' };

  /* ---------- router ---------- */
  const routes = [];
  let renderToken = 0;
  MM.route = function route(pattern, def) {
    const names = [];
    const regex = new RegExp('^' + pattern.replace(/:[a-z]+/gi, match => { names.push(match.slice(1)); return '([^/]+)'; }) + '/?$');
    routes.push({ regex, names, def });
  };
  MM.location = function location() {
    const raw = window.location.hash.replace(/^#/, '') || '/';
    const [path, search = ''] = raw.split('?');
    return { path, query: Object.fromEntries(new URLSearchParams(search)) };
  };
  MM.go = (path, query) => { const qs = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== '' && v != null)).toString(); window.location.hash = path + (qs ? `?${qs}` : ''); };
  // Updates the query string of the current page without adding history entries, then re-renders it.
  MM.setQuery = function setQuery(partial) {
    const { path, query } = MM.location();
    const next = { ...query, ...partial };
    Object.keys(next).forEach(key => { if (next[key] === '' || next[key] == null) delete next[key]; });
    const qs = new URLSearchParams(next).toString();
    window.history.replaceState(null, '', `#${path}${qs ? `?${qs}` : ''}`);
    MM.render();
  };

  MM.render = async function render() {
    const root = document.getElementById('view');
    if (!root) return;
    const token = ++renderToken;
    const { path, query } = MM.location();
    if (MM.cleanup) { try { MM.cleanup(); } catch { /* ignore */ } MM.cleanup = null; }
    root.setAttribute('aria-busy', 'true');
    const finishLoading = () => { if (token === renderToken) root.removeAttribute('aria-busy'); };
    let match = null, params = {};
    for (const entry of routes) {
      const result = entry.regex.exec(path);
      if (result) { match = entry; entry.names.forEach((name, index) => { params[name] = decodeURIComponent(result[index + 1]); }); break; }
    }
    root.replaceChildren(ui.skeleton());
    if (MM.shell && MM.shell.highlight) MM.shell.highlight(path);
    if (!match) { finishLoading(); root.replaceChildren(ui.empty('Page not found', 'The page you asked for does not exist.')); return; }
    const { def } = match;
    if (def.permission && !MM.session.can(def.permission)) { finishLoading(); root.replaceChildren(ui.empty('Not available', 'Your account does not have access to this page.')); return; }
    if (def.roles && !def.roles.includes((MM.session.user() || {}).role)) { finishLoading(); root.replaceChildren(ui.empty('Not available', 'Your account does not have access to this page.')); return; }
    document.title = `${def.title || 'Admin'} · M&M Luxe House`;
    const ctx = { params, query, alive: () => token === renderToken, onCleanup: fn => { MM.cleanup = fn; } };
    try {
      const view = await def.render(ctx);
      finishLoading();
      if (ctx.alive()) { root.replaceChildren(view); window.scrollTo(0, 0); }
    } catch (error) {
      finishLoading();
      if (ctx.alive() && error.status !== 401) root.replaceChildren(ui.errorBox(error, () => MM.render()));
    }
  };
})();
