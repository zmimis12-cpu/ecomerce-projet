"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Alerte call center : vérifie toutes les N s (réglable : Call Center → Agents) s'il y a une nouvelle
 * commande, une commande revenue « Nouvelle » (rappel) ou un rappel arrivé à l'heure.
 * → son fort + notification + bandeau, et la page se met à jour toute seule (router.refresh).
 */
type Pulse = { ok: boolean; newIds: string[]; dueIds: string[]; alerts: { enabled: boolean; interval: number; beeps: number } };

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}
function ring(beeps: number) {
  const a = audio(); if (!a) return;
  const t0 = a.currentTime + 0.05;
  for (let i = 0; i < beeps; i++) {
    for (const [j, f] of [[0, 988], [1, 740]] as const) {
      const o = a.createOscillator(), g = a.createGain();
      o.type = "square"; o.frequency.value = f;
      const st = t0 + i * 0.7 + j * 0.25;
      g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.9, st + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      o.connect(g).connect(a.destination); o.start(st); o.stop(st + 0.24);
    }
  }
}

export function CcAlerts() {
  const router = useRouter();
  const [muted, setMuted] = useState(false);
  const [armed, setArmed] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const seen = useRef<{ n: Set<string>; d: Set<string> } | null>(null);
  const cfg = useRef({ enabled: true, interval: 20, beeps: 4 });
  const mutedRef = useRef(false);
  const baseTitle = useRef("");

  useEffect(() => {
    try { const m = localStorage.getItem("cc_alert_muted") === "1"; setMuted(m); mutedRef.current = m; } catch { /* */ }
    baseTitle.current = document.title;
    const unlock = () => { if (audio()?.state === "running") setArmed(true); };
    document.addEventListener("pointerdown", unlock);
    return () => document.removeEventListener("pointerdown", unlock);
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
            const addN = [...n].filter((x) => !prev.n.has(x)).length;
            const addD = [...d].filter((x) => !prev.d.has(x)).length;
            const changed = addN || addD || n.size !== prev.n.size || d.size !== prev.d.size;
            if ((addN || addD) && p.alerts.enabled) {
              const msg = [addN ? `🆕 ${addN} commande(s) Nouvelle(s)` : "", addD ? `📞 ${addD} rappel(s) à faire maintenant` : ""].filter(Boolean).join(" · ");
              setBanner(msg);
              document.title = `🔔 (${addN + addD}) ${baseTitle.current}`;
              if (!mutedRef.current) ring(p.alerts.beeps);
              try { if ("Notification" in window && Notification.permission === "granted") new Notification("Call Center HajtekZone", { body: msg, tag: "cc-alert", requireInteraction: true }); } catch { /* */ }
            }
            if (changed) router.refresh();
          }
          seen.current = { n, d };
        }
      } catch { /* réseau : on réessaie */ }
      // onglet caché → 3× moins souvent (économie Vercel)
      if (!stop) timer = setTimeout(tick, Math.max(30, cfg.current.interval) * (document.hidden ? 3 : 1) * 1000);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [router]);

  const toggle = () => {
    audio();
    if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
    const m = !muted && armed ? true : false;
    setArmed(true); setMuted(m); mutedRef.current = m;
    try { localStorage.setItem("cc_alert_muted", m ? "1" : "0"); } catch { /* */ }
    if (!m) ring(1);
  };

  return (
    <>
      {banner && (
        <div className="fixed top-3 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-white shadow-xl flex items-center gap-3">
          <span>{banner}</span>
          <button type="button" className="rounded bg-white/25 px-2 py-0.5 text-xs" onClick={() => { setBanner(null); document.title = baseTitle.current; }}>OK</button>
        </div>
      )}
      <button type="button" onClick={toggle} title={muted ? "Son coupé — cliquer pour activer" : armed ? "Son activé — cliquer pour couper" : "Cliquer pour activer le son des alertes"}
        className={"fixed bottom-4 right-4 z-[60] h-12 w-12 rounded-full shadow-xl text-xl " + (muted || !armed ? "bg-gray-400 animate-pulse" : "bg-emerald-600")}>
        {muted ? "🔕" : "🔔"}
      </button>
    </>
  );
}
