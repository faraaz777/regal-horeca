# Purchasing and Parties

Status: in progress on branch `purchasing`. Built so far: parties, purchase orders, receiving, the Deliveries page, the notification inbox, purchase requests, the reorder list, and the purchasing overview.

## Purpose

A purchase user finds an item, sees who it was bought from and at what rate, picks a party, and drafts an order. Super Admin approves it. Receiving records what arrives; it does not add stock. Inventory puts the goods on racks, and that put-away is the only thing that adds bought stock to inventory. Every change names the person who made it.

## Roles and permissions

Roles added: `purchase`, `receiving` (`lib/shared/roles.js`). No other role was changed.

| Permission | Who has it |
| --- | --- |
| `purchasing:parties:read` | purchase, receiving, Super Admin. Receiving uses it for supplier name on deliveries; Parties nav stays Purchase-only (`parties:write`). |
| `purchasing:parties:write` | purchase, Super Admin |
| `purchasing:orders:read` | purchase, receiving, Super Admin |
| `purchasing:orders:write` | purchase, Super Admin. Draft / edit / place. Overview and Reorder nav use this so Receiving does not see buying lists. |
| `purchasing:orders:approve` | Super Admin only (through `*`) |
| `purchasing:receipts:write` | purchase, receiving, Super Admin. Receive, short-close. |
| `purchasing:deliveries:manage` | purchase, Super Admin. Move a promised delivery date. Receiving does not have it. |
| `purchasing:returns:write` | purchase, Super Admin. Sending goods back. Receiving does not have it. |
| `inventory:receiving:write` | inventory manager, Super Admin. Put received purchase goods on racks. Sees the waiting list, no rates. |
| `purchasing:rates:read` | purchase, Super Admin. Receiving does not see rates. |
| `purchasing:demands:read` / `:review` | purchase, Super Admin |
| `purchasing:demands:create` | purchase, sales, inventory manager, Super Admin. Receiving does not raise requests. |

Receiving is dock-only (`RECEIVING_ROLE_PERMS` in `lib/shared/permissions.js`): `products:read`, `purchasing:parties:read`, `purchasing:orders:read`, `purchasing:receipts:write`. Sidebar for that role is Deliveries + Orders. Purchase keeps the full buying pack plus returns and reschedule.

Server enforces every permission on each request (`requireAuth`). The client hides controls with `usePurchasingAccess` only as a convenience.

## Records

| Record | Collection | Notes |
| --- | --- | --- |
| Party | `parties` | Business. No supplier or customer flag. `lastOrderedAt` is set when an order is approved. |
| Party item link | `partyproducts` | "This party deals in this item" — manual add, or auto-created when a PO is placed. Terms (unit, pack, min, lead, preferred). Rates stay on order lines. One row per pair. |
| Purchase order | `purchaseorders` | Placed only after Super Admin approval. Party and branch are copied onto the header. |
| Purchase order line | `purchaseorderlines` | Order unit plus stock-unit quantities. `orderedAt` is set on approval and cleared if approval is withdrawn. Price history reads this, not a rate book. |
| Goods receipt | `goodsreceipts` | One delivery. Never edited. `clientRequestId` stops a double post. |
| Put-away | `purchaseputaways` | Inventory putting waiting goods on racks (`PUT-YYYY-NNNN`). Never edited. `clientRequestId` stops a double post. This is where stock is added once receipts hold goods. |
| Purchase return | `purchasereturns` | Quantity sent back, the rack it left, and whether a replacement is still expected. |
| Purchase request | `purchasedemands` | A quantity someone asked to buy. Not an order. `allocatedQty` is what order lines currently cover. |
| Counter | `counters` | Atomic document numbers, one row per prefix and year. |
| Audit | `auditlogs` | The only history of what changed. |
| Notification | `notifications` | Inbox only. One row per person. Expires after 90 days. Not a second audit log. The Notifications page no longer reads it; it shows live tasks instead. |

Planned and not built yet: the end-to-end check in the plan (request through close, with stock, calendar, and history agreeing).

## Rules

