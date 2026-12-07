// D'où viennent les clients (7 décembre 2026) : le lien d'un partenaire (« ?via=flyer »), ce que le navigateur
// en garde, ce que la commande en note, ce que le gérant en lit — et son QR code, relu comme par un téléphone.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import {
  aGarder, arrivee, bilanDesProvenances, codeDeProvenance, codeLibre, codePourLeNom, JOURS_DE_PROVENANCE, lienDuPartenaire,
  libelleDeProvenance, lireCeQuiEstGarde, LONGUEUR_MAX_DU_CODE, provenanceDeLAdresse,
} from "@/lib/provenance";
import { coteDuQr, MARGE_DU_QR, modulesDuQr, svgDuQr, traceDuQr } from "@/lib/qr";
import { commandeSchema } from "@/lib/validation";
import { texteDeLAlerte } from "@/lib/telegram";
import { exportDesVentes } from "@/lib/export";
import { PARTENAIRE_DU_FLYER } from "../prisma/remplissage";

const JOUR = 24 * 60 * 60 * 1000;
const MAINTENANT = Date.UTC(2026, 11, 7, 18);
const lire = (chemin: string) => readFileSync(chemin, "utf8");

describe("le code d'un lien", () => {
  it("des minuscules, des chiffres et des tirets — tout le reste est écarté, jamais une erreur", () => {
    expect(codeDeProvenance("flyer")).toBe("flyer");
    expect(codeDeProvenance("  Elite-Home-Group ")).toBe("elite-home-group");
    expect(codeDeProvenance("a")).toBe("a");
    for (const faux of ["", " ", "-flyer", "flyer-", "fly er", "flyer?x=1", "<script>", "é", "a/b", "a".repeat(LONGUEUR_MAX_DU_CODE + 1), null, undefined, 12, {}, ["flyer"]]) {
      expect(codeDeProvenance(faux)).toBe("");
    }
    expect(codeDeProvenance("a".repeat(LONGUEUR_MAX_DU_CODE))).toHaveLength(LONGUEUR_MAX_DU_CODE);
  });

  it("se lit dans l'adresse : « ?via=flyer »", () => {
    expect(provenanceDeLAdresse("?via=flyer")).toBe("flyer");
    expect(provenanceDeLAdresse("?q=lait&via=Elite-Home-Group&x=1")).toBe("elite-home-group");
    expect(provenanceDeLAdresse("")).toBe("");
    expect(provenanceDeLAdresse("?via=")).toBe("");
    expect(provenanceDeLAdresse("?via=%3Cscript%3E")).toBe("");
    expect(provenanceDeLAdresse("?autre=flyer")).toBe("");
  });

  it("vient du nom du partenaire, et reste libre", () => {
    expect(codePourLeNom("Elite Home Group")).toBe("elite-home-group");
    expect(codePourLeNom("  Agence de l'Été — Netanya ")).toBe("agence-de-l-ete-netanya");
    expect(codePourLeNom("עלית")).toBe("partenaire");
    expect(codePourLeNom("x".repeat(80))).toHaveLength(LONGUEUR_MAX_DU_CODE);
    expect(codeDeProvenance(codePourLeNom("Résidence Les Flots Bleus de la Plage de Poleg, Netanya Sud"))).not.toBe("");
    expect(codeLibre("agence", [])).toBe("agence");
    expect(codeLibre("agence", ["agence"])).toBe("agence-2");
    expect(codeLibre("agence", ["agence", "agence-2"])).toBe("agence-3");
    const long = "a".repeat(LONGUEUR_MAX_DU_CODE);
    expect(codeLibre(long, [long])).toHaveLength(LONGUEUR_MAX_DU_CODE);
    expect(codeDeProvenance(codeLibre(long, [long]))).not.toBe("");
  });

  it("le lien du flyer est celui que son QR code imprimé porte déjà", () => {
    expect(lienDuPartenaire("https://www.touristorder.com", PARTENAIRE_DU_FLYER.code)).toBe("https://www.touristorder.com/?via=flyer");
    expect(lienDuPartenaire("https://www.touristorder.com/", "elite-home-group")).toBe("https://www.touristorder.com/?via=elite-home-group");
    expect(lire("affiches/flyer/generer.mjs")).toContain("https://www.touristorder.com/?via=flyer");
  });
});

