// Les packs tout prêts (7 décembre 2026) : un raccourci qui met plusieurs articles au panier d'un geste — sans
// prix à lui, sans remise, sans trace dans la commande — et les trois packs de départ proposés au gérant.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ARTICLES_MAX_PAR_PACK, ARTICLES_MIN_POUR_PROPOSER, articlesDuPack, descriptionDePack, DESCRIPTION_DE_PACK_MAX, estProposable, ligneEnSommeil,
  nomDePack, NOM_DE_PACK_MAX, quantiteDansUnPack, QUANTITE_MAX_DANS_UN_PACK, refusDansUnPack, totalDuPack,
} from "@/lib/packs";
import { QUANTITE_MAX } from "@/lib/calcul";
import { CATALOGUES, textePack } from "@/lib/i18n/catalogue";
import { CLE_PACKS_DE_DEPART, PACKS_DE_DEPART } from "../prisma/packs-1207";
import { ARTICLES_WOLT } from "../prisma/articles-wolt";
import { ARTICLES_WOLT_FICHES } from "../prisma/articles-wolt-fiches";
import { ARTICLES_DE_LA_LISTE } from "../prisma/articles-liste";
import { ARTICLES_WOLT_DES_CAPTURES } from "../prisma/articles-wolt-captures";
import { ARTICLES_WOLT_BOISSONS_ET_ELECTRONIQUE } from "../prisma/articles-wolt-captures-boissons";
import { ARTICLES_WOLT_DU_12_NOVEMBRE, REMPLACEMENTS_DU_12_NOVEMBRE } from "../prisma/releve-wolt-1112";

