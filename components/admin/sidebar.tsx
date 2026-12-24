"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Loader2, Scale, LayoutDashboard, Package, ShoppingCart, PhoneCall,
  Truck, Layers, FileText, FolderOpen,
  ScanLine, RotateCcw, BarChart3, Globe, Settings,
  Shield, Award, Users, ListOrdered, CreditCard, Clapperboard, PackageCheck, Wallet, Calculator, Rocket,
  ChevronDown, Megaphone, Landmark, Menu, X, Boxes, Wand2, Music2, Store,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppRole } from "@/lib/settings/users-constants";
import { HajtekLogo } from "@/components/brand/logo";

type NavItem = { href: string; label: string; icon: React.ElementType; exact?: boolean };
type NavGroup = { key?: string; label: string | null; icon?: React.ElementType; items: NavItem[] };

// ─── Admin / Manager — regroupé par métier ────────────────────────────────────
const ADMIN_NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/admin",        label: "Dashboard", icon: LayoutDashboard, exact: true },
      { href: "/admin/orders", label: "Commandes", icon: ShoppingCart },
      { href: "/admin/orders/abandoned", label: "Paniers abandonnés", icon: ShoppingCart },
      { href: "/admin/sources", label: "Sources pub", icon: BarChart3 },
    ],
  },
  {
    key: "produits", label: "Produits", icon: Boxes,
    items: [
      { href: "/admin/products",          label: "Produits",            icon: Package, exact: true },
      { href: "/admin/products/overview", label: "Vue d'ensemble",      icon: BarChart3 },
      { href: "/admin/products/livraison", label: "Après livraison",    icon: Truck },
      { href: "/admin/products/calculs",  label: "Calculs par produit", icon: Calculator },
    ],
  },
  {
    key: "callcenter", label: "Call Center", icon: PhoneCall,
    items: [
      { href: "/admin/call-center",             label: "Vue globale",   icon: PhoneCall, exact: true },
      { href: "/admin/call-center/queue",       label: "File d'appels", icon: ListOrdered },
      { href: "/admin/call-center/agents",      label: "Agents",        icon: Users },
      { href: "/admin/call-center/performance", label: "Performance",   icon: Award },
      { href: "/admin/call-center/commissions", label: "Commissions",   icon: Award },
    ],
  },
  {
    key: "livraison", label: "Livraison", icon: Truck,
    items: [
      { href: "/admin/delivery",          label: "Suivi livraison",    icon: Truck, exact: true },
      { href: "/admin/delivery/daily-bl", label: "BL du jour",         icon: FileText },
      { href: "/admin/delivery/batches",  label: "Tickets impression", icon: Layers },
      { href: "/admin/delivery/notes",    label: "Récap tickets",      icon: FileText },
      { href: "/admin/delivery/compare",  label: "Comparatif transporteurs", icon: Scale },
      { href: "/admin/scanner",           label: "Scanner",            icon: ScanLine },
      { href: "/admin/returns",           label: "Retours",            icon: RotateCcw },
    ],
  },
  {
    key: "documents", label: "Documents", icon: FolderOpen,
    items: [
      { href: "/admin/digylog/documents",  label: "Documents livraison", icon: FolderOpen },
      { href: "/admin/delivery/documents", label: "Documents sync",      icon: FolderOpen },
      { href: "/admin/delivery/invoices",  label: "Factures",            icon: FileText },
    ],
  },
  {
    key: "finance", label: "Finance", icon: Landmark,
    items: [
      { href: "/admin/finance",                label: "Finance",           icon: BarChart3, exact: true },
      { href: "/admin/finance/reconciliation", label: "Réconciliation",    icon: Shield },
      { href: "/admin/finance/controller",     label: "Profit Controller", icon: Shield },
      { href: "/admin/finance/recuperation",   label: "Objectif récupération", icon: BarChart3 },
      { href: "/admin/finance/produits",       label: "Finance produits",  icon: BarChart3 },
      { href: "/admin/finance/pub",            label: "Réconciliation pub", icon: Shield },
      { href: "/admin/profitability",          label: "Rentabilité",       icon: BarChart3 },
      { href: "/admin/expenses",               label: "Dépenses & cartes", icon: CreditCard },
    ],
  },
  {
    key: "marketing", label: "Marketing", icon: Megaphone,
    items: [
      { href: "/admin/ads/stats",     label: "Stats pubs",        icon: BarChart3 },
      { href: "/admin/ads/launch",    label: "Lancer campagne",   icon: Rocket },
      { href: "/admin/ads/rules",     label: "Règles auto pub",   icon: Wand2 },
      { href: "/admin/ads/commentaires", label: "Réponse commentaires", icon: Wand2 },
      { href: "/admin/ads/tiktok",    label: "Dépenses TikTok",   icon: Music2 },
      { href: "/admin/landing-pages", label: "Landing pages",     icon: Globe },
      { href: "/admin/store",         label: "Boutique",          icon: Store },
      { href: "/admin/stores",        label: "Boutiques marques", icon: Store },
      { href: "/admin/creatives",     label: "Vidéos & éditeurs", icon: Clapperboard },
    ],
  },
  {
    key: "parametres", label: "Paramètres", icon: Settings,
    items: [
      { href: "/admin/settings/ads",                label: "Comptes pub",   icon: Megaphone },
      { href: "/admin/settings/delivery-providers", label: "Transporteurs", icon: Truck },
      { href: "/admin/settings/delivery-providers#speedaf", label: "Speedaf", icon: Truck },
      { href: "/admin/settings/whatsapp",           label: "WhatsApp",      icon: PhoneCall },
      { href: "/admin/audit-logs",                  label: "Audit logs",    icon: Shield },
      { href: "/admin/settings",                    label: "Paramètres",    icon: Settings, exact: true },
    ],
  },
];

