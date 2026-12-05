import { z } from 'zod';
import { formatZodError } from '@/lib/server/inventory/schemas';
import { STOCK_UNITS } from '@/lib/shared/inventoryConstants';
import { MAX_ORDER_QTY, MAX_RATE_RUPEES } from '@/lib/shared/purchaseMath';
import {
  DEMAND_STATUSES,
  MAX_UNITS_PER_ORDER_UNIT,
  PURCHASE_ORDER_STATUSES,
  PURCHASING_MAX_PAGE_LIMIT,
} from '@/lib/shared/purchasingConstants';
import { isValidGstin, isValidPan, isValidWebsite } from '@/lib/shared/partyIdentity';

export { formatZodError };

/**
 * Two shapes of the same fields:
 * - Create uses defaults, so a new party has empty strings, not undefined.
 * - Update has NO defaults. Zod applies a default when a key is missing, so
 *   a PATCH of only `name` would otherwise blank the GSTIN and the phone.
 */
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const text = (max) => z.string().trim().max(max);
const email = z
  .string()
  .trim()
  .max(120)
  .refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'Please provide a valid email address');

const contactShape = z.object({
  name: text(120),
  title: text(80),
  phone: text(20),
  email,
});

const addressShape = z.object({
  label: text(60),
  line: text(300),
  city: text(80),
  state: text(80),
  pincode: text(10),
});

/** A hand-picked starter list; bigger catalogs are added from the Products tab. */
const MAX_CATALOG_ON_CREATE = 100;

const partyFields = {
  name: text(160).min(1, 'Name is required'),
  legalName: text(200),
  gstin: text(20).refine(isValidGstin, 'GSTIN must be 15 characters in the GST format'),
  pan: text(10).refine(isValidPan, 'PAN must be 10 characters in the PAN format'),
  phone: text(20),
  email,
  website: text(200).refine(isValidWebsite, 'Enter a valid website address'),
  contacts: z.array(contactShape).max(20),
  addresses: z.array(addressShape).max(10),
  notes: text(2000),
  parentPartyId: objectId.nullable(),
  isActive: z.boolean(),
};

/** Create: every optional field gets its empty default. */
export const partyCreateSchema = z.object({
  name: partyFields.name,
  legalName: partyFields.legalName.optional().default(''),
  gstin: partyFields.gstin.optional().default(''),
  pan: partyFields.pan.optional().default(''),
  phone: partyFields.phone.optional().default(''),
  email: partyFields.email.optional().default(''),
  website: partyFields.website.optional().default(''),
  contacts: partyFields.contacts.optional().default([]),
  addresses: partyFields.addresses.optional().default([]),
  notes: partyFields.notes.optional().default(''),
  parentPartyId: partyFields.parentPartyId.optional().default(null),
  isActive: partyFields.isActive.optional().default(true),
  /** Items to link as the party's catalog at creation. Update has no such field. */
  catalogProductIds: z.array(objectId).max(MAX_CATALOG_ON_CREATE).optional().default([]),
});

/** Update: only the keys present in the body change. No defaults. */
export const partyUpdateSchema = z.object(partyFields).partial();

export const partyListSchema = z.object({
  q: text(80).optional().default(''),
  filter: z.enum(['all', 'suppliers']).optional().default('all'),
  status: z.enum(['active', 'inactive', 'all']).optional().default('active'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PURCHASING_MAX_PAGE_LIMIT)
    .optional()
    .default(25),
});

const productLinkFields = {
  productId: objectId,
  supplierItemCode: text(60),
  orderUnit: z.enum(STOCK_UNITS),
  unitsPerOrderUnit: z
    .number()
    .int()
    .min(1)
    .max(MAX_UNITS_PER_ORDER_UNIT),
  minOrderQty: z.number().int().min(0).max(10000000),
  leadTimeDays: z.number().int().min(0).max(365),
  isPreferred: z.boolean(),
};

