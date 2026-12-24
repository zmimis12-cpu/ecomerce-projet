"use client";
import React, { createContext, useContext, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, Search, ShoppingBag, X, Trash2 } from "lucide-react";
import { BrandLogo } from "./brand-logo";
import { formatMad } from "./format";
import type { Product } from "./demo-catalog";

export interface CartItem { product: Product; variantId: string; variantLabel: string; qty: number }
interface Ctx { cart: CartItem[]; add: (i: CartItem) => void; openCart: () => void }
const MtCtx = createContext<Ctx>({ cart: [], add: () => {}, openCart: () => {} });
export const useMt = () => useContext(MtCtx);

export function MtShell({ children, b, domain, announcement, cartTargets }: { children: React.ReactNode; b: string; domain: string; announcement?: string; cartTargets: Record<string, string> }) {
  const router = useRouter();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartTotal = cart.reduce((s, i) => s + i.product.priceMad * i.qty, 0);
  const add = (item: CartItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === item.product.id && i.variantId === item.variantId);
      if (idx >= 0) { const copy = [...prev]; copy[idx] = { ...copy[idx], qty: copy[idx].qty + item.qty }; return copy; }
      return [...prev, item];
    });
    setCartOpen(true);
  };
  const col = (c: string) => (c === "all" ? `${b}/montres` : `${b}/montres?c=${c}`);
  const NavL = ({ href, className, children: ch }: { href: string; className?: string; children: React.ReactNode }) => (
    <Link href={href} className={className} onClick={() => setMenuOpen(false)}>{ch}</Link>
  );
  return (
    <MtCtx.Provider value={{ cart, add, openCart: () => setCartOpen(true) }}>
      <div className="mt min-h-screen bg-[#F5F3EE] text-[#141414] flex flex-col">
        <div className="bg-[#141414] text-[#F5F3EE] text-[11px] tracking-[0.12em] uppercase text-center py-2 px-4">
          {announcement || "Paiement à la livraison (COD) partout au Maroc"}
        </div>

        <header className="sticky top-0 z-40 bg-[#FFFFFF] border-b border-[#E4DFD5]">
          <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
            <button onClick={() => setMenuOpen(true)} className="lg:hidden p-2 -ml-2" aria-label="Ouvrir le menu"><Menu className="w-5 h-5" /></button>
            <Link href={b || "/"} aria-label="Accueil MONTRELIYA"><BrandLogo className="h-7 sm:h-8 w-auto" /></Link>
            <nav className="hidden lg:flex items-center gap-6 text-xs font-medium tracking-[0.14em] uppercase">
              <Link href={col("homme")} className="hover:text-[#B89B65] normal-case">Homme</Link>
              <Link href={col("femme")} className="hover:text-[#B89B65] normal-case">Femme</Link>
              <Link href={col("couple")} className="hover:text-[#B89B65] normal-case">Couple</Link>
              <Link href={col("nouveautes")} className="hover:text-[#B89B65] normal-case">Nouveautés</Link>
              <Link href={col("promotions")} className="hover:text-[#B89B65] normal-case">Promotions</Link>
              <Link href={`${b}/infos/faq`} className="hover:text-[#B89B65] normal-case">FAQ</Link>
              <Link href={`${b}/infos/contact`} className="hover:text-[#B89B65] normal-case">Contact</Link>
            </nav>
            <div className="flex items-center gap-1">
              <button onClick={() => setSearchOpen(!searchOpen)} className="p-2" aria-label="Rechercher"><Search className="w-5 h-5" /></button>
              <button onClick={() => setCartOpen(true)} className="p-2 relative" aria-label="Panier">
                <ShoppingBag className="w-5 h-5" />
                {cartCount > 0 && <span className="absolute top-1 right-1 bg-[#B89B65] text-[#141414] text-[10px] font-bold w-4 h-4 flex items-center justify-center">{cartCount}</span>}
              </button>
            </div>
          </div>
          {searchOpen && (
            <div className="border-t border-[#E4DFD5] bg-[#FFFFFF] px-4 py-3">
              <div className="max-w-3xl mx-auto flex gap-2">
                <input value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); router.replace(`${b}/montres?q=${encodeURIComponent(e.target.value)}`); }} placeholder="Rechercher un modèle..." className="w-full border border-[#E4DFD5] px-3 py-2 text-sm" />
                <button onClick={() => setSearchOpen(false)} className="p-2" aria-label="Fermer"><X className="w-4 h-4" /></button>
              </div>
            </div>
          )}
        </header>

        {menuOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 lg:hidden">
            <div className="w-72 bg-[#FFFFFF] h-full p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-5 border-b border-[#E4DFD5]">
                  <BrandLogo className="h-6 w-auto" />
                  <button onClick={() => setMenuOpen(false)} aria-label="Fermer"><X className="w-5 h-5" /></button>
                </div>
                <div className="flex flex-col gap-4 mt-6 text-sm uppercase tracking-[0.12em]">
                  <NavL href={col("homme")} className="text-left normal-case">Montres Homme</NavL>
                  <NavL href={col("femme")} className="text-left normal-case">Montres Femme</NavL>
                  <NavL href={col("couple")} className="text-left normal-case">Montres Couple</NavL>
                  <NavL href={col("nouveautes")} className="text-left normal-case">Nouveautés</NavL>
                  <NavL href={col("promotions")} className="text-left text-[#B89B65] normal-case">Promotions</NavL>
                  <hr className="border-[#E4DFD5]" />
                  <NavL href={`${b}/infos/livraison`} className="text-left text-xs normal-case">Livraison &amp; Retours</NavL>
                  <NavL href={`${b}/infos/faq`} className="text-left text-xs normal-case">FAQ</NavL>
                  <NavL href={`${b}/infos/contact`} className="text-left text-xs normal-case">Contact</NavL>
                </div>
              </div>
            </div>
          </div>
        )}

        {cartOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
            <div className="w-full max-w-sm bg-[#FFFFFF] h-full p-5 flex flex-col">
              <div className="flex items-center justify-between pb-4 border-b border-[#E4DFD5]">
                <h2 className="text-xs uppercase tracking-[0.14em] font-semibold">Panier ({cartCount})</h2>
                <button onClick={() => setCartOpen(false)} aria-label="Fermer"><X className="w-5 h-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto py-4 space-y-4">
                {cart.length === 0 ? (
                  <p className="text-sm text-[#6B6860]">Votre panier est vide.</p>
                ) : cart.map((item, idx) => (
                  <div key={`${item.product.id}-${item.variantId}`} className="flex gap-3 border-b border-[#E4DFD5] pb-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.product.images[0]} alt={item.product.name} className="w-16 h-16 object-cover border border-[#E4DFD5]" />
                    <div className="flex-1 text-xs">
                      <p className="font-medium">{item.product.name}</p>
                      <p className="text-[#6B6860]">{item.variantLabel} × {item.qty}</p>
                      <p className="font-semibold mt-1">{formatMad(item.product.priceMad * item.qty)}</p>
                    </div>
                    <button onClick={() => setCart(cart.filter((_, i) => i !== idx))} aria-label="Retirer"><Trash2 className="w-4 h-4 text-[#6B6860]" /></button>
                  </div>
                ))}
              </div>
              {cart.length > 0 && (
                <div className="border-t border-[#E4DFD5] pt-4 space-y-3">
                  <div className="flex justify-between font-semibold text-sm"><span>Total</span><span>{formatMad(cartTotal)}</span></div>
                  <button onClick={() => { setCartOpen(false); router.push(`${b}/montres/${cartTargets[cart[0].product.id] ?? cart[0].product.slug}`); }} className="w-full bg-[#141414] text-white py-3 text-xs uppercase tracking-[0.14em]">Passer commande (COD)</button>
                </div>
              )}
            </div>
          </div>
        )}

        <main className="flex-1">{children}</main>

        <footer className="bg-[#141414] text-[#E4DFD5] py-10 px-4 mt-12">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
            <p className="tracking-[0.16em] uppercase font-semibold">MONTRELIYA · {domain}</p>
            <div className="flex flex-wrap gap-4 text-[#B89B65]">
              <Link href={`${b}/infos/livraison`}>Livraison</Link>
              <Link href={`${b}/infos/faq`}>FAQ</Link>
              <Link href={`${b}/infos/contact`}>Contact</Link>
              <Link href={`${b}/infos/confidentialite`}>Confidentialité</Link>
              <Link href={`${b}/infos/cgv`}>CGV</Link>
            </div>
          </div>
        </footer>
      </div>
    </MtCtx.Provider>
  );
}
