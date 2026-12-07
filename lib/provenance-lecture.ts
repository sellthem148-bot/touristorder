import "server-only";
import { prisma } from "./prisma";
import { bilanDesProvenances, type GroupeDeCommandes } from "./provenance";

/** Les partenaires du gérant (code → nom), pour nommer la provenance d'une commande. */
export async function partenairesConnus(): Promise<{ code: string; nom: string }[]> {
  return prisma.partenaire.findMany({ select: { code: true, nom: true } });
}

/** Les commandes non annulées, regroupées par provenance. */
async function groupes(depuis?: Date): Promise<GroupeDeCommandes[]> {
  const lus = await prisma.commande.groupBy({
    by: ["provenance"],
    where: { statut: { not: "ANNULEE" }, ...(depuis ? { createdAt: { gte: depuis } } : {}) },
    _count: { _all: true },
    _sum: { total: true },
    _max: { createdAt: true },
  });
  return lus.map((g) => ({ provenance: g.provenance, commandes: g._count._all, montant: g._sum.total ?? 0, derniere: g._max.createdAt }));
}

/** Le bilan de la page « Partenaires » : qui amène des visiteurs et des commandes. */
export async function lireLeBilanDesProvenances(maintenant = new Date()) {
  const [partenaires, depuisLeDebut, duMois] = await Promise.all([
    prisma.partenaire.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, nom: true, code: true, arrivees: true } }),
    groupes(),
    groupes(new Date(maintenant.getTime() - 30 * 24 * 60 * 60 * 1000)),
  ]);
  return { partenaires, ...bilanDesProvenances(partenaires, depuisLeDebut, duMois) };
}
