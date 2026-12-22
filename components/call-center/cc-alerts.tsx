"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Alerte call center (agents + admins) : vérifie toutes les N s (réglable : Call Center → Agents)
 * s'il y a une nouvelle commande, une commande revenue « Nouvelle » (rappel) ou un rappel arrivé à l'heure.
 * → la commande apparaît en carte à l'écran (animation cloche) + sonnerie forte « trin trin » répétée
 * tant qu'elle n'est pas traitée, bandeau en bas, titre 🔔, et la page se met à jour toute seule.
 * Aucune autorisation navigateur : le son vient de la page (1 clic « Commencer » pour l'activer, imposé par Chrome).
 */
type Item = { id: string; n: string; name: string; phone: string; city: string; total: number; tries: number; product: string; edit?: boolean; issue?: string };
type Pulse = {
  ok: boolean; newIds: string[]; dueIds: string[]; newItems?: Item[]; dueItems?: Item[];
  alerts: { enabled: boolean; interval: number; beeps: number };
};
type Card = Item & { kind: "new" | "rappel" | "due"; at: number };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
function audio(): AudioContext | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      // compresseur = son plus fort sans saturer
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.knee.value = 0; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.1;
      master = ctx.createGain(); master.gain.value = 1.6;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}
/** Sonnerie de téléphone forte : « trin-trin » (2 tons aigus alternés) × rounds. */
function ring(rounds: number) {
  const a = audio(); if (!a || !master) return;
  const t0 = a.currentTime + 0.05;
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < 10; i++) {
      const st = t0 + r * 1.3 + i * 0.065;
      for (const f of i % 2 ? [1450, 2900] : [1150, 2300]) {
        const o = a.createOscillator(), g = a.createGain();
        o.type = "square"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(f > 2000 ? 0.35 : 1, st + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.06);
        o.connect(g).connect(master); o.start(st); o.stop(st + 0.065);
      }
    }
  }
}

