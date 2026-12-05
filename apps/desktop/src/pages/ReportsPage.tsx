import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr } from '@frency/shared';
import { Download, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';

const REPORT_TYPES = [
  { id: 'SALES_SUMMARY', label: 'Sales & Profit Summary' },
  { id: 'PRODUCT_SALES', label: 'Product-wise Sales' },
  { id: 'SERVICE_SALES', label: 'Printing & Service Sales' },
  { id: 'CATEGORY_SALES', label: 'Category-wise Sales' },
  { id: 'STAFF_SALES', label: 'Staff-wise Sales & Discounts' },
  { id: 'DISCOUNTS', label: 'Discount Audit Report' },
  { id: 'EXPENSES', label: 'Expenses Report' },
  { id: 'RETURNS', label: 'Returns & Refunds Report' },
  { id: 'CREDIT_CUSTOMERS', label: 'Outstanding Credit Report' },
  { id: 'STOCK_VALUATION', label: 'Stock Valuation Report' },
  { id: 'STOCK_MOVEMENTS', label: 'Stock Movement Ledger' },
  { id: 'SHIFTS', label: 'Cashier Shift Closing Report' },
];

export const ReportsPage: React.FC = () => {
  const { session, notify } = useApp();
  const token = session?.token ?? '';

  const [reportType, setReportType] = useState('SALES_SUMMARY');
  const [fromDate, setFromDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    const fromIso = new Date(`${fromDate}T00:00:00.000Z`).toISOString();
    const toIso = new Date(`${toDate}T23:59:59.999Z`).toISOString();
    const data = await window.frencyApi.ops.runReport(token, reportType, fromIso, toIso);
    setRows(data);
  }, [token, reportType, fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns = rows.length > 0 ? Object.keys(rows[0]!) : [];

  const formatCell = (col: string, val: unknown) => {
    if (val === null || val === undefined) return '-';
    if (col.endsWith('_cents')) return formatLkr(Number(val));
    return String(val);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Business Reports &amp; Analytics</h1>
          <p className="text-xs text-slate-500">Generated directly from real historical SQLite transactions</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={async () => {
              const path = await window.frencyApi.ops.exportReport(token, reportType, rows, 'csv');
              if (path) notify('success', `CSV saved: ${path}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={async () => {
              const path = await window.frencyApi.ops.exportReport(token, reportType, rows, 'xlsx');
              if (path) notify('success', `Excel saved: ${path}`);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 text-xs font-bold text-white"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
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

      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap gap-3 items-end text-xs">
        <div className="flex-1 min-w-[200px]">
          <label className="block font-semibold text-slate-600 mb-1">Report Type</label>
          <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold">
            {REPORT_TYPES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">From Date</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </div>
        <div>
          <label className="block font-semibold text-slate-600 mb-1">To Date</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        {rows.length === 0 ? (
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
              {rows.map((r, idx) => (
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