- A party is a business. It becomes a supplier only through an approved purchase order. The Suppliers filter reads `lastOrderedAt`; a draft never sets it.
- GSTIN is normalized (spaces removed, uppercase) and must be unique when present. Empty GSTIN is allowed for unregistered suppliers and does not clash.
- The party form fills PAN and state from a complete GSTIN (both are part of the number) and city and state from a pincode (server-side India Post lookup, because the CSP only allows same-origin calls). Neither overwrites typed values, and a failed lookup leaves the fields for manual entry. Browser autofill is off on these fields so the user's own details are not saved as a supplier's.
- Website is optional; a missing `https://` is added on save.
- A parent product cannot be linked to a party. Stock lives on its variants, so a link to a parent would never match a receipt.
- At most one party is preferred per item. Clearing the old mark and setting the new one run in one transaction.
- The party's Products tab is a catalog: terms only, no rate stored on the link. "Last rate" and "Last ordered" are read from the newest placed order line for that party and item (`listPartyCatalog`), so they cannot drift from the order they came from. The rate is in the unit that line was ordered in. Items never ordered from the party show a dash. The date shows for anyone who can read parties; the rate needs `purchasing:rates:read`.
- The party's Price history tab is per item (`PartyPriceHistory`): pick a tracked item (placed lines grouped by product), see current / previous delta / range / latest PO, a stock-unit rate graph, and the observation table. It is not a flat dump of every line across all products. Purchases stays the PO register.
- Placing a PO adds each line item to that party's catalog if it is missing (`ensurePartyCatalogFromPlacedLines`). Unit and pack come from the line; min, lead time, and preferred stay empty/false. Existing hand-tuned rows are not overwritten. Drafts and approval do not add catalog rows; receive does not either. Past placed lines can be backfilled with `scripts/backfillPartyCatalogFromOrders.mjs`.
- The new-party dialog has an optional Catalog section: pick existing products by name and picture, up to 100. They are linked in the same request, using each product's stock unit and a pack of 1 (terms are edited later on the Products tab). Items are validated before the party number is taken, and one that is deleted or a parent fails the create. If the link insert itself fails, the party is kept and the screen says how many items were saved. Editing a party does not show the catalog; the Products tab owns it.
- A party can be permanently deleted (`DELETE /api/admin/parties/[id]`, permission `purchasing:parties:delete`, held by Super Admin through the wildcard only) when nothing refers to it. Any purchase order, goods receipt, purchase return, linked customer, or child party blocks it with a 409, because those keep the party id as the record of who was paid. Such a party is deactivated instead. The party's catalog links are deleted with it, and the audit entry (`party.delete`) keeps its details.
- Removing a party item link does not change purchase history. Orders keep the party and product they were placed with.
- Document numbers come from `Counter` with one atomic increment. A number is never reused, even when the surrounding write fails and rolls back.
- Approval is the budget decision and does not place the order. Super Admin can change line quantities while approving; `submittedOrderQty` keeps what the buyer asked. Placing records who told the supplier (`placedBy`) and is when the rate becomes price history and the quantity counts as on order. Orders approved before this step existed are treated as already placed.
- The orders page is a register. All and Overdue show every order. Other status tabs show the signed-in buyer's own orders. Super Admin sees every order in every tab, with the creator's name, and approves from Notifications, not from the order.
- Changing the party, branch, unit, quantity, or rate on an approved or placed order sends it back to awaiting approval, and only before the first receipt. A date, a note, or the urgent flag does not.
- Expected delivery is one date on the purchase order, not per product. The form edits `expectedDeliveryDate`; the service copies it onto every line's `nextDeliveryDate` so Deliveries, overdue, and reschedule keep working. After a partial receipt, what is still due stays open until received, rescheduled, or short-closed.
- Cancelling the only placed order clears `lastOrderedAt`, so the party leaves the Suppliers filter.
- Urgent orders still wait for approval. They sort first in the awaiting-approval list on the Notifications page.
- The Deliveries page (`components/admin/purchasing/deliveries/`) lists every placed order that still expects goods, one row per order, until it is received or short-closed. A missing date still shows, marked "No date", and is not counted as overdue. A date before today stays overdue after a partial receipt until that date is moved or the rest arrives. Partly received is any still-open order that has accepted goods, including when one line is finished and another is not. The calendar and the Overdue, Today, and Upcoming tabs only include lines that have a date. It uses a dark operations skin (`deliveries.css`) with four headline tiles (Overdue, Due today, Next 7 days, Waiting for a rack), a weekly delivery cadence strip (click a day to filter), tabs with counts (All, Overdue, Today, Upcoming, Partly received), search and supplier filters, and a side panel with the items, timeline and actions. Receive needs `purchasing:receipts:write`. Reschedule needs `purchasing:deliveries:manage`, which Receiving lacks. The Waiting for a rack tile links to Add to inventory for roles with `inventory:receiving:write`. Due today and below-minimum are not tasks. The Notifications page is Super Admin only and is a live to-do list, not a stored inbox: orders waiting for approval, deliveries past their promised date (one row per order), and an item with two or more requests not yet ordered. `taskService.js` reads these from current orders, lines and requests, so a task disappears the moment it is done, and the sidebar badge shows the same live total. Nothing is written as a notification row for these any more, and the daily delivery job only counts. History stays on each order's "Who did what" timeline. Requests are not merged. The reorder list shows the outstanding requested quantity beside stock, and lists a requested item even when it is not below minimum.
- The purchasing home is six counts: awaiting approval, open orders (placed or partly received), overdue deliveries, deliveries due today, requests still open, and items below minimum. Each opens the list with that filter. There is no chart.
- An item is on the reorder list when on hand plus on order is under its minimum. The minimum and the reorder quantity come from the existing inventory rule. "Start order" uses the saved reorder quantity, or the amount needed to reach the maximum when none is saved. Ordering under a supplier's minimum warns and does not block.
- Receiving and stock are two steps. A receipt records only the numbers (accepted, rejected). It asks for no rack and adds no stock. Accepted goods wait in receiving and become stock when inventory puts them on a rack (`putAwayService.js`, "Waiting for a rack" on the Add to inventory page, `inventory:receiving:write`). Receipts made before the split posted stock directly; those lines have `takenQty` equal to accepted minus returned, so they never wait.
- Reorder "on order" is the still-expected quantity on open lines plus goods waiting for a rack, on any order status. "On hand" is stock on racks only. A closed order's goods stay on order until they are on a rack. The request context shown before a second request uses the same figure.
- Each line carries `takenQty` (on racks because of the line) and `waitingQty` (accepted - returned - taken, stored so the waiting list is an index read). A line with no `takenQty` was received before the split and counts as already stocked, so it never appears on the waiting list. `scripts/backfillReceivingSplit.mjs` writes the values explicitly. Put-away claims the line with a conditional update on `waitingQty`, in the same transaction as the stock and the put-away record, so two people cannot stock the same goods.
- A return takes goods from receiving (no rack, no stock change) or from a rack (stock goes down, `takenQty` goes down). It cannot exceed what that place holds.
- Put-away posts stock with a delta on the matching stock row. `recomputeStockProjection` is unchanged and is the repair tool (`scripts/reconcileStockProjection.mjs`).
- Accepted quantity cannot exceed what the line still expects. Rejected pieces are recorded and do not reduce that expectation, and they do not enter stock.
- A return with a replacement makes that quantity expected again, so a closed order can reopen. A return without a replacement only removes stock.
- `acceptedQty` on a line and `acceptedStockQty` on the order are gross: everything ever accepted. A return never reduces them, because the receipt stays what it was and the cancel and edit guards read them. Screens show net received (accepted minus returned) through `netReceivedQty` and the order header's `returnedStockQty`. After 3 received and 2 returned, the line shows 1 received. If a replacement is owed the order is Partly received and the line says "replacement expected". If not, the order stays Closed and the line says "no replacement". Orders that had returns before `returnedStockQty` existed were corrected by `scripts/backfillReceivingSplit.mjs`.
- A line is open (`isLineOpen`) when the order is placed or partly received and the line is still owed goods. This is the same list of statuses that can take a receipt (`RECEIVABLE_ORDER_STATUSES`). Approved is not receivable.
- Only purchase and Super Admin can post a return or reschedule a delivery date. Receiving can receive and short-close only.
- Short-close is "this quantity is not coming". Cancel, before anything is received, withdraws the order so it leaves price history. Short-close does not.
- The purchase rate is not copied onto the stock ledger. The movements screen does not check `purchasing:rates:read`.
- A request is not an order. Purchase approves, holds, or rejects it. Putting an open request on a draft approves it and covers only the quantity chosen. The rest stays on the request.
- Sales and inventory see only requests they raised. They cannot start an order.
- The same item requested again is not merged. The earlier requesters and purchase users are told.
- Cancelling an order before receipt, removing or shrinking a line, short-closing, or returning goods without a replacement puts that quantity back on the request. A return that expects a replacement keeps the cover.
- A request for an item that is not in the catalog can be reviewed. It cannot be placed on an order until the item exists.
- Department and brand are copied from the product when the request is raised. The requester's role is stored, because users have no department.

