const CART_KEY = 'mmLuxeCart';
const THEME_KEY = 'mmLuxeTheme';
const SHOP_LOCATION_KEY = 'mmLuxeShopLocation';
const DEFAULT_SHOP_LOCATION = { latitude: -1.2861188290694032, longitude: 36.82796944944095 };
const LOGO_LIGHT = 'assets/images/mm-luxe-house-logo.webp';
const LOGO_DARK = 'assets/images/mm-luxe-house-logo-dark.webp';
let cart = [];

try { cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { cart = []; }
if (!Array.isArray(cart)) cart = [];
// Keep saved cart rows until the async catalogue request completes; the
// homepage uses a compact payload, but it still contains everything cart needs.
cart = cart.filter(item => item && typeof item === 'object' && !Array.isArray(item))
  .map((item, index) => ({ ...item, id: Number(item.id), qty: Number(item.qty), key: item.key || `legacy-${index}-${item.id ?? 'unknown'}` }));
const { variantFor, productPrice, resolveCartItem } = window.MMCartPricing || {};
if (!variantFor || !productPrice || !resolveCartItem) throw new Error('Cart pricing helpers did not load.');

function productPriceMarkup(product) {
  const sale = product.salePrice, regular = product.regularPrice;
  return product.hasDiscount
    ? `<span class="sale-price">${formatMoney(sale)}</span> <s class="regular-price">${formatMoney(regular)}</s>`
      + `<span class="discount-badge">-${product.discountPercentage}% OFF</span>`
    : formatMoney(sale);
}

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }

// Request appropriately sized, automatically formatted Cloudinary images for storefront cards.
// Non-Cloudinary and signed/query-string URLs are left untouched.
function optimizeCloudinaryImage(value, width = 640) {
  const raw = String(value || '');
  try {
    const url = new URL(raw, window.location.origin);
    if (url.hostname !== 'res.cloudinary.com' || url.search) return raw;
    const marker = '/image/upload/';
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex < 0) return raw;
    const remainder = url.pathname.slice(markerIndex + marker.length);
    if (!/^v\d+\//.test(remainder)) return raw;
    const safeWidth = Math.max(240, Math.min(1200, Math.round(Number(width) || 640)));
    url.pathname = `${url.pathname.slice(0, markerIndex + marker.length)}f_auto,q_auto,w_${safeWidth},c_limit/${remainder}`;
    return url.href;
  } catch { return raw; }
}

