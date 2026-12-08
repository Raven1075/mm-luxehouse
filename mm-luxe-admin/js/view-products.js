
async function optimiseProductImage(file) {
  if (!file || !file.type.startsWith('image/')) return file;
  if (typeof createImageBitmap !== 'function' || typeof document.createElement('canvas').toBlob !== 'function') return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const maxDimension = 1440;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (!blob || blob.size >= file.size) return file;
    const safeName = `${file.name.replace(/\.[^.]+$/, '')}.webp`;
    return new File([blob], safeName, { type: 'image/webp', lastModified: Date.now() });
  } catch { return file; }
  finally { if (bitmap) bitmap.close(); }
}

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
    const importFile = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', hidden: true, 'aria-label': 'Choose product import CSV' });
    const template = h('button', { class: 'btn', type: 'button', onclick: async () => { try { const result = await MM.download('/api/admin/catalogue/products/import-template.csv'); ui.toast(`Downloaded ${result.filename}.`); } catch (error) { ui.toast(error.message, 'bad'); } } }, MM.icon('download'), 'Import template');
    const exportButton = h('button', { class: 'btn', type: 'button', onclick: async () => {
      try {
        const result = await MM.download('/api/admin/catalogue/products/export.csv', { q: q.q, categoryId: q.categoryId, status: q.status, available: q.available, stock: q.stock });
        ui.toast(`Exported products to ${result.filename}.`);
      } catch (error) { ui.toast(error.message, 'bad'); }
    } }, MM.icon('download'), 'Export products');
    const importButton = h('button', { class: 'btn', type: 'button', onclick: () => importFile.click() }, 'Import products');
    const importFeedback = h('section', { class: 'card card-pad mb', hidden: true, 'aria-live': 'polite' });
    importFile.addEventListener('change', async () => {
      const file = importFile.files[0]; importFile.value = '';
      if (!file) return;
      importButton.disabled = true; importButton.textContent = 'Importing…';
      try {
        let result;
        if (/\.json$/i.test(file.name)) {
          let updates;
          try { updates = JSON.parse(await file.text()); } catch { throw new Error('The JSON file is not valid.'); }
          if (!Array.isArray(updates)) updates = updates?.updates;
          if (!Array.isArray(updates)) throw new Error('The JSON file must contain an array of SKU-based SEO updates.');
          const saved = await MM.api('PATCH', '/api/admin/catalogue/products/seo/bulk', { body: { updates } });
          result = { created: 0, updated: saved.updated || 0, failed: 0, errors: [], message: `SEO import completed: ${saved.updated || 0} products updated.` };
        } else {
          result = await MM.api('POST', '/api/admin/catalogue/products/import', { rawBody: await file.text(), contentType: 'text/csv; charset=utf-8' });
        }
        const errors = result.errors || [];
        const heading = h('div', { class: 'actions between mb' },
          h('div', null, h('strong', null, 'Import results'), h('div', { class: 'small muted' }, result.message || 'Import completed.')),
          h('button', { class: 'btn sm', type: 'button', onclick: () => MM.render() }, 'Refresh product list'));
        const counts = h('div', { class: 'actions mb' },
          ui.badge(`${result.created || 0} created`, 'ok'),
          ui.badge(`${result.updated || 0} updated`, 'plain'),
          ui.badge(`${result.failed || 0} failed`, errors.length ? 'bad' : 'plain'));
        const errorList = errors.length ? h('div', { class: 'callout bad' },
          h('strong', null, 'Rows needing attention'),
          h('ul', { class: 'mb-0' }, errors.slice(0, 30).map(item => h('li', null, `Row ${item.row}: ${item.message}`))),
          errors.length > 30 ? h('p', { class: 'small muted' }, `Showing 30 of ${errors.length} failed rows. Correct the remaining rows and re-import.`) : null) :
          h('p', { class: 'small muted' }, 'All rows were processed successfully.');
        importFeedback.replaceChildren(heading, counts, errorList);
        importFeedback.hidden = false;
        ui.toast(result.message || 'Product import completed.', errors.length ? 'bad' : 'ok');
      } catch (error) {
        const errors = error.body?.errors || [];
        importFeedback.replaceChildren(
          h('strong', null, 'Import could not be started'),
          h('p', { class: 'small' }, error.body?.message || error.message),
          errors.length ? h('ul', null, errors.slice(0, 30).map(item => h('li', null, `Row ${item.row}: ${item.message}`))) : null
        );
        importFeedback.hidden = false;
        ui.toast(error.body?.message || error.message, 'bad');
      } finally {
        importButton.disabled = false; importButton.textContent = 'Import products';
      }
    });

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
        h('td', { class: 'nolabel' }, h('div', { class: 'actions' }, h('img', { class: 'thumb', src: MM.assetUrl(product.image), alt: '', loading: 'lazy' }), h('div', null, h('span', { class: 'cell-main' }, product.name), h('div', { class: 'small muted' }, `SKU: ${product.sku || 'Pending migration'}`)))),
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
        h('div', { class: 'actions' }, exportButton, canManage ? [template, importButton, importFile, h('button', { class: 'btn', type: 'button', onclick: addCategory }, MM.icon('plus'), 'Add category'), h('a', { class: 'btn primary', href: '#/products/new' }, MM.icon('plus'), 'New product')] : null)),
      importFeedback,
      canManage ? h('p', { class: 'small muted mb' }, 'CSV import adds new products and updates existing products matched by SKU or database product ID. JSON SEO files update existing products by SKU. SEO-only files update SEO fields without replacing prices, images, stock or variants.') : null,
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
    const [cats, existing, brandData] = await Promise.all([
      MM.api('GET', '/api/admin/catalogue/categories'),
      isNew ? null : MM.api('GET', `/api/admin/catalogue/products/${ctx.params.id}`),
      MM.api('GET', '/api/admin/brands', { query: { active: 'true', limit: 100 } })
    ]);
    let categoryRows = cats.categories;
    const product = existing ? existing.product : { name: '', price: '', salePrice: '', tag: '', image: '', images: [], description: '', keyFeatures: [], colors: [], variants: [{ name: 'Standard', price: null, salePrice: null }], available: true, isNew: false, categoryId: '', archived: false, brand: '', productType: '', gender: '', attributes: {} };
    const canManage = MM.session.can('products:manage');
    const usable = cats.categories.filter(category => category.active || category._id === product.categoryId);

    const name = h('input', { type: 'text', value: product.name, maxlength: '160', required: true });
    const category = h('select', { value: product.categoryId }, [h('option', { value: '' }, 'Choose a category'), ...usable.map(item => h('option', { value: item._id }, item.active ? (item.fullName || item.name) : `${item.fullName || item.name} (hidden)`))]);
    const isSneakerCategory = () => { const selected = categoryRows.find(item => item._id === category.value); return /sneakers?/i.test(`${selected?.slug || ''} ${selected?.name || ''}`); };
    const dynamicAttributes = h('div', { class: 'form-grid full' });
    let attributeControls = [];
    const drawAttributes = () => {
      const definition = categoryRows.find(item => item._id === category.value);
      const standard = [
        ...(definition?.slug === 'watches' ? [
          { key: 'watch_type', label: 'Watch type', options: ['Analog', 'Digital', 'Quartz', 'Automatic', 'Smartwatch', 'Sport', 'Dress', 'Chronograph', 'Other'], current: product.attributes?.watch_type || product.productType || '', multiple: true }
        ] : definition?.slug === 'perfumes' ? [
          { key: 'fragrance_type', label: 'Fragrance type', options: [], type: 'text', current: product.attributes?.fragrance_type || product.productType || '' }
        ] : [{ key: 'product_type', label: 'Type', options: [], current: product.productType || '' }]),
        { key: 'audience', label: 'Audience', options: ['Men', 'Women', 'Unisex'], current: product.attributes?.audience || product.gender || '' }
      ];
      const knownKeys = new Set((definition?.attributes || []).map(item => item.key));
      if (definition?.slug === 'perfumes' && knownKeys.has('fragrance_volume')) standard.push({ key: 'fragrance_volume', label: 'Fragrance volume (ml)', options: [], type: 'text', current: product.attributes?.fragrance_volume ?? '', placeholder: 'Type any volume, e.g. 50, 75, 100' });
      if (definition?.slug === 'perfumes' && knownKeys.has('concentration')) standard.push({ key: 'concentration', label: 'Fragrance concentration', options: ['Extrait', '20–30%', '15–20%', '5–15%', '1–5%', 'Other'], current: product.attributes?.concentration || '' });
      if (definition?.slug === 'perfumes' && knownKeys.has('scent_family')) standard.push({ key: 'scent_family', label: 'Scent family', options: [], type: 'text', current: product.attributes?.scent_family ?? '', placeholder: 'Type any scent family' });
      const configured = (definition?.attributes || []).filter(item => !['brand', 'colour', 'watch_type', 'audience', 'case_diameter', 'band_width', 'fragrance_type', 'fragrance_volume', 'concentration', 'scent_family', ...( /sneakers?/i.test(`${definition?.slug || ''} ${definition?.name || ''}`) ? ['size', 'sizes', 'sneaker_size'] : [])].includes(item.key)).map(attribute => ({ key: attribute.key, label: `${attribute.label}${attribute.unit ? ` (${attribute.unit})` : ''}`, options: attribute.options || [], type: attribute.type, current: product.attributes?.[attribute.key] ?? '', required: attribute.required }));

      const shownStandard = standard.filter(item => knownKeys.has(item.key) || !definition?.attributes?.length || item.key === 'audience');
      if (definition?.slug === 'watches' && knownKeys.has('case_diameter')) shownStandard.push({ key: 'case_diameter', label: 'Case diameter (mm)', options: ['24', '26', '28', '30', '32', '34', '36', '38', '40', '42', '44', '46', '48', '50'], current: product.attributes?.case_diameter || '' });
      if (definition?.slug === 'watches' && knownKeys.has('band_width')) shownStandard.push({ key: 'band_width', label: 'Band width (mm)', options: ['10', '12', '14', '16', '18', '20', '22', '24', '26'], current: product.attributes?.band_width || '' });
      attributeControls = [...shownStandard, ...configured].map(item => {
        const currentValues = item.multiple ? String(item.current || '').split(/[,;|]/).map(value => value.trim()).filter(Boolean) : [];
        let control;
        if (item.multiple && item.options.length) {
          // A closed-by-default disclosure picker is easier to understand than a permanently
          // expanded native <select multiple>, especially on touch devices.
          const summaryText = h('span', { class: 'watch-type-selected' }, currentValues.length ? currentValues.join(', ') : 'Choose watch types');
          const summary = h('summary', { class: 'watch-type-summary', 'aria-label': 'Choose one or more watch types' }, summaryText, h('span', { class: 'watch-type-chevron', 'aria-hidden': 'true' }, '⌄'));
          const options = h('div', { class: 'watch-type-options' }, item.options.map(option => {
            const checkbox = h('input', { type: 'checkbox', value: option, checked: currentValues.some(value => value.toLowerCase() === option.toLowerCase()) });
            checkbox.addEventListener('change', () => {
              const selected = [...options.querySelectorAll('input:checked')].map(input => input.value);
              summaryText.textContent = selected.length ? selected.join(', ') : 'Choose watch types';
            });
            return h('label', { class: 'watch-type-option' }, checkbox, h('span', {}, option));
          }));
          control = h('details', { class: 'watch-type-picker' }, summary, options);
          control.multiple = true;
          Object.defineProperty(control, 'selectedOptions', { get: () => [...control.querySelectorAll('.watch-type-options input:checked')].map(input => ({ value: input.value })) });
        } else {
          control = item.type === 'text' ? h('input', { type: 'text', value: item.current, autocomplete: 'on', maxlength: '120', placeholder: item.placeholder || `Type ${item.label.toLowerCase()}` }) : item.options.length
            ? h('select', { value: item.current }, [h('option', { value: '' }, 'Choose…'), ...item.options.map(option => h('option', { value: option }, option))])
            : h('input', { type: item.type === 'number' ? 'number' : 'text', value: item.current, min: item.type === 'number' ? '0' : undefined, step: item.type === 'number' ? 'any' : undefined, maxlength: '120' });
        }
        return { key: item.key, attribute: { label: item.label, required: item.required || false, multiple: !!item.multiple }, control };
      });
      dynamicAttributes.replaceChildren(...attributeControls.map(({ attribute, control }) => ui.field({ label: `${attribute.label}${attribute.required ? ' *' : ''}`, control, hint: attribute.multiple ? 'Select one or more watch types. Selected names appear separated by commas on the storefront.' : undefined })));
    };
    category.addEventListener('change', () => {
      if (isSneakerCategory()) {
        if (variants.length === 1 && /^standard$/i.test(variants[0].name.trim())) variants = [];
        variationsEnabled.checked = true;
        defaultVariantId = ''; defaultVariantName = '';
      }
      drawAttributes(); drawVariants();
      if (typeof drawVariationHeading === 'function') drawVariationHeading();
    });
    const refreshCategories = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      try {
        const previous = category.value;
        const result = await MM.api('GET', '/api/admin/catalogue/categories');
        categoryRows = result.categories;
        const refreshed = categoryRows.filter(item => item.active || item._id === product.categoryId);
        category.replaceChildren(h('option', { value: '' }, 'Choose a category'), ...refreshed.map(item => h('option', { value: item._id }, item.fullName || item.name)));
        category.value = refreshed.some(item => item._id === previous) ? previous : '';
        drawAttributes();
        ui.toast('Category list refreshed.');
      } catch (err) { ui.toast(err.message, 'bad'); }
    } }, 'Refresh list');
    const categoryPicker = h('div', { class: 'category-picker' }, category, refreshCategories);
    const activeBrands = brandData.brands.map(brand => ({ _id: brand._id, name: brand.name }));
    const existingBrandId = product.brandId?._id || product.brandId || '';
    const currentBrandName = product.brand || product.brandId?.name || '';
    if (currentBrandName && !activeBrands.some(brand => brand.name.toLowerCase() === currentBrandName.toLowerCase())) {
      activeBrands.push({ _id: existingBrandId, name: currentBrandName });
    }
    const brandOptions = h('datalist', { id: 'product-brand-options' }, activeBrands.map(brand => h('option', { value: brand.name })));
    const brandPicker = h('input', { type: 'text', list: 'product-brand-options', value: currentBrandName, maxlength: '100', autocomplete: 'off', placeholder: 'Search or choose a brand' });
    const price = h('input', { type: 'number', min: '0', step: '1', value: product.regularPrice ?? product.price, inputmode: 'numeric' });
    const salePrice = h('input', { type: 'number', min: '0', step: '1', value: product.salePrice ?? product.regularPrice ?? product.price, inputmode: 'numeric', required: true });
    const tag = h('input', { type: 'text', value: product.tag || '', maxlength: '80', placeholder: 'e.g. Bestseller' });
    const labelOptions = [['best_selling', 'Best Sellers'], ['new', 'New'], ['limited', 'Limited'], ['hot_deals', 'Hot Deals']];
    const labelChecks = labelOptions.map(([value, text]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value, checked: (product.labels || []).includes(value) }), text));
    let customLabels = [...(product.customLabels || [])];
    const customLabelInput = h('input', { type: 'text', maxlength: '40', placeholder: 'e.g. Exclusive', 'aria-label': 'Custom label text' });
    const customLabelList = h('div', { class: 'checks' });
    const drawCustomLabels = () => customLabelList.replaceChildren(...customLabels.map((label, index) => h('span', { class: 'check custom-label-chip' }, label,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Edit ${label}`, title: 'Edit label', onclick: () => {
        const updated = window.prompt('Edit promotional label', label);
        if (updated === null) return;
        const next = updated.trim().replace(/\\s+/g, ' ');
        if (!next) return ui.toast('Custom labels cannot be empty.', 'bad');
        if (next.length > 40) return ui.toast('Custom labels must be 40 characters or fewer.', 'bad');
        if (customLabels.some((item, itemIndex) => itemIndex !== index && item.toLowerCase() === next.toLowerCase())) return ui.toast('That custom label already exists.', 'bad');
        customLabels[index] = next; drawCustomLabels();
      } }, 'Edit'),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${label}`, onclick: () => { customLabels.splice(index, 1); drawCustomLabels(); } }, '×'))));
    const addCustomLabel = h('button', { class: 'btn sm', type: 'button', onclick: () => { const label = customLabelInput.value.trim().replace(/\s+/g, ' '); if (!label) return ui.toast('Enter custom label text first.', 'bad'); if (label.length > 40) return ui.toast('Custom labels must be 40 characters or fewer.', 'bad'); if (customLabels.some(item => item.toLowerCase() === label.toLowerCase()) || labelChecks.some(item => item.querySelector('input').checked && labelOptions.find(option => option[0] === item.querySelector('input').value)?.[1].toLowerCase() === label.toLowerCase())) return ui.toast('That label is already selected.', 'bad'); if (customLabels.length >= 8) return ui.toast('You can add up to 8 custom labels.', 'bad'); customLabels.push(label); customLabelInput.value = ''; drawCustomLabels(); } }, 'Add custom label');
    drawCustomLabels();
    const productType = h('input', { type: 'text', value: product.productType || product.watchType || '', maxlength: '60', placeholder: 'e.g. Analog, Eau de parfum, Handbag' });
    const gender = h('input', { type: 'text', value: product.gender || '', maxlength: '40', placeholder: 'Optional, e.g. Men, Women, Unisex' });
    const description = h('textarea', { maxlength: '2000', rows: '5', placeholder: 'Write the product description in paragraphs.', 'aria-label': 'Product description' }, product.description);
    // SEO metadata is edited alongside the product and saved through the same
    // product endpoint. The API already persists secondaryKeywords as an array.
    const seoSlug = h('input', { type: 'text', value: product.slug || '', maxlength: '120', placeholder: 'Leave blank to generate from product name', autocomplete: 'off' });
    const seoTitle = h('input', { type: 'text', value: product.seoTitle || '', maxlength: '70', placeholder: 'Search result title (70 characters max)' });
    const metaDescription = h('textarea', { maxlength: '170', rows: '3', placeholder: 'Short search result summary (170 characters max)' }, product.metaDescription || '');
    const focusKeyword = h('input', { type: 'text', value: product.focusKeyword || '', maxlength: '100', placeholder: 'e.g. Curren men’s watch' });
    const secondaryKeywords = h('textarea', { maxlength: '1200', rows: '3', placeholder: 'watch, timepiece, Curren, men’s wristwatch, luxury watch' }, (Array.isArray(product.secondaryKeywords) ? product.secondaryKeywords : []).join(', '));
    const seoDescription = h('textarea', { maxlength: '500', rows: '4', placeholder: 'Additional search-focused product description (500 characters max)' }, product.seoDescription || '');
    const imageAltText = h('input', { type: 'text', value: product.imageAltText || '', maxlength: '180', placeholder: 'Describe the main product image for accessibility' });
    description.style.whiteSpace = 'pre-wrap';
    description.style.minHeight = '180px';
    description.style.lineHeight = '1.6';
    const keyFeatures = h('textarea', { maxlength: '4000', rows: '5', placeholder: 'One feature per line. Example: Functional chronograph — Multi-function dial', 'aria-label': 'Key features (optional)' }, (product.keyFeatures || []).join('\n'));
    keyFeatures.style.minHeight = '150px';
    const colorValues = [...(product.colors || [])];
    const colorSelections = new Map();
    const colorEditor = h('div', { class: 'color-editor' });
    const colorInput = h('input', { type: 'text', autocomplete: 'on', maxlength: '40', placeholder: 'e.g. Rose gold', 'aria-label': 'Colour name' });
    let variants = Array.isArray(product.variants) && product.variants.length ? product.variants.map(item => ({ id: item._id || item.id || '', name: item.name || '', price: item.price ?? '', salePrice: item.salePrice ?? '' })) : (product.models || []).map(name => ({ id: '', name, price: '', salePrice: '' }));
    if (isSneakerCategory()) variants = variants.filter(item => !/^standard$/i.test(item.name.trim()));
    const variationsEnabled = h('input', { type: 'checkbox', checked: !!product.variationsEnabled || isSneakerCategory(), 'aria-label': 'Require customer size selection' });
    let defaultVariantId = product.defaultVariantId || '';
    let defaultVariantName = (variants.find(item => item.id && item.id === defaultVariantId) || {}).name || '';
    const variantRows = h('div', { class: 'variant-editor' });
    const drawVariants = () => {
      variantRows.replaceChildren(...variants.map((variant, index) => {
        const variantName = h('input', { type: 'text', maxlength: '80', placeholder: isSneakerCategory() ? 'e.g. UK 7' : 'e.g. Couple set', value: variant.name, 'aria-label': isSneakerCategory() ? 'Sneaker size' : 'Option name', oninput: event => { variant.name = event.target.value; } });
        const variantPrice = h('input', { type: 'number', min: '0', step: '1', placeholder: 'Uses product price', value: variant.price, 'aria-label': 'Option price', oninput: event => { variant.price = event.target.value; } });
        const variantSale = h('input', { type: 'number', min: '0', step: '1', placeholder: 'No sale', value: variant.salePrice, 'aria-label': 'Option sale price', oninput: event => { variant.salePrice = event.target.value; } });
        const defaultChoice = h('input', { type: 'radio', name: 'default-purchase-option', checked: (variant.id && defaultVariantId === variant.id) || (!variant.id && defaultVariantName === variant.name), title: 'Use as default option', onchange: () => { defaultVariantId = variant.id; defaultVariantName = variant.name.trim(); } });
        return h('div', { class: 'variant-row', draggable: true, ondragstart: event => { event.dataTransfer.setData('text/plain', String(index)); }, ondragover: event => event.preventDefault(), ondrop: event => { event.preventDefault(); const from = Number(event.dataTransfer.getData('text/plain')); if (Number.isInteger(from) && from !== index) { const [moved] = variants.splice(from, 1); variants.splice(index, 0, moved); drawVariants(); } } }, h('span', { class: 'drag-handle', title: 'Drag to reorder', 'aria-label': 'Drag to reorder' }, '↕'), defaultChoice, variantName, variantPrice, variantSale, h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Remove option', onclick: () => { if (defaultVariantId === variant.id) defaultVariantId = ''; variants.splice(index, 1); drawVariants(); } }, 'Remove'));
      }));
    };
    const addVariant = h('button', { class: 'btn sm', type: 'button', onclick: () => { if (variants.length >= 20) return ui.toast('You can add up to 20 options.', 'bad'); variants.push({ id: '', name: '', price: '', salePrice: '' }); drawVariants(); } }, isSneakerCategory() ? 'Add size' : 'Add option');
    const variationHeading = h('span', { class: 'label' }, isSneakerCategory() ? 'Sneaker sizes' : 'Purchase options');
    const variationHint = h('span', { class: 'hint' }, isSneakerCategory() ? 'Add each size as a separate selectable variation (for example UK 6, UK 7, UK 8). Customers must choose a size before adding to bag. Leave prices blank to use the product price.' : 'Drag to set storefront order. The radio button marks the default option; save a new option before it can be selected.');
    function drawVariationHeading() { variationHeading.textContent = isSneakerCategory() ? 'Sneaker sizes' : 'Purchase options'; variationHint.textContent = isSneakerCategory() ? 'Add each size as a separate selectable variation (for example UK 6, UK 7, UK 8). Customers must choose a size before adding to bag. Leave prices blank to use the product price.' : 'Drag to set storefront order. The radio button marks the default option; save a new option before it can be selected.'; addVariant.textContent = isSneakerCategory() ? 'Add size' : 'Add option'; }
    drawVariants(); drawVariationHeading();
    const images = (product.images?.length ? product.images : [product.image].filter(Boolean)).map(url => ({ url, file: null, previewUrl: null }));
    const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true, 'aria-label': 'Choose product images' });
    const imageUrl = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'Image address' });
    const imageGrid = h('div', { class: 'product-image-grid' });
    const imageStatus = h('p', { class: 'small muted', 'aria-live': 'polite' });
    const videos = (product.videos || []).map(url => ({ url, file: null }));
    const videoInput = h('input', { type: 'file', accept: 'video/mp4,video/webm', multiple: true, hidden: true, 'aria-label': 'Choose product videos' });
    const videoList = h('div', { class: 'stack' });
    const videoStatus = h('p', { class: 'small muted', 'aria-live': 'polite' });
    const drawVideos = () => { videoList.replaceChildren(...videos.map((item, index) => h('div', { class: 'actions' }, h('span', { class: 'small' }, item.file ? item.file.name : (item.name || 'Product video')), h('button', { class: 'btn sm danger', type: 'button', onclick: () => { videos.splice(index, 1); drawVideos(); } }, 'Remove')))); videoStatus.textContent = `${videos.length} of 3 videos selected${videos.some(item => item.file) ? ' · Videos upload when saved' : ''}.`; };
    const addVideos = fileList => { for (const file of [...fileList]) { if (videos.length >= 3) return ui.toast('A product can have up to 3 videos.', 'bad'); if (!['video/mp4', 'video/webm'].includes(file.type) || file.size > 30 * 1024 * 1024) { ui.toast(`${file.name}: choose an MP4 or WebM video up to 30 MB.`, 'bad'); continue; } videos.push({ url: '', file }); } drawVideos(); };
    videoInput.addEventListener('change', () => { addVideos(videoInput.files); videoInput.value = ''; });
    const chooseVideos = h('button', { class: 'btn sm', type: 'button', onclick: () => videoInput.click() }, 'Upload videos');
    const chooseVideosFromLibrary = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      try {
        const result = await MM.api('GET', '/api/admin/images', { query: { page: 1, limit: 60, resourceType: 'video' } });
        const selected = new Set();
        const grid = h('div', { class: 'product-image-grid' });
        const draw = () => grid.replaceChildren(...result.images.map(asset => {
          const button = h('button', { class: 'product-image-item', type: 'button', 'aria-pressed': String(selected.has(asset._id)), onclick: () => { if (selected.has(asset._id)) selected.delete(asset._id); else if (videos.length + selected.size < 3) selected.add(asset._id); else ui.toast('A product can have up to 3 videos.', 'bad'); button.classList.toggle('selected', selected.has(asset._id)); button.setAttribute('aria-pressed', String(selected.has(asset._id))); } }, h('video', { src: asset.url, preload: 'metadata', muted: true }), h('span', { class: 'small' }, asset.originalName || 'Library video'));
          if (selected.has(asset._id)) button.classList.add('selected');
          return button;
        }));
        draw();
        ui.modal({ title: 'Choose videos from library', wide: true, content: grid, actions: [
          { label: 'Cancel', onClick: close => close() },
          { label: 'Add selected videos', kind: 'primary', onClick: close => { for (const asset of result.images.filter(item => selected.has(item._id))) { if (videos.length >= 3) break; if (!videos.some(item => item.url === asset.url)) videos.push({ url: asset.url, file: null, name: asset.originalName || 'Library video' }); } drawVideos(); close(); } }
        ] });
      } catch (error) { ui.toast(error.message, 'bad'); }
    } }, 'Choose from library');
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
    const chooseFromLibrary = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      try {
        const selected = new Map();
        const assets = new Map();
        let page = 0, pages = 1, total = 0, loading = false, term = '', requestId = 0;
        const grid = h('div', { class: 'product-image-grid' });
        const search = h('input', { type: 'search', placeholder: 'Search all image names', 'aria-label': 'Search image names' });
        const sortSelect = h('select', { 'aria-label': 'Sort library images', title: 'Sort library images', value: 'az' },
          h('option', { value: 'newest' }, 'Newest first'),
          h('option', { value: 'oldest' }, 'Oldest first'),
          h('option', { value: 'az' }, 'Name: A–Z'),
          h('option', { value: 'za' }, 'Name: Z–A'));
        const pickerControls = h('div', { class: 'toolbar' }, search, sortSelect);
        const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
        const more = h('button', { class: 'btn sm', type: 'button', onclick: () => loadPage(page + 1) }, 'Load more images');
        const sortedAssets = () => {
          const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
          return [...assets.values()].sort((a, b) => {
            if (sortSelect.value === 'az' || sortSelect.value === 'za') {
              const comparison = collator.compare(a.originalName || '', b.originalName || '') || collator.compare(a.publicId || a.url || '', b.publicId || b.url || '');
              return sortSelect.value === 'za' ? -comparison : comparison;
            }
            const aTime = Date.parse(a.createdAt || a.updatedAt || 0) || 0;
            const bTime = Date.parse(b.createdAt || b.updatedAt || 0) || 0;
            return sortSelect.value === 'oldest' ? aTime - bTime : bTime - aTime;
          });
        };
        const draw = () => {
          grid.replaceChildren(...sortedAssets().map(asset => {
            const button = h('button', { class: `product-image-item${selected.has(asset._id) ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(selected.has(asset._id)), onclick: () => {
              if (selected.has(asset._id)) selected.delete(asset._id);
              else if (images.length + selected.size >= 15) return ui.toast('A product can have up to 15 images.', 'bad');
              else selected.set(asset._id, asset);
              button.classList.toggle('selected', selected.has(asset._id));
              button.setAttribute('aria-pressed', String(selected.has(asset._id)));
              updateStatus();
            } }, h('img', { src: asset.url, alt: asset.originalName || 'Library image', loading: 'lazy' }), h('span', { class: 'small' }, asset.originalName || 'Image'));
            return button;
          }));
          updateStatus();
          more.hidden = page >= pages;
          more.disabled = loading;
        };
        const updateStatus = () => {
          status.textContent = `${assets.size} of ${total} images loaded · ${selected.size} selected · ${images.length + selected.size}/15 product images`;
        };
        const loadPage = async (nextPage, reset = false, expectedRequest = requestId) => {
          if (loading || expectedRequest !== requestId) return false;
          loading = true; more.disabled = true;
          if (reset) { page = 0; pages = 1; total = 0; assets.clear(); grid.replaceChildren(); }
          status.textContent = `Loading image library${total ? ` · ${assets.size} of ${total}` : '…'}`;
          try {
            const result = await MM.api('GET', '/api/admin/images', { query: { page: nextPage, limit: 60, resourceType: 'image', sort: sortSelect.value, ...(term ? { q: term } : {}) } });
            if (expectedRequest !== requestId) return false;
            const metadata = result.pagination || {};
            page = Number(metadata.page) || nextPage;
            pages = Math.max(1, Number(metadata.pages) || 1);
            total = Number(metadata.total) || 0;
            (result.images || []).forEach(asset => { if (asset?._id) assets.set(asset._id, asset); });
            draw();
            return true;
          } catch (error) {
            if (expectedRequest === requestId) status.textContent = `Could not load images: ${error.message}. Retry with Load more images.`;
            ui.toast(error.message, 'bad');
            return false;
          } finally {
            if (expectedRequest === requestId) { loading = false; more.disabled = page >= pages; }
          }
        };
        const loadAllPages = async (reset = false) => {
          const currentRequest = ++requestId;
          // A new search invalidates any in-flight request. Its response is
          // ignored by loadPage because it carries the previous request id.
          loading = false;
          if (reset) { page = 0; pages = 1; total = 0; assets.clear(); grid.replaceChildren(); }
          let next = reset ? 1 : page + 1;
          while (currentRequest === requestId && next <= pages) {
            const ok = await loadPage(next, false, currentRequest);
            if (!ok || currentRequest !== requestId || page >= pages) break;
            next = page + 1;
          }
          if (currentRequest === requestId && !loading) updateStatus();
        };
        search.addEventListener('input', MM.debounce(() => { term = search.value.trim(); loadAllPages(true); }, 350));
        sortSelect.addEventListener('change', () => loadAllPages(true));
        const loadingPromise = loadAllPages(true);
        ui.modal({ title: 'Choose from image library', wide: true, content: h('div', null, pickerControls, grid, status, more), actions: [
          { label: 'Cancel', onClick: close => close() },
          { label: 'Add selected images', kind: 'primary', onClick: close => {
            let added = 0;
            for (const asset of selected.values()) {
              if (images.length >= 15) break;
              if (!images.some(item => item.url === asset.url)) { images.push({ url: asset.url, file: null, previewUrl: null }); added++; }
            }
            drawImages();
            if (selected.size > added) ui.toast(`Added ${added} images. The 15-image product limit was applied.`, 'bad');
            close();
          } }
        ] });
        await loadingPromise;
      } catch (error) { ui.toast(error.message, 'bad'); }
    } }, 'Choose from image library');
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
    drawVideos();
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
      if (!Number.isFinite(Number(salePrice.value)) || Number(salePrice.value) < 0 || Number(salePrice.value) > Number(price.value)) { error.textContent = 'Sale price must be valid and cannot exceed the regular price.'; error.hidden = false; salePrice.focus(); return; }
      if (!images.length) { error.textContent = 'Add at least one product image.'; error.hidden = false; return; }
      if (variationsEnabled.checked && !variants.length) { error.textContent = 'Add an option before enabling purchase options.'; error.hidden = false; return; }
      if (variants.some(item => !item.name.trim())) { error.textContent = 'Give each product option a name or remove the empty option.'; error.hidden = false; return; }
      const readAttributeValue = control => control.multiple
        ? [...control.selectedOptions].map(option => option.value).join(', ')
        : control.value;
      const attributes = Object.fromEntries(attributeControls.map(({ key, control }) => [key, readAttributeValue(control)]));
      if (attributeControls.some(({ attribute, control }) => attribute.required && !readAttributeValue(control).trim())) { error.textContent = 'Complete the required category attributes.'; error.hidden = false; return; }
      const legacy = Object.fromEntries(attributeControls.map(({ key, control }) => [key, readAttributeValue(control)]));
      const selectedBrand = activeBrands.find(brand => brand.name.toLowerCase() === brandPicker.value.trim().toLowerCase()) || null;
      if (brandPicker.value.trim() && !selectedBrand) { error.textContent = 'Choose a brand from the brand collection.'; error.hidden = false; brandPicker.focus(); return; }
      const keywordList = [...new Set(secondaryKeywords.value.split(/[,;\n]+/).map(value => value.trim()).filter(Boolean).map(value => value.slice(0, 100)))];
      if (keywordList.length > 12) { error.textContent = 'Use no more than 12 secondary keywords. Separate keywords with commas or new lines.'; error.hidden = false; secondaryKeywords.focus(); return; }
      const body = { name: name.value, categoryId: category.value, brandId: selectedBrand?._id || null, price: price.value === '' ? NaN : Number(price.value), salePrice: salePrice.value === '' ? null : Number(salePrice.value), tag: tag.value, description: description.value, keyFeatures: keyFeatures.value.split(/\r?\n/).map(item => item.replace(/^[•▪◦*-]\s*/, '').trim()).filter(Boolean), colors: colorValues, colorImages: Object.fromEntries([...colorSelections].filter(([, item]) => item && images.includes(item)).map(([color, item]) => [color, images.indexOf(item)])), variants: variants.map(item => ({ ...(item.id ? { _id: item.id } : {}), name: item.name.trim(), price: item.price === '' ? null : Number(item.price), salePrice: item.salePrice === '' ? null : Number(item.salePrice) })), variationsEnabled: variationsEnabled.checked, defaultVariantId: defaultVariantId || null, defaultVariantName: defaultVariantName || '', brand: selectedBrand?.name || brandPicker.value.trim(), productType: legacy.watch_type || legacy.fragrance_type || legacy.product_type || '', gender: legacy.audience || '', attributes: { ...attributes, ...legacy }, available: available.checked, isNew: isNewFlag.checked, slug: seoSlug.value.trim(), seoTitle: seoTitle.value.trim(), metaDescription: metaDescription.value.trim(), focusKeyword: focusKeyword.value.trim(), secondaryKeywords: keywordList, seoDescription: seoDescription.value.trim(), imageAltText: imageAltText.value.trim() };
      body.labels = labelChecks.filter(item => item.querySelector('input').checked).map(item => item.querySelector('input').value);
      body.customLabels = customLabels;
      save.disabled = true;
      try {
        const imageUrls = [];
        for (let index = 0; index < images.length; index++) {
          const item = images[index];
          if (item.file) { imageStatus.textContent = `Optimising image ${index + 1} of ${images.length}…`; const uploadFile = await optimiseProductImage(item.file); imageStatus.textContent = `Uploading image ${index + 1} of ${images.length}…`; const result = await MM.upload(`/api/admin/images/upload?name=${encodeURIComponent(item.file.name)}`, uploadFile); imageUrls.push(result.image.url); }
          else imageUrls.push(item.url);
        }
        if (!imageUrls.length) throw new Error('Add at least one product image.');
        body.images = imageUrls;
        body.image = imageUrls[0];
        body.colorImages = Object.fromEntries(Object.entries(body.colorImages).map(([color, imageIndex]) => [color, imageUrls[imageIndex]]));
        body.videos = [];
        for (const item of videos) body.videos.push(item.file ? (await MM.upload('/api/admin/catalogue/products/videos', item.file)).video : item.url);
        imageStatus.textContent = `${imageUrls.length} images ready.`;
        if (isNew) {
          await MM.api('POST', '/api/admin/catalogue/products', { body });
          ui.toast('Product added successfully.');
          MM.go('/products');
        } else {
          await MM.api('PATCH', `/api/admin/catalogue/products/${product._id}`, { body });
          ui.toast('Product changes saved.');
          MM.go('/products');
        }
      } catch (err) { ui.showError(err, error); save.disabled = false; if (error.scrollIntoView) error.scrollIntoView({ block: 'center' }); }
    } },
      error,
      h('div', { class: 'form-grid' },
        h('div', { class: 'full' }, ui.field({ label: 'Name', control: name })),
        ui.field({ label: 'Category', control: categoryPicker, hint: 'Choose a collection or create one under Admin → Categories.' }),
        ui.field({ label: 'Brand', control: h('div', null, brandPicker, brandOptions), hint: 'Search the active brand collection, or keep an existing brand.' }),
        ui.field({ label: 'Regular price (KSh)', control: price, hint: 'Reference/original price, in whole shillings.' }),
        ui.field({ label: 'Sale price (KSh)', control: salePrice, hint: 'The actual amount charged. Equal to the regular price when there is no offer.' }),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Product images'), dropZone, fileInput, h('div', { class: 'actions mt' }, imageUrl, addImageUrl, chooseFromLibrary), imageStatus, imageGrid),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Product videos'), videoInput, h('div', { class: 'actions mt' }, chooseVideos, chooseVideosFromLibrary), h('span', { class: 'hint' }, 'MP4 or WebM, up to 30 MB each. Up to 3 videos per product.'), videoStatus, videoList),
        h('div', { class: 'full' }, dynamicAttributes),
        h('div', { class: 'full' }, ui.field({ label: 'Key features (optional)', control: keyFeatures, hint: 'Optional. Enter one feature per line.' })),
        h('div', { class: 'full' }, ui.field({ label: 'Product description', control: description, hint: 'Use paragraphs for the product story and any longer detail.' })),
        h('div', { class: 'full field seo-editor' },
          h('details', { class: 'card card-pad', open: !!(product.seoTitle || product.metaDescription || product.focusKeyword || (product.secondaryKeywords || []).length || product.seoDescription || product.imageAltText) },
            h('summary', { class: 'section-summary' }, h('strong', null, 'Search engine optimisation (SEO)'), h('span', { class: 'hint' }, 'Optional · product search title, keywords and metadata')),
            h('div', { class: 'form-grid mt' },
              h('div', { class: 'full' }, ui.field({ label: 'SEO URL slug', control: seoSlug, hint: 'Unique URL identifier. Leave blank to generate it from the product name.' })),
              h('div', { class: 'full' }, ui.field({ label: 'SEO title', control: seoTitle, hint: 'Maximum 70 characters.' })),
              h('div', { class: 'full' }, ui.field({ label: 'Meta description', control: metaDescription, hint: 'Maximum 170 characters. This may appear in search results.' })),
              ui.field({ label: 'Focus keyword', control: focusKeyword, hint: 'Your primary search phrase.' }),
              h('div', { class: 'full' }, ui.field({ label: 'Secondary keywords (up to 12)', control: secondaryKeywords, hint: 'Separate related terms with commas or new lines. Example: watch, timepiece, Curren, men’s wristwatch, luxury watch.' })),
              h('div', { class: 'full' }, ui.field({ label: 'SEO description', control: seoDescription, hint: 'Additional product copy for search context. Maximum 500 characters.' })),
              h('div', { class: 'full' }, ui.field({ label: 'Main image alt text', control: imageAltText, hint: 'Describe what is visible in the product image. Maximum 180 characters.' }))
            )
          )
        ),
        h('div', { class: 'full field' }, h('span', { class: 'label' }, 'Colours and colour photos'), colorControls, h('span', { class: 'hint' }, 'Add each colour, then choose its photo from the product images above. Customers see that product photo when they select the colour.'), colorEditor),
        h('div', { class: 'full field' }, variationHeading, h('label', { class: 'check' }, variationsEnabled, 'Require customer selection'), variationHint, variantRows, addVariant),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'PRODUCT LABELS'), h('div', { class: 'checks' }, labelChecks), h('div', { class: 'actions mt' }, customLabelInput, addCustomLabel), customLabelList, h('span', { class: 'hint' }, 'Select any predefined labels, or add up to eight unique custom labels (40 characters maximum).')),
        ui.field({ label: 'Card caption (optional)', control: tag, hint: 'A small caption on the product card.' }),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Visibility'),
          h('label', { class: 'check' }, available, 'Available to order'), h('label', { class: 'check' }, isNewFlag, 'Mark as new'))),
      h('div', { class: 'actions' }, save, h('a', { class: 'btn ghost', href: '#/products' }, 'Back to products')));

    const side = [h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Preview'), preview)];
    if (!isNew) {
      const stock = product.stockQuantity === null ? 'Not tracked' : `${product.stockQuantity} in stock`;
      side.push(h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Details'), h('dl', { class: 'kv' },
        h('dt', null, 'SKU'), h('dd', null, product.sku || 'Pending migration'), h('dt', null, 'Stock'), h('dd', null, stock),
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
      if (canManage) side.push(h('div', { class: 'card card-pad' }, h('h3', { class: 'mb' }, 'Delete product'),
        h('p', { class: 'muted small' }, 'Products with order history cannot be deleted; archive those products instead.'),
        h('button', { class: 'btn danger', type: 'button', onclick: async () => {
          if (!(await ui.confirm({ title: `Delete ${product.name}?`, message: 'This permanently removes the product if it has no order history.', confirmLabel: 'Delete product', danger: true }))) return;
          try { await MM.api('DELETE', `/api/admin/catalogue/products/${product._id}`); ui.toast('Product deleted.'); MM.go('/products'); }
          catch (err) { ui.toast(err.message, 'bad'); }
        } }, 'Delete product')));
    }

    drawAttributes();
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, h('a', { href: '#/products' }, 'Products')), h('h1', null, isNew ? 'New product' : product.name))),
      h('div', { class: 'split' }, h('div', { class: 'card card-pad' }, form), h('div', { class: 'stack' }, side)));
  }  MM.route('/products/new', { title: 'New product', permission: 'products:manage', render: productForm });
  MM.route('/products/:id', { title: 'Product', permission: 'products:read', render: productForm });

  /* ---------- reusable image library ---------- */
  MM.route('/images', { title: 'Image library', permission: 'products:read', async render() {
    const canManage = MM.session.can('products:manage');
    const search = h('input', { type: 'search', placeholder: 'Search media names', 'aria-label': 'Search media names' });
    const typeFilter = h('select', { 'aria-label': 'Filter media type' }, h('option', { value: '' }, 'All media'), h('option', { value: 'image' }, 'Images'), h('option', { value: 'video' }, 'Videos'));
    const sortFilter = h('select', { 'aria-label': 'Sort media', value: 'az' }, h('option', { value: 'az' }, 'Name: A–Z'), h('option', { value: 'za' }, 'Name: Z–A'), h('option', { value: 'newest' }, 'Newest first'), h('option', { value: 'oldest' }, 'Oldest first')); 
    const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true });
    const grid = h('div', { class: 'product-image-grid' });
    const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
    let page = 1, assets = [], pages = 1;
    const load = async () => {
      const result = await MM.api('GET', '/api/admin/images', { query: { page, limit: 48, q: search.value.trim(), resourceType: typeFilter.value, sort: sortFilter.value } });
      assets = result.images; pages = result.pagination.pages || 1;
      grid.replaceChildren(...assets.map(asset => h('article', { class: 'product-image-item' },
        asset.resourceType === 'video'
          ? h('video', { src: asset.url, controls: true, preload: 'metadata', playsinline: true, 'aria-label': asset.originalName || 'Library video' })
          : h('img', { src: asset.url, alt: asset.originalName || 'Library image', loading: 'lazy' }),
        h('span', { class: 'small' }, asset.originalName || (asset.resourceType === 'video' ? 'Video' : 'Image')),
        h('span', { class: 'small muted' }, `${asset.resourceType === 'video' ? 'Video' : 'Image'} · ${asset.width || '—'} × ${asset.height || '—'}${asset.duration ? ` · ${Math.round(asset.duration)} sec` : ''}`),
        canManage ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
          if (!(await ui.confirm({ title: 'Delete this media?', message: 'Media used by products cannot be deleted.', confirmLabel: 'Delete media', danger: true }))) return;
          try { await MM.api('DELETE', `/api/admin/images/${asset._id}`); ui.toast('Media deleted.'); await load(); }
          catch (error) { ui.toast(error.message, 'bad'); }
        } }, 'Delete') : null)));
      status.textContent = `${result.pagination.total} ${typeFilter.value === 'video' ? 'video' : typeFilter.value === 'image' ? 'image' : 'media'} item${result.pagination.total === 1 ? '' : 's'} in your library · Page ${page} of ${pages}`;
      previous.disabled = page <= 1; next.disabled = page >= pages;
    };
    const previous = h('button', { class: 'btn sm', type: 'button', disabled: true, onclick: async () => { page--; await load(); } }, 'Previous');
    const next = h('button', { class: 'btn sm', type: 'button', disabled: true, onclick: async () => { page++; await load(); } }, 'Next');
    const sync = h('button', { class: 'btn', type: 'button', disabled: !canManage, onclick: async () => {
      sync.disabled = true; sync.textContent = 'Syncing all Cloudinary folders…';
      try {
        const result = await MM.api('POST', '/api/admin/images/sync', { body: {} });
        ui.toast(`Cloudinary sync complete: ${result.imported} new, ${result.updated} refreshed (${result.scanned} total).`);
        page = 1; await load();
        if (result.truncated) ui.toast('Sync reached the 100,000 item safety limit. Contact support before importing the remaining assets.', 'bad');
      } catch (error) { ui.toast(error.message, 'bad'); }
      finally { sync.disabled = !canManage; sync.textContent = 'Sync Cloudinary library'; }
    } }, 'Sync Cloudinary library');
    const upload = h('button', { class: 'btn primary', type: 'button', disabled: !canManage, onclick: () => file.click() }, MM.icon('plus'), 'Upload images');
    file.addEventListener('change', async () => {
      const chosen = [...file.files]; file.value = '';
      for (let index = 0; index < chosen.length; index++) {
        const original = chosen[index];
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(original.type) || original.size > 10 * 1024 * 1024) { ui.toast(`${original.name}: use JPG, PNG or WebP up to 10 MB.`, 'bad'); continue; }
        try {
          status.textContent = `Uploading ${index + 1} of ${chosen.length}: ${original.name}`;
          const optimized = await optimiseProductImage(original);
          await MM.upload(`/api/admin/images/upload?name=${encodeURIComponent(original.name)}`, optimized);
          ui.toast(`${original.name} added to the library.`);
        } catch (error) { ui.toast(`${original.name}: ${error.message}`, 'bad'); }
      }
      page = 1; await load();
    });
    search.addEventListener('input', MM.debounce(() => { page = 1; load().catch(error => ui.toast(error.message, 'bad')); }, 300));
    typeFilter.addEventListener('change', () => { page = 1; load().catch(error => ui.toast(error.message, 'bad')); });
    sortFilter.addEventListener('change', () => { page = 1; load().catch(error => ui.toast(error.message, 'bad')); });
    await load();
    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Catalogue'), h('h1', null, 'Media library'), h('p', null, 'Sync images and videos from all Cloudinary folders, then reuse them for products.')), h('div', { class: 'actions' }, sync, canManage ? upload : null)),
      file, h('div', { class: 'toolbar' }, search, typeFilter, sortFilter),
      h('div', { class: 'card card-pad' }, grid, status, h('div', { class: 'actions' }, previous, next)));
  } });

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

    const editAttributes = category => {
      let definitions = (category.attributes || []).map(item => ({ ...item, options: [...(item.options || [])] }));
      const body = h('div', { class: 'stack' });
      const editors = [];
      const draw = () => {
        editors.length = 0;
        body.replaceChildren(...definitions.map((item, index) => {
          const key = h('input', { type: 'text', value: item.key, maxlength: '60', placeholder: 'brand' });
          const label = h('input', { type: 'text', value: item.label, maxlength: '80', placeholder: 'Brand' });
          const type = h('select', { value: item.type || 'select' }, ['select', 'text', 'number'].map(value => h('option', { value }, value)));
          const options = h('input', { type: 'text', value: (item.options || []).join(', '), placeholder: 'One, Two, Three' });
          const unit = h('input', { type: 'text', value: item.unit || '', maxlength: '20', placeholder: 'mm' });
          const required = h('input', { type: 'checkbox', checked: !!item.required });
          const row = h('div', { class: 'card card-pad' },
            ui.field({ label: 'Attribute key', control: key, hint: 'Lowercase letters, numbers, and underscores; used for saved values.' }),
            ui.field({ label: 'Label', control: label }), ui.field({ label: 'Input type', control: type }),
            ui.field({ label: 'Options (comma separated)', control: options, hint: 'Required for select fields.' }),
            ui.field({ label: 'Unit (optional)', control: unit }), h('label', { class: 'check' }, required, 'Required'),
            h('button', { class: 'btn sm danger', type: 'button', onclick: () => { definitions.splice(index, 1); draw(); } }, 'Remove attribute'));
          editors.push({ key, label, type, options, unit, required });
          return { row, controls: { key, label, type, options, unit, required } };
        }).map(item => item.row));
      };
      const add = h('button', { class: 'btn sm', type: 'button', onclick: () => { definitions.push({ key: '', label: '', type: 'select', options: [], required: false, unit: '' }); draw(); } }, 'Add attribute');
      draw();
      ui.modal({ title: `Attributes · ${category.name}`, content: h('div', null, h('p', { class: 'muted small' }, 'Configure the fields shown when creating products in this category. Use shared keys such as brand, colour, or audience to reuse attributes.'), body, add), actions: [
        { label: 'Cancel', onClick: close => close() },
        { label: 'Save attributes', kind: 'primary', onClick: async close => {
          const saved = editors.map(fields => ({ key: fields.key.value.trim(), label: fields.label.value.trim(), type: fields.type.value, options: fields.options.value.split(',').map(value => value.trim()).filter(Boolean), unit: fields.unit.value.trim(), required: fields.required.checked }));
          try { await MM.api('PATCH', `/api/admin/catalogue/categories/${category._id}`, { body: { attributes: saved } }); close(); ui.toast('Category attributes saved.'); reload(); }
          catch (err) { ui.toast(err.message, 'bad'); }
        } }
      ] });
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
        h('button', { class: 'btn sm', type: 'button', onclick: () => editAttributes(category) }, `Attributes (${category.attributes?.length || 0})`),
        h('button', { class: 'btn sm', type: 'button', onclick: () => run(() => MM.api('PATCH', `/api/admin/catalogue/categories/${category._id}`, { body: { active: !category.active } }), category.active ? 'Category hidden.' : 'Category visible.') }, category.active ? 'Hide' : 'Show'),
        h('button', { class: 'btn sm danger', type: 'button', disabled: category.productCount + category.archivedCount + category.childCount > 0, title: category.childCount ? 'Move or delete its subcategories first' : category.productCount + category.archivedCount > 0 ? 'Only empty categories can be deleted' : '', onclick: async () => { if (await ui.confirm({ title: `Delete ${category.name}?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true })) run(() => MM.api('DELETE', `/api/admin/catalogue/categories/${category._id}`), 'Category deleted.'); } }, 'Delete'))) : null));

    return h('div', null,
      h('div', { class: 'page-head' }, h('div', null, h('p', { class: 'eyebrow' }, 'Catalogue'), h('h1', null, 'Categories'), h('p', null, 'Organize products into levels, such as Watches › Men’s watches › Analog.')),
        canManage ? h('button', { class: 'btn primary', type: 'button', onclick: () => addCategory(null) }, MM.icon('plus'), 'Add category') : null),
      h('div', { class: 'card' }, categories.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', null, 'Category path'), h('th', { class: 'num' }, 'Products'), h('th', null, 'Storefront'), canManage ? h('th', null, 'Actions') : null)), h('tbody', null, rows))) : ui.empty('No categories yet', 'Add a category before adding products.')));
  } });
})();
