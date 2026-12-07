import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { lireGroupes, type GroupeOptions } from "./options";
import { estBadge, type Badge } from "./choix-commande";
import type { Langue } from "./langues";
import { dictionnaire } from "./i18n";
import { descriptionArticle, nomArticle, traduireGroupes } from "./i18n/catalogue";
import { nomDuRayon, nomDuSousRayon } from "./i18n/rayons";
import { classer, ficheDe, motsDeRecherche, type Fiche } from "./recherche";
import { PHOTOS_POUR_UNE_RANGEE, photosDAbord, sousRayonDe } from "./sous-rayons";
import { reperesPour, vueDuGerant, type Repere } from "./vue-gerant";
import { DOSSIER_PHOTOS_FRAIS } from "./credits-photos";

// Ce qu'une page PUBLIQUE lit d'un produit. Jamais le prix d'achat,
// la boutique ni le lien Wolt : ils sont à toi seul.
export const PRODUIT_PUBLIC = {
  id: true,
  nom: true,
  description: true,
  prix: true,
  prixBarre: true,
  photoUrl: true,
  epuise: true,
  badge: true,
  options: true,
  categorie: { select: { nom: true, slug: true, emoji: true } },
} satisfies Prisma.ProduitSelect;

type Brut = Prisma.ProduitGetPayload<{ select: typeof PRODUIT_PUBLIC }>;

/** Un produit tel qu'une page publique le reçoit (options lues, badge vérifié). */
export type ProduitPublic = Omit<Brut, "options" | "badge" | "prixBarre"> & {
  options: GroupeOptions[];
  badge: Badge;
  prixBarre: number | null;
  /** Le sous-rayon de l'article dans son rayon (« eaux », « colas »… ou « autres ») : lib/sous-rayons.ts. */
  sousRayon: string;
  /**
   * La photo de Wolt d'un article qui n'a pas la sienne, ou qui n'a qu'une photo libre du site (lib/vue-gerant.ts) :
   * pour le gérant connecté, avec son raccourci ; pour tout le monde si le réglage « Photos de Wolt pour tout le
   * monde » est coché. Sinon `null` : un visiteur ne reçoit même pas son adresse.
   * Quand elle remplace une photo libre, `photoUrl` arrive VIDE : la page ne montre qu'une photo par article.
   */
  repere: Repere | null;
};

/**
 * Le produit tel que le client le lit, dans sa langue : le nom, la description et les noms des options
 * de départ sont traduits (lib/i18n/catalogue) ; ce que le gérant a écrit lui-même reste tel quel.
 * Sans langue : en français (les textes de la base).
 */
function versPublic(p: Brut, langue: Langue = "fr", repere: Repere | null = null): ProduitPublic {
  return {
    ...p,
    nom: nomArticle(p.nom, langue),
    description: descriptionArticle(p.description, langue),
    options: traduireGroupes(lireGroupes(p.options), langue),
    badge: estBadge(p.badge) ? p.badge : "",
    // Un ancien prix qui n'est pas plus cher n'est pas une promo.
    prixBarre: p.prixBarre != null && p.prixBarre > p.prix ? p.prixBarre : null,
    // D'après le nom FRANÇAIS (celui de la base), avant sa traduction.
    sousRayon: sousRayonDe(p.categorie.slug, p.nom),
    // La photo de Wolt a pris la place de la photo libre du site : la page ne reçoit que celle de Wolt.
    photoUrl: repere?.remplace ? "" : p.photoUrl,
    repere,
  };
}

/**
 * Une liste de produits telle que la page la reçoit. Les articles sans photo (ou qui n'ont qu'une photo libre du
 * site) portent celle de Wolt (`repere`) pour qui a le droit de la voir — le gérant connecté, ou tout le monde si
 * le réglage est coché (lib/vue-gerant.ts) ; sinon rien.
 */
async function versPublics(liste: Brut[], langue: Langue): Promise<ProduitPublic[]> {
  const reperes = await reperesPour(liste);
  return liste.map((p) => versPublic(p, langue, reperes.get(p.id) ?? null));
}

/**
 * Pour le PANIER, qui ne montre jamais une photo de Wolt : la photo du site telle que ce visiteur la voit. Une
 * photo libre que celle de Wolt remplace sur les cartes n'y est plus non plus (sinon l'article aurait une image
 * sur sa carte et une autre dans le panier). `nom` : le nom FRANÇAIS de la base, avant traduction.
 */
async function sansPhotosRemplacees<T extends { id: string; nom: string; photoUrl: string }>(liste: T[]): Promise<T[]> {
  const reperes = await reperesPour(liste);
  return liste.map((p) => (reperes.get(p.id)?.remplace ? { ...p, photoUrl: "" } : p));
}