describe("ce que le navigateur garde", () => {
  it("le code, 30 jours ; rien d'illisible ni de périmé", () => {
    const garde = aGarder("flyer", MAINTENANT);
    expect(lireCeQuiEstGarde(garde, MAINTENANT)?.via).toBe("flyer");
    expect(lireCeQuiEstGarde(garde, MAINTENANT + (JOURS_DE_PROVENANCE - 1) * JOUR)?.via).toBe("flyer");
    expect(lireCeQuiEstGarde(garde, MAINTENANT + JOURS_DE_PROVENANCE * JOUR)).toBeNull();
    for (const faux of [null, undefined, "", "flyer", "{", "[]", "null", '{"via":"<script>","le":1}', '{"via":"flyer"}', '{"via":"flyer","le":"hier"}']) {
      expect(lireCeQuiEstGarde(faux, MAINTENANT)).toBeNull();
    }
    // Une date dans le futur (horloge déréglée) ne fait pas durer le code plus de 30 jours.
    expect(lireCeQuiEstGarde(aGarder("flyer", MAINTENANT + 400 * JOUR), MAINTENANT)?.le).toBe(MAINTENANT);
  });

  it("une arrivée se compte la première fois et quand le lien change — pas deux fois pour le même", () => {
    expect(arrivee("", null, MAINTENANT)).toEqual({ garder: null, nouvelle: "" });
    expect(arrivee("?q=lait", aGarder("flyer", MAINTENANT), MAINTENANT)).toEqual({ garder: null, nouvelle: "" });
    const premiere = arrivee("?via=flyer", null, MAINTENANT);
    expect(premiere.nouvelle).toBe("flyer");
    // Il revient par le même lien dix jours plus tard : pas une arrivée de plus, mais 30 jours de nouveau.
    const retour = arrivee("?via=flyer", premiere.garder, MAINTENANT + 10 * JOUR);
    expect(retour.nouvelle).toBe("");
    expect(lireCeQuiEstGarde(retour.garder, MAINTENANT + 35 * JOUR)?.via).toBe("flyer");
    // Un autre lien : c'est lui qui compte désormais.
    expect(arrivee("?via=elite-home-group", retour.garder, MAINTENANT + 11 * JOUR).nouvelle).toBe("elite-home-group");
    // Passé 30 jours, le même lien recompte.
    expect(arrivee("?via=flyer", premiere.garder, MAINTENANT + 31 * JOUR).nouvelle).toBe("flyer");
  });
});

describe("la commande", () => {
  const BASE = {
    nomClient: "Dana Levi", telephone: "+972 50 123 4567", email: "dana@example.com", ville: "Netanya", logement: "MAISON", adresse: "Ehud Manor St 12",
    dateLivraison: "2026-12-10", creneau: "19:00 – 20:00", remplacement: "CONTACTER", lignes: [{ produitId: "p1", quantite: 1 }],
  };

  it("porte le code, ou rien : ce que le navigateur envoie n'est jamais une raison de refuser", () => {
    expect(commandeSchema.parse(BASE).provenance).toBe("");
    expect(commandeSchema.parse({ ...BASE, provenance: "Flyer" }).provenance).toBe("flyer");
    for (const faux of ["<script>alert(1)</script>", "x".repeat(5000), 12, null, {}, ["flyer"], "fly er"]) {
      const lu = commandeSchema.safeParse({ ...BASE, provenance: faux });
      expect(lu.success).toBe(true);
      expect(lu.success && lu.data.provenance).toBe("");
    }
  });

  it("n'est qu'un repère : écrite une fois sur la commande, jamais lue pour un prix", () => {
    const commandes = lire("lib/commandes.ts").replace(/\/\/.*$/gm, "");
    expect(commandes.match(/provenance/g)).toEqual(["provenance", "provenance"]); // « provenance: saisie.provenance »
    expect(commandes).toContain("provenance: saisie.provenance");
    for (const fichier of ["lib/calcul.ts", "lib/villes.ts", "lib/tarifs.ts", "lib/paiement.ts"]) expect(lire(fichier)).not.toMatch(/provenance|partenaire/i);
    // Le compteur d'arrivées ne crée rien : il n'ajoute qu'à un partenaire qui existe, et jamais pour le gérant connecté.
    const actions = lire("app/(boutique)/actions.ts");
    expect(actions).toContain("prisma.partenaire.updateMany({ where: { code: via }, data: { arrivees: { increment: 1 } } })");
    expect(actions).toContain("if (await estAdmin()) return;");
    expect(actions).not.toMatch(/partenaire\.(create|upsert|delete)/);
  });

  it("rien n'en est montré au client : ni page de la boutique, ni e-mail, ni texte du site", () => {
    for (const fichier of ["lib/i18n/fr.ts", "lib/courriels.ts", "app/(boutique)/suivi/[jeton]/page.tsx", "lib/catalogue.ts"]) {
      expect(lire(fichier)).not.toMatch(/provenance|partenaire/i);
    }
    // Le panier ne fait que l'envoyer, dans un champ caché.
    const panier = lire("app/(boutique)/panier/PageDuPanier.tsx");
    expect(panier).toContain('<input type="hidden" name="provenance" value={provenance} />');
    expect(panier.match(/provenance/gi)?.length).toBe(6); // l'import (2), le crochet (2), le champ (2)
  });

  it("la page de confidentialité le dit, dans les cinq langues", async () => {
    for (const langue of ["fr", "en", "es", "ru", "he"]) {
      const c = (await import(`@/lib/i18n/serveur/${langue}.ts`)).default.juridique.confidentialite;
      expect(c.recueil.points).toHaveLength(5);
      expect(c.recueil.points[4]).toMatch(/QR/);
      expect(c.cookies.p1).toMatch(/30/);
    }
  });
});

