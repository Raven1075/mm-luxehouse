// Server-only fallback catalogue. Browsers start empty and render live catalogue data only.
const fallbackProducts = [
  { id: 1, slug: 'classic-rose-gold', name: 'Classic Rose Gold', category: 'Watches', price: 4500, tag: 'BESTSELLER', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=85', description: 'A refined everyday timepiece with a warm rose-gold finish and a quietly confident profile.', colors: ['Rose Gold', 'Silver'], models: ['36 mm', '40 mm'] },
  { id: 2, slug: 'minimal-steel-watch', name: 'Minimal Steel Watch', category: 'Watches', price: 3800, tag: 'TIMELESS PICK', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=900&q=85', description: 'Clean lines, polished steel and a versatile face designed to move easily from work to weekend.', colors: ['Silver', 'Black'], models: ['38 mm', '42 mm'] },
  { id: 3, slug: 'midnight-chronograph', name: 'Midnight Chronograph', category: 'Watches', price: 5200, tag: 'EDITOR’S PICK', available: true, isNew: true, image: 'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=900&q=85', description: 'A deep navy dial and precise chronograph details give this piece its considered, modern character.', colors: ['Midnight', 'Steel'], models: ['40 mm', '44 mm'] },
  { id: 4, slug: 'heritage-automatic', name: 'Heritage Automatic', category: 'Watches', price: 8900, tag: 'NEW ARRIVAL', available: true, isNew: true, image: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=900&q=85', description: 'An elevated automatic style with a substantial bracelet and enduring, classic proportions.', colors: ['Steel', 'Two Tone'], models: ['40 mm'] },
  { id: 5, slug: 'signature-smartphone', name: 'Signature Smartphone', category: 'Smartphones', price: 24900, tag: 'FEATURED', available: true, isNew: true, image: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=85', description: 'A streamlined everyday smartphone with a sharp display, reliable camera and elegant finish.', colors: ['Midnight', 'Silver', 'Rose'], models: ['128 GB', '256 GB'] },
  { id: 6, slug: 'everyday-smartphone', name: 'Everyday Smartphone', category: 'Smartphones', price: 18900, tag: 'CURATED PICK', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?auto=format&fit=crop&w=900&q=85', description: 'An easy, capable companion for everyday calls, photographs and entertainment.', colors: ['Black', 'Blue'], models: ['128 GB', '256 GB'] },
  { id: 7, slug: 'studio-earbuds', name: 'Studio Earbuds', category: 'Earbuds', price: 4200, tag: 'BESTSELLER', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=900&q=85', description: 'Comfortable wireless listening with clear sound and a compact charging case.', colors: ['Ivory', 'Charcoal'], models: ['Standard', 'Noise cancelling'] },
  { id: 8, slug: 'wireless-earbuds', name: 'Wireless Earbuds', category: 'Earbuds', price: 3200, tag: 'POPULAR', available: true, isNew: true, image: 'https://images.unsplash.com/photo-1608156639585-b3a032ef9689?auto=format&fit=crop&w=900&q=85', description: 'A lightweight pair made for calls, playlists and a polished on-the-go setup.', colors: ['White', 'Black'], models: ['Standard'] },
  { id: 9, slug: 'leather-watch-case', name: 'Leather Watch Case', category: 'Accessories', price: 2900, tag: 'THE DETAILS', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1495707902641-75cac588d2e9?auto=format&fit=crop&w=900&q=85', description: 'A handsome travel case that keeps one favourite timepiece protected and close at hand.', colors: ['Cognac', 'Black'], models: ['Single watch', 'Three watches'] },
  { id: 10, slug: 'magnetic-charging-stand', name: 'Magnetic Charging Stand', category: 'Accessories', price: 3500, tag: 'JUST IN', available: true, isNew: true, image: 'https://images.unsplash.com/photo-1586953208448-b95a79798f07?auto=format&fit=crop&w=900&q=85', description: 'A tidy bedside essential with a compact silhouette and thoughtful cable management.', colors: ['Charcoal', 'Ivory'], models: ['Single device'] },
  { id: 11, slug: 'everyday-leather-strap', name: 'Everyday Leather Strap', category: 'Accessories', price: 1800, tag: 'FINISHING TOUCH', available: true, isNew: false, image: 'https://images.unsplash.com/photo-1627123424574-724758594e93?auto=format&fit=crop&w=900&q=85', description: 'A supple replacement strap to refresh a favourite watch with an understated finish.', colors: ['Tan', 'Black', 'Navy'], models: ['20 mm', '22 mm'] },
  { id: 12, slug: 'rose-gold-mesh-watch', name: 'Rose Gold Mesh Watch', category: 'Watches', price: 6400, tag: 'LIMITED EDIT', available: false, isNew: false, image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=85', description: 'A delicate mesh bracelet and warm metallic finish for a more elevated everyday statement.', colors: ['Rose Gold'], models: ['36 mm'] }
];

const fallbackCategories = ['All', 'Watches', 'Perfumes', 'Sneakers', 'Accessories'];
let products = typeof window === 'undefined' ? fallbackProducts : [];
let categories = typeof window === 'undefined' ? fallbackCategories : ['All'];
let storefrontCatalogueLoading = typeof window !== 'undefined';
function productImageUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/uploads/products/')) return value;
  const configuredApi = window.MM_CONFIG?.apiBase;
  const localBackend = ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : window.location.origin;
  return new URL(value, configuredApi || localBackend).href;
}
function normaliseProducts() {
  products.forEach(product => {
    if (!Array.isArray(product.images) || !product.images.length) product.images = product.image ? [product.image] : [];
    product.image = productImageUrl(product.image);
    product.images = product.images.map(productImageUrl);
    if (product.colorImages && typeof product.colorImages === 'object') {
      product.colorImages = Object.fromEntries(Object.entries(product.colorImages).map(([color, image]) => [color, productImageUrl(image)]));
    }
    if (!Array.isArray(product.variants) || !product.variants.length) product.variants = (product.models && product.models.length ? product.models : []).map(name => ({ name, price: product.salePrice ?? product.price, regularPrice: product.regularPrice ?? product.price, salePrice: product.salePrice ?? product.price }));
    // "Standard" is an admin/import placeholder, not a choice a shopper can make.
    product.variants = product.variants.filter(variant => variant && String(variant.name || '').trim() && !/^standard$/i.test(String(variant.name).trim()));
    // Catalogues created before the toggle existed keep their established
    // options; only an explicit false means “use the standard price”.
    product.variationsEnabled = product.variationsEnabled !== false && product.variants.length > 0;
    product.defaultVariantId = product.variationsEnabled ? (product.defaultVariantId || null) : null;
    if (!product.colors || !product.colors.length) product.colors = ['Default'];
    if (product.regularPrice === undefined) product.regularPrice = product.price;
    if (product.salePrice === undefined || product.salePrice === null) product.salePrice = product.price;
    product.price = product.salePrice;
    product.labels = Array.isArray(product.labels) ? product.labels : [];
    product.hasDiscount = Number(product.salePrice) < Number(product.regularPrice);
    product.discountPercentage = product.hasDiscount && Number(product.regularPrice) > 0 ? Math.round(((product.regularPrice - product.salePrice) / product.regularPrice) * 100) : 0;
    product.variants.forEach(variant => {
      variant.regularPrice = variant.regularPrice ?? variant.price ?? product.regularPrice;
      variant.salePrice = variant.salePrice ?? variant.price ?? product.salePrice;
      variant.price = variant.salePrice;
      variant.hasDiscount = Number(variant.salePrice) < Number(variant.regularPrice);
      variant.discountPercentage = variant.hasDiscount && Number(variant.regularPrice) > 0 ? Math.round(((variant.regularPrice - variant.salePrice) / variant.regularPrice) * 100) : 0;
    });
  });
}
normaliseProducts();
const formatMoney = value => `KSh ${Number(value).toLocaleString('en-KE')}`;
const getProductById = id => products.find(product => String(product.id) === String(id));
// Resolve permanent product links consistently, including older catalogue records
// that have no stored slug and links created with the legacy numeric product ID.
const productUrlSlug = product => String(product?.slug || product?.name || '').trim().toLowerCase()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
const getProductBySlug = slug => {
  const requested = decodeURIComponent(String(slug || '')).trim().toLowerCase();
  if (!requested) return undefined;
  return products.find(product => {
    const stored = String(product.slug || '').trim().toLowerCase();
    return stored === requested || productUrlSlug(product) === requested || String(product.id) === requested;
  });
};

// Category-owned specification styling only. Gender remains product data and
// is rendered in specifications, never as a storefront badge.
const STOREFRONT_THEMES = {
  categories: { watches: 'teal', perfumes: 'rose-gold', fragrances: 'rose-gold', scents: 'rose-gold', sneakers: 'silver' }
};

function normaliseThemeValue(value) {
  return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
}

function productCollectionType(product) {
  // Prefer explicit catalogue classification. A scent must not become a watch
  // merely because a secondary attribute or description happens to mention one.
  const flatten = value => {
    if (value == null) return '';
    if (Array.isArray(value)) return value.map(flatten).join(' ');
    if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key} ${flatten(item)}`).join(' ');
    return String(value);
  };
  const normalise = value => flatten(value).toLowerCase().replace(/[_-]+/g, ' ');
  const identify = (value, allowSneaker = true) => {
    const text = normalise(value);
    const isWatch = /\b(watch(?:es)?|wristwatch(?:es)?|timepiece(?:s)?|horology)\b/.test(text);
    const isScent = /\b(perfume(?:s)?|parfum(?:s)?|fragrance(?:s)?|scent(?:s)?|cologne(?:s)?|edp|edt|extrait|eau de parfum|eau de toilette)\b/.test(text);
    const isSneaker = /\b(sneaker(?:s)?|trainers?|athletic shoes|sports shoes)\b/.test(text);
    if (allowSneaker && isSneaker && !isWatch && !isScent) return 'sneakers';
    if (isWatch !== isScent) return isWatch ? 'timepieces' : 'scents';
    return '';
  };
  for (const value of [product?.category, product?.productType, product?.type, product?.watchType]) {
    const result = identify(value);
    if (result) return result;
  }
  return identify([product?.name, product?.tag, product?.attributes, product?.description], false);
}

function productTheme(product) {
  const categoryValue = normaliseThemeValue(product?.category);
  const specification = Object.entries(STOREFRONT_THEMES.categories)
    .find(([key]) => categoryValue.includes(key))?.[1] || 'default';
  return { specification };
}

async function loadStorefrontCatalogue() {
  try {
    const homeView = !!document.querySelector('[data-home-categories]');
    const response = await fetch(window.MM_CONFIG.apiUrl(homeView ? '/api/catalogue?view=home' : '/api/catalogue'), homeView ? { priority: 'high' } : undefined);
    const catalogue = await response.json();
    if (!response.ok || !Array.isArray(catalogue.products) || !Array.isArray(catalogue.categories)) return;
    products.splice(0, products.length, ...catalogue.products);
    categories.splice(0, categories.length, ...catalogue.categories);
    normaliseProducts();
  } catch { }
  finally {
    storefrontCatalogueLoading = false;
    document.dispatchEvent(new CustomEvent('mm-luxe-catalogue-loaded'));
  }
}

// Lets the Express backend price orders from this same catalogue (no effect in the browser).
if (typeof module !== 'undefined' && module.exports) module.exports = { products, categories, formatMoney, getProductById, getProductBySlug, productTheme, productCollectionType, normaliseThemeValue };
if (typeof window !== 'undefined') loadStorefrontCatalogue();
