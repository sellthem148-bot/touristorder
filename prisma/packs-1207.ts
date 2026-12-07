// Les packs tout prêts de départ (7 décembre 2026 : « fais le 4 » — « un pack arrivée (eau, lait, pain, café,
// œufs…) qu'on met au panier d'un geste. Tu choisis ce qu'il y a dedans. »).
//
// Trois PROPOSITIONS, faites d'articles que le site vend ce jour-là, à leur prix habituel (un pack n'a ni prix
// à lui ni remise : lib/packs.ts). Installées une seule fois (`installerLesPacksDeDepart`), seulement s'il n'a
// encore aucun pack ; ensuite tout est à lui dans son espace, page « Packs » : il change, masque ou supprime.
// Un article est désigné par son nom FRANÇAIS de départ ; celui qui n'est plus en vente ce jour-là (masqué,
// renommé, supprimé) n'entre simplement pas dans le pack.
// Leurs noms et leurs descriptions ont leur traduction dans lib/i18n/catalogue (table `packs`).

export const CLE_PACKS_DE_DEPART = "packs-de-depart-1207";

export type PackDeDepart = { nom: string; description: string; articles: [nom: string, quantite: number][] };

export const PACKS_DE_DEPART: PackDeDepart[] = [
  {
    nom: "Pack arrivée",
    description: "L'essentiel pour le premier soir et le petit-déjeuner du lendemain.",
    articles: [
      ["Eau minérale Neviot 1,5 L", 6],
      ["Lait Tnuva 3 % 1 L", 1],
      ["Pain tranché Angel 900 g", 1],
      ["Œufs calibre L × 12", 1],
      ["Beurre Tnuva 200 g", 1],
      ["Fromage en tranches Emek 28 % 200 g", 1],
      ["Nescafé Taster's Choice 200 g", 1],
      ["Sucre blanc 1 kg", 1],
    ],
  },
  {
    nom: "Pack petit-déjeuner",
    description: "De quoi bien commencer la journée.",
    articles: [
      ["Pain façon brioche Angel 750 g", 1],
      ["Nutella 400 g", 1],
      ["Beurre Tnuva 200 g", 1],
      ["Lait Tnuva 3 % 1 L", 1],
      ["Jus d'orange pressé Primor 1 L", 1],
      ["Yaourt nature Tnuva Bio 3 % 500 g", 1],
      ["Bananes 1 kg", 1],
      ["Céréales coussins au nougat 686 g", 1],
    ],
  },
  {
    nom: "Pack apéro",
    description: "Boissons et grignotage pour la soirée.",
    articles: [
      ["Coca-Cola 1,5 L", 1],
      ["Coca-Cola Zero 1,5 L", 1],
      ["Eau gazeuse Mei Eden 6 × 50 cl", 1],
      ["Chips Tapuchips nature × 6 sachets", 1],
      ["Bamba Osem classique 80 g", 2],
      ["Gobelets en plastique 33 cl × 40", 1],
    ],
  },
];
