import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr } from '@frency/shared';
import { Download, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';

const REPORT_TYPES = [
  { id: 'SALES_SUMMARY', label: 'Sales & Profit Summary' },
  { id: 'MONTHLY_COMPARISON', label: 'Month-by-Month Comparison' },
  { id: 'PRODUCT_SALES', label: 'Product-wise Sales' },
  { id: 'CATEGORY_SALES', label: 'Category-wise Sales' },
  { id: 'SERVICE_SALES', label: 'Printing & Service Sales' },
  { id: 'STAFF_SALES', label: 'Cashier-wise Sales & Discounts' },
  { id: 'CASH_SALES', label: 'Cash Sales Report' },
  { id: 'CREDIT_SALES', label: 'Credit Sales Report' },
  { id: 'MIXED_PAYMENTS', label: 'Mixed Payments (Cash + Credit) Report' },
  { id: 'CREDIT_PAYMENTS', label: 'Credit Collection / Repayments Report' },
  { id: 'CREDIT_AGING', label: 'Outstanding Credit & Aging Report' },
  { id: 'DISCOUNTS', label: 'Discount Report' },
  { id: 'EXPENSES', label: 'Expenses Report' },
  { id: 'RETURNS', label: 'Refunds & Returns Report' },
  { id: 'STOCK_VALUATION', label: 'Inventory Valuation Report' },
  { id: 'STOCK_MOVEMENTS', label: 'Stock Movement Ledger' },
  { id: 'SHIFTS', label: 'Cashier Shift Closing Report' },
];

export const ReportsPage: React.FC = () => {
  const { session, syncRevision, notify } = useApp();
  const token = session?.token ?? '';

  const [reportType, setReportType] = useState('MONTHLY_COMPARISON');
  const [fromDate, setFromDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1).toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [search, setSearch] = useState('');

  const applyPreset = (type: 'TODAY' | 'WEEK' | 'MONTH' | '3M') => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    setToDate(today);
    if (type === 'TODAY') setFromDate(today);
    else if (type === 'WEEK') setFromDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString().slice(0, 10));
    else if (type === 'MONTH') setFromDate(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
    else setFromDate(new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10));
  };

  const load = useCallback(async () => {
    if (!token) return;
    const fromIso = new Date(`${fromDate}T00:00:00.000Z`).toISOString();
    const toIso = new Date(`${toDate}T23:59:59.999Z`).toISOString();
    const [data, sum] = await Promise.all([
      window.frencyApi.ops.runReport(token, reportType, fromIso, toIso),
      window.frencyApi.ops.getRangeSummary(token, fromIso, toIso),
    ]);
    setRows(data);
    setSummary(sum);
  }, [token, reportType, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load, syncRevision]);

  const filteredRows = rows.filter((r) =>
    !search.trim() ? true : JSON.stringify(r).toLowerCase().includes(search.toLowerCase())
  );
  const columns = filteredRows.length > 0 ? Object.keys(filteredRows[0]!) : [];

  const formatCell = (col: string, val: unknown) => {
    if (val === null || val === undefined) return '-';
    if (col.endsWith('_cents')) return formatLkr(Number(val));
    return String(val);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Reports &amp; Last 3 Months Analytics</h1>
          <p className="text-xs text-slate-500">
            Period: <strong>{fromDate}</strong> to <strong>{toDate}</strong> · Repayments are tracked separately from sales revenue
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              const fromIso = new Date(`${fromDate}T00:00:00.000Z`).toISOString();
              const toIso = new Date(`${toDate}T23:59:59.999Z`).toISOString();
              const res = await window.frencyApi.hardware.printThermalDailySummary(token, fromIso, toIso);
              if (res.success) notify('success', 'Thermal summary sent to receipt printer.');
              else notify('warning', res.error || 'Thermal printer unavailable.');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
          >
            <Printer className="h-3.5 w-3.5 text-[#DB2777]" /> Print Thermal Summary
          </button>
          <button
            type="button"
            onClick={async () => {
              const path = await window.frencyApi.ops.exportReport(token, reportType, filteredRows, 'csv');
              if (path) notify('success', `CSV saved: ${path}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={async () => {
              const path = await window.frencyApi.ops.exportReport(token, reportType, filteredRows, 'xlsx');
              if (path) notify('success', `Excel saved: ${path}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 text-xs font-bold text-white"
          >
            <Download className="h-3.5 w-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3 py-2 text-xs font-bold text-white"
          >
            <Printer className="h-3.5 w-3.5" /> Print A4
          </button>
        </div>
      </div>

      {/* Period Financial Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="rounded-xl bg-white p-3 border border-slate-200">
            <div className="text-slate-500">Total Sales ({String(summary.totalBills)} bills)</div>
            <div className="text-base font-extrabold text-[#172554] mt-0.5 tabular-nums">{formatLkr(Number(summary.totalSalesCents))}</div>
          </div>
          <div className="rounded-xl bg-white p-3 border border-slate-200">
            <div className="text-slate-500">Cash Sales Collected</div>
            <div className="text-base font-extrabold text-[#16A34A] mt-0.5 tabular-nums">{formatLkr(Number(summary.cashSalesCents))}</div>
          </div>
          <div className="rounded-xl bg-white p-3 border border-slate-200">
            <div className="text-slate-500">Credit Issued</div>
            <div className="text-base font-extrabold text-[#D97706] mt-0.5 tabular-nums">{formatLkr(Number(summary.creditIssuedCents))}</div>
          </div>
          <div className="rounded-xl bg-white p-3 border border-slate-200">
            <div className="text-slate-500">Credit Repayments</div>
            <div className="text-base font-extrabold text-[#172554] mt-0.5 tabular-nums">{formatLkr(Number(summary.creditCollectedCents))}</div>
          </div>
          <div className="rounded-xl bg-white p-3 border border-slate-200">
            <div className="text-slate-500">Discounts / Expenses</div>
            <div className="text-sm font-bold text-[#DB2777] mt-0.5 tabular-nums">
              {formatLkr(Number(summary.totalDiscountsCents))} / {formatLkr(Number(summary.expensesCents))}
            </div>
          </div>
          {summary.grossProfitCents !== null && (
            <div className="rounded-xl bg-white p-3 border border-slate-200">
              <div className="text-slate-500">Gross / Net Profit</div>
              <div className="text-sm font-extrabold text-[#16A34A] mt-0.5 tabular-nums">
                {formatLkr(Number(summary.grossProfitCents))} / {formatLkr(Number(summary.netProfitCents))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5 text-xs">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => applyPreset('TODAY')} className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold hover:bg-slate-200">Today</button>
          <button type="button" onClick={() => applyPreset('WEEK')} className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold hover:bg-slate-200">Last 7 Days</button>
          <button type="button" onClick={() => applyPreset('MONTH')} className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold hover:bg-slate-200">This Month</button>
          <button type="button" onClick={() => applyPreset('3M')} className="rounded-lg bg-[#DB2777] text-white px-3 py-1.5 font-bold">Last 3 Months</button>
        </div>

        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block font-semibold text-slate-600 mb-1">Report Type</label>
            <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold">
              {REPORT_TYPES.map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">From</label>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">To</label>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Filter Rows</label>
            <input placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        {filteredRows.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-400">No records found for the selected report &amp; date range.</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="p-2.5 uppercase text-[10px] tracking-wider">{c.replace(/_/g, ' ')}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((r, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  {columns.map((c) => (
                    <td key={c} className="p-2.5 tabular-nums whitespace-nowrap">{formatCell(c, r[c])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
