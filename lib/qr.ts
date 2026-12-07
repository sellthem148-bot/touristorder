// Les QR codes des liens de partenaires (lib/provenance.ts) : ce qu'une agence imprime ou colle dans un logement.
// Même réglage que celui du flyer (affiches/elements/qr-flyer.svg) : correction d'erreurs moyenne, encre sur blanc.
import qrcode from "qrcode-generator";

/** La zone blanche qu'un QR code exige autour de lui, en modules : sans elle, un téléphone ne le lit pas toujours. */
export const MARGE_DU_QR = 4;
export const ENCRE_DU_QR = "#0d1321";

/** Les modules d'un QR code, ligne par ligne (vrai = noir). */
export function modulesDuQr(texte: string): boolean[][] {
  const code = qrcode(0, "M");
  code.addData(texte);
  code.make();
  const cote = code.getModuleCount();
  return Array.from({ length: cote }, (_, ligne) => Array.from({ length: cote }, (_, colonne) => code.isDark(ligne, colonne)));
}

/** Le côté du dessin, marge comprise, en modules. */
export function coteDuQr(modules: boolean[][]): number {
  return modules.length + 2 * MARGE_DU_QR;
}

/** Le tracé des modules noirs : un rectangle plein par suite de modules d'une même ligne, marge comprise. */
export function traceDuQr(modules: boolean[][]): string {
  const morceaux: string[] = [];
  modules.forEach((ligne, y) => {
    for (let x = 0; x < ligne.length; x++) {
      if (!ligne[x]) continue;
      let fin = x;
      while (fin + 1 < ligne.length && ligne[fin + 1]) fin++;
      const largeur = fin - x + 1;
      morceaux.push(`M${x + MARGE_DU_QR} ${y + MARGE_DU_QR}h${largeur}v1h-${largeur}z`);
      x = fin;
    }
  });
  return morceaux.join("");
}

/** Le QR code en SVG (un fichier complet, net à toutes les tailles : pour l'imprimeur ou le graphiste). */
export function svgDuQr(texte: string): string {
  const modules = modulesDuQr(texte);
  const cote = coteDuQr(modules);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cote} ${cote}" shape-rendering="crispEdges"><path fill="#ffffff" d="M0 0h${cote}v${cote}H0z"/><path fill="${ENCRE_DU_QR}" d="${traceDuQr(modules)}"/></svg>`;
}