## Units

- Purchasing lines may be entered in an order unit (carton, dozen, box, ...). `unitsPerOrderUnit` converts to the item's stock unit.
- Receiving, stock, and every progress figure are counted in the stock unit.
- Rates are shown per entered order unit and, for comparison, per stock unit.

## Money and rates

- Money is stored in paise.
- Rates are shown only to roles with `purchasing:rates:read`. The server omits them; the client does not hide them alone.

## Files

- Shared rules: `lib/shared/partyIdentity.js`, `lib/shared/purchaseMath.js` (+ tests), `lib/shared/purchaseShare.js`, `lib/shared/purchasingConstants.js`
- Models: `lib/models/Party.js`, `lib/models/PartyProduct.js`, `lib/models/PurchaseOrder.js`, `lib/models/PurchaseOrderLine.js`, `lib/models/PurchaseDemand.js`, `lib/models/GoodsReceipt.js`, `lib/models/PurchaseReturn.js`, `lib/models/PurchasePutAway.js`, `lib/models/Counter.js`
- Server: `lib/server/purchasing/` (`partyService.js`, `purchaseOrderService.js`, `receivingService.js`, `putAwayService.js`, `demandService.js`, `demandAllocation.js`, `reorderService.js`, `overviewService.js`, `taskService.js`, `deliveryService.js`, `purchaseHistoryService.js`, `productSearch.js`, `documentNumber.js`, `schemas.js`, `presenters.js`, `errors.js`), `lib/server/notifications/notificationService.js`, `lib/server/http/apiResponse.js`
- APIs: `app/api/admin/parties/**`, `app/api/admin/purchasing/overview`, `app/api/admin/purchasing/orders/**`, `app/api/admin/purchasing/demands/**`, `app/api/admin/purchasing/reorder/**`, `app/api/admin/purchasing/deliveries`, `app/api/admin/purchasing/jobs/delivery-reminders`, `app/api/admin/notifications/**`, `app/api/admin/purchasing/items/**`, `app/api/admin/purchasing/products/search`
- Screens: `app/admin/parties/**`, `app/admin/purchasing/**`, `app/admin/notifications`, `components/admin/purchasing/**`