// En ligne, avec un prix (0 = « à définir »), dans une catégorie visible.
const VISIBLE = { actif: true, prix: { gt: 0 }, categorie: { active: true } } satisfies Prisma.ProduitWhereInput;
const ORDRE: Prisma.ProduitOrderByWithRelationInput[] = [{ epuise: "asc" }, { ordre: "asc" }, { nom: "asc" }, { id: "asc" }];

export async function categoriesVisibles() {
  return prisma.categorie.findMany({
    where: { active: true, produits: { some: { actif: true, prix: { gt: 0 } } } },
    orderBy: [{ ordre: "asc" }, { nom: "asc" }],
    select: { id: true, nom: true, slug: true, emoji: true, _count: { select: { produits: { where: { actif: true, prix: { gt: 0 } } } } } },
  });
}

export async function produitsDeLaCategorie(slug: string, langue: Langue = "fr") {
  const liste = await prisma.produit.findMany({
    where: { ...VISIBLE, categorie: { active: true, slug } },
    orderBy: ORDRE,
    select: PRODUIT_PUBLIC,
  });
  return versPublics(liste, langue);
}

/**
 * La vitrine de l'accueil : chaque rayon et ses premiers articles. Une rangée se lit mieux quand ses tuiles
 * ont la même hauteur : si le rayon a assez d'articles avec photo, la rangée ne montre qu'eux ; sinon ses
 * premiers articles, tels quels.
 */
export async function vitrine(parCategorie = 10, langue: Langue = "fr") {
  const categories = await categoriesVisibles();
  // Là où les photos de Wolt se montrent, une photo libre du site ne se voit pas : seules comptent, pour former
  // une rangée « avec photo », celles que le gérant a posées lui-même (sinon la Crèmerie n'aurait montré que ses
  // quatre boîtes d'œufs).
  const vue = await vueDuGerant();
  const aSaPhoto: Prisma.ProduitWhereInput = vue.photosDeWolt ? { photoUrl: { not: "" }, NOT: { photoUrl: { startsWith: `${DOSSIER_PHOTOS_FRAIS}/` } } } : { photoUrl: { not: "" } };
  return Promise.all(
    categories.map(async (c) => {
      const lire = (where: Prisma.ProduitWhereInput) =>
        prisma.produit.findMany({ where: { ...VISIBLE, categorieId: c.id, ...where }, orderBy: ORDRE, take: parCategorie, select: PRODUIT_PUBLIC });
      const avecPhoto = await lire(aSaPhoto);
      const produits = avecPhoto.length >= PHOTOS_POUR_UNE_RANGEE ? avecPhoto : await lire({});
      return { categorie: c, produits: await versPublics(produits, langue), total: c._count.produits };
    }),
  );
}

/**
 * Les articles d'un pack tout prêt tels que la boutique les montre (lib/packs.ts) : en vente, pas épuisés, et
 * sans option à choisir — tout ce qu'un geste peut mettre au panier. Les autres ne sont pas rendus.
 */
export async function produitsCommandables(ids: string[], langue: Langue = "fr"): Promise<ProduitPublic[]> {
  if (ids.length === 0) return [];
  const liste = await prisma.produit.findMany({ where: { ...VISIBLE, epuise: false, id: { in: ids } }, select: PRODUIT_PUBLIC });
  return (await versPublics(liste, langue)).filter((p) => p.options.length === 0);
}

/** « Les plus demandés » : les produits marqués Populaire ou Promo. */
export async function misEnAvant(nombre = 12, langue: Langue = "fr") {
  const liste = await prisma.produit.findMany({
    where: { ...VISIBLE, epuise: false, badge: { in: ["populaire", "promo"] } },
    orderBy: [{ badge: "asc" }, ...ORDRE],
    take: nombre,
    select: PRODUIT_PUBLIC,
  });
  return versPublics(liste, langue);
}

// Ce que la recherche lit de chaque article en vente : peu de chose, gardé quelques secondes. La recherche de
// l'en-tête interroge le site pendant que le visiteur tape : sans cela, chaque lettre relirait tout le catalogue.
type ArticleCherche = { id: string; nom: string; description: string; photoUrl: string; categorie: { nom: string; slug: string } };
const DUREE_DU_RELEVE = 20_000;
let releve: { lu: number; articles: ArticleCherche[]; fiches: Map<Langue, Map<string, Fiche>> } | null = null;

