import React, { useCallback, useEffect, useState } from 'react';
import { Barcode, CheckCircle2, ClipboardCheck, Send, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const StockCountPage: React.FC = () => {
  const { session, can, notify } = useApp();
  const token = session?.token ?? '';

  const [sessions, setSessions] = useState<Record<string, unknown>[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [scanInput, setScanInput] = useState('');

  const loadSessions = useCallback(async () => {
    if (!token) return;
    const list = await window.frencyApi.inventory.listStockCounts(token);
    setSessions(list);
  }, [token]);

  const loadItems = useCallback(async (id: string) => {
    const list = await window.frencyApi.inventory.getStockCountItems(token, id);
    setItems(list);
  }, [token]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedId) void loadItems(selectedId);
  }, [selectedId, loadItems]);

  const activeSession = sessions.find((s) => String(s.id) === selectedId);

  const handleStartCount = async () => {
    const id = await window.frencyApi.inventory.createStockCount(token, 'ALL', null, 'Physical shop stock count');
    await loadSessions();
    setSelectedId(id);
    notify('success', 'New stock count session started.');
  };

  const handleScanIncrement = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || !scanInput.trim()) return;
    e.preventDefault();
    const q = scanInput.trim().toLowerCase();
    const match = items.find((i) => String(i.barcode).toLowerCase() === q || String(i.sku).toLowerCase() === q);
    if (!match) {
      notify('warning', `Barcode "${scanInput}" not in this count session.`);
      return;
    }
    const nextQty = Number(match.counted_qty) + 1;
    await window.frencyApi.inventory.updateStockCountItem(token, String(match.id), nextQty, Number(match.damaged_qty), String(match.reason || 'Scanned'));
    setScanInput('');
    if (selectedId) await loadItems(selectedId);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Physical Stock Counting</h1>
          <p className="text-xs text-slate-500">Audit stock quantities with barcode scanning and Supervisor/Admin approval</p>
        </div>
        <button
          type="button"
          onClick={() => void handleStartCount()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-bold text-white"
        >
          <ClipboardCheck className="h-4 w-4" /> Start New Full Stock Count
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
          <h2 className="text-xs font-bold uppercase text-slate-500">Count Sessions</h2>
          {sessions.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No stock counts yet.</p>
          ) : (
            sessions.map((s) => (
              <button
                key={String(s.id)}
                type="button"
                onClick={() => setSelectedId(String(s.id))}
                className={`w-full text-left rounded-lg border p-3 text-xs ${
                  selectedId === String(s.id) ? 'border-[#172554] bg-slate-50' : 'border-slate-200'
                }`}
              >
                <div className="flex justify-between font-bold text-[#172554]">
                  <span>{String(s.session_number)}</span>
                  <span className="text-[#DB2777]">{String(s.status)}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  By {String(s.created_by_name)} · {new Date(String(s.created_at)).toLocaleDateString()}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-4">
          {!activeSession ? (
            <p className="text-sm text-slate-400 py-16 text-center">Select a stock count session or start a new one.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#DB2777]" />
                  <input
                    value={scanInput}
                    disabled={String(activeSession.status) !== 'DRAFT'}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => void handleScanIncrement(e)}
                    placeholder="Scan barcode to increment counted qty..."
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <div className="flex gap-2">
                  {String(activeSession.status) === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await window.frencyApi.inventory.submitStockCount(token, String(activeSession.id));
                        await loadSessions();
                        notify('success', 'Submitted for Supervisor/Admin approval.');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-2 text-xs font-bold text-white"
                    >
                      <Send className="h-3.5 w-3.5" /> Submit for Approval
                    </button>
                  )}
                  {String(activeSession.status) === 'PENDING_APPROVAL' && can('inventory.approve') && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await window.frencyApi.inventory.approveStockCount(token, String(activeSession.id), true);
                          await loadSessions();
                          notify('success', 'Stock count approved and inventory adjusted.');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Update Stock
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await window.frencyApi.inventory.approveStockCount(token, String(activeSession.id), false);
                          await loadSessions();
                          notify('info', 'Stock count rejected.');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-3 py-2 text-xs font-bold text-white"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto max-h-[60vh]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                    <tr>
                      <th className="p-2">Product</th>
                      <th className="p-2 text-right">System</th>
                      <th className="p-2 text-right">Counted</th>
                      <th className="p-2 text-right">Damaged</th>
                      <th className="p-2 text-right">Variance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it) => {
                      const diff = Number(it.difference_qty);
                      return (
                        <tr key={String(it.id)}>
                          <td className="p-2">
                            <div className="font-bold">{String(it.product_name)}</div>
                            <div className="text-[11px] text-slate-400">{String(it.sku)}</div>
                          </td>
                          <td className="p-2 text-right tabular-nums">{Number(it.system_qty)}</td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              disabled={String(activeSession.status) !== 'DRAFT'}
                              defaultValue={Number(it.counted_qty)}
                              onBlur={async (e) => {
                                await window.frencyApi.inventory.updateStockCountItem(
                                  token,
                                  String(it.id),
                                  Number(e.target.value),
                                  Number(it.damaged_qty),
                                  String(it.reason || '')
                                );
                                await loadItems(String(activeSession.id));
                              }}
                              className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right font-bold"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              disabled={String(activeSession.status) !== 'DRAFT'}
                              defaultValue={Number(it.damaged_qty)}
                              onBlur={async (e) => {
                                await window.frencyApi.inventory.updateStockCountItem(
                                  token,
                                  String(it.id),
                                  Number(it.counted_qty),
                                  Number(e.target.value),
                                  String(it.reason || '')
                                );
                                await loadItems(String(activeSession.id));
                              }}
                              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-right"
                            />
                          </td>
                          <td className={`p-2 text-right font-bold tabular-nums ${diff < 0 ? 'text-[#DC2626]' : diff > 0 ? 'text-[#16A34A]' : 'text-slate-400'}`}>
                            {diff > 0 ? `+${diff}` : diff}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