## API response shape

New purchasing and party routes return `{ success, data, meta }` (`apiOk` / `apiError`). Errors include `error` so the existing client helper shows them. Older admin routes keep their shapes.

## Removed in this build

- `Vendor` model and `Product.vendorId`. Checked with `scripts/reportVendorUsage.mjs` before removal: zero vendor rows and zero products linked.

## Not in this build

Supplier invoices and payments, GST accounting, freight and discounts on orders, supplier bill attachments, emailing a PO, several delivery dates per line, branch-restricted access, a pack smaller than the stock unit, showroom transfers, customer sales documents, supplier performance reports.

## Left to do: supplier quotations

Not started. Today a rate exists only on an approved order line, so a party's catalog shows a rate only after a first order. A quotation would let a quoted rate show before any order.

Intended shape, so the work is not redone from scratch:

- A separate record (item, party, rate in the supplier's order unit, quoted date, valid-until date, optional note or attachment). It is never written into `PartyProduct` and never into order lines.
- The party Products tab shows the latest valid quote next to "Last ordered" and "Last rate", labelled as a quote, so a quote is never mistaken for a rate actually paid.
- Order lines keep their own rate. A quote may prefill the rate in the editor, but the approved line stays the only price history.
- Rates stay behind `purchasing:rates:read`, and every create or edit is audited like other party changes.
- Decide first whether quotes are received often enough to be worth recording; if they arrive only in chat, the last order rate may be enough.
