const productPage = document.getElementById('productPage');
const productReviews = {
  Watches: [
    { name: 'Njeri', rating: 5, text: 'Beautiful finish and the quality feels premium.' },
    { name: 'Kevin', rating: 5, text: 'The fit is perfect and I loved the packaging.' },
    { name: 'Asha', rating: 4, text: 'Elegant, understated and easy to wear every day.' }
  ],
  Smartphones: [
    { name: 'Brian', rating: 5, text: 'Fast, reliable and the camera quality is excellent.' },
    { name: 'Mariam', rating: 5, text: 'Very smooth daily use and feels premium in hand.' },
    { name: 'Sam', rating: 4, text: 'Great value for everyday work and travel.' }
  ],
  Earbuds: [
    { name: 'Lynn', rating: 5, text: 'Comfortable for long calls and the sound is crisp.' },
    { name: 'Omar', rating: 4, text: 'Perfect for commuting and workouts.' },
    { name: 'Tess', rating: 5, text: 'Love how compact the case is and the battery life.' }
  ],
  Accessories: [
    { name: 'Kim', rating: 5, text: 'Feels thoughtful and practical for travel.' },
    { name: 'Evans', rating: 4, text: 'Looks polished and is useful every day.' },
    { name: 'Jane', rating: 5, text: 'Delivered exactly as described and looks premium.' }
  ]
};

function getReviewsForProduct(product) {
  return productReviews[product.category] || [
    { name: 'Customer', rating: 5, text: 'A standout piece with thoughtful details and easy everyday styling.' },
    { name: 'Customer', rating: 4, text: 'Looks elevated and feels like a considered purchase.' },
    { name: 'Customer', rating: 5, text: 'The quality is excellent and the service was smooth.' }
  ];
}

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
  const message = encodeURIComponent(`Hello M&M Luxe House, I'm interested in ${product.name} (${selectedColor}, ${selectedVariant}). Please share availability and delivery details.`);
  return `https://wa.me/254790056640?text=${message}`;
}

