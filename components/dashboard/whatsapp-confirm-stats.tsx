import type { WaStats, WaGroup } from "@/lib/whatsapp/stats";

const p = (v: number | null) => (v == null ? "N/A" : `${v.toFixed(0)} %`);
const d = (v: number | null) => (v == null ? "N/A" : v < 90 ? `${Math.round(v)} min` : `${(v / 60).toFixed(1)} h`);
const m = (v: number | null) => (v == null ? "N/A" : `${Math.round(v)} DH`);

function Col({ title, g, color }: { title: string; g: WaGroup; color: string }) {
  return (
    <div className="rounded-lg border p-3 space-y-1.5">
      <div className={`text-xs font-semibold ${color}`}>{title}</div>
      <Row k="Commandes confirmées" v={String(g.confirmed)} />
      <Row k="Délai de confirmation (médiane)" v={d(g.medianDelayMin)} />
      <Row k="Taux de livraison" v={`${p(g.deliveryRate)}  (${g.delivered}/${g.terminated})`} />
      <Row k="Livrées / confirmée" v={p(g.deliveredPerConfirmed)} />
      <Row k="Marge avant pub / confirmée" v={m(g.marginPerConfirmed)} />
    </div>
  );
}
function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-2 text-xs"><span className="text-muted-foreground">{k}</span><span className="font-semibold tabular-nums">{v}</span></div>;
}

export function WhatsAppConfirmStats({ s }: { s: WaStats }) {
  return (
    <div className="rounded-xl border bg-card p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Confirmations WhatsApp automatiques</h3>
        {s.provisional && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">Provisoire (&lt; 30 commandes / groupe)</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {[["Messages envoyés", String(s.sent)], ["Échecs d'envoi", String(s.failed)], ["Confirmées par bouton", String(s.waConfirmed)], ["Modifications demandées", String(s.editRequests)]].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted/40 p-2"><div className="text-lg font-bold tabular-nums">{v}</div><div className="text-[11px] text-muted-foreground">{k}</div></div>
        ))}
      </div>
      <div className="text-xs text-muted-foreground">Taux de réponse (confirmé + modification) ÷ envoyés : <b>{p(s.responseRate)}</b></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Col title="✅ Confirmées par WhatsApp" g={s.wa} color="text-green-700" />
        <Col title="📞 Confirmées par la confirmatrice" g={s.agent} color="text-blue-700" />
      </div>
      <p className="text-[11px] text-muted-foreground">
        Taux de livraison = livrées ÷ colis terminés (en route exclus). Marge avant pub = prix − achat − emballage − livraison − montage − confirmation (10 DH facturés à la livraison pour l&apos;appel, 0 pour WhatsApp). La décision se prend après clôture des livraisons : les commandes récentes faussent le taux.
      </p>
    </div>
  );
}
