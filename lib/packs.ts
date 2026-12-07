// Les packs tout prêts (demande du gérant, 7 décembre 2026 : « fais le 4 » — « un pack arrivée (eau, lait, pain,
// café, œufs…) qu'on met au panier d'un geste »).
//
// Un pack est un RACCOURCI : une liste d'articles en vente et leurs quantités, que le gérant compose dans son
// espace (page « Packs »). Le client l'ajoute d'un geste, et ses articles arrivent au panier comme des lignes
// ordinaires, à leur prix du moment — il change ensuite les quantités ou retire ce qu'il veut.
// Un pack n'a ni prix à lui ni remise : le montant affiché est la somme de ses articles, recalculée à chaque
// page. Rien ne change donc dans une commande, la liste de courses, les calculs ni les exports.
// Pur : partagé par le serveur, le navigateur et les tests.

export const PACKS_MAX = 30;
export const ARTICLES_MAX_PAR_PACK = 30;
export const QUANTITE_MAX_DANS_UN_PACK = 20;
export const NOM_DE_PACK_MAX = 60;
export const DESCRIPTION_DE_PACK_MAX = 200;
/** Sous ce nombre d'articles disponibles, un pack n'est pas proposé : il ne serait plus un pack. */
export const ARTICLES_MIN_POUR_PROPOSER = 2;

export type LigneDePack<P> = { produit: P; quantite: number };

/** Le montant d'un pack : la somme de ses articles, au prix du moment (agorot). */
export function totalDuPack(lignes: LigneDePack<{ prix: number }>[]): number {
  return lignes.reduce((somme, l) => somme + l.produit.prix * l.quantite, 0);
}

/** Ce que le pack ajoute au panier : les quantités comptent (six bouteilles d'eau = six articles), comme au compteur du panier. */
export function articlesDuPack(lignes: LigneDePack<unknown>[]): number {
  return lignes.reduce((somme, l) => somme + l.quantite, 0);
}

/** Un pack se propose s'il lui reste assez d'articles disponibles. */
export function estProposable(lignes: LigneDePack<unknown>[]): boolean {
  return lignes.length >= ARTICLES_MIN_POUR_PROPOSER;
}

/** Une quantité saisie par le gérant : un entier de 1 à 20, ou `null`. */
export function quantiteDansUnPack(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && /^\d{1,3}$/.test(x.trim()) ? Number(x.trim()) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= QUANTITE_MAX_DANS_UN_PACK ? n : null;
}

/** Le nom d'un pack tel qu'on le garde : espaces resserrés ; `null` s'il est trop court ou trop long. */
export function nomDePack(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const nom = x.replace(/\s+/g, " ").trim();
  return nom.length >= 2 && nom.length <= NOM_DE_PACK_MAX ? nom : null;
}

/** Sa description (facultative) : une ligne, 200 signes au plus ; `null` si elle est trop longue. */
export function descriptionDePack(x: unknown): string | null {
  if (typeof x !== "string") return "";
  const description = x.replace(/\s+/g, " ").trim();
  return description.length <= DESCRIPTION_DE_PACK_MAX ? description : null;
}

/** Pourquoi un article ne peut pas entrer dans un pack, ou `null` s'il le peut. */
export function refusDansUnPack(p: { prix: number; aDesOptions: boolean }): string | null {
  if (p.aDesOptions) return "Cet article a des options à choisir (taille, couleur…) : il ne peut pas entrer dans un pack.";
  if (p.prix <= 0) return "Cet article n'a pas encore de prix : il ne peut pas entrer dans un pack.";
  return null;
}

/** Pourquoi une ligne d'un pack n'est pas proposée aux clients en ce moment, ou `null` si elle l'est. */
export function ligneEnSommeil(p: { actif: boolean; prix: number; epuise: boolean; aDesOptions: boolean; categorieActive: boolean }): string | null {
  if (!p.actif || !p.categorieActive) return "masqué";
  if (p.prix <= 0) return "sans prix";
  if (p.epuise) return "épuisé";
  if (p.aDesOptions) return "options à choisir";
  return null;
}