function productCard(product) {
  const availability = product.available ? '<span class="product-availability">In stock</span>' : '<span class="product-availability sold-out">Coming soon</span>';
  const images = [...new Set((product.images?.length ? product.images : [product.image].filter(Boolean)).map(image => optimizeCloudinaryImage(image, 640)))];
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
  const purchaseActions = product.available ? `<div class="product-actions"><button type="button" class="quick-add product-card-action" data-add="${product.id}" aria-label="Add ${escapeHtml(product.name)} to bag" title="Add the first option to your bag"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></svg><span>Add to Bag</span></button><button type="button" class="quick-add product-card-action product-buy-now" data-buy-now-card="${product.id}" aria-label="Buy ${escapeHtml(product.name)} now"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m13 2-9 12h7l-1 8 10-13h-7l0-7Z"/></svg><span>Buy Now</span></button></div>` : `<div class="product-actions product-actions-unavailable"><span class="product-availability sold-out">Coming soon</span><a href="/products/${encodeURIComponent(product.slug || product.id)}" class="card-link">View details</a></div>`;
  return `<article class="product-card"><a class="product-image" data-images="${escapeHtml(JSON.stringify(images))}" href="/products/${encodeURIComponent(product.slug || product.id)}" aria-label="View ${escapeHtml(product.name)}"><img src="${escapeHtml(images[0] || product.image)}" alt="${escapeHtml(product.imageAltText || product.name)}" loading="lazy" decoding="async">${tagMarkup}${labels ? `<span class="product-labels">${labels}</span>` : ''}</a><div class="product-info"><h3><a href="/products/${encodeURIComponent(product.slug || product.id)}">${escapeHtml(product.name)}</a></h3><div class="product-meta"><span class="product-price">${productPriceMarkup(product)}</span>${availability}</div>${purchaseActions}</div></article>`;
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
function addToCart(id, options = {}) { const product = getProductById(id); if (!product || !product.available) return false; const color = options.color || product.colors?.[0] || 'Default'; const isSneaker = /sneakers?/i.test(String(product.category || product.categoryName || '')); const configuredDefault = isSneaker ? '' : (product.variants?.find(item => String(item.id) === String(product.defaultVariantId))?.name || ''); const variant = options.variant || options.model || configuredDefault; if ((isSneaker || product.variationsEnabled || (product.variationsEnabled === undefined && (product.variants?.length || product.models?.length))) && !variantFor(product, variant)) { showToast(isSneaker ? 'Please select your shoe size first' : 'Choose a valid purchase option first'); return false; } const key = `${product.id}-${color}-${variant || ''}`; const existing = cart.find(item => item.key === key); if (existing) existing.qty += 1; else cart.push({ id: product.id, key, color, variant: variant || '', qty: 1 }); saveCart(); if (options.openDrawer !== false) openCart(); else showToast(`${product.name} added to your bag`); return true; }
function changeQuantity(key, amount) { const item = cart.find(entry => entry.key === key); if (!item) return; item.qty += amount; if (item.qty <= 0) cart = cart.filter(entry => entry.key !== key); saveCart(); }
function cartSubtotal() { const resolved = cart.map(item => resolveCartItem(item, getProductById)); if (resolved.some(line => !line.valid)) return NaN; return resolved.reduce((total, line) => total + line.lineTotal, 0); }

function renderCart() {
  if (storefrontCatalogueLoading) return;
  const itemCount = cart.reduce((total, item) => total + (Number.isInteger(item.qty) && item.qty > 0 ? item.qty : 0), 0); const subtotal = cartSubtotal();
  document.querySelectorAll('[data-cart-count]').forEach(element => { element.textContent = itemCount; });
  document.querySelectorAll('[data-drawer-count]').forEach(element => { element.textContent = `(${itemCount})`; });
  document.querySelectorAll('[data-cart-subtotal]').forEach(element => { element.textContent = Number.isFinite(subtotal) ? formatMoney(subtotal) : 'Review bag'; });
  document.querySelectorAll('[data-cart-total]').forEach(element => { element.textContent = Number.isFinite(subtotal) ? formatMoney(subtotal) : 'Review bag'; });
  document.querySelectorAll('[data-cart-items]').forEach(container => {
    container.innerHTML = cart.length ? cart.map(item => { const line = resolveCartItem(item, getProductById); if (!line.valid) return `<div class="cart-row cart-row-invalid"><div><h4>Bag item needs attention</h4><p>${escapeHtml(line.reason)}</p></div><button type="button" class="remove-item" data-cart-remove="${escapeHtml(item.key || '')}" aria-label="Remove invalid item">×</button></div>`; const { product, item: safeItem, unitPrice } = line; return `<div class="cart-row"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}"><div><h4>${escapeHtml(product.name)}</h4><p>${escapeHtml(safeItem.color)}${safeItem.variant ? ` · ${escapeHtml(safeItem.variant)}` : ''}</p><strong>${formatMoney(unitPrice)}</strong><div class="qty-controls"><button type="button" data-cart-change="-1" data-cart-key="${escapeHtml(safeItem.key)}" aria-label="Decrease quantity">−</button><span>${safeItem.qty}</span><button type="button" data-cart-change="1" data-cart-key="${escapeHtml(safeItem.key)}" aria-label="Increase quantity">+</button></div></div><button type="button" class="remove-item" data-cart-remove="${escapeHtml(safeItem.key)}" aria-label="Remove ${escapeHtml(product.name)}">×</button></div>`; }).join('') : '<div class="empty-cart"><span>✧</span><h4>Your bag is waiting.</h4><p>Find a detail that feels like you.</p><a href="products.html" class="btn btn-primary">Explore products <span>↗</span></a></div>';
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
    const dark = theme === 'dark';
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.setAttribute('aria-pressed', String(dark));
    const icon = button.querySelector('.theme-toggle-icon');
    const label = button.querySelector('.theme-toggle-label');
    if (icon) icon.textContent = dark ? '☀' : '◐';
    if (label) label.textContent = dark ? 'Light mode' : 'Dark mode';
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
  const addButton = event.target.closest('[data-add]'); if (addButton) { const product = getProductById(Number(addButton.dataset.add)); if (/sneakers?/i.test(String(product?.category || ''))) { window.location.href = `/products/${encodeURIComponent(product.slug || product.id)}`; return; } addToCart(Number(addButton.dataset.add)); }
  const cardBuyNow = event.target.closest('[data-buy-now-card]');
  if (cardBuyNow) {
    const productId = Number(cardBuyNow.dataset.buyNowCard);
    const product = getProductById(productId);
    if (/sneakers?/i.test(String(product?.category || ''))) { window.location.href = `/products/${encodeURIComponent(product.slug || product.id)}`; return; }
    if (addToCart(productId, { openDrawer: false })) window.location.href = 'checkout.html';
  }
  if (event.target.closest('[data-open-cart]')) { event.preventDefault(); openCart(); }
  if (event.target.closest('[data-close-cart]') || event.target.closest('[data-drawer-backdrop]')) closeCart();
  const quantityButton = event.target.closest('[data-cart-change]'); if (quantityButton) changeQuantity(quantityButton.dataset.cartKey, Number(quantityButton.dataset.cartChange));
  const removeButton = event.target.closest('[data-cart-remove]'); if (removeButton) { cart = cart.filter(item => item.key !== removeButton.dataset.cartRemove); saveCart(); }
  if (event.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  if (event.target.closest('[data-menu-toggle]')) { const nav = document.querySelector('[data-main-nav]'); const open = nav.classList.toggle('open'); event.target.closest('[data-menu-toggle]').setAttribute('aria-expanded', String(open)); if (open) document.body.classList.remove('chrome-hidden'); }
  if (event.target.closest('[data-close-search]')) document.querySelector('[data-search-panel]')?.classList.remove('open');
});

function pickHomepagePromoProducts(source, count = 5) {
  if (!source.length) return [];
  const shuffled = [...source];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  // Use five distinct products whenever the label has five or more. If a label
  // has fewer, repeat its shuffled items to keep the carousel populated to five.
  const selected = shuffled.slice(0, count);
  while (selected.length < count) selected.push(shuffled[selected.length % shuffled.length]);
  return selected;
}

function renderProductGrids() {
  document.querySelectorAll('[data-product-grid]').forEach(grid => {
    const limit = Number(grid.dataset.productLimit || products.length || 4);
    if (storefrontCatalogueLoading) { grid.innerHTML = productSkeletons(limit); return; }
    const label = grid.dataset.productSet;
    const set = label ? products.filter(product => product.labels?.includes(label)) : products;
    const section = grid.closest('[data-product-section]');
    if (section) section.hidden = set.length === 0;
    const items = label ? pickHomepagePromoProducts(set, 5) : set.slice(0, Math.max(limit, 5));
    grid.innerHTML = items.map(productCard).join('');
    setupHomepageCarousel(grid, Boolean(label));
  });
  if (!storefrontCatalogueLoading) renderHomepageCollections();
}

function setupHomepageCarousel(grid, loop = false) {
  if (!grid) return;
  grid.classList.add('homepage-carousel');
  if (!loop || grid.dataset.homeCarouselReady === 'true') return;
  grid.dataset.homeCarouselReady = 'true';

  // Keep three identical runs in the rail. Reposition only after scrolling has
  // completely settled; correcting during touch momentum fights the browser's
  // native scroller and is the source of the visible loop flicker.
  const originals = [...grid.children].filter(card => !card.hasAttribute('data-carousel-clone'));
  if (!originals.length) return;

  const makeRun = () => {
    const fragment = document.createDocumentFragment();
    originals.forEach(card => {
      const clone = card.cloneNode(true);
      clone.setAttribute('data-carousel-clone', 'true');
      clone.setAttribute('aria-hidden', 'true');
      clone.querySelectorAll('a,button,[tabindex]').forEach(control => control.setAttribute('tabindex', '-1'));
      fragment.appendChild(clone);
    });
    return fragment;
  };
  grid.appendChild(makeRun());
  grid.appendChild(makeRun());

  let runWidth = 0;
  let settleTimer = 0;
  let measureFrame = 0;
  let correcting = false;

  const measure = (initial = false) => {
    cancelAnimationFrame(measureFrame);
    measureFrame = requestAnimationFrame(() => {
      const first = grid.children[0];
      const firstClone = grid.children[originals.length];
      if (!first || !firstClone) return;
      const measured = firstClone.offsetLeft - first.offsetLeft;
      if (measured <= 0) return;
      const changed = runWidth && Math.abs(runWidth - measured) > 1;
      const previousWidth = runWidth;
      runWidth = measured;
      if (initial) grid.scrollLeft = runWidth;
      else if (changed && previousWidth) grid.scrollLeft = runWidth + (grid.scrollLeft % previousWidth) * (runWidth / previousWidth);
    });
  };

  const normalizeAfterScroll = () => {
    settleTimer = 0;
    if (correcting || !runWidth) return;
    const current = grid.scrollLeft;
    let target = current;
    if (current < runWidth * 0.5) target = current + runWidth;
    else if (current > runWidth * 1.5) target = current - runWidth;
    if (target === current) return;
    correcting = true;
    // A one-run shift shows the exact same cards in the viewport.
    grid.scrollLeft = target;
    requestAnimationFrame(() => { correcting = false; });
  };

  const scheduleNormalize = () => {
    if (settleTimer) clearTimeout(settleTimer);
    // Fallback for browsers without scrollend; wait until momentum has stopped.
    settleTimer = setTimeout(normalizeAfterScroll, 180);
  };

  grid.addEventListener('scroll', scheduleNormalize, { passive: true });
  grid.addEventListener('scrollend', normalizeAfterScroll, { passive: true });
  window.addEventListener('resize', () => measure(false), { passive: true });
  measure(true);
}

let storefrontBrands = [];
let storefrontBrandsLoaded = false;

async function loadStorefrontBrands() {
  if (storefrontBrandsLoaded) return;
  storefrontBrandsLoaded = true;
  try {
    const response = await fetch(window.MM_CONFIG.apiUrl('/api/catalogue/brands'));
    const body = await response.json();
    storefrontBrands = response.ok && Array.isArray(body.brands) ? body.brands : [];
  } catch { storefrontBrands = []; }
  if (!storefrontCatalogueLoading) renderHomepageCollections();
}

function safeBrandLogoUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.href;
  } catch { return ''; }
}

function renderHomepageCollections() {
  const categoryGrid = document.querySelector('[data-category-showcase]');
  if (categoryGrid) {
    const available = [...new Set((categories || []).filter(name => name && name !== 'All'))];
    const cards = available.map((name, index) => {
      const matching = products
        .filter(product => product.category === name && (product.image || product.images?.[0]))
        .sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')));
      if (!matching.length) return '';
      // Stable image assignment: each category always uses its own first alphabetically
      // sorted product with an image, rather than choosing a different image on refresh.
      const product = matching[0];
      const image = optimizeCloudinaryImage(product.image || product.images[0], 640);
      const collectionType = productCollectionType({ category: name, name: product.name });
      const displayName = collectionType === 'timepieces' ? 'Timepieces' : collectionType === 'scents' ? 'The Scent Edit' : collectionType === 'sneakers' ? 'Sneakers' : name;
      const destination = collectionType ? `products.html?collection=${collectionType}` : `products.html?category=${encodeURIComponent(name)}`;
      return `<a class="collection-card" href="${destination}" aria-label="Explore ${escapeHtml(displayName)}"><img src="${escapeHtml(image)}" alt="${escapeHtml(displayName)} collection" loading="lazy" decoding="async"><span class="collection-overlay"><small>${String(index + 1).padStart(2, '0')} / M&amp;M LUXE COLLECTION</small><strong>${escapeHtml(displayName)}</strong><span>Explore Collection ↗</span></span></a>`;
    }).filter(Boolean);
    categoryGrid.innerHTML = cards.length ? cards.join('') : '<p class="collection-empty">New collections are being curated. Please check back soon.</p>';
  }
  const collections = [
    { key: 'timepieces', match: product => productCollectionType(product) === 'timepieces' },
    { key: 'scents', match: product => productCollectionType(product) === 'scents' },
    { key: 'sneakers', match: product => productCollectionType(product) === 'sneakers' }
  ];
  collections.forEach(({ key, match }) => {
    const section = document.querySelector(`[data-home-collection="${key}"]`);
    const grid = section?.querySelector(`[data-home-product-set="${key}"]`);
    if (!section || !grid) return;
    const matches = products.filter(match);
    section.hidden = matches.length === 0;
    const visible = matches.slice(0, 5);
    const link = section.querySelector(`[data-collection-link="${key}"]`);
    if (link) link.href = `products.html?collection=${key}`;

    // Build shortcuts from live catalogue products, then enrich them with the
    // official logo URL maintained in Admin → Brands.
    const brandHost = section.querySelector(`[data-home-brand-grid="${key}"]`) || (() => {
      const host = document.createElement('div');
      host.className = 'home-shop-brands';
      host.dataset.homeBrandGrid = key;
      grid.insertAdjacentElement('beforebegin', host);
      return host;
    })();
    const brandMap = new Map();
    matches.forEach(product => {
      const brand = String(product.brand || '').trim();
      if (!brand) return;
      const keyName = brand.toLocaleLowerCase();
      if (!brandMap.has(keyName)) brandMap.set(keyName, brand);
    });
    const brandRecords = new Map(storefrontBrands.map(item => [String(item.name || '').trim().toLocaleLowerCase(), item]));
    const brands = [...brandMap.values()].map(name => ({ name, record: brandRecords.get(name.toLocaleLowerCase()) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    brandHost.hidden = brands.length === 0;
    brandHost.innerHTML = brands.length ? `<details class="home-shop-brands-details"><summary class="home-shop-brands-heading"><span class="home-shop-brands-title"><span class="eyebrow">CURATED LABELS</span><strong>Shop by <em>brand.</em></strong></span><span class="home-shop-brands-toggle" aria-hidden="true"></span></summary><div class="home-brand-grid">${brands.map(({ name: brand, record }) => {
      const params = new URLSearchParams({ collection: key, brand });
      const logo = safeBrandLogoUrl(record?.logo);
      const logoMarkup = logo
        ? `<span class="home-brand-logo"><img src="${escapeHtml(logo)}" alt="${escapeHtml(brand)} logo" loading="lazy" decoding="async"><span class="home-brand-logo-fallback" aria-hidden="true" hidden>${escapeHtml(brand.slice(0, 2).toUpperCase())}</span></span>`
        : `<span class="home-brand-logo home-brand-logo-missing" aria-hidden="true"><span>${escapeHtml(brand.slice(0, 2).toUpperCase())}</span></span>`;
      return `<a class="home-brand-tile" href="products.html?${params.toString()}" aria-label="Shop ${escapeHtml(brand)} ${key === 'timepieces' ? 'timepieces' : key === 'scents' ? 'fragrances' : 'sneakers'}">${logoMarkup}<strong class="home-brand-wordmark">${escapeHtml(brand)}</strong><small>EXPLORE ↗</small></a>`;
    }).join('')}</div></details>` : '';
    brandHost.querySelectorAll('.home-brand-logo img').forEach(image => image.addEventListener('error', () => {
      image.hidden = true;
      const fallback = image.nextElementSibling;
      if (fallback) fallback.hidden = false;
    }, { once: true }));

    const moreCard = `<a class="homepage-collection-more" href="products.html?collection=${key}"><span>Explore the full collection</span><strong>View all ${key === 'timepieces' ? 'timepieces' : key === 'scents' ? 'scents' : 'sneakers'} →</strong></a>`;
    grid.innerHTML = visible.map(productCard).join('') + moreCard;
    setupHomepageCarousel(grid, false);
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
  document.querySelectorAll('.footer-map').forEach(container => {
    const frame = container.querySelector('iframe');
    const loadButton = container.querySelector('[data-load-shop-map]');
    if (!frame) return;
    frame.dataset.mapSrc = mapUrl;
    if (frame.dataset.mapLoaded === 'true') {
      if (frame.src !== mapUrl) frame.src = mapUrl;
      return;
    }
    if (loadButton && loadButton.dataset.mapClickReady !== 'true') {
      loadButton.dataset.mapClickReady = 'true';
      loadButton.addEventListener('click', () => {
        frame.src = frame.dataset.mapSrc || mapUrl;
        frame.hidden = false;
        frame.dataset.mapLoaded = 'true';
        loadButton.hidden = true;
      }, { once: true });
    }
  });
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
  const choose = product => { window.location.href = `/products/${encodeURIComponent(product.slug || product.id)}`; };
  const draw = () => {
    if (!results.length) { box.innerHTML = '<p class="search-empty">No matching products found.</p>'; open(); return; }
    box.innerHTML = results.map((product, index) => `<button type="button" class="search-suggestion ${index === active ? 'active' : ''}" data-search-result="${index}" role="option"><img src="${escapeHtml(product.image)}" alt=""><span><strong>${escapeHtml(product.name)}</strong>${product.brand ? `<small>${escapeHtml(product.brand)}</small>` : ''}</span><b>${product.hasDiscount ? `<em>-${product.discountPercentage}%</em>` : ''}${formatMoney(product.salePrice)}</b></button>`).join(''); open();
  };
  const fetchResults = async () => {
    const q = input.value.trim(); if (q.length < 2) { close(); return; }
    box.hidden = false; box.innerHTML = '<p class="search-loading">Searching…</p>';
    try { const response = await fetch(window.MM_CONFIG.apiUrl(`/api/catalogue/search?q=${encodeURIComponent(q)}`), { cache: 'no-store' }); const body = await response.json(); results = response.ok && Array.isArray(body.products) ? body.products : []; draw(); }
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
document.querySelectorAll('[data-order-whatsapp]').forEach(button => button.addEventListener('click', () => { if (!cart.length) { showToast('Your bag is empty'); return; } const resolved = cart.map(item => resolveCartItem(item, getProductById)); if (resolved.some(line => !line.valid)) { showToast('Please review the items in your bag before ordering'); return; } const lines = resolved.map(line => `${line.item.qty}× ${line.product.name}${line.item.variant ? ` (${line.item.variant})` : ''} · ${formatMoney(line.lineTotal)}`); const message = encodeURIComponent(`Hello M&M Luxe House! I'm interested in the items in my shopping cart. Could you please assist me with placing my order?\n\n${lines.join('\n')}\n\nCart total: ${formatMoney(cartSubtotal())}`); window.open(`https://wa.me/254790056640?text=${message}`, '_blank', 'noopener'); }));
document.querySelectorAll('.whatsapp-float').forEach(link => link.addEventListener('click', event => { event.preventDefault(); const message = encodeURIComponent("Hello M&M Luxe House! I'd like to make an enquiry about your products. Could you please assist me?"); window.open(`https://wa.me/254790056640?text=${message}`, '_blank', 'noopener'); }));

function scheduleStorefrontBrandLoad() {
  // Brand metadata is only rendered on the homepage; avoid an unnecessary API request on checkout and other pages.
  if (!document.querySelector('[data-category-showcase]')) return;
  const start = () => { if (!storefrontBrandsLoaded) loadStorefrontBrands(); };
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 1200 });
  else window.setTimeout(start, 500);
}
if (storefrontCatalogueLoading) {
  document.addEventListener('mm-luxe-catalogue-loaded', scheduleStorefrontBrandLoad, { once: true });
  window.setTimeout(scheduleStorefrontBrandLoad, 3000);
} else scheduleStorefrontBrandLoad();

document.addEventListener('mm-luxe-catalogue-loaded', () => {
  // Keep old/unresolvable rows visible for customer review; never silently drop them.
  cart = cart.map(item => {
    const product = getProductById(item.id);
    if (!product) return item;
    const line = resolveCartItem(item, getProductById);
    return line.valid ? line.item : item;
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
// On mobile, keep the store map directly above the footer newsletter.
(() => {
  const footer = document.querySelector('.site-footer');
  const grid = footer?.querySelector('.footer-grid');
  const map = footer?.querySelector('.footer-map');
  const newsletter = footer?.querySelector('.footer-newsletter');
  if (!footer || !grid || !map || !newsletter) return;
  const desktopParent = map.parentNode;
  const desktopNext = map.nextSibling;
  const place = () => {
    if (window.matchMedia('(max-width: 700px)').matches) grid.insertBefore(map, newsletter);
    else if (map.parentNode !== desktopParent) desktopParent.insertBefore(map, desktopNext);
  };
  place();
  window.addEventListener('resize', place, { passive: true });
})();

(() => {
  const saved = safeShopLocation();
  localStorage.setItem(SHOP_LOCATION_KEY, JSON.stringify(saved));
  updateShopMap();
})();
renderProductGrids(); setTheme(localStorage.getItem(THEME_KEY) || 'light'); setupLiveWatch(); renderCart();
