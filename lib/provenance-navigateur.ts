// Navigateur seulement : ce que le navigateur du visiteur garde du lien par lequel il est arrivé
// (règles et format : lib/provenance.ts). Rien n'est envoyé au serveur avant une commande, sauf le
// compte d'une arrivée de plus pour le partenaire (app/(boutique)/actions.ts, `noterArrivee`).
import { arrivee, lireCeQuiEstGarde } from "./provenance";

const CLE = "provenance-v1";
const EVENEMENT = "provenance-changee";
// Navigation privée ou stockage refusé : le code vit en mémoire, le temps de la visite.
let enMemoire: string | null = null;

function lireBrut(): string | null {
  try {
    return window.localStorage.getItem(CLE) ?? enMemoire;
  } catch {
    return enMemoire;
  }
}

function ecrireBrut(valeur: string) {
  enMemoire = valeur;
  try {
    window.localStorage.setItem(CLE, valeur);
  } catch {
    // Reste en mémoire.
  }
}

/** Le code gardé par ce navigateur (vide s'il n'y en a pas, ou s'il a plus de 30 jours). */
export function provenanceGardee(): string {
  if (typeof window === "undefined") return "";
  return lireCeQuiEstGarde(lireBrut(), Date.now())?.via ?? "";
}

/**
 * À l'arrivée sur une page : retient le code que porte l'adresse (« ?via=flyer »).
 * Rend ce code si c'est une NOUVELLE arrivée, à compter pour le partenaire ; vide sinon.
 */
export function retenirLArrivee(recherche: string): string {
  const { garder, nouvelle } = arrivee(recherche, lireBrut(), Date.now());
  if (garder === null) return "";
  ecrireBrut(garder);
  window.dispatchEvent(new Event(EVENEMENT));
  return nouvelle;
}

/** Pour `useSyncExternalStore` : prévenu quand le code gardé change (ici, ou dans un autre onglet). */
export function suivreLaProvenance(prevenir: () => void): () => void {
  window.addEventListener(EVENEMENT, prevenir);
  window.addEventListener("storage", prevenir);
  return () => {
    window.removeEventListener(EVENEMENT, prevenir);
    window.removeEventListener("storage", prevenir);
  };
}
