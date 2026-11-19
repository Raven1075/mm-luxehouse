const CART_KEY = 'mmLuxeCart';
const THEME_KEY = 'mmLuxeTheme';
const SHOP_LOCATION_KEY = 'mmLuxeShopLocation';
const DEFAULT_SHOP_LOCATION = { latitude: -1.2861188290694032, longitude: 36.82796944944095 };
const LOGO_LIGHT = 'assets/images/mm-luxe-house-logo.png';
const LOGO_DARK = 'assets/images/mm-luxe-house-logo-dark.png';
let cart = [];

try { cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { cart = []; }
// Keep saved cart rows until the async catalogue request completes; the
// homepage uses a compact payload, but it still contains everything cart needs.
cart = cart.filter(item => item && Number.isFinite(Number(item.id)) && Number(item.qty) > 0)
  .map(item => ({ ...item, id: Number(item.id), qty: Number(item.qty) }));

function variantFor(product, name) { return product.variationsEnabled ? product.variants.find(variant => variant.name === name) || null : null; }
function productPrice(product, variantName) { return Number(variantFor(product, variantName)?.salePrice ?? product.salePrice); }
function productPriceMarkup(product) {
  const sale = product.salePrice, regular = product.regularPrice;
  return product.hasDiscount
    ? `<span class="sale-price">${formatMoney(sale)}</span> <s class="regular-price">${formatMoney(regular)}</s>`
      + `<span class="discount-badge">-${product.discountPercentage}% OFF</span>`
    : formatMoney(sale);
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }

function productCard(product) {
  const availability = product.available ? '<span class="product-availability">In stock</span>' : '<span class="product-availability sold-out">Coming soon</span>';
  const images = [...new Set(product.images?.length ? product.images : [product.image].filter(Boolean))];
  const labelNames = { best_selling: 'BEST SELLERS', new: 'NEW', limited: 'LIMITED', hot_deals: 'HOT DEALS' };
  const labelValues = [...(product.labels || []).map(label => labelNames[label]).filter(Boolean), ...(product.customLabels || [])]
    .filter((label, index, all) => all.findIndex(item => item.toLowerCase() === label.toLowerCase()) === index);
  const labels = labelValues.map(label => `<span class="product-label">${escapeHtml(label)}</span>`).join('');
  const normaliseBadge = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const legacyTag = String(product.tag || '').trim();
  const tagKey = normaliseBadge(legacyTag);
  const legacyMetadata = [product.category, product.gender, product.attributes?.audience].some(value => {
    const metadataKey = normaliseBadge(value);
    return metadataKey && tagKey && (metadataKey === tagKey || metadataKey.includes(tagKey) || tagKey.includes(metadataKey));
  });
  const tagMarkup = !labelValues.length && legacyTag && !legacyMetadata ? `<span class="product-tag">${escapeHtml(legacyTag)}</span>` : '';
  return `<article class="product-card"><a class="product-image" data-images="${escapeHtml(JSON.stringify(images))}" href="product.html?id=${product.id}" aria-label="View ${escapeHtml(product.name)}"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy" decoding="async">${tagMarkup}${labels ? `<span class="product-labels">${labels}</span>` : ''}</a><div class="product-info"><h3><a href="product.html?id=${product.id}">${escapeHtml(product.name)}</a></h3><div class="product-meta"><span class="product-price">${productPriceMarkup(product)}</span>${availability}</div><div class="product-actions"><a href="product.html?id=${product.id}" class="card-link">View details</a>${product.available ? `<button class="quick-add" data-add="${product.id}" aria-label="Add ${escapeHtml(product.name)}" title="Add the first option to your bag">Add</button>` : ''}</div></div></article>`;
}

function productSkeletons(count = 4) {
  return Array.from({ length: count }, () => '<article class="product-card product-card-skeleton" aria-hidden="true"><div class="skeleton-block skeleton-image"></div><div class="product-info"><span class="skeleton-block skeleton-line short"></span><span class="skeleton-block skeleton-line"></span><span class="skeleton-block skeleton-line medium"></span><span class="skeleton-block skeleton-line short"></span></div></article>').join('');
}

function setupProductImageScroll(root = document) {
  root.querySelectorAll('.product-image[data-images]:not([data-scroll-ready])').forEach(frame => {
    let images = [];
    try { images = JSON.parse(frame.dataset.images); } catch { return; }
    if (!Array.isArray(images) || images.length < 2) return;
    frame.dataset.scrollReady = 'true';
    const image = frame.querySelector('img');
    let index = 0, timer;
    const show = nextIndex => {
      index = (nextIndex + images.length) % images.length;
      if (image.getAttribute('src') === images[index]) return;
      image.classList.add('image-switching');
      image.onload = () => image.classList.remove('image-switching');
      image.onerror = () => image.classList.remove('image-switching');
      image.src = images[index];
    };
    const stop = () => { clearInterval(timer); timer = null; show(0); };
    const start = () => { if (!timer) { show(index + 1); timer = setInterval(() => show(index + 1), 1450); } };
    const hoverTarget = frame.closest('.product-card') || frame;
    hoverTarget.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') start(); });
    hoverTarget.addEventListener('pointerleave', stop);
    frame.addEventListener('focus', start);
    frame.addEventListener('blur', stop);
  });
}

function saveCart() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); renderCart(); document.dispatchEvent(new CustomEvent('mm-luxe-cart-updated')); }
function addToCart(id, options = {}) { const product = getProductById(id); if (!product || !product.available) return; const color = options.color || product.colors[0] || 'Default'; const configuredDefault = product.variants.find(item => item.id === product.defaultVariantId)?.name || ''; const variant = options.variant || options.model || configuredDefault; if (product.variationsEnabled && !variantFor(product, variant)) { showToast('Choose a purchase option first'); return false; } const key = `${product.id}-${color}-${variant}`; const existing = cart.find(item => item.key === key); if (existing) existing.qty += 1; else cart.push({ id: product.id, key, color, variant, qty: 1 }); saveCart(); showToast(`${product.name} added to your bag`); return true; }
function changeQuantity(key, amount) { const item = cart.find(entry => entry.key === key); if (!item) return; item.qty += amount; if (item.qty <= 0) cart = cart.filter(entry => entry.key !== key); saveCart(); }
function cartSubtotal() { return cart.reduce((total, item) => total + productPrice(getProductById(item.id), item.variant) * item.qty, 0); }

