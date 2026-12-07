"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { noterArrivee } from "@/app/(boutique)/actions";
import { provenanceGardee, retenirLArrivee, suivreLaProvenance } from "@/lib/provenance-navigateur";

/**
 * Retient d'où vient le visiteur : le QR code d'un flyer ou le lien d'une agence mène à une adresse du site
 * qui porte « ?via=<code> » (lib/provenance.ts). N'affiche rien, et ne dit rien au client.
 * L'adresse est lue dans le navigateur (`window.location`), pas par `useSearchParams` : rien n'attend.
 */
export function Provenance() {
  const chemin = usePathname();
  useEffect(() => {
    const nouvelle = retenirLArrivee(window.location.search);
    // Une arrivée de plus pour ce partenaire : un simple compteur, dont rien ne dépend.
    if (nouvelle) void noterArrivee(nouvelle).catch(() => {});
  }, [chemin]);
  return null;
}

/** Le code gardé par ce navigateur (vide côté serveur et pour un visiteur arrivé directement). */
export function useProvenance(): string {
  return useSyncExternalStore(suivreLaProvenance, provenanceGardee, () => "");
}
