'use client';

import React from 'react';
import { formatLkr } from '@frency/shared';
import { AlertTriangle, Boxes, Cloud, HardDrive, History, ShoppingCart, TrendingUp, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { WebCustomerRow, WebDeviceRow, WebExpenseRow, WebProductRow, WebSaleRow } from '@/lib/webTypes';

interface WebOverviewProps {
  lang: 'en' | 'si';
  sales: WebSaleRow[];
  products: WebProductRow[];
  customers: WebCustomerRow[];
  expenses: WebExpenseRow[];
  devices: WebDeviceRow[];
  openConflicts: number;
  pendingShopCount: number;
  shopPcOnline: boolean;
  canSeeConfidentialProfit: boolean;
  onNavigate: (tab: string) => void;
  onOpenPos: () => void;
  onOpenSaleDoc: (sale: WebSaleRow) => void;
}

export const WebOverview: React.FC<WebOverviewProps> = ({
  lang,
  sales,
  products,
  customers,
  expenses,
  devices,
  openConflicts,
  pendingShopCount,
  shopPcOnline,
  canSeeConfidentialProfit,
  onNavigate,
  onOpenPos,
  onOpenSaleDoc,
}) => {
  const now = new Date();
  const todayPrefix = now.toISOString().slice(0, 10);
  const yesterdayPrefix = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString().slice(0, 10);
  const monthPrefix = now.toISOString().slice(0, 7);
  const startOf3MonthsIso = new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString();

  const validSales = sales.filter((s) => s.status !== 'VOIDED');
  const todaySales = validSales.filter((s) => s.created_at.startsWith(todayPrefix));
  const yesterdaySales = validSales.filter((s) => s.created_at.startsWith(yesterdayPrefix));
  const monthSales = validSales.filter((s) => s.created_at.startsWith(monthPrefix));
  const last3MSales = validSales.filter((s) => s.created_at >= startOf3MonthsIso);

  const todayRevenueCents = todaySales.reduce((a, s) => a + Number(s.grand_total_cents), 0);
  const yesterdayRevenueCents = yesterdaySales.reduce((a, s) => a + Number(s.grand_total_cents), 0);
  const monthRevenueCents = monthSales.reduce((a, s) => a + Number(s.grand_total_cents), 0);
  const monthProfitCents = monthSales.reduce((a, s) => a + Number(s.gross_profit_cents), 0);
  const monthExpensesCents = expenses
    .filter((e) => e.expense_date.startsWith(monthPrefix))
    .reduce((a, e) => a + Number(e.amount_cents), 0);
  const last3MRevenueCents = last3MSales.reduce((a, s) => a + Number(s.grand_total_cents), 0);

  const stockCostValueCents = products.reduce((a, p) => a + Number(p.stock_qty) * Number(p.purchase_price_cents), 0);
  const stockRetailValueCents = products.reduce((a, p) => a + Number(p.stock_qty) * Number(p.retail_price_cents), 0);
  const lowStockCount = products.filter((p) => p.is_active && Number(p.stock_qty) > 0 && Number(p.stock_qty) <= Number(p.min_stock_level)).length;
  const outOfStockCount = products.filter((p) => p.is_active && Number(p.stock_qty) <= 0).length;
  const totalOutstandingCreditCents = customers.reduce((a, c) => a + Number(c.outstanding_balance_cents), 0);

  const monthlyMap = new Map<string, { month: string; Sales: number; Profit: number }>();
  for (const s of last3MSales) {
    const m = s.created_at.slice(0, 7);
    const cur = monthlyMap.get(m) || { month: m, Sales: 0, Profit: 0 };
    cur.Sales += Math.round(Number(s.grand_total_cents) / 100);
    cur.Profit += Math.round(Number(s.gross_profit_cents) / 100);
    monthlyMap.set(m, cur);
  }
  const monthlyChartData = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  const cashierMap = new Map<string, { cashier_name: string; txCount: number; salesCents: number; discountsCents: number }>();
  for (const s of monthSales) {
    const cur = cashierMap.get(s.cashier_name) || { cashier_name: s.cashier_name, txCount: 0, salesCents: 0, discountsCents: 0 };
    cur.txCount += 1;
    cur.salesCents += Number(s.grand_total_cents);
    cur.discountsCents += Number(s.total_discount_cents);
    cashierMap.set(s.cashier_name, cur);
  }
  const cashierPerf = Array.from(cashierMap.values()).sort((a, b) => b.salesCents - a.salesCents);

  const prodMap = new Map<string, { name: string; qtySold: number; revenueCents: number }>();
  for (const s of monthSales) {
    for (const it of s.items_json || []) {
      const name = String(it.name || 'Item');
      const cur = prodMap.get(name) || { name, qtySold: 0, revenueCents: 0 };
      cur.qtySold += Number(it.qty ?? it.quantity ?? 1);
      cur.revenueCents += Number(it.finalAmountCents ?? it.line_total_cents ?? 0);
      prodMap.set(name, cur);
    }
  }
  const bestProducts = Array.from(prodMap.values()).sort((a, b) => b.revenueCents - a.revenueCents).slice(0, 6);

  const primaryDevice = devices[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#172554]">
            {lang === 'si' ? 'පරිපාලක ව්‍යාපාර සමාලෝචනය' : 'Admin Business Overview'}
          </h1>
          <p className="text-xs text-slate-500">
            {shopPcOnline
              ? `Live synchronized data from ${primaryDevice?.name || 'Shop PC'} & Cloud`
              : 'Showing last synchronized snapshot cleanly while Shop PC is offline'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onOpenPos} className="inline-flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#be185d]">
            <ShoppingCart className="h-3.5 w-3.5" /> Open POS Terminal
          </button>
          <button type="button" onClick={() => onNavigate('SALES')} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-[#172554] hover:bg-slate-50">
            <History className="h-3.5 w-3.5" /> Sales History (3M)
          </button>
          <button type="button" onClick={() => onNavigate('REPORTS')} className="rounded-lg bg-[#172554] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e3a8a]">
            3-Month Reports
          </button>
        </div>
      </div>

      {/* Primary KPIs matching Desktop StatCard design */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200 border-l-4 border-l-[#172554]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Today&apos;s Sales</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{formatLkr(todayRevenueCents)}</p>
              <p className="mt-1 text-xs text-slate-500">{todaySales.length} bills · Yesterday: {formatLkr(yesterdayRevenueCents)}</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 text-[#172554]"><TrendingUp className="h-5 w-5" /></div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200 border-l-4 border-l-[#16A34A]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">This Month / Last 3 Months</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{formatLkr(monthRevenueCents)}</p>
              <p className="mt-1 text-xs text-slate-500">3-Month: {formatLkr(last3MRevenueCents)} ({last3MSales.length} bills)</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 text-[#172554]"><Wallet className="h-5 w-5" /></div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200 border-l-4 border-l-[#DB2777]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {canSeeConfidentialProfit ? 'Stock Value (Cost / Retail)' : 'Active Catalog Value'}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {formatLkr(canSeeConfidentialProfit ? stockCostValueCents : stockRetailValueCents)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {products.length} items · Retail: {formatLkr(stockRetailValueCents)}
              </p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 text-[#172554]"><Boxes className="h-5 w-5" /></div>
          </div>
        </div>

        <div className={`rounded-xl bg-white p-4 shadow-sm border border-slate-200 border-l-4 ${outOfStockCount > 0 || openConflicts > 0 ? 'border-l-[#DC2626]' : 'border-l-[#D97706]'}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Alerts &amp; Credit Due</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{lowStockCount + outOfStockCount} Stock</p>
              <p className="mt-1 text-xs text-slate-500">Out: {outOfStockCount} · Credit Due: {formatLkr(totalOutstandingCreditCents)}</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 text-[#172554]"><AlertTriangle className="h-5 w-5" /></div>
          </div>
        </div>
      </div>

      {/* Secondary KPIs matching Desktop */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {canSeeConfidentialProfit && (
          <div className="rounded-xl bg-white p-3.5 border border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500">Month Net Profit</div>
            <div className="text-base font-bold text-[#16A34A] mt-0.5 tabular-nums">{formatLkr(monthProfitCents - monthExpensesCents)}</div>
          </div>
        )}
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Month Expenses</div>
          <div className="text-base font-bold text-[#DC2626] mt-0.5 tabular-nums">{formatLkr(monthExpensesCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Credit Outstanding</div>
          <div className="text-base font-bold text-[#172554] mt-0.5 tabular-nums">{formatLkr(totalOutstandingCreditCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1"><HardDrive className="h-3.5 w-3.5" /> Last Backup</div>
          <div className="text-xs font-bold text-slate-800 mt-1">
            {primaryDevice?.last_backup_at ? new Date(primaryDevice.last_backup_at).toLocaleString() : 'No backup synced'}
          </div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1"><Cloud className="h-3.5 w-3.5" /> Shop Terminal</div>
          <div className="text-xs font-bold text-slate-800 mt-1">
            {shopPcOnline ? 'PC Online' : 'PC Offline'} · {pendingShopCount} pending
          </div>
        </div>
      </div>

      {/* Charts & Recent Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">
            {canSeeConfidentialProfit ? 'Last 3 Months Sales vs Gross Profit (LKR)' : 'Last 3 Months Sales (LKR)'}
          </h2>
          {monthlyChartData.length === 0 ? (
            <p className="text-xs text-slate-400 py-12 text-center">Complete sales to view monthly comparison.</p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Sales" fill="#172554" radius={[4, 4, 0, 0]} />
                  {canSeeConfidentialProfit && <Bar dataKey="Profit" fill="#DB2777" radius={[4, 4, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#172554]">Recent Sales</h2>
            <button type="button" onClick={() => onNavigate('SALES')} className="text-xs font-bold text-[#DB2777] hover:underline">
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2">Bill No</th>
                  <th className="py-2">Cashier</th>
                  <th className="py-2">Payment</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {validSales.slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2">
                      <button type="button" onClick={() => onOpenSaleDoc(s)} className="font-bold text-[#172554] hover:text-[#DB2777] hover:underline">
                        {s.bill_number}
                      </button>
                    </td>
                    <td className="py-2">{s.cashier_name}</td>
                    <td className="py-2">{s.payment_method} ({s.payment_status})</td>
                    <td className="py-2 text-right font-bold tabular-nums">{formatLkr(s.grand_total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Monthly Cashier Performance & Top Items */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Monthly Cashier Performance</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2">Staff Member</th>
                  <th className="py-2 text-right">Bills</th>
                  <th className="py-2 text-right">Total Sales</th>
                  <th className="py-2 text-right">Discounts Given</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cashierPerf.map((c) => (
                  <tr key={c.cashier_name}>
                    <td className="py-2 font-semibold">{c.cashier_name}</td>
                    <td className="py-2 text-right">{c.txCount}</td>
                    <td className="py-2 text-right font-bold tabular-nums">{formatLkr(c.salesCents)}</td>
                    <td className="py-2 text-right text-[#DB2777] tabular-nums">{formatLkr(c.discountsCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Top Selling Products (This Month)</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2">Product / Service</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bestProducts.map((bp) => (
                  <tr key={bp.name}>
                    <td className="py-2 font-semibold text-slate-800">{bp.name}</td>
                    <td className="py-2 text-right tabular-nums">{bp.qtySold}</td>
                    <td className="py-2 text-right font-bold text-[#172554] tabular-nums">{formatLkr(bp.revenueCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Terminal Telemetry */}
      <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
        <h2 className="text-sm font-bold text-[#172554] mb-2">Shop Terminal, Software Updates &amp; Sync Status</h2>
        {primaryDevice ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="text-slate-500">Installed Version</span><div className="font-bold">v{primaryDevice.app_version}</div></div>
            <div><span className="text-slate-500">Latest Version</span><div className="font-bold">{primaryDevice.latest_version ? `v${primaryDevice.latest_version}` : `v${primaryDevice.app_version}`}</div></div>
            <div><span className="text-slate-500">Update Status</span><div className="font-bold">{primaryDevice.update_available ? `${primaryDevice.download_status} / ${primaryDevice.install_status}` : 'UP TO DATE'}</div></div>
            <div><span className="text-slate-500">Pending Outbox / Conflicts</span><div className="font-bold">{pendingShopCount} pending · {openConflicts} conflicts</div></div>
          </div>
        ) : (
          <p className="text-xs text-slate-400">Waiting for first shop terminal heartbeat.</p>
        )}
      </div>
    </div>
  );
};