function renderCart() {
  if (storefrontCatalogueLoading) return;
  const itemCount = cart.reduce((total, item) => total + item.qty, 0); const subtotal = cartSubtotal();
  document.querySelectorAll('[data-cart-count]').forEach(element => { element.textContent = itemCount; });
  document.querySelectorAll('[data-drawer-count]').forEach(element => { element.textContent = `(${itemCount})`; });
  document.querySelectorAll('[data-cart-subtotal]').forEach(element => { element.textContent = formatMoney(subtotal); });
  document.querySelectorAll('[data-cart-total]').forEach(element => { element.textContent = formatMoney(subtotal); });
  document.querySelectorAll('[data-cart-items]').forEach(container => {
    container.innerHTML = cart.length ? cart.map(item => { const product = getProductById(item.id); const price = productPrice(product, item.variant); return `<div class="cart-row"><img src="${product.image}" alt="${product.name}"><div><h4>${product.name}</h4><p>${item.color} · ${item.variant}</p><strong>${formatMoney(price)}</strong><div class="qty-controls"><button data-cart-change="-1" data-cart-key="${item.key}" aria-label="Decrease quantity">−</button><span>${item.qty}</span><button data-cart-change="1" data-cart-key="${item.key}" aria-label="Increase quantity">+</button></div></div><button class="remove-item" data-cart-remove="${item.key}" aria-label="Remove ${product.name}">×</button></div>`; }).join('') : '<div class="empty-cart"><span>✧</span><h4>Your bag is waiting.</h4><p>Find a detail that feels like you.</p><a href="products.html" class="btn btn-primary">Explore products <span>↗</span></a></div>';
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
  const updateLiveWatch = () => { const now = new Date(); const seconds = now.getSeconds(); const minutes = now.getMinutes() + seconds / 60; const hours = (now.getHours() % 12) + minutes / 60; hands.hour.style.setProperty('--rotation', `${hours * 30}deg`); hands.minute.style.setProperty('--rotation', `${minutes * 6}deg`); hands.second.style.setProperty('--rotation', `${seconds * 6}deg`); liveWatch.setAttribute('aria-label', `Local time ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`); };
  updateLiveWatch();
  window.setInterval(() => { if (!document.hidden) updateLiveWatch(); }, 1000);
}

document.addEventListener('click', event => {
  const addButton = event.target.closest('[data-add]'); if (addButton) addToCart(Number(addButton.dataset.add));
  if (event.target.closest('[data-open-cart]')) { event.preventDefault(); openCart(); }
  if (event.target.closest('[data-close-cart]') || event.target.closest('[data-drawer-backdrop]')) closeCart();
  const quantityButton = event.target.closest('[data-cart-change]'); if (quantityButton) changeQuantity(quantityButton.dataset.cartKey, Number(quantityButton.dataset.cartChange));
  const removeButton = event.target.closest('[data-cart-remove]'); if (removeButton) { cart = cart.filter(item => item.key !== removeButton.dataset.cartRemove); saveCart(); }
  if (event.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  if (event.target.closest('[data-menu-toggle]')) { const nav = document.querySelector('[data-main-nav]'); const open = nav.classList.toggle('open'); event.target.closest('[data-menu-toggle]').setAttribute('aria-expanded', String(open)); if (open) document.body.classList.remove('chrome-hidden'); }
  if (event.target.closest('[data-close-search]')) document.querySelector('[data-search-panel]')?.classList.remove('open');
});

function renderProductGrids() {
  document.querySelectorAll('[data-product-grid]').forEach(grid => {
    const limit = Number(grid.dataset.productLimit || products.length || 4);
    if (storefrontCatalogueLoading) { grid.innerHTML = productSkeletons(limit); return; }
    const label = grid.dataset.productSet;
    const set = label ? products.filter(product => product.labels?.includes(label)) : products;
    const section = grid.closest('[data-product-section]');
    if (section) section.hidden = set.length === 0;
    grid.innerHTML = set.slice(0, limit).map(productCard).join('');
    setupProductImageScroll(grid);
  });
  if (!storefrontCatalogueLoading) renderHomepageCollections();
}

function renderHomepageCollections() {
  const categoryGrid = document.querySelector('[data-category-showcase]');
  if (categoryGrid) {
    const available = [...new Set((categories || []).filter(name => name && name !== 'All'))];
    const cards = available.map((name, index) => {
      const matching = products.filter(product => product.category === name && product.image);
      if (!matching.length) return '';
      const product = matching[0];
      const displayName = /watch/i.test(name) ? 'Timepieces' : name;
      return `<a class="collection-card" href="products.html?category=${encodeURIComponent(name)}"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(displayName)} collection" loading="lazy" decoding="async"><span class="collection-overlay"><small>${String(index + 1).padStart(2, '0')} / MM LUXE COLLECTION</small><strong>${escapeHtml(displayName)}</strong><span>Explore Collection ↗</span></span></a>`;
    }).filter(Boolean);
    categoryGrid.innerHTML = cards.length ? cards.join('') : '<p class="collection-empty">New collections are being curated. Please check back soon.</p>';
  }
  const collections = [
    { key: 'timepieces', match: product => productCollectionType(product) === 'timepieces' },
    { key: 'scents', match: product => productCollectionType(product) === 'scents' }
  ];
  collections.forEach(({ key, match }) => {
    const section = document.querySelector(`[data-home-collection="${key}"]`);
    const grid = section?.querySelector(`[data-home-product-set="${key}"]`);
    if (!section || !grid) return;
    const matches = products.filter(match);
    section.hidden = matches.length === 0;
    grid.innerHTML = matches.slice(0, 4).map(productCard).join('');
    setupProductImageScroll(grid);
    const link = section.querySelector(`[data-collection-link="${key}"]`);
    if (link) link.href = `products.html?collection=${key}`;
  });
}
function safeShopLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(SHOP_LOCATION_KEY) || 'null');
    if (saved && Number.isFinite(Number(saved.latitude)) && Number.isFinite(Number(saved.longitude))) return { latitude: Number(saved.latitude), longitude: Number(saved.longitude) };
  } catch {}
  return DEFAULT_SHOP_LOCATION;
}
function getDirectionsUrl(location = safeShopLocation()) {
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (Number.isNaN(latitude) || Number.isNaN(longitude)) return 'https://www.google.com/maps';
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/(Mac|Macintosh)/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
    return `https://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=d`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}