export function CcAlerts({ agent = true }: { agent?: boolean }) {
  const router = useRouter();
  const [muted, setMuted] = useState(false);
  const [armed, setArmed] = useState(false);
  const [cards, setCards] = useState<Card[]>([]);
  const [hideStart, setHideStart] = useState(false);
  const seen = useRef<{ n: Set<string>; d: Set<string> } | null>(null);
  const cfg = useRef({ enabled: true, interval: 20, beeps: 4 });
  const mutedRef = useRef(false);
  const cardsRef = useRef<Card[]>([]);
  const baseTitle = useRef("");

  useEffect(() => { cardsRef.current = cards; }, [cards]);

  useEffect(() => {
    try {
      const m = localStorage.getItem("cc_alert_muted") === "1"; setMuted(m); mutedRef.current = m;
      if (sessionStorage.getItem("cc_alert_start") === "1") setHideStart(true);
    } catch { /* */ }
    baseTitle.current = document.title.replace(/^🔔 \(\d+\) /, "");
    const unlock = () => { if (audio()?.state === "running") setArmed(true); };
    document.addEventListener("pointerdown", unlock);
    return () => document.removeEventListener("pointerdown", unlock);
  }, []);

  // titre de l'onglet
  useEffect(() => {
    document.title = cards.length ? `🔔 (${cards.length}) ${baseTitle.current}` : baseTitle.current || document.title;
  }, [cards.length]);

  // re-sonne toutes les 20 s tant qu'une carte n'est pas traitée (max ~3 min par carte)
  useEffect(() => {
    const t = setInterval(() => {
      const live = cardsRef.current.filter((c) => Date.now() - c.at < 180_000);
      if (live.length && !mutedRef.current && cfg.current.enabled) ring(Math.max(2, Math.min(4, cfg.current.beeps)));
    }, 20_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false; let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch("/api/admin/cc-pulse", { cache: "no-store" });
        if (r.ok) {
          const p: Pulse = await r.json();
          cfg.current = p.alerts;
          const n = new Set(p.newIds), d = new Set(p.dueIds);
          const prev = seen.current;
          if (prev) {
            const addN = (p.newItems ?? []).filter((x) => !prev.n.has(x.id));
            const addD = (p.dueItems ?? []).filter((x) => !prev.d.has(x.id));
            const changed = addN.length || addD.length || n.size !== prev.n.size || d.size !== prev.d.size;
            if ((addN.length || addD.length) && p.alerts.enabled) {
              const now = Date.now();
              const fresh: Card[] = [
                ...addN.map((x) => ({ ...x, kind: (x.tries > 0 ? "rappel" : "new") as Card["kind"], at: now })),
                ...addD.map((x) => ({ ...x, kind: "due" as const, at: now })),
              ];
              setCards((c) => [...fresh, ...c.filter((o) => !fresh.some((f) => f.id === o.id))].slice(0, 6));
              if (!mutedRef.current) ring(Math.max(2, p.alerts.beeps));
            }
            // une commande traitée (plus Nouvelle / plus à rappeler) disparaît toute seule
            setCards((c) => c.filter((o) => n.has(o.id) || d.has(o.id)));
            if (changed) router.refresh();
          }
          if (!prev && p.alerts.enabled) {
            // 1er chargement : on affiche tout de suite ce qui attend déjà (sans attendre une nouvelle commande)
            const now = Date.now();
            const first: Card[] = [
              ...(p.dueItems ?? []).map((x) => ({ ...x, kind: "due" as const, at: now })),
              ...(p.newItems ?? []).map((x) => ({ ...x, kind: (x.tries > 0 ? "rappel" : "new") as Card["kind"], at: now })),
            ].slice(0, 6);
            if (first.length) { setCards(first); if (!mutedRef.current) ring(2); }
          }
          seen.current = { n, d };
        }
      } catch { /* réseau : on réessaie */ }
      // onglet caché → 3× moins souvent (économie Vercel)
      if (!stop) timer = setTimeout(tick, Math.max(20, cfg.current.interval) * (document.hidden ? 3 : 1) * 1000);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [router]);

  const start = () => {
    audio(); setArmed(true); setMuted(false); mutedRef.current = false; setHideStart(true);
    try { localStorage.setItem("cc_alert_muted", "0"); sessionStorage.setItem("cc_alert_start", "1"); } catch { /* */ }
    ring(1);
  };
  const toggle = () => {
    audio();
    const m = !muted && armed;
    setArmed(true); setMuted(m); mutedRef.current = m;
    try { localStorage.setItem("cc_alert_muted", m ? "1" : "0"); } catch { /* */ }
    if (!m) ring(1);
  };
  const close = (id: string) => setCards((c) => c.filter((x) => x.id !== id));
  const href = (id: string) => (agent ? `/admin/call-center/orders/${id}` : `/admin/orders/${id}`);

  const label = (c: Card) => c.issue ? `📦 Colis bloqué : ${c.issue}` : c.edit ? "✏️ Le client demande une modification (WhatsApp)" : c.kind === "new" ? "Nouvelle commande" : c.kind === "rappel" ? `Rappel n°${c.tries + 1} — revenue Nouvelle` : `Rappel n°${c.tries + 1} — pas de réponse`;
  const color = (c: Card) => (c.kind === "new" ? "#16a34a" : "#ea580c");

  return (
    <>
      <style>{`
@keyframes ccIn{from{transform:translateX(120%) scale(.9);opacity:0}to{transform:none;opacity:1}}
@keyframes ccRing{0%,60%,100%{transform:rotate(0)}10%{transform:rotate(-18deg)}20%{transform:rotate(16deg)}30%{transform:rotate(-12deg)}40%{transform:rotate(8deg)}50%{transform:rotate(-4deg)}}
@keyframes ccPulse{from{transform:scale(.9);opacity:.9}to{transform:scale(1.5);opacity:0}}
@keyframes ccBlink{50%{filter:brightness(.85)}}
.cc-card{animation:ccIn .55s cubic-bezier(.2,1.4,.4,1) both}
.cc-bell{animation:ccRing 1s ease-in-out infinite;position:relative}
.cc-bell::after{content:"";position:absolute;inset:-6px;border-radius:9999px;border:3px solid var(--cc);animation:ccPulse 1.2s ease-out infinite}
.cc-blink{animation:ccBlink 1s steps(2) infinite}
`}</style>

      {/* Cartes des commandes à traiter */}
      <div className="fixed right-4 top-4 z-[70] flex w-[min(380px,calc(100vw-32px))] flex-col gap-3 max-md:top-auto max-md:bottom-20">
        {cards.map((c) => (
          <div key={c.id} className="cc-card overflow-hidden rounded-2xl bg-white shadow-2xl" style={{ borderInlineStart: `8px solid ${color(c)}`, ["--cc" as string]: color(c) }}>
            <div className="flex items-center gap-3 px-3.5 pt-3.5 pb-1.5">
              <div className="cc-bell grid h-11 w-11 place-items-center rounded-full text-2xl" style={{ background: `${color(c)}22` }}>{c.kind === "new" ? "🔔" : "📞"}</div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-extrabold" style={{ color: color(c) }}>{label(c)}</div>
                <div className="text-xs text-gray-500">{new Date(c.at).toTimeString().slice(0, 5)}</div>
              </div>
              <button type="button" onClick={() => close(c.id)} className="text-gray-400 text-lg leading-none" aria-label="Fermer">×</button>
            </div>
            <div className="px-3.5 pb-2.5 pl-[72px] text-sm leading-relaxed text-gray-800">
              <b className="text-base">{c.n}</b> · {c.total} DH<br />
              {c.product && <>{c.product}<br /></>}
              {c.name}{c.city ? ` · ${c.city}` : ""}
            </div>
            <div className="flex gap-2 px-3.5 pb-3.5 pl-[72px]">
              {c.phone && <a href={`tel:${c.phone}`} onClick={() => close(c.id)} className="flex-1 rounded-xl py-2.5 text-center text-sm font-bold text-white" style={{ background: color(c) }}>📞 Appeler</a>}
              <a href={href(c.id)} onClick={() => close(c.id)} className="flex-1 rounded-xl bg-gray-100 py-2.5 text-center text-sm font-bold text-gray-900">Ouvrir</a>
              <button type="button" onClick={() => close(c.id)} className="rounded-xl px-2 text-sm font-bold text-gray-500">Plus tard</button>
            </div>
          </div>
        ))}
      </div>

      {/* Bandeau en bas tant qu'il reste des commandes */}
      {cards.length > 0 && (
        <div className="cc-blink fixed inset-x-0 bottom-0 z-[65] bg-emerald-600 py-3 text-center text-base font-extrabold text-white">
          🔔 {cards.length} commande(s) à traiter maintenant
        </div>
      )}

      {/* 1 clic au début de la journée pour activer le son (obligatoire sur Chrome) */}
      {!armed && !hideStart && (
        <div className="fixed inset-x-0 bottom-0 z-[66] flex items-center justify-center gap-3 bg-gray-900/95 p-3 text-white">
          <span className="text-sm font-semibold">Active le son des commandes :</span>
          <button type="button" onClick={start} className="rounded-xl bg-emerald-500 px-5 py-2.5 text-base font-extrabold shadow-lg">▶ Commencer ma journée</button>
        </div>
      )}

      <button type="button" onClick={toggle} title={muted ? "Son coupé — cliquer pour activer" : armed ? "Son activé — cliquer pour couper" : "Cliquer pour activer le son des alertes"}
        className={"fixed bottom-16 right-4 z-[67] h-12 w-12 rounded-full shadow-xl text-xl " + (muted || !armed ? "bg-gray-400 animate-pulse" : "bg-emerald-600")}>
        {muted ? "🔕" : "🔔"}
      </button>
    </>
  );
}
