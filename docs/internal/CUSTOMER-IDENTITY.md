# Customer identity

Status: decided, partly implemented (`Customer.partyId` added; no code writes it yet).

## Two different things

| Concept | Model | Meaning |
| --- | --- | --- |
| Person | `Customer` (`lib/models/Customer.js`) | An individual the sales team talks to: name, phone, email. Created only with a real phone or email. |
| Business | `Party` (`lib/models/Party.js`) | A company or trader: GSTIN, legal name, contacts, addresses. Used for purchasing now and for company-level sales later. |

A person is not a company and a company is not a person. Enquiries, sales buckets, and inventory requests keep pointing at `Customer` exactly as before.

## The link

- `Customer.partyId` is optional and sparse. Most customers have none.
- Enquiry and sales code does not read or write it. It exists so a later company view can list the people at a business without copying names into `Party`.
- A `Party` does not store its customers. The list is read from `Customer.partyId` when needed.

## Rules

- Do not duplicate a person's name or phone into `Party` contacts as a source of truth. A `Party` contact is a person the purchase team talks to at a supplier; it is a separate record even if the same person also buys.
- Do not create a `Customer` row for a supplier contact.
- Sales documents will reference `Party` for company billing and `Customer` for the person who asked. Neither replaces the other.

## Why keep them separate

Enquiries are person-level and high volume. Purchasing is company-level and needs GSTIN, legal name, and approval history. Merging them would force GST fields onto every walk-in enquiry and person fields onto every supplier, and the enquiry flow was not to be touched in this build.

## Related

- Party model and rules: [docs/internal/PURCHASING.md](docs/internal/PURCHASING.md)
- Party identity helpers: `lib/shared/partyIdentity.js`
