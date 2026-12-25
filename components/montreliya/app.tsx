'use client';
import React, { useState, useEffect, useMemo, useRef, createContext, useContext } from 'react';
import {
  Menu,
  X,
  Search,
  ShoppingBag,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Play,
  Check,
  SlidersHorizontal,
  Plus,
  Minus,
  Trash2,
} from 'lucide-react';

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export type CategoryKey = 'all' | 'homme' | 'femme' | 'couple' | 'nouveautes' | 'promotions';

export type WatchStyle = 'Classique' | 'Chronographe' | 'Minimaliste' | 'Maille Milanaise' | 'Cuir';

export interface ProductVariant {
  id: string;
  name: string;
  colorHex: string;
  secondaryHex?: string;
  image: string;
}

interface ProductSpecs {
  boitier?: string;
  diametre?: string;
  verre?: string;
  mouvement?: string;
  bracelet?: string;
  etancheite?: string;
  garantie?: string;
}

export interface Product {
  demo?: boolean;
  id: string;
  slug: string;
  name: string;
  category: 'homme' | 'femme' | 'couple';
  style: WatchStyle;
  price: number; // MAD
  originalPrice?: number; // MAD (only when on real promotion)
  isNew?: boolean;
  isBestSeller?: boolean;
  isPromo?: boolean;
  inStock: boolean;
  shortDescription: string;
  description: string;
  benefits: string[];
  specs: ProductSpecs;
  gallery: string[];
  variants: ProductVariant[];
}

interface CartItem {
  key: string; // productId + variantId
  product: Product;
  variant: ProductVariant;
  quantity: number;
}

interface OrderConfirmation {
  orderNumber: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  items: { name: string; variant: string; qty: number; price: number }[];
  subtotal: number;
  shipping: number;
  total: number;
  date: string;
}

export type RouteView =
  | { page: 'home' }
  | { page: 'collection'; category: CategoryKey }
  | { page: 'product'; productId: string }
  | { page: 'checkout' }
  | { page: 'info' };

// ============================================================================
// DATA: MOROCCAN CITIES & PRODUCTS
// ============================================================================

const MOROCCAN_CITIES = [
  'Casablanca',
  'Rabat',
  'Marrakech',
  'Tanger',
  'Fès',
  'Meknès',
  'Agadir',
  'Oujda',
  'Kénitra',
  'Tétouan',
  'Salé',
  'Mohammedia',
  'El Jadida',
  'Autre ville',
];

const SHIPPING_THRESHOLD = 400;
const SHIPPING_FEE = 0; // livraison gratuite (validé)

const CATEGORY_META: Record<CategoryKey, { title: string; subtitle: string }> = {
  all: {
    title: 'Toute la collection',
    subtitle: 'Montres pour homme, femme et coffrets couple. Livraison rapide partout au Maroc.',
  },
  homme: {
    title: 'Montres Homme',
    subtitle: 'Chronographes, classiques et minimalistes pensés pour le quotidien.',
  },
  femme: {
    title: 'Montres Femme',
    subtitle: 'Formats équilibrés, mailles milanaises fines et teintes champagne.',
  },
  couple: {
    title: 'Montres Couple',
    subtitle: 'Coffrets duo assortis livrés dans leur double écrin rigide.',
  },
  nouveautes: {
    title: 'Nouveautés',
    subtitle: 'Les derniers modèles ajoutés au catalogue MONTRELIYA.',
  },
  promotions: {
    title: 'Promotions',
    subtitle: 'Sélection de montres et coffrets à tarif réduit, paiement à la livraison.',
  },
};

const StoreCtx = createContext<{ pixelId?: string; tiktokPixelId?: string }>({});
function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

const formatMAD = (value: number) => `${value.toLocaleString('fr-FR')} MAD`;

// ============================================================================
// OFFICIAL BRAND LOGO (EXACT RECREATION IN CRISP INLINE SVG)
// ============================================================================

const MontreliyaLogo: React.FC<{ variant?: 'dark' | 'light'; className?: string }> = ({
  variant = 'dark',
  className = 'h-7 w-auto',
}) => {
  const strokeColor = variant === 'dark' ? '#141414' : '#F5F3EE';
  const textColor = variant === 'dark' ? '#141414' : '#F5F3EE';

  return (
    <svg
      viewBox="0 0 265 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="MONTRELIYA"
      role="img"
    >
      {/* Circular watch dial */}
      <circle cx="22" cy="22" r="17.5" stroke={strokeColor} strokeWidth="2.5" />
      {/* 4 cardinal hour ticks: 12, 3, 6, 9 */}
      <line x1="22" y1="7.5" x2="22" y2="11.5" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
      <line x1="36.5" y1="22" x2="32.5" y2="22" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
      <line x1="22" y1="36.5" x2="22" y2="32.5" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
      <line x1="7.5" y1="22" x2="11.5" y2="22" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
      {/* Champagne gold hands angled at ~10:10 */}
      <line x1="22" y1="22" x2="14.2" y2="16.2" stroke="#B89B65" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="22" y1="22" x2="30.6" y2="14.2" stroke="#B89B65" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="22" cy="22" r="2.2" fill="#B89B65" />
      {/* Bold uppercase geometric wordmark */}
      <text
        x="52"
        y="30.5"
        fill={textColor}
        style={{
          fontFamily: "'Plus Jakarta Sans', 'Helvetica Neue', Arial, sans-serif",
          fontWeight: 800,
          fontSize: '25px',
          letterSpacing: '0.06em',
        }}
      >
        MONTRELIYA
      </text>
    </svg>
  );
};

// ============================================================================
// REUSABLE COMPONENTS
// ============================================================================

const ProductCard: React.FC<{
  product: Product;
  onSelect: (productId: string) => void;
}> = ({ product, onSelect }) => {
  const [activeVariantIdx, setActiveVariantIdx] = useState(0);
  const currentVariant = product.variants[activeVariantIdx] || product.variants[0];

  return (
    <article className="group flex flex-col bg-transparent">
      <button
        type="button"
        onClick={() => onSelect(product.id)}
        className="relative aspect-[4/5] w-full overflow-hidden bg-white border border-[var(--color-border)] text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-carbon)]"
      >
        <img
          src={currentVariant.image}
          alt={`${product.name} — ${currentVariant.name}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        {!product.inStock && (
          <span className="absolute top-2.5 left-2.5 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[10px] tracking-[0.12em] uppercase px-2 py-1 font-medium">
            Rupture
          </span>
        )}
        {product.inStock && product.isPromo && product.originalPrice && (
          <span className="absolute top-2.5 left-2.5 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[10px] tracking-[0.12em] uppercase px-2 py-1 font-medium">
            -{Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)}%
          </span>
        )}
      </button>

      <div className="pt-3 flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelect(product.id)}
            className="text-left text-[14px] font-medium text-[var(--color-carbon)] leading-snug hover:text-[var(--color-gold)] transition-colors"
          >
            {product.name}
          </button>
        </div>

        <p className="text-[11px] uppercase tracking-[0.1em] text-[var(--color-muted)]">
          {product.category === 'couple' ? 'Coffret Couple' : `Montre ${product.category}`} · {product.style}
        </p>

        <div className="flex items-center justify-between pt-0.5">
          <div className="flex items-baseline gap-2">
            <span className="text-[14px] font-semibold text-[var(--color-carbon)]">
              {formatMAD(product.price)}
            </span>
            {product.originalPrice && (
              <span className="text-[12px] text-[var(--color-muted)] line-through">
                {formatMAD(product.originalPrice)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5" aria-label="Coloris disponibles">
            {product.variants.map((v, idx) => (
              <button
                key={v.id}
                type="button"
                title={v.name}
                aria-label={`Voir la variante ${v.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveVariantIdx(idx);
                }}
                className={`h-3.5 w-3.5 border transition-colors ${
                  idx === activeVariantIdx
                    ? 'border-[var(--color-carbon)] ring-1 ring-[var(--color-carbon)] ring-offset-1 ring-offset-[var(--color-offwhite)]'
                    : 'border-[var(--color-border)]'
                }`}
                style={{ backgroundColor: v.colorHex }}
              />
            ))}
          </div>
        </div>
      </div>
    </article>
  );
};

// ============================================================================
// EXPRESS COD CHECKOUT FORM (Reusable inline on PDP & dedicated /checkout)
// ============================================================================

