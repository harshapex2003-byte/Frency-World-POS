import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateBillTotals,
  formatLkr,
  requiresDiscountApproval,
  t,
  toCents,
  type CartLineInput,
  type Customer,
  type DiscountType,
  type PaymentEntryInput,
  type PaymentMethod,
  type Product,
  type SaleRecord,
  type ServiceItem,
} from '@frency/shared';
import {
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
  customerName: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  billDiscountType: DiscountType;
  billDiscountValue: number;
  billDiscountReason: string;
}

export const PosPage: React.FC = () => {
  const { session, settings, language, notify, refreshSync } = useApp();
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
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

  // Payment State
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashReceivedStr, setCashReceivedStr] = useState('');
  const [splitCardStr, setSplitCardStr] = useState('');
  const [splitBankStr, setSplitBankStr] = useState('');
  const [generateInvoice, setGenerateInvoice] = useState(false);
  const [completing, setCompleting] = useState(false);

  // Modals
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [holdListOpen, setHoldListOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<Array<{ id: string; holdNumber: string; customerName: string | null; payload: DraftState; createdAt: string }>>([]);
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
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
      window.frencyApi.inventory.listCategories(token),
      window.frencyApi.ops.listCustomers(token),
      window.frencyApi.ops.getActiveShift(token),
      window.frencyApi.pos.loadDraft(token, counterNumber) as Promise<DraftState | null>,
    ]);
    setProducts(prods);
    setServices(srvs);
    setCategories(cats);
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

  // Autosave draft on every change for power failure recovery
  useEffect(() => {
    if (!token) return;
    const payload: DraftState = {
      lines,
      customerId: selectedCustomer?.id ?? null,
      customerName: selectedCustomer?.name ?? null,
      customerPhone: selectedCustomer?.phone ?? null,
      customerAddress: selectedCustomer?.address ?? null,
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
  const needsApproval =
    session &&
    settings &&
    requiresDiscountApproval(session.user.role, effectiveDiscPct, settings.cashierMaxDiscountPercent) &&
    !approvedByUserId;

  const addProductToCart = useCallback(
    (p: Product) => {
      if (p.stockQty <= 0) {
        notify('warning', `${p.name} is out of stock (0 available).`);
      }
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
      (p) =>
        p.name.toLowerCase().includes(query.toLowerCase()) ||
        p.sku.toLowerCase() === query.toLowerCase()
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
    setCashReceivedStr('');
    setSplitCardStr('');
    setSplitBankStr('');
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
        customerName: selectedCustomer?.name ?? null,
        customerPhone: selectedCustomer?.phone ?? null,
        customerAddress: selectedCustomer?.address ?? null,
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

  const handleCompleteSale = useCallback(
    async (opts: { printThermal?: boolean; openInvoice?: boolean } = {}) => {
      if (lines.length === 0) {
        notify('warning', 'Add at least one item to complete the sale.');
        return;
      }
      if (needsApproval) {
        setApprovalModalOpen(true);
        return;
      }

      const cashCents = cashReceivedStr ? toCents(cashReceivedStr) : calc.grandTotalCents;
      let payments: PaymentEntryInput[] = [];
      if (paymentMethod === 'CASH') {
        payments = [{ method: 'CASH', amountCents: cashCents }];
      } else if (paymentMethod === 'CARD') {
        payments = [{ method: 'CARD', amountCents: calc.grandTotalCents }];
      } else if (paymentMethod === 'BANK_TRANSFER') {
        payments = [{ method: 'BANK_TRANSFER', amountCents: calc.grandTotalCents }];
      } else if (paymentMethod === 'CREDIT') {
        payments = [{ method: 'CREDIT', amountCents: 0 }];
      } else {
        const cardC = toCents(splitCardStr || '0');
        const bankC = toCents(splitBankStr || '0');
        const cashSplitC = toCents(cashReceivedStr || '0');
        if (cashSplitC > 0) payments.push({ method: 'CASH', amountCents: cashSplitC });
        if (cardC > 0) payments.push({ method: 'CARD', amountCents: cardC });
        if (bankC > 0) payments.push({ method: 'BANK_TRANSFER', amountCents: bankC });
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
          paymentMethod,
          payments,
          cashReceivedCents: paymentMethod === 'CASH' || paymentMethod === 'SPLIT' ? cashCents : 0,
          generateInvoice: generateInvoice || Boolean(opts.openInvoice),
          language,
        });

        setLastCompletedSale(saved);
        clearBill();
        await loadCatalogAndDraft();
        void refreshSync();
        notify('success', `Sale ${saved.billNumber} completed (${formatLkr(saved.grandTotalCents)})`);

        if (opts.printThermal || settings?.autoPrintReceipt) {
          const printRes = await window.frencyApi.hardware.printThermal(token, saved.id, {
            paperSize: settings?.defaultPaperSize || '80mm',
            language,
          });
          if (!printRes.success) {
            notify('warning', `Sale saved, but thermal print failed: ${printRes.error || 'Check printer'}`);
          }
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
      lines,
      needsApproval,
      cashReceivedStr,
      calc.grandTotalCents,
      paymentMethod,
      splitCardStr,
      splitBankStr,
      token,
      counterNumber,
      activeShift,
      selectedCustomer,
      billDiscountType,
      billDiscountValue,
      billDiscountReason,
      approvedByUserId,
      generateInvoice,
      language,
      clearBill,
      loadCatalogAndDraft,
      refreshSync,
      notify,
      settings?.autoPrintReceipt,
      settings?.defaultPaperSize,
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
        setApprovalModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleHoldBill, openHoldModal, handleCompleteSale, clearBill, lines.length, lastCompletedSale]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat === 'FREQ' && !p.isFrequentlySold) return false;
      if (selectedCat !== 'ALL' && selectedCat !== 'FREQ' && p.categoryId !== selectedCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.nameSi.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, selectedCat, searchTerm]);

  const cashReceivedCents = cashReceivedStr ? toCents(cashReceivedStr) : calc.grandTotalCents;
  const cashChangeCents = paymentMethod === 'CASH' ? Math.max(0, cashReceivedCents - calc.grandTotalCents) : 0;

  return (
    <div className="h-full flex flex-col lg:flex-row gap-4">
      {/* LEFT: Barcode & Product/Service Selector */}
      <div className="flex-1 flex flex-col min-w-0 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Search & Barcode Bar */}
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
              className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm font-medium focus:border-[#DB2777]"
            />
          </div>

          <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setCatalogTab('PRODUCTS')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold ${
                catalogTab === 'PRODUCTS' ? 'bg-[#172554] text-white' : 'text-slate-600'
              }`}
            >
              Products ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab('SERVICES')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold ${
                catalogTab === 'SERVICES' ? 'bg-[#DB2777] text-white' : 'text-slate-600'
              }`}
            >
              Printing &amp; Services ({services.length})
            </button>
          </div>
        </div>

        {/* Category Strip */}
        {catalogTab === 'PRODUCTS' && (
          <div className="px-3 py-2 border-b border-slate-100 flex gap-1.5 overflow-x-auto">
            {[
              { id: 'ALL', name: 'All Items' },
              { id: 'FREQ', name: 'Frequently Sold' },
              ...categories,
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCat(c.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                  selectedCat === c.id
                    ? 'bg-[#172554] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}

        {/* Product / Service Grid */}
        <div className="flex-1 overflow-y-auto p-3">
          {catalogTab === 'PRODUCTS' ? (
            filteredProducts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 py-12">
                <Search className="h-10 w-10 mb-2" />
                <p className="text-sm font-medium">No products found. Add products in Inventory or scan a registered barcode.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p)}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-[#DB2777] hover:shadow-md transition-all active:scale-[0.98]"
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
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left hover:border-[#DB2777] hover:shadow-md transition-all"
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
      <div className="w-full lg:w-[440px] xl:w-[480px] shrink-0 flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Bill Header & Quick Actions */}
        <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCustomerModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#172554]"
          >
            <UserPlus className="h-3.5 w-3.5 text-[#DB2777]" />
            {selectedCustomer ? selectedCustomer.name : t(language, 'walkInCustomer')} (F3)
          </button>

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleHoldBill()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <PauseCircle className="h-3.5 w-3.5" /> Hold (F5)
            </button>
            <button
              type="button"
              onClick={() => void openHoldModal()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <PlayCircle className="h-3.5 w-3.5" /> Resume (F6)
            </button>
            <button
              type="button"
              onClick={clearBill}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
            >
              <RefreshCw className="h-3.5 w-3.5" /> New (F10)
            </button>
          </div>
        </div>

        {/* Cart Lines */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {lines.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-slate-400 text-sm px-4 text-center">
              <p className="font-semibold">Bill is empty</p>
              <p className="text-xs mt-1">Scan a barcode or click any product/service to start billing.</p>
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
              <div key={line.lineId} className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {language === 'si' && line.nameSi ? line.nameSi : line.name}
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-2">
                    <span>{formatLkr(line.unitPriceCents)}</span>
                    {line.discountAmountCents > 0 && (
                      <span className="text-[#DB2777] font-semibold">
                        -{formatLkr(line.discountAmountCents)}
                      </span>
                    )}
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

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) =>
                        prev
                          .map((l) => (l.lineId === line.lineId ? { ...l, qty: Math.max(0, l.qty - 1) } : l))
                          .filter((l) => l.qty > 0)
                      )
                    }
                    className="h-8 w-8 rounded-lg border border-slate-300 font-bold text-slate-700 hover:bg-slate-100"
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
                      setLines((prev) =>
                        prev.map((l) => (l.lineId === line.lineId ? { ...l, qty: l.qty + 1 } : l))
                      )
                    }
                    className="h-8 w-8 rounded-lg border border-slate-300 font-bold text-slate-700 hover:bg-slate-100"
                  >
                    +
                  </button>
                </div>

                <div className="w-24 text-right">
                  <div className="text-sm font-extrabold text-[#172554] tabular-nums">
                    {formatLkr(line.finalLineTotalCents, false)}
                  </div>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((l) => l.lineId !== line.lineId))}
                    aria-label="Remove item"
                    className="text-slate-400 hover:text-[#DC2626] mt-0.5"
                  >
                    <Trash2 className="h-3.5 w-3.5 inline" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Summary & Payment */}
        <div className="border-t border-slate-200 bg-slate-50 p-3.5 space-y-3">
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{t(language, 'subtotal')}</span>
              <span className="font-semibold tabular-nums">{formatLkr(calc.subtotalCents)}</span>
            </div>
            {calc.totalDiscountCents > 0 && (
              <div className="flex justify-between text-[#DB2777] font-semibold">
                <span>
                  {t(language, 'totalDiscount')} ({effectiveDiscPct.toFixed(1)}%)
                </span>
                <span className="tabular-nums">-{formatLkr(calc.totalDiscountCents)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1.5 border-t border-slate-200">
              <span className="text-base font-extrabold text-[#172554]">{t(language, 'grandTotal')}</span>
              <span className="text-2xl font-black text-[#172554] tabular-nums">
                {formatLkr(calc.grandTotalCents)}
              </span>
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
              <input
                type="checkbox"
                checked={generateInvoice}
                onChange={(e) => setGenerateInvoice(e.target.checked)}
                className="rounded border-slate-300"
              />
              Include A4 Invoice
            </label>
          </div>

          {/* Payment Methods */}
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: 'CASH', label: 'Cash' },
                { id: 'CARD', label: 'Card' },
                { id: 'BANK_TRANSFER', label: 'Bank' },
                { id: 'CREDIT', label: 'Credit', disabled: !settings?.enableCreditSales },
                { id: 'SPLIT', label: 'Split', disabled: !settings?.enableSplitPayments },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={'disabled' in m && m.disabled}
                onClick={() => setPaymentMethod(m.id)}
                className={`rounded-lg py-2 text-xs font-bold border transition-colors ${
                  paymentMethod === m.id
                    ? 'bg-[#172554] text-white border-[#172554]'
                    : 'bg-white text-slate-700 border-slate-300 disabled:opacity-40'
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
                <div className="text-lg font-extrabold text-[#16A34A] tabular-nums">
                  {formatLkr(cashChangeCents)}
                </div>
              </div>
            </div>
          )}

          {paymentMethod === 'SPLIT' && (
            <div className="grid grid-cols-3 gap-2 bg-white rounded-lg p-2 border border-slate-200 text-xs">
              <div>
                <label className="font-semibold text-slate-500">Cash (LKR)</label>
                <input
                  type="number"
                  value={cashReceivedStr}
                  onChange={(e) => setCashReceivedStr(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-500">Card (LKR)</label>
                <input
                  type="number"
                  value={splitCardStr}
                  onChange={(e) => setSplitCardStr(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-500">Bank (LKR)</label>
                <input
                  type="number"
                  value={splitBankStr}
                  onChange={(e) => setSplitBankStr(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-1 mt-0.5 font-bold"
                />
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={completing || lines.length === 0}
              onClick={() => void handleCompleteSale()}
              className="col-span-1 flex items-center justify-center gap-1 rounded-xl bg-[#16A34A] py-3 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-45"
            >
              {paymentMethod === 'CARD' ? <CreditCard className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}
              Complete (F8)
            </button>
            <button
              type="button"
              disabled={completing || lines.length === 0}
              onClick={() => void handleCompleteSale({ printThermal: true })}
              className="col-span-1 flex items-center justify-center gap-1 rounded-xl bg-[#DB2777] py-3 text-xs font-extrabold text-white hover:bg-[#be185d] disabled:opacity-45"
            >
              <Printer className="h-4 w-4" />
              Print Bill (F9)
            </button>
            <button
              type="button"
              disabled={completing || lines.length === 0}
              onClick={() => void handleCompleteSale({ openInvoice: true })}
              className="col-span-1 flex items-center justify-center gap-1 rounded-xl bg-[#172554] py-3 text-xs font-extrabold text-white hover:bg-[#1e3a8a] disabled:opacity-45"
            >
              <FileText className="h-4 w-4" />
              A4 Invoice
            </button>
          </div>
        </div>
      </div>

      {/* Customer Picker Modal */}
      <Modal open={customerModalOpen} title="Select Customer (F3)" onClose={() => setCustomerModalOpen(false)}>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setSelectedCustomer(null);
              setCustomerModalOpen(false);
            }}
            className="w-full text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50 font-semibold text-sm"
          >
            Walk-in Customer (No Credit)
          </button>
          {customers.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedCustomer(c);
                setCustomerModalOpen(false);
              }}
              className="w-full text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50 flex justify-between items-center"
            >
              <div>
                <div className="font-bold text-sm text-slate-900">{c.name}</div>
                <div className="text-xs text-slate-500">{c.phone}</div>
              </div>
              {c.outstandingBalanceCents > 0 && (
                <span className="text-xs font-bold text-[#DC2626]">
                  Due: {formatLkr(c.outstandingBalanceCents)}
                </span>
              )}
            </button>
          ))}
        </div>
      </Modal>

      {/* Discount Modal (Item or Bill) */}
      <Modal
        open={discountModalOpen}
        title={editingLineId ? 'Item Discount' : 'Full Bill Discount (F4)'}
        onClose={() => setDiscountModalOpen(false)}
      >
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
                        setLines((prev) =>
                          prev.map((l) => (l.lineId === line.lineId ? { ...l, discountType: tp, discountValue: 0 } : l))
                        );
                      } else {
                        setBillDiscountType(tp);
                        setBillDiscountValue(0);
                      }
                    }}
                    className={`flex-1 py-2 rounded-lg text-sm font-bold border ${
                      dtype === tp ? 'bg-[#172554] text-white border-[#172554]' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {tp === 'PERCENT' ? 'Percentage (%)' : 'Fixed Amount (LKR)'}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {dtype === 'PERCENT' ? 'Discount Percentage (%)' : 'Discount Amount (LKR)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  autoFocus
                  value={dval}
                  onChange={(e) => {
                    const num = Math.max(0, Number(e.target.value));
                    const stored = dtype === 'FIXED' ? Math.round(num * 100) : Math.min(100, num);
                    if (line) {
                      setLines((prev) =>
                        prev.map((l) => (l.lineId === line.lineId ? { ...l, discountValue: stored } : l))
                      );
                    } else {
                      setBillDiscountValue(stored);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold"
                />
              </div>
              {!line && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Discount Reason</label>
                  <input
                    value={billDiscountReason}
                    onChange={(e) => setBillDiscountReason(e.target.value)}
                    placeholder="e.g. Bulk school stationery order"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setDiscountModalOpen(false)}
                className="w-full rounded-lg bg-[#DB2777] py-2.5 text-sm font-bold text-white"
              >
                Apply Discount
              </button>
            </div>
          );
        })()}
      </Modal>

      {/* Supervisor/Admin PIN Approval Modal */}
      <Modal
        open={approvalModalOpen}
        title="Supervisor / Admin Discount Approval"
        onClose={() => setApprovalModalOpen(false)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const approver = await window.frencyApi.auth.verifyApproverPin(token, approverPin, 'pos.discount.override');
              setApprovedByUserId(approver.id);
              setApproverPin('');
              setApprovalModalOpen(false);
              notify('success', `Discount approved by ${approver.fullName}`);
            } catch (err) {
              notify('error', err instanceof Error ? err.message : 'Approval denied');
            }
          }}
          className="space-y-4"
        >
          <p className="text-sm text-slate-600">
            Total discount ({effectiveDiscPct.toFixed(1)}%) exceeds the cashier limit ({settings?.cashierMaxDiscountPercent}%).
            Enter a Supervisor or Admin PIN to authorize.
          </p>
          <input
            type="password"
            autoFocus
            value={approverPin}
            onChange={(e) => setApproverPin(e.target.value)}
            placeholder="Supervisor / Admin PIN"
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-center text-lg tracking-widest"
          />
          <button type="submit" className="w-full rounded-lg bg-[#172554] py-2.5 text-sm font-bold text-white">
            Authorize Discount
          </button>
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
                  <div className="text-xs text-slate-500">
                    {hb.customerName || 'Walk-in'} · {hb.payload.lines?.length ?? 0} items
                  </div>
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
                      notify('info', `Resumed ${hb.holdNumber}`);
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

      <PrintPreviewModal
        open={thermalPreviewOpen}
        sale={lastCompletedSale}
        settings={settings}
        language={language}
        onClose={() => setThermalPreviewOpen(false)}
      />
      <InvoicePreviewModal
        open={invoicePreviewOpen}
        sale={lastCompletedSale}
        settings={settings}
        language={language}
        onClose={() => setInvoicePreviewOpen(false)}
      />
    </div>
  );
};
