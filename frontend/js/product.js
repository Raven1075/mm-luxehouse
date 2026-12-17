const productPage = document.getElementById('productPage');
function escapeDescription(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function formatDescription(value) {
  const source = String(value ?? '').replace(/\\r\\n|\\n|\\r/g, '\n').replace(/\u00a0/g, ' ').trim();
  const lines = source.replace(/\s+(?=(?:#{1,4}\s*)?(?:✨\s*)?(?:Key\s+Features|Available\s+Colours?|Why\s+Choose|Features|Specifications)\b)/gi, '\n').replace(/\s+(?=[•▪◦]\s*\*?\*?\S)/g, '\n').split(/\r?\n/);
  const blocks = [];
  let paragraph = [], list = [], listKind = 'ul';
  const inline = text => escapeDescription(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/__(.+?)__/g, '<strong>$1</strong>').replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  const flushParagraph = () => { if (paragraph.length) blocks.push(`<p>${paragraph.map(inline).join('<br>')}</p>`); paragraph = []; };
  const flushList = () => { if (list.length) blocks.push(`<${listKind}>${list.map(item => `<li>${inline(item)}</li>`).join('')}</${listKind}>`); list = []; };
  const flushAll = () => { flushParagraph(); flushList(); };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushAll(); continue; }
    const heading = line.match(/^(?:#{1,4}\s*)?(?:✨\s*)?(Key\s+Features|Available\s+Colours?|Why\s+Choose[^:]*)\s*:?[\s✨🎨💎]*$/i);
    if (heading) { flushAll(); blocks.push(`<h3>${inline(heading[1])}</h3>`); continue; }
    const bullet = line.match(/^(?:[•▪◦*-]\s*|\d+[.)]\s+)(.+)$/);
    if (bullet) { flushParagraph(); const nextKind = /^\d/.test(line) ? 'ol' : 'ul'; if (list.length && listKind !== nextKind) flushList(); listKind = nextKind; list.push(bullet[1]); continue; }
    flushList();
    const markdownTitle = line.match(/^\*\*(.+?)\*\*$/);
    if (markdownTitle && /^(?:Key Features|Available Colours?|Why Choose)/i.test(markdownTitle[1])) { flushParagraph(); blocks.push(`<h3>${inline(markdownTitle[1])}</h3>`); }
    else paragraph.push(line);
  }
  flushAll();
  return blocks.join('') || '<p>No description has been added yet.</p>';
}

function formatFeature(value) {
  const escaped = escapeDescription(value);
  const parts = escaped.match(/^(.{1,90}?)(?:\s*(?:—|–|:)\s+)(.+)$/);
  return parts ? `<strong>${parts[1]}</strong> ${parts[2]}` : escaped;
}

function legacyKeyFeatures(value) {
  const lines = String(value ?? '').replace(/\\r\\n|\\n|\\r/g, '\n').split(/\r?\n/).map(line => line.trim());
  const start = lines.findIndex(line => /^(?:#{1,4}\s*)?(?:✨\s*)?key\s+features\b/i.test(line));
  if (start < 0) return [];
  const features = [];
  for (const line of lines.slice(start + 1)) {
    if (/^(?:#{1,4}\s*)?(?:🎨\s*)?(?:available\s+colou?rs?|why\s+choose\b|specifications)\b/i.test(line)) break;
    const bullet = line.match(/^(?:[•▪◦*-]\s*|\d+[.)]\s+)(.+)$/);
    if (bullet) features.push(bullet[1].trim());
  }
  return features;
}

function descriptionWithoutLegacyKeyFeatures(value) {
  const lines = String(value ?? '').replace(/\\r\\n|\\n|\\r/g, '\n').split(/\r?\n/);
  let omitting = false;
  return lines.filter(raw => {
    const line = raw.trim();
    if (/^(?:#{1,4}\s*)?(?:✨\s*)?key\s+features\b/i.test(line)) { omitting = true; return false; }
    if (omitting && /^(?:#{1,4}\s*)?(?:🎨|💎)?\s*(?:available\s+colou?rs?|why\s+choose\b|specifications)\b/i.test(line)) omitting = false;
    return !omitting;
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function getProductDetailAction(product, selectedColor, selectedVariant) {
  const option = selectedVariant ? ` and would like to know more about the ${selectedVariant}` : '';
  // Share the permanent, readable product URL on the public storefront domain.
  const shareBase = String(window.MM_CONFIG.storefrontBase || window.location.origin).replace(/\/+$/, '');
  const page = `${shareBase}/products/${encodeURIComponent(product.slug || product.id)}`;
  const rawPrice = (selectedVariant && (selectedVariant.salePrice ?? selectedVariant.price)) ?? product.salePrice ?? product.price ?? product.regularPrice;
  const numericPrice = Number(rawPrice);
  const displayPrice = rawPrice !== null && rawPrice !== undefined && rawPrice !== '' && Number.isFinite(numericPrice) ? formatMoney(numericPrice) : 'Price available on request';
  const details = [
    `Hello M&M Luxe House! I'm interested in ${product.name}${option}. Please confirm availability.`,
    `SKU: ${product.sku || 'To be confirmed'}`,
    `Colour: ${selectedColor || 'Not specified'}`,
    `Price: ${displayPrice}`,
    `Product details and photo: ${page}`
  ].join('\n\n');
  // Use WhatsApp's explicit send-to-number URL. This opens the business chat
  // directly instead of invoking the device's generic share/contact chooser.
  return `https://api.whatsapp.com/send?phone=254790056640&text=${encodeURIComponent(details)}`;
}

function setMeta(selector, attribute, value, createName) {
  let element = document.head.querySelector(selector);
  if (!element) {
    element = document.createElement('meta');
    const selectorMatch = selector.match(/meta\[(name|property)=\"([^\"]+)\"\]/);
    if (selectorMatch) element.setAttribute(selectorMatch[1], selectorMatch[2]);
    else if (createName) element.setAttribute('name', createName);
    document.head.appendChild(element);
  }
  element.setAttribute(attribute, value);
}

function applyProductSeo(product) {
  const title = String(product.seoTitle || `${product.name} | M&M Luxe House Kenya`).slice(0, 70);
  const description = String(product.metaDescription || product.seoDescription || product.description || `Shop ${product.name} at M&M Luxe House. Kenya-wide delivery available.`).replace(/\s+/g, ' ').slice(0, 170);
  const canonicalUrl = `${String(window.MM_CONFIG.storefrontBase || window.location.origin).replace(/\/+$/, '')}/products/${encodeURIComponent(product.slug || product.id)}`;
  const imageAlt = product.imageAltText || product.name;
  document.title = title;
  setMeta('meta[name="description"]', 'content', description, 'description');
  setMeta('meta[property="og:type"]', 'content', 'product');
  setMeta('meta[property="og:site_name"]', 'content', 'M&M Luxe House');
  setMeta('meta[property="og:title"]', 'content', title);
  setMeta('meta[property="og:description"]', 'content', description);
  setMeta('meta[property="og:url"]', 'content', canonicalUrl);
  setMeta('meta[property="og:image"]', 'content', product.image || '');
  setMeta('meta[property="og:image:alt"]', 'content', imageAlt);
  setMeta('meta[name="twitter:card"]', 'content', 'summary_large_image', 'twitter:card');
  setMeta('meta[name="twitter:title"]', 'content', title, 'twitter:title');
  setMeta('meta[name="twitter:description"]', 'content', description, 'twitter:description');
  setMeta('meta[name="twitter:image"]', 'content', product.image || '', 'twitter:image');
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = canonicalUrl;
  // Product + Offer structured data for Google's product rich-result systems.
  // Keep values tied to the actual catalogue record; never manufacture ratings.
  const existing = document.getElementById('productStructuredData');
  if (existing) existing.remove();
  const absoluteImage = value => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try { return new URL(raw, window.location.origin).href; } catch { return ''; }
  };
  const productImages = [...new Set((Array.isArray(product.images) ? product.images : [])
    .concat(product.image || []).map(absoluteImage).filter(Boolean))];
  const rawPrice = product.salePrice ?? product.price;
  const numericPrice = Number(rawPrice);
  const hasValidPrice = Number.isFinite(numericPrice) && numericPrice >= 0;
  const hasStockValue = product.stockQuantity !== null && product.stockQuantity !== undefined && product.stockQuantity !== '' && Number.isFinite(Number(product.stockQuantity));
  const inStock = product.available !== false && !(hasStockValue && Number(product.stockQuantity) <= 0);
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${canonicalUrl}#product`,
    name: product.name,
    description: product.seoDescription || product.description || description,
    image: productImages,
    url: canonicalUrl,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    sku: product.sku || undefined,
    brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
    category: product.category || undefined,
    offers: hasValidPrice ? {
      '@type': 'Offer',
      url: canonicalUrl,
      priceCurrency: 'KES',
      price: numericPrice.toFixed(2),
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': 'https://mmluxe.co.ke/#organization' }
    } : undefined
  };
  const productScript = document.createElement('script');
  productScript.id = 'productStructuredData';
  productScript.type = 'application/ld+json';
  productScript.textContent = JSON.stringify(structuredData).replace(/</g, '\\u003c');
  document.head.appendChild(productScript);

  const oldBreadcrumbs = document.getElementById('productBreadcrumbStructuredData');
  if (oldBreadcrumbs) oldBreadcrumbs.remove();
  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://mmluxe.co.ke/' },
    { '@type': 'ListItem', position: 2, name: 'Shop', item: 'https://mmluxe.co.ke/products.html' }
  ];
  breadcrumbItems.push({ '@type': 'ListItem', position: 3, name: product.name, item: canonicalUrl });
  const breadcrumbScript = document.createElement('script');
  breadcrumbScript.id = 'productBreadcrumbStructuredData';
  breadcrumbScript.type = 'application/ld+json';
  breadcrumbScript.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: breadcrumbItems }).replace(/</g, '\\u003c');
  document.head.appendChild(breadcrumbScript);
}

function renderProductPage() {
  if (storefrontCatalogueLoading) {
    productPage.innerHTML = '<section class="product-detail product-detail-loading" aria-label="Loading product"><div class="product-detail-media"><div class="skeleton-block skeleton-image"></div></div><div class="product-detail-info"><span class="skeleton-block skeleton-line short"></span><span class="skeleton-block skeleton-line"></span><span class="skeleton-block skeleton-line medium"></span><span class="skeleton-block skeleton-line"></span></div></section>';
    return;
  }
  const params = new URLSearchParams(window.location.search);
  const pathMatch = window.location.pathname.match(/^\/products\/([^/]+)\/?$/i);
  let pathSlug = '';
  try { pathSlug = pathMatch ? decodeURIComponent(pathMatch[1]) : ''; } catch (_) { pathSlug = ''; }
  const requestedSlug = pathSlug || params.get('slug');
  const detailProduct = (typeof getProductBySlug === 'function' && getProductBySlug(requestedSlug)) || getProductById(params.get('id'));
  if (detailProduct && pathMatch) {
    const canonicalSlug = detailProduct.slug || (typeof productUrlSlug === 'function' ? productUrlSlug(detailProduct) : '');
    if (canonicalSlug && canonicalSlug !== pathSlug) {
      window.history.replaceState({}, '', `/products/${encodeURIComponent(canonicalSlug)}`);
    }
  } else if (detailProduct && params.get('slug')) {
    const canonicalSlug = detailProduct.slug || (typeof productUrlSlug === 'function' ? productUrlSlug(detailProduct) : '');
    if (canonicalSlug) window.history.replaceState({}, '', `/products/${encodeURIComponent(canonicalSlug)}`);
  }
  if (detailProduct) applyProductSeo(detailProduct);
  if (!detailProduct) {
    productPage.innerHTML = '<section class="not-found"><p class="eyebrow">NOT FOUND</p><h1>That piece is no longer here.</h1><a class="btn btn-primary" href="products.html">Back to the catalogue <span>→</span></a></section>';
    return;
  }
  detailProduct.variants = (Array.isArray(detailProduct.variants) ? detailProduct.variants : []).filter(variant => variant && String(variant.name || '').trim() && !/^standard$/i.test(String(variant.name).trim()));
  const hasColourOptions = detailProduct.colors.some(color => color && color !== 'Default');
  const theme = productTheme(detailProduct);
  let selectedColor = hasColourOptions ? detailProduct.colors[0] : 'Default';
  const sneakerProduct = /sneakers?/i.test(String(detailProduct.category || ''));
  const configuredDefault = detailProduct.variants.find(variant => variant.id === detailProduct.defaultVariantId);
  let selectedVariant = detailProduct.variationsEnabled ? (sneakerProduct ? null : (configuredDefault || null)) : { name: '', price: detailProduct.salePrice, regularPrice: detailProduct.regularPrice, salePrice: detailProduct.salePrice, hasDiscount: detailProduct.hasDiscount, discountPercentage: detailProduct.discountPercentage };
  // Randomise the 'More for your edit' recommendations on each product view,
  // while keeping every suggestion in the same category AND audience.
  const audienceKey = product => {
    const raw = product?.attributes?.audience ?? product?.audience ?? product?.gender ?? '';
    const values = Array.isArray(raw) ? raw : String(raw).split(/[;,|]/);
    return values.map(value => String(value).trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean).sort().join('|');
  };
  const currentCategory = String(detailProduct.category || '').trim().toLowerCase();
  const currentAudience = audienceKey(detailProduct);
  const relatedPool = products.filter(product =>
    product.id !== detailProduct.id &&
    String(product.category || '').trim().toLowerCase() === currentCategory &&
    audienceKey(product) === currentAudience
  );
  // Fisher-Yates shuffle avoids always favouring the first products in the catalogue.
  for (let index = relatedPool.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [relatedPool[index], relatedPool[swapIndex]] = [relatedPool[swapIndex], relatedPool[index]];
  }
  const relatedProducts = relatedPool.slice(0, 4);
  const images = detailProduct.images.length ? detailProduct.images : [detailProduct.image];
  const videos = Array.isArray(detailProduct.videos)
    ? detailProduct.videos.filter(source => typeof source === 'string' && source.trim())
    : [];
  const initialImage = detailProduct.colorImages?.[selectedColor] || images[0];
  const priceMarkup = variant => variant.hasDiscount
    ? `<strong class="sale-price">${formatMoney(variant.salePrice)}</strong> <s class="regular-price">${formatMoney(variant.regularPrice)}</s> <span class="discount-badge">-${variant.discountPercentage}% OFF</span>`
    : formatMoney(variant.salePrice);
  const productFeatures = Array.isArray(detailProduct.keyFeatures) && detailProduct.keyFeatures.length ? detailProduct.keyFeatures : legacyKeyFeatures(detailProduct.description);
  const descriptionForDisplay = Array.isArray(detailProduct.keyFeatures) && detailProduct.keyFeatures.length ? detailProduct.description : descriptionWithoutLegacyKeyFeatures(detailProduct.description);
  // The category owns the attribute definitions. This keeps a perfume from
  // inheriting clothing/watch fields and avoids exposing internal raw metadata.
  const ignoredValues = new Set(['', 'null', 'undefined', 'n/a', 'na', '-', 'default']);
  const productSpecs = (detailProduct.attributeDefinitions || [])
    .map(definition => ({ key: definition.key, label: definition.key === 'audience' ? 'Gender' : definition.label, value: detailProduct.attributes?.[definition.key], unit: definition.unit || '' }))
    .filter(item => item.label && item.value !== undefined && item.value !== null && !ignoredValues.has(String(item.value).trim().toLowerCase()))
    .filter((item, index, items) => items.findIndex(candidate => candidate.label === item.label) === index);
  if (!productSpecs.some(item => item.key === 'audience') && detailProduct.gender) productSpecs.push({ key: 'gender', label: 'Gender', value: detailProduct.gender, unit: '' });
  const attributeMarkup = productSpecs.length ? `<section class="product-specifications specification-theme-${theme.specification}" aria-label="Product specifications"><p class="product-spec-heading">Specifications</p><div class="product-attributes">${productSpecs.map(item => `<div class="product-spec"><span>${escapeDescription(item.label)}</span><strong>${escapeDescription(item.value)}${item.unit ? ` ${escapeDescription(item.unit)}` : ''}</strong></div>`).join('')}</div></section>` : '';
  const featureMarkup = productFeatures.length
    ? `<section class="product-key-features"><h2>Key features</h2><ul>${productFeatures.map(feature => `<li>${formatFeature(feature)}</li>`).join('')}</ul></section>`
    : '';
  document.title = `${detailProduct.name} | M&M Luxe House`;
  const labelNames = { best_selling: 'BEST SELLERS', new: 'NEW', limited: 'LIMITED', hot_deals: 'HOT DEALS' };
  const productLabels = [...(detailProduct.labels || []).map(label => labelNames[label]).filter(Boolean), ...(detailProduct.customLabels || [])]
    .filter((label, index, all) => all.findIndex(item => item.toLowerCase() === label.toLowerCase()) === index);
  const promotionalMarkup = productLabels.length ? `<div class="product-labels detail-product-labels" aria-label="Product labels">${productLabels.map(label => `<span class="product-label">${escapeDescription(label)}</span>`).join('')}</div>` : '';
  const optionMarkup = detailProduct.variationsEnabled ? `<div class="option-group"><div class="option-label"><span>${sneakerProduct ? 'Size' : 'Option'}</span><span id="selectedVariant">${selectedVariant?.name || (sneakerProduct ? 'Choose a size' : 'Choose an option')}</span></div><div class="option-buttons" id="variantOptions">${detailProduct.variants.map(variant => `<button type="button" class="option-button ${selectedVariant?.id === variant.id ? 'selected' : ''}" data-variant="${variant.name}">${variant.name}${variant.salePrice !== detailProduct.salePrice ? ` · ${formatMoney(variant.salePrice)}` : ''}</button>`).join('')}</div></div>` : '';
  productPage.innerHTML = `<div class="breadcrumbs"><a href="index.html">Home</a> / <a href="products.html">Shop</a> / ${detailProduct.category} / ${detailProduct.name}</div><section class="product-detail"><div class="product-detail-media"><div class="product-hero-frame"><img id="heroProductImage" src="${initialImage}" alt="${escapeDescription(detailProduct.imageAltText || detailProduct.name)}" fetchpriority="high" decoding="async"></div><div class="product-gallery">${images.map((image, index) => `<button type="button" class="gallery-thumb ${image === initialImage ? 'selected' : ''}" data-image-index="${index}" aria-label="View product image ${index + 1}"><img src="${image}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>${featureMarkup ? `<div class="product-media-features">${featureMarkup}</div>` : ''}</div><div class="product-detail-info"><p class="eyebrow">THE M&amp;M LUXE EDIT</p>${promotionalMarkup}<h1>${detailProduct.name}</h1>${detailProduct.sku ? `<p class="product-sku">SKU: ${escapeDescription(detailProduct.sku)}</p>` : ''}<p class="detail-price" id="detailPrice">${priceMarkup(selectedVariant || detailProduct)}</p>${attributeMarkup}${hasColourOptions ? `<div class="option-group"><div class="option-label"><span>Colour</span><span id="selectedColor">${selectedColor}</span></div><div class="option-buttons" id="colorOptions">${detailProduct.colors.map((color, index) => { const colorImage = detailProduct.colorImages?.[color]; return `<button type="button" class="option-button color-option ${index === 0 ? 'selected' : ''}" data-color="${color}">${colorImage ? `<img src="${colorImage}" alt="" loading="lazy" decoding="async">` : ''}<span>${color}</span></button>`; }).join('')}</div></div>` : ''}${optionMarkup}<div class="detail-actions">${detailProduct.available ? `<button type="button" class="btn btn-primary detail-add" id="detailAdd"><svg class="detail-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></svg><span>Add to bag</span></button><button type="button" class="btn btn-primary" data-buy-now><svg class="detail-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m13 2-9 12h7l-1 8 10-13h-7l0-7Z"/></svg><span>Buy now</span></button>` : '<button type="button" class="btn btn-outline detail-add" disabled>Coming soon</button>'}<a class="btn btn-primary" data-enquire-whatsapp href="${getProductDetailAction(detailProduct, selectedColor, selectedVariant?.name, initialImage)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17"><path fill="currentColor" d="M12.04 2C6.58 2 2.15 6.4 2.15 11.83c0 1.74.46 3.44 1.34 4.94L2 22l5.39-1.41a10 10 0 0 0 4.65 1.18h.01c5.46 0 9.89-4.4 9.89-9.83C21.94 6.4 17.5 2 12.04 2zm5.76 13.9c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.12.11-1.81-.11-.41-.14-.95-.31-1.63-.61-2.87-1.24-4.74-4.13-4.88-4.32-.14-.19-1.15-1.53-1.15-2.92s.73-2.07 1-2.35c.24-.28.64-.41 1.02-.41.12 0 .23 0 .33.01.3.01.44.03.64.49.24.57.82 1.99.89 2.13.07.14.12.31.02.5-.09.19-.14.31-.28.48-.14.17-.29.37-.42.5-.14.14-.28.29-.12.56.16.27.71 1.17 1.52 1.89 1.05.93 1.93 1.22 2.2 1.36.28.14.37.1.53-.09.16-.19.7-.81.88-1.09.19-.28.37-.23.62-.14.26.1 1.63.77 1.91.91.26.14.44.21.53.33.09.12.09.68-.15 1.36z"/></svg>Enquire on WhatsApp <span>↗</span></a></div></div></section><section class="product-description-section"><div class="product-description-copy"><p class="eyebrow">PRODUCT DESCRIPTION</p><div class="detail-description">${formatDescription(descriptionForDisplay)}</div></div><div class="product-assurance"><div><strong>Curated quality</strong>Selected with your everyday in mind.</div><div><strong>Easy ordering</strong>Confirm your order directly on WhatsApp.</div><div><strong>Kenya-wide delivery</strong>Delivery details are confirmed with you.</div></div></section><section class="related-section"><div class="section-heading"><div><p class="eyebrow">YOU MAY ALSO LIKE</p><h2>More for <em>your edit.</em></h2></div></div><div class="product-grid">${relatedProducts.map(productCard).join('')}</div></section>`;
  if (videos.length) {
    const videoList = document.createElement('div');
    videoList.className = 'product-videos';
    videos.forEach((source, index) => {
      const video = document.createElement('video');
      video.controls = true; video.preload = 'metadata'; video.setAttribute('aria-label', `Product video ${index + 1}`);
      const file = document.createElement('source'); file.src = source.trim(); video.appendChild(file); videoList.appendChild(video);
    });
    const media = productPage.querySelector('.product-detail-media');
    const mediaFeatures = media?.querySelector('.product-media-features');
    if (media && mediaFeatures) media.insertBefore(videoList, mediaFeatures);
    else media?.appendChild(videoList);
  }

  // On phones, keep the purchase decision together: image first, then product
  // options and ordering actions, followed by video/features before description.
  // Desktop retains the media-column placement beneath the image gallery.
  const productMedia = productPage.querySelector('.product-detail-media');
  const productInfo = productPage.querySelector('.product-detail-info');
  const mediaFeatures = productMedia?.querySelector('.product-media-features');
  const videoList = productMedia?.querySelector('.product-videos');
  const detailActions = productInfo?.querySelector('.detail-actions');
  const mobileProductLayout = window.matchMedia('(max-width: 760px)');
  const arrangeProductMediaContent = () => {
    if (!productMedia || !productInfo || !detailActions) return;
    if (mobileProductLayout.matches) {
      let anchor = detailActions;
      if (videoList) { anchor.insertAdjacentElement('afterend', videoList); anchor = videoList; }
      if (mediaFeatures) anchor.insertAdjacentElement('afterend', mediaFeatures);
    } else {
      // Rebuild the original desktop order: gallery, video, key features.
      if (mediaFeatures) productMedia.appendChild(mediaFeatures);
      if (videoList) {
        if (mediaFeatures) productMedia.insertBefore(videoList, mediaFeatures);
        else productMedia.appendChild(videoList);
      }
    }
  };
  arrangeProductMediaContent();
  if (typeof mobileProductLayout.addEventListener === 'function') {
    mobileProductLayout.addEventListener('change', arrangeProductMediaContent);
  } else if (typeof mobileProductLayout.addListener === 'function') {
    mobileProductLayout.addListener(arrangeProductMediaContent);
  }
  // Product image viewer: click/tap the main image for fullscreen, zoom with controls or pinch.
  const heroImage = document.getElementById('heroProductImage');
  const imageViewer = document.createElement('div');
  imageViewer.className = 'product-image-viewer';
  imageViewer.setAttribute('role', 'dialog');
  imageViewer.setAttribute('aria-modal', 'true');
  imageViewer.setAttribute('aria-label', 'Full-screen product image viewer');
  imageViewer.innerHTML = `<button type="button" class="image-viewer-close" aria-label="Close image viewer">×</button><div class="image-viewer-stage"><img class="image-viewer-image" alt="${escapeDescription(detailProduct.imageAltText || detailProduct.name)}"></div><div class="image-viewer-arrows" aria-label="Browse product images"><button type="button" data-viewer-prev aria-label="Previous image">‹</button><button type="button" data-viewer-next aria-label="Next image">›</button></div><div class="image-viewer-controls"><button type="button" data-zoom-out aria-label="Zoom out">−</button><span data-zoom-level>100%</span><button type="button" data-zoom-in aria-label="Zoom in">+</button><button type="button" data-zoom-reset>Reset</button></div>`;
  document.body.appendChild(imageViewer);
  const viewerImage = imageViewer.querySelector('.image-viewer-image');
  const zoomLabel = imageViewer.querySelector('[data-zoom-level]');
  let imageZoom = 1;
  let activeImageIndex = Math.max(0, images.findIndex(image => image === (heroImage.currentSrc || heroImage.src)));
  const syncViewerImage = () => { if (!heroImage || !viewerImage) return; viewerImage.src = heroImage.currentSrc || heroImage.src; viewerImage.alt = heroImage.alt; };
  const showProductImage = index => {
    if (!images.length) return;
    activeImageIndex = (index + images.length) % images.length;
    heroImage.src = images[activeImageIndex];
    document.querySelectorAll('.gallery-thumb').forEach((thumb, i) => thumb.classList.toggle('selected', i === activeImageIndex));
    syncViewerImage();
    applyImageZoom(1);
    const enquireLink = document.querySelector('[data-enquire-whatsapp]');
    if (enquireLink) enquireLink.href = getProductDetailAction(detailProduct, selectedColor, selectedVariant?.name, images[activeImageIndex]);
  };
  const moveProductImage = direction => showProductImage(activeImageIndex + direction);
  const media = document.querySelector('.product-detail-media');
  const galleryArrows = document.createElement('div');
  galleryArrows.className = 'product-gallery-arrows';
  galleryArrows.setAttribute('aria-label', 'Browse product images');
  galleryArrows.innerHTML = '<button type="button" data-gallery-prev aria-label="Previous image">‹</button><button type="button" data-gallery-next aria-label="Next image">›</button>';
  if (images.length > 1) media?.querySelector('.product-hero-frame')?.appendChild(galleryArrows);
  galleryArrows.querySelector('[data-gallery-prev]')?.addEventListener('click', () => moveProductImage(-1));
  galleryArrows.querySelector('[data-gallery-next]')?.addEventListener('click', () => moveProductImage(1));
  imageViewer.querySelector('[data-viewer-prev]')?.addEventListener('click', () => moveProductImage(-1));
  imageViewer.querySelector('[data-viewer-next]')?.addEventListener('click', () => moveProductImage(1));
  const applyImageZoom = value => { imageZoom = Math.max(1, Math.min(4, value)); viewerImage.style.transform = `scale(${imageZoom})`; zoomLabel.textContent = `${Math.round(imageZoom * 100)}%`; };
  const openImageViewer = () => { syncViewerImage(); applyImageZoom(1); imageViewer.classList.add('is-open'); document.body.classList.add('image-viewer-open'); imageViewer.querySelector('.image-viewer-close').focus(); };
  const closeImageViewer = () => { imageViewer.classList.remove('is-open'); document.body.classList.remove('image-viewer-open'); heroImage.focus(); };
  heroImage.tabIndex = 0; heroImage.setAttribute('role', 'button'); heroImage.setAttribute('aria-label', 'Open product image in full screen'); heroImage.title = 'Tap to zoom and view full screen';
  heroImage.addEventListener('click', openImageViewer);
  heroImage.addEventListener('load', syncViewerImage);
  heroImage.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openImageViewer(); } });
  imageViewer.querySelector('.image-viewer-close').addEventListener('click', closeImageViewer);
  imageViewer.addEventListener('click', event => { if (event.target === imageViewer) closeImageViewer(); });
  imageViewer.querySelector('[data-zoom-in]').addEventListener('click', () => applyImageZoom(imageZoom + .25));
  imageViewer.querySelector('[data-zoom-out]').addEventListener('click', () => applyImageZoom(imageZoom - .25));
  imageViewer.querySelector('[data-zoom-reset]').addEventListener('click', () => applyImageZoom(1));
  viewerImage.addEventListener('dblclick', () => applyImageZoom(imageZoom === 1 ? 2 : 1));
  let pinchStartDistance = 0;
  let swipeStartX = 0, swipeStartY = 0, swipeTracking = false;
  const viewerStage = imageViewer.querySelector('.image-viewer-stage');
  viewerStage.addEventListener('touchstart', event => {
    if (event.touches.length === 1 && imageZoom <= 1.01) {
      swipeStartX = event.touches[0].clientX;
      swipeStartY = event.touches[0].clientY;
      swipeTracking = true;
    } else swipeTracking = false;
    if (event.touches.length === 2) {
      const [a, b] = event.touches;
      pinchStartDistance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }
  }, { passive: true });
  viewerStage.addEventListener('touchend', event => {
    if (swipeTracking && event.changedTouches.length === 1 && imageZoom <= 1.01) {
      const dx = event.changedTouches[0].clientX - swipeStartX;
      const dy = event.changedTouches[0].clientY - swipeStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25) moveProductImage(dx < 0 ? 1 : -1);
    }
    swipeTracking = false;
  }, { passive: true });
  viewerStage.addEventListener('touchcancel', () => { swipeTracking = false; }, { passive: true });
  viewerStage.addEventListener('touchmove', event => {
    if (event.touches.length !== 2 || !pinchStartDistance) return;
    event.preventDefault();
    const [a, b] = event.touches;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    applyImageZoom(imageZoom * (distance / pinchStartDistance));
    pinchStartDistance = distance;
  }, { passive: false });
  imageViewer.querySelector('.image-viewer-stage').addEventListener('touchend', event => {
    if (event.touches.length < 2) pinchStartDistance = 0;
  }, { passive: true });
  imageViewer.addEventListener('wheel', event => { if (!imageViewer.classList.contains('is-open')) return; event.preventDefault(); applyImageZoom(imageZoom + (event.deltaY < 0 ? .15 : -.15)); }, { passive: false });
  document.addEventListener('keydown', event => { if (!imageViewer.classList.contains('is-open')) return; if (event.key === 'Escape') closeImageViewer(); else if (event.key === 'ArrowRight') moveProductImage(1); else if (event.key === 'ArrowLeft') moveProductImage(-1); });
  document.getElementById('colorOptions')?.addEventListener('click', event => { const button = event.target.closest('[data-color]'); if (!button) return; selectedColor = button.dataset.color; document.querySelectorAll('#colorOptions [data-color]').forEach(item => item.classList.toggle('selected', item === button)); document.getElementById('selectedColor').textContent = selectedColor; const colorImage = detailProduct.colorImages?.[selectedColor]; if (colorImage) { const matchingIndex = images.findIndex(image => image === colorImage); if (matchingIndex >= 0) showProductImage(matchingIndex); else { heroImage.src = colorImage; syncViewerImage(); } document.querySelectorAll('.gallery-thumb').forEach((thumb, index) => thumb.classList.toggle('selected', images[index] === colorImage)); } });
  document.getElementById('variantOptions')?.addEventListener('click', event => { const button = event.target.closest('[data-variant]'); if (!button) return; selectedVariant = detailProduct.variants.find(variant => variant.name === button.dataset.variant) || null; document.querySelectorAll('#variantOptions [data-variant]').forEach(item => item.classList.toggle('selected', item === button)); document.getElementById('selectedVariant').textContent = selectedVariant.name; document.getElementById('detailPrice').innerHTML = priceMarkup(selectedVariant); const enquireLink = document.querySelector('[data-enquire-whatsapp]'); if (enquireLink) enquireLink.href = getProductDetailAction(detailProduct, selectedColor, selectedVariant.name, heroImage?.currentSrc || heroImage?.src || initialImage); });
  document.querySelector('.product-gallery')?.addEventListener('click', event => { const button = event.target.closest('[data-image-index]'); if (!button) return; showProductImage(Number(button.dataset.imageIndex)); });
  document.getElementById('detailAdd')?.addEventListener('click', () => addToCart(detailProduct.id, { color: selectedColor, variant: selectedVariant?.name || '' }));
  document.querySelector('[data-buy-now]')?.addEventListener('click', () => {
    if (!detailProduct.available) return;
    if (addToCart(detailProduct.id, { color: selectedColor, variant: selectedVariant?.name || '', openDrawer: false })) window.location.href = 'checkout.html';
  });
  const enquireButton = document.querySelector('[data-enquire-whatsapp]');
  if (enquireButton) {
    enquireButton.href = getProductDetailAction(detailProduct, selectedColor, selectedVariant?.name, initialImage);
    enquireButton.target = '_blank';
    enquireButton.rel = 'noopener noreferrer';
    // Let the real anchor navigation handle the WhatsApp universal link. Avoid
    // window.open/navigator.share, which can trigger Android's generic chooser.
  }

  if (!detailProduct.variationsEnabled) {
    document.getElementById('variantOptions')?.closest('.option-group')?.remove();
  }
  setupProductImageScroll(productPage);
}

document.addEventListener('mm-luxe-catalogue-loaded', renderProductPage);
renderProductPage();
