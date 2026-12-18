const Product = require('../models/Product');
const Category = require('../models/Category');
const Brand = require('../models/Brand');
const fallbackCatalogue = require('../../frontend/js/products.js');

function normaliseKeyFeatures(value) {
  const entries = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/\r?\n/)
      : [];
  return entries
    .map(item => String(item).replace(/^[•▪◦*-]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 30);
}

function publicProduct(product, categoryNames) {
  const categoryId = product.categoryId && product.categoryId._id ? String(product.categoryId._id) : String(product.categoryId || '');
  const category = (categoryNames && categoryNames.get(categoryId)) || (product.categoryId && product.categoryId.name) || product.category || '';
  const variants = (Array.isArray(product.variants) && product.variants.length ? product.variants
    : (Array.isArray(product.models) && product.models.length ? product.models : []))
    .map(variant => typeof variant === 'string' ? { name: variant, price: null, salePrice: null } : variant)
    // "Standard" is a legacy/import placeholder rather than a real storefront option.
    .filter(variant => variant && !/^standard$/i.test(String(variant.name || variant).trim()));
  const pricedVariants = variants.map(variant => {
    const regularPrice = variant.price == null ? product.price : variant.price;
    // Older records did not have a salePrice.  Their historical `price` remains
    // the amount charged, but all public records now expose an explicit sale
    // price so every consumer has one authoritative transactional value.
    const requestedSalePrice = variant.salePrice == null ? product.salePrice : variant.salePrice;
    const salePrice = Number.isFinite(Number(requestedSalePrice)) && Number(requestedSalePrice) >= 0 && Number(requestedSalePrice) <= regularPrice
      ? Number(requestedSalePrice)
      : regularPrice;
    const hasDiscount = salePrice < regularPrice;
    return {
      id: variant._id ? String(variant._id) : variant.name,
      name: variant.name,
      regularPrice,
      salePrice,
      price: salePrice, // Legacy client compatibility; never use as a reference price.
      discountPercentage: hasDiscount ? Math.round(((regularPrice - salePrice) / regularPrice) * 100) : 0,
      hasDiscount
    };
  });
  const images = Array.isArray(product.images) && product.images.length ? product.images : (product.image ? [product.image] : []);
  const colorImages = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : (product.colorImages || {});
  const isSneaker = /sneakers?/i.test(String(category || ''));
  // Sneaker sizes must always be selected explicitly; never publish a default size.
  const variationsEnabled = isSneaker || (!!product.variationsEnabled && pricedVariants.length > 0);
  const defaultVariant = variationsEnabled && !isSneaker ? (pricedVariants.find(variant => variant.id === String(product.defaultVariantId || '')) || pricedVariants[0]) : null;
  const regularPrice = defaultVariant ? defaultVariant.regularPrice : product.price;
  const salePrice = defaultVariant ? defaultVariant.salePrice : (product.salePrice != null && product.salePrice <= product.price ? product.salePrice : product.price);
  const hasDiscount = salePrice < regularPrice;
  return {
    id: product.legacyId,
    sku: product.sku || '',
    slug: product.slug,
    seoTitle: product.seoTitle || '',
    metaDescription: product.metaDescription || '',
    focusKeyword: product.focusKeyword || '',
    secondaryKeywords: Array.isArray(product.secondaryKeywords) ? product.secondaryKeywords : [],
    seoDescription: product.seoDescription || '',
    imageAltText: product.imageAltText || '',
    name: product.name,
    category,
    price: salePrice,
    regularPrice,
    salePrice,
    discountPercentage: hasDiscount ? Math.round(((regularPrice - salePrice) / regularPrice) * 100) : 0,
    hasDiscount,
    tag: product.tag,
    labels: Array.isArray(product.labels) ? product.labels : [],
    customLabels: Array.isArray(product.customLabels) ? product.customLabels : [],
    available: !product.archived && product.available && (product.stockQuantity == null || product.stockQuantity > 0),
    isNew: product.isNew,
    image: images[0] || product.image,
    images,
    videos: Array.isArray(product.videos) ? product.videos : [],
    description: product.description,
    keyFeatures: normaliseKeyFeatures(product.keyFeatures),
    colors: Array.isArray(product.colors) && product.colors.length ? product.colors : ['Default'],
    colorImages,
    variants: pricedVariants,
    variationsEnabled,
    defaultVariantId: defaultVariant?.id || null,
    brand: (product.brandId && product.brandId.name) || product.brand || '',
    brandId: product.brandId && product.brandId._id ? String(product.brandId._id) : (product.brandId ? String(product.brandId) : null),
    brandSlug: product.brandId && product.brandId.slug ? product.brandId.slug : '',
    productType: product.productType || product.watchType || '',
    watchType: product.productType || product.watchType || '',
    gender: product.gender || '',
    attributes: product.attributes instanceof Map ? Object.fromEntries(product.attributes) : (product.attributes || {})
  };
}

