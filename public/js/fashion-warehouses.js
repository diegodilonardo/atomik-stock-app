const FashionWarehouses = (() => {
  function stock(product, names) {
    if (!product.warehouses) return names.length ? 0 : product.STOCK;
    return product.warehouses.reduce((sum, entry) =>
      !names.length || names.includes(entry.name) ? sum + (entry.stock ?? 0) : sum, 0);
  }
  function matches(product, names) {
    return !names.length || product.warehouses?.some(entry => names.includes(entry.name));
  }
  return {stock,matches};
})();
if (typeof module !== 'undefined') module.exports = FashionWarehouses;
