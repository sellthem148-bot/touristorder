// « On trouve le site un peu trop triste — propose-moi quelque chose avec plus de peps » (le gérant, 20 décembre
// 2026). Trois maquettes posées sur son accueil, il a choisi : « mets le soleil en ligne ». Le fond « soleil » :
// crème, et le jaune du logo sur tout ce qu'on touche pour commander. L'espace gérant ne change pas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOND_DE_LA_BOUTIQUE, FOND_SOMBRE } from "@/lib/fond";

const lire = (fichier: string) => readFileSync(fichier, "utf8");
const css = lire("app/globals.css");

/** Le contraste de deux couleurs « #rrggbb » (WCAG). */
function contraste(a: string, b: string) {
  const lumiere = (hex: string) => {
    const [r, v, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * v + 0.0722 * bl;
  };
  const [clair, sombre] = [lumiere(a), lumiere(b)].sort((x, y) => y - x);
  return (clair + 0.05) / (sombre + 0.05);
}
const variable = (nom: string, bloc = css) => new RegExp(`--color-${nom}: ([^;]+);`).exec(bloc)?.[1];

describe("le fond « soleil » de la boutique", () => {
  it("est en service, et ce n'est pas un fond sombre", () => {
    expect(FOND_DE_LA_BOUTIQUE).toBe("soleil");
    expect(FOND_SOMBRE).toBe(false);
  });

  it("ce qu'on touche pour commander a UNE couleur : encre et blanc au départ, le jaune du logo et l'encre sous « soleil »", () => {
    // Au départ (donc dans l'espace gérant, qui n'a pas de `data-fond`) : rien ne change.
    expect(variable("action")).toBe("#0d1321");
    expect(variable("sur-action")).toBe("#ffffff");
    expect(variable("compteur")).toBe("#f2b632");
    expect(lire("app/admin/(protege)/layout.tsx")).not.toContain("data-fond");
    // Sous « soleil » : posé sur `html`, comme le fond (la pastille qui s'envole est hors du cadre de la boutique).
    const soleil = css.slice(css.indexOf('html:has([data-fond="soleil"]) {'));
    const bloc = soleil.slice(0, soleil.indexOf("}"));
    expect(variable("fond", bloc)).toBe("#fff6e0");
    expect(variable("action", bloc)).toBe("var(--color-soleil)");
    expect(variable("action-fonce", bloc)).toBe("var(--color-soleil-fonce)");
    expect(variable("sur-action", bloc)).toBe("var(--color-encre)");
    // Le compteur du panier, posé sur un bouton jaune, s'inverse : encre, chiffre blanc.
    expect(variable("compteur", bloc)).toBe("var(--color-encre)");
    expect(variable("sur-compteur", bloc)).toBe("#ffffff");
  });

  it("l'encre se lit sur le jaune, au repos comme sous le doigt — et sur le jaune de la bannière", () => {
    const encre = variable("encre")!;
    for (const jaune of ["soleil", "soleil-fonce", "soleil-clair"]) expect(contraste(encre, variable(jaune)!), jaune).toBeGreaterThan(7);
    // Du blanc sur ce jaune ne se lirait pas : c'est pour cela que le texte d'un bouton suit `sur-action`.
    expect(contraste("#ffffff", variable("soleil")!)).toBeLessThan(3);
  });

  it("le « + », le panier et tout bouton passent par ces variables — jamais une encre écrite en dur", () => {
    expect(css).toMatch(/@utility bouton \{\s*@apply [^;]*\bbg-action\b[^;]*\btext-sur-action\b[^;]*\bhover:bg-action-fonce\b/);
    const carte = lire("components/CarteProduit.tsx");
    expect(carte.match(/(?<![:\w-])bg-action(?![\w-])/g)).toHaveLength(3); // le « + » avec et sans photo, et le « − 1 + »
    expect(carte).not.toMatch(/\bbg-encre\b/);
    expect(carte).toContain("hover:bg-sur-action/10");
    const packs = lire("components/Packs.tsx");
    expect(packs).toContain("rounded-br-xl bg-action px-2 text-sur-action");
    expect(packs).not.toMatch(/\bbg-encre\b/);
    const panier = lire("components/LienPanier.tsx");
    expect(panier).toContain("bg-action px-3 text-sm font-semibold text-sur-action");
    expect(panier.match(/bg-compteur [^"]*text-sur-compteur/g)).toHaveLength(2); // l'en-tête et la barre du bas
    expect(panier).not.toMatch(/\bbg-soleil px-1/);
  });

  it("la variante « soleil: » ne vaut que sous ce fond", () => {
    expect(css).toContain('@custom-variant soleil (&:where([data-fond="soleil"] *));');
  });

  it("l'accueil : bannière jaune écrite à l'encre, photos à découvert en haut, pastilles pleines, tuiles de rayons à leur couleur", () => {
    const accueil = lire("app/(boutique)/page.tsx");
    // Le fond encre et le texte blanc restent pour les autres fonds ; « soleil » les remplace.
    expect(accueil).toMatch(/data-banniere className="[^"]*\bbg-encre\b[^"]*\btext-white\b[^"]*\bsoleil:bg-soleil-clair\b[^"]*\bsoleil:text-encre\b/);
    // Le dégradé se compte depuis le haut, en longueurs : jaune plein là où le texte commence (même valeur que sa marge).
    expect(accueil).toContain("soleil:bg-[linear-gradient(to_bottom,transparent_3.75rem,var(--color-soleil-clair)_8rem)]");
    expect(accueil).toContain("soleil:pt-32"); // 8rem — pas plus : sur téléphone, les rayons restent visibles presque sans faire défiler (parcours-rayons.mjs)
    expect(accueil).toContain("soleil:sm:bg-[linear-gradient(to_bottom,transparent_5.5rem,var(--color-soleil-clair)_11rem)]");
    expect(accueil).toContain("soleil:sm:pt-44"); // 11rem
    // Aucun texte de la bannière ne reste blanc sur le jaune.
    const banniere = accueil.slice(accueil.indexOf("data-banniere"), accueil.indexOf("data-infos"));
    for (const m of banniere.matchAll(/className="([^"]*\btext-white\/\d+[^"]*)"/g)) expect(m[1], m[1]).toMatch(/\bsoleil:text-encre\/\d+/);
    // Les pastilles au jaune du logo sont pleines, leur trait à l'encre.
    expect(accueil.match(/soleil:bg-soleil soleil:text-encre/g)!.length).toBeGreaterThanOrEqual(5);
    // Les tuiles des rayons.
    expect(accueil).toContain("${couleurDuRayon(categorie.slug).tuile}");
    expect(accueil).toContain("${couleurDuRayon(categorie.slug).rond}");
  });

  it("le prix d'un article s'écrit à l'encre : le jaune est la couleur de ce qu'on touche, pas un deuxième accent à côté du bleu", () => {
    expect(lire("components/Prix.tsx")).toContain('"text-marque soleil:text-encre"');
  });
});
