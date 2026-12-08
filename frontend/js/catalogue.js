const catalogueGrid = document.getElementById('catalogueGrid');
const categoryTabs = document.getElementById('categoryTabs');
const catalogueSearch = document.getElementById('catalogueSearch');
const sortProducts = document.getElementById('sortProducts');
const catalogueSummary = document.getElementById('catalogueSummary');
const catalogueControls = document.querySelector('.catalogue-controls');
const PRODUCTS_PER_PAGE = 20;
let currentPage = 1;
let selectedBrand = new URLSearchParams(window.location.search).get('brand') || '';
let selectedFilters = {};
let brandRecords = [];
const parameters = new URLSearchParams(window.location.search);
const requestedCategory = parameters.get('category') || '';
let activeCategory = !parameters.get('collection') && categories.includes(requestedCategory) ? requestedCategory : 'All';
let searchTerm = parameters.get('q') || '';
const activeLabel = parameters.get('label') || '';
const requestedCollection = String(parameters.get('collection') || '').trim().toLowerCase();
const activeCollection = ['timepieces', 'timepiece', 'watches', 'watch'].includes(requestedCollection)
  ? 'timepieces'
  : ['scents', 'scent', 'perfumes', 'perfume', 'fragrances', 'fragrance', 'parfums', 'parfum'].includes(requestedCollection)
    ? 'scents'
    : ['sneakers', 'sneaker', 'trainers', 'shoes'].includes(requestedCollection)
      ? 'sneakers'
      : '';

const normaliseText = value => String(value ?? '').trim();
const escapeCatalogueHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const uniqueValues = values => [...new Set(values.map(normaliseText).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));

function attributeValue(product, keys) {
  const attributes = product?.attributes && typeof product.attributes === 'object' ? product.attributes : {};
  const wanted = keys.map(key => key.toLowerCase().replace(/[^a-z0-9]/g, ''));
  for (const [key, value] of Object.entries(attributes)) {
    if (wanted.includes(key.toLowerCase().replace(/[^a-z0-9]/g, '')) && value != null && String(value).trim()) return Array.isArray(value) ? value.join(', ') : String(value);
  }
  for (const key of keys) {
    const value = product?.[key];
    if (value != null && String(value).trim()) return Array.isArray(value) ? value.join(', ') : String(value);
  }
  return '';
}

function collectionProducts() {
  return products.filter(product => activeCollection
    ? productCollectionType(product) === activeCollection
    : (activeCategory === 'All' || product.category === activeCategory));
}

function collectionAttributeConfig() {
  if (activeCollection === 'timepieces') return [
    { key: 'watchType', label: 'Watch type', aliases: ['watchType', 'productType', 'watch_type', 'type'] },
    { key: 'colors', label: 'Colour', aliases: ['colors', 'colour', 'color'] },
    { key: 'gender', label: 'Designed for', aliases: ['gender', 'audience'] }
  ];
  if (activeCollection === 'sneakers') return [
    { key: 'brand', label: 'Brand', aliases: ['brand'] },
    { key: 'sneaker_type', label: 'Sneaker type', aliases: ['sneaker_type', 'sneakerType', 'productType', 'type'] },
    { key: 'size', label: 'Size', aliases: ['size', 'shoe_size', 'shoeSize'] },
    { key: 'colour', label: 'Colour', aliases: ['colour', 'color', 'colors'] },
    { key: 'material', label: 'Material', aliases: ['material'] },
    { key: 'audience', label: 'Designed for', aliases: ['audience', 'gender'] }
  ];
  if (activeCollection === 'scents') return [
    { key: 'fragrance_type', label: 'Fragrance type', aliases: ['fragrance_type', 'fragranceType', 'productType', 'type'] },
    { key: 'concentration', label: 'Concentration', aliases: ['concentration'] },
    { key: 'scent_family', label: 'Scent family', aliases: ['scent_family', 'scentFamily'] },
    { key: 'fragrance_volume', label: 'Volume', aliases: ['fragrance_volume', 'fragranceVolume', 'volume'] },
    { key: 'audience', label: 'Designed for', aliases: ['audience', 'gender'] }
  ];
  return [
    { key: 'productType', label: 'Product type', aliases: ['productType', 'watchType', 'type'] },
    { key: 'gender', label: 'Designed for', aliases: ['gender', 'audience'] }
  ];
}

