import "server-only";
import { prisma } from "./prisma";
import { produitsCommandables, type ProduitPublic } from "./catalogue";
import { textePack } from "./i18n/catalogue";
import type { Langue } from "./langues";
import { articlesDuPack, estProposable, totalDuPack, type LigneDePack } from "./packs";

/** Un pack tel que la boutique le reçoit : ses articles disponibles, son montant du moment. */
export type PackPublic = {
  id: string;
  nom: string;
  description: string;
  lignes: LigneDePack<ProduitPublic>[];
  /** La somme de ses articles, au prix du moment (agorot). */
  total: number;
  /** Ce qu'il ajoute au panier, quantités comprises. */
  articles: number;
};

/**
 * Les packs proposés aux clients, dans l'ordre du gérant : ceux qu'il laisse en ligne et à qui il reste au
 * moins deux articles disponibles. Un article masqué, épuisé ou sans prix n'y figure pas (le pack se propose
 * sans lui, à son montant du moment). Les noms des packs de départ sont lus dans la langue du client.
 */
export async function packsProposes(langue: Langue = "fr"): Promise<PackPublic[]> {
  const packs = await prisma.pack.findMany({
    where: { actif: true },
    orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
    select: { id: true, nom: true, description: true, lignes: { orderBy: [{ ordre: "asc" }, { id: "asc" }], select: { produitId: true, quantite: true } } },
  });
  if (packs.length === 0) return [];
  const produits = new Map((await produitsCommandables([...new Set(packs.flatMap((p) => p.lignes.map((l) => l.produitId)))], langue)).map((p) => [p.id, p]));
  return packs.flatMap((pack) => {
    const lignes = pack.lignes.flatMap((l) => {
      const produit = produits.get(l.produitId);
      return produit ? [{ produit, quantite: l.quantite }] : [];
    });
    if (!estProposable(lignes)) return [];
    return [{ id: pack.id, nom: textePack(pack.nom, langue), description: textePack(pack.description, langue), lignes, total: totalDuPack(lignes), articles: articlesDuPack(lignes) }];
  });
}
