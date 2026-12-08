const STATUSES = ['new', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'];
const PAYMENT_STATUSES = ['pay_on_delivery', 'pending', 'awaiting_delivery_confirmation', 'paid', 'failed', 'cancelled', 'expired'];
const TRANSITIONS = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['dispatched', 'cancelled'],
  dispatched: ['delivered'],
  delivered: [],
  cancelled: []
};

function canTransition(from, to) {
  return from === to || !!(TRANSITIONS[from] && TRANSITIONS[from].includes(to));
}

function cleanNote(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500) : '';
}

module.exports = { STATUSES, PAYMENT_STATUSES, canTransition, cleanNote };
