const isValidPrice = value => Number.isFinite(Number(value)) && Number(value) >= 0;
const isValidImage = value => typeof value === 'string' && /^(https?:\/\/|\/)/i.test(value.trim());

function auditCatalogue(products) {
  const issues = [];
  const seenSkus = new Map();
  const seenSlugs = new Map();
  const counts = {
    total: products.length,
    active: 0,
    archived: 0,
    unavailable: 0,
    trackedStock: 0,
    untrackedStock: 0,
    outOfStock: 0,
    missingSku: 0,
    missingImage: 0,
    missingCategory: 0,
    invalidPricing: 0,
    duplicateSku: 0,
    duplicateSlug: 0
  };

  const add = (product, code, severity, message) => issues.push({
    severity, code, legacyId: product.legacyId ?? null, sku: product.sku || null,
    name: product.name || '(unnamed product)', message
  });

  for (const product of products) {
    const archived = product.archived === true;
    if (archived) counts.archived++;
    else if (product.available === false) counts.unavailable++;
    else counts.active++;

    if (!product.sku || !String(product.sku).trim()) {
      counts.missingSku++;
      add(product, 'missing_sku', 'warning', 'Product has no SKU.');
    } else {
      const sku = String(product.sku).trim().toUpperCase();
      if (seenSkus.has(sku)) {
        counts.duplicateSku++;
        add(product, 'duplicate_sku', 'error', `SKU is also used by legacy product ${seenSkus.get(sku)}.`);
      } else seenSkus.set(sku, product.legacyId);
    }

    if (!product.slug || !String(product.slug).trim()) add(product, 'missing_slug', 'error', 'Product has no storefront slug.');
    else {
      const slug = String(product.slug).trim().toLowerCase();
      if (seenSlugs.has(slug)) {
        counts.duplicateSlug++;
        add(product, 'duplicate_slug', 'error', `Slug is also used by legacy product ${seenSlugs.get(slug)}.`);
      } else seenSlugs.set(slug, product.legacyId);
    }

    const categoryExists = product.categoryId && (typeof product.categoryId === 'object'
      ? Boolean(product.categoryId._id && product.categoryId.name)
      : true);
    if (!categoryExists) {
      counts.missingCategory++;
      add(product, 'missing_category', 'error', 'Product category is missing or its reference could not be resolved.');
    }

    const images = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
    const primaryImage = product.image || images[0];
    if (!isValidImage(primaryImage)) {
      counts.missingImage++;
      add(product, 'missing_image', 'error', 'Product has no usable primary image URL/path.');
    }
    if (images.length > 15) add(product, 'too_many_images', 'error', 'Product has more than 15 gallery images.');
    if (new Set(images.map(image => String(image).trim())).size !== images.length) {
      add(product, 'duplicate_images', 'warning', 'Product gallery contains duplicate image paths.');
    }

    const regular = Number(product.price);
    const sale = product.salePrice == null ? regular : Number(product.salePrice);
    let pricingValid = isValidPrice(regular) && isValidPrice(sale) && sale <= regular;
    for (const variant of (Array.isArray(product.variants) ? product.variants : [])) {
      const variantRegular = variant.price == null ? regular : Number(variant.price);
      const variantSale = variant.salePrice == null ? variantRegular : Number(variant.salePrice);
      if (!isValidPrice(variantRegular) || !isValidPrice(variantSale) || variantSale > variantRegular) pricingValid = false;
    }
    if (!pricingValid) {
      counts.invalidPricing++;
      add(product, 'invalid_pricing', 'error', 'Regular, sale or variant pricing is invalid.');
    }

    if (product.stockQuantity == null) counts.untrackedStock++;
    else if (!Number.isInteger(Number(product.stockQuantity)) || Number(product.stockQuantity) < 0) {
      add(product, 'invalid_stock', 'error', 'Stock quantity must be a non-negative whole number or null.');
    } else {
      counts.trackedStock++;
      if (Number(product.stockQuantity) === 0) counts.outOfStock++;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    summary: counts,
    errors: issues.filter(issue => issue.severity === 'error').length,
    warnings: issues.filter(issue => issue.severity === 'warning').length,
    issues
  };
}

module.exports = { auditCatalogue, isValidImage, isValidPrice };
