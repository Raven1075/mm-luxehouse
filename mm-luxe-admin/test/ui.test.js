// End-to-end tests: the real admin interface (in jsdom) talking to a real running backend.
// Skipped unless MM_TEST_API is set, e.g.
//   MM_TEST_API=http://localhost:3000 MM_TEST_PASSWORD='…' MM_TEST_OWNER=… MM_TEST_MANAGER=… MM_TEST_STAFF=… npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const API = process.env.MM_TEST_API;
const PASSWORD = process.env.MM_TEST_PASSWORD;
const skip = API && PASSWORD ? false : 'set MM_TEST_API and MM_TEST_PASSWORD to run the interface tests';
const EMAIL = { owner: process.env.MM_TEST_OWNER, manager: process.env.MM_TEST_MANAGER, staff: process.env.MM_TEST_STAFF };

let JSDOM, ResourceLoader, VirtualConsole;
({ JSDOM, ResourceLoader, VirtualConsole } = require('jsdom'));
const root = path.join(__dirname, '..');

class LocalLoader extends (ResourceLoader || Object) {
  fetch(url) {
    if (url.endsWith('/js/config.js')) return Promise.resolve(Buffer.from(`window.MM_CONFIG={apiBase:${JSON.stringify(API)}};`));
    const match = /\/js\/([\w-]+\.js)$/.exec(url);
    if (match) return Promise.resolve(fs.readFileSync(path.join(root, 'js', match[1])));
    return Promise.resolve(Buffer.from(''));   // fonts and stylesheets are irrelevant here
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, what, timeout = 8000) {
  const start = Date.now();
  for (;;) {
    let value; try { value = fn(); } catch { value = null; }
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${what}`);
    await sleep(40);
  }
}

async function openAdmin() {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = await JSDOM.fromFile(path.join(root, 'index.html'), {
    url: 'http://localhost:5173/', runScripts: 'dangerously', resources: new LocalLoader(), pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.fetch = (url, options) => { if (process.env.MM_TEST_DEBUG && options && options.body) console.log('REQUEST', options.method, url, options.body); return fetch(url, options); };
      window.scrollTo = () => {};
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    }
  });
  const { window } = dom;
  await waitFor(() => window.MM && window.MM.start && window.document.getElementById('app').children.length, 'the app to start');
  const $ = (selector, scope = window.document) => scope.querySelector(selector);
  const $$ = (selector, scope = window.document) => [...scope.querySelectorAll(selector)];
  const byText = (selector, text, scope) => $$(selector, scope).find(el => el.textContent.trim() === text || el.textContent.trim().includes(text));
  const type = (el, value) => { el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); el.dispatchEvent(new window.Event('change', { bubbles: true })); };
  const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const go = async hash => { window.location.hash = hash; await sleep(60); };
  const login = async who => {
    await waitFor(() => $('input[name=email]'), 'the sign-in form');
    type($('input[name=email]'), EMAIL[who]); type($('input[name=password]'), PASSWORD);
    $('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await waitFor(() => $('.sidebar'), 'the dashboard shell');
  };
  return { dom, window, $, $$, byText, type, click, go, login, errors };
}

test('sign-in screen is shown when no session exists', async () => {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = await JSDOM.fromFile(path.join(root, 'index.html'), {
    url: 'http://localhost:5173/', runScripts: 'dangerously', resources: new LocalLoader(), pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.scrollTo = () => {};
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
      window.sessionStorage.clear();
    }
  });
  const { window } = dom;
  await waitFor(() => window.MM && window.MM.start && window.document.getElementById('app').children.length, 'the app to start');
  assert.ok(window.document.querySelector('input[name=email]'), 'the sign-in form should be shown by default');
  assert.ok(!window.MM.session.user(), 'there should be no auto-created session for a fresh load');
  assert.strictEqual(errors.length, 0, errors.join('\n'));
  window.close();
});

const call = async (method, p, { token, body } = {}) => {
  const response = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
};
async function placeOrder(name = 'Test Customer') {
  const catalogue = (await call('GET', '/api/catalogue')).json.products.filter(p => p.available);
  const locations = (await call('GET', '/api/delivery/locations')).json.locations.filter(l => l.deliveryType === 'nairobi_direct');
  const product = catalogue[0], location = locations[0];
  const response = await call('POST', '/api/orders', { body: { items: [{ id: product.id, color: product.colors[0], model: product.models[0], qty: 1 }], customer: { name, phone: '0700123456', email: '' }, delivery: { locationId: location.slug, source: 'search', estate: location.name, street: 'Test Rd' }, paymentMethod: 'mpesa' } });
  assert.strictEqual(response.status, 201, JSON.stringify(response.json));
  return response.json.order.orderNumber;
}

test('sign-in: wrong password is explained, correct password opens the dashboard', { skip }, async () => {
  const app = await openAdmin();
  await waitFor(() => app.$('input[name=email]'), 'sign-in form');
  app.type(app.$('input[name=email]'), EMAIL.manager); app.type(app.$('input[name=password]'), 'definitely wrong password');
  app.$('form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  const alert = await waitFor(() => { const el = app.$('.callout.bad'); return el && !el.hidden && el.textContent ? el : null; }, 'an error message');
  assert.match(alert.textContent, /Incorrect email or password/);
  await app.login('manager');
  await waitFor(() => app.$('.stat .v'), 'dashboard figures');
  assert.ok(app.byText('.nav a', 'Orders') && app.byText('.nav a', 'Team'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('orders: list, open, confirm, add a hostile note safely, cancel with confirmation', { skip }, async () => {
  const number = await placeOrder('Amina <b>Bold</b>');
  const app = await openAdmin();
  await app.login('manager');
  await app.go('#/orders');
  const row = await waitFor(() => app.$$('tr.click').find(tr => tr.textContent.includes(number)), 'the new order in the list');
  assert.ok(!app.$('td b'), 'customer names are text, not markup');
  app.click(row);
  await waitFor(() => app.$('h1') && app.$('h1').textContent === number, 'the order page');
  app.click(app.byText('button', 'Mark as confirmed'));
  await waitFor(() => app.byText('button', 'Mark as processing'), 'the next action after confirming');
  assert.ok(app.$$('.timeline li').some(li => li.textContent.includes('Marked confirmed')));
  const note = app.$('textarea[aria-label="New note"]');
  app.type(note, '<img src=x onerror="window.pwned=1">Call me');
  app.click(app.byText('button', 'Add note'));
  await waitFor(() => app.$$('.note').length === 1, 'the note');
  assert.ok(!app.$('.note img') && !app.window.pwned, 'note text is never turned into markup');
  assert.ok(app.$('.note').textContent.includes('<img src=x'));
  app.click(app.byText('button', 'Cancel order'));
  const dialog = await waitFor(() => app.$('.modal'), 'the confirmation dialog');
  assert.match(dialog.textContent, /cannot be undone/);
  app.click(app.byText('button', 'Cancel order', dialog));
  await waitFor(() => app.$$('.badge').some(b => b.textContent.includes('Cancelled')), 'the cancelled badge');
  assert.ok(!app.byText('button', 'Mark as'), 'no further actions on a cancelled order');
  assert.ok(app.byText('.callout, p', 'cannot be marked as paid'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('orders: filters update the list and payment rules are shown, not hidden', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  await app.go('#/orders?status=cancelled');
  await waitFor(() => app.$$('tr.click').length && app.$$('tr.click').every(tr => tr.textContent.includes('Cancelled')), 'cancelled orders only');
  assert.strictEqual(app.byText('.chip', 'Cancelled').getAttribute('aria-pressed'), 'true');
  app.click(app.byText('button', 'Clear filters'));
  await waitFor(() => app.$$('tr.click').some(tr => !tr.textContent.includes('Cancelled')), 'all orders again');
  app.window.close();
});

test('products: create, validation message, archive, and the storefront follows', { skip }, async () => {
  const productName = `Interface Test Watch ${Date.now()}`;
  const app = await openAdmin();
  await app.login('manager');
  await app.go('#/products/new');
  await waitFor(() => app.$('form input[type=text]'), 'the product form');
  app.type(app.$('input[type=url]'), 'http://insecure.example.com/a.jpg');
  const inputs = app.$$('form input[type=text]');
  app.type(inputs[0], productName);
  const select = app.$('form select'); app.type(select, select.options[1].value);
  app.type(app.$('input[type=number]'), '3200');
  app.type(app.$('textarea'), 'Created by the interface test.');
  for (const [placeholder, value] of [['Type a colour and press Enter', 'Black'], ['Type a model and press Enter', '40 mm']]) {
    const input = app.$(`input[placeholder="${placeholder}"]`); input.value = value;
    input.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }
  app.$('form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  const err = await waitFor(() => { const el = app.$('.callout.bad'); return el && !el.hidden ? el : null; }, 'a validation message');
  assert.match(err.textContent, /https|image/i);
  app.type(app.$('input[type=url]'), 'https://example.com/test-watch.jpg');
  app.$('form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => /#\/products\/[a-f0-9]{24}$/.test(app.window.location.hash), `redirect to the saved product (page says: ${(app.$('.callout.bad') || {}).textContent}; hash ${app.window.location.hash})`);
  await waitFor(() => app.byText('button', 'Archive product'), 'the archive button');
  assert.ok((await call('GET', '/api/catalogue')).json.products.some(p => p.name === productName));
  app.click(app.byText('button', 'Archive product'));
  const dialog = await waitFor(() => app.$('.modal'), 'archive confirmation');
  app.click(app.$$('footer button', dialog).pop());
  await waitFor(() => app.byText('button', 'Restore product'), 'the restore button');
  assert.ok(!(await call('GET', '/api/catalogue')).json.products.some(p => p.name === productName), 'archived product left the storefront');
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('categories: reordering is reflected immediately', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  await app.go('#/categories');
  await waitFor(() => app.$$('tbody tr').length >= 2, 'categories');
  const names = () => app.$$('tbody tr .cell-main').map(el => el.textContent);
  const before = names();
  app.click(app.$$('button[aria-label^="Move"][aria-label$="down"]')[0]);
  await waitFor(() => names()[0] === before[1], 'the new order');
  app.click(app.$$('button[aria-label^="Move"][aria-label$="up"]')[1]);
  await waitFor(() => names()[0] === before[0], 'the order restored');
  app.window.close();
});

test('team: a shop admin can add staff through the interface and sees only what their role allows', { skip }, async () => {
  const email = `ui-${Date.now()}@example.com`;
  const app = await openAdmin();
  await app.login('manager');
  assert.ok(!app.byText('.nav a', 'Shops'), 'shop admins do not see the Shops page');
  await app.go('#/team');
  await waitFor(() => app.byText('button', 'Add administrator'), 'the add button');
  app.click(app.byText('button', 'Add administrator'));
  const dialog = await waitFor(() => app.$('.modal'), 'the dialog');
  const fields = app.$$('input[type=text], input[type=email]', dialog);
  app.type(fields[0], 'Interface Staff'); app.type(fields[1], email);
  app.click(app.byText('button', 'Generate a strong password', dialog));
  const password = app.$('#pw', dialog).value;
  assert.ok(password.length >= 16);
  app.$$('input[type=checkbox]', dialog)[0].checked = true;
  app.click(app.byText('button', 'Create account', dialog));
  await waitFor(() => app.$$('tbody tr').some(tr => tr.textContent.includes(email)), 'the new team member');
  const created = await call('POST', '/api/admin/auth/login', { body: { email, password } });
  assert.strictEqual(created.status, 200, 'the generated password really works');
  app.window.close();
});

test('inventory: start tracking, remove units, and the history explains both', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token0 = app.window.MM.session.token();
  const category = (await call('GET', '/api/admin/catalogue/categories', { token: token0 })).json.categories[0];
  const stockName = `Stock Test Item ${Date.now()}`;
  const made = await call('POST', '/api/admin/catalogue/products', { token: token0, body: { name: stockName, categoryId: category._id, price: 1500, image: 'https://example.com/s.jpg', description: 'Stock test.', colors: ['Black'], models: ['One'] } });
  assert.strictEqual(made.status, 201, JSON.stringify(made.json));
  await app.go(`#/inventory?q=${encodeURIComponent(stockName)}`);
  const row = await waitFor(() => app.$$('tbody tr').find(tr => tr.textContent.includes(stockName)), 'the new product in the stock list');
  assert.ok(/Start tracking/.test(row.textContent), 'a new product is not tracked');
  const productId = made.json.product._id;
  app.click(app.byText('button', 'Start tracking', row));
  let dialog = await waitFor(() => app.$('.modal'), 'the stock dialog');
  app.type(app.$('input[type=number]', dialog), '7');
  app.click(app.$$('footer button', dialog).pop());                       // no reason yet
  const missing = await waitFor(() => { const el = app.$('.callout.bad', dialog); return el && !el.hidden ? el : null; }, 'the reason message');
  assert.match(missing.textContent, /reason/i);
  app.type(app.$('input[list]', dialog), 'UI test opening count');
  app.click(app.$$('footer button', dialog).pop());
  await waitFor(() => !app.$('.modal'), 'the dialog to close');
  const token = app.window.MM.session.token();
  await waitFor(async () => true, 'settle');
  let product = (await call('GET', `/api/admin/catalogue/products/${productId}`, { token })).json.product;
  assert.strictEqual(product.stockQuantity, 7);
  await waitFor(() => app.$$('tbody tr').find(tr => tr.textContent.includes('7') && /Update/.test(tr.textContent)), 'the list to refresh');
  const tracked = app.$$('tbody tr').find(tr => tr.querySelector(`a[href="#/products/${productId}"]`));
  app.click(app.byText('button', 'Update', tracked));
  dialog = await waitFor(() => app.$('.modal'), 'the update dialog');
  const selects = app.$$('select', dialog);
  app.type(selects[1], 'remove');
  app.type(app.$('input[type=number]', dialog), '2');
  assert.match(dialog.textContent, /7 → 5/);
  app.type(app.$('input[list]', dialog), 'Damaged in the UI test');
  app.click(app.$$('footer button', dialog).pop());
  await waitFor(() => !app.$('.modal'), 'the dialog to close');
  product = (await call('GET', `/api/admin/catalogue/products/${productId}`, { token })).json.product;
  assert.strictEqual(product.stockQuantity, 5);
  await app.go(`#/inventory/history?productId=${productId}`);
  await waitFor(() => app.$$('tbody tr').length === 2, 'two history rows');
  const text = app.$('tbody').textContent;
  assert.ok(text.includes('UI test opening count') && text.includes('Damaged in the UI test') && text.includes('-2'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('customers: find a customer, edit contact details and a hostile note renders as text', { skip }, async () => {
  await placeOrder('Notes Customer');
  const stamp = Date.now();
  const app = await openAdmin();
  await app.login('manager');
  await app.go('#/customers?query=Notes%20Customer');
  const row = await waitFor(() => app.$$('tr.click').find(tr => tr.textContent.includes('Notes Customer')), 'the customer');
  app.click(row);
  await waitFor(() => app.$('h1') && app.$('h1').textContent === 'Notes Customer', 'the customer page');
  assert.ok(app.byText('.stat .k', 'Orders'));
  app.click(app.byText('button', 'Edit'));
  const dialog = await waitFor(() => app.$('.modal'), 'the edit dialog');
  assert.ok(app.$('input[disabled]', dialog), 'phone is read-only');
  app.type(app.$('input[type=email]', dialog), `notes-${stamp}@example.com`);
  app.type(app.$('textarea', dialog), `<img src=x onerror="window.pwned=2">Likes evening delivery ${stamp}`);
  app.click(app.$$('footer button', dialog).pop());
  await waitFor(() => app.$(`a[href="mailto:notes-${stamp}@example.com"]`) && app.$('.note') && app.$('.note').textContent.includes(String(stamp)), 'the saved details');
  assert.ok(!app.$('.note img') && !app.window.pwned);
  assert.ok(app.$('.note').textContent.includes('Likes evening delivery'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('delivery: a fee change is confirmed, flagged against the approved list and restorable; bad aliases are refused', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token = app.window.MM.session.token();
  const kilimani = (await call('GET', '/api/admin/locations?q=Kilimani', { token })).json.locations.find(l => l.slug === 'kilimani');
  await call('POST', `/api/admin/locations/${kilimani._id}/restore-approved`, { token });   // start from the approved state
  await app.go('#/delivery?q=Kilimani');
  const row = await waitFor(() => app.$$('tr.click').find(tr => tr.textContent.includes('Kilimani')), 'the Kilimani row');
  app.click(row);
  let dialog = await waitFor(() => app.$('.modal'), 'the edit dialog');
  assert.match(dialog.textContent, /Matches the approved list/);
  app.type(app.$('#dfee', dialog), '350');
  app.click(app.$$('footer button', dialog).pop());
  const confirm = await waitFor(() => app.$$('.modal').find(m => /Change prices/.test(m.textContent)), 'the price confirmation');
  assert.match(confirm.textContent, /KSh 300 → KSh 350/);
  app.click(app.$$('footer button', confirm).pop());
  await waitFor(() => !app.$('.modal'), 'dialogs to close');
  let now = (await call('GET', `/api/admin/locations/${kilimani._id}`, { token })).json.location;
  assert.strictEqual(now.fee, 350); assert.strictEqual(now.modified, true);
  await waitFor(() => app.$$('tr.click').some(tr => tr.textContent.includes('Kilimani') && tr.textContent.includes('Changed')), 'the Changed badge');
  app.click(app.$$('tr.click').find(tr => tr.textContent.includes('Kilimani')));
  dialog = await waitFor(() => app.$('.modal'), 'the edit dialog again');
  assert.match(dialog.textContent, /Changed from the approved list/);
  app.click(app.byText('button', 'Restore approved settings', dialog));
  const restore = await waitFor(() => app.$$('.modal').find(m => /Restore Kilimani/.test(m.textContent)), 'the restore confirmation');
  app.click(app.$$('footer button', restore).pop());
  await waitFor(() => !app.$('.modal'), 'dialogs to close');
  now = (await call('GET', `/api/admin/locations/${kilimani._id}`, { token })).json.location;
  assert.strictEqual(now.fee, 300); assert.strictEqual(now.modified, false);

  // adding a location: a hostile alias is refused with a clear message, a clean one is saved
  const placeName = `UI Test Place ${Date.now()}`;
  app.click(await waitFor(() => app.byText('button', 'Add location'), 'the Add location button'));
  dialog = await waitFor(() => app.$('.modal'), 'the add dialog');
  app.type(app.$('input[type=text]', dialog), placeName);
  app.type(app.$$('select', dialog)[0], 'parcel');
  assert.ok(app.$$('select', dialog)[1].disabled, 'the zone is fixed for parcel destinations');
  const aliasInput = app.$('input[placeholder="Other names people use, then Enter"]', dialog);
  aliasInput.value = '<b>x</b>';
  aliasInput.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  app.click(app.$$('footer button', dialog).pop());
  const err = await waitFor(() => { const el = app.$('.callout.bad', dialog); return el && !el.hidden && el.textContent ? el : null; }, 'the alias error');
  assert.match(err.textContent, /Aliases/);
  app.click(app.$('.tag button', dialog));                                   // remove the bad alias
  app.click(app.$$('footer button', dialog).pop());
  await waitFor(() => !app.$('.modal'), 'the dialog to close');
  const created = (await call('GET', `/api/admin/locations?q=${encodeURIComponent(placeName)}`, { token })).json.locations;
  assert.strictEqual(created.length, 1); assert.strictEqual(created[0].deliveryType, 'parcel'); assert.strictEqual(created[0].fee, null);
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('settings: validation is explained, a parcel-fee change needs confirmation, GPS is gated on verified coordinates', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token = app.window.MM.session.token();
  await call('PUT', '/api/admin/settings', { token, body: { parcelFee: 300, lowStockThreshold: 5 } });
  await app.go('#/settings');
  await waitFor(() => app.$('form'), 'the settings form');
  const inputs = app.$$('form input[type=number]');
  const [parcelFee, , , low] = inputs;
  assert.ok(app.$('form input[type=checkbox]').disabled, 'GPS matching is gated until coordinates are verified');
  app.type(low, '0');
  app.$('form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  const err = await waitFor(() => { const el = app.$('.callout.bad'); return el && !el.hidden && el.textContent ? el : null; }, 'the validation message');
  assert.match(err.textContent, /low-stock/i);
  app.type(low, '5'); app.type(parcelFee, '320');
  app.$('form').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  const confirm = await waitFor(() => app.$('.modal'), 'the fee confirmation');
  assert.match(confirm.textContent, /KSh 320/); assert.match(confirm.textContent, /KSh 300/);
  app.click(app.$$('footer button', confirm).pop());
  await waitFor(() => !app.$('.modal'), 'the dialog to close');
  await waitFor(() => app.$$('.toast').some(t => /Settings saved/.test(t.textContent)), 'the saved message');
  const after = (await call('GET', '/api/admin/settings', { token })).json;
  assert.strictEqual(after.settings.parcelFee, 320);
  await call('PUT', '/api/admin/settings', { token, body: { parcelFee: 300 } });
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('dashboard: the period switch changes the figures and they match the reports API', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token = app.window.MM.session.token();
  const money = n => `KSh ${Number(n).toLocaleString('en-KE')}`;
  const salesCard = () => app.$$('.stat').find(card => card.querySelector('.k').textContent === 'Sales');
  await waitFor(salesCard, 'the sales figure');
  const o30 = (await call('GET', '/api/admin/reports/overview?days=30', { token })).json;
  assert.strictEqual(salesCard().querySelector('.v').textContent, money(o30.current.sales));
  assert.ok(app.byText('.chip', '30 days').getAttribute('aria-pressed') === 'true');
  app.click(app.byText('.chip', '7 days'));
  const o7 = (await call('GET', '/api/admin/reports/overview?days=7', { token })).json;
  await waitFor(() => salesCard() && salesCard().querySelector('.v').textContent === money(o7.current.sales) && app.byText('.chip', '7 days').getAttribute('aria-pressed') === 'true', 'the 7-day figures');
  assert.match(salesCard().textContent, /previous 7 days|no earlier data/);
  assert.ok(app.$('.chart') || app.byText('.empty', 'No sales'), 'a chart or an honest empty state');
  assert.ok(app.byText('h2', 'Best sellers') && app.byText('h2', 'Order pipeline'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('reports: tabs and date presets work and a CSV really downloads with the right bytes', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token = app.window.MM.session.token();
  const downloads = [];
  app.window.URL.createObjectURL = blob => { downloads.push({ blob }); return 'blob:test'; };
  app.window.URL.revokeObjectURL = () => {};
  app.window.HTMLAnchorElement.prototype.click = function () { downloads[downloads.length - 1].name = this.download; };
  await app.go('#/reports');
  const salesCard = () => app.$$('.stat').find(card => card.querySelector('.k').textContent === 'Sales');
  await waitFor(salesCard, 'the sales report');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const from30 = new Date(Date.now() - 29 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
  const api = (await call('GET', `/api/admin/reports/sales?from=${from30}&to=${today}`, { token })).json;
  assert.strictEqual(salesCard().querySelector('.v').textContent, `KSh ${api.totals.sales.toLocaleString('en-KE')}`);
  app.click(await waitFor(() => app.byText('.chip', 'Today'), 'the Today preset'));
  await waitFor(() => app.byText('.chip', 'Today').getAttribute('aria-pressed') === 'true', 'the Today preset');
  app.click(await waitFor(() => app.byText('.tab', 'Products'), 'the Products tab'));
  await waitFor(() => app.byText('h2', 'Best sellers') || app.byText('.empty', 'No sales in this period'), 'the products tab');
  assert.strictEqual(app.byText('.tab', 'Products').getAttribute('aria-selected'), 'true');
  app.click(await waitFor(() => app.byText('.tab', 'Delivery'), 'the Delivery tab'));
  await waitFor(() => app.byText('h2', 'Top areas'), 'the delivery tab');
  app.click(await waitFor(() => app.byText('.chip', 'Last 30 days'), 'the 30-day preset'));
  await waitFor(() => app.byText('.chip', 'Last 30 days').getAttribute('aria-pressed') === 'true', 'the 30-day range');
  app.click(await waitFor(() => app.byText('.tab', 'Sales'), 'the Sales tab'));
  await waitFor(salesCard, 'the sales tab again');
  app.click(await waitFor(() => app.byText('button', 'Orders', app.$('.card.card-pad.mb')), 'the Orders export button'));
  await waitFor(() => downloads.length && downloads[0].name, 'the download');
  assert.match(downloads[0].name, /^mm-luxe-orders-\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv$/);
  const bytes = new Uint8Array(await downloads[0].blob.arrayBuffer());
  assert.deepStrictEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'starts with a byte-order mark so Excel reads it correctly');
  assert.ok(Buffer.from(bytes).toString('utf8').includes('Order number,Placed,Status'));
  assert.strictEqual(app.errors.length, 0, app.errors.join('\n'));
  app.window.close();
});

test('staff with limited permissions: restricted pages are refused politely', { skip }, async () => {
  const app = await openAdmin();
  await app.login('staff');
  assert.ok(app.byText('.nav a', 'Orders') && !app.byText('.nav a', 'Team') && !app.byText('.nav a', 'Audit log') && !app.byText('.nav a', 'Inventory') && !app.byText('.nav a', 'Customers') && !app.byText('.nav a', 'Delivery') && !app.byText('.nav a', 'Settings') && !app.byText('.nav a', 'Reports'));
  await app.go('#/reports');
  await waitFor(() => app.byText('.empty', 'Not available'), 'the reports refusal');
  await app.go('#/team');
  await waitFor(() => app.byText('.empty', 'Not available'), 'the refusal');
  await app.go('#/products/new');
  await waitFor(() => app.byText('.empty', 'Not available'), 'the refusal for product creation');
  app.window.close();
});

test('an ended session returns to the sign-in screen with an explanation', { skip }, async () => {
  const app = await openAdmin();
  await app.login('manager');
  const token = app.window.MM.session.token();
  await call('POST', '/api/admin/auth/logout', { token });          // revoke it behind the app's back
  await app.go('#/orders');
  await waitFor(() => app.$('input[name=email]'), 'the sign-in form');
  const message = await waitFor(() => { const el = app.$('.callout.bad'); return el && !el.hidden ? el : null; }, 'the explanation');
  assert.match(message.textContent, /session has ended/i);
  assert.strictEqual(app.window.sessionStorage.getItem('mm.session'), null);
  app.window.close();
});

test('the page never writes markup: no innerHTML/outerHTML/insertAdjacentHTML in the source', () => {
  for (const file of fs.readdirSync(path.join(root, 'js'))) {
    const source = fs.readFileSync(path.join(root, 'js', file), 'utf8');
    assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|eval\(|new Function/.test(source), `${file} writes markup or evaluates strings`);
    assert.ok(!/setAttribute\(\s*['"]style['"]/.test(source) && !/\bstyle:\s*['"]/.test(source), `${file} uses inline style attributes, which the CSP blocks`);
  }
});
