# M&M Luxe House — legal and privacy launch review

Updated: 18 December 2026

The customer-facing policies in `frontend/legal.html` were revised against the current storefront/backend source and the business details supplied by the proprietor. They identify Malcom Munene Mwingirwa as the individual proprietor trading as M&M Luxe House, update the Paystack-powered M-Pesa description, describe the optional GPS flow, list the service providers visible in the project, and link the privacy notice from checkout.

## Confirm these operational points before public launch

1. **ODPC registration:** Determine whether the proprietor is exempt from mandatory registration under Regulation 13 of the Data Protection (Registration of Data Controllers and Data Processors) Regulations, 2021. The exemption generally requires BOTH annual turnover/revenue below KSh 5 million AND fewer than 10 employees, and it does not apply to listed non-exempt activities/sectors. Confirm the current facts and activity classification directly against ODPC guidance; register if required. Do not state a registration number on the website unless one has actually been issued.
2. **Data retention:** Adopt and follow a written retention schedule for orders, customer records, payment references, GPS coordinates, support messages, logs and backups. The public notice describes the purposes and general retention approach; actual operational periods must match the schedule.
3. **International transfers and providers:** Confirm the data-processing terms and transfer safeguards for Paystack, Cloudflare, Render, database/backup provider, Resend, Cloudinary, Google, OpenStreetMap/Nominatim, WhatsApp/Meta and delivery partners. Keep copies of relevant provider terms/contracts and document the safeguards used for transfers outside Kenya.
4. **Refund practice:** Ensure the returns/refunds procedure used by customer support follows the Consumer Protection Act and the particular payment provider's refund process. Do not promise a fixed refund time unless it is operationally achievable and provider-supported.
5. **Seller details:** Verify that the displayed shop address is suitable as the business correspondence address and that the published phone/email are monitored. Add any applicable business-name registration particulars if you choose to publish them; do not describe the sole proprietorship as a limited company.
6. **Customer communications:** Ensure order confirmation and the relevant terms version are sent or made available in a form the customer can retain. The checkout records Terms and Privacy versions `2026-12-18` for new orders.
7. **Newsletter form:** The current storefront newsletter UI displays a subscription confirmation locally but does not submit the email to a mailing-list service. Do not treat that UI as a functioning subscription/consent record or send marketing based on it until a real opt-in and unsubscribe workflow is implemented.

## Source and legal review

This is a source-aligned operational update, not a legal opinion or a certification that all compliance obligations have been met. Have a Kenyan advocate or qualified data-protection professional review the final policies and the actual business practices before launch.

Useful official references:
- ODPC rights of data subjects: https://www.odpc.go.ke/rights-of-a-data-subject/index.html
- ODPC registration FAQ: https://odpc.go.ke/faqs/index.html
- Data Protection (Registration of Data Controllers and Data Processors) Regulations, 2021: https://odpc.go.ke/wp-content/uploads/2024/03/THE-DATA-PROTECTION-REGISTRATION-OF-DATA-CONTROLLERS-AND-DATA-PROCESSORS-REGULATIONS-2021.pdf
- Consumer Protection Act, 2012: https://parliament.go.ke/sites/default/files/2017-06/ConsumerProtectionActNo46of2012.pdf
