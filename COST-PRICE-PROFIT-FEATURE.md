# Cost price and gross profit

- Admin product editor now accepts a private unit cost price in KSh. Variable products can override cost per option; an empty option cost inherits the product cost.
- Cost is not included in storefront catalogue JSON or customer checkout totals.
- When an order is created, the server snapshots the applicable unit cost into each order line. Later edits to product costs therefore do not rewrite historical order profitability.
- Admin product reports calculate product revenue, cost of goods and gross profit from those order snapshots. Orders created before this feature have no cost snapshot and are excluded from cost/profit until separately reconciled; the report shows the count of units with recorded cost.
- Sales figures use product subtotal only. Nairobi delivery and parcel/courier fees are reported separately and are not treated as product sales or gross profit.
- Gross profit here means product sales minus recorded product cost. It does not deduct overhead, payment fees, packaging, advertising or tax.
klll