export const partyProductCreateSchema = z.object({
  productId: productLinkFields.productId,
  supplierItemCode: productLinkFields.supplierItemCode.optional().default(''),
  orderUnit: productLinkFields.orderUnit.optional().default('Pcs'),
  unitsPerOrderUnit: productLinkFields.unitsPerOrderUnit.optional().default(1),
  minOrderQty: productLinkFields.minOrderQty.optional().default(0),
  leadTimeDays: productLinkFields.leadTimeDays.optional().default(0),
  isPreferred: productLinkFields.isPreferred.optional().default(false),
});

/** Update omits productId: a link is moved by deleting it and adding another. */
export const partyProductUpdateSchema = z
  .object({
    supplierItemCode: productLinkFields.supplierItemCode,
    orderUnit: productLinkFields.orderUnit,
    unitsPerOrderUnit: productLinkFields.unitsPerOrderUnit,
    minOrderQty: productLinkFields.minOrderQty,
    leadTimeDays: productLinkFields.leadTimeDays,
    isPreferred: productLinkFields.isPreferred,
  })
  .partial();

export const productSearchSchema = z.object({
  q: text(80).min(1, 'Search term is required'),
  limit: z.coerce.number().int().min(1).max(25).optional().default(15),
});

/**
 * A line the buyer typed. `rateRupees` is what they entered; the service stores
 * paise. `id` is present when the line already exists, so a save does not
 * drop receipt quantities by treating it as new.
 */
/**
 * Line payload. `deliveryDate` is legacy — the order's `expectedDeliveryDate`
 * is the promise. The service copies that onto every line so Deliveries and
 * reschedule keep working without a per-item Arrival column.
 */
const orderLineSchema = z.object({
  id: objectId.optional(),
  productId: objectId,
  orderUnit: z.enum(STOCK_UNITS),
  unitsPerOrderUnit: z.number().int().min(1).max(MAX_UNITS_PER_ORDER_UNIT),
  orderQty: z.number().int().min(1).max(MAX_ORDER_QTY),
  rateRupees: z.number().min(0).max(MAX_RATE_RUPEES),
  deliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

const expectedDeliveryDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected delivery is not a real calendar date')
  .nullable()
  .optional();

export const orderCreateSchema = z.object({
  partyId: objectId,
  branchId: objectId.nullable().optional().default(null),
  notes: text(2000).optional().default(''),
  isUrgent: z.boolean().optional().default(false),
  /** One promised day for the whole order. Synced onto every line. */
  expectedDeliveryDate: expectedDeliveryDate.default(null),
  lines: z.array(orderLineSchema).max(200).optional().default([]),
});

/** No defaults: a missing key means "leave it", not "clear it". */
export const orderUpdateSchema = z
  .object({
    partyId: objectId,
    branchId: objectId.nullable(),
    notes: text(2000),
    isUrgent: z.boolean(),
    expectedDeliveryDate,
    lines: z.array(orderLineSchema).max(200),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

export const orderListSchema = z.object({
  q: text(80).optional().default(''),
  status: z
    .string()
    .optional()
    .default('')
    .refine(
      (value) => !value || value === 'open' || value === 'overdue' || PURCHASE_ORDER_STATUSES.includes(value),
      'Unknown status'
    ),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(25),
});

/** Super Admin may change quantities while approving. Omitted lines stay as submitted. */
export const orderApproveSchema = z.object({
  lines: z
    .array(
      z.object({
        id: objectId,
        orderQty: z.number().int().min(1).max(MAX_ORDER_QTY),
      })
    )
    .max(200)
    .optional()
    .default([]),
});

export const orderSendBackSchema = z.object({
  comment: text(500).min(1, 'Say what needs to change'),
});

export const orderCancelSchema = z.object({
  reason: text(500).min(1, 'Say why this order is cancelled'),
});

const placementSchema = z.object({
  locationId: objectId,
  qty: z.number().int().min(1).max(MAX_ORDER_QTY),
});

/**
 * A receipt line may accept, reject, or both. Zero lines are dropped by the
 * service. No racks: receiving records what arrived, inventory places it.
 */
export const receiptLineSchema = z.object({
  lineId: objectId,
  acceptedQty: z.number().int().min(0).max(MAX_ORDER_QTY).optional().default(0),
  rejectedQty: z.number().int().min(0).max(MAX_ORDER_QTY).optional().default(0),
  rejectReason: text(300).optional().default(''),
});

export const receiptCreateSchema = z.object({
  clientRequestId: z.string().trim().min(8).max(80),
  notes: text(2000).optional().default(''),
  lines: z.array(receiptLineSchema).min(1).max(200),
});

export const receiptListSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(20),
});

/**
 * Goods leave either from receiving (not yet put on a rack, no rack needed)
 * or from a rack (the rack is required). The service checks which place
 * holds enough; this only checks the request is complete.
 */
export const returnCreateSchema = z
  .object({
    clientRequestId: z.string().trim().min(8).max(80),
    lineId: objectId,
    qty: z.number().int().min(1).max(MAX_ORDER_QTY),
    fromReceiving: z.boolean().optional().default(false),
    locationId: objectId.optional(),
    reason: text(300).min(1, 'Say why these goods are going back'),
    replacementExpected: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (!value.fromReceiving && !value.locationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Choose the rack the goods leave from',
        path: ['locationId'],
      });
    }
  });