describe("ce que le gérant lit", () => {
  const PARTENAIRES = [{ code: "flyer", nom: "Flyer", arrivees: 40 }, { code: "elite-home-group", nom: "Elite Home Group", arrivees: 12 }, { code: "affiche", nom: "Affiche", arrivees: 0 }];

  it("le nom du partenaire ; le code tel quel s'il n'est à personne ; rien pour un client arrivé directement", () => {
    expect(libelleDeProvenance("flyer", PARTENAIRES)).toBe("Flyer");
    expect(libelleDeProvenance("ancien", PARTENAIRES)).toBe("lien « ancien »");
    expect(libelleDeProvenance("", PARTENAIRES)).toBeNull();
  });

  it("le bilan : une ligne par partenaire (même sans commande), les plus actifs d'abord, les commandes sans lien à part", () => {
    const hier = new Date(MAINTENANT - JOUR);
    const { lignes, directes } = bilanDesProvenances(
      PARTENAIRES,
      [
        { provenance: "", commandes: 5, montant: 90000, derniere: hier },
        { provenance: "elite-home-group", commandes: 7, montant: 150000, derniere: hier },
        { provenance: "flyer", commandes: 3, montant: 40000, derniere: null },
        { provenance: "ancien", commandes: 1, montant: 9000, derniere: hier },
      ],
      [{ provenance: "", commandes: 2, montant: 30000, derniere: hier }, { provenance: "elite-home-group", commandes: 4, montant: 80000, derniere: hier }],
    );
    expect(lignes.map((l) => l.code)).toEqual(["elite-home-group", "flyer", "affiche", "ancien"]);
    expect(lignes[0]).toMatchObject({ nom: "Elite Home Group", connu: true, arrivees: 12, commandes: 7, montant: 150000, commandesDuMois: 4, derniere: hier });
    expect(lignes[2]).toMatchObject({ nom: "Affiche", commandes: 0, montant: 0, commandesDuMois: 0, derniere: null });
    expect(lignes[3]).toMatchObject({ nom: "lien « ancien »", connu: false, arrivees: null, commandes: 1 });
    expect(directes).toEqual({ commandes: 5, montant: 90000, commandesDuMois: 2 });
    expect(bilanDesProvenances([], [], [])).toEqual({ lignes: [], directes: { commandes: 0, montant: 0, commandesDuMois: 0 } });
  });

  it("l'alerte Telegram dit par qui le client est venu — seulement s'il est venu par un lien", () => {
    const base = { numero: 12, nomClient: "Dana Levi", ville: "Netanya", jour: "jeudi 10 décembre", creneau: "19:00 – 20:00", total: 15000, paiement: "Bit", nombreArticles: 3, demandeLibre: "", lienAdmin: "https://exemple.test/admin/commandes/x" };
    expect(texteDeLAlerte(base)).not.toMatch(/Venu par/);
    expect(texteDeLAlerte({ ...base, provenance: null })).not.toMatch(/Venu par/);
    const lignes = texteDeLAlerte({ ...base, provenance: "Elite Home Group" }).split("\n");
    expect(lignes).toContain("Venu par : Elite Home Group");
    expect(lignes.at(-1)).toBe(base.lienAdmin);
  });

  it("l'export des ventes a une colonne de plus, à la fin : les colonnes d'avant ne bougent pas", () => {
    const commande = {
      numero: 12, statut: "LIVREE" as const, createdAt: new Date(MAINTENANT), dateLivraison: "2026-12-10", nomClient: "Dana Levi", ville: "Netanya", paiement: "Bit", payeLe: null, montantPaye: 0,
      sousTotal: 10000, majoration: 0, fraisService: 0, fraisLivraison: 3000, pourboire: 0, total: 13000, lignes: [],
    };
    const [entetes, sansLien, flyer, inconnu] = exportDesVentes([commande, { ...commande, provenance: "flyer" }, { ...commande, provenance: "ancien" }], PARTENAIRES).trim().split("\r\n").map((l) => l.split(";").map((cellule) => cellule.replace(/^"|"$/g, "")));
    expect(entetes.at(-1)).toMatch(/Venu par/);
    expect(entetes[0]).toMatch(/N° commande/);
    expect(entetes.at(-2)).toMatch(/Marge estimée/);
    expect(sansLien.at(-1)).toBe("");
    expect(flyer.at(-1)).toBe("Flyer");
    expect(inconnu.at(-1)).toMatch(/ancien/);
    expect(new Set([entetes.length, sansLien.length, flyer.length, inconnu.length]).size).toBe(1);
  });
});

