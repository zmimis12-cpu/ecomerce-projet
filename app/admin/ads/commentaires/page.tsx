import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loadAutoReplyCfg } from "@/lib/meta/comment-autoreply";
import { saveAutoReply, saveMetaLaunchToken } from "@/lib/meta/comment-autoreply-actions";

export const metadata: Metadata = { title: "Réponse commentaires" };
export const dynamic = "force-dynamic";

type LogRow = { t: string; net: string; id: string; who: string; msg: string; pub: string; dm: string };

export default async function CommentairesPage() {
  await requireRole(["super_admin", "admin", "manager"]);
  const cfg = await loadAutoReplyCfg();
  const [{ data: st }, { data: po }, { data: tk }] = await Promise.all([
    supabaseAdmin.from("app_settings").select("value").eq("key", "comment_autoreply_state").maybeSingle(),
    supabaseAdmin.from("app_settings").select("value").eq("key", "comment_autoreply_posts").maybeSingle(),
    supabaseAdmin.from("app_settings").select("value").eq("key", "meta_launch_token").maybeSingle(),
  ]);
  const parse = (v: unknown) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
  const log: LogRow[] = parse((st as { value?: unknown } | null)?.value)?.log ?? [];
  const posts = parse((po as { value?: unknown } | null)?.value) as { at?: string; posts?: Record<string, { link: string; produit: string; prix: string }> } | null;
  const tok = parse((tk as { value?: unknown } | null)?.value) as { token?: string; scopes?: string[]; updated_at?: string } | null;
  const need = ["pages_manage_engagement", "pages_messaging", "instagram_manage_comments", "instagram_manage_messages"];
  const missing = need.filter((p) => !(tok?.scopes ?? []).includes(p));
  const fmt = (s: string) => new Date(s).toLocaleString("fr-MA", { timeZone: "Africa/Casablanca", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Réponse auto aux commentaires</h1>
        <p className="text-sm text-muted-foreground">Facebook + Instagram, posts des pubs actives (page Hajtek Zone). Réponse publique courte (sans lien) + message privé avec le lien de la page du produit. Vérifié toutes les 15 min.</p>
      </div>
      <form action={saveAutoReply} className="space-y-3 rounded-xl border bg-card p-4 text-sm">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="enabled" defaultChecked={cfg.enabled} /> Activé {cfg.enabled && cfg.since ? <span className="font-normal text-muted-foreground">(commentaires depuis le {fmt(cfg.since)})</span> : null}</label>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="checkbox" name="fb" defaultChecked={cfg.fb} /> Facebook</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="ig" defaultChecked={cfg.ig} /> Instagram</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="dm" defaultChecked={cfg.dm} /> Message privé avec le lien</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="inbox" defaultChecked={cfg.inbox} /> Répondre aux messages reçus (Messenger + Insta)</label>
        </div>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Réponse publique (sous le commentaire) — {"{name}"} = prénom (Facebook)</span>
          <textarea name="publicText" dir="rtl" rows={2} defaultValue={cfg.publicText} className="w-full rounded border px-2 py-1" /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Message privé — {"{produit}"} {"{prix}"} {"{lien}"}</span>
          <textarea name="dmText" dir="rtl" rows={6} defaultValue={cfg.dmText} className="w-full rounded border px-2 py-1" /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Commentaire négatif : mots qui le détectent (séparés par des virgules)</span>
          <textarea name="negWords" dir="rtl" rows={2} defaultValue={cfg.negWords} className="w-full rounded border px-2 py-1" /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Réponse publique positive au commentaire négatif (pas de message privé ni de lien)</span>
          <textarea name="negText" dir="rtl" rows={3} defaultValue={cfg.negText} className="w-full rounded border px-2 py-1" /></label>
        <label className="block space-y-1"><span className="text-xs text-muted-foreground">Réponse aux messages reçus (1 fois par personne / 7 jours, jamais si la page a écrit dans les 24 h) — {"{liens}"} = produits en pub + liens</span>
          <textarea name="inboxText" dir="rtl" rows={6} defaultValue={cfg.inboxText} className="w-full rounded border px-2 py-1" /></label>
        <div className="flex gap-4">
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Max réponses / 15 min</span><input name="maxPerRun" type="number" defaultValue={cfg.maxPerRun} className="w-24 rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Ignorer commentaires de plus de (h)</span><input name="maxAgeH" type="number" defaultValue={cfg.maxAgeH} className="w-24 rounded border px-2 py-1" /></label>
        </div>
        <button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Enregistrer</button>
      </form>

      <form action={saveMetaLaunchToken} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <p className="font-semibold">Token Meta système (deals)</p>
        <p className="text-xs text-muted-foreground">Actuel : …{tok?.token?.slice(-4) ?? "—"}{tok?.updated_at ? ` · mis à jour ${fmt(tok.updated_at)}` : ""} · {tok?.scopes ? (missing.length ? `permissions manquantes : ${missing.join(", ")}` : "permissions OK ✅") : "permissions non vérifiées"}</p>
        <div className="flex gap-2"><input name="token" type="password" autoComplete="off" placeholder="Coller le nouveau token (EAA…)" className="flex-1 rounded border px-2 py-1" />
          <button className="rounded-lg border px-3 py-1">Remplacer</button></div>
        <p className="text-xs text-muted-foreground">Le token est vérifié auprès de Meta avant d&apos;être enregistré. Il n&apos;est jamais affiché.</p>
      </form>

      <div className="rounded-xl border bg-card p-4 text-sm">
        <p className="font-semibold">Posts suivis ({Object.keys(posts?.posts ?? {}).length}){posts?.at ? ` · mis à jour ${fmt(posts.at)}` : ""}</p>
        <ul className="mt-2 space-y-1 text-xs">
          {Object.entries(posts?.posts ?? {}).map(([id, p]) => <li key={id}><span className="font-mono">{id.split("_")[1]}</span> → {p.produit} · {p.prix} DH · <span className="text-muted-foreground">{p.link}</span></li>)}
        </ul>
      </div>

      <div className="rounded-xl border bg-card p-4 text-sm">
        <p className="font-semibold">Dernières réponses</p>
        <table className="mt-2 w-full text-xs">
          <thead><tr className="text-left text-muted-foreground"><th>Quand</th><th>Réseau</th><th>Qui</th><th>Commentaire</th><th>Public</th><th>Privé</th></tr></thead>
          <tbody>{log.slice(0, 100).map((l) => (
            <tr key={l.id} className="border-t"><td className="py-1">{fmt(l.t)}</td><td>{l.net === "fb" ? "Facebook" : "Instagram"}</td><td>{l.who}</td><td dir="auto">{l.msg}</td><td>{l.pub}</td><td>{l.dm}</td></tr>
          ))}</tbody>
        </table>
        {!log.length && <p className="text-xs text-muted-foreground">Aucune réponse pour l&apos;instant.</p>}
      </div>
    </div>
  );
}