export const putAwayCreateSchema = z.object({
  clientRequestId: z.string().trim().min(8).max(80),
  lineId: objectId,
  placements: z.array(placementSchema).min(1).max(30),
});

export const waitingListSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(50),
});

export const shortCloseSchema = z.object({
  qty: z.number().int().min(1).max(MAX_ORDER_QTY),
  reason: text(300).min(1, 'Say why this quantity is not coming'),
});

export const rescheduleSchema = z.object({
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Delivery date is not a real calendar date'),
  reason: text(300).optional().default(''),
});

export const deliveryListSchema = z.object({
  /** First day of the heatmap window. The service snaps it to a Monday. */
  from: z
    .string()
    .optional()
    .default('')
    .refine((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Invalid start date'),
  section: z.enum(['', 'all', 'overdue', 'today', 'upcoming', 'partial']).optional().default('all'),
  day: z
    .string()
    .optional()
    .default('')
    .refine((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Invalid day'),
  q: z.string().trim().max(60).optional().default(''),
  partyId: z.union([z.literal(''), objectId]).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(15),
});

export const notificationListSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(20),
});

export const demandListSchema = z.object({
  q: text(80).optional().default(''),
  status: z
    .string()
    .optional()
    .default('')
    .refine((value) => !value || DEMAND_STATUSES.includes(value), 'Unknown status'),
  brand: text(80).optional().default(''),
  departmentId: z
    .string()
    .optional()
    .default('')
    .refine((value) => !value || /^[a-f\d]{24}$/i.test(value), 'Invalid department'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(50),
});

export const demandCreateSchema = z
  .object({
    productId: objectId.nullable().optional().default(null),
    productTitle: text(200).optional().default(''),
    brand: text(80).optional().default(''),
    departmentName: text(80).optional().default(''),
    qty: z.number().int().min(1).max(MAX_ORDER_QTY),
    reason: text(500).min(1, 'Say why this is needed'),
  })
  .superRefine((value, ctx) => {
    if (!value.productId && !value.productTitle) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Name the item, or pick one from the catalog',
        path: ['productTitle'],
      });
    }
  });

export const demandContextSchema = z.object({
  productId: objectId,
});

export const demandReviewSchema = z.object({
  action: z.enum(['approve', 'hold', 'reject']),
  note: text(500).optional().default(''),
});

export const demandStartSchema = z.object({
  partyId: objectId,
  branchId: objectId.nullable().optional().default(null),
  lines: z
    .array(
      z.object({
        demandId: objectId,
        qty: z.number().int().min(1).max(MAX_ORDER_QTY),
      })
    )
    .min(1)
    .max(100),
});

export const reorderListSchema = z.object({
  q: text(80).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(PURCHASING_MAX_PAGE_LIMIT).optional().default(50),
});

export const reorderStartSchema = z.object({
  partyId: objectId,
  branchId: objectId.nullable().optional().default(null),
  lines: z
    .array(
      z.object({
        productId: objectId,
        qty: z.number().int().min(1).max(MAX_ORDER_QTY),
      })
    )
    .min(1)
    .max(100),
});

export { objectId };
