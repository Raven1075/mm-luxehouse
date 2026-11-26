const catalogueGrid = document.getElementById('catalogueGrid');
const categoryTabs = document.getElementById('categoryTabs');
const catalogueSearch = document.getElementById('catalogueSearch');
const sortProducts = document.getElementById('sortProducts');
const brandFilter = document.getElementById('brandFilter');
const typeFilter = document.getElementById('typeFilter');
const genderFilter = document.getElementById('genderFilter');
const catalogueSummary = document.getElementById('catalogueSummary');
const PRODUCTS_PER_PAGE = 20;
let currentPage = 1;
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
    : '';
const searchSuggestions = document.createElement('datalist');
searchSuggestions.id = 'catalogue-search-suggestions';
[...new Set(products.flatMap(product => [product.name, product.brand, product.productType, product.watchType, product.gender]).filter(Boolean))].sort().forEach(value => { const option = document.createElement('option'); option.value = value; searchSuggestions.appendChild(option); });
document.body.appendChild(searchSuggestions);
catalogueSearch.setAttribute('list', searchSuggestions.id);
catalogueSearch.setAttribute('autocomplete', 'on');

function fillFilter(select, field, label) {
  const values = [...new Set(products.map(product => product[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const selected = select.value || parameters.get(field) || '';
  select.replaceChildren(new Option(label, ''), ...values.map(value => new Option(value, value)));
  select.hidden = values.length === 0;
  select.value = values.includes(selected) ? selected : '';
}

function renderCatalogue() {
  if (storefrontCatalogueLoading) {
    catalogueSummary.textContent = 'Loading collection…';
    catalogueGrid.innerHTML = productSkeletons(8);
    return;
  }
  fillFilter(brandFilter, 'brand', 'All brands');
  fillFilter(typeFilter, 'productType', 'All types');
  fillFilter(genderFilter, 'gender', 'Everyone');
  categoryTabs.hidden = !!activeCollection || !!activeLabel;
  categoryTabs.innerHTML = categories.map(category => `<button type="button" class="filter-chip ${category === activeCategory ? 'selected' : ''}" data-category="${category}">${category}</button>`).join('');
  catalogueSearch.value = searchTerm;
  let visible = products.filter(product => activeCollection ? productCollectionType(product) === activeCollection : (activeCategory === 'All' || product.category === activeCategory))
    .filter(product => !activeLabel || product.labels?.includes(activeLabel))
    .filter(product => !brandFilter.value || String(product.brand || '').trim().toLocaleLowerCase() === brandFilter.value.trim().toLocaleLowerCase())
    .filter(product => !typeFilter.value || String(product.productType || '').trim() === typeFilter.value)
    .filter(product => !genderFilter.value || product.gender === genderFilter.value)
    .filter(product => `${product.name} ${product.category} ${product.tag} ${product.brand || ''} ${product.watchType || ''} ${product.gender || ''}`.toLowerCase().includes(searchTerm.toLowerCase()));
  if (sortProducts.value === 'newest') visible = visible.sort((a, b) => Number(b.isNew) - Number(a.isNew));
  if (sortProducts.value === 'price-low') visible = visible.sort((a, b) => a.price - b.price);
  if (sortProducts.value === 'price-high') visible = visible.sort((a, b) => b.price - a.price);
  const collectionName = activeCollection === 'timepieces' ? 'Timepieces' : activeCollection === 'scents' ? 'The Scent Edit' : '';
  const totalProducts = visible.length;
  const totalPages = Math.max(1, Math.ceil(totalProducts / PRODUCTS_PER_PAGE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  catalogueSummary.textContent = collectionName ? `Explore ${collectionName.toLowerCase()}` : activeLabel ? `Explore the ${activeLabel.replace('_', ' ')} collection` : `${activeCategory === 'All' ? 'Explore the collection' : `Explore ${activeCategory.toLowerCase()}`}`;
  const heading = document.querySelector('.page-heading h1');
  const intro = document.querySelector('.page-heading > p:last-child');
  if (heading && collectionName) heading.textContent = collectionName;
  if (intro && activeCollection === 'timepieces') intro.textContent = 'Discover refined timepieces selected for elegance, precision and personal style.';
  if (intro && activeCollection === 'scents') intro.textContent = 'Explore signature fragrances for every mood, moment and personal expression.';
  const startIndex = (currentPage - 1) * PRODUCTS_PER_PAGE;
  const pageProducts = visible.slice(startIndex, startIndex + PRODUCTS_PER_PAGE);
  catalogueGrid.innerHTML = pageProducts.length ? pageProducts.map(productCard).join('') : '<div class="no-results"><p>No pieces matched your search.</p><button type="button" class="btn btn-outline" id="resetCatalogue">Clear filters</button></div>';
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
  if (totalProducts <= PRODUCTS_PER_PAGE) {
    pagination.innerHTML = '';
    pagination.hidden = true;
    return;
  }
  pagination.hidden = false;
  const pageButtons = [];
  const addPage = page => pageButtons.push(`<button type="button" class="pagination-page${page === currentPage ? ' selected' : ''}" data-page="${page}"${page === currentPage ? ' aria-current="page"' : ''}>${page}</button>`);
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  let previous = 0;
  [...pages].filter(page => page >= 1 && page <= totalPages).sort((a,b) => a-b).forEach(page => {
    if (previous && page - previous > 1) pageButtons.push('<span class="pagination-ellipsis" aria-hidden="true">…</span>');
    addPage(page); previous = page;
  });
  pagination.innerHTML = `<button type="button" class="pagination-arrow" data-page="${currentPage-1}" ${currentPage===1?'disabled':''} aria-label="Previous page">‹ <span>Previous</span></button><div class="pagination-pages">${pageButtons.join('')}</div><button type="button" class="pagination-arrow" data-page="${currentPage+1}" ${currentPage===totalPages?'disabled':''} aria-label="Next page"><span>Next</span> ›</button><span class="pagination-count">Page ${currentPage} of ${totalPages}</span>`;
}
categoryTabs.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; activeCategory = button.dataset.category; currentPage = 1; renderCatalogue(); });
catalogueSearch.addEventListener('input', event => { searchTerm = event.target.value.trim(); currentPage = 1; renderCatalogue(); });
sortProducts.addEventListener('change', () => { currentPage = 1; renderCatalogue(); });
[brandFilter, typeFilter, genderFilter].forEach(select => select.addEventListener('change', () => { currentPage = 1; renderCatalogue(); }));
document.addEventListener('click', event => { const button = event.target.closest('#cataloguePagination [data-page]'); if (!button || button.disabled) return; const page = Number(button.dataset.page); if (!Number.isInteger(page) || page < 1) return; currentPage = page; renderCatalogue(); document.querySelector('.catalogue-section')?.scrollIntoView({behavior:'smooth',block:'start'}); });
catalogueGrid.addEventListener('click', event => { if (event.target.closest('#resetCatalogue')) { activeCategory = 'All'; searchTerm = ''; currentPage = 1; sortProducts.value = 'featured'; brandFilter.value = ''; typeFilter.value = ''; genderFilter.value = ''; renderCatalogue(); } });
document.addEventListener('mm-luxe-catalogue-loaded', renderCatalogue);
renderCatalogue();
