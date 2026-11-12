const CART_KEY = 'mmLuxeCart';
const THEME_KEY = 'mmLuxeTheme';
const LOGO_LIGHT = 'assets/images/mm-luxe-house-logo.png';
const LOGO_DARK = 'assets/images/mm-luxe-house-logo-dark.png';
let cart = [];

try { cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { cart = []; }
cart = cart.filter(item => getProductById(item.id) && item.qty > 0).map(item => ({ ...item, key: item.key || `${item.id}-${item.color || 'Default'}-${item.model || 'Standard'}`, color: item.color || 'Default', model: item.model || 'Standard' }));

function productCard(product) {
  const availability = product.available ? '<span class="product-availability">In stock</span>' : '<span class="product-availability sold-out">Coming soon</span>';
  return `<article class="product-card"><a class="product-image" href="product.html?id=${product.id}" aria-label="View ${product.name}"><img src="${product.image}" alt="${product.name}" loading="lazy"><span class="product-tag">${product.tag}</span></a><div class="product-info"><span class="product-category">${product.category}</span><h3><a href="product.html?id=${product.id}">${product.name}</a></h3><div class="product-meta"><span class="product-price">${formatMoney(product.price)}</span>${availability}</div><div class="product-actions"><a href="product.html?id=${product.id}" class="card-link">View details</a>${product.available ? `<button class="quick-add" data-add="${product.id}" aria-label="Add ${product.name} to bag">Add</button>` : ''}</div></div></article>`;
}

function saveCart() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); renderCart(); document.dispatchEvent(new CustomEvent('mm-luxe-cart-updated')); }
function addToCart(id, options = {}) { const product = getProductById(id); if (!product || !product.available) return; const color = options.color || product.colors[0]; const model = options.model || product.models[0]; const key = `${product.id}-${color}-${model}`; const existing = cart.find(item => item.key === key); if (existing) existing.qty += 1; else cart.push({ id: product.id, key, color, model, qty: 1 }); saveCart(); showToast(`${product.name} added to your bag`); }
function changeQuantity(key, amount) { const item = cart.find(entry => entry.key === key); if (!item) return; item.qty += amount; if (item.qty <= 0) cart = cart.filter(entry => entry.key !== key); saveCart(); }
function cartSubtotal() { return cart.reduce((total, item) => total + (getProductById(item.id)?.price || 0) * item.qty, 0); }
function cartDelivery(subtotal) { return subtotal ? 350 : 0; }

function renderCart() {
  const itemCount = cart.reduce((total, item) => total + item.qty, 0); const subtotal = cartSubtotal(); const delivery = cartDelivery(subtotal);
  document.querySelectorAll('[data-cart-count]').forEach(element => { element.textContent = itemCount; });
  document.querySelectorAll('[data-drawer-count]').forEach(element => { element.textContent = `(${itemCount})`; });
  document.querySelectorAll('[data-cart-subtotal]').forEach(element => { element.textContent = formatMoney(subtotal); });
  document.querySelectorAll('[data-cart-delivery]').forEach(element => { element.textContent = formatMoney(delivery); });
  document.querySelectorAll('[data-cart-total]').forEach(element => { element.textContent = formatMoney(subtotal + delivery); });
  document.querySelectorAll('[data-cart-items]').forEach(container => {
    container.innerHTML = cart.length ? cart.map(item => { const product = getProductById(item.id); return `<div class="cart-row"><img src="${product.image}" alt="${product.name}"><div><h4>${product.name}</h4><p>${item.color} · ${item.model}</p><strong>${formatMoney(product.price)}</strong><div class="qty-controls"><button data-cart-change="-1" data-cart-key="${item.key}" aria-label="Decrease quantity">−</button><span>${item.qty}</span><button data-cart-change="1" data-cart-key="${item.key}" aria-label="Increase quantity">+</button></div></div><button class="remove-item" data-cart-remove="${item.key}" aria-label="Remove ${product.name}">×</button></div>`; }).join('') : '<div class="empty-cart"><span>✧</span><h4>Your bag is waiting.</h4><p>Find a detail that feels like you.</p><a href="products.html" class="btn btn-primary">Explore products <span>↗</span></a></div>';
  });
}

