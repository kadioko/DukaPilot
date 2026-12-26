"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Layers, Plus, Search, Trash2, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { api, formatTZS } from "@/lib/api";
import { CurrencyInput } from "@/components/ui/CurrencyInput";

type Lang = "en" | "sw";
type Size = { id: string; variantSize: string; variantColour: string; currentStock: number; isActive: boolean; sku: string | null };
type Design = { id: string; name: string; sellingPrice: number; products: Size[] };
type Result = { enabled: boolean; designs: Design[]; total: number };
type Item = { id: string; name: string; sku?: string; currentStock: number; sellingPrice: number; variantGroupId?: string; isInternalUse?: boolean; batchTracked?: boolean; wholesalePrice?: number | null; promotionPrice?: number | null };
type Draft = { key: string; size: string; colour: string; quantity: string; buyingPrice: string; link: boolean; item?: Item };
const field = "min-h-10 w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-semibold disabled:opacity-50";
const blank = (): Draft => ({ key: crypto.randomUUID(), size: "", colour: "", quantity: "0", buyingPrice: "", link: false });

function ProductPicker({ lang, price, selected, onPick }: { lang: Lang; price: string; selected?: Item; onPick: (item?: Item) => void }) {
  const sw = lang === "sw";
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<Item[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (selected || search.trim().length < 2) return;
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const query = new URLSearchParams({ search: search.trim(), limit: "15", usage: "FOR_SALE" });
        const data = await api.get<{ products: Item[] }>(`/products?${query}`, lang);
        if (!cancelled) setProducts(data.products.filter((item) => !item.variantGroupId && !item.isInternalUse && !item.batchTracked && item.wholesalePrice == null && item.promotionPrice == null && item.sellingPrice === Number(price)));
      } catch { if (!cancelled) setError(true); }
    }, 250);
    return () => { cancelled = true; clearTimeout(timeout); };
  }, [search, selected, lang, price]);
  if (selected) return <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>{selected.name}</strong><button type="button" className={button} onClick={() => onPick(undefined)}>{sw ? "Badili" : "Change"}</button></div>;
  return <div className="space-y-1">
    <label className="grid gap-1 text-xs font-medium">{sw ? "Tafuta bidhaa yenye bei hii" : "Find an existing item at this price"}<input type="search" className={field} value={search} onChange={(event) => { setSearch(event.target.value); setProducts([]); setError(false); }} /></label>
    {error && <p role="alert" className="text-xs text-red-700">{sw ? "Utafutaji umeshindikana." : "Could not search products."}</p>}
    {products.map((item) => <button type="button" key={item.id} onClick={() => onPick(item)} className="block min-h-9 w-full rounded-md border border-gray-200 px-2 text-left text-sm hover:bg-brand-50">{item.name}{item.sku ? ` · ${item.sku}` : ""}</button>)}
  </div>;
}

function DesignForm({ lang, design, enabled, close, onSaved }: { lang: Lang; design?: Design; enabled: boolean; close: () => void; onSaved: () => void }) {
  const sw = lang === "sw";
  const [name, setName] = useState(design?.name ?? "");
  const [price, setPrice] = useState(design ? String(design.sellingPrice) : "");
  const [rows, setRows] = useState<Draft[]>(() => design ? [] : [blank()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const retry = useRef<{ fingerprint: string; key: string } | null>(null);
  const setRow = (key: string, values: Partial<Draft>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...values } : row));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    if (price === "" || rows.some((row) => row.link ? !row.item : row.buyingPrice === "" || row.quantity === "")) {
      setError(sw ? "Jaza bei, gharama na idadi au chagua bidhaa iliyopo." : "Enter prices and quantities, or select an existing item for each linked size.");
      return;
    }
    const data = { name: name.trim(), sellingPrice: Number(price), variants: rows.map((row) => ({
      size: row.size, colour: row.colour, ...(row.link ? { productId: row.item?.id } : { quantity: Number(row.quantity), buyingPrice: Number(row.buyingPrice) }),
    })) };
    const fingerprint = JSON.stringify(data);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      if (design) await api.patch(`/products/designs/${design.id}`, data, lang);
      else await api.post("/products/designs", { ...data, requestKey: retry.current.key }, lang);
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : (sw ? "Imeshindikana kuhifadhi." : "Could not save the design.")); }
    finally { busy.current = false; setSaving(false); }
  }
  return <form className="space-y-3 border-t border-gray-200 pt-3" onSubmit={save}>
    <fieldset disabled={saving} className="grid min-w-0 gap-3">
      {!design && <label className="grid gap-1 text-sm font-medium">{sw ? "Jina la muundo" : "Design name"}<input required maxLength={80} className={field} value={name} onChange={(event) => setName(event.target.value)} /></label>}
      <label className="grid gap-1 text-sm font-medium">{sw ? "Bei ya kuuza kwa jozi (TZS)" : "Shared selling price per pair (TZS)"}<CurrencyInput className={field} value={price} onChange={setPrice} /></label>
      {rows.map((row, index) => <fieldset key={row.key} className="rounded-md border border-gray-200 p-3">
        <legend className="px-1 text-xs font-semibold">{sw ? "Saizi" : "Size"} {index + 1}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium">{sw ? "Saizi" : "Size"}<input required maxLength={24} value={row.size} onChange={(event) => setRow(row.key, { size: event.target.value })} className={field} /></label>
          <label className="grid gap-1 text-xs font-medium">{sw ? "Rangi (hiari)" : "Colour (optional)"}<input maxLength={32} value={row.colour} onChange={(event) => setRow(row.key, { colour: event.target.value })} className={field} /></label>
          <label className="flex min-h-9 items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={row.link} onChange={(event) => setRow(row.key, { link: event.target.checked, item: undefined })} />{sw ? "Unganisha bidhaa iliyopo" : "Link existing inventory item"}</label>
          {row.link ? <div className="sm:col-span-2"><ProductPicker lang={lang} price={price} selected={row.item} onPick={(item) => setRow(row.key, { item })} /></div> : <>
            <label className="grid gap-1 text-xs font-medium">{sw ? "Jozi za kuanzia" : "Opening pairs"}<input required type="number" min="0" step="1" max="2147483647" value={row.quantity} onChange={(event) => setRow(row.key, { quantity: event.target.value })} className={field} /></label>
            <label className="grid gap-1 text-xs font-medium">{sw ? "Gharama kwa jozi (TZS)" : "Cost per pair (TZS)"}<CurrencyInput className={field} value={row.buyingPrice} onChange={(buyingPrice) => setRow(row.key, { buyingPrice })} /></label>
          </>}
          <div><button type="button" title={sw ? "Ondoa saizi" : "Remove size"} aria-label={sw ? "Ondoa saizi" : "Remove size"} className={button} disabled={!design && rows.length === 1} onClick={() => setRows((current) => current.filter((entry) => entry.key !== row.key))}><Trash2 className="h-4 w-4" /></button></div>
        </div>
      </fieldset>)}
      {enabled && (design?.products.length ?? 0) + rows.length < 50 && <button type="button" className={`${button} justify-self-start`} onClick={() => setRows((current) => [...current, blank()])}><Plus className="h-4 w-4" />{sw ? "Ongeza saizi" : "Add size"}</button>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={`${button} border-brand-700 bg-brand-700 text-white`}>{saving ? (sw ? "Inahifadhi..." : "Saving...") : (sw ? "Hifadhi" : "Save design")}</button>
        <button type="button" className={button} onClick={close}>{sw ? "Ghairi" : "Cancel"}</button>
      </div>
    </fieldset>
  </form>;
}