const CODCheckoutForm: React.FC<{
  items: { product: Product; variant: ProductVariant; quantity: number }[];
  onUpdateQty?: (idx: number, delta: number) => void;
  onOrderSuccess: (order: OrderConfirmation) => void;
  compact?: boolean;
  title?: string;
}> = ({ items, onUpdateQty, onOrderSuccess, compact = false, title = 'Commander — Paiement à la livraison' }) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const store = useContext(StoreCtx);
  const hasDemo = items.some((i) => i.product.demo);

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
    [items]
  );
  const shipping = subtotal === 0 || subtotal >= SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const total = subtotal + shipping;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || fullName.trim().length < 3) {
      setError('Veuillez indiquer votre nom complet.');
      return;
    }
    const cleanPhone = phone.replace(/\s+/g, '');
    if (!/^(\+212|0)[5-7]\d{8}$/.test(cleanPhone) && cleanPhone.length < 9) {
      setError('Veuillez saisir un numéro de téléphone marocain valide (ex. 06 12 34 56 78).');
      return;
    }
    if (city.trim().length < 2) {
      setError('Veuillez écrire votre ville.');
      return;
    }
    if (!address.trim() || address.trim().length < 6) {
      setError('Veuillez préciser votre adresse de livraison (quartier, rue, numéro).');
      return;
    }
    if (items.length === 0) {
      setError('Votre sélection est vide.');
      return;
    }

    setError(null);
    if (hasDemo) {
      setError('Produit de démonstration : la commande n’est pas disponible pour le moment.');
      return;
    }
    setBusy(true);
    try {
      const first = items[0];
      const qs = new URLSearchParams(window.location.search);
      const tracking: Record<string, string> = {};
      for (const k of ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_campaign', 'hz_adset', 'hz_ad']) {
        const v = qs.get(k);
        if (v) tracking[k] = v.slice(0, 200);
      }
      const cr = (qs.get('cr') || '').toUpperCase();
      const others = items.slice(1).map((i) => `${i.quantity}× ${i.product.name} (${i.variant.name})`).join(' + ');
      const notes = [`Variante : ${first.variant.name}`, others ? `Autres articles du panier : ${others}` : ''].filter(Boolean).join(' — ');
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: fullName.trim(),
          customer_phone: phone.trim(),
          customer_city: city.trim(),
          customer_address: address.trim(),
          quantity: first.quantity,
          product_id: first.product.id,
          product_slug: first.product.slug,
          notes,
          wa_consent: true,
          meta_pixel_id: store.pixelId ?? null,
          meta_fbp: readCookie('_fbp'),
          meta_fbc: readCookie('_fbc'),
          tiktok_pixel_id: store.tiktokPixelId ?? null,
          tiktok_ttp: readCookie('_ttp'),
          tiktok_ttclid: qs.get('ttclid'),
          creative_code: /^[A-Z0-9_-]{1,20}$/.test(cr) ? cr : null,
          ...(Object.keys(tracking).length ? { tracking } : {}),
        }),
      });
      const data = (await res.json()) as { success: boolean; orderNumber?: string; isDuplicate?: boolean; blocked?: boolean; errors?: Record<string, string>; error?: string };
      if (!data.success) {
        setError(Object.values(data.errors ?? {})[0] || data.error || 'Une erreur est survenue, veuillez réessayer.');
        return;
      }
      const orderNumber = data.orderNumber || 'MTR';
      if (!data.blocked) {
        const w = window as unknown as { fbq?: (...a: unknown[]) => void };
        w.fbq?.('track', 'Lead', { value: total, currency: 'MAD', content_name: first.product.name }, { eventID: `lead_${orderNumber}` });
        if (!data.isDuplicate) w.fbq?.('track', 'Purchase', { value: total, currency: 'MAD', content_name: first.product.name, content_ids: [first.product.id], content_type: 'product' }, { eventID: `purchase_${orderNumber}` });
      }
      onOrderSuccess({
        orderNumber,
        fullName: fullName.trim(),
        phone: phone.trim(),
        city,
        address: address.trim(),
        items: items.map((i) => ({ name: i.product.name, variant: i.variant.name, qty: i.quantity, price: i.product.price })),
        subtotal,
        shipping,
        total,
        date: new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }),
      });
    } catch {
      setError('Erreur réseau, veuillez réessayer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`bg-white border border-[var(--color-border)] ${compact ? 'p-4 sm:p-6' : 'p-5 sm:p-8'}`}
      noValidate
    >
      <div className="border-b border-[var(--color-border)] pb-3 mb-5">
        <h3 className="font-serif text-[22px] sm:text-[26px] leading-tight text-[var(--color-carbon)] font-medium">
          {title}
        </h3>
        <p className="text-[12px] text-[var(--color-muted)] mt-1">
          Aucun compte requis. Vous payez en espèces uniquement à la réception.
        </p>
      </div>

      {/* Selected items summary */}
      <div className="space-y-3 mb-5 pb-4 border-b border-[var(--color-border)]">
        {items.map((item, idx) => (
          <div key={`${item.product.id}-${item.variant.id}`} className="flex items-center gap-3">
            <img
              src={item.variant.image}
              alt={item.product.name}
              className="w-14 h-16 object-cover border border-[var(--color-border)] shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-medium text-[var(--color-carbon)] truncate">
                {item.product.name}
              </p>
              <p className="text-[11px] text-[var(--color-muted)] truncate">{item.variant.name}</p>
              <p className="text-[13px] font-semibold text-[var(--color-carbon)] mt-0.5">
                {formatMAD(item.product.price * item.quantity)}
              </p>
            </div>
            {onUpdateQty && (
              <div className="flex items-center border border-[var(--color-border)] h-8">
                <button
                  type="button"
                  aria-label="Diminuer la quantité"
                  onClick={() => onUpdateQty(idx, -1)}
                  className="w-7 h-full flex items-center justify-center text-[var(--color-carbon)] hover:bg-[var(--color-offwhite)]"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-7 text-center text-[12px] font-medium">{item.quantity}</span>
                <button
                  type="button"
                  aria-label="Augmenter la quantité"
                  onClick={() => onUpdateQty(idx, 1)}
                  className="w-7 h-full flex items-center justify-center text-[var(--color-carbon)] hover:bg-[var(--color-offwhite)]"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor="cod-name" className="block text-[11px] uppercase tracking-[0.1em] text-[var(--color-carbon)] font-medium mb-1.5">
            Nom complet *
          </label>
          <input
            id="cod-name"
            type="text"
            required
            placeholder="Ex. Youssef Benali"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full h-12 px-3.5 bg-white border border-[var(--color-border)] text-[14px] text-[var(--color-carbon)] placeholder:text-[#9E9A91] focus:outline-none focus:border-[var(--color-carbon)]"
          />
        </div>

        <div>
          <label htmlFor="cod-phone" className="block text-[11px] uppercase tracking-[0.1em] text-[var(--color-carbon)] font-medium mb-1.5">
            Numéro de téléphone *
          </label>
          <input
            id="cod-phone"
            type="tel"
            required
            inputMode="tel"
            placeholder="06 XX XX XX XX"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full h-12 px-3.5 bg-white border border-[var(--color-border)] text-[14px] text-[var(--color-carbon)] placeholder:text-[#9E9A91] focus:outline-none focus:border-[var(--color-carbon)]"
          />
        </div>

        <div>
          <label htmlFor="cod-city" className="block text-[11px] uppercase tracking-[0.1em] text-[var(--color-carbon)] font-medium mb-1.5">
            Ville *
          </label>
          <input
            id="cod-city"
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Écrivez votre ville"
            autoComplete="address-level2"
            className="w-full h-12 px-3.5 bg-white border border-[var(--color-border)] text-[14px] text-[var(--color-carbon)] placeholder:text-[#9E9A91] focus:outline-none focus:border-[var(--color-carbon)]"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="cod-address" className="block text-[11px] uppercase tracking-[0.1em] text-[var(--color-carbon)] font-medium mb-1.5">
            Adresse de livraison *
          </label>
          <textarea
            id="cod-address"
            rows={2}
            required
            placeholder="Quartier, boulevard/rue, immeuble ou repère..."
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full p-3.5 bg-white border border-[var(--color-border)] text-[14px] text-[var(--color-carbon)] placeholder:text-[#9E9A91] focus:outline-none focus:border-[var(--color-carbon)] resize-none"
          />
        </div>
      </div>

      {/* Totals */}
      <div className="mt-5 pt-4 border-t border-[var(--color-border)] space-y-2 text-[13px]">
        <div className="flex justify-between text-[var(--color-muted)]">
          <span>Sous-total</span>
          <span>{formatMAD(subtotal)}</span>
        </div>
        <div className="flex justify-between text-[var(--color-muted)]">
          <span>Livraison (24h–48h)</span>
          <span className={shipping === 0 ? 'text-[var(--color-stock)] font-medium' : ''}>
            {shipping === 0 ? 'Gratuite' : formatMAD(shipping)}
          </span>
        </div>
        <div className="flex justify-between items-baseline pt-2 border-t border-[var(--color-border)] text-[var(--color-carbon)]">
          <span className="font-medium text-[14px]">Total à payer à la livraison</span>
          <span className="font-semibold text-[18px]">{formatMAD(total)}</span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 p-3 border border-[#9E3A3A] bg-[#FDF6F6] text-[#7D2929] text-[13px]"
        >
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy || hasDemo}
        className="disabled:opacity-60 mt-5 w-full h-[54px] bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#262626] transition-colors cursor-pointer"
      >
        {hasDemo ? 'Bientôt disponible' : busy ? 'Envoi en cours…' : 'Confirmer la commande — Paiement à la livraison'}
      </button>

      <p className="text-[11px] text-[var(--color-muted)] text-center mt-3">
        Confirmation téléphonique ou WhatsApp avant expédition. Vérification autorisée à la réception.
      </p>
    </form>
  );
};

// ============================================================================
// ORDER CONFIRMATION SCREEN
// ============================================================================

const OrderConfirmationView: React.FC<{
  order: OrderConfirmation;
  onContinue: () => void;
}> = ({ order, onContinue }) => (
  <section className="max-w-2xl mx-auto px-4 py-12 sm:py-20">
    <div className="bg-white border border-[var(--color-border)] p-6 sm:p-10">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-9 h-9 bg-[var(--color-stock)] text-white flex items-center justify-center shrink-0">
          <Check className="w-5 h-5" />
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-muted)]">
            Commande enregistrée
          </p>
          <h1 className="font-serif text-[28px] sm:text-[34px] leading-tight text-[var(--color-carbon)]">
            Merci, {order.fullName}.
          </h1>
        </div>
      </div>

      <p className="text-[14px] text-[var(--color-muted)] leading-relaxed mb-6">
        Votre commande <strong className="text-[var(--color-carbon)]">{order.orderNumber}</strong> a bien été transmise à notre équipe de Casablanca. Nous vous contacterons très prochainement par téléphone ou WhatsApp pour confirmer l’expédition.
      </p>

      <div className="border-t border-b border-[var(--color-border)] py-4 space-y-2 text-[13px] mb-6">
        <div className="flex justify-between">
          <span className="text-[var(--color-muted)]">Référence</span>
          <span className="font-semibold text-[var(--color-carbon)]">{order.orderNumber}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--color-muted)]">Téléphone</span>
          <span className="text-[var(--color-carbon)]">{order.phone}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--color-muted)]">Ville</span>
          <span className="text-[var(--color-carbon)]">{order.city}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-[var(--color-muted)] shrink-0">Adresse</span>
          <span className="text-[var(--color-carbon)] text-right">{order.address}</span>
        </div>
      </div>

      <div className="space-y-2 mb-6">
        <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--color-muted)]">Articles</p>
        {order.items.map((item, i) => (
          <div key={i} className="flex justify-between text-[13px]">
            <span>
              {item.qty}× {item.name} ({item.variant})
            </span>
            <span className="font-medium">{formatMAD(item.price * item.qty)}</span>
          </div>
        ))}
        <div className="flex justify-between pt-3 border-t border-[var(--color-border)] text-[15px] font-semibold">
          <span>Total à régler à la livraison</span>
          <span>{formatMAD(order.total)}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onContinue}
        className="w-full h-12 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#262626] transition-colors"
      >
        Retour à la boutique
      </button>
    </div>
  </section>
);