const lire = (chemin: string) => readFileSync(chemin, "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("un pack : la somme de ses articles, rien de plus", () => {
  const lignes = [{ produit: { prix: 550 }, quantite: 6 }, { produit: { prix: 735 }, quantite: 1 }, { produit: { prix: 996 }, quantite: 1 }];

  it("son montant est la somme de ses articles au prix du moment ; ses quantités comptent comme au panier", () => {
    expect(totalDuPack(lignes)).toBe(6 * 550 + 735 + 996);
    expect(articlesDuPack(lignes)).toBe(8);
    expect(totalDuPack([])).toBe(0);
    expect(articlesDuPack([])).toBe(0);
  });

  it("il se propose avec au moins deux articles disponibles", () => {
    expect(ARTICLES_MIN_POUR_PROPOSER).toBe(2);
    expect(estProposable([])).toBe(false);
    expect(estProposable(lignes.slice(0, 1))).toBe(false);
    expect(estProposable(lignes.slice(0, 2))).toBe(true);
  });

  it("ce que le gérant saisit : un nom, une phrase, une quantité de 1 à 20", () => {
    expect(nomDePack("  Pack   plage ")).toBe("Pack plage");
    expect(nomDePack("x")).toBeNull();
    expect(nomDePack("x".repeat(NOM_DE_PACK_MAX + 1))).toBeNull();
    expect(nomDePack(12)).toBeNull();
    expect(descriptionDePack(" Pour  la plage.\n")).toBe("Pour la plage.");
    expect(descriptionDePack(undefined)).toBe("");
    expect(descriptionDePack("x".repeat(DESCRIPTION_DE_PACK_MAX + 1))).toBeNull();
    expect(quantiteDansUnPack("3")).toBe(3);
    expect(quantiteDansUnPack(` ${QUANTITE_MAX_DANS_UN_PACK} `)).toBe(QUANTITE_MAX_DANS_UN_PACK);
    for (const faux of ["0", "-1", "21", "1.5", "deux", "", "1e1", null, 0, 2.5, QUANTITE_MAX_DANS_UN_PACK + 1]) expect(quantiteDansUnPack(faux)).toBeNull();
    // Deux packs ajoutés l'un après l'autre restent sous le plafond d'une ligne de panier.
    expect(QUANTITE_MAX_DANS_UN_PACK * 2).toBeLessThanOrEqual(QUANTITE_MAX);
  });

  it("n'y entre qu'un article qu'un geste peut mettre au panier : un prix, pas d'option à choisir", () => {
    expect(refusDansUnPack({ prix: 990, aDesOptions: false })).toBeNull();
    expect(refusDansUnPack({ prix: 990, aDesOptions: true })).toMatch(/options/);
    expect(refusDansUnPack({ prix: 0, aDesOptions: false })).toMatch(/prix/);
  });

  it("une ligne dort tant que son article est masqué, épuisé, sans prix, ou que son rayon est masqué", () => {
    const enVente = { actif: true, prix: 990, epuise: false, aDesOptions: false, categorieActive: true };
    expect(ligneEnSommeil(enVente)).toBeNull();
    expect(ligneEnSommeil({ ...enVente, actif: false })).toBe("masqué");
    expect(ligneEnSommeil({ ...enVente, categorieActive: false })).toBe("masqué");
    expect(ligneEnSommeil({ ...enVente, prix: 0 })).toBe("sans prix");
    expect(ligneEnSommeil({ ...enVente, epuise: true })).toBe("épuisé");
    expect(ligneEnSommeil({ ...enVente, aDesOptions: true })).toBe("options à choisir");
  });

  it("un raccourci : ni la commande, ni les calculs, ni les exports ne connaissent les packs", () => {
    for (const fichier of ["lib/commandes.ts", "lib/calcul.ts", "lib/validation.ts", "lib/export.ts", "lib/paiement.ts", "lib/courriels.ts", "lib/telegram.ts"]) {
      expect(sansCommentaires(lire(fichier))).not.toMatch(/\bpacks?\b/i);
    }
    // Le panier reçoit des lignes ordinaires, par la même porte que le « + » d'une carte d'article.
    const packs = lire("components/Packs.tsx");
    expect(packs).toContain("panier.ajouter({ produitId: produit.id, nom: produit.nom, optionsLibelle: \"\", prix: produit.prix, photoUrl: produit.photoUrl, emoji: produit.categorie.emoji }, quantite);");
    expect(sansCommentaires(lire("components/panier/PanierProvider.tsx"))).not.toMatch(/pack/i);
  });

  it("la boutique ne lit que des articles en vente, par la porte habituelle (photos comprises)", () => {
    const lecture = lire("lib/packs-lecture.ts");
    expect(lecture).toContain("where: { actif: true }");
    expect(lecture).toContain("await produitsCommandables(");
    expect(lecture).toContain("if (!estProposable(lignes)) return [];");
    const catalogue = lire("lib/catalogue.ts");
    const commandables = catalogue.slice(catalogue.indexOf("export async function produitsCommandables"), catalogue.indexOf("/** « Les plus demandés »"));
    expect(commandables).toContain("where: { ...VISIBLE, epuise: false, id: { in: ids } }, select: PRODUIT_PUBLIC");
    expect(commandables).toContain("(await versPublics(liste, langue)).filter((p) => p.options.length === 0)");
    // Une photo de Wolt n'est montrée que par les composants prévus pour (lib/vue-gerant.ts donne ou non `repere`).
    const packs = lire("components/Packs.tsx");
    expect(packs).toContain("if (produit.repere) return <ApercuEnVignette repere={produit.repere} />;");
    expect(packs).not.toContain("repere.photo");
  });

  it("tout ce qui les modifie est réservé au gérant", () => {
    expect(lire("app/admin/(protege)/packs/page.tsx")).toContain("await exigerAdmin();");
    const actions = lire("app/admin/(protege)/actions.ts");
    for (const action of ["creerPack", "enregistrerPack", "supprimerPack", "ajouterAuPack", "changerLigneDuPack", "retirerDuPack"]) {
      expect(actions).toMatch(new RegExp(`export async function ${action}\\(form: FormData\\) \\{\\n  await exigerAdmin\\(\\);`));
    }
    // Une ligne ne se change ou ne se retire que dans SON pack.
    expect(actions).toContain("prisma.lignePack.updateMany({ where: { id: ligneId, packId }, data: { quantite } })");
    expect(actions).toContain("prisma.lignePack.deleteMany({ where: { id: ligneId, packId } })");
  });
});