export default function ProductDesigns({ lang, onSaved }: { lang: Lang; onSaved: () => void }) {
  const sw = lang === "sw";
  const [data, setData] = useState<Result | null>(null);
  const [target, setTarget] = useState<Design | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ search, page: String(page) });
      api.get<Result>(`/products/designs?${query}`, lang).then((result) => {
        if (active) { setData(result); setError(""); }
      }).catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : (sw ? "Imeshindikana kupakia." : "Could not load designs."));
      });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [lang, sw, search, page, revision]);
  if (!data?.enabled && !data?.total && !search && !target) return null;
  return <section className="space-y-3 border-b border-gray-200 pb-4" aria-label={sw ? "Miundo ya bidhaa" : "Product designs"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4" />{sw ? "Miundo ya bidhaa" : "Product designs"}</h2>
      {data?.enabled && !target && <button type="button" className={button} onClick={() => setTarget("new")}><Plus className="h-4 w-4" />{sw ? "Muundo mpya" : "New design"}</button>}
    </div>
    {target ? <DesignForm key={target === "new" ? "new" : target.id} lang={lang} design={target === "new" ? undefined : target} enabled={data?.enabled === true} close={() => setTarget(null)} onSaved={() => {
      setTarget(null); setRevision((value) => value + 1); onSaved();
    }} /> : <>
      {(Boolean(data?.total) || search) && <label className="flex max-w-sm items-center gap-2"><Search className="h-4 w-4 shrink-0" /><input type="search" className={field} aria-label={sw ? "Tafuta miundo" : "Find designs"} placeholder={sw ? "Tafuta miundo" : "Find designs"} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {data?.designs.map((design) => <details key={design.id} className="border-b border-gray-100 py-2">
        <summary className="cursor-pointer text-sm font-semibold">{design.name} · {design.products.reduce((total, item) => total + item.currentStock, 0)} {sw ? "zipo" : "on hand"} · {formatTZS(design.sellingPrice)}</summary>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">{design.products.map((item) => <span key={item.id} className="rounded-md border border-gray-200 px-2 py-1">{item.variantSize}{item.variantColour ? ` / ${item.variantColour}` : ""}: {item.currentStock}{!item.isActive ? (sw ? " (imezimwa)" : " (inactive)") : ""}</span>)}</div>
        <button type="button" className={`${button} mt-2`} onClick={() => setTarget(design)}><Pencil className="h-4 w-4" />{sw ? "Hariri muundo" : "Edit design"}</button>
      </details>)}
      {Boolean(data && (page > 1 || data.total > 20)) && <div className="flex items-center gap-2">
        <button type="button" className={button} aria-label={sw ? "Ukurasa uliopita" : "Previous page"} disabled={page <= 1} onClick={() => setPage((n) => n - 1)}><ChevronLeft className="h-4 w-4" /></button>
        <span className="text-sm">{page}</span>
        <button type="button" className={button} aria-label={sw ? "Ukurasa unaofuata" : "Next page"} disabled={page * 20 >= (data?.total ?? 0)} onClick={() => setPage((n) => n + 1)}><ChevronRight className="h-4 w-4" /></button>
      </div>}
    </>}
  </section>;
}