async function articlesAChercher() {
  if (releve && Date.now() - releve.lu < DUREE_DU_RELEVE) return releve;
  const articles = await prisma.produit.findMany({
    where: VISIBLE,
    orderBy: ORDRE,
    select: { id: true, nom: true, description: true, photoUrl: true, categorie: { select: { nom: true, slug: true } } },
  });
  // Les articles avec photo d'abord : à réponse égale, les grandes tuiles se suivent.
  releve = { lu: Date.now(), articles: photosDAbord(articles), fiches: new Map() };
  return releve;
}

/** Ce qu'on cherche dans un article pour un client de cette langue : le français de la base ET sa traduction. */
function fichesPour(langue: Langue, source: NonNullable<typeof releve>): Map<string, Fiche> {
  const connues = source.fiches.get(langue);
  if (connues) return connues;
  const t = dictionnaire(langue);
  const fiches = new Map(
    source.articles.map((a) => [
      a.id,
      ficheDe(
        [a.nom, nomArticle(a.nom, langue)],
        [
          a.description,
          descriptionArticle(a.description, langue),
          a.categorie.nom,
          nomDuRayon(a.categorie, t),
          nomDuSousRayon(a.categorie.slug, sousRayonDe(a.categorie.slug, a.nom), t),
        ],
      ),
    ]),
  );
  source.fiches.set(langue, fiches);
  return fiches;
}

/**
 * La recherche du client (lib/recherche.ts) : sans accents ni tirets, chaque mot tapé doit se retrouver dans
 * l'article — « coca zero » trouve « Coca-Cola Zero », « oeufs » trouve « Œufs ». Les articles dont le NOM
 * répond passent d'abord, puis ceux que leur description, leur rayon ou leur sous-rayon font trouver (à réponse
 * égale : ceux qui ont une photo, puis l'ordre du catalogue — la page les affiche dans cet ordre). Dans une
 * autre langue que le français, on cherche aussi dans la traduction (« молоко » trouve « Lait 3 % 1 L ») ; un
 * nom français ou une marque se cherche toujours directement.
 */
export async function rechercher(texte: string, langue: Langue = "fr", maximum = 60) {
  const mots = motsDeRecherche(texte);
  if (mots.length === 0) return [];
  const source = await articlesAChercher();
  const fiches = fichesPour(langue, source);
  const ids = classer(source.articles, (a) => fiches.get(a.id) ?? { nom: "", autres: "" }, mots, maximum).map((a) => a.id);
  if (ids.length === 0) return [];
  // Relus à l'instant, avec la même condition : un article masqué depuis le relevé ne ressort pas.
  const liste = await prisma.produit.findMany({ where: { ...VISIBLE, id: { in: ids } }, select: PRODUIT_PUBLIC });
  const parId = new Map((await versPublics(liste, langue)).map((p) => [p.id, p]));
  return ids.flatMap((id) => parId.get(id) ?? []);
}

/** Prix, options et disponibilité actuels des produits d'un panier. */
export async function etatDuPanier(ids: string[], langue: Langue = "fr") {
  const uniques = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0 && id.length < 40))].slice(0, 100);
  if (uniques.length === 0) return [];
  const liste = await prisma.produit.findMany({
    where: { id: { in: uniques }, ...VISIBLE, epuise: false },
    select: { id: true, nom: true, prix: true, photoUrl: true, options: true },
  });
  return (await sansPhotosRemplacees(liste)).map((p) => ({ ...p, nom: nomArticle(p.nom, langue), options: traduireGroupes(lireGroupes(p.options), langue) }));
}

/** Des produits précis, encore en ligne (pour « mes articles préférés »), dans l'ordre demandé. */
export async function produitsParIds(ids: string[], langue: Langue = "fr") {
  if (ids.length === 0) return [];
  const liste = await prisma.produit.findMany({ where: { id: { in: ids.slice(0, 50) }, ...VISIBLE }, select: PRODUIT_PUBLIC });
  const parId = new Map((await versPublics(liste, langue)).map((p) => [p.id, p]));
  return ids.map((id) => parId.get(id)).filter((p): p is ProduitPublic => !!p);
}

/** Ce qu'il faut d'un produit pour le remettre dans un panier (« commander à nouveau »). */
export async function produitsPourLePanier(ids: string[], langue: Langue = "fr") {
  if (ids.length === 0) return [];
  const liste = await prisma.produit.findMany({
    where: { id: { in: ids.slice(0, 100) }, ...VISIBLE, epuise: false },
    select: { id: true, nom: true, prix: true, photoUrl: true, options: true, categorie: { select: { emoji: true } } },
  });
  return (await sansPhotosRemplacees(liste)).map((p) => ({ ...p, nom: nomArticle(p.nom, langue), options: traduireGroupes(lireGroupes(p.options), langue) }));
}
