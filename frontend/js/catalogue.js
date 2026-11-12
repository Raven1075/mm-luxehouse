const catalogueGrid = document.getElementById('catalogueGrid');
const categoryTabs = document.getElementById('categoryTabs');
const catalogueSearch = document.getElementById('catalogueSearch');
const sortProducts = document.getElementById('sortProducts');
const catalogueSummary = document.getElementById('catalogueSummary');
const parameters = new URLSearchParams(window.location.search);
let activeCategory = categories.includes(parameters.get('category')) ? parameters.get('category') : 'All';
let searchTerm = parameters.get('q') || '';

function renderCatalogue() {
  categoryTabs.innerHTML = categories.map(category => `<button class="filter-chip ${category === activeCategory ? 'selected' : ''}" data-category="${category}">${category}</button>`).join('');
  catalogueSearch.value = searchTerm;
  let visible = products.filter(product => activeCategory === 'All' || product.category === activeCategory).filter(product => `${product.name} ${product.category} ${product.tag}`.toLowerCase().includes(searchTerm.toLowerCase()));
  if (sortProducts.value === 'newest') visible = visible.sort((a, b) => Number(b.isNew) - Number(a.isNew));
  if (sortProducts.value === 'price-low') visible = visible.sort((a, b) => a.price - b.price);
  if (sortProducts.value === 'price-high') visible = visible.sort((a, b) => b.price - a.price);
  catalogueSummary.textContent = `${visible.length} ${visible.length === 1 ? 'piece' : 'pieces'} ${activeCategory === 'All' ? 'in the collection' : `in ${activeCategory.toLowerCase()}`}`;
  catalogueGrid.innerHTML = visible.length ? visible.map(productCard).join('') : '<div class="no-results"><p>No pieces matched your search.</p><button class="btn btn-outline" id="resetCatalogue">Clear filters</button></div>';
}
categoryTabs.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; activeCategory = button.dataset.category; renderCatalogue(); });
catalogueSearch.addEventListener('input', event => { searchTerm = event.target.value.trim(); renderCatalogue(); });
sortProducts.addEventListener('change', renderCatalogue);
catalogueGrid.addEventListener('click', event => { if (event.target.closest('#resetCatalogue')) { activeCategory = 'All'; searchTerm = ''; sortProducts.value = 'featured'; renderCatalogue(); } });
renderCatalogue();
