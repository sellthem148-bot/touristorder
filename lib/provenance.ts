// D'où viennent les clients (demande du gérant, 7 décembre 2026 : « savoir d'où viennent les clients »).
//
// Un PARTENAIRE — une agence de location, le flyer, une affiche — a un lien : l'adresse du site suivie de
// « ?via=<code> », et le QR code de ce lien. Un visiteur arrivé par ce lien garde le code dans son navigateur
// (30 jours), et chaque commande qu'il passe le porte (`Commande.provenance`) : le gérant sait qui lui amène
// des clients.
//
// Ce code vient du navigateur : c'est un REPÈRE pour le gérant, rien d'autre. Jamais un prix, jamais une
// remise, jamais une raison de refuser une commande — tout ce qui n'a pas la forme d'un code devient vide.
// Pur : partagé par le navigateur, le serveur et les tests.
import { slugDe } from "./slug";

/** Le paramètre de l'adresse : « touristorder.com/?via=flyer » (c'est celui que le QR du flyer porte déjà). */
export const PARAMETRE_DE_PROVENANCE = "via";
export const LONGUEUR_MAX_DU_CODE = 40;
/** Combien de temps le navigateur retient le lien par lequel le visiteur est arrivé. */
export const JOURS_DE_PROVENANCE = 30;
const DUREE_MS = JOURS_DE_PROVENANCE * 24 * 60 * 60 * 1000;

// Des minuscules, des chiffres et des tirets ; ni tiret au début ni à la fin ; 40 signes au plus.
const FORME = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Le code tel qu'on le garde, ou vide : tout ce qui n'est pas un code (autre type, autre forme) est écarté. */
export function codeDeProvenance(x: unknown): string {
  if (typeof x !== "string") return "";
  const code = x.trim().toLowerCase();
  return FORME.test(code) ? code : "";
}

/** Le code que porte une adresse (« ?via=flyer&x=1 » → « flyer »), ou vide. */
export function provenanceDeLAdresse(recherche: string): string {
  try {
    return codeDeProvenance(new URLSearchParams(recherche).get(PARAMETRE_DE_PROVENANCE));
  } catch {
    return "";
  }
}

/** Le code tiré du nom d'un partenaire : « Elite Home Group » → « elite-home-group ». */
export function codePourLeNom(nom: string): string {
  // Un nom sans lettre latine ni chiffre (écrit en hébreu, par exemple) ne donne aucun code lisible.
  if (!/[a-z0-9]/i.test(nom.normalize("NFD"))) return "partenaire";
  return codeDeProvenance(slugDe(nom).slice(0, LONGUEUR_MAX_DU_CODE).replace(/-+$/, "")) || "partenaire";
}

/** Un code que personne n'a encore : « agence », puis « agence-2 », « agence-3 »… */
export function codeLibre(base: string, pris: Iterable<string>): string {
  const deja = new Set(pris);
  if (!deja.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffixe = `-${i}`;
    const code = `${base.slice(0, LONGUEUR_MAX_DU_CODE - suffixe.length).replace(/-+$/, "")}${suffixe}`;
    if (!deja.has(code)) return code;
  }
}

/** Le lien à donner au partenaire (et que son QR code porte). */
export function lienDuPartenaire(site: string, code: string): string {
  return `${site.replace(/\/+$/, "")}/?${PARAMETRE_DE_PROVENANCE}=${code}`;
}

// ─── Ce que le navigateur garde ──────────────────────────────────────────

export type ProvenanceGardee = { via: string; le: number };

/** Ce que le navigateur écrit dans son stockage. */
export function aGarder(via: string, maintenant: number): string {
  return JSON.stringify({ via, le: maintenant } satisfies ProvenanceGardee);
}

/** Ce que le navigateur avait gardé, s'il est lisible et a moins de 30 jours. */
export function lireCeQuiEstGarde(brut: string | null | undefined, maintenant: number): ProvenanceGardee | null {
  if (!brut) return null;
  try {
    const data: unknown = JSON.parse(brut);
    if (!data || typeof data !== "object") return null;
    const { via, le } = data as { via?: unknown; le?: unknown };
    const code = codeDeProvenance(via);
    if (!code || typeof le !== "number" || !Number.isFinite(le)) return null;
    // Une date dans le futur (horloge déréglée) ne prolonge rien : on repart de maintenant.
    if (maintenant - Math.min(le, maintenant) >= DUREE_MS) return null;
    return { via: code, le: Math.min(le, maintenant) };
  } catch {
    return null;
  }
}