function getAttribute(product, config) {
  return attributeValue(product, config.aliases);
}

function canonicalMainColour(value) {
  const cleaned = normaliseText(value).toLocaleLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const aliases = {
    'rosegold': 'Rose Gold', 'rose gold': 'Rose Gold', 'pink gold': 'Rose Gold',
    'grey': 'Grey', 'gray': 'Grey', 'gunmetal': 'Gunmetal',
    'navy': 'Navy Blue', 'navy blue': 'Navy Blue', 'dark blue': 'Blue',
    'light blue': 'Blue', 'sky blue': 'Blue', 'royal blue': 'Blue',
    'dark green': 'Green', 'light green': 'Green', 'olive': 'Green', 'olive green': 'Green',
    'off white': 'White', 'ivory': 'White', 'cream': 'Cream',
    'champagne gold': 'Gold', 'yellow gold': 'Gold', '18k gold': 'Gold',
    'two tone': 'Two Tone', 'two-tone': 'Two Tone'
  };
  if (aliases[cleaned]) return aliases[cleaned];
  const title = cleaned.replace(/\b\w/g, char => char.toUpperCase());
  const known = ['Black', 'White', 'Silver', 'Gold', 'Bronze', 'Copper', 'Blue', 'Green', 'Red', 'Pink', 'Purple', 'Brown', 'Orange', 'Yellow', 'Grey', 'Cream', 'Beige', 'Gunmetal', 'Rose Gold', 'Navy Blue', 'Two Tone'];
  return known.find(colour => colour.toLocaleLowerCase() === cleaned) || title;
}

function getAttributeValues(product, config) {
  const value = getAttribute(product, config);
  const rawValues = Array.isArray(value) ? value : [value];
  if (config.key === 'colors') {
    // Treat each colour in a combination as an independent filter value.
    // Hyphens are normalized first so names such as "rose-gold" remain one colour.
    return uniqueValues(rawValues.flatMap(entry => String(entry || '').split(/[|,;/+&]|\band\b/i).map(part => canonicalMainColour(part))).filter(Boolean));
  }
  return uniqueValues(rawValues.flatMap(entry => String(entry || '').split(/[|,;]/)));
}

function priceOptions(items) {
  const prices = items.map(item => Number(item.salePrice ?? item.price)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!prices.length) return [];
  const step = 5000;
  const max = Math.ceil(prices[prices.length - 1] / step) * step;
  const options = [];
  for (let lower = 0; lower < max; lower += step) {
    const upper = lower + step;
    if (prices.some(price => price >= lower && price < upper)) options.push({ value: `${lower}-${upper}`, label: `KSh ${lower.toLocaleString('en-KE')} – ${upper.toLocaleString('en-KE')}` });
  }
  if (prices.some(price => price >= max)) options.push({ value: `${max}+`, label: `Above KSh ${max.toLocaleString('en-KE')}` });
  return options;
}

