(function () {
  'use strict';
  const MM = window.MM, h = MM.h, ui = MM.ui;

  /* ---------- products list ---------- */
  MM.route('/products', { title: 'Products', permission: 'products:read', async render(ctx) {
    const q = ctx.query;
    const page = Math.max(1, parseInt(q.page, 10) || 1);
    const [cats, data] = await Promise.all([
      MM.api('GET', '/api/admin/catalogue/categories'),
      MM.api('GET', '/api/admin/catalogue/products', { query: { page, limit: 20, q: q.q, categoryId: q.categoryId, status: q.status, available: q.available, stock: q.stock, sort: q.sort } })
    ]);
    const canManage = MM.session.can('products:manage');
    const selected = new Set();
    const host = h('div');

    const search = h('input', { type: 'search', placeholder: 'Search products', value: q.q || '', 'aria-label': 'Search products', oninput: MM.debounce(() => MM.setQuery({ q: search.value.trim(), page: '' }), 350) });
    const select = (name, options, label) => h('select', { 'aria-label': label, value: q[name] || '', onchange: event => MM.setQuery({ [name]: event.target.value, page: '' }) }, options.map(([value, text]) => h('option', { value }, text)));
    const filtered = q.q || q.categoryId || q.status || q.available || q.stock;

    const bulkSlot = h('div');
    const drawBulk = () => {
      if (!canManage || !selected.size) return bulkSlot.replaceChildren();
      const run = (action, label) => h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        try { const result = await MM.api('POST', '/api/admin/catalogue/products/bulk', { body: { ids: [...selected], action } }); ui.toast(`${label}: ${result.modified} product${result.modified === 1 ? '' : 's'}.`); MM.render(); }
        catch (error) { ui.toast(error.message, 'bad'); }
      } }, label);
      bulkSlot.replaceChildren(h('div', { class: 'bulkbar' }, h('strong', null, `${selected.size} selected`),
        q.status === 'archived' ? run('restore', 'Restore') : [run('available', 'Make available'), run('unavailable', 'Mark unavailable'), run('archive', 'Archive')]));
    };

    const boxes = [];
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all on this page', onchange: () => { boxes.forEach(box => { box.checked = all.checked; box.dispatchEvent(new Event('change')); }); } });
    const rows = data.products.map(product => {
      const box = h('input', { type: 'checkbox', 'aria-label': `Select ${product.name}`, onclick: event => event.stopPropagation(), onchange: () => { box.checked ? selected.add(product._id) : selected.delete(product._id); drawBulk(); } });
      boxes.push(box);
      const stock = product.stockQuantity === null ? h('span', { class: 'muted' }, 'Not tracked') : product.stockQuantity === 0 ? ui.badge('Out of stock', 'bad') : product.stockQuantity <= 5 ? ui.badge(`${product.stockQuantity} left`, 'warn') : String(product.stockQuantity);
      return h('tr', { class: 'click', onclick: () => MM.go(`/products/${product._id}`) },
        canManage ? h('td', { class: 'nolabel', onclick: event => event.stopPropagation() }, box) : null,
        h('td', { class: 'nolabel' }, h('div', { class: 'actions' }, h('img', { class: 'thumb', src: MM.assetUrl(product.image), alt: '', loading: 'lazy' }), h('div', null, h('span', { class: 'cell-main' }, product.name), h('div', { class: 'small muted' }, `#${product.id}`)))),
        h('td', { 'data-label': 'Category' }, product.categoryPath || product.category, product.categoryActive === false ? [' ', ui.badge('Hidden', 'warn')] : null),
        h('td', { 'data-label': 'Price', class: 'num nowrap' }, product.salePrice != null && product.salePrice < (product.regularPrice ?? product.price) ? h('span', null, MM.money(product.salePrice), h('br'), h('s', { class: 'muted small' }, MM.money(product.regularPrice ?? product.price))) : MM.money(product.price)),
        h('td', { 'data-label': 'Stock' }, stock),
        h('td', { 'data-label': 'Status' }, product.archived ? ui.badge('Archived', 'plain') : product.available ? ui.badge('Available', 'ok') : ui.badge('Unavailable', 'warn')));
    });

    const table = rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' },
      h('thead', null, h('tr', null, canManage ? h('th', null, all) : null, ['Product', 'Category', 'Price', 'Stock', 'Status'].map((label, index) => h('th', { class: index === 2 ? 'num' : '' }, label)))),
      h('tbody', null, rows))) : ui.empty(filtered ? 'No products match these filters' : 'No products yet', filtered ? 'Try clearing a filter.' : 'Add your first product to get started.');

    const addCategory = () => {
      const name = h('input', { type: 'text', maxlength: '80', placeholder: 'e.g. Dresses', required: true });
      const parent = h('select', { 'aria-label': 'Parent category', value: '' }, [h('option', { value: '' }, 'Top-level category'), ...cats.categories.map(category => h('option', { value: category._id }, category.fullName || category.name))]);
      const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
      ui.modal({ title: 'Add category', content: h('div', null, error, ui.field({ label: 'Category name', control: name }), ui.field({ label: 'Parent category', control: parent })), actions: [
        { label: 'Cancel', onClick: close => close() },
        { label: 'Add category', kind: 'primary', onClick: async close => {
          error.hidden = true;
          if (!name.value.trim()) { error.textContent = 'Enter a category name.'; error.hidden = false; return true; }
          try {
            await MM.api('POST', '/api/admin/catalogue/categories', { body: { name: name.value.trim(), parentId: parent.value || null } });
            close(); ui.toast('Category added.'); MM.render();
          } catch (err) { ui.showError(err, error); return true; }
        } }
      ] });
    };

    host.append(
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Catalogue'), h('h1', null, 'Products'), h('p', null, `${data.pagination.total} product${data.pagination.total === 1 ? '' : 's'}${q.status === 'archived' ? ' archived' : ''}`)),
        canManage ? h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: addCategory }, MM.icon('plus'), 'Add category'), h('a', { class: 'btn primary', href: '#/products/new' }, MM.icon('plus'), 'New product')) : null),
      h('div', { class: 'toolbar' }, h('div', { class: 'search' }, MM.icon('search'), search),
        select('categoryId', [['', 'All categories'], ...cats.categories.map(category => [category._id, category.fullName || category.name])], 'Category'),
        select('status', [['', 'Active'], ['archived', 'Archived'], ['all', 'All products']], 'Archive status'),
        select('available', [['', 'Any availability'], ['true', 'Available'], ['false', 'Unavailable']], 'Availability'),
        select('stock', [['', 'Any stock'], ['low', 'Low stock'], ['out', 'Out of stock'], ['tracked', 'Tracked only']], 'Stock'),
        select('sort', [['', 'Product number'], ['name', 'Name'], ['price', 'Price: low to high'], ['-price', 'Price: high to low'], ['newest', 'Newest'], ['updated', 'Recently updated']], 'Sort'),
        filtered ? h('button', { class: 'btn ghost sm', type: 'button', onclick: () => MM.go('/products') }, 'Clear filters') : null),
      h('div', { class: 'card' }, bulkSlot, table, ui.pager(data.pagination, next => MM.setQuery({ page: String(next) }))));
    return host;
  } });

  /* ---------- product form ---------- */
  function tagInput(initial, label, placeholder) {
    let values = [...initial];
    const input = h('input', { type: 'text', placeholder, 'aria-label': label, maxlength: '40' });
    const box = h('div', { class: 'tag-input' });
    const draw = () => box.replaceChildren(...values.map((value, index) => h('span', { class: 'tag' }, value, h('button', { type: 'button', 'aria-label': `Remove ${value}`, onclick: () => { values.splice(index, 1); draw(); } }, '×'))), input);
    const commit = () => { input.value.split(',').map(part => part.trim()).filter(Boolean).forEach(part => { if (!values.includes(part)) values.push(part); }); input.value = ''; draw(); };
    input.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commit(); } else if (event.key === 'Backspace' && !input.value && values.length) { values.pop(); draw(); } });
    input.addEventListener('blur', commit);
    draw();
    return { el: box, get: () => { commit(); return values; } };
  }

  MM.tagInput = tagInput;

  async function productForm(ctx) {
    const isNew = ctx.params.id === undefined;
    const [cats, existing] = await Promise.all([
      MM.api('GET', '/api/admin/catalogue/categories'),
      isNew ? null : MM.api('GET', `/api/admin/catalogue/products/${ctx.params.id}`)
    ]);
    const product = existing ? existing.product : { name: '', price: '', salePrice: '', tag: '', image: '', images: [], description: '', colors: [], variants: [{ name: 'Standard', price: null, salePrice: null }], available: true, isNew: false, categoryId: '', archived: false, brand: '', productType: '', gender: '' };
    const canManage = MM.session.can('products:manage');
    const usable = cats.categories.filter(category => category.active || category._id === product.categoryId);

    const name = h('input', { type: 'text', value: product.name, maxlength: '160', required: true });
    const category = h('select', { value: product.categoryId }, [h('option', { value: '' }, 'Choose a category'), ...usable.map(item => h('option', { value: item._id }, item.active ? (item.fullName || item.name) : `${item.fullName || item.name} (hidden)`))]);
    const refreshCategories = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      try {
        const previous = category.value;
        const result = await MM.api('GET', '/api/admin/catalogue/categories');
        const refreshed = result.categories.filter(item => item.active || item._id === product.categoryId);
        category.replaceChildren(h('option', { value: '' }, 'Choose a category'), ...refreshed.map(item => h('option', { value: item._id }, item.fullName || item.name)));
        category.value = refreshed.some(item => item._id === previous) ? previous : '';
        ui.toast('Category list refreshed.');
      } catch (err) { ui.toast(err.message, 'bad'); }
    } }, 'Refresh list');
    const categoryPicker = h('div', { class: 'category-picker' }, category, refreshCategories);
    const price = h('input', { type: 'number', min: '0', step: '1', value: product.regularPrice ?? product.price, inputmode: 'numeric' });
    const salePrice = h('input', { type: 'number', min: '0', step: '1', value: product.salePrice ?? '', inputmode: 'numeric', placeholder: 'Optional' });
    const tag = h('input', { type: 'text', value: product.tag || '', maxlength: '80', placeholder: 'e.g. Bestseller' });
    const brand = h('input', { type: 'text', value: product.brand || '', maxlength: '80', placeholder: 'e.g. Casio' });
    const productType = h('input', { type: 'text', value: product.productType || product.watchType || '', maxlength: '60', placeholder: 'e.g. Analog, Eau de parfum, Handbag' });
    const gender = h('input', { type: 'text', value: product.gender || '', maxlength: '40', placeholder: 'Optional, e.g. Men, Women, Unisex' });
    const description = h('textarea', { maxlength: '2000', rows: '5', placeholder: 'Write the product description in paragraphs.', 'aria-label': 'Product description' }, product.description);
    description.style.whiteSpace = 'pre-wrap';
    description.style.minHeight = '180px';
    description.style.lineHeight = '1.6';
    const keyFeatures = h('textarea', { maxlength: '4000', rows: '5', placeholder: 'One feature per line. Example: Functional chronograph — Multi-function dial', 'aria-label': 'Key features' }, (product.keyFeatures || []).join('\n'));
    keyFeatures.style.minHeight = '150px';
    const colorValues = [...(product.colors || [])];
    const colorSelections = new Map();
    const colorEditor = h('div', { class: 'color-editor' });
    const colorInput = h('input', { type: 'text', maxlength: '40', placeholder: 'e.g. Rose gold', 'aria-label': 'Colour name' });
    let variants = Array.isArray(product.variants) && product.variants.length ? product.variants.map(item => ({ name: item.name || '', price: item.price ?? '', salePrice: item.salePrice ?? '' })) : (product.models || []).map(name => ({ name, price: '', salePrice: '' }));
    const variantRows = h('div', { class: 'variant-editor' });
    const drawVariants = () => {
      variantRows.replaceChildren(...variants.map((variant, index) => {
        const variantName = h('input', { type: 'text', maxlength: '80', placeholder: 'e.g. Couple set', value: variant.name, 'aria-label': 'Option name', oninput: event => { variant.name = event.target.value; } });
        const variantPrice = h('input', { type: 'number', min: '0', step: '1', placeholder: 'Uses product price', value: variant.price, 'aria-label': 'Option price', oninput: event => { variant.price = event.target.value; } });
        const variantSale = h('input', { type: 'number', min: '0', step: '1', placeholder: 'No sale', value: variant.salePrice, 'aria-label': 'Option sale price', oninput: event => { variant.salePrice = event.target.value; } });
        return h('div', { class: 'variant-row' }, variantName, variantPrice, variantSale, h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Remove option', onclick: () => { variants.splice(index, 1); drawVariants(); } }, 'Remove'));
      }));
    };
    const addVariant = h('button', { class: 'btn sm', type: 'button', onclick: () => { if (variants.length >= 20) return ui.toast('You can add up to 20 options.', 'bad'); variants.push({ name: '', price: '', salePrice: '' }); drawVariants(); } }, 'Add option');
    drawVariants();
    const images = (product.images?.length ? product.images : [product.image].filter(Boolean)).map(url => ({ url, file: null, previewUrl: null }));
    const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true, 'aria-label': 'Choose product images' });
    const imageUrl = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'Image address' });
    const imageGrid = h('div', { class: 'product-image-grid' });
    const imageStatus = h('p', { class: 'small muted', 'aria-live': 'polite' });
    let drawColorEditor = () => {};
    const drawImages = () => {
      imageGrid.replaceChildren(...images.map((item, index) => h('div', { class: 'product-image-item' }, h('img', { src: MM.assetUrl(item.previewUrl || item.url), alt: `Product image ${index + 1}` }), h('button', { class: 'btn sm danger', type: 'button', 'aria-label': `Remove image ${index + 1}`, onclick: () => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); images.splice(index, 1); for (const [color, selected] of colorSelections) if (selected === item) colorSelections.delete(color); drawImages(); } }, 'Remove'))));
      imageStatus.textContent = `${images.length} of 15 images selected${images.some(item => item.file) ? ' · New images upload when saved' : ''}.`;
      drawColorEditor();
    };
    const addFiles = fileList => {
      const files = [...fileList];
      for (const file of files) {
        if (images.length >= 15) { ui.toast('A product can have up to 15 images.', 'bad'); break; }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { ui.toast(`${file.name}: choose a JPG, PNG, or WebP image up to 5 MB.`, 'bad'); continue; }
        images.push({ url: '', file, previewUrl: URL.createObjectURL(file) });
      }
      drawImages();
    };
    const dropZone = h('div', { class: 'image-drop-zone', role: 'button', tabindex: '0', onclick: () => fileInput.click(), onkeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInput.click(); } }, ondragover: event => { event.preventDefault(); dropZone.classList.add('dragging'); }, ondragleave: () => dropZone.classList.remove('dragging'), ondrop: event => { event.preventDefault(); dropZone.classList.remove('dragging'); addFiles(event.dataTransfer.files); } }, h('strong', null, 'Drop images here or choose files'), h('span', null, 'JPG, PNG, or WebP · up to 5 MB each · 15 images maximum'));
    fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
    const addImageUrl = h('button', { class: 'btn sm', type: 'button', onclick: () => { const url = imageUrl.value.trim(); if (!/^https:\/\//i.test(url)) return ui.toast('Enter a secure https:// image address.', 'bad'); if (images.length >= 15) return ui.toast('A product can have up to 15 images.', 'bad'); images.push({ url, file: null, previewUrl: null }); imageUrl.value = ''; drawImages(); } }, 'Add image link');
    for (const color of colorValues) {
      const existingImage = product.colorImages?.[color];
      if (existingImage) colorSelections.set(color, images.find(item => item.url === existingImage));
    }
    drawColorEditor = () => {
      colorEditor.replaceChildren(...colorValues.map((color, index) => {
        const selected = colorSelections.get(color);
        const choices = h('div', { class: 'color-image-choices', role: 'group', 'aria-label': `Photo for ${color}` }, ...images.map((item, imageIndex) => {
          const src = MM.assetUrl(item.previewUrl || item.url);
          return h('button', { class: `color-image-choice${selected === item ? ' selected' : ''}`, type: 'button', title: `Use product image ${imageIndex + 1} for ${color}`, 'aria-label': `Use image ${imageIndex + 1} for ${color}`, onclick: () => { colorSelections.set(color, item); drawColorEditor(); } }, h('img', { src, alt: '' }));
        }));
        return h('div', { class: 'color-editor-row' }, h('div', null, h('strong', null, color), h('span', { class: 'small muted' }, selected ? 'Photo selected' : 'Choose a colour photo below')), choices, h('button', { class: 'btn sm danger', type: 'button', onclick: () => { colorSelections.delete(color); colorValues.splice(index, 1); drawColorEditor(); } }, 'Remove colour'));
      }));
    };
    const addColor = h('button', { class: 'btn sm', type: 'button', onclick: () => { const color = colorInput.value.trim(); if (!color) return ui.toast('Enter a colour name first.', 'bad'); if (colorValues.some(value => value.toLowerCase() === color.toLowerCase())) return ui.toast('That colour is already listed.', 'bad'); colorValues.push(color); colorInput.value = ''; drawColorEditor(); } }, 'Add colour');
    const colorControls = h('div', { class: 'actions' }, colorInput, addColor);
    drawImages();
    ctx.onCleanup(() => images.forEach(item => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); }));
    const available = h('input', { type: 'checkbox', checked: product.available });
    const isNewFlag = h('input', { type: 'checkbox', checked: product.isNew });
    const preview = h('div', { class: 'preview-gallery' });
    const drawPreview = () => preview.replaceChildren(...images.map((item, index) => h('img', { class: 'preview', alt: `Product preview ${index + 1}`, src: MM.assetUrl(item.previewUrl || item.url), loading: 'lazy' })));
    drawPreview();
    const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
    const save = h('button', { class: 'btn primary', type: 'submit', disabled: !canManage }, isNew ? 'Create product' : 'Save changes');

    const form = h('form', { novalidate: true, onsubmit: async event => {
      event.preventDefault(); error.hidden = true;
      if (!name.value.trim()) { error.textContent = 'Enter a product name.'; error.hidden = false; name.focus(); return; }
      if (!category.value) { error.textContent = 'Choose a category. Use “Refresh list” if you just added one.'; error.hidden = false; category.focus(); return; }
      if (!Number.isFinite(Number(price.value)) || Number(price.value) < 0) { error.textContent = 'Enter a valid regular price.'; error.hidden = false; price.focus(); return; }
      if (salePrice.value !== '' && (!Number.isFinite(Number(salePrice.value)) || Number(salePrice.value) < 0 || Number(salePrice.value) >= Number(price.value))) { error.textContent = 'Sale price must be lower than the regular price.'; error.hidden = false; salePrice.focus(); return; }
      if (!images.length) { error.textContent = 'Add at least one product image.'; error.hidden = false; return; }
      if (variants.some(item => !item.name.trim())) { error.textContent = 'Give each product option a name or remove the empty option.'; error.hidden = false; return; }
      const body = { name: name.value, categoryId: category.value, price: price.value === '' ? NaN : Number(price.value), salePrice: salePrice.value === '' ? null : Number(salePrice.value), tag: tag.value, description: description.value, keyFeatures: keyFeatures.value.split(/\r?\n/).map(item => item.replace(/^[•▪◦*-]\s*/, '').trim()).filter(Boolean), colors: colorValues, colorImages: Object.fromEntries([...colorSelections].filter(([, item]) => item && images.includes(item)).map(([color, item]) => [color, images.indexOf(item)])), variants: variants.map(item => ({ name: item.name.trim(), price: item.price === '' ? null : Number(item.price), salePrice: item.salePrice === '' ? null : Number(item.salePrice) })), brand: brand.value.trim(), productType: productType.value.trim(), gender: gender.value.trim(), available: available.checked, isNew: isNewFlag.checked };
      save.disabled = true;
      try {
        const imageUrls = [];
        for (let index = 0; index < images.length; index++) {
          const item = images[index];
          if (item.file) { imageStatus.textContent = `Uploading image ${index + 1} of ${images.length}…`; const result = await MM.upload('/api/admin/catalogue/products/images', item.file); imageUrls.push(result.image); }
          else imageUrls.push(item.url);
        }
        if (!imageUrls.length) throw new Error('Add at least one product image.');
        body.images = imageUrls;
        body.image = imageUrls[0];
        body.colorImages = Object.fromEntries(Object.entries(body.colorImages).map(([color, imageIndex]) => [color, imageUrls[imageIndex]]));
        imageStatus.textContent = `${imageUrls.length} images ready.`;
        if (isNew) { const created = await MM.api('POST', '/api/admin/catalogue/products', { body }); ui.toast('Product created.'); MM.go(`/products/${created.product._id}`); }
        else { await MM.api('PATCH', `/api/admin/catalogue/products/${product._id}`, { body }); ui.toast('Changes saved.'); MM.render(); }
      } catch (err) { ui.showError(err, error); save.disabled = false; if (error.scrollIntoView) error.scrollIntoView({ block: 'center' }); }
    } },
      error,
      h('div', { class: 'form-grid' },
        h('div', { class: 'full' }, ui.field({ label: 'Name', control: name })),
        ui.field({ label: 'Category', control: categoryPicker, hint: 'Watches and Perfumes are ready. Add other categories on the Categories page.' }),
        ui.field({ label: 'Price (KSh)', control: price, hint: 'Regular price, in whole shillings.' }),
        ui.field({ label: 'Sale price (KSh)', control: salePrice, hint: 'Optional; must be lower than the regular price.' }),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Product images'), dropZone, fileInput, h('div', { class: 'actions mt' }, imageUrl, addImageUrl), imageStatus, imageGrid),
        ui.field({ label: 'Brand', control: brand, hint: 'Used for storefront brand filters.' }),
        ui.field({ label: 'Type', control: productType, hint: 'Optional. Use a type that fits the item, such as Analog or Eau de parfum.' }),
        ui.field({ label: 'Gender / audience', control: gender }),
        h('div', { class: 'full' }, ui.field({ label: 'Key features', control: keyFeatures, hint: 'Enter one feature per line. These appear as a bullet list above the product description.' })),
        h('div', { class: 'full' }, ui.field({ label: 'Product description', control: description, hint: 'Use paragraphs for the product story and any longer detail.' })),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Colours and colour photos'), colorControls, h('span', { class: 'hint' }, 'Add each colour, then choose its photo from the product images above. Customers see that watch photo when they select the colour.'), colorEditor),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Product options'), h('span', { class: 'hint' }, 'For example: Single watch, Couple set, or Gift box. Prices can be set per option.'), variantRows, addVariant),
        ui.field({ label: 'Label (optional)', control: tag, hint: 'A small badge on the product card.' }),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Visibility'),
          h('label', { class: 'check' }, available, 'Available to order'), h('label', { class: 'check' }, isNewFlag, 'Mark as new'))),
      h('div', { class: 'actions' }, save, h('a', { class: 'btn ghost', href: '#/products' }, 'Back to products')));

    const side = [h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Preview'), preview)];
    if (!isNew) {
      const stock = product.stockQuantity === null ? 'Not tracked' : `${product.stockQuantity} in stock`;
      side.push(h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Details'), h('dl', { class: 'kv' },
        h('dt', null, 'Product no.'), h('dd', null, `#${product.id}`), h('dt', null, 'Stock'), h('dd', null, stock),
        h('dt', null, 'Status'), h('dd', null, product.archived ? ui.badge('Archived', 'plain') : ui.badge('Active', 'ok')),
        h('dt', null, 'Updated'), h('dd', null, MM.when(product.updatedAt))),
        MM.session.can('inventory:manage') && !product.archived ? h('div', { class: 'mt' }, h('button', { class: 'btn sm', type: 'button', onclick: () => MM.inventory.updateStock(product, () => MM.render()) }, 'Update stock')) : null));
      if (product.categoryActive === false) side.push(h('div', { class: 'callout' }, 'This product’s category is hidden, so it is not shown on the storefront.'));
      if (canManage) side.push(h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, product.archived ? 'Restore' : 'Archive'),
        h('p', { class: 'muted small' }, product.archived ? 'Restoring makes the product visible on the storefront again.' : 'Archived products disappear from the storefront and checkout. Past orders keep their details.'),
        h('button', { class: `btn block ${product.archived ? '' : 'danger'}`, type: 'button', onclick: async () => {
          if (!product.archived && !(await ui.confirm({ title: `Archive ${product.name}?`, message: 'It will be hidden from customers. You can restore it later.', confirmLabel: 'Archive', danger: true }))) return;
          try { await MM.api('POST', `/api/admin/catalogue/products/${product._id}/${product.archived ? 'restore' : 'archive'}`); ui.toast(product.archived ? 'Product restored.' : 'Product archived.'); MM.render(); }
          catch (err) { ui.toast(err.message, 'bad'); }
        } }, product.archived ? 'Restore product' : 'Archive product')));
    }

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, h('a', { href: '#/products' }, 'Products')), h('h1', null, isNew ? 'New product' : product.name))),
      h('div', { class: 'split' }, h('div', { class: 'card card-pad' }, form), h('div', { class: 'stack' }, side)));
  }
  MM.route('/products/new', { title: 'New product', permission: 'products:manage', render: productForm });
  MM.route('/products/:id', { title: 'Product', permission: 'products:read', render: productForm });

  /* ---------- categories ---------- */
  MM.route('/categories', { title: 'Categories', permission: 'products:read', async render() {
    const canManage = MM.session.can('products:manage');
    const { categories } = await MM.api('GET', '/api/admin/catalogue/categories');
    const reload = () => MM.render();
    const run = async (fn, message) => { try { await fn(); if (message) ui.toast(message); reload(); } catch (error) { ui.toast(error.message, 'bad'); } };
    const move = (index, delta) => {
      const ids = categories.map(category => category._id);
      const target = index + delta;
      if (target < 0 || target >= ids.length) return;
      [ids[index], ids[target]] = [ids[target], ids[index]];
      run(() => MM.api('PUT', '/api/admin/catalogue/categories/order', { body: { ids } }));
    };
    const rename = category => {
      const input = h('input', { type: 'text', value: category.name, maxlength: '80' });
      ui.modal({ title: 'Rename category', content: ui.field({ label: 'Name', control: input }), actions: [
        { label: 'Cancel', onClick: close => close() },
        { label: 'Save', kind: 'primary', onClick: async close => { await MM.api('PATCH', `/api/admin/catalogue/categories/${category._id}`, { body: { name: input.value } }); close(); ui.toast('Category renamed.'); reload(); } }] });
    };

    const addCategory = parentId => {
      const nameInput = h('input', { type: 'text', placeholder: 'e.g. Analog', maxlength: '80', 'aria-label': 'Category name', required: true });
      const parent = h('select', { 'aria-label': 'Parent category', value: parentId || '' }, [h('option', { value: '' }, 'Top-level category'), ...categories.map(category => h('option', { value: category._id }, category.fullName || category.name))]);
      const error = h('div', { class: 'callout bad mb', role: 'alert', hidden: true });
      ui.modal({ title: parentId ? 'Add subcategory' : 'Add category', content: h('div', null, error,
        ui.field({ label: 'Name', control: nameInput }),
        ui.field({ label: 'Parent category', control: parent, hint: 'Choose a parent to create a subcategory.' })), actions: [
        { label: 'Cancel', onClick: close => close() },
        { label: 'Save category', kind: 'primary', onClick: async close => {
          error.hidden = true;
          if (!nameInput.value.trim()) { error.textContent = 'Enter a category name.'; error.hidden = false; return true; }
          try {
            await MM.api('POST', '/api/admin/catalogue/categories', { body: { name: nameInput.value.trim(), parentId: parent.value || null } });
            close(); ui.toast(parent.value ? 'Subcategory added.' : 'Category added.'); reload();
          } catch (err) { ui.showError(err, error); return true; }
        } }
      ] });
    };

    const rows = categories.map((category, index) => h('tr', null,
      h('td', { 'data-label': 'Category' }, h('span', { class: 'cell-main' }, category.fullName || category.name)),
      h('td', { 'data-label': 'Products', class: 'num' }, category.productCount, category.archivedCount ? h('span', { class: 'small muted' }, ` (+${category.archivedCount} archived)`) : null),
      h('td', { 'data-label': 'Storefront' }, category.active ? ui.badge('Visible', 'ok') : ui.badge('Hidden', 'warn')),
      canManage ? h('td', { class: 'nolabel' }, h('div', { class: 'actions' },
        h('button', { class: 'btn sm', type: 'button', onclick: () => addCategory(category._id) }, 'Add subcategory'),
        h('span', { class: 'reorder' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move ${category.name} up`, disabled: index === 0, onclick: () => move(index, -1) }, MM.icon('up')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move ${category.name} down`, disabled: index === categories.length - 1, onclick: () => move(index, 1) }, MM.icon('down'))),
        h('button', { class: 'btn sm', type: 'button', onclick: () => rename(category) }, 'Rename'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => run(() => MM.api('PATCH', `/api/admin/catalogue/categories/${category._id}`, { body: { active: !category.active } }), category.active ? 'Category hidden.' : 'Category visible.') }, category.active ? 'Hide' : 'Show'),
        h('button', { class: 'btn sm danger', type: 'button', disabled: category.productCount + category.archivedCount + category.childCount > 0, title: category.childCount ? 'Move or delete its subcategories first' : category.productCount + category.archivedCount > 0 ? 'Only empty categories can be deleted' : '', onclick: async () => { if (await ui.confirm({ title: `Delete ${category.name}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) run(() => MM.api('DELETE', `/api/admin/catalogue/categories/${category._id}`), 'Category deleted.'); } }, 'Delete'))) : null));

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Catalogue'), h('h1', null, 'Categories'), h('p', null, 'Organize products into levels, such as Watches › Men’s watches › Analog.')),
        canManage ? h('button', { class: 'btn primary', type: 'button', onclick: () => addCategory(null) }, MM.icon('plus'), 'Add category') : null),
      h('div', { class: 'card' }, categories.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', null, 'Category path'), h('th', { class: 'num' }, 'Products'), h('th', null, 'Storefront'), canManage ? h('th', null, 'Actions') : null)), h('tbody', null, rows))) : ui.empty('No categories yet', 'Add a category before adding products.')));
  } });
})();