function updateShopMap() {
  const location = safeShopLocation();
  const mapUrl = `https://maps.google.com/maps?q=${location.latitude},${location.longitude}&z=17&ll=${location.latitude},${location.longitude}&output=embed`;
  const mapsLink = `https://www.google.com/maps?q=${location.latitude},${location.longitude}&z=17&ll=${location.latitude},${location.longitude}`;
  const directionsLink = getDirectionsUrl(location);
  document.querySelectorAll('.footer-map iframe').forEach(frame => { frame.src = mapUrl; });
  document.querySelectorAll('.footer-location a[data-location-link]').forEach(link => { link.href = mapsLink; });
  document.querySelectorAll('.footer-location .directions-link').forEach(link => { link.href = directionsLink; });
}
function setShopLocation(latitude, longitude) {
  const next = { latitude: Number(latitude), longitude: Number(longitude) };
  if (!Number.isFinite(next.latitude) || !Number.isFinite(next.longitude)) return;
  localStorage.setItem(SHOP_LOCATION_KEY, JSON.stringify(next));
  updateShopMap();
}

document.querySelectorAll('[data-home-category]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); window.location.href = `products.html?category=${encodeURIComponent(link.dataset.homeCategory)}`; }));
document.querySelectorAll('[data-search-toggle]').forEach(button => button.addEventListener('click', () => { const panel = document.querySelector('[data-search-panel]'); panel?.classList.add('open'); document.body.classList.remove('chrome-hidden'); panel?.querySelector('input')?.focus(); }));
function runGlobalSearch(input) { const query = input?.value.trim(); if (query) window.location.href = `products.html?q=${encodeURIComponent(query)}`; }
document.querySelectorAll('[data-global-search]').forEach(input => input.addEventListener('keydown', event => { if (event.key === 'Enter') runGlobalSearch(input); }));
document.querySelectorAll('[data-global-search-submit]').forEach(button => button.addEventListener('click', () => runGlobalSearch(button.closest('.search-inner')?.querySelector('[data-global-search]'))));
document.querySelectorAll('[data-global-search]').forEach(input => {
  const box = document.createElement('div'); box.className = 'search-suggestions'; box.setAttribute('role', 'listbox'); box.hidden = true;
  input.closest('.search-inner')?.appendChild(box);
  let timer, active = -1, results = [];
  const close = () => { box.hidden = true; active = -1; };
  const open = () => { if (box.children.length) box.hidden = false; };
  const choose = product => { window.location.href = `product.html?id=${encodeURIComponent(product.id)}`; };
  const draw = () => {
    if (!results.length) { box.innerHTML = '<p class="search-empty">No matching products found.</p>'; open(); return; }
    box.innerHTML = results.map((product, index) => `<button type="button" class="search-suggestion ${index === active ? 'active' : ''}" data-search-result="${index}" role="option"><img src="${escapeHtml(product.image)}" alt=""><span><strong>${escapeHtml(product.name)}</strong>${product.brand ? `<small>${escapeHtml(product.brand)}</small>` : ''}</span><b>${product.hasDiscount ? `<em>-${product.discountPercentage}%</em>` : ''}${formatMoney(product.salePrice)}</b></button>`).join(''); open();
  };
  const fetchResults = async () => {
    const q = input.value.trim(); if (q.length < 2) { close(); return; }
    box.hidden = false; box.innerHTML = '<p class="search-loading">Searching…</p>';
    try { const response = await fetch(`/api/catalogue/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' }); const body = await response.json(); results = response.ok && Array.isArray(body.products) ? body.products : []; draw(); }
    catch { results = []; box.innerHTML = '<p class="search-empty">Search is temporarily unavailable.</p>'; }
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(fetchResults, 250); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); input.blur(); }
    if (!results.length || box.hidden) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length; draw(); }
    if (event.key === 'Enter' && active >= 0) { event.preventDefault(); choose(results[active]); }
  });
  box.addEventListener('click', event => { const button = event.target.closest('[data-search-result]'); if (button) choose(results[Number(button.dataset.searchResult)]); });
  input.addEventListener('blur', () => setTimeout(close, 160));
  input.addEventListener('focus', () => { if (input.value.trim().length >= 2) open(); });
});
document.querySelectorAll('[data-order-whatsapp]').forEach(button => button.addEventListener('click', () => { if (!cart.length) { showToast('Your bag is empty'); return; } const lines = cart.map(item => { const product = getProductById(item.id); return `${item.qty}× ${product.name}${item.variant ? ` (${item.variant})` : ''} · ${formatMoney(productPrice(product, item.variant) * item.qty)}`; }); const message = encodeURIComponent(`Hello MM Luxe House! I'm interested in the items in my shopping cart. Could you please assist me with placing my order?\n\n${lines.join('\n')}\n\nCart total: ${formatMoney(cartSubtotal())}`); window.open(`https://wa.me/254790056640?text=${message}`, '_blank', 'noopener'); }));
document.querySelectorAll('.whatsapp-float').forEach(link => link.addEventListener('click', event => { event.preventDefault(); const message = encodeURIComponent("Hello MM Luxe House! I'd like to make an enquiry about your products. Could you please assist me?"); window.open(`https://wa.me/254790056640?text=${message}`, '_blank', 'noopener'); }));

document.addEventListener('mm-luxe-catalogue-loaded', () => {
  cart = cart.filter(item => getProductById(item.id) && item.qty > 0).map(item => {
    const product = getProductById(item.id);
    const variant = product.variationsEnabled ? (item.variant || item.model || '') : '';
    const color = item.color || 'Default';
    return { ...item, key: `${item.id}-${color}-${variant}`, color, variant };
  });
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  renderProductGrids(); renderCart();
});
document.querySelectorAll('[data-main-nav] a').forEach(link => link.addEventListener('click', () => { document.querySelector('[data-main-nav]')?.classList.remove('open'); document.querySelector('[data-menu-toggle]')?.setAttribute('aria-expanded', 'false'); }));
document.querySelectorAll('[data-newsletter]').forEach(form => form.addEventListener('submit', event => {
  event.preventDefault();
  const email = String(new FormData(form).get('email') || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('Enter a valid email address'); return; }
  const button = form.querySelector('button[type="submit"]');
  if (button) {
    const previousText = button.textContent;
    button.disabled = true;
    button.textContent = 'Subscribed';
    setTimeout(() => {
      button.textContent = previousText;
      button.disabled = false;
      form.reset();
    }, 1800);
  }
  showToast('Subscribed');
}));
(() => {
  const top = document.querySelector('[data-site-top]');
  if (!top) return;
  const isMobile = () => window.matchMedia('(max-width: 700px)').matches;
  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    if (!isMobile()) {
      document.body.classList.remove('chrome-hidden');
      return;
    }

    const y = window.scrollY;
    const menuOpen = document.querySelector('[data-main-nav]')?.classList.contains('open');
    const searchOpen = document.querySelector('[data-search-panel]')?.classList.contains('open');
    if (y < 40 || menuOpen || searchOpen) document.body.classList.remove('chrome-hidden');
    else if (y > lastY && y > 80) document.body.classList.add('chrome-hidden');
    else if (y < lastY - 6) document.body.classList.remove('chrome-hidden');
    lastY = y;
  }, { passive: true });
})();
document.querySelectorAll('[data-year]').forEach(element => { element.textContent = new Date().getFullYear(); });
// On narrow screens the location map is part of the pre-footer journey, placed
// immediately before the newsletter instead of leaving an empty-looking gap.
(() => {
  const map = document.querySelector('.footer-map'); const newsletter = document.querySelector('.newsletter-section'); const footer = document.querySelector('.site-footer');
  if (!map || !newsletter || !footer) return;
  const place = () => { if (window.matchMedia('(max-width: 700px)').matches) newsletter.parentNode.insertBefore(map, newsletter); else footer.querySelector('.footer-bottom')?.before(map); };
  place(); window.addEventListener('resize', place, { passive: true });
})();
(() => {
  const saved = safeShopLocation();
  localStorage.setItem(SHOP_LOCATION_KEY, JSON.stringify(saved));
  updateShopMap();
})();
renderProductGrids(); setTheme(localStorage.getItem(THEME_KEY) || 'light'); setupLiveWatch(); renderCart();