describe("les trois packs de départ", () => {
  const ARTICLES = [...ARTICLES_WOLT, ...ARTICLES_WOLT_FICHES, ...ARTICLES_WOLT_DU_12_NOVEMBRE, ...ARTICLES_WOLT_DES_CAPTURES, ...ARTICLES_WOLT_BOISSONS_ET_ELECTRONIQUE, ...ARTICLES_DE_LA_LISTE];
  const NOMS = new Set([...ARTICLES.map((a) => a.nom), ...REMPLACEMENTS_DU_12_NOVEMBRE.map((r) => r.nom)]);
  const AVEC_OPTIONS = new Set(ARTICLES.filter((a) => "options" in a && a.options).map((a) => a.nom));

  it("arrivée, petit-déjeuner, apéro : faits d'articles du catalogue, sans option à choisir", () => {
    expect(PACKS_DE_DEPART.map((p) => p.nom)).toEqual(["Pack arrivée", "Pack petit-déjeuner", "Pack apéro"]);
    expect(CLE_PACKS_DE_DEPART).toBe("packs-de-depart-1207");
    for (const pack of PACKS_DE_DEPART) {
      const noms = pack.articles.map(([nom]) => nom);
      expect(noms.filter((nom) => !NOMS.has(nom)), pack.nom).toEqual([]);
      expect(noms.filter((nom) => AVEC_OPTIONS.has(nom)), pack.nom).toEqual([]);
      expect(new Set(noms).size, pack.nom).toBe(noms.length);
      expect(noms.length, pack.nom).toBeGreaterThanOrEqual(5);
      expect(noms.length, pack.nom).toBeLessThanOrEqual(ARTICLES_MAX_PAR_PACK);
      for (const [, quantite] of pack.articles) expect(quantiteDansUnPack(quantite)).toBe(quantite);
      expect(nomDePack(pack.nom)).toBe(pack.nom);
      expect(descriptionDePack(pack.description)).toBe(pack.description);
    }
    // Ni viande, ni poisson, ni alcool : ce que le gérant ne vend pas n'entre pas dans une proposition.
    expect(PACKS_DE_DEPART.flatMap((p) => p.articles.map(([nom]) => nom)).filter((nom) => /poulet|bœuf|boeuf|viande|saumon|poisson|vin |bière|vodka|whisky|arak/i.test(nom))).toEqual([]);
  });

  it.each(["en", "ru", "he", "es"] as const)("%s : leurs noms et leurs descriptions sont traduits, sans entrée de trop", (langue) => {
    const textes = PACKS_DE_DEPART.flatMap((p) => [p.nom, p.description]);
    const table = CATALOGUES[langue]!.packs;
    expect(textes.filter((t) => !table[t]?.trim())).toEqual([]);
    expect(Object.keys(table).filter((t) => !textes.includes(t))).toEqual([]);
    for (const t of textes) expect(textePack(t, langue)).not.toBe(t);
    // Un pack que le gérant a écrit lui-même reste tel quel, et le français ne change jamais.
    expect(textePack("Pack plage", langue)).toBe("Pack plage");
    expect(textePack("Pack arrivée", "fr")).toBe("Pack arrivée");
  });

  it("hébreu et russe : traduits dans l'écriture de la langue", () => {
    for (const texte of Object.values(CATALOGUES.he!.packs)) expect(texte).toMatch(/[֐-׿]/);
    for (const texte of Object.values(CATALOGUES.ru!.packs)) expect(texte).toMatch(/[Ѐ-ӿ]/);
  });

  it("installés une seule fois, seulement s'il n'a aucun pack, et seulement avec ce qui est en vente", () => {
    const remplissage = lire("prisma/remplissage.ts");
    const operation = remplissage.slice(remplissage.indexOf("export async function installerLesPacksDeDepart"));
    const corps = operation.slice(0, operation.indexOf("\n}\n"));
    expect(corps).toContain("operationFaite(prisma, CLE_PACKS_DE_DEPART)");
    expect(corps).toContain("if ((await prisma.pack.count()) > 0)");
    expect(corps).toContain("where: { nom: { in: noms }, actif: true, prix: { gt: 0 }, categorie: { active: true } }");
    expect(corps).toContain("lireGroupes(p.options).length === 0");
    expect(corps).toContain("noterOperation(prisma, CLE_PACKS_DE_DEPART)");
    // Aucun article n'est créé, modifié ni remis en vente pour faire un pack.
    expect(corps).not.toMatch(/prisma\.produit\.(create|update|upsert|delete)/);
    expect(lire("prisma/preparer.ts")).toContain("dire(await installerLesPacksDeDepart(prisma));");
  });
});