function renderBrandShop(items) {
  let host = document.getElementById('catalogueBrandShop');
  if (!host) {
    host = document.createElement('section');
    host.id = 'catalogueBrandShop';
    host.className = 'catalogue-brand-shop';
    const toolbar = document.querySelector('.catalogue-toolbar');
    toolbar?.insertAdjacentElement('beforebegin', host);
  }
  // Derive visible brands exclusively from products in the currently selected catalogue view.
  // Brand records supply logo metadata only; they must never introduce empty or
  // cross-category brands into the storefront filter.
  const names = uniqueValues(items.map(product => product.brand));
  if (!names.length) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  const wasOpen = !!host.querySelector('details')?.open;
  const recordMap = new Map(brandRecords.map(record => [normaliseText(record.name).toLocaleLowerCase(), record]));
  host.innerHTML = `<details class="home-shop-brands-details catalogue-brand-details" ${wasOpen ? 'open' : ''}>
    <summary class="home-shop-brands-heading"><span class="home-shop-brands-title"><span class="eyebrow">CURATED LABELS</span><strong>Shop by <em>brand.</em></strong></span><span class="home-shop-brands-toggle" aria-hidden="true"></span></summary>
    <div class="home-brand-grid catalogue-brand-grid">
      <button type="button" class="home-brand-tile catalogue-brand-tile ${!selectedBrand ? 'is-selected' : ''}" data-brand=""><span class="home-brand-logo home-brand-logo-missing"><span>ALL</span></span><strong class="home-brand-wordmark">All brands</strong><small>VIEW ALL ↗</small></button>
      ${names.map(name => {
        const record = recordMap.get(name.toLocaleLowerCase());
        const logo = safeCatalogueBrandLogoUrl(record?.logo);
        const initials = escapeCatalogueHtml(name.slice(0, 2).toUpperCase());
        const logoMarkup = logo
          ? `<span class="home-brand-logo"><img src="${escapeCatalogueHtml(logo)}" alt="${escapeCatalogueHtml(name)} logo" loading="lazy" decoding="async"><span class="home-brand-logo-fallback" aria-hidden="true" hidden>${initials}</span></span>`
          : `<span class="home-brand-logo home-brand-logo-missing" aria-hidden="true"><span>${initials}</span></span>`;
        return `<button type="button" class="home-brand-tile catalogue-brand-tile ${selectedBrand.toLocaleLowerCase() === name.toLocaleLowerCase() ? 'is-selected' : ''}" data-brand="${escapeCatalogueHtml(name)}" aria-pressed="${selectedBrand.toLocaleLowerCase() === name.toLocaleLowerCase()}">${logoMarkup}<strong class="home-brand-wordmark">${escapeCatalogueHtml(name)}</strong><small>EXPLORE ↗</small></button>`;
      }).join('')}
    </div>
  </details>`;
  host.querySelectorAll('.home-brand-logo img').forEach(image => image.addEventListener('error', () => {
    image.hidden = true;
    const fallback = image.nextElementSibling;
    if (fallback) fallback.hidden = false;
  }, { once: true }));
}

function renderDynamicFilters(items) {
  const search = catalogueControls.querySelector('#catalogueSearch');
  const sort = catalogueControls.querySelector('#sortProducts');
  const configs = collectionAttributeConfig();
  const fields = configs.map(config => ({ ...config, values: uniqueValues(items.flatMap(product => getAttributeValues(product, config))) })).filter(config => config.values.length);
  const prices = priceOptions(items);
  const current = selectedFilters;
  const selectMarkup = (key, label, values) => `<label class="catalogue-filter-field"><span>${escapeCatalogueHtml(label)}</span><select data-filter="${escapeCatalogueHtml(key)}" aria-label="Filter by ${escapeCatalogueHtml(label)}"><option value="">All ${escapeCatalogueHtml(label.toLowerCase())}</option>${values.map(value => {
    const option = typeof value === 'string' ? { value, label: value } : value;
    const displayLabel = key === 'fragrance_volume' && /^\d+(?:\.\d+)?$/.test(String(option.label)) ? `${option.label} ml` : option.label;
    return `<option value="${escapeCatalogueHtml(option.value)}" ${current[key] === option.value ? 'selected' : ''}>${escapeCatalogueHtml(displayLabel)}</option>`;
  }).join('')}</select></label>`;
  let host = document.getElementById('catalogueDynamicFilters');
  if (!host) {
    host = document.createElement('div');
    host.id = 'catalogueDynamicFilters';
    host.className = 'catalogue-dynamic-filters';
    sort.insertAdjacentElement('beforebegin', host);
  }
  const filterFieldsMarkup = `${fields.map(field => selectMarkup(field.key, field.label, field.values)).join('')}
    ${prices.length ? selectMarkup('price', 'Price range', prices) : ''}`;
  const activeFilterCount = Object.values(current).filter(Boolean).length;
  host.innerHTML = `<details class="catalogue-filter-panel">
    <summary class="catalogue-filter-summary"><span class="catalogue-filter-summary-title">Filter products</span><span class="catalogue-filter-summary-meta">${activeFilterCount ? `${activeFilterCount} applied` : 'Refine your selection'}</span><span class="catalogue-filter-chevron" aria-hidden="true">⌄</span></summary>
    <div class="catalogue-filter-panel-content"><div class="catalogue-filter-grid">${filterFieldsMarkup}</div>
    <button type="button" class="catalogue-clear-filters" id="clearCatalogueFilters">Clear filters</button></div>
  </details>`;
  host.querySelectorAll('select[data-filter]').forEach(select => select.addEventListener('change', () => {
    selectedFilters[select.dataset.filter] = select.value;
    currentPage = 1;
    renderCatalogue();
  }));
  host.querySelector('#clearCatalogueFilters')?.addEventListener('click', clearAllFilters);
  // Keep the search and sort controls in their existing toolbar while the collection-specific filters are inserted before sorting.
  if (search && search.parentElement !== catalogueControls) catalogueControls.prepend(search);
}

function safeCatalogueBrandLogoUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, window.location.origin);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.href;
  } catch { return ''; }
}

async function loadBrandRecords() {
  try {
    const response = await fetch(window.MM_CONFIG.apiUrl('/api/catalogue/brands'), { cache: 'no-store' });
    const body = await response.json();
    brandRecords = response.ok && Array.isArray(body.brands) ? body.brands : [];
  } catch { brandRecords = []; }
  if (!storefrontCatalogueLoading) renderCatalogue();
}

function applySelectedFilters(items) {
  const configs = collectionAttributeConfig();
  return items.filter(product => {
    if (selectedBrand && normaliseText(product.brand).toLocaleLowerCase() !== selectedBrand.toLocaleLowerCase()) return false;
    for (const config of configs) {
      const selected = selectedFilters[config.key];
      if (selected && !getAttributeValues(product, config).some(value => value.toLocaleLowerCase() === selected.toLocaleLowerCase())) return false;
    }
    if (selectedFilters.price) {
      const price = Number(product.salePrice ?? product.price);
      const match = selectedFilters.price.match(/^(\d+)-(\d+)$/);
      if (match && !(price >= Number(match[1]) && price < Number(match[2]))) return false;
      const above = selectedFilters.price.match(/^(\d+)\+$/);
      if (above && price < Number(above[1])) return false;
    }
    return true;
  });
}

function clearAllFilters() {
  selectedBrand = '';
  selectedFilters = {};
  if (!activeCollection) activeCategory = 'All';
  searchTerm = '';
  currentPage = 1;
  sortProducts.value = 'featured';
  catalogueSearch.value = '';
  renderCatalogue();
}