function openCart() { const drawer = document.querySelector('[data-cart-drawer]'); const backdrop = document.querySelector('[data-drawer-backdrop]'); if (!drawer || !backdrop) return; drawer.classList.add('open'); backdrop.classList.add('show'); drawer.setAttribute('aria-hidden', 'false'); document.body.classList.add('cart-open'); }
function closeCart() { const drawer = document.querySelector('[data-cart-drawer]'); const backdrop = document.querySelector('[data-drawer-backdrop]'); if (!drawer || !backdrop) return; drawer.classList.remove('open'); backdrop.classList.remove('show'); drawer.setAttribute('aria-hidden', 'true'); document.body.classList.remove('cart-open'); }
let toastTimer;
function showToast(message) { const toast = document.querySelector('[data-toast]'); if (!toast) return; toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2400); }
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  document.querySelectorAll('[data-theme-toggle]').forEach(button => {
    button.setAttribute('aria-label', theme === 'dark' ? 'Use light mode' : 'Use dark mode');
    button.textContent = theme === 'dark' ? '☀' : '◐';
  });
  const logoSrc = theme === 'dark' ? LOGO_DARK : LOGO_LIGHT;
  document.querySelectorAll('[data-theme-logo]').forEach(img => { img.src = logoSrc; });
  document.querySelectorAll('[data-footer-logo]').forEach(img => { img.src = logoSrc; });
}

function setupLiveWatch() {
  const liveWatch = document.querySelector('[data-live-watch]'); if (!liveWatch) return;
  const hands = { hour: liveWatch.querySelector('.watch-hand-hour'), minute: liveWatch.querySelector('.watch-hand-minute'), second: liveWatch.querySelector('.watch-hand-second') };
  const updateLiveWatch = () => { const now = new Date(); const seconds = now.getSeconds() + now.getMilliseconds() / 1000; const minutes = now.getMinutes() + seconds / 60; const hours = (now.getHours() % 12) + minutes / 60; hands.hour.style.setProperty('--rotation', `${hours * 30}deg`); hands.minute.style.setProperty('--rotation', `${minutes * 6}deg`); hands.second.style.setProperty('--rotation', `${seconds * 6}deg`); liveWatch.setAttribute('aria-label', `Local time ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`); requestAnimationFrame(updateLiveWatch); };
  requestAnimationFrame(updateLiveWatch);
}

document.addEventListener('click', event => {
  const addButton = event.target.closest('[data-add]'); if (addButton) addToCart(Number(addButton.dataset.add));
  if (event.target.closest('[data-open-cart]')) { event.preventDefault(); openCart(); }
  if (event.target.closest('[data-close-cart]') || event.target.closest('[data-drawer-backdrop]')) closeCart();
  const quantityButton = event.target.closest('[data-cart-change]'); if (quantityButton) changeQuantity(quantityButton.dataset.cartKey, Number(quantityButton.dataset.cartChange));
  const removeButton = event.target.closest('[data-cart-remove]'); if (removeButton) { cart = cart.filter(item => item.key !== removeButton.dataset.cartRemove); saveCart(); }
  if (event.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  if (event.target.closest('[data-menu-toggle]')) { const nav = document.querySelector('[data-main-nav]'); const open = nav.classList.toggle('open'); event.target.closest('[data-menu-toggle]').setAttribute('aria-expanded', String(open)); }
  if (event.target.closest('[data-close-search]')) document.querySelector('[data-search-panel]')?.classList.remove('open');
});

document.querySelectorAll('[data-product-grid]').forEach(grid => { const limit = Number(grid.dataset.productLimit || products.length); const set = grid.dataset.productSet === 'bestsellers' ? products.filter(product => product.tag === 'BESTSELLER' || product.tag === 'EDITOR’S PICK') : products; grid.innerHTML = set.slice(0, limit).map(productCard).join(''); });
document.querySelectorAll('[data-home-category]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); window.location.href = `products.html?category=${encodeURIComponent(link.dataset.homeCategory)}`; }));
document.querySelectorAll('[data-search-toggle]').forEach(button => button.addEventListener('click', () => { const panel = document.querySelector('[data-search-panel]'); panel?.classList.add('open'); panel?.querySelector('input')?.focus(); }));
document.querySelectorAll('[data-global-search]').forEach(input => input.addEventListener('keydown', event => { if (event.key === 'Enter') window.location.href = `products.html?q=${encodeURIComponent(input.value.trim())}`; }));
document.querySelectorAll('[data-order-whatsapp]').forEach(button => button.addEventListener('click', () => { if (!cart.length) { showToast('Your bag is empty'); return; } const lines = cart.map(item => { const product = getProductById(item.id); return `${item.qty}× ${product.name} (${item.color}, ${item.model})`; }); const message = encodeURIComponent(`Hello M&M Luxe House, I would like to order:\n${lines.join('\n')}\n\nTotal: ${formatMoney(cartSubtotal() + cartDelivery(cartSubtotal()))}`); window.open(`https://wa.me/254790056640?text=${message}`, '_blank', 'noopener'); }));

document.querySelectorAll('[data-year]').forEach(element => { element.textContent = new Date().getFullYear(); });
setTheme(localStorage.getItem(THEME_KEY) || 'light'); setupLiveWatch(); renderCart();
