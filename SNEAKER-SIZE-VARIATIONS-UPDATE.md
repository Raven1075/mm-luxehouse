# Sneaker size variations

- Sneaker products use the existing server-validated product variation system for sizes.
- In Admin → Products, selecting the Sneakers category enables required customer selection and changes the variation editor to **Sneaker sizes**. Add each available size as a separate option (for example UK 6, UK 7, UK 8).
- Size-specific prices are optional; blank prices use the product's regular/sale price. Each size remains a distinct purchasable option in cart and checkout.
- The storefront product page labels the selector **Size**, prompts customers to choose a size, and does not preselect a default sneaker size. Add to bag and Buy now therefore require an explicit size selection.
- Existing watch and perfume purchase options retain their existing labels and behavior. No database migration is required; size values are stored in the existing `variants` array.
