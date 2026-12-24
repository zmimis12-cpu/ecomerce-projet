"use client";

import { useState, useTransition } from "react";
import { saveStores } from "@/lib/stores/actions";
import type { StoreConfig } from "@/lib/stores/config";

type Page = { slug: string; title: string; active: boolean };
const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";
const btn = "rounded-lg border px-3 py-1.5 text-xs hover:bg-muted";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-xs font-medium">{label}</span>{children}{hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}</label>;
}
function Box({ title, children, open }: { title: string; children: React.ReactNode; open?: boolean }) {
  return <details open={open} className="rounded-xl border bg-card"><summary className="cursor-pointer p-3 text-sm font-bold">{title}</summary><div className="space-y-3 border-t p-3">{children}</div></details>;
}

export function StoresEditor({ initial, pages }: { initial: StoreConfig[]; pages: Page[] }) {
  const [list, setList] = useState<StoreConfig[]>(initial);
  const [i, setI] = useState(0);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const s = list[i];
  const set = (patch: Partial<StoreConfig>) => setList((l) => l.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);

  function addStore() {
    const slug = prompt("Slug de la nouvelle boutique (lettres/chiffres/-)")?.trim().toLowerCase();
    if (!slug) return;
    const base = { ...list[0], slug, name: slug.toUpperCase(), domains: [], live: false, products: [], collections: [], faq: [], legal: [], specs: [], marquee: [], commitments: [], pixelId: "", tiktokPixelId: "", logo: "", heroImage: "" };
    setList([...list, base]); setI(list.length);
  }
  function save() {
    setMsg("");
    start(async () => { const r = await saveStores(JSON.stringify(list)); setMsg(r.success ? "✅ Enregistré (visible sous ~5 min)" : `❌ ${r.error}`); });
  }
  function rows<T extends object>(key: keyof StoreConfig, empty: T, fields: { k: keyof T & string; label: string; area?: boolean }[]) {
    const arr = ((s[key] as unknown) as T[]) ?? [];
    const upd = (n: T[]) => set({ [key]: n } as Partial<StoreConfig>);
    return (
      <div className="space-y-2">
        {arr.map((r, n) => (
          <div key={n} className="space-y-1 rounded-lg border p-2">
            {fields.map((f) => f.area
              ? <textarea key={f.k} className={inp} rows={3} placeholder={f.label} value={String((r as Record<string, unknown>)[f.k] ?? "")} onChange={(e) => upd(arr.map((x, m) => (m === n ? { ...x, [f.k]: e.target.value } : x)))} />
              : <input key={f.k} className={inp} placeholder={f.label} value={String((r as Record<string, unknown>)[f.k] ?? "")} onChange={(e) => upd(arr.map((x, m) => (m === n ? { ...x, [f.k]: e.target.value } : x)))} />)}
            <button type="button" className={btn} onClick={() => upd(arr.filter((_, m) => m !== n))}>Supprimer</button>
          </div>
        ))}
        <button type="button" className={btn} onClick={() => upd([...arr, empty])}>+ Ajouter</button>
      </div>
    );
  }
  const move = (n: number, d: number) => { const a = [...s.products]; const t = n + d; if (t < 0 || t >= a.length) return; [a[n], a[t]] = [a[t], a[n]]; set({ products: a }); };
  const unlisted = pages.filter((p) => !s.products.includes(p.slug));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {list.map((x, k) => <button key={x.slug} type="button" onClick={() => setI(k)} className={`rounded-full border px-3 py-1 text-sm ${k === i ? "bg-primary text-primary-foreground" : ""}`}>{x.name}</button>)}
        <button type="button" className={btn} onClick={addStore}>+ Nouvelle boutique</button>
        <a className={btn} href={`/s/${s.slug}`} target="_blank" rel="noreferrer">👁 Aperçu</a>
      </div>

      <Box title="Général" open>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Nom de la marque"><input className={inp} value={s.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Sous-titre"><input className={inp} value={s.tagline} onChange={(e) => set({ tagline: e.target.value })} /></Field>
          <Field label="Domaines (un par ligne)" hint="Doit aussi être dans Vercel (Domains) + STORE_HOSTS"><textarea className={inp} rows={2} value={s.domains.join("\n")} onChange={(e) => set({ domains: lines(e.target.value).map((d) => d.toLowerCase()) })} /></Field>
          <Field label="Langue"><select className={inp} value={s.lang} onChange={(e) => set({ lang: e.target.value as "ar" | "fr" })}><option value="ar">العربية (RTL)</option><option value="fr">Français</option></select></Field>
          <Field label="WhatsApp (212…)"><input className={inp} value={s.whatsapp ?? ""} onChange={(e) => set({ whatsapp: e.target.value })} /></Field>
          <Field label="Logo (URL image, vide = horloge + nom)"><input className={inp} value={s.logo ?? ""} onChange={(e) => set({ logo: e.target.value })} /></Field>
          <Field label="Pixel Meta de la marque" hint="Jamais celui de Hajtek"><input className={inp} value={s.pixelId ?? ""} onChange={(e) => set({ pixelId: e.target.value.trim() })} /></Field>
          <Field label="Pixel TikTok (optionnel)"><input className={inp} value={s.tiktokPixelId ?? ""} onChange={(e) => set({ tiktokPixelId: e.target.value.trim() })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={s.live} onChange={(e) => set({ live: e.target.checked })} /> En ligne (indexable, public sur le domaine)</label>
      </Box>

      <Box title="Couleurs">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {(["bg", "fg", "accent", "muted", "line"] as const).map((k) => (
            <Field key={k} label={{ bg: "Fond", fg: "Texte", accent: "Accent", muted: "Texte discret", line: "Traits" }[k]}>
              <div className="flex gap-1"><input type="color" value={s.theme[k]} onChange={(e) => set({ theme: { ...s.theme, [k]: e.target.value } })} /><input className={inp} value={s.theme[k]} onChange={(e) => set({ theme: { ...s.theme, [k]: e.target.value } })} /></div>
            </Field>
          ))}
        </div>
      </Box>

      <Box title="Produits (montres) — ordre d'affichage">
        <div className="space-y-1">
          {s.products.length === 0 && <p className="text-xs text-muted-foreground">Aucun produit. Crée la landing page (modèle SHOP) puis ajoute-la ici.</p>}
          {s.products.map((slug, n) => (
            <div key={slug} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
              <span className="flex-1">{pages.find((p) => p.slug === slug)?.title ?? slug} <code className="text-xs text-muted-foreground">{slug}</code>{pages.find((p) => p.slug === slug)?.active === false && <b className="ml-1 text-xs text-red-600">LP inactive</b>}</span>
              <button type="button" className={btn} onClick={() => move(n, -1)}>↑</button><button type="button" className={btn} onClick={() => move(n, 1)}>↓</button>
              <button type="button" className={btn} onClick={() => set({ products: s.products.filter((x) => x !== slug) })}>Retirer</button>
            </div>
          ))}
        </div>
        <Field label="Ajouter un produit (landing page)">
          <select className={inp} value="" onChange={(e) => e.target.value && set({ products: [...s.products, e.target.value] })}>
            <option value="">— choisir —</option>
            {unlisted.map((p) => <option key={p.slug} value={p.slug}>{p.title} ({p.slug}){p.active ? "" : " — inactive"}</option>)}
          </select>
        </Field>
      </Box>

      <Box title="Collections (filtres du catalogue)">
        <p className="text-xs text-muted-foreground">Slug = identifiant du filtre. « Produits » = slugs séparés par virgule.</p>
        {rows<{ slug: string; name: string; text: string; image: string; products: string[] }>("collections", { slug: "", name: "", text: "", image: "", products: [] }, [{ k: "slug", label: "slug (ex. classique)" }, { k: "name", label: "Nom" }, { k: "text", label: "Texte court" }, { k: "image", label: "Image (URL)" }])}
        {s.collections.map((c, n) => (
          <Field key={n} label={`Produits de « ${c.name || c.slug} »`}><input className={inp} value={c.products.join(",")} onChange={(e) => set({ collections: s.collections.map((x, m) => (m === n ? { ...x, products: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) } : x)) })} /></Field>
        ))}
      </Box>

      <Box title="Accueil : bandeau, hero, textes">
        <Field label="Bandeau du haut (vide = livraison · paiement)"><input className={inp} value={s.announcement ?? ""} onChange={(e) => set({ announcement: e.target.value })} /></Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Sur-titre (eyebrow)"><input className={inp} value={s.eyebrow ?? ""} onChange={(e) => set({ eyebrow: e.target.value })} /></Field>
          <Field label="2e bouton du hero"><input className={inp} value={s.heroCta2 ?? ""} onChange={(e) => set({ heroCta2: e.target.value })} /></Field>
          <Field label="Titre du hero"><input className={inp} value={s.heroTitle ?? ""} onChange={(e) => set({ heroTitle: e.target.value })} /></Field>
          <Field label="Image du hero (URL)"><input className={inp} value={s.heroImage ?? ""} onChange={(e) => set({ heroImage: e.target.value })} /></Field>
        </div>
        <Field label="Texte du hero"><textarea className={inp} rows={2} value={s.heroText ?? ""} onChange={(e) => set({ heroText: e.target.value })} /></Field>
        <Field label="Notes (livraison / paiement)">
          <div className="grid gap-2 md:grid-cols-2"><input className={inp} value={s.deliveryNote} onChange={(e) => set({ deliveryNote: e.target.value })} /><input className={inp} value={s.paymentNote} onChange={(e) => set({ paymentNote: e.target.value })} /></div>
        </Field>
        <Field label="Histoire de la marque (vide = masquée)"><textarea className={inp} rows={4} value={s.story ?? ""} onChange={(e) => set({ story: e.target.value })} /></Field>
        <Field label="Produit à la une (slug, vide = masqué)"><input className={inp} value={s.featured ?? ""} onChange={(e) => set({ featured: e.target.value })} /></Field>
        <Field label="Bandeau défilant (un mot par ligne, vide = masqué)"><textarea className={inp} rows={3} value={s.marquee.join("\n")} onChange={(e) => set({ marquee: lines(e.target.value) })} /></Field>
      </Box>

      <Box title="Chiffres / caractéristiques VÉRIFIÉS (vide = masqués)">{rows<{ v: string; l: string }>("specs", { v: "", l: "" }, [{ k: "v", label: "Valeur (ex. 2 ans)" }, { k: "l", label: "Libellé (ex. Garantie)" }])}</Box>
      <Box title="Engagements">{rows<{ t: string; d: string }>("commitments", { t: "", d: "" }, [{ k: "t", label: "Titre" }, { k: "d", label: "Description", area: true }])}</Box>
      <Box title="FAQ">{rows<{ q: string; a: string }>("faq", { q: "", a: "" }, [{ k: "q", label: "Question" }, { k: "a", label: "Réponse", area: true }])}</Box>
      <Box title="Pages légales (/infos/<slug>)">{rows<{ slug: string; title: string; body: string }>("legal", { slug: "", title: "", body: "" }, [{ k: "slug", label: "slug (ex. livraison)" }, { k: "title", label: "Titre" }, { k: "body", label: "Texte", area: true }])}</Box>

      <div className="sticky bottom-2 flex items-center gap-3 rounded-xl border bg-card p-3">
        <button type="button" disabled={pending} onClick={save} className="rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">{pending ? "…" : "Enregistrer"}</button>
        <span className="text-sm">{msg}</span>
      </div>
    </div>
  );
}
