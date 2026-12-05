import { z } from 'zod';

export const SetupWizardSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/),
  password: z.string().min(8).max(128),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4-6 digits'),
  businessName: z.string().trim().min(2).max(120),
  address: z.string().trim().max(240),
  phone: z.string().trim().min(5).max(30),
  whatsapp: z.string().trim().max(30),
  counterNumber: z.string().trim().min(1).max(20).default('Counter 1'),
});

export const LoginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
});

export const ProductUpsertSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(180),
  nameSi: z.string().trim().max(180).default(''),
  sku: z.string().trim().min(1).max(64),
  barcode: z.string().trim().max(64).default(''),
  categoryId: z.string().nullable().default(null),
  brandId: z.string().nullable().default(null),
  supplierId: z.string().nullable().default(null),
  purchasePriceCents: z.number().int().min(0),
  retailPriceCents: z.number().int().min(0),
  wholesalePriceCents: z.number().int().min(0).nullable().default(null),
  stockQty: z.number().min(0),
  minStockLevel: z.number().min(0).default(5),
  unitOfMeasure: z.string().trim().min(1).max(20).default('pcs'),
  size: z.string().trim().max(40).default(''),
  colour: z.string().trim().max(40).default(''),
  variantGroup: z.string().trim().max(80).default(''),
  imageDataUrl: z.string().nullable().default(null),
  thumbnailDataUrl: z.string().nullable().optional(),
  thumbnailHash: z.string().nullable().optional(),
  thumbnailUrl: z.string().nullable().optional(),
  isFrequentlySold: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const CartLineSchema = z.object({
  lineId: z.string().min(1),
  itemType: z.enum(['PRODUCT', 'SERVICE']),
  productId: z.string().nullable(),
  serviceId: z.string().nullable(),
  sku: z.string(),
  barcode: z.string(),
  name: z.string().min(1),
  nameSi: z.string().default(''),
  qty: z.number().positive(),
  unitPriceCents: z.number().int().min(0),
  costPriceCents: z.number().int().min(0),
  discountType: z.enum(['PERCENT', 'FIXED']),
  discountValue: z.number().min(0),
  discountReason: z.string().max(200).optional(),
});

export const SaleCommitSchema = z.object({
  id: z.string().optional(),
  counterNumber: z.string().min(1).max(30),
  shiftId: z.string().nullable(),
  customerId: z.string().nullable(),
  customerNameSnapshot: z.string().nullable(),
  customerPhoneSnapshot: z.string().nullable(),
  customerAddressSnapshot: z.string().nullable(),
  lines: z.array(CartLineSchema).min(1),
  billDiscountType: z.enum(['PERCENT', 'FIXED']),
  billDiscountValue: z.number().min(0),
  billDiscountReason: z.string().max(200).optional(),
  discountApprovedByUserId: z.string().nullable().optional(),
  paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'CREDIT', 'SPLIT']),
  payments: z.array(
    z.object({
      method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'CREDIT']),
      amountCents: z.number().int().min(0),
      reference: z.string().max(100).optional(),
    })
  ),
  cashReceivedCents: z.number().int().min(0),
  generateInvoice: z.boolean().default(false),
  dueDate: z.string().nullable().optional(),
  creditApprovedByUserId: z.string().nullable().optional(),
  notes: z.string().max(400).optional(),
  language: z.enum(['en', 'si']).optional(),
});