// ─── Call center agent — minimal nav ──────────────────────────────────────────
const CC_AGENT_NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/admin/call-center/my-dashboard", label: "Mon Dashboard",  icon: LayoutDashboard, exact: true  },
      { href: "/admin/call-center/queue",         label: "File d'appels", icon: ListOrdered,     exact: false },
      { href: "/admin/call-center/my-orders",     label: "Mes commandes", icon: ShoppingCart,    exact: false },
      { href: "/admin/call-center/new-order",     label: "Nouvelle commande", icon: ShoppingCart, exact: true },
      { href: "/admin/orders/abandoned",          label: "Paniers abandonnés", icon: ShoppingCart, exact: false },
      { href: "/admin/call-center/my-earnings",   label: "Mes gains",     icon: Award,           exact: false },
      { href: "/admin/products",                  label: "Produits",      icon: Package,         exact: true  },
    ],
  },
];

// ─── Scanner agent nav ────────────────────────────────────────────────────────
const SCANNER_AGENT_NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/admin/scanner", label: "Scanner", icon: ScanLine  },
      { href: "/admin/returns", label: "Retours",  icon: RotateCcw },
    ],
  },
];

// ─── Éditeur vidéo nav ────────────────────────────────────────────────────────
const VIDEO_EDITOR_NAV: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/admin/editor",          label: "Tableau de bord",   icon: LayoutDashboard, exact: true },
    ],
  },
  {
    label: "Mon travail",
    items: [
      { href: "/admin/editor/products", label: "Mes produits",      icon: Package },
      { href: "/admin/editor/videos",   label: "Mes vidéos",        icon: Clapperboard },
    ],
  },
  {
    label: "Mes résultats",
    items: [
      { href: "/admin/editor/deliveries", label: "Suivi livraisons", icon: Truck },
      { href: "/admin/editor/orders",   label: "Commandes livrées", icon: PackageCheck },
    ],
  },
  {
    label: "Mon argent",
    items: [
      { href: "/admin/editor/payments", label: "Mes paiements",     icon: Wallet },
    ],
  },
];

function getNavForRole(role: AppRole): NavGroup[] {
  if (role === "video_editor")      return VIDEO_EDITOR_NAV;
  if (role === "call_center_agent") return CC_AGENT_NAV;
  if (role === "scanner_agent")     return SCANNER_AGENT_NAV;
  return ADMIN_NAV;
}

const STORE_KEY = "hz.sidebar.open";