/**
 * Un visiteur arrive sur une page. Rend ce qu'il faut garder (rien si l'adresse ne porte pas de code), et
 * `nouvelle` : faut-il compter une arrivée de plus pour ce partenaire ? Oui la première fois, et quand le
 * code change ; revenir par le même lien ne compte pas deux fois, mais repousse les 30 jours.
 */
export function arrivee(recherche: string, brut: string | null | undefined, maintenant: number): { garder: string | null; nouvelle: string } {
  const via = provenanceDeLAdresse(recherche);
  if (!via) return { garder: null, nouvelle: "" };
  const avant = lireCeQuiEstGarde(brut, maintenant);
  return { garder: aGarder(via, maintenant), nouvelle: avant?.via === via ? "" : via };
}

// ─── Ce que le gérant lit ───────────────────────────────────────────────

type Connu = { code: string; nom: string };

/** Le nom à afficher pour le code d'une commande ; `null` pour un client arrivé directement. */
export function libelleDeProvenance(code: string, partenaires: Connu[]): string | null {
  if (!code) return null;
  return partenaires.find((p) => p.code === code)?.nom ?? `lien « ${code} »`;
}

/** Les commandes non annulées d'un même code : leur nombre, leur montant, la dernière. */
export type GroupeDeCommandes = { provenance: string; commandes: number; montant: number; derniere: Date | null };

export type LigneDeBilan = {
  code: string;
  nom: string;
  /** Un partenaire de la liste du gérant ; sinon un code lu sur des commandes sans partenaire de ce nom. */
  connu: boolean;
  /** Visiteurs arrivés par ce lien — inconnu (`null`) pour un code qui n'est pas dans la liste. */
  arrivees: number | null;
  commandes: number;
  montant: number;
  /** Les 30 derniers jours seulement. */
  commandesDuMois: number;
  derniere: Date | null;
};

/**
 * Le bilan affiché au gérant : une ligne par partenaire (même sans commande), puis les codes lus sur des
 * commandes qui ne sont à aucun partenaire, et à part les commandes arrivées sans lien (`directes`).
 * Les partenaires qui amènent le plus de commandes passent d'abord.
 */
export function bilanDesProvenances(
  partenaires: (Connu & { arrivees: number })[],
  depuisLeDebut: GroupeDeCommandes[],
  duMois: GroupeDeCommandes[],
): { lignes: LigneDeBilan[]; directes: { commandes: number; montant: number; commandesDuMois: number } } {
  const tout = new Map(depuisLeDebut.map((g) => [g.provenance, g]));
  const mois = new Map(duMois.map((g) => [g.provenance, g]));
  const ligne = (code: string, nom: string, connu: boolean, arrivees: number | null): LigneDeBilan => ({
    code, nom, connu, arrivees,
    commandes: tout.get(code)?.commandes ?? 0,
    montant: tout.get(code)?.montant ?? 0,
    commandesDuMois: mois.get(code)?.commandes ?? 0,
    derniere: tout.get(code)?.derniere ?? null,
  });
  const connus = new Set(partenaires.map((p) => p.code));
  const parActivite = (a: LigneDeBilan, b: LigneDeBilan) => b.commandes - a.commandes || b.montant - a.montant || a.nom.localeCompare(b.nom, "fr");
  const lignes = [
    ...partenaires.map((p) => ligne(p.code, p.nom, true, p.arrivees)).sort(parActivite),
    ...depuisLeDebut.filter((g) => g.provenance && !connus.has(g.provenance)).map((g) => ligne(g.provenance, `lien « ${g.provenance} »`, false, null)).sort(parActivite),
  ];
  return {
    lignes,
    directes: { commandes: tout.get("")?.commandes ?? 0, montant: tout.get("")?.montant ?? 0, commandesDuMois: mois.get("")?.commandes ?? 0 },
  };
}
