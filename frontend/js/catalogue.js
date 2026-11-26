const catalogueGrid = document.getElementById('catalogueGrid');
const categoryTabs = document.getElementById('categoryTabs');
const catalogueSearch = document.getElementById('catalogueSearch');
const sortProducts = document.getElementById('sortProducts');
const brandFilter = document.getElementById('brandFilter');
const typeFilter = document.getElementById('typeFilter');
const genderFilter = document.getElementById('genderFilter');
const catalogueSummary = document.getElementById('catalogueSummary');
const parameters = new URLSearchParams(window.location.search);
const requestedCategory = parameters.get('category') || '';
let activeCategory = categories.includes(requestedCategory) ? requestedCategory : 'All';
let searchTerm = parameters.get('q') || '';
const activeLabel = parameters.get('label') || '';
const requestedCollection = String(parameters.get('collection') || '').trim().toLowerCase();
const activeCollection = ['timepieces', 'scents'].includes(requestedCollection) ? requestedCollection : '';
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
  categoryTabs.innerHTML = categories.map(category => `<button class="filter-chip ${category === activeCategory ? 'selected' : ''}" data-category="${category}">${category}</button>`).join('');
  catalogueSearch.value = searchTerm;
  let visible = products.filter(product => activeCategory === 'All' || product.category === activeCategory)
    .filter(product => !activeLabel || product.labels?.includes(activeLabel))
    .filter(product => !activeCollection || (product.collectionType || productCollectionType(product)) === activeCollection)
    .filter(product => !brandFilter.value || product.brand === brandFilter.value)
    .filter(product => !typeFilter.value || product.watchType === typeFilter.value)
    .filter(product => !genderFilter.value || product.gender === genderFilter.value)
    .filter(product => `${product.name} ${product.category} ${product.tag} ${product.brand || ''} ${product.watchType || ''} ${product.gender || ''}`.toLowerCase().includes(searchTerm.toLowerCase()));
  if (sortProducts.value === 'newest') visible = visible.sort((a, b) => Number(b.isNew) - Number(a.isNew));
  if (sortProducts.value === 'price-low') visible = visible.sort((a, b) => a.price - b.price);
  if (sortProducts.value === 'price-high') visible = visible.sort((a, b) => b.price - a.price);
  const collectionName = activeCollection === 'timepieces' ? 'Timepieces' : activeCollection === 'scents' ? 'The Scent Edit' : '';
  catalogueSummary.textContent = collectionName ? `Explore ${collectionName.toLowerCase()}` : activeLabel ? `Explore the ${activeLabel.replace('_', ' ')} collection` : activeCategory === 'All' ? 'Explore the collection' : `Explore ${activeCategory.toLowerCase()}`;
  const heading = document.querySelector('.page-heading h1');
  const intro = document.querySelector('.page-heading > p:last-child');
  if (heading && collectionName) heading.textContent = collectionName;
  if (intro && activeCollection === 'timepieces') intro.textContent = 'Discover refined timepieces selected for elegance, precision and personal style.';
  if (intro && activeCollection === 'scents') intro.textContent = 'Explore signature fragrances for every mood, moment and personal expression.';
  catalogueGrid.innerHTML = visible.length ? visible.map(productCard).join('') : '<div class="no-results"><p>No pieces matched your search.</p><button class="btn btn-outline" id="resetCatalogue">Clear filters</button></div>';
  setupProductImageScroll(catalogueGrid);
}
categoryTabs.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; activeCategory = button.dataset.category; renderCatalogue(); });
catalogueSearch.addEventListener('input', event => { searchTerm = event.target.value.trim(); renderCatalogue(); });
sortProducts.addEventListener('change', renderCatalogue);
[brandFilter, typeFilter, genderFilter].forEach(select => select.addEventListener('change', renderCatalogue));
catalogueGrid.addEventListener('click', event => { if (event.target.closest('#resetCatalogue')) { activeCategory = 'All'; searchTerm = ''; sortProducts.value = 'featured'; renderCatalogue(); } });
document.addEventListener('mm-luxe-catalogue-loaded', renderCatalogue);
renderCatalogue();