function catalogueFromProducts(products, categoryNames) {
  const rows = products.map(product => publicProduct(product, categoryNames));
  return { products: rows, getProductById: id => rows.find(product => product.id === Number(id)) };
}

async function loadStorefrontCatalogue(options = {}) {
  const homeView = options.homeView === true;
  // The homepage only needs card, price, variation and category-classification
  // fields. Avoid transferring long descriptions, videos and other detail data
  // from MongoDB on the critical homepage request.
  const homeProjection = 'legacyId sku categoryId brandId slug seoTitle metaDescription focusKeyword secondaryKeywords seoDescription imageAltText name price salePrice tag labels customLabels available archived isNew image images colors models variants variationsEnabled defaultVariantId brand productType watchType gender attributes stockQuantity';
  const productQuery = Product.find({ shopId: null, archived: { $ne: true } });
  if (homeView) productQuery.select(homeProjection);
  const [products, categories] = await Promise.all([
    productQuery.populate('categoryId', 'name attributes').populate('brandId', 'name slug active').sort({ legacyId: 1 }).lean(),
    Category.find({ shopId: null, active: { $ne: false } }).select('_id name parentId attributes active').lean()
  ]);
  if (!products.length) return fallbackCatalogue;
  const activeCategoryIds = new Set(categories.map(category => String(category._id)));
  const storefrontProducts = products.filter(product => activeCategoryIds.has(String(product.categoryId?._id || product.categoryId || '')));
  const byId = new Map(categories.map(category => [String(category._id), category]));
  const labelFor = (id, seen = new Set()) => {
    const key = String(id || '');
    const category = byId.get(key);
    if (!category) return '';
    if (seen.has(key)) return category.name;
    seen.add(key);
    const parentPath = category.parentId ? labelFor(category.parentId, seen) : '';
    return parentPath ? `${parentPath} › ${category.name}` : category.name;
  };
  const names = new Map(categories.map(category => [String(category._id), labelFor(category._id)]));
  const rows = catalogueFromProducts(storefrontProducts, names);
  rows.products.forEach((row, index) => { row.attributeDefinitions = storefrontProducts[index].categoryId?.attributes || []; });
  return rows;
}

async function publicStorefrontCatalogue() {
  const catalogue = await loadStorefrontCatalogue();
  const categories = [...new Set(catalogue.products.map(product => product.category))];
  return { categories: ['All', ...categories], products: catalogue.products };
}

function compactHomeCatalogue(catalogue) {
  const classificationKeys = ['audience', 'fragrance_type', 'watch_type', 'product_type'];
  return {
    categories: catalogue.categories,
    products: catalogue.products.map(product => {
      const attributes = Object.fromEntries(classificationKeys
        .filter(key => product.attributes && product.attributes[key] !== undefined)
        .map(key => [key, product.attributes[key]]));
      const images = (Array.isArray(product.images) && product.images.length ? product.images : [product.image].filter(Boolean)).slice(0, 2);
      return {
        ...product,
        image: images[0] || product.image,
        images,
        videos: [],
        description: '',
        keyFeatures: [],
        colorImages: {},
        attributes
      };
    })
  };
}

async function publicHomeCatalogue() {
  const catalogue = await loadStorefrontCatalogue({ homeView: true });
  const categories = [...new Set(catalogue.products.map(product => product.category))];
  return compactHomeCatalogue({ categories: ['All', ...categories], products: catalogue.products });
}

module.exports = { normaliseKeyFeatures, publicProduct, catalogueFromProducts, loadStorefrontCatalogue, publicStorefrontCatalogue, compactHomeCatalogue, publicHomeCatalogue, Category };
