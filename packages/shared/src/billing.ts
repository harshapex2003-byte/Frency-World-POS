import { calcPercentOfCents, clampCents } from './currency.js';
import type {
  BillCalculationInput,
  BillCalculationResult,
  CalculatedLineItem,
  CartLineInput,
  PaymentEntryInput,
  PaymentStatus,
} from './types.js';

export function calculateLineItem(line: CartLineInput): CalculatedLineItem {
  const safeQty = Math.max(0, Math.round(line.qty * 1000) / 1000);
  const safeUnitPrice = Math.max(0, Math.round(line.unitPriceCents));
  const safeCostPrice = Math.max(0, Math.round(line.costPriceCents));

  const originalLineTotalCents = Math.round(safeQty * safeUnitPrice);
  const totalCost = Math.round(safeQty * safeCostPrice);

  let rawDiscountCents = 0;
  if (line.discountType === 'PERCENT') {
    rawDiscountCents = calcPercentOfCents(originalLineTotalCents, line.discountValue);
  } else {
    rawDiscountCents = Math.round(line.discountValue);
  }

  const discountAmountCents = clampCents(rawDiscountCents, 0, originalLineTotalCents);
  const finalLineTotalCents = Math.max(0, originalLineTotalCents - discountAmountCents);
  const discountPercentEffective =
    originalLineTotalCents > 0
      ? Math.round((discountAmountCents / originalLineTotalCents) * 10000) / 100
      : 0;

  return {
    ...line,
    qty: safeQty,
    unitPriceCents: safeUnitPrice,
    costPriceCents: safeCostPrice,
    originalLineTotalCents,
    discountAmountCents,
    discountPercentEffective,
    finalLineTotalCents,
    lineProfitCents: finalLineTotalCents - totalCost,
  };
}

export function calculateBillTotals(input: BillCalculationInput): BillCalculationResult {
  const calculatedLines = input.lines.map(calculateLineItem);

  let subtotalCents = 0;
  let itemDiscountsTotalCents = 0;
  let totalCostCents = 0;

  for (const line of calculatedLines) {
    subtotalCents += line.originalLineTotalCents;
    itemDiscountsTotalCents += line.discountAmountCents;
    totalCostCents += Math.round(line.qty * line.costPriceCents);
  }

  const afterItemDiscountCents = Math.max(0, subtotalCents - itemDiscountsTotalCents);

  let rawBillDiscount = 0;
  if (input.billDiscountType === 'PERCENT') {
    rawBillDiscount = calcPercentOfCents(afterItemDiscountCents, input.billDiscountValue);
  } else {
    rawBillDiscount = Math.round(input.billDiscountValue);
  }

  const billDiscountCents = clampCents(rawBillDiscount, 0, afterItemDiscountCents);
  const totalDiscountCents = itemDiscountsTotalCents + billDiscountCents;
  const netBeforeTaxCents = Math.max(0, afterItemDiscountCents - billDiscountCents);

  const taxAmountCents =
    input.taxEnabled && input.taxRatePercent && input.taxRatePercent > 0
      ? calcPercentOfCents(netBeforeTaxCents, input.taxRatePercent)
      : 0;

  const grandTotalCents = netBeforeTaxCents + taxAmountCents;
  const grossProfitCents = netBeforeTaxCents - totalCostCents;

  return {
    lines: calculatedLines,
    subtotalCents,
    itemDiscountsTotalCents,
    afterItemDiscountCents,
    billDiscountCents,
    totalDiscountCents,
    totalSavingsCents: totalDiscountCents,
    taxAmountCents,
    grandTotalCents,
    totalCostCents,
    grossProfitCents,
  };
}

export function derivePaymentStatus(grandTotalCents: number, paidAmountCents: number): PaymentStatus {
  if (paidAmountCents <= 0 && grandTotalCents > 0) return 'UNPAID';
  if (paidAmountCents >= grandTotalCents) return 'PAID';
  return 'PARTIALLY_PAID';
}

export function settleSalePayments(
  grandTotalCents: number,
  payments: PaymentEntryInput[],
  cashReceivedCents: number,
  allowCredit: boolean
): {
  valid: boolean;
  error?: string;
  paidAmountCents: number;
  outstandingCents: number;
  changeGivenCents: number;
  paymentStatus: PaymentStatus;
} {
  if (grandTotalCents < 0) {
    return {
      valid: false,
      error: 'Grand total cannot be negative',
      paidAmountCents: 0,
      outstandingCents: 0,
      changeGivenCents: 0,
      paymentStatus: 'UNPAID',
    };
  }

  let nonCreditPaidCents = 0;
  let cashTenderedInPayments = 0;

  for (const p of payments) {
    if (p.amountCents < 0) {
      return {
        valid: false,
        error: 'Payment amount cannot be negative',
        paidAmountCents: 0,
        outstandingCents: grandTotalCents,
        changeGivenCents: 0,
        paymentStatus: 'UNPAID',
      };
    }
    if (p.method !== 'CREDIT') {
      nonCreditPaidCents += Math.round(p.amountCents);
    }
    if (p.method === 'CASH') {
      cashTenderedInPayments += Math.round(p.amountCents);
    }
  }

  const paidAmountCents = Math.min(grandTotalCents, nonCreditPaidCents);
  const outstandingCents = Math.max(0, grandTotalCents - paidAmountCents);

  if (outstandingCents > 0 && !allowCredit) {
    return {
      valid: false,
      error: 'Insufficient payment; credit sales are disabled',
      paidAmountCents,
      outstandingCents,
      changeGivenCents: 0,
      paymentStatus: derivePaymentStatus(grandTotalCents, paidAmountCents),
    };
  }

  const effectiveCashReceived = Math.max(cashReceivedCents, cashTenderedInPayments);
  const nonCashPaid = nonCreditPaidCents - cashTenderedInPayments;
  const cashAppliedToBill = Math.max(0, Math.min(cashTenderedInPayments, grandTotalCents - nonCashPaid));
  const changeGivenCents =
    cashTenderedInPayments > 0 ? Math.max(0, effectiveCashReceived - cashAppliedToBill) : 0;

  return {
    valid: true,
    paidAmountCents,
    outstandingCents,
    changeGivenCents,
    paymentStatus: derivePaymentStatus(grandTotalCents, paidAmountCents),
  };
}