export function AdminSidebar({ role }: { role: AppRole }) {
  const pathname  = usePathname();
  const navGroups = getNavForRole(role);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Lien cliqué : surligné tout de suite (avant que la page ait fini de charger)
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [ready, setReady] = useState(false); // pas d'animation d'ouverture au 1er affichage

  function isActive(href: string, exact?: boolean, path = pathname) {
    if (href === "/admin") return path === "/admin";
    if (exact) return path === href;
    return path === href || path.startsWith(href + "/");
  }
  const groupHasActive = (g: NavGroup, path = pathname) => g.items.some((i) => isActive(i.href, i.exact, path));

  // Groupe de la page courante ouvert DÈS le premier rendu (avant : tout fermé puis ouverture → saut visuel)
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const o: Record<string, boolean> = {};
    for (const g of navGroups) if (g.key && groupHasActive(g)) o[g.key] = true;
    return o;
  });

  // Après montage : on ajoute les groupes mémorisés (sans fermer celui de la page courante)
  useEffect(() => {
    let saved: Record<string, boolean> = {};
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "{}"); } catch { /* ignore */ }
    setOpen((o) => ({ ...saved, ...o }));
    const t = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Navigation terminée : fin du chargement, ferme le tiroir mobile, ouvre le groupe de la page
  useEffect(() => {
    setPendingHref(null);
    setMobileOpen(false);
    setOpen((o) => {
      const n = { ...o };
      for (const g of navGroups) if (g.key && groupHasActive(g)) n[g.key] = true;
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  function toggle(key: string) {
    setOpen((o) => {
      const n = { ...o, [key]: !o[key] };
      try { localStorage.setItem(STORE_KEY, JSON.stringify(n)); } catch { /* ignore */ }
      return n;
    });
  }

  // Lien actif = celui qu'on vient de cliquer (si chargement en cours), sinon la page courante
  const activePath = pendingHref ?? pathname;

  const nav = (
    <>
      <div className="flex items-center justify-between px-4 py-4">
        <Link href="/admin" className="transition-opacity hover:opacity-90"><HajtekLogo /></Link>
        <button onClick={() => setMobileOpen(false)} className="rounded-md p-1.5 text-sidebar-muted hover:bg-sidebar-accent hover:text-white md:hidden" aria-label="Fermer le menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="mx-4 h-px bg-gradient-to-r from-transparent via-brand/40 to-transparent" />

      <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
        {navGroups.map((group, gi) => {
          const collapsible = !!group.key && !!group.label;
          const isOpen = !collapsible || !!open[group.key!];
          const active = groupHasActive(group);
          const GIcon = group.icon;
          return (
            <div key={group.key ?? gi} className={cn(gi > 0 && "pt-1")}>
              {!collapsible && group.label && (
                <p className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{group.label}</p>
              )}
              {collapsible && (
                <button
                  onClick={() => toggle(group.key!)}
                  className={cn(
                    "group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors",
                    active ? "text-brand" : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white",
                  )}
                >
                  {GIcon && <GIcon className="h-4 w-4 shrink-0" />}
                  <span className="flex-1 text-left">{group.label}</span>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform duration-200", isOpen && "rotate-180")} />
                </button>
              )}
              <div className={cn("grid", ready && "transition-[grid-template-rows,opacity] duration-200 ease-out", isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                <div className="overflow-hidden">
                  <div className={cn("space-y-0.5", collapsible && "ml-[18px] mt-0.5 border-l border-white/10 pl-2")}>
                    {group.items.map(({ href, label, icon: Icon, exact }) => {
                      const on = isActive(href.split("#")[0], exact, activePath);
                      const loading = pendingHref === href.split("#")[0] && pendingHref !== pathname;
                      return (
                        <Link key={href} href={href}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                            const target = href.split("#")[0];
                            if (target !== pathname) setPendingHref(target);
                          }}
                          tabIndex={isOpen ? undefined : -1}
                          className={cn(
                            "relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-all duration-200",
                            on
                              ? "bg-gradient-to-r from-brand/20 to-brand/5 text-white shadow-[inset_0_0_0_1px_hsl(var(--brand)/0.25)]"
                              : "text-sidebar-muted hover:translate-x-0.5 hover:bg-sidebar-accent hover:text-white",
                          )}>
                          {on && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand" />}
                          <Icon className={cn("h-4 w-4 shrink-0", on ? "text-brand" : "")} />
                          <span className="truncate">{label}</span>
                          {loading && <Loader2 className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-brand" />}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-white/10 px-4 py-3">
        <p className="text-[11px] text-sidebar-muted">© HajtekZone · GestionPro v2.1</p>
      </div>
    </>
  );

  return (
    <>
      {/* Bouton menu (mobile) */}
      <button
        onClick={() => setMobileOpen(true)}
        className="fixed left-3 top-2.5 z-40 rounded-lg border bg-card p-2 shadow-sm md:hidden"
        aria-label="Ouvrir le menu"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Sidebar bureau */}
      <aside className="hidden w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">{nav}</aside>

      {/* Tiroir mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 animate-slide-in-left flex-col bg-sidebar text-sidebar-foreground shadow-2xl">{nav}</aside>
        </div>
      )}
    </>
  );
}
