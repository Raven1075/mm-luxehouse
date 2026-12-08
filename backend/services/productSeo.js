'use strict';

const SITE_NAME = 'M&M Luxe House';
const DEFAULT_STORE_URL = 'https://mmluxe.co.ke';

function cleanText(value, max = 2000) {
  return String(value == null ? '' : value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function absoluteUrl(value, base) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try { return new URL(raw, `${String(base || DEFAULT_STORE_URL).replace(/\/+$/, '')}/`).href; }
  catch (_) { return ''; }
}

function getProductSeo(product = {}, storefrontBase = DEFAULT_STORE_URL) {
  const brand = cleanText(product.brandId && product.brandId.name || product.brand, 80);
  const name = cleanText(product.name || 'Product', 160);
  const category = cleanText(product.categoryId && product.categoryId.name || product.category, 100);
  const brandName = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ` : '';
  const title = cleanText(product.seoTitle || `${brandName}${name} | ${SITE_NAME} Kenya`, 70);
  const sourceDescription = cleanText(product.metaDescription || product.seoDescription || product.description, 500);
  const productPhrase = `${brandName}${name}`.trim();
  const descriptionSource = sourceDescription
    ? (sourceDescription.toLowerCase().includes(name.toLowerCase()) ? sourceDescription : `${productPhrase}: ${sourceDescription}`)
    : `Shop ${productPhrase}${category ? ` in ${category.toLowerCase()}` : ''} at ${SITE_NAME}, Nairobi, Kenya. Kenya-wide delivery available.`;
  const description = cleanText(descriptionSource, 170);
  const focusKeyword = cleanText(product.focusKeyword || `${brandName}${name}`.trim(), 100);
  const slug = cleanText(product.slug || '', 120).toLowerCase();
  const canonicalUrl = `${String(storefrontBase || DEFAULT_STORE_URL).replace(/\/+$/, '')}/product.html?slug=${encodeURIComponent(slug)}`;
  const images = [...new Set((Array.isArray(product.images) ? product.images : []).concat(product.image || []).map(image => absoluteUrl(image, storefrontBase)).filter(Boolean))];
  const imageAlt = cleanText(product.imageAltText || `${brandName}${name}${category ? ` ${category}` : ''}`.trim(), 180);
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const selectedVariant = product.variationsEnabled && variants.length
    ? (variants.find(variant => String(variant._id || variant.id || '') === String(product.defaultVariantId || '')) || variants[0])
    : null;
  const regularPrice = Number(selectedVariant && selectedVariant.price != null ? selectedVariant.price : product.price);
  const selectedSale = selectedVariant && selectedVariant.salePrice != null ? selectedVariant.salePrice : product.salePrice;
  const price = Number(selectedSale != null ? selectedSale : regularPrice);
  const hasPrice = Number.isFinite(price) && price >= 0;
  const stockKnown = product.stockQuantity != null && Number.isFinite(Number(product.stockQuantity));
  const inStock = product.available !== false && !(stockKnown && Number(product.stockQuantity) <= 0);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${canonicalUrl}#product`,
    name: `${brandName}${name}`.trim(),
    description: description,
    image: images,
    sku: cleanText(product.sku || '', 40) || undefined,
    brand: brand ? { '@type': 'Brand', name: brand } : undefined,
    category: category || undefined,
    url: canonicalUrl,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    offers: hasPrice ? {
      '@type': 'Offer',
      url: canonicalUrl,
      priceCurrency: 'KES',
      price: price.toFixed(2),
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: SITE_NAME, url: `${String(storefrontBase || DEFAULT_STORE_URL).replace(/\/+$/, '')}/` }
    } : undefined
  };
  Object.keys(jsonLd).forEach(key => jsonLd[key] === undefined && delete jsonLd[key]);
  return { brand, name, category, title, description, focusKeyword, canonicalUrl, images, imageAlt, jsonLd, price, regularPrice, hasPrice, inStock };
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function renderProductFallback(product, seo) {
  const image = seo.images[0] || '';
  const description = cleanText(product.description || product.seoDescription || seo.description, 2000);
  const price = seo.hasPrice ? `KSh ${seo.price.toLocaleString('en-KE')}` : '';
  return `<main id="productPage"><article class="seo-product-fallback"><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/products.html">Shop</a>${seo.category ? ` / ${escapeHtml(seo.category)}` : ''}</nav><h1>${escapeHtml(`${seo.brand ? `${seo.brand} ` : ''}${seo.name}`.trim())}</h1>${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(seo.imageAlt)}" width="800" height="800">` : ''}${price ? `<p><strong>${escapeHtml(price)}</strong></p>` : ''}<p>${escapeHtml(description)}</p><p><a href="/products.html">Browse more products at ${SITE_NAME}</a></p></article></main>`;
}

module.exports = { getProductSeo, absoluteUrl, cleanText, escapeHtml, renderProductFallback };
