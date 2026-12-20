/**
 * Le fond de la boutique (côté client seulement — l'espace gérant garde son gris).
 *
 * - « nuit » : sombre, la couleur encre du logo, comme sur Wolt (demande du gérant, 16 novembre 2026 :
 *   « Wolt a mis un fond noir pour faire ressortir les produits »). Les tuiles blanches ressortent ; tout
 *   ce qui est écrit directement sur le fond passe en clair avec la variante `nuit:` (app/globals.css).
 * - « ivoire » : clair et chaud.
 * - « clair » : le gris très clair du site de Wolt, en service depuis le 16 novembre 2026 (« fais-moi le même
 *   site que Wolt, je n'aime pas le design » — ses captures du site de Wolt sont sur fond clair : des cartes
 *   blanches à ombre légère sur un fond presque blanc).
 * - « soleil » : crème, et le jaune du logo sur tout ce qu'on touche pour commander. En service depuis le
 *   20 décembre 2026 (« on trouve le site un peu trop triste, propose-moi quelque chose avec plus de peps » —
 *   trois maquettes posées sur son accueil, il a choisi : « mets le soleil en ligne »). La présentation reste
 *   celle du 16 novembre ; ce qui change de couleur le fait par les variables `action` / `compteur` et par la
 *   variante `soleil:` (app/globals.css), qui ne valent que sous `data-fond="soleil"`.
 *
 * Un seul interrupteur : changer cette valeur suffit à passer de l'un à l'autre (la variante `nuit:` ne
 * s'applique que sous `data-fond="nuit"`, posé par app/(boutique)/layout.tsx).
 */
export const FOND_DE_LA_BOUTIQUE = "soleil" as "nuit" | "ivoire" | "clair" | "soleil";

export const FOND_SOMBRE = FOND_DE_LA_BOUTIQUE === "nuit";
