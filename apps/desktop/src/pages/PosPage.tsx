import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateBillTotals,
  formatLkr,
  requiresDiscountApproval,
  t,
  toCents,
  type CartLineInput,
  type Category,
  type Customer,
  type DiscountType,
  type PaymentEntryInput,
  type PaymentMethod,
  type Product,
  type SaleRecord,
  type ServiceItem,
} from '@frency/shared';
import {
  AlertTriangle,
  Banknote,
  Barcode,
  CreditCard,
  FileText,
  PauseCircle,
  Percent,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InvoicePreviewModal, Modal, PrintPreviewModal } from '../components/UiPrimitives';

interface DraftState {
  lines: CartLineInput[];
  customerId: string | null;
  billDiscountType: DiscountType;
  billDiscountValue: number;
  billDiscountReason: string;
}

export const PosPage: React.FC = () => {
  const { session, settings, language, syncRevision, notify, refreshSync } = useApp();
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [activeShift, setActiveShift] = useState<Record<string, unknown> | null>(null);

  const [catalogTab, setCatalogTab] = useState<'PRODUCTS' | 'SERVICES'>('PRODUCTS');
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [lines, setLines] = useState<CartLineInput[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [billDiscountType, setBillDiscountType] = useState<DiscountType>('PERCENT');
  const [billDiscountValue, setBillDiscountValue] = useState(0);
  const [billDiscountReason, setBillDiscountReason] = useState('');
  const [approvedByUserId, setApprovedByUserId] = useState<string | null>(null);
  const [creditApprovedByUserId, setCreditApprovedByUserId] = useState<string | null>(null);

  // Payment State (supports Cash, Full Credit, Cash + Credit / Mixed, Card, Bank)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashReceivedStr, setCashReceivedStr] = useState('');
  const [splitCardStr, setSplitCardStr] = useState('');
  const [splitBankStr, setSplitBankStr] = useState('');
  const [dueDateStr, setDueDateStr] = useState('');
  const [generateInvoice, setGenerateInvoice] = useState(false);
  const [completing, setCompleting] = useState(false);

  // Print Failure & Retry State
  const [failedPrintSale, setFailedPrintSale] = useState<{ sale: SaleRecord; error: string } | null>(null);

  // Modals
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [quickCustForm, setQuickCustForm] = useState({ name: '', phone: '', address: '', creditLimit: '25000' });
  const [showQuickCustAdd, setShowQuickCustAdd] = useState(false);

  // Quick item: something sold once that is not in the inventory
  const [quickItemOpen, setQuickItemOpen] = useState(false);
  const [quickItem, setQuickItem] = useState({ name: '', price: '', qty: '1', cost: '', barcode: '' });

  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [holdListOpen, setHoldListOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<Array<{ id: string; holdNumber: string; customerName: string | null; payload: DraftState; createdAt: string }>>([]);
  const [approvalModalOpen, setApprovalModalOpen] = useState<'DISCOUNT' | 'CREDIT' | null>(null);
  const [approverPin, setApproverPin] = useState('');
  const [lastCompletedSale, setLastCompletedSale] = useState<SaleRecord | null>(null);
  const [thermalPreviewOpen, setThermalPreviewOpen] = useState(false);
  const [invoicePreviewOpen, setInvoicePreviewOpen] = useState(false);

  const token = session?.token ?? '';
  const counterNumber = settings?.counterNumber || 'Counter 1';

  const loadCatalogAndDraft = useCallback(async () => {
    if (!token) return;
    const [prods, srvs, cats, custs, shift, draft] = await Promise.all([
      window.frencyApi.inventory.listProducts(token),
      window.frencyApi.inventory.listServices(token),
      window.frencyApi.inventory.listCategories(token, false),
      window.frencyApi.ops.listCustomers(token),
      window.frencyApi.ops.getActiveShift(token),
      window.frencyApi.pos.loadDraft(token, counterNumber) as Promise<DraftState | null>,
    ]);
    setProducts(prods);
    setServices(srvs);
    setCategories(cats.filter((c) => c.isActive && !c.isArchived));
    setCustomers(custs);
    setActiveShift(shift);
    if (draft && Array.isArray(draft.lines) && draft.lines.length > 0) {
      setLines(draft.lines);
      setBillDiscountType(draft.billDiscountType || 'PERCENT');
      setBillDiscountValue(draft.billDiscountValue || 0);
      setBillDiscountReason(draft.billDiscountReason || '');
      if (draft.customerId) {
        const match = custs.find((c) => c.id === draft.customerId) ?? null;
        setSelectedCustomer(match);
      }
      notify('info', 'Recovered previous unfinished bill draft.');
    }
  }, [token, counterNumber, notify]);

  useEffect(() => {
    void loadCatalogAndDraft();
  }, [loadCatalogAndDraft]);

  // Refresh catalog prices, categories, stock & credit limits live on inbound bidirectional sync without touching active bill lines
  useEffect(() => {
    if (!token || syncRevision === 0) return;
    void Promise.all([
      window.frencyApi.inventory.listProducts(token),
      window.frencyApi.inventory.listServices(token),
      window.frencyApi.inventory.listCategories(token, false),
      window.frencyApi.ops.listCustomers(token),
    ]).then(([prods, srvs, cats, custs]) => {
      setProducts(prods);
      setServices(srvs);
      setCategories(cats.filter((c) => c.isActive && !c.isArchived));
      setCustomers(custs);
    }).catch(() => undefined);
  }, [token, syncRevision]);

  // Guard software auto-update restarts while active billing/payment is underway
  useEffect(() => {
    if (!token) return;
    void window.frencyApi.updates.setActiveOperationBusy(token, lines.length > 0 || completing);
    return () => {
      void window.frencyApi.updates.setActiveOperationBusy(token, false);
    };
  }, [token, lines.length, completing]);

  useEffect(() => {
    if (!token) return;
    const payload: DraftState = {
      lines,
      customerId: selectedCustomer?.id ?? null,
      billDiscountType,
      billDiscountValue,
      billDiscountReason,
    };
    const timer = setTimeout(() => {
      void window.frencyApi.pos.saveDraft(token, counterNumber, payload);
    }, 250);
    return () => clearTimeout(timer);
  }, [token, counterNumber, lines, selectedCustomer, billDiscountType, billDiscountValue, billDiscountReason]);

  const calc = useMemo(
    () =>
      calculateBillTotals({
        lines,
        billDiscountType,
        billDiscountValue,
        taxEnabled: settings?.taxEnabled,
        taxRatePercent: settings?.taxRatePercent,
      }),
    [lines, billDiscountType, billDiscountValue, settings?.taxEnabled, settings?.taxRatePercent]
  );

  const effectiveDiscPct = calc.subtotalCents > 0 ? (calc.totalDiscountCents / calc.subtotalCents) * 100 : 0;
  const needsDiscountApproval =
    Boolean(session && settings) &&
    requiresDiscountApproval(session!.user.role, effectiveDiscPct, settings!.cashierMaxDiscountPercent) &&
    !approvedByUserId;

  // Mixed / Credit calculation preview
  const splitPaidCents =
    (cashReceivedStr ? toCents(cashReceivedStr) : 0) +
    (splitCardStr ? toCents(splitCardStr) : 0) +
    (splitBankStr ? toCents(splitBankStr) : 0);

  const remainingCreditPreviewCents =
    paymentMethod === 'CREDIT'
      ? calc.grandTotalCents
      : paymentMethod === 'SPLIT'
      ? Math.max(0, calc.grandTotalCents - splitPaidCents)
      : 0;

  const cashReceivedCents = cashReceivedStr ? toCents(cashReceivedStr) : calc.grandTotalCents;
  const cashChangeCents =
    paymentMethod === 'CASH'
      ? Math.max(0, cashReceivedCents - calc.grandTotalCents)
      : paymentMethod === 'SPLIT'
      ? Math.max(0, splitPaidCents - calc.grandTotalCents)
      : 0;

  const addProductToCart = useCallback(
    (p: Product) => {
      if (p.stockQty <= 0) notify('warning', `${p.name} is out of stock (0 available).`);
      setLines((prev) => {
        const idx = prev.findIndex((l) => l.itemType === 'PRODUCT' && l.productId === p.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
          return next;
        }
        return [
          ...prev,
          {
            lineId: `${Date.now()}-${Math.random()}`,
            itemType: 'PRODUCT',
            productId: p.id,
            serviceId: null,
            sku: p.sku,
            barcode: p.barcode,
            name: p.name,
            nameSi: p.nameSi,
            qty: 1,
            unitPriceCents: p.retailPriceCents,
            costPriceCents: p.purchasePriceCents,
            discountType: 'FIXED',
            discountValue: 0,
          },
        ];
      });
    },
    [notify]
  );

  const addServiceToCart = useCallback((s: ServiceItem) => {
    setLines((prev) => [
      ...prev,
      {
        lineId: `${Date.now()}-${Math.random()}`,
        itemType: 'SERVICE',
        productId: null,
        serviceId: s.id,
        sku: s.code,
        barcode: '',
        name: s.name,
        nameSi: s.nameSi,
        qty: 1,
        unitPriceCents: s.defaultPriceCents,
        costPriceCents: s.costEstimateCents,
        discountType: 'FIXED',
        discountValue: 0,
      },
    ]);
  }, []);

  const openQuickItem = useCallback((typed = '') => {
    const text = typed.trim();
    const isBarcode = /^\d{6,}$/.test(text);
    setQuickItem({ name: isBarcode ? '' : text, price: '', qty: '1', cost: '', barcode: isBarcode ? text : '' });
    setQuickItemOpen(true);
  }, []);

  const addQuickItem = (e: React.FormEvent) => {
    e.preventDefault();
    const name = quickItem.name.trim();
    const unitPriceCents = toCents(quickItem.price || '0');
    const costPriceCents = toCents(quickItem.cost || '0');
    const qty = Number(quickItem.qty);
    if (!name || !(unitPriceCents > 0) || !(qty > 0) || costPriceCents < 0) {
      notify('warning', language === 'si' ? 'නම, මිල සහ ප්‍රමාණය නිවැරදිව දෙන්න.' : 'Enter a name, a price and a quantity.');
      return;
    }
    // No productId: the sale is recorded without touching the inventory
    setLines((prev) => [
      ...prev,
      {
        lineId: `${Date.now()}-${Math.random()}`,
        itemType: 'PRODUCT',
        productId: null,
        serviceId: null,
        sku: 'QUICK',
        barcode: quickItem.barcode,
        name,
        nameSi: '',
        qty,
        unitPriceCents,
        costPriceCents,
        discountType: 'FIXED',
        discountValue: 0,
      },
    ]);
    setQuickItemOpen(false);
    setSearchTerm('');
    setTimeout(() => barcodeInputRef.current?.focus(), 0);
  };

  const handleBarcodeOrSearchEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || !searchTerm.trim()) return;
    e.preventDefault();
    const query = searchTerm.trim();
    const exact = await window.frencyApi.inventory.findByBarcode(token, query);
    if (exact) {
      addProductToCart(exact);
      setSearchTerm('');
      return;
    }
    const filtered = products.filter(
      (p) => p.name.toLowerCase().includes(query.toLowerCase()) || p.sku.toLowerCase() === query.toLowerCase()
    );
    if (filtered.length === 1) {
      addProductToCart(filtered[0]!);
      setSearchTerm('');
    } else {
      notify('warning', `No exact barcode match found for "${query}".`);
    }
  };

  const clearBill = useCallback(() => {
    setLines([]);
    setSelectedCustomer(null);
    setBillDiscountValue(0);
    setBillDiscountReason('');
    setApprovedByUserId(null);
    setCreditApprovedByUserId(null);
    setCashReceivedStr('');
    setSplitCardStr('');
    setSplitBankStr('');
    setDueDateStr('');
    setGenerateInvoice(false);
    setPaymentMethod('CASH');
    barcodeInputRef.current?.focus();
  }, []);

  const handleHoldBill = useCallback(async () => {
    if (lines.length === 0) return;
    const holdNum = await window.frencyApi.pos.holdBill(
      token,
      selectedCustomer?.id ?? null,
      selectedCustomer?.name ?? null,
      {
        lines,
        customerId: selectedCustomer?.id ?? null,
        billDiscountType,
        billDiscountValue,
        billDiscountReason,
      }
    );
    clearBill();
    notify('success', `Bill held as ${holdNum}`);
  }, [token, lines, selectedCustomer, billDiscountType, billDiscountValue, billDiscountReason, clearBill, notify]);

  const openHoldModal = useCallback(async () => {
    const list = await window.frencyApi.pos.listHeldBills(token);
    setHeldBills(list as typeof heldBills);
    setHoldListOpen(true);
  }, [token]);

  const attemptDirectThermalPrint = useCallback(
    async (sale: SaleRecord) => {
      const printRes = await window.frencyApi.hardware.printThermal(token, sale.id, {
        paperSize: settings?.defaultPaperSize || '80mm',
        language,
      });
      if (!printRes.success) {
        const errText = printRes.error || 'Printer connection failed.';
        setFailedPrintSale({ sale, error: errText });
        notify('warning', 'Sale saved successfully. Receipt printing failed. Retry printing.');
      } else {
        setFailedPrintSale(null);
        notify('success', `Receipt printed for ${sale.billNumber}`);
      }
    },
    [token, settings?.defaultPaperSize, language, notify]
  );

  const handleCompleteSale = useCallback(
    async (opts: { printThermal?: boolean; openInvoice?: boolean } = {}) => {
      if (completing) return;
      if (lines.length === 0) {
        notify('warning', 'Add at least one item to complete the sale.');
        return;
      }
      if (needsDiscountApproval) {
        setApprovalModalOpen('DISCOUNT');
        return;
      }
      if (remainingCreditPreviewCents > 0 && !selectedCustomer) {
        notify('warning', 'Select or register a customer for credit or Cash + Credit sales.');
        setCustomerModalOpen(true);
        return;
      }
      if (
        remainingCreditPreviewCents > 0 &&
        selectedCustomer &&
        selectedCustomer.creditLimitCents > 0 &&
        selectedCustomer.outstandingBalanceCents + remainingCreditPreviewCents > selectedCustomer.creditLimitCents &&
        session?.user.role === 'CASHIER' &&
        !creditApprovedByUserId
      ) {
        setApprovalModalOpen('CREDIT');
        return;
      }

      const effectiveCash = cashReceivedStr ? toCents(cashReceivedStr) : calc.grandTotalCents;
      let payments: PaymentEntryInput[] = [];
      if (paymentMethod === 'CASH') {
        payments = [{ method: 'CASH', amountCents: effectiveCash }];
      } else if (paymentMethod === 'CARD') {
        payments = [{ method: 'CARD', amountCents: calc.grandTotalCents }];
      } else if (paymentMethod === 'BANK_TRANSFER') {
        payments = [{ method: 'BANK_TRANSFER', amountCents: calc.grandTotalCents }];
      } else if (paymentMethod === 'CREDIT') {
        payments = [{ method: 'CREDIT', amountCents: calc.grandTotalCents }];
      } else {
        const cashSplitC = toCents(cashReceivedStr || '0');
        const cardC = toCents(splitCardStr || '0');
        const bankC = toCents(splitBankStr || '0');
        if (cashSplitC > 0) payments.push({ method: 'CASH', amountCents: cashSplitC });
        if (cardC > 0) payments.push({ method: 'CARD', amountCents: cardC });
        if (bankC > 0) payments.push({ method: 'BANK_TRANSFER', amountCents: bankC });
        if (remainingCreditPreviewCents > 0) {
          payments.push({ method: 'CREDIT', amountCents: remainingCreditPreviewCents });
        }
      }

      setCompleting(true);
      try {
        const saved = await window.frencyApi.pos.commitSale(token, {
          counterNumber,
          shiftId: activeShift ? String(activeShift.id) : null,
          customerId: selectedCustomer?.id ?? null,
          customerNameSnapshot: selectedCustomer?.name ?? null,
          customerPhoneSnapshot: selectedCustomer?.phone ?? null,
          customerAddressSnapshot: selectedCustomer?.address ?? null,
          lines,
          billDiscountType,
          billDiscountValue,
          billDiscountReason,
          discountApprovedByUserId: approvedByUserId,
          creditApprovedByUserId,
          dueDate: dueDateStr || null,
          paymentMethod,
          payments,
          cashReceivedCents:
            paymentMethod === 'CASH'
              ? effectiveCash
              : paymentMethod === 'SPLIT'
              ? toCents(cashReceivedStr || '0')
              : 0,
          generateInvoice: generateInvoice || Boolean(opts.openInvoice),
          language,
        });

        setLastCompletedSale(saved);
        clearBill();
        await loadCatalogAndDraft();
        void refreshSync();
        notify('success', `Sale ${saved.billNumber} saved (${formatLkr(saved.grandTotalCents)})`);

        if (opts.printThermal || settings?.autoPrintReceipt) {
          await attemptDirectThermalPrint(saved);
        }
        if (opts.openInvoice) {
          setInvoicePreviewOpen(true);
        }
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to save sale.');
      } finally {
        setCompleting(false);
      }
    },
    [
      completing,
      lines,
      needsDiscountApproval,
      remainingCreditPreviewCents,
      selectedCustomer,
      session?.user.role,
      creditApprovedByUserId,
      cashReceivedStr,
      calc.grandTotalCents,
      paymentMethod,
      splitCardStr,
      splitBankStr,
      token,
      counterNumber,
      activeShift,
      billDiscountType,
      billDiscountValue,
      billDiscountReason,
      approvedByUserId,
      dueDateStr,
      generateInvoice,
      language,
      clearBill,
      loadCatalogAndDraft,
      refreshSync,
      notify,
      settings?.autoPrintReceipt,
      attemptDirectThermalPrint,
    ]
  );

  // Keyboard shortcuts F2-F10, ESC
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
      } else if (e.key === 'F3') {
        e.preventDefault();
        setCustomerModalOpen(true);
      } else if (e.key === 'F4') {
        e.preventDefault();
        setEditingLineId(null);
        setDiscountModalOpen(true);
      } else if (e.key === 'F5') {
        e.preventDefault();
        void handleHoldBill();
      } else if (e.key === 'F6') {
        e.preventDefault();
        void openHoldModal();
      } else if (e.key === 'F7') {
        e.preventDefault();
        openQuickItem();
      } else if (e.key === 'F8') {
        e.preventDefault();
        void handleCompleteSale();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (lines.length > 0) void handleCompleteSale({ printThermal: true });
        else if (lastCompletedSale) setThermalPreviewOpen(true);
      } else if (e.key === 'F10') {
        e.preventDefault();
        clearBill();
      } else if (e.key === 'Escape') {
        setCustomerModalOpen(false);
        setDiscountModalOpen(false);
        setHoldListOpen(false);
        setApprovalModalOpen(null);
        setQuickItemOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleHoldBill, openHoldModal, openQuickItem, handleCompleteSale, clearBill, lines.length, lastCompletedSale]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat === 'FREQ' && !p.isFrequentlySold) return false;
      if (selectedCat !== 'ALL' && selectedCat !== 'FREQ') {
        const subIds = categories.filter((c) => c.parentId === selectedCat).map((c) => c.id);
        if (p.categoryId !== selectedCat && !subIds.includes(p.categoryId || '')) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.nameSi.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, categories, selectedCat, searchTerm]);

  return (
    <div className="h-full flex flex-col gap-3">
      {/* Printer Failure Retry Banner */}
      {failedPrintSale && (
        <div className="rounded-xl bg-red-50 border border-red-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#DC2626] font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Sale <strong>{failedPrintSale.sale.billNumber}</strong> saved successfully. Receipt printing failed ({failedPrintSale.error}). Retry printing.
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void attemptDirectThermalPrint(failedPrintSale.sale)}
              className="rounded-lg bg-[#DC2626] px-3 py-1.5 font-bold text-white"
            >
              Retry Print
            </button>
            <button
              type="button"
              onClick={() => {
                setLastCompletedSale(failedPrintSale.sale);
                setThermalPreviewOpen(true);
              }}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-bold text-[#DC2626]"
            >
              Preview
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0">
        {/* LEFT: Barcode & Product/Service Selector */}
        <div className="flex-1 flex flex-col min-w-0 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[240px]">
              <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-[#DB2777]" />
              <input
                ref={barcodeInputRef}
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => void handleBarcodeOrSearchEnter(e)}
                placeholder={t(language, 'searchPlaceholder')}
                className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm font-medium"
              />
            </div>
            <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setCatalogTab('PRODUCTS')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold ${catalogTab === 'PRODUCTS' ? 'bg-[#172554] text-white' : 'text-slate-600'}`}
              >
                Products ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogTab('SERVICES')}
                className={`px-3 py-1.5 rounded-md text-xs font-bold ${catalogTab === 'SERVICES' ? 'bg-[#DB2777] text-white' : 'text-slate-600'}`}
              >
                Printing &amp; Services ({services.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => openQuickItem(filteredProducts.length === 0 ? searchTerm : '')}
              className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> {language === 'si' ? 'ක්ෂණික අයිතමය (F7)' : 'Quick Item (F7)'}
            </button>
          </div>

          {catalogTab === 'PRODUCTS' && (
            <div className="px-3 py-2 border-b border-slate-100 flex gap-1.5 overflow-x-auto">
              {[
                { id: 'ALL', name: 'All Items', color: '#172554' },
                { id: 'FREQ', name: 'Frequently Sold', color: '#DB2777' },
                ...categories.map((c) => ({
                  id: c.id,
                  name: language === 'si' && c.nameSi ? c.nameSi : c.name,
                  color: c.color,
                })),
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCat(c.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                    selectedCat === c.id ? 'bg-[#172554] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                  {c.name}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3">
            {catalogTab === 'PRODUCTS' ? (
              filteredProducts.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 py-12">
                  <Search className="h-10 w-10 mb-2" />
                  <p className="text-sm font-medium">No products found.</p>
                  {searchTerm.trim() && (
                    <button type="button" onClick={() => openQuickItem(searchTerm)} className="mt-3 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white">
                      {language === 'si' ? 'ක්ෂණික අයිතමයක් ලෙස බිලට දාන්න' : 'Sell it as a quick item'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToCart(p)}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#DB2777] hover:shadow-md transition-all"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[10px] font-bold text-slate-400">{p.sku}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              p.stockQty <= 0
                                ? 'bg-red-100 text-[#DC2626]'
                                : p.stockQty <= p.minStockLevel
                                ? 'bg-amber-100 text-[#D97706]'
                                : 'bg-emerald-100 text-[#16A34A]'
                            }`}
                          >
                            {p.stockQty} {p.unitOfMeasure}
                          </span>
                        </div>
                        <div className="mt-1.5 text-sm font-bold text-slate-900 line-clamp-2">
                          {language === 'si' && p.nameSi ? p.nameSi : p.name}
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-sm font-extrabold text-[#172554] tabular-nums">
                          {formatLkr(p.retailPriceCents)}
                        </span>
                        <Plus className="h-4 w-4 text-[#DB2777]" />
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {services.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => addServiceToCart(s)}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left hover:border-[#DB2777] hover:shadow-md"
                  >
                    <div>
                      <span className="text-[10px] font-bold uppercase text-[#DB2777]">{s.category} · {s.pricingUnit}</span>
                      <div className="mt-1 text-sm font-bold text-slate-900">
                        {language === 'si' && s.nameSi ? s.nameSi : s.name}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-sm font-extrabold text-[#172554] tabular-nums">
                        {formatLkr(s.defaultPriceCents)}
                      </span>
                      <Plus className="h-4 w-4 text-[#DB2777]" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Current Bill & Payment Terminal */}
        <div className="w-full lg:w-[450px] xl:w-[490px] shrink-0 flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCustomerModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#172554]"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#DB2777]" />
              {selectedCustomer
                ? `${selectedCustomer.name}${selectedCustomer.outstandingBalanceCents > 0 ? ` (Due ${formatLkr(selectedCustomer.outstandingBalanceCents)})` : ''}`
                : `${t(language, 'walkInCustomer')} (F3)`}
            </button>

            <div className="flex gap-1.5">
              <button type="button" onClick={() => void handleHoldBill()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                <PauseCircle className="h-3.5 w-3.5" /> Hold
              </button>
              <button type="button" onClick={() => void openHoldModal()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold">
                <PlayCircle className="h-3.5 w-3.5" /> Resume
              </button>
              <button type="button" onClick={clearBill} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-semibold text-[#DC2626]">
                <RefreshCw className="h-3.5 w-3.5" /> New
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {lines.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-slate-400 text-sm px-4 text-center">
                <p className="font-semibold">Bill is empty</p>
                <p className="text-xs mt-1">Scan a barcode or tap an item to start billing.</p>
                {lastCompletedSale && (
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setThermalPreviewOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#172554]"
                    >
                      <Printer className="h-3.5 w-3.5" /> Last Bill ({lastCompletedSale.billNumber})
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoicePreviewOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#DB2777]"
                    >
                      <FileText className="h-3.5 w-3.5" /> A4 Invoice
                    </button>
                  </div>
                )}
              </div>
            ) : (
              calc.lines.map((line) => (
                <div key={line.lineId} className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {language === 'si' && line.nameSi ? line.nameSi : line.name}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2">
                      <span>{formatLkr(line.unitPriceCents)}</span>
                      {line.discountAmountCents > 0 && <span className="text-[#DB2777] font-semibold">-{formatLkr(line.discountAmountCents)}</span>}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLineId(line.lineId);
                          setDiscountModalOpen(true);
                        }}
                        className="text-[11px] font-semibold text-[#172554] underline"
                      >
                        Disc
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) =>
                          prev.map((l) => (l.lineId === line.lineId ? { ...l, qty: Math.max(0, l.qty - 1) } : l)).filter((l) => l.qty > 0)
                        )
                      }
                      className="h-8 w-8 rounded-lg border border-slate-300 font-bold"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      value={line.qty}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, qty: val } : l)));
                      }}
                      className="w-14 h-8 rounded-lg border border-slate-300 text-center text-sm font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, qty: l.qty + 1 } : l)))
                      }
                      className="h-8 w-8 rounded-lg border border-slate-300 font-bold"
                    >
                      +
                    </button>
                  </div>
                  <div className="w-24 text-right">
                    <div className="text-sm font-extrabold text-[#172554] tabular-nums">{formatLkr(line.finalLineTotalCents, false)}</div>
                    <button type="button" onClick={() => setLines((prev) => prev.filter((l) => l.lineId !== line.lineId))} className="text-slate-400 hover:text-[#DC2626]">
                      <Trash2 className="h-3.5 w-3.5 inline" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Summary & Payment */}
          <div className="border-t border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>{t(language, 'subtotal')}</span>
                <span className="font-semibold tabular-nums">{formatLkr(calc.subtotalCents)}</span>
              </div>
              {calc.totalDiscountCents > 0 && (
                <div className="flex justify-between text-[#DB2777] font-semibold">
                  <span>{t(language, 'totalDiscount')} ({effectiveDiscPct.toFixed(1)}%)</span>
                  <span className="tabular-nums">-{formatLkr(calc.totalDiscountCents)}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1 border-t border-slate-200">
                <span className="text-base font-extrabold text-[#172554]">{t(language, 'grandTotal')}</span>
                <span className="text-2xl font-black text-[#172554] tabular-nums">{formatLkr(calc.grandTotalCents)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingLineId(null);
                  setDiscountModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#172554]"
              >
                <Percent className="h-3.5 w-3.5 text-[#DB2777]" /> Bill Discount (F4)
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={generateInvoice} onChange={(e) => setGenerateInvoice(e.target.checked)} />
                Include A4 Invoice
              </label>
            </div>

            <div className="grid grid-cols-5 gap-1">
              {(
                [
                  { id: 'CASH', label: 'Cash' },
                  { id: 'CARD', label: 'Card' },
                  { id: 'BANK_TRANSFER', label: 'Bank' },
                  { id: 'CREDIT', label: 'Credit', disabled: !settings?.enableCreditSales },
                  { id: 'SPLIT', label: 'Cash+Credit', disabled: !settings?.enableSplitPayments },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={'disabled' in m && m.disabled}
                  onClick={() => setPaymentMethod(m.id)}
                  className={`rounded-lg py-2 text-[11px] font-bold border ${
                    paymentMethod === m.id ? 'bg-[#172554] text-white border-[#172554]' : 'bg-white text-slate-700 border-slate-300 disabled:opacity-40'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {paymentMethod === 'CASH' && (
              <div className="grid grid-cols-2 gap-2 items-center bg-white rounded-lg p-2.5 border border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500">{t(language, 'cashReceived')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashReceivedStr}
                    onChange={(e) => setCashReceivedStr(e.target.value)}
                    placeholder={(calc.grandTotalCents / 100).toFixed(2)}
                    className="w-full rounded border border-slate-300 px-2 py-1 text-sm font-bold tabular-nums mt-0.5"
                  />
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-semibold text-slate-500">{t(language, 'balanceChange')}</div>
                  <div className="text-lg font-extrabold text-[#16A34A] tabular-nums">{formatLkr(cashChangeCents)}</div>
                </div>
              </div>
            )}

            {(paymentMethod === 'SPLIT' || paymentMethod === 'CREDIT') && (
              <div className="bg-white rounded-lg p-2.5 border border-slate-200 text-xs space-y-2">
                {paymentMethod === 'SPLIT' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="font-semibold text-slate-500">Cash Paid</label>
                      <input type="number" min="0" value={cashReceivedStr} onChange={(e) => setCashReceivedStr(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold" />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-500">Card Paid</label>
                      <input type="number" min="0" value={splitCardStr} onChange={(e) => setSplitCardStr(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold" />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-500">Bank Paid</label>
                      <input type="number" min="0" value={splitBankStr} onChange={(e) => setSplitBankStr(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold" />
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                  <div>
                    <span className="font-semibold text-slate-600">Credit Balance: </span>
                    <span className="font-extrabold text-[#DC2626] tabular-nums">{formatLkr(remainingCreditPreviewCents)}</span>
                  </div>
                  {remainingCreditPreviewCents > 0 && (
                    <input
                      type="date"
                      value={dueDateStr}
                      onChange={(e) => setDueDateStr(e.target.value)}
                      title="Credit Due Date"
                      className="rounded border border-slate-300 px-2 py-0.5 text-[11px]"
                    />
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={completing || lines.length === 0}
                onClick={() => void handleCompleteSale()}
                className="flex items-center justify-center gap-1 rounded-xl bg-[#16A34A] py-3 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-45"
              >
                {paymentMethod === 'CARD' ? <CreditCard className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}
                Complete Sale (F8)
              </button>
              <button
                type="button"
                disabled={completing || lines.length === 0}
                onClick={() => void handleCompleteSale({ printThermal: true })}
                className="flex items-center justify-center gap-1 rounded-xl bg-[#DB2777] py-3 text-xs font-extrabold text-white hover:bg-[#be185d] disabled:opacity-45"
              >
                <Printer className="h-4 w-4" />
                Complete &amp; Print (F9)
              </button>
              <button
                type="button"
                disabled={completing || lines.length === 0}
                onClick={() => void handleCompleteSale({ openInvoice: true })}
                className="flex items-center justify-center gap-1 rounded-xl bg-[#172554] py-3 text-xs font-extrabold text-white hover:bg-[#1e3a8a] disabled:opacity-45"
              >
                <FileText className="h-4 w-4" />
                A4 Invoice
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Picker & Quick Registration Modal */}
      <Modal open={customerModalOpen} title="Select or Quick-Register Customer (F3)" onClose={() => setCustomerModalOpen(false)}>
        <div className="space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <button
              type="button"
              onClick={() => {
                setSelectedCustomer(null);
                setCustomerModalOpen(false);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
            >
              Walk-in Customer
            </button>
            <button
              type="button"
              onClick={() => setShowQuickCustAdd((v) => !v)}
              className="rounded-lg bg-[#DB2777] px-3 py-1.5 font-bold text-white"
            >
              {showQuickCustAdd ? 'Cancel New Customer' : '+ Quick Register Customer'}
            </button>
          </div>

          {showQuickCustAdd && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const created = await window.frencyApi.ops.upsertCustomer(token, {
                  name: quickCustForm.name,
                  phone: quickCustForm.phone,
                  address: quickCustForm.address,
                  email: '',
                  creditLimitCents: toCents(quickCustForm.creditLimit || '0'),
                  creditPeriodDays: 30,
                  outstandingBalanceCents: 0,
                  notes: 'POS Quick Registration',
                  isActive: true,
                });
                setCustomers((prev) => [created, ...prev]);
                setSelectedCustomer(created);
                setShowQuickCustAdd(false);
                setCustomerModalOpen(false);
                setQuickCustForm({ name: '', phone: '', address: '', creditLimit: '25000' });
                notify('success', `Customer ${created.name} registered & selected.`);
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2"
            >
              <input required placeholder="Customer Name*" value={quickCustForm.name} onChange={(e) => setQuickCustForm({ ...quickCustForm, name: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Phone Number*" value={quickCustForm.phone} onChange={(e) => setQuickCustForm({ ...quickCustForm, phone: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5" />
                <input type="number" placeholder="Credit Limit LKR" value={quickCustForm.creditLimit} onChange={(e) => setQuickCustForm({ ...quickCustForm, creditLimit: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5" />
              </div>
              <input placeholder="Address" value={quickCustForm.address} onChange={(e) => setQuickCustForm({ ...quickCustForm, address: e.target.value })} className="w-full rounded border border-slate-300 px-2.5 py-1.5" />
              <button type="submit" className="w-full rounded-lg bg-[#16A34A] py-2 font-bold text-white">Save &amp; Select Customer</button>
            </form>
          )}

          <div className="max-h-60 overflow-y-auto space-y-1.5">
            {customers.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSelectedCustomer(c);
                  setCustomerModalOpen(false);
                }}
                className="w-full text-left rounded-lg border border-slate-200 p-2.5 hover:bg-slate-50 flex justify-between items-center"
              >
                <div>
                  <div className="font-bold text-sm text-slate-900">{c.name}</div>
                  <div className="text-[11px] text-slate-500">{c.phone} · Limit: {c.creditLimitCents > 0 ? formatLkr(c.creditLimitCents) : 'Unlimited'}</div>
                </div>
                {c.outstandingBalanceCents > 0 && (
                  <span className="text-xs font-bold text-[#DC2626]">Due: {formatLkr(c.outstandingBalanceCents)}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </Modal>

      {/* Quick Item Modal */}
      <Modal open={quickItemOpen} title={language === 'si' ? 'ක්ෂණික අයිතමය (F7)' : 'Quick Item (F7)'} onClose={() => setQuickItemOpen(false)}>
        <form onSubmit={addQuickItem} className="space-y-3 text-sm">
          <p className="text-xs text-slate-500">
            {language === 'si' ? 'මේ බිලට විතරයි. Stock එකට හෝ product list එකට එකතු වෙන්නේ නැහැ.' : 'For this bill only. It is not added to your products or stock.'}
          </p>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">{language === 'si' ? 'අයිතමයේ නම' : 'Item name'}</span>
            <input autoFocus required maxLength={120} value={quickItem.name} onChange={(e) => setQuickItem({ ...quickItem, name: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-medium" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">{language === 'si' ? 'විකුණන මිල (LKR)' : 'Selling price (LKR)'}</span>
              <input required type="number" min="0.01" max="10000000" step="0.01" value={quickItem.price} onChange={(e) => setQuickItem({ ...quickItem, price: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-bold tabular-nums" />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">{language === 'si' ? 'ප්‍රමාණය' : 'Quantity'}</span>
              <input required type="number" min="0.001" max="100000" step="any" value={quickItem.qty} onChange={(e) => setQuickItem({ ...quickItem, qty: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-bold tabular-nums" />
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">{language === 'si' ? 'ගත්ත මිල (අවශ්‍ය නම්, ලාභය හරියට පෙන්වන්න)' : 'Cost price (optional, for correct profit)'}</span>
            <input type="number" min="0" max="10000000" step="0.01" value={quickItem.cost} onChange={(e) => setQuickItem({ ...quickItem, cost: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 tabular-nums" />
          </label>
          <button type="submit" className="w-full rounded-lg bg-[#16A34A] py-2.5 font-bold text-white">
            {language === 'si' ? 'බිලට දාන්න' : 'Add to bill'}
          </button>
        </form>
      </Modal>

      {/* Discount Modal */}
      <Modal open={discountModalOpen} title={editingLineId ? 'Item Discount' : 'Full Bill Discount (F4)'} onClose={() => setDiscountModalOpen(false)}>
        {(() => {
          const line = editingLineId ? lines.find((l) => l.lineId === editingLineId) : null;
          const dtype = line ? line.discountType : billDiscountType;
          const dval = line ? (dtype === 'FIXED' ? line.discountValue / 100 : line.discountValue) : dtype === 'FIXED' ? billDiscountValue / 100 : billDiscountValue;
          return (
            <div className="space-y-4">
              <div className="flex gap-2">
                {(['PERCENT', 'FIXED'] as DiscountType[]).map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => {
                      if (line) {
                        setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, discountType: tp, discountValue: 0 } : l)));
                      } else {
                        setBillDiscountType(tp);
                        setBillDiscountValue(0);
                      }
                    }}
                    className={`flex-1 py-2 rounded-lg text-sm font-bold border ${dtype === tp ? 'bg-[#172554] text-white border-[#172554]' : 'bg-white text-slate-700 border-slate-300'}`}
                  >
                    {tp === 'PERCENT' ? 'Percentage (%)' : 'Fixed Amount (LKR)'}
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="0"
                step="any"
                autoFocus
                value={dval}
                onChange={(e) => {
                  const num = Math.max(0, Number(e.target.value));
                  const stored = dtype === 'FIXED' ? Math.round(num * 100) : Math.min(100, num);
                  if (line) setLines((prev) => prev.map((l) => (l.lineId === line.lineId ? { ...l, discountValue: stored } : l)));
                  else setBillDiscountValue(stored);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold"
              />
              {!line && (
                <input
                  value={billDiscountReason}
                  onChange={(e) => setBillDiscountReason(e.target.value)}
                  placeholder="Discount reason (optional)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}
              <button type="button" onClick={() => setDiscountModalOpen(false)} className="w-full rounded-lg bg-[#DB2777] py-2.5 text-sm font-bold text-white">
                Apply Discount
              </button>
            </div>
          );
        })()}
      </Modal>

      {/* Supervisor / Admin PIN Approval Modal (Discount or Credit Limit Override) */}
      <Modal
        open={Boolean(approvalModalOpen)}
        title={approvalModalOpen === 'CREDIT' ? 'Credit Limit Override Approval' : 'Supervisor / Admin Discount Approval'}
        onClose={() => setApprovalModalOpen(null)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const perm = approvalModalOpen === 'CREDIT' ? 'customers.manage' : 'pos.discount.override';
              const approver = await window.frencyApi.auth.verifyApproverPin(token, approverPin, perm);
              if (approvalModalOpen === 'CREDIT') setCreditApprovedByUserId(approver.id);
              else setApprovedByUserId(approver.id);
              setApproverPin('');
              setApprovalModalOpen(null);
              notify('success', `Authorized by ${approver.fullName}`);
            } catch (err) {
              notify('error', err instanceof Error ? err.message : 'Approval denied');
            }
          }}
          className="space-y-4"
        >
          <p className="text-sm text-slate-600">
            {approvalModalOpen === 'CREDIT'
              ? `This bill exceeds ${selectedCustomer?.name}'s credit limit. Enter Supervisor/Admin PIN to authorize override.`
              : `Total discount (${effectiveDiscPct.toFixed(1)}%) exceeds cashier limit (${settings?.cashierMaxDiscountPercent}%). Enter Supervisor/Admin PIN.`}
          </p>
          <input
            type="password"
            autoFocus
            value={approverPin}
            onChange={(e) => setApproverPin(e.target.value)}
            placeholder="Supervisor / Admin PIN"
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center text-lg tracking-widest"
          />
          <button type="submit" className="w-full rounded-lg bg-[#172554] py-2.5 text-sm font-bold text-white">Authorize</button>
        </form>
      </Modal>

      {/* Held Bills Modal */}
      <Modal open={holdListOpen} title="Held Bills (F6)" onClose={() => setHoldListOpen(false)}>
        {heldBills.length === 0 ? (
          <p className="text-sm text-slate-500">No held bills available.</p>
        ) : (
          <div className="space-y-2">
            {heldBills.map((hb) => (
              <div key={hb.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <div>
                  <div className="font-bold text-sm text-[#172554]">{hb.holdNumber}</div>
                  <div className="text-xs text-slate-500">{hb.customerName || 'Walk-in'} · {hb.payload.lines?.length ?? 0} items</div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setLines(hb.payload.lines || []);
                      setBillDiscountType(hb.payload.billDiscountType || 'PERCENT');
                      setBillDiscountValue(hb.payload.billDiscountValue || 0);
                      setBillDiscountReason(hb.payload.billDiscountReason || '');
                      await window.frencyApi.pos.deleteHeldBill(token, hb.id);
                      setHoldListOpen(false);
                    }}
                    className="rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await window.frencyApi.pos.deleteHeldBill(token, hb.id);
                      await openHoldModal();
                    }}
                    className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-bold text-[#DC2626]"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <PrintPreviewModal open={thermalPreviewOpen} sale={lastCompletedSale} settings={settings} language={language} onClose={() => setThermalPreviewOpen(false)} />
      <InvoicePreviewModal open={invoicePreviewOpen} sale={lastCompletedSale} settings={settings} language={language} onClose={() => setInvoicePreviewOpen(false)} />
    </div>
  );
};
