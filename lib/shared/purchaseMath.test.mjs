import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  businessToday,
  calendarMonthRange,
  demandStatus,
  describeOrderLine,
  earliestDeliveryDate,
  formatCalendarDate,
  heldOnRacksQty,
  waitingQty,
  isLineOpen,
  lineAmounts,
  netReceivedQty,
  orderQtyCoversReceipts,
  parseCalendarDate,
  ratePerStockUnitPaise,
  applyAcceptance,
  releaseAllAllocations,
  releaseReturn,
  releaseUnreceived,
  reorderPosition,
  returnNote,
  rollupLines,
  rupeesToPaise,
  statusFromReceipts,
  stillExpected,
  stockQtyFromOrder,
} from './purchaseMath.js';
import { purchaseOrderShareText, whatsAppPhone } from './purchaseShare.js';
import { PURCHASE_ORDER_STATUS, RECEIVABLE_ORDER_STATUSES } from './purchasingConstants.js';

test('rupees convert to paise without the 10.15 floating-point shortfall', () => {
  assert.equal(rupeesToPaise(10.15), 1015);
  assert.equal(rupeesToPaise(0), 0);
  assert.equal(rupeesToPaise(-1), null);
  assert.equal(rupeesToPaise(1_000_001), null);
});

test('order quantity converts to stock units and rejects fractions', () => {
  assert.equal(stockQtyFromOrder(10, 12), 120);
  assert.equal(stockQtyFromOrder(10, 1), 10);
  assert.equal(stockQtyFromOrder(1.5, 1), null);
  assert.equal(stockQtyFromOrder(0, 12), null);
});

test('per-piece rate rounds to the nearest paise and does not change the line amount', () => {
  assert.equal(ratePerStockUnitPaise(100, 3), 33);
  const amounts = lineAmounts({ orderQty: 1, ratePerOrderUnitPaise: 100, gstPercent: 0 });
  assert.equal(amounts.taxablePaise, 100);
});

test('GST rounds per line', () => {
  const amounts = lineAmounts({ orderQty: 1, ratePerOrderUnitPaise: 100, gstPercent: 18 });
  assert.deepEqual(amounts, { taxablePaise: 100, gstPaise: 18, totalPaise: 118 });
  const odd = lineAmounts({ orderQty: 1, ratePerOrderUnitPaise: 101, gstPercent: 18 });
  assert.equal(odd.gstPaise, 18);
});

test('still expected stays open for a replacement and closes on a short-close', () => {
  assert.equal(
    stillExpected({ orderedQty: 10, acceptedQty: 8, replacementQty: 0, shortClosedQty: 0 }),
    2
  );
  assert.equal(
    stillExpected({ orderedQty: 10, acceptedQty: 8, replacementQty: 2, shortClosedQty: 0 }),
    4
  );
  assert.equal(
    stillExpected({ orderedQty: 10, acceptedQty: 8, replacementQty: 0, shortClosedQty: 2 }),
    0
  );
});

test('an order cannot be cut below what was already received', () => {
  assert.equal(
    orderQtyCoversReceipts({ orderedQty: 5, acceptedQty: 8, replacementQty: 0, shortClosedQty: 0 }),
    false
  );
  assert.equal(
    orderQtyCoversReceipts({ orderedQty: 8, acceptedQty: 8, replacementQty: 0, shortClosedQty: 0 }),
    true
  );
});

test('receipts derive the order status and a replacement reopens it', () => {
  assert.equal(statusFromReceipts([{ orderedQty: 10, acceptedQty: 0 }]), 'placed');
  assert.equal(statusFromReceipts([{ orderedQty: 10, acceptedQty: 4 }]), 'partially_received');
  assert.equal(statusFromReceipts([{ orderedQty: 10, acceptedQty: 10 }]), 'closed');
  assert.equal(
    statusFromReceipts([{ orderedQty: 10, acceptedQty: 10, replacementQty: 2, shortClosedQty: 0 }]),
    'partially_received'
  );
});

