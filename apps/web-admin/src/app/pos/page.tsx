'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Minus, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { getSupabaseBrowserClient } from '@/lib/supabase';

type Product = { id: string; name: string; name_si: string; sku: string; barcode: string | null; retail_price_cents: number; stock_qty: number };
type CartLine = Product & { quantity: number };
const money = (cents: number) => `LKR ${(cents / 100).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`;

export default function WebPosPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState('');
  const [customer, setCustomer] = useState('');
  const [payment, setPayment] = useState<'CASH' | 'CARD' | 'CREDIT'>('CASH');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const loadProducts = async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return router.push('/login');
    const { data, error } = await supabase.from('products_sync').select('id,name,name_si,sku,barcode,retail_price_cents,stock_qty').eq('is_active', true).order('name');
    if (error) setMessage(error.message);
    else setProducts((data as Product[]) || []);
  };

  useEffect(() => {
    void loadProducts();
    if (!supabase) return;
    const channel = supabase.channel('web-pos-stock').on('postgres_changes', { event: '*', schema: 'public', table: 'products_sync' }, () => void loadProducts()).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase]);

  const visible = products.filter((p) => `${p.name} ${p.name_si} ${p.sku} ${p.barcode || ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 60);
  const total = cart.reduce((sum, line) => sum + Number(line.retail_price_cents) * line.quantity, 0);
  const add = (p: Product) => setCart((old) => {
    const line = old.find((x) => x.id === p.id);
    if (line) return old.map((x) => x.id === p.id ? { ...x, quantity: Math.min(x.quantity + 1, Number(p.stock_qty)) } : x);
    return Number(p.stock_qty) > 0 ? [...old, { ...p, quantity: 1 }] : old;
  });
  const changeQty = (id: string, delta: number) => setCart((old) => old.map((x) => x.id === id ? { ...x, quantity: Math.max(1, Math.min(x.quantity + delta, Number(x.stock_qty))) } : x));

  const checkout = async () => {
    if (!supabase || !cart.length || busy) return;
    setBusy(true); setMessage('');
    const items = cart.map((x) => ({ product_id: x.id, name: x.name, sku: x.sku, quantity: x.quantity, unit_price_cents: Number(x.retail_price_cents), line_total_cents: Number(x.retail_price_cents) * x.quantity }));
    const { data, error } = await supabase.rpc('complete_web_pos_sale', { p_customer_name: customer, p_payment_method: payment, p_paid_amount_cents: payment === 'CREDIT' ? 0 : total, p_items: items });
    if (error) setMessage(error.message);
    else {
      const sale = data as { bill_number?: string };
      setMessage(`Sale saved successfully — ${sale?.bill_number || 'Web bill'}`);
      setCart([]); setCustomer(''); await loadProducts();
    }
    setBusy(false);
  };

  return <main className="min-h-screen bg-slate-100 text-slate-900">
    <header className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-[#172554] px-4 py-3 text-white shadow-lg">
      <div className="flex items-center gap-3"><button onClick={() => router.push('/')} className="rounded-xl bg-white/10 p-2" aria-label="Back"><ArrowLeft /></button><div><h1 className="font-black">Frency World Web POS</h1><p className="text-xs text-slate-300">Live Supabase billing & stock</p></div></div>
      <div className="rounded-xl bg-[#DB2777] px-3 py-2 text-sm font-black">{money(total)}</div>
    </header>
    <div className="mx-auto grid max-w-7xl gap-4 p-4 lg:grid-cols-[1fr_390px]">
      <section className="space-y-3">
        <label className="flex items-center gap-2 rounded-2xl border bg-white px-4 py-3 shadow-sm"><Search className="text-slate-400"/><input autoFocus value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search name, SKU or scan barcode..." className="w-full bg-transparent outline-none"/></label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{visible.map((p)=><button key={p.id} onClick={()=>add(p)} disabled={Number(p.stock_qty)<=0} className="min-h-32 rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-pink-300 disabled:opacity-45"><div className="font-extrabold leading-tight">{p.name}</div>{p.name_si && <div className="mt-1 text-xs text-slate-500">{p.name_si}</div>}<div className="mt-4 font-black text-[#DB2777]">{money(Number(p.retail_price_cents))}</div><div className="mt-1 text-xs font-semibold text-slate-500">Stock: {p.stock_qty}</div></button>)}</div>
      </section>
      <aside className="h-fit rounded-3xl border bg-white p-4 shadow-xl lg:sticky lg:top-20">
        <h2 className="flex items-center gap-2 text-lg font-black text-[#172554]"><ShoppingCart/> Current Bill <span className="ml-auto text-sm text-slate-400">{cart.length} items</span></h2>
        <div className="my-4 max-h-[42vh] space-y-2 overflow-auto">{!cart.length && <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-slate-400">Select a product to start billing</div>}{cart.map((x)=><div key={x.id} className="rounded-2xl bg-slate-50 p-3"><div className="flex justify-between gap-2"><div className="font-bold">{x.name}</div><button onClick={()=>setCart(cart.filter((i)=>i.id!==x.id))} className="text-red-500"><Trash2 size={17}/></button></div><div className="mt-2 flex items-center justify-between"><div className="flex items-center gap-2"><button onClick={()=>changeQty(x.id,-1)} className="rounded-lg border bg-white p-1"><Minus size={15}/></button><b>{x.quantity}</b><button onClick={()=>changeQty(x.id,1)} className="rounded-lg border bg-white p-1"><Plus size={15}/></button></div><b>{money(Number(x.retail_price_cents)*x.quantity)}</b></div></div>)}</div>
        <input value={customer} onChange={(e)=>setCustomer(e.target.value)} placeholder="Customer name (optional)" className="mb-3 w-full rounded-xl border px-3 py-2.5 outline-none focus:border-pink-500"/>
        <div className="mb-4 grid grid-cols-3 gap-2">{(['CASH','CARD','CREDIT'] as const).map((p)=><button key={p} onClick={()=>setPayment(p)} className={`rounded-xl py-2 text-xs font-black ${payment===p?'bg-[#172554] text-white':'bg-slate-100'}`}>{p}</button>)}</div>
        <div className="flex items-center justify-between border-t pt-4 text-xl font-black"><span>Total</span><span>{money(total)}</span></div>
        <button onClick={()=>void checkout()} disabled={!cart.length||busy} className="mt-4 w-full rounded-2xl bg-[#16A34A] py-4 font-black text-white shadow-lg disabled:opacity-50">{busy?'Saving Sale...':payment==='CREDIT'?'Complete Credit Sale':'Pay & Complete Sale'}</button>
        {message && <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm font-semibold text-blue-900">{message}</div>}
      </aside>
    </div>
  </main>;
}
