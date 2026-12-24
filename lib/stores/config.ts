// Config des boutiques indépendantes (marques) — même backend / même base que Hajtek.
// Stockée dans app_settings.stores (JSON, éditable) : aucune migration. Cache mémoire 5 min.
import { supabaseAdmin } from "@/lib/supabase/admin";

export interface StoreConfig {
  slug: string;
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
  deliveryNote: string;
  paymentNote: string;
}

export const DEFAULT_STORE: StoreConfig = {
  slug: "watch",
  name: "MARQUE",
  tagline: "Montres",
  live: false,
  domains: [],
  theme: { bg: "#f6f3ee", fg: "#161513", accent: "#7a5c2e", muted: "#6b6760", line: "#d9d3c7" },
  products: [],
  deliveryNote: "التوصيل لجميع مدن المغرب",
  paymentNote: "الدفع عند الاستلام",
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