function renderProductPage() {
  const detailProduct = getProductById(new URLSearchParams(window.location.search).get('id'));
  if (!detailProduct) {
    productPage.innerHTML = '<section class="not-found"><p class="eyebrow">NOT FOUND</p><h1>That piece is no longer here.</h1><a class="btn btn-primary" href="products.html">Back to the catalogue <span>→</span></a></section>';
    return;
  }
  let selectedColor = detailProduct.colors[0]; let selectedVariant = detailProduct.variants[0];
  const relatedProducts = products.filter(product => product.category === detailProduct.category && product.id !== detailProduct.id).slice(0, 4);
  const reviewItems = getReviewsForProduct(detailProduct).map(review => `<article class="review-card"><div class="review-stars">${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</div><p>“${review.text}”</p><strong>${review.name}</strong></article>`).join('');
  const images = detailProduct.images.length ? detailProduct.images : [detailProduct.image];
  const initialImage = detailProduct.colorImages?.[selectedColor] || images[0];
  const priceMarkup = variant => variant.salePrice != null
    ? `<strong class="sale-price">${formatMoney(variant.price)}</strong> <s class="regular-price">${formatMoney(variant.regularPrice)}</s>`
    : formatMoney(variant.price);
  const productFeatures = Array.isArray(detailProduct.keyFeatures) && detailProduct.keyFeatures.length ? detailProduct.keyFeatures : legacyKeyFeatures(detailProduct.description);
  const descriptionForDisplay = Array.isArray(detailProduct.keyFeatures) && detailProduct.keyFeatures.length ? detailProduct.description : descriptionWithoutLegacyKeyFeatures(detailProduct.description);
  const featureMarkup = productFeatures.length
    ? `<section class="product-key-features"><p class="eyebrow">KEY FEATURES</p><ul>${productFeatures.map(feature => `<li>${formatFeature(feature)}</li>`).join('')}</ul></section>`
    : '';
  document.title = `${detailProduct.name} | M&M Luxe House`;
  productPage.innerHTML = `<div class="breadcrumbs"><a href="index.html">Home</a> / <a href="products.html">Shop</a> / ${detailProduct.category} / ${detailProduct.name}</div><section class="product-detail"><div class="product-detail-media"><img id="heroProductImage" src="${initialImage}" alt="${detailProduct.name}"><div class="product-gallery">${images.map((image, index) => `<button type="button" class="gallery-thumb ${image === initialImage ? 'selected' : ''}" data-image-index="${index}" aria-label="View product image ${index + 1}"><img src="${image}" alt="" loading="lazy"></button>`).join('')}</div></div><div class="product-detail-info"><p class="eyebrow">${detailProduct.tag} · ${detailProduct.category}</p><h1>${detailProduct.name}</h1><p class="detail-price" id="detailPrice">${priceMarkup(selectedVariant)}</p><div class="product-attributes" aria-label="Product specifications">${detailProduct.brand ? `<div class="product-spec"><span>Brand</span><strong>${detailProduct.brand}</strong></div>` : ''}${detailProduct.productType || detailProduct.watchType ? `<div class="product-spec"><span>Type</span><strong>${detailProduct.productType || detailProduct.watchType}</strong></div>` : ''}${detailProduct.gender ? `<div class="product-spec"><span>For</span><strong>${detailProduct.gender}</strong></div>` : ''}</div><div class="option-group"><div class="option-label"><span>Colour</span><span id="selectedColor">${selectedColor}</span></div><div class="option-buttons" id="colorOptions">${detailProduct.colors.map((color, index) => { const colorImage = detailProduct.colorImages?.[color]; return `<button class="option-button color-option ${index === 0 ? 'selected' : ''}" data-color="${color}">${colorImage ? `<img src="${colorImage}" alt="">` : ''}<span>${color}</span></button>`; }).join('')}</div></div><div class="option-group"><div class="option-label"><span>Option</span><span id="selectedVariant">${selectedVariant.name}</span></div><div class="option-buttons" id="variantOptions">${detailProduct.variants.map((variant, index) => `<button class="option-button ${index === 0 ? 'selected' : ''}" data-variant="${variant.name}">${variant.name}${variant.price !== detailProduct.price ? ` · ${formatMoney(variant.price)}` : ''}</button>`).join('')}</div></div><div class="detail-actions">${detailProduct.available ? `<button class="btn btn-primary detail-add" id="detailAdd">Add to bag <span>↗</span></button><button class="btn btn-primary" data-buy-now>Buy now <span>↗</span></button>` : '<button class="btn btn-outline detail-add" disabled>Coming soon</button>'}<a class="btn btn-primary" data-enquire-whatsapp href="${getProductDetailAction(detailProduct, selectedColor, selectedVariant.name)}" target="_blank" rel="noopener">Enquire on WhatsApp <span>↗</span></a></div></div></section><section class="product-description-section"><div class="product-description-copy">${featureMarkup}<p class="eyebrow">PRODUCT DESCRIPTION</p><div class="detail-description">${formatDescription(descriptionForDisplay)}</div></div><div class="product-assurance"><div><strong>Curated quality</strong>Selected with your everyday in mind.</div><div><strong>Easy ordering</strong>Confirm your order directly on WhatsApp.</div><div><strong>Kenya-wide delivery</strong>Delivery details are confirmed with you.</div></div></section><section class="related-section"><div class="section-heading"><div><p class="eyebrow">YOU MAY ALSO LIKE</p><h2>More for <em>your edit.</em></h2></div></div><div class="product-grid">${relatedProducts.map(productCard).join('')}</div></section><section class="review-section"><div class="section-heading"><div><p class="eyebrow">CLIENT LOVE</p><h2>Loved by <em>customers.</em></h2></div></div><div class="review-list">${reviewItems}</div></section>`;
  setupProductImageScroll(productPage);
  document.getElementById('colorOptions').addEventListener('click', event => { const button = event.target.closest('[data-color]'); if (!button) return; selectedColor = button.dataset.color; document.querySelectorAll('#colorOptions [data-color]').forEach(item => item.classList.toggle('selected', item === button)); document.getElementById('selectedColor').textContent = selectedColor; const colorImage = detailProduct.colorImages?.[selectedColor]; if (colorImage) { document.getElementById('heroProductImage').src = colorImage; document.querySelectorAll('.gallery-thumb').forEach((thumb, index) => thumb.classList.toggle('selected', images[index] === colorImage)); } const enquireLink = document.querySelector('[data-enquire-whatsapp]'); if (enquireLink) enquireLink.href = getProductDetailAction(detailProduct, selectedColor, selectedVariant.name); });
  document.getElementById('variantOptions').addEventListener('click', event => { const button = event.target.closest('[data-variant]'); if (!button) return; selectedVariant = detailProduct.variants.find(variant => variant.name === button.dataset.variant) || detailProduct.variants[0]; document.querySelectorAll('#variantOptions [data-variant]').forEach(item => item.classList.toggle('selected', item === button)); document.getElementById('selectedVariant').textContent = selectedVariant.name; document.getElementById('detailPrice').innerHTML = priceMarkup(selectedVariant); const enquireLink = document.querySelector('[data-enquire-whatsapp]'); if (enquireLink) enquireLink.href = getProductDetailAction(detailProduct, selectedColor, selectedVariant.name); });
  document.querySelector('.product-gallery')?.addEventListener('click', event => { const button = event.target.closest('[data-image-index]'); if (!button) return; const image = images[Number(button.dataset.imageIndex)]; document.getElementById('heroProductImage').src = image; document.querySelectorAll('.gallery-thumb').forEach(item => item.classList.toggle('selected', item === button)); });
  document.getElementById('detailAdd')?.addEventListener('click', () => addToCart(detailProduct.id, { color: selectedColor, variant: selectedVariant.name }));
  document.querySelector('[data-buy-now]')?.addEventListener('click', () => {
    if (!detailProduct.available) return;
    addToCart(detailProduct.id, { color: selectedColor, variant: selectedVariant.name });
    window.location.href = 'checkout.html';
  });
  document.querySelector('[data-enquire-whatsapp]')?.addEventListener('click', event => {
    event.preventDefault();
    window.open(getProductDetailAction(detailProduct, selectedColor, selectedVariant.name), '_blank', 'noopener');
  });
}

document.addEventListener('mm-luxe-catalogue-loaded', renderProductPage);
renderProductPage();
