// Config des boutiques indépendantes (marques) — même backend / même base que Hajtek.
// Stockée dans app_settings.stores (JSON, éditable) : aucune migration. Cache mémoire 5 min.
import { supabaseAdmin } from "@/lib/supabase/admin";

export interface StoreConfig {
  slug: string;
  /** "mt" = design MONTRELIYA (fourni), "classic" = design générique */
  design?: "mt" | "classic";
  name: string;
  tagline: string;
  /** false = noindex, pas de domaine public (prévisualisation seulement) */
  live: boolean;
  domains: string[];
  theme: { bg: string; fg: string; accent: string; muted: string; line: string };
  logo?: string;
  heroImage?: string;
  heroTitle?: string;
  heroText?: string;
  whatsapp?: string;
  /** Pixel Meta PROPRE à la marque (jamais celui de Hajtek) */
  pixelId?: string;
  tiktokPixelId?: string;
  /** slugs de landing_pages (produits) vendus dans cette boutique, dans l'ordre */
  products: string[];
  /** Langue de l'interface : ar (RTL) ou fr (LTR) */
  lang: "ar" | "fr";
  /** Bandeau du haut (vide = livraison · paiement) */
  announcement?: string;
  eyebrow?: string;
  heroCta2?: string;
  /** Tuiles de caractéristiques vérifiées (ex. {v:"2 ans", l:"Garantie"}) — masquées si vide */
  specs: { v: string; l: string }[];
  /** Mots du bandeau défilant (vide = masqué) */
  marquee: string[];
  collections: { slug: string; name: string; text?: string; image?: string; products: string[] }[];
  featured?: string;
  commitments: { t: string; d: string }[];
  story?: string;
  faq: { q: string; a: string }[];
  legal: { slug: string; title: string; body: string }[];
  deliveryNote: string;
  paymentNote: string;
}

export const DEFAULT_STORE: StoreConfig = {
  slug: "watch",
  design: "mt",
  name: "MONTRELIYA",
  tagline: "Montres",
  live: false,
  domains: ["montreliya.com", "www.montreliya.com"],
  theme: { bg: "#F5F3EE", fg: "#141414", accent: "#B89B65", muted: "#6B6860", line: "#E4DFD5" },
  products: [],
  lang: "fr", specs: [], marquee: [],
  collections: [{ slug: "homme", name: "Homme", products: [] }, { slug: "femme", name: "Femme", products: [] }, { slug: "couple", name: "Couple", products: [] }],
  commitments: [], faq: [],
  legal: [
    { slug: "faq", title: "Questions fréquentes", body: "Comment fonctionne le paiement ?\nLe paiement se fait en espèces à la livraison (COD), directement au livreur.\n\nFaut-il créer un compte pour commander ?\nNon, la commande se fait directement depuis la fiche produit." },
    { slug: "livraison", title: "Livraison & Retours", body: "Livraison partout au Maroc, paiement à la livraison.\nLes délais, tarifs et conditions de retour seront précisés par notre équipe lors de la confirmation de votre commande par téléphone." },
    { slug: "contact", title: "Contact", body: "Pour toute question sur votre commande, contactez-nous sur WhatsApp ou répondez à l'appel de confirmation de notre équipe." },
    { slug: "confidentialite", title: "Politique de confidentialité", body: "Les informations saisies lors d'une commande (nom, téléphone, ville, adresse) sont utilisées uniquement pour traiter et livrer votre commande et vous contacter à ce sujet. Elles ne sont pas revendues." },
    { slug: "cgv", title: "Conditions générales de vente", body: "Les commandes sont confirmées par téléphone puis livrées au Maroc avec paiement en espèces à la réception. Les conditions détaillées (délais, retours, garantie) seront publiées avec le catalogue définitif." },
  ],
  eyebrow: "Collection 2026 · Maroc",
  heroTitle: "L'élégance horlogère, accessible au quotidien.",
  heroText: "Des montres sélectionnées pour homme, femme et couple. Commandez en 30 secondes et payez à la livraison.",
  deliveryNote: "Livraison partout au Maroc",
  paymentNote: "Paiement à la livraison",
};

let cache: { at: number; list: StoreConfig[] } | null = null;

export async function getStores(): Promise<StoreConfig[]> {
  if (cache && Date.now() - cache.at < 300_000) return cache.list;
  // Aperçu LOCAL uniquement (jamais défini sur Vercel) : STORE_PREVIEW_JSON remplace la config
  if (process.env.STORE_PREVIEW_JSON && process.env.NODE_ENV !== "development" && process.env.VERCEL !== "1") {
    try { const raw = JSON.parse(process.env.STORE_PREVIEW_JSON) as Partial<StoreConfig>[]; return raw.map((x) => ({ ...DEFAULT_STORE, ...x, theme: { ...DEFAULT_STORE.theme, ...(x.theme ?? {}) } })); } catch { /* ignore */ }
  }
  let list: StoreConfig[] = [];
  try {
    const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "stores").maybeSingle();
    const raw = (data as { value?: unknown } | null)?.value;
    if (Array.isArray(raw)) {
      list = (raw as Partial<StoreConfig>[]).filter((s) => s && typeof s.slug === "string").map((s) => ({
        ...DEFAULT_STORE, ...s, theme: { ...DEFAULT_STORE.theme, ...(s.theme ?? {}) },
        domains: Array.isArray(s.domains) ? s.domains : [], products: Array.isArray(s.products) ? s.products : [],
        specs: Array.isArray(s.specs) ? s.specs : [], marquee: Array.isArray(s.marquee) ? s.marquee : [], collections: Array.isArray(s.collections) ? s.collections : [],
        commitments: Array.isArray(s.commitments) ? s.commitments : [], faq: Array.isArray(s.faq) ? s.faq : [], legal: Array.isArray(s.legal) ? s.legal : [],
      }));
    }
  } catch { /* garde le cache précédent si la base répond mal */ if (cache) return cache.list; }
  if (!list.length) list = [DEFAULT_STORE];
  cache = { at: Date.now(), list };
  return list;
}

export async function getStore(slug: string): Promise<StoreConfig | null> {
  return (await getStores()).find((s) => s.slug === slug) ?? null;
}

/** STORE_HOSTS="montre.ma:watch,www.montre.ma:watch" (variable d'env Vercel) → slug de la boutique pour un host */
export function storeSlugForHost(host: string | null | undefined): string | null {
  const h = (host ?? "").toLowerCase().replace(/:\d+$/, "");
  if (!h) return null;
  for (const pair of (process.env.STORE_HOSTS ?? "").split(",")) {
    const [d, s] = pair.split(":").map((x) => x.trim().toLowerCase());
    if (d && s && d === h) return s;
  }
  return null;
}

/** Préfixe des liens : "" sur le domaine de la marque, /s/<slug> en prévisualisation */
export const base = (s: { slug: string; live: boolean; domains: string[] }) => (s.live && s.domains.length ? "" : `/s/${s.slug}`);