function renderCatalogue() {
  if (storefrontCatalogueLoading) {
    catalogueSummary.textContent = 'Loading collection…';
    catalogueGrid.innerHTML = productSkeletons(8);
    return;
  }
  const collectionItems = collectionProducts();
  renderBrandShop(collectionItems);
  renderDynamicFilters(collectionItems);
  categoryTabs.hidden = !!activeCollection || !!activeLabel;
  categoryTabs.innerHTML = categories.map(category => `<button type="button" class="filter-chip ${category === activeCategory ? 'selected' : ''}" data-category="${escapeCatalogueHtml(category)}">${escapeCatalogueHtml(category)}</button>`).join('');
  catalogueSearch.value = searchTerm;
  let visible = applySelectedFilters(collectionItems)
    .filter(product => !activeLabel || product.labels?.includes(activeLabel))
    .filter(product => `${product.name} ${product.category} ${product.tag} ${product.brand || ''} ${product.watchType || ''} ${product.productType || ''} ${product.gender || ''} ${JSON.stringify(product.attributes || {})}`.toLowerCase().includes(searchTerm.toLowerCase()));
  if (sortProducts.value === 'newest') visible = visible.sort((a, b) => Number(b.isNew) - Number(a.isNew));
  if (sortProducts.value === 'price-low') visible = visible.sort((a, b) => Number(a.salePrice ?? a.price) - Number(b.salePrice ?? b.price));
  if (sortProducts.value === 'price-high') visible = visible.sort((a, b) => Number(b.salePrice ?? b.price) - Number(a.salePrice ?? a.price));
  if (sortProducts.value === 'name-az') visible = visible.sort((a, b) => a.name.localeCompare(b.name));
  const collectionName = activeCollection === 'timepieces' ? 'Timepieces' : activeCollection === 'scents' ? 'The Scent Edit' : activeCollection === 'sneakers' ? 'Sneakers' : '';
  catalogueSearch.placeholder = activeCollection === 'timepieces' ? 'Search timepieces' : activeCollection === 'scents' ? 'Search perfumes' : activeCollection === 'sneakers' ? 'Search sneakers' : 'Search the catalogue';
  if (collectionName) document.title = `${collectionName} | M&M Luxe House`;
  const totalProducts = visible.length;
  const totalPages = Math.max(1, Math.ceil(totalProducts / PRODUCTS_PER_PAGE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  catalogueSummary.textContent = `${totalProducts} ${totalProducts === 1 ? 'piece' : 'pieces'}${collectionName ? ` in ${collectionName.toLowerCase()}` : activeLabel ? ` in the ${activeLabel.replace('_', ' ')} collection` : ''}`;
  const heading = document.querySelector('.page-heading h1');
  const intro = document.querySelector('.page-heading > p:last-child');
  if (heading && collectionName) heading.textContent = collectionName;
  if (intro && activeCollection === 'timepieces') intro.textContent = 'Discover refined timepieces selected for elegance, precision and personal style.';
  if (intro && activeCollection === 'scents') intro.textContent = 'Explore signature fragrances for every mood, moment and personal expression.';
  if (intro && activeCollection === 'sneakers') intro.textContent = 'Explore sneakers selected for everyday comfort, movement and personal style.';
  const startIndex = (currentPage - 1) * PRODUCTS_PER_PAGE;
  const pageProducts = visible.slice(startIndex, startIndex + PRODUCTS_PER_PAGE);
  catalogueGrid.innerHTML = pageProducts.length ? pageProducts.map(productCard).join('') : '<div class="no-results"><p>No pieces matched your search or filters.</p><button type="button" class="btn btn-outline" id="resetCatalogue">Clear filters</button></div>';
  renderCataloguePagination(totalProducts, totalPages);
  setupProductImageScroll(catalogueGrid);
}

function renderCataloguePagination(totalProducts, totalPages) {
  let pagination = document.getElementById('cataloguePagination');
  if (!pagination) {
    pagination = document.createElement('nav');
    pagination.id = 'cataloguePagination';
    pagination.className = 'catalogue-pagination';
    pagination.setAttribute('aria-label', 'Shop pages');
    catalogueGrid.insertAdjacentElement('afterend', pagination);
  }
  if (totalProducts <= PRODUCTS_PER_PAGE) { pagination.innerHTML = ''; pagination.hidden = true; return; }
  pagination.hidden = false;
  const pageButtons = [];
  const addPage = page => pageButtons.push(`<button type="button" class="pagination-page${page === currentPage ? ' selected' : ''}" data-page="${page}"${page === currentPage ? ' aria-current="page"' : ''}>${page}</button>`);
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  let previous = 0;
  [...pages].filter(page => page >= 1 && page <= totalPages).sort((a,b) => a-b).forEach(page => { if (previous && page - previous > 1) pageButtons.push('<span class="pagination-ellipsis" aria-hidden="true">…</span>'); addPage(page); previous = page; });
  pagination.innerHTML = `<button type="button" class="pagination-arrow" data-page="${currentPage-1}" ${currentPage===1?'disabled':''} aria-label="Previous page">‹ <span>Previous</span></button><div class="pagination-pages">${pageButtons.join('')}</div><button type="button" class="pagination-arrow" data-page="${currentPage+1}" ${currentPage===totalPages?'disabled':''} aria-label="Next page"><span>Next</span> ›</button><span class="pagination-count">Page ${currentPage} of ${totalPages}</span>`;
}

categoryTabs.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; activeCategory = button.dataset.category; selectedBrand = ''; selectedFilters = {}; currentPage = 1; renderCatalogue(); });
catalogueSearch.addEventListener('input', event => { searchTerm = event.target.value.trim(); currentPage = 1; renderCatalogue(); });
sortProducts.addEventListener('change', () => { currentPage = 1; renderCatalogue(); });
document.addEventListener('click', event => {
  const brandButton = event.target.closest('#catalogueBrandShop [data-brand]');
  if (brandButton) {
    selectedBrand = brandButton.dataset.brand || '';
    currentPage = 1;
    // Collapse the existing brand panel after a specific brand is chosen so results have more room.
    if (selectedBrand) {
      const brandPanel = document.querySelector('#catalogueBrandShop .catalogue-brand-details');
      if (brandPanel) brandPanel.open = false;
    }
    renderCatalogue();
    return;
  }
  if (event.target.closest('#cataloguePagination [data-page]')) {
    const button = event.target.closest('#cataloguePagination [data-page]');
    if (button.disabled) return;
    const page = Number(button.dataset.page);
    if (!Number.isInteger(page) || page < 1) return;
    currentPage = page; renderCatalogue(); document.querySelector('.catalogue-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
catalogueGrid.addEventListener('click', event => { if (event.target.closest('#resetCatalogue')) clearAllFilters(); });
document.addEventListener('mm-luxe-catalogue-loaded', renderCatalogue);
loadBrandRecords();
renderCatalogue();
