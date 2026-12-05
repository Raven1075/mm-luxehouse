function hasTrackedStock(product) {
  return Boolean(product) && product.stockQuantity != null;
}

module.exports = { hasTrackedStock };
