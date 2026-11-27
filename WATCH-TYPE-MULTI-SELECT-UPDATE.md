# Watch type multi-select update

- Added `Sport` and `Dress` to the watch type choices.
- The Admin product editor now allows multiple watch types to be selected.
- Selected watch types are stored in the existing `attributes.watch_type` field as a comma-separated string, preserving compatibility with existing product records.
- The storefront product specifications display the stored value as a comma-separated list.
- Storefront watch-type filters continue to split comma-separated values so a product can match each selected type.
- Backend validation checks every selected type against the allowed watch type options.
- Expanded the legacy `productType` and `watchType` storage limit to 120 characters to accommodate multiple values.

No data migration is required. Existing single-value watch types remain valid.
