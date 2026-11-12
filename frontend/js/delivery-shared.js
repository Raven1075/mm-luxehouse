// Small helpers shared by checkout.js and admin.js.
const ZONE_LABELS = { cbd: 'Nairobi CBD', gikomba: 'Gikomba', ngara: 'Ngara', close: 'Close delivery zone', mid: 'Mid-distance zone', far: 'Far delivery zone', extended: 'Extended-distance zone', parcel: 'Parcel delivery', excluded: 'Needs confirmation' };
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normaliseText = value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const normalisePhone = value => { const match = String(value || '').replace(/[\s\-().]/g, '').match(/^(?:\+?254|0)([17]\d{8})$/); return match ? `+254${match[1]}` : null; };