// ============================================================================
// MAIN APPLICATION
// ============================================================================

export function MontreliyaApp({ products, pixelId, tiktokPixelId, initialRoute }: { products: Product[]; pixelId?: string; tiktokPixelId?: string; initialRoute?: RouteView }) {
  const PRODUCTS = products;
  const [route, setRoute] = useState<RouteView>(initialRoute ?? { page: 'home' });
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmedOrder, setConfirmedOrder] = useState<OrderConfirmation | null>(null);

  // Filters state for collection pages & home catalog
  const [priceFilter, setPriceFilter] = useState<'all' | 'under350' | '350to500' | 'over500'>('all');
  const [styleFilter, setStyleFilter] = useState<WatchStyle | 'all'>('all');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [sortBy, setSortBy] = useState<'relevance' | 'price-asc' | 'price-desc' | 'newest'>('relevance');
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);

  // PDP State
  const [activeVariantIdx, setActiveVariantIdx] = useState(0);
  const [activeGalleryIdx, setActiveGalleryIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);
  const [showVideoOverlay, setShowVideoOverlay] = useState(false);
  const [openAccordion, setOpenAccordion] = useState<string | null>('shipping');

  // Animations : apparition au scroll, ombre du header
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('mt-in'); io.unobserve(e.target); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    const scan = () => {
      document.querySelectorAll<HTMLElement>('main section, main article, main h2, main form, footer').forEach((el, i) => {
        if (el.dataset.rv) return; el.dataset.rv = '1';
        if (el.closest('.fixed')) return;
        el.classList.add('mt-rv'); el.style.setProperty('--mt-d', `${(i % 4) * 90}ms`); io.observe(el);
      });
    };
    scan();
    const mo = new MutationObserver(scan); mo.observe(document.body, { childList: true, subtree: true });
    const onScroll = () => document.querySelector('header')?.classList.toggle('mt-scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    return () => { io.disconnect(); mo.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);
  const checkoutSectionRef = useRef<HTMLDivElement | null>(null);

  const navigate = (nextRoute: RouteView) => {
    setConfirmedOrder(null);
    setRoute(nextRoute);
    setIsMobileMenuOpen(false);
    setIsSearchOpen(false);
    setShowVideoOverlay(false);
    setActiveVariantIdx(0);
    setActiveGalleryIdx(0);
    setPdpQty(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Prevent body scroll when overlays are open
  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen || isCartOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileMenuOpen, isCartOpen]);

  const cartCount = useMemo(() => cart.reduce((acc, i) => acc + i.quantity, 0), [cart]);
  const cartSubtotal = useMemo(() => cart.reduce((acc, i) => acc + i.product.price * i.quantity, 0), [cart]);

  const addToCart = (product: Product, variant: ProductVariant, quantity: number, openDrawer = true) => {
    const key = `${product.id}__${variant.id}`;
    setCart((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) =>
          item.key === key ? { ...item, quantity: item.quantity + quantity } : item
        );
      }
      return [...prev, { key, product, variant, quantity }];
    });
    if (openDrawer) setIsCartOpen(true);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const removeFromCart = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  // Filtered products
  const getFilteredProducts = (category: CategoryKey) => {
    let list = PRODUCTS.filter((p) => {
      if (category === 'homme' && p.category !== 'homme') return false;
      if (category === 'femme' && p.category !== 'femme') return false;
      if (category === 'couple' && p.category !== 'couple') return false;
      if (category === 'nouveautes' && !p.isNew) return false;
      if (category === 'promotions' && !p.isPromo) return false;

      if (priceFilter === 'under350' && p.price >= 350) return false;
      if (priceFilter === '350to500' && (p.price < 350 || p.price > 500)) return false;
      if (priceFilter === 'over500' && p.price <= 500) return false;

      if (styleFilter !== 'all' && p.style !== styleFilter) return false;
      if (onlyInStock && !p.inStock) return false;
      return true;
    });

    if (sortBy === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
    if (sortBy === 'newest') list = [...list].sort((a, b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0));

    return list;
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return PRODUCTS.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.style.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const activeProduct =
    route.page === 'product' ? PRODUCTS.find((p) => p.id === route.productId) || PRODUCTS[0] : null;

  const activeVariant = activeProduct
    ? activeProduct.variants[activeVariantIdx] || activeProduct.variants[0]
    : null;

  const handleOrderSuccess = (order: OrderConfirmation, clearCart = false) => {
    setConfirmedOrder(order);
    if (clearCart) setCart([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToInlineCheckout = () => {
    checkoutSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ========================================================================
  // RENDER
  // ========================================================================

  return (
    <StoreCtx.Provider value={{ pixelId, tiktokPixelId }}>
    <div className="min-h-screen flex flex-col bg-[var(--color-offwhite)] text-[var(--color-carbon)] overflow-x-clip">
      {/* Design Tokens & Fonts */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

        :root {
          --color-carbon: #141414;
          --color-gold: #B89B65;
          --color-offwhite: #F5F3EE;
          --color-white: #FFFFFF;
          --color-border: #E4DFD5;
          --color-muted: #6B6860;
          --color-stock: #2E6F4E;
        }

        html, body {
          background-color: var(--color-offwhite);
          color: var(--color-carbon);
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
          -webkit-font-smoothing: antialiased;
        }

        .font-serif {
          font-family: 'Cormorant Garamond', Georgia, serif;
        }


        html { scroll-behavior: smooth; }
        @keyframes mtFadeUp { from { opacity: 0; transform: translateY(22px); } to { opacity: 1; transform: none; } }
        @keyframes mtFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes mtSlideR { from { transform: translateX(100%); } to { transform: none; } }
        @keyframes mtSlideL { from { transform: translateX(-100%); } to { transform: none; } }
        @keyframes mtZoom { from { transform: scale(1.08); } to { transform: scale(1); } }
        @keyframes mtBump { 0%,100% { transform: scale(1); } 50% { transform: scale(1.35); } }
        @keyframes mtLine { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .mt-rv { opacity: 0; transform: translateY(22px); transition: opacity .8s cubic-bezier(.2,.7,.2,1), transform .8s cubic-bezier(.2,.7,.2,1); transition-delay: var(--mt-d, 0ms); will-change: opacity, transform; }
        .mt-rv.mt-in { opacity: 1; transform: none; }
        main > :first-child img:first-of-type, main section:first-of-type > img:first-child { animation: mtZoom 2.4s cubic-bezier(.2,.7,.2,1) both; }
        main h1 { animation: mtFadeUp .9s cubic-bezier(.2,.7,.2,1) both; }
        main a, main button { transition: background-color .25s ease, color .25s ease, border-color .25s ease, transform .25s ease, opacity .25s ease; }
        main button:active { transform: scale(.98); }
        article img, main a img { transition: transform .9s cubic-bezier(.2,.7,.2,1); }
        article:hover img, main a:hover > img { transform: scale(1.05); }
        div.fixed.inset-0 { animation: mtFade .28s ease both; }
        div.fixed.inset-0 > div { animation: mtSlideL .38s cubic-bezier(.2,.7,.2,1) both; }
        div.fixed.inset-0.justify-end > div { animation-name: mtSlideR; }
        header { transition: box-shadow .3s ease, background-color .3s ease; }
        header.mt-scrolled { box-shadow: 0 6px 24px rgba(20,20,20,.08); }
        header span.absolute { animation: mtBump .45s ease; }
        @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } .mt-rv { opacity: 1; transform: none; } html { scroll-behavior: auto; } }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>

      {/* 1. TOP ANNOUNCEMENT BAR */}
      <div className="bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-center text-[11px] sm:text-[12px] tracking-[0.04em] py-2 px-3">
        Livraison gratuite au Maroc · Paiement à la livraison (COD)
      </div>

      {/* 2. STICKY HEADER */}
      <header className="sticky top-0 z-40 bg-[#F5F3EE]/95 border-b border-[var(--color-border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Left: Mobile menu button + Logo */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden p-2 -ml-2 text-[var(--color-carbon)]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => navigate({ page: 'home' })}
              aria-label="Accueil MONTRELIYA"
              className="flex items-center shrink-0"
            >
              <MontreliyaLogo variant="dark" className="h-6 sm:h-7 w-auto" />
            </button>
          </div>

          {/* Desktop Center Navigation */}
          <nav className="hidden lg:flex items-center gap-7 text-[12px] uppercase tracking-[0.1em] font-medium">
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', category: 'homme' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'collection' && route.category === 'homme' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Homme
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', category: 'femme' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'collection' && route.category === 'femme' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Femme
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', category: 'couple' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'collection' && route.category === 'couple' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Couple
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', category: 'nouveautes' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'collection' && route.category === 'nouveautes' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Nouveautés
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'collection', category: 'promotions' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'collection' && route.category === 'promotions' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Promotions
            </button>
            <button
              type="button"
              onClick={() => navigate({ page: 'info' })}
              className={`hover:text-[var(--color-gold)] transition-colors ${
                route.page === 'info' ? 'text-[var(--color-gold)]' : ''
              }`}
            >
              Livraison & FAQ
            </button>
          </nav>

          {/* Right: Search & Cart */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setIsSearchOpen((v) => !v)}
              aria-label="Rechercher une montre"
              className="p-2 text-[var(--color-carbon)] hover:text-[var(--color-gold)] transition-colors"
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              aria-label={`Ouvrir le panier (${cartCount} articles)`}
              className="p-2 relative text-[var(--color-carbon)] hover:text-[var(--color-gold)] transition-colors flex items-center gap-1.5"
            >
              <ShoppingBag className="w-5 h-5" />
              {cartCount > 0 && (
                <span className="text-[10px] font-semibold bg-[var(--color-carbon)] text-[var(--color-offwhite)] min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Live Search Bar Dropdown */}
        {isSearchOpen && (
          <div className="border-t border-[var(--color-border)] bg-white">
            <div className="max-w-3xl mx-auto px-4 py-4">
              <div className="flex items-center gap-2 border-b border-[var(--color-carbon)] pb-2">
                <Search className="w-4 h-4 text-[var(--color-muted)]" />
                <input
                  type="text"
                  autoFocus
                  placeholder="Rechercher un modèle, un style (ex. Chrono, Anfa, Couple)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full text-[14px] bg-transparent focus:outline-none text-[var(--color-carbon)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsSearchOpen(false);
                  }}
                  aria-label="Fermer la recherche"
                  className="p-1 text-[var(--color-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {searchQuery.trim() && (
                <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-[var(--color-border)]">
                  {searchResults.length === 0 ? (
                    <p className="py-4 text-[13px] text-[var(--color-muted)]">
                      Aucun résultat pour « {searchQuery} ».
                    </p>
                  ) : (
                    searchResults.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => navigate({ page: 'product', productId: p.id })}
                        className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-[var(--color-offwhite)] px-1"
                      >
                        <img
                          src={p.variants[0].image}
                          alt={p.name}
                          className="w-12 h-14 object-cover border border-[var(--color-border)]"
                        />
                        <div className="flex-1">
                          <p className="text-[13px] font-medium text-[var(--color-carbon)]">{p.name}</p>
                          <p className="text-[11px] text-[var(--color-muted)] uppercase tracking-[0.08em]">
                            {p.category} · {p.style}
                          </p>
                        </div>
                        <span className="text-[13px] font-semibold">{formatMAD(p.price)}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1">
        {confirmedOrder ? (
          <OrderConfirmationView
            order={confirmedOrder}
            onContinue={() => navigate({ page: 'home' })}
          />
        ) : route.page === 'home' ? (
          /* ======================== HOMEPAGE ======================== */
          <>
            {/* HERO */}
            <section className="border-b border-[var(--color-border)]">
              <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12">
                <div className="lg:col-span-6 order-2 lg:order-1 px-4 sm:px-8 lg:px-12 py-10 sm:py-14 lg:py-24 flex flex-col justify-center">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-[var(--color-gold)] font-semibold mb-3">
                    MONTRELIYA — Maroc
                  </p>
                  <h1 className="font-serif text-[36px] sm:text-[48px] lg:text-[56px] leading-[1.08] text-[var(--color-carbon)] font-medium">
                    L’élégance horlogère, accessible au Maroc.
                  </h1>
                  <p className="mt-4 text-[15px] text-[var(--color-muted)] max-w-md leading-relaxed">
                    Montres pour homme et femme sélectionnées pour leur fiabilité et leurs lignes sobres. Paiement à la livraison partout au Maroc.
                  </p>
                  <div className="mt-7 flex flex-col sm:flex-row gap-3 sm:items-center">
                    <button
                      type="button"
                      onClick={() => navigate({ page: 'collection', category: 'all' })}
                      className="h-[52px] px-7 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#262626] transition-colors flex items-center justify-center gap-2"
                    >
                      Découvrir la collection
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate({ page: 'collection', category: 'homme' })}
                      className="h-[52px] px-6 border border-[var(--color-carbon)] text-[var(--color-carbon)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-white transition-colors"
                    >
                      Montres Homme
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-6 order-1 lg:order-2 relative aspect-[4/3] sm:aspect-[16/10] lg:aspect-auto lg:min-h-[560px] bg-white overflow-hidden">
                  <img
                    src="https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=1400&q=85"
                    alt="Montre chronographe MONTRELIYA en gros plan"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </section>

            {/* COLLECTIONS GRID */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
              <div className="flex items-end justify-between mb-6">
                <h2 className="font-serif text-[28px] sm:text-[34px] text-[var(--color-carbon)] leading-none">
                  Collections
                </h2>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', category: 'all' })}
                  className="text-[12px] uppercase tracking-[0.1em] border-b border-[var(--color-carbon)] pb-0.5 hover:text-[var(--color-gold)] hover:border-[var(--color-gold)]"
                >
                  Tout voir
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
                {[
                  {
                    key: 'homme' as CategoryKey,
                    label: 'Montres Homme',
                    img: 'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=800&q=80',
                  },
                  {
                    key: 'femme' as CategoryKey,
                    label: 'Montres Femme',
                    img: 'https://images.unsplash.com/photo-1548171915-e79a380a2a4b?auto=format&fit=crop&w=800&q=80',
                  },
                  {
                    key: 'couple' as CategoryKey,
                    label: 'Montres Couple',
                    img: 'https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=800&q=80',
                  },
                  {
                    key: 'nouveautes' as CategoryKey,
                    label: 'Nouveautés',
                    img: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=800&q=80',
                  },
                ].map((col) => (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => navigate({ page: 'collection', category: col.key })}
                    className="group relative aspect-[3/4] overflow-hidden border border-[var(--color-border)] bg-white text-left"
                  >
                    <img
                      src={col.img}
                      alt={col.label}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-[#141414]/80 text-[var(--color-offwhite)] px-3.5 py-3 flex items-center justify-between">
                      <span className="text-[12px] sm:text-[13px] font-medium tracking-[0.04em]">
                        {col.label}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[var(--color-gold)]" />
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* NOUVEAUTÉS (horizontal scroll on mobile, 4-col grid on desktop) */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 border-t border-[var(--color-border)]">
              <div className="flex items-end justify-between mb-6">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-1">
                    Arrivages
                  </p>
                  <h2 className="font-serif text-[28px] sm:text-[34px] leading-none">Nouveautés</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', category: 'nouveautes' })}
                  className="text-[12px] uppercase tracking-[0.1em] border-b border-[var(--color-carbon)] pb-0.5"
                >
                  Voir plus
                </button>
              </div>
              <div className="flex lg:grid lg:grid-cols-4 gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory">
                {PRODUCTS.filter((p) => p.isNew).map((product) => (
                  <div key={product.id} className="w-[74vw] sm:w-[44vw] lg:w-auto shrink-0 snap-start">
                    <ProductCard
                      product={product}
                      onSelect={(id) => navigate({ page: 'product', productId: id })}
                    />
                  </div>
                ))}
              </div>
            </section>

            {/* DELIVERY & COD TRUST STRIP */}
            <section className="border-y border-[var(--color-border)] bg-white my-10">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-8 divide-y md:divide-y-0 md:divide-x divide-[var(--color-border)]">
                <div className="md:pr-8">
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-2">
                    01 · Paiement sécurisé
                  </p>
                  <h3 className="font-serif text-[24px] text-[var(--color-carbon)] mb-1.5">
                    Paiement à la livraison
                  </h3>
                  <p className="text-[13px] text-[var(--color-muted)] leading-relaxed">
                    Réglez votre commande en espèces uniquement lors de la réception de votre colis.
                  </p>
                </div>
                <div className="pt-6 md:pt-0 md:px-8">
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-2">
                    02 · Expédition Maroc
                  </p>
                  <h3 className="font-serif text-[24px] text-[var(--color-carbon)] mb-1.5">
                    Livraison rapide 24h–48h
                  </h3>
                  <p className="text-[13px] text-[var(--color-muted)] leading-relaxed">
                    Expédition vers Casablanca, Rabat, Marrakech, Tanger, Fès et l’ensemble des villes du Maroc.
                  </p>
                </div>
                <div className="pt-6 md:pt-0 md:pl-8">
                  <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-2">
                    03 · Sérénité
                  </p>
                  <h3 className="font-serif text-[24px] text-[var(--color-carbon)] mb-1.5">
                    Échange simple 7 jours
                  </h3>
                  <p className="text-[13px] text-[var(--color-muted)] leading-relaxed">
                    Vérifiez votre montre avant de payer. Assistance directe par WhatsApp et téléphone.
                  </p>
                </div>
              </div>
            </section>

            {/* MEILLEURES VENTES */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
              <div className="flex items-end justify-between mb-6">
                <h2 className="font-serif text-[28px] sm:text-[34px] leading-none">
                  Meilleures ventes
                </h2>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', category: 'all' })}
                  className="text-[12px] uppercase tracking-[0.1em] border-b border-[var(--color-carbon)] pb-0.5"
                >
                  Catalogue complet
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                {PRODUCTS.filter((p) => p.isBestSeller).map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={(id) => navigate({ page: 'product', productId: id })}
                  />
                ))}
              </div>
            </section>

            {/* EDITORIAL BANNER — DUO COUPLE / PROMOTIONS */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
              <div className="grid grid-cols-1 lg:grid-cols-12 border border-[var(--color-border)] bg-[var(--color-carbon)] text-[var(--color-offwhite)]">
                <div className="lg:col-span-6 aspect-[16/10] lg:aspect-auto overflow-hidden">
                  <img
                    src="https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=1200&q=80"
                    alt="Coffret Duo Heritage Couple MONTRELIYA"
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="lg:col-span-6 p-7 sm:p-12 flex flex-col justify-center">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--color-gold)] font-semibold mb-3">
                    Coffrets Duo
                  </p>
                  <h2 className="font-serif text-[32px] sm:text-[40px] leading-[1.1] font-medium">
                    Duo Heritage Couple — 629 MAD
                  </h2>
                  <p className="mt-3 text-[14px] text-[#C9C5BC] leading-relaxed max-w-md">
                    Deux montres assorties (40mm et 34mm) livrées dans leur double écrin rigide. Livraison gratuite incluse partout au Maroc.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => navigate({ page: 'product', productId: 'duo-heritage-couple' })}
                      className="h-12 px-6 bg-[var(--color-gold)] text-[var(--color-carbon)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#c6aa76] transition-colors"
                    >
                      Voir le coffret
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate({ page: 'collection', category: 'promotions' })}
                      className="h-12 px-6 border border-[#52504A] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:border-[var(--color-offwhite)] transition-colors"
                    >
                      Toutes les promotions
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </>
        ) : route.page === 'collection' ? (
          /* ======================== COLLECTION PAGE ======================== */
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
            {/* Breadcrumb */}
            <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--color-muted)] mb-4 flex items-center gap-1.5">
              <button type="button" onClick={() => navigate({ page: 'home' })} className="hover:text-[var(--color-carbon)]">
                Accueil
              </button>
              <span>/</span>
              <span className="text-[var(--color-carbon)]">{CATEGORY_META[route.category].title}</span>
            </div>

            <div className="border-b border-[var(--color-border)] pb-6 mb-6">
              <h1 className="font-serif text-[34px] sm:text-[42px] leading-tight text-[var(--color-carbon)]">
                {CATEGORY_META[route.category].title}
              </h1>
              <p className="text-[14px] text-[var(--color-muted)] mt-1.5 max-w-xl">
                {CATEGORY_META[route.category].subtitle}
              </p>
            </div>

            {/* Category quick tabs */}
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-4 mb-2">
              {(['all', 'homme', 'femme', 'couple', 'nouveautes', 'promotions'] as CategoryKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigate({ page: 'collection', category: key })}
                  className={`h-9 px-4 text-[11px] uppercase tracking-[0.1em] font-medium border shrink-0 transition-colors ${
                    route.category === key
                      ? 'bg-[var(--color-carbon)] text-[var(--color-offwhite)] border-[var(--color-carbon)]'
                      : 'bg-white text-[var(--color-carbon)] border-[var(--color-border)] hover:border-[var(--color-carbon)]'
                  }`}
                >
                  {key === 'all' ? 'Tout' : CATEGORY_META[key].title.replace('Montres ', '')}
                </button>
              ))}
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-[var(--color-border)] mb-7">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsFilterDrawerOpen((v) => !v)}
                  className="flex items-center gap-2 text-[12px] uppercase tracking-[0.1em] font-medium text-[var(--color-carbon)]"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Filtres
                </button>
                <span className="text-[12px] text-[var(--color-muted)]">
                  {getFilteredProducts(route.category).length} modèle(s)
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="sort-select" className="text-[11px] uppercase tracking-[0.1em] text-[var(--color-muted)] hidden sm:inline">
                  Trier :
                </label>
                <select
                  id="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="h-9 px-2.5 bg-white border border-[var(--color-border)] text-[12px] text-[var(--color-carbon)] focus:outline-none"
                >
                  <option value="relevance">Pertinence</option>
                  <option value="price-asc">Prix croissant</option>
                  <option value="price-desc">Prix décroissant</option>
                  <option value="newest">Nouveautés</option>
                </select>
              </div>
            </div>

            {/* Expandable Filter Panel */}
            {isFilterDrawerOpen && (
              <div className="bg-white border border-[var(--color-border)] p-4 sm:p-6 mb-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] font-semibold mb-2">Prix (MAD)</p>
                  <div className="space-y-1.5 text-[13px]">
                    {[
                      { id: 'all', label: 'Tous les prix' },
                      { id: 'under350', label: 'Moins de 350 MAD' },
                      { id: '350to500', label: '350 – 500 MAD' },
                      { id: 'over500', label: 'Plus de 500 MAD' },
                    ].map((opt) => (
                      <label key={opt.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="price"
                          checked={priceFilter === opt.id}
                          onChange={() => setPriceFilter(opt.id as typeof priceFilter)}
                          className="accent-[var(--color-carbon)]"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] font-semibold mb-2">Style</p>
                  <select
                    value={styleFilter}
                    onChange={(e) => setStyleFilter(e.target.value as typeof styleFilter)}
                    className="w-full h-10 px-3 bg-white border border-[var(--color-border)] text-[13px]"
                  >
                    <option value="all">Tous les styles</option>
                    <option value="Classique">Classique</option>
                    <option value="Chronographe">Chronographe</option>
                    <option value="Minimaliste">Minimaliste</option>
                    <option value="Maille Milanaise">Maille Milanaise</option>
                    <option value="Cuir">Cuir</option>
                  </select>
                </div>

                <div className="flex flex-col justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.12em] font-semibold mb-2">Disponibilité</p>
                    <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlyInStock}
                        onChange={(e) => setOnlyInStock(e.target.checked)}
                        className="accent-[var(--color-carbon)]"
                      />
                      En stock uniquement
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPriceFilter('all');
                      setStyleFilter('all');
                      setOnlyInStock(false);
                    }}
                    className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--color-muted)] underline mt-4"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              </div>
            )}

            {/* Products Grid */}
            {getFilteredProducts(route.category).length === 0 ? (
              <div className="py-16 text-center border border-[var(--color-border)] bg-white">
                <p className="text-[15px] text-[var(--color-carbon)] mb-2">
                  Aucune montre ne correspond à ces critères.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPriceFilter('all');
                    setStyleFilter('all');
                    setOnlyInStock(false);
                  }}
                  className="text-[12px] uppercase tracking-[0.1em] underline text-[var(--color-gold)]"
                >
                  Afficher tous les modèles
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                {getFilteredProducts(route.category).map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={(id) => navigate({ page: 'product', productId: id })}
                  />
                ))}
              </div>
            )}
          </section>
        ) : route.page === 'product' && activeProduct && activeVariant ? (
          /* ======================== PRODUCT DETAIL PAGE ======================== */
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 pb-28 md:pb-16">
            {/* Breadcrumb */}
            <nav className="text-[11px] uppercase tracking-[0.1em] text-[var(--color-muted)] mb-5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button type="button" onClick={() => navigate({ page: 'home' })} className="hover:text-[var(--color-carbon)] shrink-0">
                Accueil
              </button>
              <span>/</span>
              <button
                type="button"
                onClick={() => navigate({ page: 'collection', category: activeProduct.category })}
                className="hover:text-[var(--color-carbon)] shrink-0"
              >
                {activeProduct.category === 'couple' ? 'Couple' : `Montres ${activeProduct.category}`}
              </button>
              <span>/</span>
              <span className="text-[var(--color-carbon)] truncate">{activeProduct.name}</span>
            </nav>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
              {/* Left: Gallery */}
              <div className="lg:col-span-6 space-y-3">
                <div className="relative aspect-[4/5] w-full bg-white border border-[var(--color-border)] overflow-hidden">
                  <img
                    src={activeProduct.gallery[activeGalleryIdx] || activeVariant.image}
                    alt={`${activeProduct.name} — ${activeVariant.name}`}
                    className="w-full h-full object-cover"
                  />

                  <button
                    type="button"
                    onClick={() => setShowVideoOverlay((v) => !v)}
                    className="absolute bottom-3 left-3 bg-[#141414]/90 text-[var(--color-offwhite)] text-[11px] uppercase tracking-[0.1em] px-3 py-2 flex items-center gap-2"
                  >
                    <Play className="w-3.5 h-3.5 text-[var(--color-gold)]" />
                    {showVideoOverlay ? 'Fermer la vidéo' : 'Vidéo produit'}
                  </button>

                  {showVideoOverlay && (
                    <div className="absolute inset-0 bg-[#141414]/90 flex flex-col items-center justify-center p-6 text-center text-[var(--color-offwhite)]">
                      <Play className="w-10 h-10 text-[var(--color-gold)] mb-3" />
                      <p className="font-serif text-[24px] mb-1">Aperçu vidéo — {activeProduct.name}</p>
                      <p className="text-[12px] text-[#C9C5BC] max-w-xs mb-5">
                        Vidéo de présentation macro (cadran, bracelet, fermoir) intégrée lors de la connexion au CRM.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowVideoOverlay(false)}
                        className="h-10 px-5 border border-[var(--color-offwhite)] text-[11px] uppercase tracking-[0.12em]"
                      >
                        Retour aux photos
                      </button>
                    </div>
                  )}
                </div>

                {/* Thumbnails */}
                <div className="grid grid-cols-4 gap-2">
                  {activeProduct.gallery.map((imgUrl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveGalleryIdx(idx);
                        setShowVideoOverlay(false);
                      }}
                      className={`aspect-square border overflow-hidden bg-white ${
                        activeGalleryIdx === idx
                          ? 'border-[var(--color-carbon)] ring-1 ring-[var(--color-carbon)]'
                          : 'border-[var(--color-border)]'
                      }`}
                    >
                      <img src={imgUrl} alt="" loading="lazy" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Right: Buy Box & Specs */}
              <div className="lg:col-span-6 flex flex-col">
                <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--color-gold)] font-semibold mb-1.5">
                  MONTRELIYA · {activeProduct.style}
                </p>
                <h1 className="font-serif text-[32px] sm:text-[40px] leading-[1.1] text-[var(--color-carbon)] font-medium">
                  {activeProduct.name}
                </h1>

                {/* Price */}
                <div className="flex items-baseline gap-3 mt-3">
                  <span className="text-[24px] font-semibold text-[var(--color-carbon)]">
                    {formatMAD(activeProduct.price)}
                  </span>
                  {activeProduct.originalPrice && (
                    <span className="text-[16px] text-[var(--color-muted)] line-through">
                      {formatMAD(activeProduct.originalPrice)}
                    </span>
                  )}
                </div>

                {/* Stock */}
                <div className="mt-2.5 flex items-center gap-2 text-[13px]">
                  <span
                    className={`w-2 h-2 ${
                      activeProduct.inStock ? 'bg-[var(--color-stock)]' : 'bg-[#8E3A3A]'
                    }`}
                  />
                  <span className={activeProduct.inStock ? 'text-[var(--color-stock)] font-medium' : 'text-[#8E3A3A]'}>
                    {activeProduct.inStock ? 'En stock — Expédié sous 24h' : 'Temporairement en rupture de stock'}
                  </span>
                </div>

                <p className="mt-4 text-[14px] text-[var(--color-muted)] leading-relaxed">
                  {activeProduct.description}
                </p>

                {/* Variant Selector */}
                <div className="mt-6 pt-5 border-t border-[var(--color-border)]">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[var(--color-muted)] mb-2.5">
                    Coloris / Modèle : <strong className="text-[var(--color-carbon)]">{activeVariant.name}</strong>
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {activeProduct.variants.map((v, idx) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setActiveVariantIdx(idx);
                          const matchIdx = activeProduct.gallery.indexOf(v.image);
                          if (matchIdx >= 0) setActiveGalleryIdx(matchIdx);
                        }}
                        className={`h-11 px-3.5 border flex items-center gap-2.5 text-[12px] transition-colors ${
                          idx === activeVariantIdx
                            ? 'border-[var(--color-carbon)] bg-white font-semibold'
                            : 'border-[var(--color-border)] bg-transparent hover:border-[var(--color-carbon)]'
                        }`}
                      >
                        <span
                          className="w-4 h-4 border border-[#d0ccc4]"
                          style={{ backgroundColor: v.colorHex }}
                        />
                        {v.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quantity & CTAs */}
                <div className="mt-6 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center border border-[var(--color-border)] bg-white h-[52px]">
                      <button
                        type="button"
                        aria-label="Diminuer"
                        onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                        className="w-11 h-full flex items-center justify-center hover:bg-[var(--color-offwhite)]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-10 text-center text-[14px] font-medium">{pdpQty}</span>
                      <button
                        type="button"
                        aria-label="Augmenter"
                        onClick={() => setPdpQty((q) => q + 1)}
                        className="w-11 h-full flex items-center justify-center hover:bg-[var(--color-offwhite)]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!activeProduct.inStock}
                      onClick={scrollToInlineCheckout}
                      className="flex-1 h-[52px] bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#262626] disabled:opacity-50 transition-colors"
                    >
                      Commander maintenant
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!activeProduct.inStock}
                    onClick={() => addToCart(activeProduct, activeVariant, pdpQty, true)}
                    className="w-full h-11 border border-[var(--color-carbon)] text-[var(--color-carbon)] text-[11px] uppercase tracking-[0.14em] font-semibold hover:bg-white disabled:opacity-50 transition-colors"
                  >
                    Ajouter au panier
                  </button>
                </div>

                {/* Quick COD Reassurance */}
                <ul className="mt-5 py-4 border-y border-[var(--color-border)] space-y-2 text-[13px] text-[var(--color-carbon)]">
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 bg-[var(--color-gold)]" />
                    Paiement à la livraison (espèces à la réception)
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 bg-[var(--color-gold)]" />
                    Livraison 24h–48h partout au Maroc (gratuite)
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 bg-[var(--color-gold)]" />
                    Vérification du modèle autorisée avant paiement
                  </li>
                </ul>

                {/* Key Benefits */}
                <div className="mt-6">
                  <h2 className="text-[11px] uppercase tracking-[0.14em] font-semibold mb-3">
                    Points essentiels
                  </h2>
                  <ul className="space-y-1.5 text-[13px] text-[var(--color-muted)] list-disc list-inside">
                    {activeProduct.benefits.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>

                {/* Specs Table */}
                {Object.values(activeProduct.specs).some(Boolean) && (
                <div className="mt-7">
                  <h2 className="text-[11px] uppercase tracking-[0.14em] font-semibold mb-3">
                    Caractéristiques techniques
                  </h2>
                  <dl className="border-t border-[var(--color-border)] divide-y divide-[var(--color-border)] text-[13px]">
                    {[
                      ['Boîtier', activeProduct.specs.boitier],
                      ['Diamètre', activeProduct.specs.diametre],
                      ['Verre', activeProduct.specs.verre],
                      ['Mouvement', activeProduct.specs.mouvement],
                      ['Bracelet', activeProduct.specs.bracelet],
                      ['Étanchéité', activeProduct.specs.etancheite],
                      ['Garantie', activeProduct.specs.garantie],
                    ].filter(([, val]) => !!val).map(([label, val]) => (
                      <div key={label} className="py-2.5 flex justify-between gap-4">
                        <dt className="text-[var(--color-muted)]">{label}</dt>
                        <dd className="text-[var(--color-carbon)] text-right font-medium">{val}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                )}

                {/* Accordions */}
                <div className="mt-7 border-t border-[var(--color-border)] divide-y divide-[var(--color-border)]">
                  {[
                    {
                      id: 'shipping',
                      title: 'Livraison & Retours au Maroc',
                      content:
                        'Livraison en 24h à Casablanca et Rabat, et sous 24h à 48h dans les autres villes du Maroc. Livraison gratuite. Échange simple sous 7 jours si la montre n’a pas été portée.',
                    },
                    {
                      id: 'faq',
                      title: 'Questions fréquentes',
                      content:
                        'Puis-je vérifier la montre avant de payer ? Oui, vous pouvez ouvrir le colis en présence du livreur. La montre est-elle garantie ? Oui, 12 mois sur le mécanisme.',
                    },
                  ].map((acc) => (
                    <div key={acc.id}>
                      <button
                        type="button"
                        onClick={() => setOpenAccordion(openAccordion === acc.id ? null : acc.id)}
                        className="w-full py-4 flex items-center justify-between text-left text-[13px] font-semibold text-[var(--color-carbon)]"
                      >
                        {acc.title}
                        <ChevronDown
                          className={`w-4 h-4 transition-transform ${
                            openAccordion === acc.id ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {openAccordion === acc.id && (
                        <p className="pb-4 text-[13px] text-[var(--color-muted)] leading-relaxed">
                          {acc.content}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Inline Express COD Checkout Form */}
            {activeProduct.inStock && (
              <div ref={checkoutSectionRef} className="mt-14 max-w-2xl mx-auto scroll-mt-20">
                <CODCheckoutForm
                  items={[{ product: activeProduct, variant: activeVariant, quantity: pdpQty }]}
                  onUpdateQty={(_, delta) => setPdpQty((q) => Math.max(1, q + delta))}
                  onOrderSuccess={(order) => handleOrderSuccess(order, false)}
                />
              </div>
            )}

            {/* Related Products */}
            <div className="mt-16 pt-10 border-t border-[var(--color-border)]">
              <h2 className="font-serif text-[28px] sm:text-[32px] mb-6">Vous aimerez aussi</h2>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                {PRODUCTS.filter((p) => p.id !== activeProduct.id)
                  .slice(0, 4)
                  .map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      onSelect={(id) => navigate({ page: 'product', productId: id })}
                    />
                  ))}
              </div>
            </div>

            {/* STICKY MOBILE ORDER BAR (< md) */}
            {activeProduct.inStock && (
              <div className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-[var(--color-border)] px-3 py-2.5 flex items-center gap-3">
                <img
                  src={activeVariant.image}
                  alt={activeProduct.name}
                  className="w-11 h-12 object-cover border border-[var(--color-border)] shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-medium truncate text-[var(--color-carbon)]">
                    {activeProduct.name}
                  </p>
                  <p className="text-[13px] font-semibold text-[var(--color-carbon)]">
                    {formatMAD(activeProduct.price)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={scrollToInlineCheckout}
                  className="h-11 px-4 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[11px] uppercase tracking-[0.1em] font-semibold shrink-0"
                >
                  Commander maintenant
                </button>
              </div>
            )}
          </section>
        ) : route.page === 'checkout' ? (
          /* ======================== DEDICATED CHECKOUT ======================== */
          <section className="max-w-2xl mx-auto px-4 py-8 sm:py-14">
            <button
              type="button"
              onClick={() => navigate({ page: 'home' })}
              className="text-[11px] uppercase tracking-[0.12em] text-[var(--color-muted)] hover:text-[var(--color-carbon)] mb-5 inline-block"
            >
              ← Continuer mes achats
            </button>

            {cart.length === 0 ? (
              <div className="bg-white border border-[var(--color-border)] p-8 text-center">
                <p className="text-[15px] mb-4">Votre panier est actuellement vide.</p>
                <button
                  type="button"
                  onClick={() => navigate({ page: 'collection', category: 'all' })}
                  className="h-11 px-6 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[11px] uppercase tracking-[0.12em] font-semibold"
                >
                  Découvrir la collection
                </button>
              </div>
            ) : (
              <CODCheckoutForm
                items={cart.map((c) => ({ product: c.product, variant: c.variant, quantity: c.quantity }))}
                onUpdateQty={(idx, delta) => {
                  const target = cart[idx];
                  if (target) updateCartQty(target.key, delta);
                }}
                onOrderSuccess={(order) => handleOrderSuccess(order, true)}
                title="Finaliser votre commande"
              />
            )}
          </section>
        ) : (
          /* ======================== LIVRAISON & FAQ PAGE ======================== */
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
            <h1 className="font-serif text-[36px] sm:text-[44px] leading-tight mb-4">
              Livraison, Paiement & FAQ
            </h1>
            <p className="text-[14px] text-[var(--color-muted)] mb-10">
              Toutes les informations utiles pour commander en toute confiance sur montreliya.com.
            </p>

            <div className="space-y-8 border-t border-[var(--color-border)] pt-8 text-[14px] leading-relaxed">
              <div>
                <h2 className="font-serif text-[26px] mb-2">Délais et frais de livraison</h2>
                <p className="text-[var(--color-muted)]">
                  Casablanca & Rabat : livraison en 24h ouvrées. Autres villes du Maroc (Marrakech, Tanger, Fès, Meknès, Agadir, Oujda, etc.) : 24h à 48h ouvrées. La livraison est gratuite.
                </p>
              </div>
              <div>
                <h2 className="font-serif text-[26px] mb-2">Paiement à la livraison (COD)</h2>
                <p className="text-[var(--color-muted)]">
                  Aucune carte bancaire n’est demandée sur le site. Vous réglez le montant exact en espèces directement au livreur après avoir vérifié votre montre.
                </p>
              </div>
              <div>
                <h2 className="font-serif text-[26px] mb-2">Échanges et garantie</h2>
                <p className="text-[var(--color-muted)]">
                  Vous disposez de 7 jours après réception pour demander un échange si la montre ne vous convient pas (non portée, dans son écrin d’origine). Toutes nos montres sont garanties 12 mois sur le mécanisme.
                </p>
              </div>
              <div>
                <h2 className="font-serif text-[26px] mb-2">Contact</h2>
                <p className="text-[var(--color-muted)]">
                  Email : support@montreliya.com · Casablanca, Maroc.
                </p>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* 7. FOOTER */}
      <footer className="bg-[var(--color-carbon)] text-[var(--color-offwhite)] border-t border-[#262626]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
          <div>
            <MontreliyaLogo variant="light" className="h-6 w-auto mb-4" />
            <p className="text-[13px] text-[#A8A49B] leading-relaxed max-w-xs">
              Montres pour homme et femme accessibles au Maroc. Paiement à la livraison et expédition rapide en 24h–48h.
            </p>
          </div>

          <div>
            <h3 className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-4">
              Collections
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#C9C5BC]">
              <li>
                <button type="button" onClick={() => navigate({ page: 'collection', category: 'homme' })} className="hover:text-white">
                  Montres Homme
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'collection', category: 'femme' })} className="hover:text-white">
                  Montres Femme
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'collection', category: 'couple' })} className="hover:text-white">
                  Montres Couple
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'collection', category: 'nouveautes' })} className="hover:text-white">
                  Nouveautés
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'collection', category: 'promotions' })} className="hover:text-white">
                  Promotions
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-4">
              Informations
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#C9C5BC]">
              <li>
                <button type="button" onClick={() => navigate({ page: 'info' })} className="hover:text-white">
                  Livraison 24h–48h
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'info' })} className="hover:text-white">
                  Paiement à la livraison
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'info' })} className="hover:text-white">
                  Échange & Garantie
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate({ page: 'info' })} className="hover:text-white">
                  Questions fréquentes
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] uppercase tracking-[0.14em] text-[var(--color-gold)] font-semibold mb-4">
              Contact
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#C9C5BC]">
              <li>support@montreliya.com</li>
              <li>Casablanca, Maroc</li>
              <li className="text-[#8E8A81] text-[12px] pt-1">Service client : Lun – Sam, 9h – 20h</li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[#262626]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row justify-between items-center gap-2 text-[12px] text-[#8E8A81]">
            <p>© 2026 MONTRELIYA — Tous droits réservés.</p>
            <p>montreliya.com · Paiement à la livraison (MAD)</p>
          </div>
        </div>
      </footer>

      {/* MOBILE NAVIGATION DRAWER */}
      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-[#141414]/60" onClick={() => setIsMobileMenuOpen(false)} />
          <nav className="relative w-[82vw] max-w-xs h-full bg-[var(--color-offwhite)] flex flex-col border-r border-[var(--color-border)]">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--color-border)]">
              <MontreliyaLogo variant="dark" className="h-5 w-auto" />
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Fermer le menu"
                className="p-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--color-border)] px-4">
              {[
                { label: 'Accueil', action: () => navigate({ page: 'home' }) },
                { label: 'Montres Homme', action: () => navigate({ page: 'collection', category: 'homme' }) },
                { label: 'Montres Femme', action: () => navigate({ page: 'collection', category: 'femme' }) },
                { label: 'Montres Couple', action: () => navigate({ page: 'collection', category: 'couple' }) },
                { label: 'Nouveautés', action: () => navigate({ page: 'collection', category: 'nouveautes' }) },
                { label: 'Promotions', action: () => navigate({ page: 'collection', category: 'promotions' }) },
                { label: 'Livraison & FAQ', action: () => navigate({ page: 'info' }) },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.action}
                  className="w-full py-4 flex items-center justify-between text-left text-[14px] font-medium"
                >
                  {item.label}
                  <ChevronRight className="w-4 h-4 text-[var(--color-muted)]" />
                </button>
              ))}
            </div>
            <div className="p-4 border-t border-[var(--color-border)] text-[12px] text-[var(--color-muted)]">
              Paiement à la livraison partout au Maroc.
            </div>
          </nav>
        </div>
      )}

      {/* SLIDE-OVER CART DRAWER */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#141414]/60" onClick={() => setIsCartOpen(false)} />
          <aside className="relative w-full max-w-md h-full bg-white flex flex-col border-l border-[var(--color-border)]">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[var(--color-border)]">
              <h2 className="text-[12px] uppercase tracking-[0.14em] font-semibold">
                Votre panier ({cartCount})
              </h2>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                aria-label="Fermer le panier"
                className="p-2 -mr-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <ShoppingBag className="w-8 h-8 text-[var(--color-muted)] mb-3 stroke-[1.5]" />
                <p className="text-[14px] text-[var(--color-carbon)] mb-1">Votre panier est vide.</p>
                <p className="text-[12px] text-[var(--color-muted)] mb-5">
                  Découvrez nos montres homme, femme et coffrets couple.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setIsCartOpen(false);
                    navigate({ page: 'collection', category: 'all' });
                  }}
                  className="h-11 px-6 bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[11px] uppercase tracking-[0.12em] font-semibold"
                >
                  Voir le catalogue
                </button>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto px-5 divide-y divide-[var(--color-border)]">
                  {cart.map((item) => (
                    <div key={item.key} className="py-4 flex gap-3">
                      <img
                        src={item.variant.image}
                        alt={item.product.name}
                        className="w-16 h-20 object-cover border border-[var(--color-border)] shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between gap-2">
                          <p className="text-[13px] font-medium text-[var(--color-carbon)] truncate">
                            {item.product.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.key)}
                            aria-label="Supprimer"
                            className="text-[var(--color-muted)] hover:text-[var(--color-carbon)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-[var(--color-muted)] mt-0.5">{item.variant.name}</p>
                        <div className="flex items-center justify-between mt-3">
                          <div className="flex items-center border border-[var(--color-border)] h-8">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.key, -1)}
                              className="w-7 h-full flex items-center justify-center"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-7 text-center text-[12px]">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.key, 1)}
                              className="w-7 h-full flex items-center justify-center"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="text-[13px] font-semibold">
                            {formatMAD(item.product.price * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-5 border-t border-[var(--color-border)] bg-[var(--color-offwhite)] space-y-3">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-[var(--color-muted)]">Sous-total</span>
                    <span className="font-semibold">{formatMAD(cartSubtotal)}</span>
                  </div>
                  <p className="text-[11px] text-[var(--color-muted)]">
                    {cartSubtotal >= SHIPPING_THRESHOLD
                      ? 'Livraison gratuite au Maroc incluse.'
                      : `Plus que ${formatMAD(SHIPPING_THRESHOLD - cartSubtotal)} pour la livraison gratuite.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCartOpen(false);
                      navigate({ page: 'checkout' });
                    }}
                    className="w-full h-[52px] bg-[var(--color-carbon)] text-[var(--color-offwhite)] text-[12px] uppercase tracking-[0.14em] font-semibold hover:bg-[#262626]"
                  >
                    Passer la commande (COD)
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
    </StoreCtx.Provider>
  );
}