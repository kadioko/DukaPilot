"use client";

import { useState } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { api, formatTZS } from "@/lib/api";
import type { Lang } from "@/lib/i18n";
import { accountName } from "./accounts";

type Preview = { shopId: string; name: string; day: string; existing: number; suggested: Record<string, number>; version: string };
const assets = ["CASH", "BANK", "MOBILE", "INVENTORY", "RECEIVABLES", "EQUIPMENT"];
const liabilities = ["PAYABLES", "DEPOSITS", "LOANS", "TAX_DUE"];
const action = "rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary = "rounded-lg border border-gray-300 bg-white px-4 py-2 font-semibold disabled:opacity-50";

export default function OpeningWizard({ lang, shopId, onSaved }: { lang: Lang; shopId: string; onSaved: () => void }) {
  const sw = lang === "sw";
  const [preview, setPreview] = useState<Preview>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [credit, setCredit] = useState(false);
  const [review, setReview] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = (code: string) => Number(values[code] || 0) * (code === "PAYABLES" && credit ? -1 : 1);
  const sum = (codes: string[]) => codes.reduce((total, code) => total + amount(code), 0);
  const codes = [...assets, ...liabilities];
  const invalid = codes.some(code => !Number.isSafeInteger(amount(code)) || Math.abs(amount(code)) > 2147483647);

  async function load() {
    setBusy(true);
    setError("");
    try {
      const data = await api.get<Preview>("/journal/opening", lang);
      if (data.shopId !== shopId || !data.version) throw new Error(sw ? "Pakia tawi tena." : "Reload the branch.");
      setValues({});
      setPreview(data);
      setCredit(false);
      setChecked(false);
      setReview(Boolean(data.existing));
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); }
    finally { setBusy(false); }
  }

  async function enable() {
    if (!preview || !checked || invalid || busy || preview.shopId !== shopId) return;
    if (!window.confirm(sw ? "Washa kwa " + preview.name + " kuanzia sasa? Huwezi kuzima hapa."
      : "Start automatic posting for " + preview.name + " now? You cannot turn it off here.")) return;
    setBusy(true);
    setError("");
    try {
      const opening = preview.existing ? {} : Object.fromEntries(codes.map(code => [code, amount(code)]));
      await api.post("/journal/enable", { confirm: true, shopId, version: preview.version, opening }, lang);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : (sw ? "Jaribu tena" : "Please try again")); }
    finally { setBusy(false); }
  }

  return <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
    <h2 className="font-bold">{sw ? "Rekodi za mkono pekee" : "Manual entries only"}</h2>
    <p>{sw ? "Sawazisha vifaa vyote. Ukianza, mauzo mapya, manunuzi ya stoo, matumizi na malipo ya madeni yataandikwa hapa. Historia na pochi haviingii moja kwa moja."
      : "Sync all devices first. New sales, stock receipts, expenses and debt payments will post automatically. Past transactions and wallet activity stay separate."}</p>
    {!preview ? <button className={action} onClick={load} disabled={busy}>
      {sw ? "Sanidi uandikaji" : "Set up automatic posting"}</button> : <>
      <div className="flex flex-wrap justify-between gap-2 border-t border-amber-200 pt-3">
        <p className="font-semibold">{preview.name} · {preview.day}</p>
        <button className="underline" disabled={busy} onClick={() => { setPreview(undefined); setError(""); }}>{sw ? "Ghairi" : "Cancel setup"}</button>
      </div>
      {preview.existing > 0 ? <p>{sw
        ? "Tawi lina rekodi " + preview.existing + ". Kagua mizania na uweke marekebisho muhimu kabla ya kuanza. Hakuna salio litakaloongezwa tena."
        : "This branch has " + preview.existing + " journal entries. Check the trial balance and post any missing adjustments before activation. Existing balances will carry forward unchanged."}</p> : <>
        <h3 className="text-base font-bold">{review ? (sw ? "2. Hakiki salio" : "2. Check your balances") : (sw ? "1. Salio la mwanzo" : "1. Opening balances")}</h3>
        {!review && <p>{sw ? "Jaza salio leo kwa TZS. Sehemu tupu ni sifuri. Thibitisha mapendekezo. Thamani ya stoo inatumia bei ya kununua ya sasa."
          : "Enter today's verified balances in TZS. Blanks count as zero. Check each suggestion before using it. The stock estimate uses current buying prices."}</p>}
        {[assets, liabilities].map((group, i) => <fieldset key={i} className="min-w-0 rounded-lg bg-white p-3" disabled={busy}>
          <legend className="rounded-lg bg-white px-2 font-semibold">{accountName(i ? "LIABILITY" : "ASSET", sw)}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.map(code => {
              const hint = preview.suggested[code];
              const label = accountName(code, sw);
              return review ? <div key={code} className="flex flex-wrap justify-between gap-1"><span>{label}</span><strong>{formatTZS(amount(code))}</strong></div>
                : <div key={code} className="min-w-0">
                  <label>{label}<CurrencyInput className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-base"
                    placeholder="0" value={values[code] || ""} onChange={v => setValues(prev => ({ ...prev, [code]: v }))} /></label>
                  {code === "PAYABLES" && <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={credit} onChange={e => setCredit(e.target.checked)} />
                    {sw ? "Wasambazaji wanapaswa kunirudishia pesa" : "Suppliers owe me a refund"}</label>}
                  {hint !== undefined && hint !== 0 && (hint > 0 || code === "PAYABLES") &&
                    <button className="mt-1 text-left font-semibold text-brand-800 underline" onClick={() => {
                      if (code === "PAYABLES") setCredit(hint < 0);
                      setValues(prev => ({ ...prev, [code]: String(Math.abs(hint)) }));
                    }}>{sw ? "Tumia " : "Use "}{formatTZS(hint)}</button>}
                </div>;
            })}
          </div>
        </fieldset>)}
        {invalid ? <p role="alert">{sw ? "Kiwango cha juu kwa akaunti ni TZS 2,147,483,647." : "Maximum per account is TZS 2,147,483,647."}</p>
          : <div className="rounded-lg bg-white p-3">
            <p>{accountName("ASSET", sw)} · {formatTZS(sum(assets))}</p>
            <p>{accountName("LIABILITY", sw)} · {formatTZS(sum(liabilities))}</p>
            <p className="mt-1 font-bold">{accountName("CAPITAL", sw)} · {formatTZS(sum(assets) - sum(liabilities))}</p>
            <p className="mt-1 text-xs">{sw ? "Tofauti itawekwa kwenye mtaji, bila kubadilisha faida." : "The difference posts to owner capital and leaves profit unchanged."}</p>
          </div>}
      </>}
      {review && <label className="flex items-start gap-2 font-medium"><input type="checkbox" className="mt-1" disabled={busy} checked={checked} onChange={e => setChecked(e.target.checked)} />
        {sw ? "Nimehakiki salio la tawi hili na kusawazisha vifaa vyote." : "I verified this branch’s balances and synced all devices."}</label>}
      <div className="flex flex-wrap gap-2">
        {review && !preview.existing && <button className={secondary} disabled={busy} onClick={() => { setReview(false); setChecked(false); }}>{sw ? "Hariri" : "Edit balances"}</button>}
        {review ? <button className={action} disabled={busy || !checked || invalid} onClick={enable}>{sw ? "Washa kwa tawi hili" : "Enable for this branch"}</button>
          : <button className={action} disabled={busy || invalid} onClick={() => setReview(true)}>{sw ? "Hakiki salio" : "Review balances"}</button>}
      </div>
    </>}
    {error && <div role="alert" className="text-red-800">{error} {preview && <button onClick={load} disabled={busy} className="underline">{sw ? "Anza tena" : "Reload balances and restart"}</button>}</div>}
  </section>;
}
