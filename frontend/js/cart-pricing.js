/* Shared, defensive cart/product pricing helpers. Kept dependency-free for browser and Node tests. */
(function attachCartPricing(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MMCartPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCartPricing() {
  'use strict';

  function productVariants(product) {
    if (!product || typeof product !== 'object') return [];
    if (Array.isArray(product.variants) && product.variants.length) return product.variants.filter(Boolean);
    if (Array.isArray(product.models)) return product.models.filter(Boolean).map(name => typeof name === 'string' ? { name, _legacyBasePrice: true } : name);
    return [];
  }

  function usesVariations(product) {
    if (!product || typeof product !== 'object') return false;
    const variants = productVariants(product);
    // Sneaker sizes are mandatory purchase variations, even on older records
    // whose variationsEnabled flag was not migrated correctly.
    if (/sneakers?/i.test(String(product.category || product.categoryName || ''))) return true;
    if (product.variationsEnabled === true) return true;
    if (product.variationsEnabled === false) return false;
    return variants.length > 0; // legacy records predate the explicit toggle
  }

  function variantFor(product, name) {
    if (!product || typeof product !== 'object' || !usesVariations(product) || typeof name !== 'string' || !name.trim()) return null;
    return productVariants(product).find(variant => variant && String(variant.name || '').trim() === name.trim()) || null;
  }

  function productPrice(product, variantName) {
    if (!product || typeof product !== 'object') return NaN;
    let raw;
    if (usesVariations(product)) {
      const variant = variantFor(product, variantName);
      if (!variant) return NaN; // Never fall back to the base product price for a missing selection.
      raw = variant.salePrice ?? variant.price ?? (variant._legacyBasePrice ? (product.salePrice ?? product.price) : undefined);
    } else {
      raw = product.salePrice ?? product.price;
    }
    const price = Number(raw);
    return raw !== null && raw !== undefined && Number.isFinite(price) && price >= 0 ? price : NaN;
  }

  function resolveCartItem(item, getProductById) {
    if (!item || typeof item !== 'object') return { valid: false, reason: 'This bag item is not valid. Remove it and add the product again.' };
    const id = Number(item.id);
    const qty = Number(item.qty);
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 20) {
      return { valid: false, reason: 'This bag item has an invalid product or quantity. Remove it and add the product again.' };
    }
    const product = typeof getProductById === 'function' ? getProductById(id) : null;
    if (!product) return { valid: false, reason: 'A product in your bag is no longer available. Remove it and continue.' };
    if (product.available === false) return { valid: false, reason: `${product.name || 'A product'} is currently unavailable. Remove it or contact the shop.` };
    const variations = usesVariations(product);
    const selectedName = String(item.variant ?? item.model ?? '').trim();
    let variant = null;
    if (variations) {
      if (!productVariants(product).length) return { valid: false, reason: `${product.name}: purchase options are not configured. Please contact the shop.` };
      variant = variantFor(product, selectedName);
      if (!variant) return { valid: false, reason: `${product.name}: choose a valid purchase option again.` };
    }
    const price = productPrice(product, variations ? selectedName : undefined);
    if (!Number.isFinite(price)) return { valid: false, reason: `${product.name}: the price or selected option is unavailable. Please contact the shop.` };
    const colors = Array.isArray(product.colors) && product.colors.length ? product.colors : ['Default'];
    if (item.color && !colors.includes(item.color)) return { valid: false, reason: `${product.name}: the selected colour is no longer available. Please choose again.` };
    const color = item.color || colors[0];
    return { valid: true, item: { ...item, id, qty, color, variant: variations ? selectedName : '', key: item.key || `${id}-${color}-${selectedName}` }, product, variant, unitPrice: price, lineTotal: price * qty };
  }

  return { productVariants, usesVariations, variantFor, productPrice, resolveCartItem };
});
