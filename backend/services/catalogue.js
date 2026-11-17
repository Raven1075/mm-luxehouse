const Product = require('../models/Product');
const Category = require('../models/Category');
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
  const variants = Array.isArray(product.variants) && product.variants.length ? product.variants
    : (Array.isArray(product.models) && product.models.length ? product.models : ['Standard']).map(name => ({ name, price: null, salePrice: null }));
  const pricedVariants = variants.map(variant => {
    const regularPrice = variant.price == null ? product.price : variant.price;
    const salePrice = variant.salePrice == null ? product.salePrice : variant.salePrice;
    return { name: variant.name, regularPrice, salePrice: salePrice != null && salePrice < regularPrice ? salePrice : null, price: salePrice != null && salePrice < regularPrice ? salePrice : regularPrice };
  });
  const images = Array.isArray(product.images) && product.images.length ? product.images : (product.image ? [product.image] : []);
  const colorImages = product.colorImages instanceof Map ? Object.fromEntries(product.colorImages) : (product.colorImages || {});
  const defaultVariant = pricedVariants[0];
  return {
    id: product.legacyId,
    slug: product.slug,
    name: product.name,
    category,
    price: defaultVariant ? defaultVariant.price : product.price,
    regularPrice: defaultVariant ? defaultVariant.regularPrice : product.price,
    salePrice: defaultVariant ? defaultVariant.salePrice : product.salePrice,
    tag: product.tag,
    available: !product.archived && product.available && (product.stockQuantity === null || product.stockQuantity > 0),
    isNew: product.isNew,
    image: images[0] || product.image,
    images,
    description: product.description,
    keyFeatures: normaliseKeyFeatures(product.keyFeatures),
    colors: Array.isArray(product.colors) && product.colors.length ? product.colors : ['Default'],
    colorImages,
    variants: pricedVariants,
    brand: product.brand || '',
    productType: product.productType || product.watchType || '',
    watchType: product.productType || product.watchType || '',
    gender: product.gender || ''
  };
}

function catalogueFromProducts(products, categoryNames) {
  const rows = products.map(product => publicProduct(product, categoryNames));
  return { products: rows, getProductById: id => rows.find(product => product.id === Number(id)) };
}

async function loadStorefrontCatalogue() {
  const [products, categories] = await Promise.all([
    Product.find({ shopId: null, archived: { $ne: true } }).populate('categoryId', 'name').sort({ legacyId: 1 }).lean(),
    Category.find({ shopId: null }).select('_id name parentId').lean()
  ]);
  if (!products.length) return fallbackCatalogue;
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
  return catalogueFromProducts(products, names);
}

async function publicStorefrontCatalogue() {
  const catalogue = await loadStorefrontCatalogue();
  const categories = [...new Set(catalogue.products.map(product => product.category))];
  return { categories: ['All', ...categories], products: catalogue.products };
}

module.exports = { normaliseKeyFeatures, publicProduct, catalogueFromProducts, loadStorefrontCatalogue, publicStorefrontCatalogue, Category };
