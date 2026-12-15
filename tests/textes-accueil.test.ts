// Les textes de l'accueil n'annoncent que ce que le site vend (décision du gérant, 15 décembre 2026).
// Les rayons « Bébé & enfants » et « Pharmacie & hygiène » sont vides depuis le 15 novembre : l'accueil et la
// description lue par les moteurs de recherche promettaient encore des couches, des maillots et de la pharmacie.
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { DICTIONNAIRES, DICTIONNAIRES_SERVEUR } from "@/lib/i18n";
import { LANGUES, type Langue } from "@/lib/langues";
import { ANCIENS_MESSAGES_ACCUEIL, DESCRIPTION_DU_SITE, MESSAGE_ACCUEIL_DU_12_NOVEMBRE, MESSAGE_ACCUEIL_PAR_DEFAUT, estUnMessageDeDepart } from "@/lib/marque";
import { mettreLesReglagesANiveau } from "../prisma/remplissage";

/** Ce que le site ne vend plus, tel que chaque langue l'écrivait. */
const PLUS_EN_VENTE: Record<Langue, RegExp> = {
  fr: /bébé|couche|maillot|pharmacie|hygiène/i,
  en: /baby|diaper|nappies|swimsuit|pharmacy|toiletr|hygiene/i,
  ru: /детск|подгузник|купальник|аптеч|гигиен/i,
  he: /תינוק|חיתול|בגד ים|פארם|היגיינ/,
  es: /bebé|pañal|traje de baño|bañador|farmacia|higiene/i,
};

/** Les trois textes de l'accueil qui disent ce qu'on peut commander. */
const textesDe = (l: Langue) => [DICTIONNAIRES[l].accueil.messageParDefaut, DICTIONNAIRES[l].accueil.etapes[0].texte, DICTIONNAIRES_SERVEUR[l].meta.description];

describe("les textes de l'accueil", () => {
  it("n'annoncent plus de produits pour bébé, de couches, de maillots, de pharmacie ni d'hygiène — dans les cinq langues", () => {
    for (const l of LANGUES) for (const texte of textesDe(l)) expect(texte, `${l} : « ${texte} »`).not.toMatch(PLUS_EN_VENTE[l]);
    expect(DESCRIPTION_DU_SITE).not.toMatch(PLUS_EN_VENTE.fr);
  });

  it("citent ce qui se vend : les courses, les boissons, le frais et les chargeurs", () => {
    for (const texte of textesDe("fr")) {
      expect(texte).toMatch(/[Cc]ourses/);
      expect(texte).toContain("boissons");
      expect(texte).toContain("produits frais");
      expect(texte).toMatch(/chargeur/);
    }
    for (const texte of textesDe("en")) expect(texte).toMatch(/[Gg]roceries.*drinks.*fresh food.*charger/);
    for (const texte of textesDe("he")) expect(texte).toMatch(/קניות.*משקאות.*מוצרים טריים.*מטענ?/);
  });

  it("le message de départ du site est celui du dictionnaire français", () => {
    expect(MESSAGE_ACCUEIL_PAR_DEFAUT).toBe(DICTIONNAIRES.fr.accueil.messageParDefaut);
    expect(DESCRIPTION_DU_SITE).toBe(DICTIONNAIRES_SERVEUR.fr.meta.description);
    expect(ANCIENS_MESSAGES_ACCUEIL).toContain(MESSAGE_ACCUEIL_DU_12_NOVEMBRE);
    expect(ANCIENS_MESSAGES_ACCUEIL).not.toContain(MESSAGE_ACCUEIL_PAR_DEFAUT);
  });

  it("un message resté à une valeur de départ, même ancienne, s'affiche traduit ; celui du gérant, tel quel", () => {
    expect(estUnMessageDeDepart(MESSAGE_ACCUEIL_PAR_DEFAUT)).toBe(true);
    for (const ancien of ANCIENS_MESSAGES_ACCUEIL) expect(estUnMessageDeDepart(ancien)).toBe(true);
    expect(estUnMessageDeDepart("Bienvenue ! Livraison tous les soirs à Netanya.")).toBe(false);
    expect(estUnMessageDeDepart("")).toBe(false);
  });
});

describe("la mise en ligne remplace l'ancien message de départ, jamais celui du gérant", () => {
  /** Une fausse base : les réglages donnés, et ce que la mise à niveau y écrit. */
  const base = (messageAccueil: string) => {
    const ecrit: Record<string, unknown>[] = [];
    const prisma = {
      reglages: {
        findUnique: async () => ({ paiements: ["Bit", "PayBox", "Virement"], messageAccueil, whatsapp: "+972 50 000 0000" }),
        update: async ({ data }: { data: Record<string, unknown> }) => { ecrit.push(data); },
      },
      produit: { updateMany: async () => ({ count: 0 }) },
    } as unknown as PrismaClient;
    return { prisma, ecrit };
  };

  it("le message qui promettait des couches et des maillots devient le nouveau", async () => {
    const { prisma, ecrit } = base(MESSAGE_ACCUEIL_DU_12_NOVEMBRE);
    await mettreLesReglagesANiveau(prisma);
    expect(ecrit).toEqual([{ messageAccueil: MESSAGE_ACCUEIL_PAR_DEFAUT }]);
  });

  it("le tout premier message (tutoiement) aussi", async () => {
    const { prisma, ecrit } = base(ANCIENS_MESSAGES_ACCUEIL[0]);
    await mettreLesReglagesANiveau(prisma);
    expect(ecrit).toEqual([{ messageAccueil: MESSAGE_ACCUEIL_PAR_DEFAUT }]);
  });

  it("un message que le gérant a écrit n'est pas touché, et le nouveau message n'est pas réécrit", async () => {
    for (const message of ["Bienvenue ! Livraison tous les soirs à Netanya.", MESSAGE_ACCUEIL_PAR_DEFAUT]) {
      const { prisma, ecrit } = base(message);
      await mettreLesReglagesANiveau(prisma);
      expect(ecrit).toEqual([]);
    }
  });
});