test('rollup sums lines and the earliest open date ignores received lines', () => {
  const totals = rollupLines([
    { taxablePaise: 1000, gstPaise: 180, totalPaise: 1180, orderedQty: 10, acceptedQty: 4 },
    { taxablePaise: 500, gstPaise: 0, totalPaise: 500, orderedQty: 5, acceptedQty: 0 },
  ]);
  assert.equal(totals.totalPaise, 1680);
  assert.equal(totals.orderedStockQty, 15);
  assert.equal(totals.acceptedStockQty, 4);
  assert.equal(totals.returnedStockQty, 0);

  const early = new Date('2026-12-01T00:00:00.000Z');
  const later = new Date('2026-12-20T00:00:00.000Z');
  const picked = earliestDeliveryDate(
    [
      { isOpen: false, nextDeliveryDate: early },
      { isOpen: true, nextDeliveryDate: later },
    ],
    { onlyOpen: true }
  );
  assert.equal(picked.toISOString(), later.toISOString());
});

test('calendar dates reject impossible days and round-trip through UTC midnight', () => {
  assert.equal(parseCalendarDate('2026-02-31'), null);
  assert.equal(parseCalendarDate('2026-12-01').toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(formatCalendarDate('2026-12-01T00:00:00.000Z'), '2026-12-01');
  assert.equal(parseCalendarDate(''), null);
});

test('the conversion sentence uses the stock unit', () => {
  assert.equal(
    describeOrderLine({
      orderQty: 10,
      orderUnit: 'Carton',
      unitsPerOrderUnit: 12,
      stockUnit: 'Pcs',
      ratePerOrderUnitPaise: 120000,
    }),
    '10 Carton = 120 Pcs at ₹100.00/Pcs'
  );
});

test('WhatsApp text hides rates when asked and prefixes a 10-digit Indian mobile', () => {
  assert.equal(whatsAppPhone('98765 43210'), '919876543210');
  assert.equal(whatsAppPhone('+91 98765 43210'), '919876543210');
  const text = purchaseOrderShareText(
    {
      poNumber: 'PO-2026-0001',
      partyName: 'Kitchen Source',
      totalPaise: 120000,
      lines: [{ productTitle: 'Napkin holder', orderQty: 10, orderUnit: 'Carton', ratePerOrderUnitPaise: 12000 }],
    },
    { includeRates: false }
  );
  assert.equal(text.includes('₹'), false);
  assert.equal(text.includes('Napkin holder — 10 Carton'), true);
});

test('a requirement moves with coverage and receipts, and a full release returns it to approved', () => {
  assert.equal(demandStatus({ status: 'open', qty: 10, allocatedQty: 0, receivedQty: 0 }), 'open');
  assert.equal(demandStatus({ status: 'approved', qty: 10, allocatedQty: 4, receivedQty: 0 }), 'partly_ordered');
  assert.equal(demandStatus({ status: 'approved', qty: 10, allocatedQty: 10, receivedQty: 4 }), 'ordered');
  assert.equal(demandStatus({ status: 'ordered', qty: 10, allocatedQty: 10, receivedQty: 10 }), 'received');
  assert.equal(demandStatus({ status: 'ordered', qty: 10, allocatedQty: 0, receivedQty: 0 }), 'approved');
  assert.equal(demandStatus({ status: 'on_hold', qty: 10, allocatedQty: 0, receivedQty: 0 }), 'on_hold');
  assert.equal(demandStatus({ status: 'rejected', qty: 10, allocatedQty: 0, receivedQty: 0 }), 'rejected');
});

test('acceptance, short-close, and returns only touch the covered quantity', () => {
  const allocations = [
    { demandId: 'a', qty: 6, receivedQty: 0 },
    { demandId: 'b', qty: 4, receivedQty: 0 },
  ];
  const accepted = applyAcceptance(allocations, 8);
  assert.deepEqual(
    accepted.deltas.map((row) => row.received),
    [6, 2]
  );
  assert.equal(accepted.unapplied, 0);

  const closed = releaseUnreceived(accepted.allocations, 5);
  assert.equal(closed.allocations.find((row) => row.demandId === 'a').qty, 6);
  assert.equal(closed.allocations.find((row) => row.demandId === 'b').qty, 2);
  assert.equal(closed.deltas[0].released, 2);
  assert.equal(closed.unapplied, 3);

  const received = applyAcceptance(allocations, 6);
  const returned = releaseReturn(received.allocations, 4, { replacementExpected: false });
  assert.equal(returned.allocations[0].qty, 2);
  assert.equal(returned.allocations[0].receivedQty, 2);
  assert.equal(returned.deltas[0].released, 4);

  const replaced = releaseReturn(received.allocations, 4, { replacementExpected: true });
  assert.equal(replaced.allocations[0].qty, 6);
  assert.equal(replaced.allocations[0].receivedQty, 2);
  assert.equal(replaced.deltas[0].released, 0);

  const wiped = releaseAllAllocations(received.allocations);
  assert.equal(wiped.allocations.length, 0);
  assert.equal(wiped.deltas[0].released, 6);
});

test('reorder uses the saved quantity first, and to-reach-max when none is saved', () => {
  const saved = reorderPosition({ minStock: 10, maxStock: 40, reorderQty: 24, onHand: 4, onOrder: 2 });
  assert.equal(saved.belowMinimum, true);
  assert.equal(saved.savedReorderQty, 24);
  assert.equal(saved.toReachMax, 34);
  assert.equal(saved.suggestedQty, 24);

  const unsaved = reorderPosition({ minStock: 10, maxStock: 40, reorderQty: 0, onHand: 4, onOrder: 6 });
  assert.equal(unsaved.belowMinimum, false);
  assert.equal(unsaved.toReachMax, 30);

  const low = reorderPosition({ minStock: 10, maxStock: 40, reorderQty: 0, onHand: 3, onOrder: 2 });
  assert.equal(low.belowMinimum, true);
  assert.equal(low.suggestedQty, 35);
  assert.equal(low.shortfall, 5);

  const covered = reorderPosition({ minStock: 10, maxStock: 40, reorderQty: 12, onHand: 8, onOrder: 4 });
  assert.equal(covered.belowMinimum, false);
});

/**
 * The 3 ordered, 3 received, 2 returned case. Accepted stays at 3 because a
 * return never rewrites the receipt, so every screen has to read net received
 * and the replacement answer from the other quantities.
 */
test('a return keeps accepted gross, and the order reopens only when a replacement is owed', () => {
  const withReplacement = { orderedQty: 3, acceptedQty: 3, returnedQty: 2, replacementQty: 2, shortClosedQty: 0 };
  assert.equal(stillExpected(withReplacement), 2);
  assert.equal(statusFromReceipts([withReplacement]), 'partially_received');
  assert.equal(netReceivedQty(withReplacement), 1);

  const noReplacement = { orderedQty: 3, acceptedQty: 3, returnedQty: 2, replacementQty: 0, shortClosedQty: 0 };
  assert.equal(stillExpected(noReplacement), 0);
  assert.equal(statusFromReceipts([noReplacement]), 'closed');
  assert.equal(netReceivedQty(noReplacement), 1);

  // The supplier then says the replacement is not coming: short-close closes it.
  const shortClosed = { ...withReplacement, shortClosedQty: 2 };
  assert.equal(stillExpected(shortClosed), 0);
  assert.equal(statusFromReceipts([shortClosed]), 'closed');
  assert.equal(netReceivedQty(shortClosed), 1);

  // The replacement arrives: accepted counts it, net lands back on the ordered 3.
  const replaced = { ...withReplacement, acceptedQty: 5 };
  assert.equal(stillExpected(replaced), 0);
  assert.equal(netReceivedQty(replaced), 3);
});

test('return note says in plain words whether a replacement is owed', () => {
  assert.equal(returnNote({}), '');
  assert.equal(
    returnNote({ returnedQty: 2, replacementQty: 2, expectedQty: 2 }),
    '2 returned · replacement expected'
  );
  assert.equal(returnNote({ returnedQty: 2, replacementQty: 0, expectedQty: 0 }), '2 returned · no replacement');
  // Replacement already arrived or was short-closed: nothing is owed, so nothing is promised.
  assert.equal(returnNote({ returnedQty: 2, replacementQty: 2, expectedQty: 0 }), '2 returned');
  assert.equal(
    returnNote({ returnedQty: 2, replacementQty: 2, expectedQty: 0, shortClosedQty: 2 }),
    '2 returned · 2 short-closed'
  );
  assert.equal(
    returnNote({ returnedQty: 3, replacementQty: 1, expectedQty: 1 }),
    '3 returned · replacement expected for 1 · 2 without replacement'
  );
  assert.equal(returnNote({ shortClosedQty: 1 }), '1 short-closed');
});

test('rollup keeps accepted gross and sums returned for the order header', () => {
  const totals = rollupLines([
    { orderedQty: 3, acceptedQty: 3, returnedQty: 2 },
    { orderedQty: 5, acceptedQty: 5, returnedQty: 0 },
  ]);
  assert.equal(totals.acceptedStockQty, 8);
  assert.equal(totals.returnedStockQty, 2);
});

/**
 * A short-close on a placed order that has received nothing used to leave its
 * lines marked not open, which hid them from the delivery calendar and the
 * reorder "on order" figure until the first receipt.
 */
test('a line is open on a placed or partly received order that is still owed goods', () => {
  const owed = { orderedQty: 3, acceptedQty: 0, replacementQty: 0, shortClosedQty: 1 };
  assert.equal(isLineOpen(PURCHASE_ORDER_STATUS.PLACED, owed), true);
  assert.equal(isLineOpen(PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED, owed), true);
  assert.equal(isLineOpen(PURCHASE_ORDER_STATUS.APPROVED, owed), false);
  assert.equal(isLineOpen(PURCHASE_ORDER_STATUS.CANCELLED, owed), false);
  assert.equal(isLineOpen(PURCHASE_ORDER_STATUS.CLOSED, owed), false);
  assert.equal(
    isLineOpen(PURCHASE_ORDER_STATUS.PLACED, { orderedQty: 3, acceptedQty: 3, replacementQty: 0, shortClosedQty: 0 }),
    false
  );
});

/**
 * Receiving is allowed only on a placed order. An approved order has not gone
 * to the supplier yet, so a receipt against it would arrive before the order
 * exists. This test guards the Receive button, the Receive page, and the
 * server's RECEIPT_STATUSES from drifting apart again.
 */
test('only placed or partly received orders can take goods', () => {
  assert.deepEqual(RECEIVABLE_ORDER_STATUSES, [
    PURCHASE_ORDER_STATUS.PLACED,
    PURCHASE_ORDER_STATUS.PARTIALLY_RECEIVED,
  ]);
  assert.equal(RECEIVABLE_ORDER_STATUSES.includes(PURCHASE_ORDER_STATUS.APPROVED), false);
  assert.equal(RECEIVABLE_ORDER_STATUSES.includes(PURCHASE_ORDER_STATUS.SUBMITTED), false);
});

test('business today follows the India calendar, not UTC', () => {
  const lateUtc = new Date('2026-11-26T20:00:00.000Z');
  assert.equal(formatCalendarDate(businessToday(lateUtc)), '2026-11-27');
  const morningUtc = new Date('2026-11-26T02:00:00.000Z');
  assert.equal(formatCalendarDate(businessToday(morningUtc)), '2026-11-26');
  const range = calendarMonthRange('2026-11');
  assert.equal(formatCalendarDate(range.start), '2026-11-01');
  assert.equal(formatCalendarDate(range.end), '2026-12-01');
  assert.equal(calendarMonthRange('2026-13'), null);
});

test('a line received before the split has nothing waiting and counts as already on racks', () => {
  // takenQty is absent on old lines. Reading it as 0 would list 3 received
  // pieces as waiting and stock them a second time.
  const legacy = { acceptedQty: 3, returnedQty: 1 };
  assert.equal(waitingQty(legacy), 0);
  assert.equal(heldOnRacksQty(legacy), 2);
});

test('goods wait until put away, and a partial put-away leaves the rest waiting', () => {
  const received = { acceptedQty: 10, returnedQty: 0, takenQty: 0 };
  assert.equal(waitingQty(received), 10);
  assert.equal(heldOnRacksQty(received), 0);

  const partly = { ...received, takenQty: 6 };
  assert.equal(waitingQty(partly), 4);
  assert.equal(heldOnRacksQty(partly), 6);
});

test('a return from receiving shrinks waiting, a return from a rack shrinks racks', () => {
  // 10 accepted, 6 put away, 4 waiting.
  const fromReceiving = { acceptedQty: 10, returnedQty: 2, takenQty: 6 };
  assert.equal(waitingQty(fromReceiving), 2);
  assert.equal(heldOnRacksQty(fromReceiving), 6);

  // Returning 2 from a rack moves returned up and taken down; waiting is unchanged.
  const fromRack = { acceptedQty: 10, returnedQty: 2, takenQty: 4 };
  assert.equal(waitingQty(fromRack), 4);
  assert.equal(heldOnRacksQty(fromRack), 4);
});

test('everything put away leaves nothing waiting, and waiting never goes negative', () => {
  assert.equal(waitingQty({ acceptedQty: 5, returnedQty: 0, takenQty: 5 }), 0);
  assert.equal(waitingQty({ acceptedQty: 5, returnedQty: 3, takenQty: 5 }), 0);
});