describe("le QR code d'un lien", () => {
  /** L'image que verrait un téléphone : `echelle` points par module, marge blanche comprise. */
  function image(modules: boolean[][], echelle: number) {
    const cote = coteDuQr(modules) * echelle;
    const points = new Uint8ClampedArray(cote * cote * 4).fill(255);
    modules.forEach((ligne, y) => ligne.forEach((noir, x) => {
      if (!noir) return;
      for (let dy = 0; dy < echelle; dy++) for (let dx = 0; dx < echelle; dx++) {
        const i = (((y + MARGE_DU_QR) * echelle + dy) * cote + (x + MARGE_DU_QR) * echelle + dx) * 4;
        points[i] = 13; points[i + 1] = 19; points[i + 2] = 33;
      }
    }));
    return { points, cote };
  }

  it("se relit : le lien du flyer, celui d'une agence, le plus long code possible", () => {
    for (const code of ["flyer", "elite-home-group", "a".repeat(LONGUEUR_MAX_DU_CODE)]) {
      const lien = lienDuPartenaire("https://www.touristorder.com", code);
      const { points, cote } = image(modulesDuQr(lien), 4);
      expect(jsQR(points, cote, cote)?.data).toBe(lien);
    }
  });

  it("le tracé dessine exactement les modules noirs, dans la marge blanche qu'un QR code exige", () => {
    const modules = modulesDuQr("https://www.touristorder.com/?via=flyer");
    expect(modules).toHaveLength(29); // la taille du QR imprimé sur le flyer
    const noirs = modules.flat().filter(Boolean).length;
    const rectangles = [...traceDuQr(modules).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)];
    expect(rectangles.reduce((s, r) => s + Number(r[3]), 0)).toBe(noirs);
    for (const [, x, y, largeur] of rectangles) {
      expect(Number(x)).toBeGreaterThanOrEqual(MARGE_DU_QR);
      expect(Number(y)).toBeGreaterThanOrEqual(MARGE_DU_QR);
      expect(Number(x) + Number(largeur)).toBeLessThanOrEqual(modules.length + MARGE_DU_QR);
    }
    const svg = svgDuQr("https://www.touristorder.com/?via=flyer");
    expect(svg).toContain(`viewBox="0 0 ${29 + 2 * MARGE_DU_QR} ${29 + 2 * MARGE_DU_QR}"`);
    expect(svg).toContain('fill="#ffffff"');
  });

  it("n'est servi qu'au gérant, et seulement pour un partenaire de sa liste", () => {
    const route = lire("app/admin/(protege)/partenaires/qr/[fichier]/route.tsx");
    expect(route.indexOf("await exigerAdmin()")).toBeGreaterThan(0);
    expect(route.indexOf("await exigerAdmin()")).toBeLessThan(route.indexOf("await params"));
    expect(route).toContain("prisma.partenaire.findUnique({ where: { code }");
    // Le lien d'un QR mène toujours au vrai site, même fabriqué depuis un essai local.
    expect(route).toContain("lienDuPartenaire(ADRESSE_DU_SITE, partenaire.code)");
    for (const fichier of ["app/admin/(protege)/partenaires/page.tsx"]) expect(lire(fichier)).toContain("await exigerAdmin()");
    const actions = lire("app/admin/(protege)/actions.ts");
    for (const action of ["ajouterPartenaire", "renommerPartenaire", "supprimerPartenaire"]) {
      expect(actions).toMatch(new RegExp(`export async function ${action}\\(form: FormData\\) \\{\\n  await exigerAdmin\\(\\);`));
    }
  });
});
