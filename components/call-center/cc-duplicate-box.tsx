"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { resolveDuplicate } from "@/lib/call-center/actions";

/** Bandeau « doublon probable » sur la fiche commande du call center, avec Fusionner / Garder. */
export function CcDuplicateBox({ orderId, origId, origNumber, origStatus, reason, canAct }: {
  orderId: string; origId: string | null; origNumber: string | null; origStatus: string | null; reason: string | null; canAct: boolean;
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const router = useRouter();
  const go = (c: "merge" | "keep") => start(async () => {
    const r = await resolveDuplicate(orderId, c);
    if (!r.ok) setErr(r.error ?? "Erreur"); else router.refresh();
  });
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm">
      <p className="font-bold text-red-800">🔁 Doublon probable{origNumber ? <> de <Link className="underline" href={`/admin/call-center/orders/${origId}`}>{origNumber}</Link></> : null}</p>
      <p className="mt-1 text-red-700">{reason ?? "même client, même produit"}{origStatus ? ` · commande d'origine : ${origStatus}` : ""}</p>
      <p className="mt-1 text-xs text-red-700">Appelle le client : s&apos;il veut seulement 1 colis → Fusionner. S&apos;il veut vraiment une 2e commande → Garder.</p>
      {canAct && (
        <div className="mt-3 flex gap-2">
          <button disabled={pending} onClick={() => go("merge")} className="flex-1 rounded-full border border-gray-400 bg-white px-3 py-2 font-semibold">Fusionner (annuler celle-ci)</button>
          <button disabled={pending} onClick={() => go("keep")} className="flex-1 rounded-full bg-green-600 px-3 py-2 font-semibold text-white">Garder (2e colis)</button>
        </div>
      )}
      {err && <p className="mt-2 text-xs font-semibold text-red-700">{err}</p>}
    </div>
  );
}
