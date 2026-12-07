"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { exigerAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { calculerTotaux, LIGNES_MAX, QUANTITE_MAX } from "@/lib/calcul";
import { estStatut } from "@/lib/statuts";
import { estReglee } from "@/lib/paiement";
import { categorieSchema, ligneLibreSchema, plageSchema, produitSchema, reglagesSchema } from "@/lib/admin-schemas";
import { erreursParChamp } from "@/lib/validation";
import { enregistrerPhoto, supprimerPhoto } from "@/lib/stockage";
import { slugDe } from "@/lib/slug";
import { lireReglages } from "@/lib/reglages";
import { formatPrix, lirePrix } from "@/lib/argent";
import { livraisonApresChangementDeZone } from "@/lib/villes";
import { LONGUEUR_MAXIMALE_DES_LIMITES, LONGUEUR_MAXIMALE_DES_REPERES, lireLimites } from "@/lib/zones";
import { derniereDiscussion, envoyerTelegram, estJetonTelegram, robotTelegram } from "@/lib/telegram";
import { COOKIE_VUE_CLIENT, DUREE_VUE_CLIENT_S, oublierLeReglageDesPhotos } from "@/lib/vue-gerant";
import { codeLibre, codePourLeNom } from "@/lib/provenance";
import { lireGroupes } from "@/lib/options";
import { ARTICLES_MAX_PAR_PACK, descriptionDePack, nomDePack, PACKS_MAX, quantiteDansUnPack, refusDansUnPack } from "@/lib/packs";

const texte = (form: FormData, cle: string) => String(form.get(cle) ?? "");
const id = (form: FormData, cle = "id") => {
  const v = texte(form, cle);
  return v.length > 0 && v.length <= 40 ? v : null;
};
const avecMessage = (chemin: string, cle: "ok" | "erreur", message: string) =>
  `${chemin}${chemin.includes("?") ? "&" : "?"}${cle}=${encodeURIComponent(message)}`;

// ─── Commandes ────────────────────────────────────────────────────────────

export async function changerStatut(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  const statut = texte(form, "statut");
  if (!commandeId || !estStatut(statut)) return;
  await prisma.commande.updateMany({ where: { id: commandeId }, data: { statut } });
  refresh();
}

/** Ajuste une ligne (quantité réellement trouvée, ou indisponible) et recalcule la commande. */
/** Recalcule les montants d'une commande d'après ses lignes et les frais copiés à la commande. */
async function recalculer(tx: Prisma.TransactionClient, commandeId: string) {
  const commande = await tx.commande.findUniqueOrThrow({
    where: { id: commandeId },
    select: {
      tarifService: true, tarifLivraison: true, tarifPourboire: true, majorationPct: true,
      lignes: { select: { prixUnitaire: true, quantite: true, indisponible: true } },
    },
  });
  const totaux = calculerTotaux(commande.lignes, {
    fraisService: commande.tarifService,
    fraisLivraison: commande.tarifLivraison,
    pourboire: commande.tarifPourboire,
    majorationPct: commande.majorationPct,
  });
  await tx.commande.update({ where: { id: commandeId }, data: totaux });
}

export async function modifierLigne(form: FormData) {
  await exigerAdmin();
  const ligneId = id(form, "ligneId");
  const quantite = Number(texte(form, "quantite"));
  const indisponible = texte(form, "indisponible") === "1";
  if (!ligneId || !Number.isInteger(quantite) || quantite < 1 || quantite > QUANTITE_MAX) return;

  await prisma.$transaction(async (tx) => {
    const ligne = await tx.ligneCommande.update({
      where: { id: ligneId },
      data: { quantite, indisponible },
      select: { commandeId: true },
    });
    await recalculer(tx, ligne.commandeId);
  });
  refresh();
}

/**
 * Ajoute à une commande un article hors catalogue (la « demande libre » du client, une fois
 * trouvée et chiffrée). Le total est recalculé : s'il était déjà payé, un complément apparaît.
 */
export async function ajouterLigneLibre(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  if (!commandeId) return;
  const chemin = `/admin/commandes/${commandeId}`;
  const lecture = ligneLibreSchema.safeParse({
    nom: texte(form, "nom"),
    quantite: texte(form, "quantite"),
    prix: texte(form, "prix"),
    prixAchat: texte(form, "prixAchat"),
    boutique: texte(form, "boutique"),
  });
  if (!lecture.success) {
    const [champ, message] = Object.entries(erreursParChamp(lecture.error))[0];
    redirect(avecMessage(chemin, "erreur", `${champ} : ${message}`));
  }
  const l = lecture.data;
  const ajoutee = await prisma.$transaction(async (tx) => {
    const commande = await tx.commande.findUnique({ where: { id: commandeId }, select: { _count: { select: { lignes: true } } } });
    if (!commande || commande._count.lignes >= LIGNES_MAX) return false;
    await tx.ligneCommande.create({
      data: { commandeId, produitId: null, nom: l.nom, prixUnitaire: l.prix, prixAchatUnitaire: l.prixAchat, boutique: l.boutique, quantite: l.quantite },
    });
    await recalculer(tx, commandeId);
    return true;
  });
  redirect(avecMessage(chemin, ajoutee ? "ok" : "erreur", ajoutee ? "Article ajouté : le total est à jour." : "Impossible d'ajouter cet article."));
}

/**
 * Change la zone de livraison d'une commande : l'adresse du client n'est pas dans la ville ou le quartier
 * qu'il avait choisi. La livraison prend le supplément de la nouvelle zone et le total est recalculé —
 * une commande déjà payée montre alors un complément à recevoir (ou un remboursement).
 */
export async function changerLaZone(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  if (!commandeId) return;
  const nom = texte(form, "ville").trim();
  const chemin = `/admin/commandes/${commandeId}`;
  const resultat = await prisma.$transaction(async (tx) => {
    const [c, ville] = await Promise.all([
      tx.commande.findUnique({ where: { id: commandeId }, select: { ville: true, statut: true, tarifLivraison: true, supplementVille: true } }),
      tx.ville.findFirst({ where: { nom }, select: { nom: true, supplementLivraison: true } }),
    ]);
    if (!c || !ville) return { erreur: "Zone introuvable : rien n'a été changé." };
    if (c.statut === "ANNULEE") return { erreur: "Cette commande est annulée : sa zone ne change plus." };
    if (ville.nom === c.ville) return { erreur: `La commande est déjà à ${ville.nom}.` };
    const tarifLivraison = livraisonApresChangementDeZone(c.tarifLivraison, c.supplementVille, ville.supplementLivraison);
    await tx.commande.update({
      where: { id: commandeId },
      data: { ville: ville.nom, supplementVille: ville.supplementLivraison, tarifLivraison },
    });
    await recalculer(tx, commandeId);
    return { ok: `Zone changée : ${ville.nom}, livraison ${formatPrix(tarifLivraison)}. Le total est à jour.` };
  });
  redirect(avecMessage(chemin, resultat.ok ? "ok" : "erreur", resultat.ok ?? resultat.erreur ?? ""));
}

/**
 * Solde la commande : ce qui a été reçu (ou remboursé) devient égal à ce qu'elle doit.
 * Un seul geste pour « paiement reçu », « complément reçu » et « remboursement fait ».
 */
export async function solderCommande(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  if (!commandeId) return;
  await prisma.$transaction(async (tx) => {
    const c = await tx.commande.findUnique({ where: { id: commandeId }, select: { total: true, statut: true, payeLe: true } });
    if (!c) return;
    const du = c.statut === "ANNULEE" ? 0 : c.total;
    await tx.commande.update({
      where: { id: commandeId },
      // Une commande annulée et remboursée n'a plus rien de payé.
      data: { montantPaye: du, payeLe: du === 0 ? null : (c.payeLe ?? new Date()) },
    });
  });
  refresh();
}

/** Erreur de saisie : la commande redevient « à payer ». */
export async function annulerPaiement(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  if (!commandeId) return;
  await prisma.commande.updateMany({ where: { id: commandeId }, data: { montantPaye: 0, payeLe: null } });
  refresh();
}

export async function enregistrerNoteInterne(form: FormData) {
  await exigerAdmin();
  const commandeId = id(form);
  if (!commandeId) return;
  await prisma.commande.updateMany({
    where: { id: commandeId },
    data: { noteInterne: texte(form, "noteInterne").trim().slice(0, 2000) },
  });
  refresh();
}

// ─── Produits ─────────────────────────────────────────────────────────────

export type EtatProduit = {
  erreur?: string;
  /** Change à chaque refus : le formulaire se reconstruit avec les valeurs saisies. */
  essai?: number;
  champs?: Record<string, string>;
  valeurs?: Record<string, string>;
};

export async function enregistrerProduit(_avant: EtatProduit, form: FormData): Promise<EtatProduit> {
  await exigerAdmin();
  const produitId = id(form);
  const valeurs: Record<string, string> = Object.fromEntries(
    ["nom", "description", "prix", "prixAchat", "prixBarre", "categorieId", "boutique", "lienWolt", "nomWolt", "ordre", "badge", "options"].map(
      (k) => [k, texte(form, k)],
    ),
  );
  valeurs.actif = form.get("actif") === "on" ? "on" : "";
  valeurs.epuise = form.get("epuise") === "on" ? "on" : "";
  const lecture = produitSchema.safeParse({ ...valeurs, actif: valeurs.actif === "on", epuise: valeurs.epuise === "on" });
  if (!lecture.success) {
    return { erreur: "Vérifie les champs en rouge.", champs: erreursParChamp(lecture.error), valeurs, essai: Date.now() };
  }
  const data = lecture.data;

  const categorie = await prisma.categorie.findUnique({ where: { id: data.categorieId }, select: { id: true } });
  if (!categorie) return { erreur: "Catégorie introuvable.", champs: { categorieId: "Choisis une catégorie." }, valeurs, essai: Date.now() };

  const existant = produitId
    ? await prisma.produit.findUnique({ where: { id: produitId }, select: { photoUrl: true } })
    : null;
  if (produitId && !existant) return { erreur: "Ce produit n'existe plus." };

  let photoUrl = existant?.photoUrl ?? "";
  const ancienne = photoUrl;
  const fichier = form.get("photo");
  if (fichier instanceof File && fichier.size > 0) {
    const envoi = await enregistrerPhoto(fichier);
    if (!envoi.ok) return { erreur: envoi.erreur, champs: { photo: envoi.erreur }, valeurs, essai: Date.now() };
    photoUrl = envoi.url;
  } else if (form.get("retirerPhoto") === "on") {
    photoUrl = "";
  }

  if (produitId) {
    await prisma.produit.update({ where: { id: produitId }, data: { ...data, photoUrl } });
  } else {
    await prisma.produit.create({ data: { ...data, photoUrl } });
  }
  if (ancienne && ancienne !== photoUrl) await supprimerPhotoSiOrpheline(ancienne);

  redirect(avecMessage("/admin/produits", "ok", produitId ? `« ${data.nom} » enregistré.` : `« ${data.nom} » ajouté.`));
}

export async function basculerProduit(form: FormData) {
  await exigerAdmin();
  const produitId = id(form);
  if (!produitId) return;
  const p = await prisma.produit.findUnique({ where: { id: produitId }, select: { actif: true, prix: true, nom: true } });
  if (!p) return;
  if (!p.actif && p.prix === 0) {
    redirect(avecMessage("/admin/produits", "erreur", `« ${p.nom} » n'a pas encore de prix : ajoute-le avant de le mettre en ligne.`));
  }
  await prisma.produit.update({ where: { id: produitId }, data: { actif: !p.actif } });
  refresh();
}

export async function basculerEpuise(form: FormData) {
  await exigerAdmin();
  const produitId = id(form);
  if (!produitId) return;
  const p = await prisma.produit.findUnique({ where: { id: produitId }, select: { epuise: true } });
  if (!p) return;
  await prisma.produit.update({ where: { id: produitId }, data: { epuise: !p.epuise } });
  refresh();
}

export async function supprimerProduit(form: FormData) {
  await exigerAdmin();
  const produitId = id(form);
  if (!produitId) return;
  // Les commandes passées gardent leur copie du produit (nom, prix, boutique).
  const p = await prisma.produit.delete({ where: { id: produitId }, select: { nom: true, photoUrl: true } }).catch(() => null);
  if (p?.photoUrl) await supprimerPhotoSiOrpheline(p.photoUrl);
  redirect(avecMessage("/admin/produits", "ok", p ? `« ${p.nom} » supprimé.` : "Produit déjà supprimé."));
}

/** Une copie masquée du produit (même photo, mêmes options), à compléter. */
export async function dupliquerProduit(form: FormData) {
  await exigerAdmin();
  const produitId = id(form);
  if (!produitId) return;
  const p = await prisma.produit.findUnique({ where: { id: produitId } });
  if (!p) redirect(avecMessage("/admin/produits", "erreur", "Ce produit n'existe plus."));
  const copie = await prisma.produit.create({
    data: {
      nom: `${p.nom} (copie)`.slice(0, 120),
      description: p.description,
      prix: p.prix,
      prixBarre: p.prixBarre,
      prixAchat: p.prixAchat,
      photoUrl: p.photoUrl,
      badge: p.badge,
      options: p.options ?? [],
      boutique: p.boutique,
      lienWolt: p.lienWolt,
      ordre: p.ordre,
      categorieId: p.categorieId,
      actif: false, // masquée tant que tu ne l'as pas relue
    },
    select: { id: true },
  });
  redirect(`/admin/produits/${copie.id}?ok=${encodeURIComponent("Copie créée (masquée) : modifie-la puis coche « En ligne ».")}`);
}

/** Une photo partagée par une copie de produit ne quitte le stockage qu'avec le dernier produit qui l'utilise. */
/**
 * « Photos rapides » : enregistre la photo d'un produit dès qu'elle est choisie, sans passer par sa fiche.
 * Rend l'adresse de la photo, ou l'erreur à afficher sur la ligne.
 */
export async function enregistrerPhotoRapide(form: FormData): Promise<{ url?: string; erreur?: string }> {
  await exigerAdmin();
  const produitId = id(form);
  const fichier = form.get("photo");
  if (!produitId || !(fichier instanceof File) || fichier.size === 0) return { erreur: "Aucune photo reçue." };
  const produit = await prisma.produit.findUnique({ where: { id: produitId }, select: { photoUrl: true } });
  if (!produit) return { erreur: "Ce produit n'existe plus." };
  const envoi = await enregistrerPhoto(fichier);
  if (!envoi.ok) return { erreur: envoi.erreur };
  await prisma.produit.update({ where: { id: produitId }, data: { photoUrl: envoi.url } });
  if (produit.photoUrl && produit.photoUrl !== envoi.url) await supprimerPhotoSiOrpheline(produit.photoUrl);
  return { url: envoi.url };
}

async function supprimerPhotoSiOrpheline(url: string) {
  const encore = await prisma.produit.count({ where: { photoUrl: url } });
  if (encore === 0) await supprimerPhoto(url);
}

// ─── Catégories ───────────────────────────────────────────────────────────

export async function enregistrerCategorie(form: FormData) {
  await exigerAdmin();
  const categorieId = id(form);
  const lecture = categorieSchema.safeParse({
    nom: texte(form, "nom"),
    emoji: texte(form, "emoji"),
    ordre: texte(form, "ordre"),
    active: form.get("active") === "on",
  });
  if (!lecture.success) {
    redirect(avecMessage("/admin/categories", "erreur", Object.values(erreursParChamp(lecture.error))[0]));
  }
  const data = lecture.data;

  // Un slug libre : « plage », puis « plage-2 »…
  let slug = slugDe(data.nom);
  for (let i = 2; ; i++) {
    const pris = await prisma.categorie.findFirst({
      where: { slug, ...(categorieId ? { NOT: { id: categorieId } } : {}) },
      select: { id: true },
    });
    if (!pris) break;
    slug = `${slugDe(data.nom)}-${i}`;
  }

  try {
    if (categorieId) {
      await prisma.categorie.update({ where: { id: categorieId }, data: { ...data, slug } });
    } else {
      await prisma.categorie.create({ data: { ...data, slug } });
    }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(avecMessage("/admin/categories", "erreur", `Une catégorie « ${data.nom} » existe déjà.`));
    }
    throw e;
  }
  redirect(avecMessage("/admin/categories", "ok", `Catégorie « ${data.nom} » enregistrée.`));
}

export async function supprimerCategorie(form: FormData) {
  await exigerAdmin();
  const categorieId = id(form);
  if (!categorieId) return;
  const n = await prisma.produit.count({ where: { categorieId } });
  if (n > 0) {
    redirect(avecMessage("/admin/categories", "erreur", `Impossible : ${n} produit(s) sont dans cette catégorie. Déplace-les ou masque la catégorie.`));
  }
  await prisma.categorie.deleteMany({ where: { id: categorieId } });
  redirect(avecMessage("/admin/categories", "ok", "Catégorie supprimée."));
}

// ─── Réglages ─────────────────────────────────────────────────────────────

export async function enregistrerReglages(form: FormData) {
  await exigerAdmin();
  const lecture = reglagesSchema.safeParse({
    fraisService: texte(form, "fraisService"),
    fraisLivraison: texte(form, "fraisLivraison"),
    fraisExpress: texte(form, "fraisExpress"),
    minimumCommande: texte(form, "minimumCommande"),
    pourboires: texte(form, "pourboires"),
    paiements: texte(form, "paiements"),
    creneaux: texte(form, "creneaux"),
    whatsapp: texte(form, "whatsapp"),
    messageAccueil: texte(form, "messageAccueil"),
    ouvert: form.get("ouvert") === "on",
    fraisRegroupes: form.get("fraisRegroupes") === "on",
    photosWoltPourTous: form.get("photosWoltPourTous") === "on",
    joursLivres: form.getAll("joursLivres").map(String),
    delaiPreparation: texte(form, "delaiPreparation"),
    commandesParCreneau: texte(form, "commandesParCreneau"),
    heureLimite: texte(form, "heureLimite"),
    coordonneesPaiement: texte(form, "coordonneesPaiement"),
    lienBit: texte(form, "lienBit"),
    entrepriseNom: texte(form, "entrepriseNom"),
    entrepriseNumero: texte(form, "entrepriseNumero"),
    entrepriseAdresse: texte(form, "entrepriseAdresse"),
    emailContact: texte(form, "emailContact"),
  });
  if (!lecture.success) {
    const [champ, message] = Object.entries(erreursParChamp(lecture.error))[0];
    redirect(avecMessage("/admin/reglages", "erreur", `${champ} : ${message}`));
  }
  await lireReglages(); // crée la ligne si besoin
  await prisma.reglages.update({ where: { id: 1 }, data: lecture.data });
  oublierLeReglageDesPhotos(); // le site suit tout de suite la case « Photos de Wolt pour tout le monde »
  redirect(avecMessage("/admin/reglages", "ok", "Réglages enregistrés."));
}

// ─── Tarifs selon le moment ───────────────────────────────────────────────

export async function enregistrerPlage(form: FormData) {
  await exigerAdmin();
  const plageId = id(form);
  const lecture = plageSchema.safeParse({
    nom: texte(form, "nom"),
    jours: form.getAll("jours").map(String),
    debut: texte(form, "debut"),
    fin: texte(form, "fin"),
    fraisService: texte(form, "fraisService"),
    fraisLivraison: texte(form, "fraisLivraison"),
    fraisExpress: texte(form, "fraisExpress"),
    majorationPct: texte(form, "majorationPct"),
    ordre: texte(form, "ordre"),
    active: form.get("active") === "on",
  });
  if (!lecture.success) {
    const [champ, message] = Object.entries(erreursParChamp(lecture.error))[0];
    redirect(avecMessage("/admin/tarifs", "erreur", `${texte(form, "nom") || "Plage"} — ${champ} : ${message}`));
  }
  if (plageId) {
    const n = await prisma.plageTarifaire.updateMany({ where: { id: plageId }, data: lecture.data });
    if (n.count === 0) redirect(avecMessage("/admin/tarifs", "erreur", "Cette plage n'existe plus."));
  } else {
    await prisma.plageTarifaire.create({ data: lecture.data });
  }
  redirect(avecMessage("/admin/tarifs", "ok", `Tarif « ${lecture.data.nom} » enregistré.`));
}

export async function supprimerPlage(form: FormData) {
  await exigerAdmin();
  const plageId = id(form);
  if (!plageId) return;
  await prisma.plageTarifaire.deleteMany({ where: { id: plageId } });
  redirect(avecMessage("/admin/tarifs", "ok", "Plage supprimée."));
}

// ─── Saisie rapide des prix ───────────────────────────────────────────────

/**
 * Enregistre d'un coup les prix d'une liste d'articles. Tout ou rien : une
 * valeur illisible n'enregistre rien et dit quel article corriger.
 * Un article sans prix reste masqué, même si « En ligne » est coché.
 */
export async function enregistrerPrixRapides(form: FormData) {
  await exigerAdmin();
  const brut = texte(form, "retour");
  const retour = brut.startsWith("/admin/produits/prix") ? brut : "/admin/produits/prix";
  const ids = [...new Set(form.getAll("ids").map(String))].filter((x) => x.length > 0 && x.length <= 40).slice(0, 300);
  if (ids.length === 0) redirect(retour);

  const existants = await prisma.produit.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, prix: true, prixAchat: true, actif: true } });
  const modifs: { id: string; prix: number; prixAchat: number | null; actif: boolean }[] = [];
  const erreurs: string[] = [];
  for (const p of existants) {
    const champPrix = texte(form, `prix_${p.id}`).trim();
    const champAchat = texte(form, `achat_${p.id}`).trim();
    const prix = champPrix === "" ? 0 : lirePrix(champPrix);
    const prixAchat = champAchat === "" ? null : lirePrix(champAchat);
    const achatIllisible = champAchat !== "" && prixAchat == null;
    if (prix == null) erreurs.push(`${p.nom} (prix « ${champPrix.slice(0, 12)} »)`);
    if (achatIllisible) erreurs.push(`${p.nom} (achat « ${champAchat.slice(0, 12)} »)`);
    if (prix == null || achatIllisible) continue;
    const actif = form.get(`actif_${p.id}`) === "on" && prix > 0;
    if (prix !== p.prix || prixAchat !== p.prixAchat || actif !== p.actif) modifs.push({ id: p.id, prix, prixAchat, actif });
  }
  if (erreurs.length > 0) {
    redirect(avecMessage(retour, "erreur", `Rien n'a été enregistré. À corriger (ex. 12,90) : ${erreurs.slice(0, 5).join(", ")}${erreurs.length > 5 ? "…" : ""}`));
  }
  await prisma.$transaction(
    modifs.map((m) =>
      prisma.produit.update({
        where: { id: m.id },
        // Un prix barré devenu inférieur au nouveau prix n'est plus affiché (lib/catalogue.ts).
        data: { prix: m.prix, prixAchat: m.prixAchat, actif: m.actif },
      }),
    ),
  );
  const enLigne = modifs.filter((m) => m.actif).length;
  redirect(
    avecMessage(
      retour,
      "ok",
      modifs.length === 0 ? "Aucun changement." : `${modifs.length} article${modifs.length > 1 ? "s" : ""} enregistré${modifs.length > 1 ? "s" : ""}, dont ${enLigne} en ligne.`,
    ),
  );
}

// ─── Villes livrées ───────────────────────────────────────────────────────

const montantOuZero = (t: string) => (t.trim() === "" ? 0 : lirePrix(t));

/** Enregistre toute la liste des villes d'un coup (noms, suppléments, minimums, actives, retirées). Tout ou rien. */
export async function enregistrerVilles(form: FormData) {
  await exigerAdmin();
  const ids = [...new Set(form.getAll("ids").map(String))].filter((x) => x.length > 0 && x.length <= 40).slice(0, 200);
  const erreurs: string[] = [];
  const aGarder: { id: string; nom: string; supplementLivraison: number; minimumCommande: number; reperes: string; limites?: string; active: boolean }[] = [];
  const aRetirer: string[] = [];
  for (const villeId of ids) {
    if (form.get(`retirer_${villeId}`) === "on") {
      aRetirer.push(villeId);
      continue;
    }
    const nom = texte(form, `nom_${villeId}`).trim();
    const supplement = montantOuZero(texte(form, `supp_${villeId}`));
    const minimum = montantOuZero(texte(form, `min_${villeId}`));
    if (nom.length < 2 || nom.length > 60) erreurs.push(`nom « ${nom || "vide"} »`);
    if (supplement == null) erreurs.push(`supplément de ${nom}`);
    if (minimum == null) erreurs.push(`minimum de ${nom}`);
    // Les repères : ce qui, dans une adresse, désigne cette zone (rues, hôtels, quartiers).
    const reperes = texte(form, `rep_${villeId}`).replace(/\r/g, "").trim();
    if (reperes.length > LONGUEUR_MAXIMALE_DES_REPERES) erreurs.push(`repères de ${nom} (trop longs)`);
    // Les limites sur la carte (un quartier seulement) : le champ n'est pas toujours dans la page — absent, on n'y touche pas.
    const saisies = form.get(`lim_${villeId}`);
    const limites = typeof saisies === "string" ? saisies.replace(/\r/g, "").trim() : undefined;
    const lignes = (limites ?? "").split(/[\n;]/).filter((l) => l.trim());
    const limitesIllisibles = limites !== undefined && (limites.length > LONGUEUR_MAXIMALE_DES_LIMITES || lireLimites(limites).length !== lignes.length);
    if (limitesIllisibles) erreurs.push(`limites de ${nom} (une ligne par rectangle, par exemple « nord 32.2832, est 34.8475 »)`);
    if (supplement == null || minimum == null || reperes.length > LONGUEUR_MAXIMALE_DES_REPERES || limitesIllisibles) continue;
    aGarder.push({ id: villeId, nom, supplementLivraison: supplement, minimumCommande: minimum, reperes, ...(limites !== undefined ? { limites } : {}), active: form.get(`active_${villeId}`) === "on" });
  }
  const noms = aGarder.map((v) => v.nom.toLowerCase());
  const doublons = noms.filter((n, i) => noms.indexOf(n) !== i);
  if (doublons.length) erreurs.push(`ville en double « ${doublons[0]} »`);
  if (erreurs.length) {
    redirect(avecMessage("/admin/villes", "erreur", `Rien n'a été enregistré. À corriger : ${erreurs.slice(0, 4).join(", ")}.`));
  }
  try {
    await prisma.$transaction([
      prisma.ville.deleteMany({ where: { id: { in: aRetirer } } }),
      ...aGarder.map(({ id: villeId, ...data }) => prisma.ville.update({ where: { id: villeId }, data })),
    ]);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(avecMessage("/admin/villes", "erreur", "Deux villes portent le même nom."));
    }
    throw e;
  }
  redirect(avecMessage("/admin/villes", "ok", `Villes enregistrées${aRetirer.length ? ` (${aRetirer.length} retirée${aRetirer.length > 1 ? "s" : ""})` : ""}.`));
}

export async function ajouterVille(form: FormData) {
  await exigerAdmin();
  const nom = texte(form, "nom").trim();
  const supplement = montantOuZero(texte(form, "supplement"));
  const minimum = montantOuZero(texte(form, "minimum"));
  if (nom.length < 2 || nom.length > 60) redirect(avecMessage("/admin/villes", "erreur", "Nom de ville trop court ou trop long."));
  if (supplement == null || minimum == null) redirect(avecMessage("/admin/villes", "erreur", "Montant illisible (ex. 15 ou 12,50)."));
  const existe = await prisma.ville.findFirst({ where: { nom: { equals: nom, mode: "insensitive" } }, select: { id: true } });
  if (existe) redirect(avecMessage("/admin/villes", "erreur", `« ${nom} » est déjà dans la liste.`));
  const dernier = await prisma.ville.aggregate({ _max: { ordre: true } });
  await prisma.ville.create({
    data: { nom, supplementLivraison: supplement, minimumCommande: minimum, ordre: (dernier._max.ordre ?? 0) + 10 },
  });
  redirect(avecMessage("/admin/villes", "ok", `« ${nom} » ajoutée.`));
}

// ─── Ma journée ───────────────────────────────────────────────────────────

/** Marque « commandées sur Wolt » les commandes reçues cochées (ou toutes celles listées). */
export async function marquerCommandees(form: FormData) {
  await exigerAdmin();
  const ids = [...new Set(form.getAll("ids").map(String))].filter((x) => x.length > 0 && x.length <= 40).slice(0, 200);
  if (ids.length === 0) return;
  // Le paiement passe avant les achats : une commande pas encore réglée reste « reçue ».
  const candidates = await prisma.commande.findMany({
    where: { id: { in: ids }, statut: "RECUE" },
    select: { id: true, total: true, montantPaye: true, payeLe: true, statut: true },
  });
  const reglees = candidates.filter(estReglee).map((c) => c.id);
  if (reglees.length === 0) return;
  await prisma.commande.updateMany({ where: { id: { in: reglees }, statut: "RECUE" }, data: { statut: "COMMANDEE" } });
  refresh();
}

// ── Alerte Telegram ──────────────────────────────────────────────────────────

/** Retour sur la partie Telegram des Réglages (ancre), avec le message à afficher à cet endroit. */
const versTelegram = (cle: "ok" | "erreur", message: string) =>
  `/admin/reglages?${new URLSearchParams({ [cle === "ok" ? "tgOk" : "tgErreur"]: message }).toString()}#telegram`;

/** Étape 1 : enregistre le jeton du robot (donné par @BotFather), après l'avoir vérifié auprès de Telegram. */
export async function enregistrerTelegram(form: FormData) {
  await exigerAdmin();
  const jeton = texte(form, "jeton").trim();
  if (!estJetonTelegram(jeton)) {
    redirect(versTelegram("erreur", "Ce jeton ne ressemble pas à celui d'un robot Telegram (ex. 123456789:AAxx…). Copie-le en entier depuis @BotFather."));
  }
  const robot = await robotTelegram(jeton);
  if (!robot) {
    redirect(versTelegram("erreur", "Telegram ne reconnaît pas ce jeton : copie-le à nouveau depuis @BotFather."));
  }
  await lireReglages();
  await prisma.reglages.update({ where: { id: 1 }, data: { telegramJeton: jeton, telegramDiscussion: "", telegramNom: robot.nom } });
  redirect(versTelegram("ok", "Étape 1 faite : ton robot est enregistré. Passe à l'étape 2."));
}

/** Étape 3 : relie l'alerte à la discussion du dernier message reçu par le robot, et y envoie un essai. */
export async function relierTelegram() {
  await exigerAdmin();
  const r = await lireReglages();
  if (!r.telegramJeton) redirect(versTelegram("erreur", "Commence par l'étape 1 : colle le jeton de ton robot."));
  const discussion = await derniereDiscussion(r.telegramJeton);
  if (!discussion) {
    redirect(versTelegram("erreur", "Ton robot n'a encore reçu aucun message. Fais l'étape 2 : ouvre-le dans Telegram, appuie sur « Démarrer » (ou écris-lui « bonjour »), puis reviens appuyer sur « Relier »."));
  }
  const envoye = await envoyerTelegram(r.telegramJeton, discussion.id, "Alerte reliée. Tu recevras ici chaque nouvelle commande.");
  if (!envoye) redirect(versTelegram("erreur", "Telegram a refusé le message d'essai. Réessaie dans un instant."));
  await prisma.reglages.update({ where: { id: 1 }, data: { telegramDiscussion: discussion.id } });
  redirect(versTelegram("ok", `C'est en place${discussion.nom ? `, ${discussion.nom}` : ""} : regarde Telegram, ton robot vient de t'écrire « Alerte reliée ».`));
}

export async function essayerTelegram() {
  await exigerAdmin();
  const r = await lireReglages();
  const envoye = await envoyerTelegram(r.telegramJeton, r.telegramDiscussion, "Message d'essai : l'alerte fonctionne.");
  redirect(
    versTelegram(
      envoye ? "ok" : "erreur",
      envoye
        ? "Message d'essai envoyé : regarde Telegram, tu dois l'avoir reçu."
        : "Le message d'essai n'est pas parti. Appuie sur « Recommencer » et refais les trois étapes.",
    ),
  );
}

export async function delierTelegram() {
  await exigerAdmin();
  await lireReglages();
  await prisma.reglages.update({ where: { id: 1 }, data: { telegramJeton: "", telegramDiscussion: "", telegramNom: "" } });
  redirect(versTelegram("ok", "Alerte Telegram retirée."));
}

/**
 * La vue du gérant sur son site (bandeau « Vue du gérant », components/admin/VueDuGerant.tsx) : avec ses repères
 * (le raccourci « Changer la photo » sur la fiche d'un article) — le réglage de départ —, ou comme un client. Rien ne change pour
 * les clients : ce n'est qu'un choix d'affichage, gardé douze heures sur cet appareil.
 */
export async function changerLaVueDuSite(form: FormData) {
  await exigerAdmin();
  const c = await cookies();
  if (texte(form, "vue") === "client") {
    c.set(COOKIE_VUE_CLIENT, "1", { path: "/", maxAge: DUREE_VUE_CLIENT_S, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" });
  } else {
    c.delete(COOKIE_VUE_CLIENT);
  }
  refresh();
}

// ─── Partenaires : d'où viennent les clients (lib/provenance.ts) ──────────────────

const NOMBRE_MAX_DE_PARTENAIRES = 200;
const nomDePartenaire = (form: FormData) => texte(form, "nom").replace(/\s+/g, " ").trim();
const nomRefuse = (nom: string) => nom.length < 2 || nom.length > 60;

/** Un partenaire de plus : son lien (« ?via=<code> », le code vient de son nom) et le QR code de ce lien. */
export async function ajouterPartenaire(form: FormData) {
  await exigerAdmin();
  const nom = nomDePartenaire(form);
  if (nomRefuse(nom)) redirect(avecMessage("/admin/partenaires", "erreur", "Donne un nom au partenaire (2 à 60 caractères)."));
  const pris = (await prisma.partenaire.findMany({ select: { code: true } })).map((p) => p.code);
  if (pris.length >= NOMBRE_MAX_DE_PARTENAIRES) redirect(avecMessage("/admin/partenaires", "erreur", "Trop de partenaires : supprime ceux qui ne servent plus."));
  const code = codeLibre(codePourLeNom(nom), pris);
  try {
    await prisma.partenaire.create({ data: { nom, code } });
  } catch (e) {
    // Deux ajouts au même instant : le code vient d'être pris.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(avecMessage("/admin/partenaires", "erreur", "Ce lien vient d'être créé. Recharge la page."));
    }
    throw e;
  }
  // Le message d'abord, l'ancre ensuite : la page s'ouvre sur le nouveau partenaire.
  redirect(`${avecMessage("/admin/partenaires", "ok", `Lien créé pour « ${nom} ».`)}#p-${code}`);
}

/** Le nom seulement : le lien (son code) ne change jamais, il est peut-être déjà imprimé. */
export async function renommerPartenaire(form: FormData) {
  await exigerAdmin();
  const partenaireId = id(form);
  if (!partenaireId) return;
  const nom = nomDePartenaire(form);
  if (nomRefuse(nom)) redirect(avecMessage("/admin/partenaires", "erreur", "Donne un nom au partenaire (2 à 60 caractères)."));
  await prisma.partenaire.updateMany({ where: { id: partenaireId }, data: { nom } });
  redirect(avecMessage("/admin/partenaires", "ok", `Nom enregistré : « ${nom} ». Son lien ne change pas.`));
}

/** Seulement tant qu'aucune commande n'est arrivée par ce lien : sinon elles perdraient le nom de leur provenance. */
export async function supprimerPartenaire(form: FormData) {
  await exigerAdmin();
  const partenaireId = id(form);
  if (!partenaireId) return;
  const partenaire = await prisma.partenaire.findUnique({ where: { id: partenaireId }, select: { nom: true, code: true } });
  if (!partenaire) redirect(avecMessage("/admin/partenaires", "erreur", "Ce partenaire n'existe plus."));
  const commandes = await prisma.commande.count({ where: { provenance: partenaire.code } });
  if (commandes > 0) {
    redirect(avecMessage("/admin/partenaires", "erreur", `Impossible : ${commandes} commande${commandes > 1 ? "s sont arrivées" : " est arrivée"} par ce lien.`));
  }
  await prisma.partenaire.deleteMany({ where: { id: partenaireId } });
  redirect(avecMessage("/admin/partenaires", "ok", `« ${partenaire.nom} » supprimé.`));
}

// ─── Packs tout prêts : une sélection d'articles mise au panier d'un geste (lib/packs.ts) ─────────

/** La page « Packs », ouverte sur un pack, avec le message de l'action (et la recherche d'articles en cours). */
const versLePack = (packId: string, cle: "ok" | "erreur", message: string, recherche = "") =>
  `${avecMessage(`/admin/packs?pack=${packId}${recherche ? `&q=${encodeURIComponent(recherche)}` : ""}`, cle, message)}#pack-${packId}`;

export async function creerPack(form: FormData) {
  await exigerAdmin();
  const nom = nomDePack(texte(form, "nom"));
  const description = descriptionDePack(texte(form, "description"));
  if (!nom) redirect(avecMessage("/admin/packs", "erreur", "Donne un nom au pack (2 à 60 caractères)."));
  if (description === null) redirect(avecMessage("/admin/packs", "erreur", "La description est trop longue (200 caractères au plus)."));
  if ((await prisma.pack.count()) >= PACKS_MAX) redirect(avecMessage("/admin/packs", "erreur", "Trop de packs : supprime ceux qui ne servent plus."));
  const dernier = await prisma.pack.aggregate({ _max: { ordre: true } });
  const pack = await prisma.pack.create({ data: { nom, description, ordre: (dernier._max.ordre ?? 0) + 1 }, select: { id: true } });
  redirect(versLePack(pack.id, "ok", `Pack « ${nom} » créé. Ajoute-lui ses articles.`));
}

/** Son nom, sa description, son rang et s'il est proposé aux clients. */
export async function enregistrerPack(form: FormData) {
  await exigerAdmin();
  const packId = id(form);
  if (!packId) return;
  const nom = nomDePack(texte(form, "nom"));
  const description = descriptionDePack(texte(form, "description"));
  if (!nom) redirect(versLePack(packId, "erreur", "Donne un nom au pack (2 à 60 caractères)."));
  if (description === null) redirect(versLePack(packId, "erreur", "La description est trop longue (200 caractères au plus)."));
  const ordre = Number(texte(form, "ordre"));
  await prisma.pack.updateMany({
    where: { id: packId },
    data: { nom, description, actif: form.get("actif") === "on", ...(Number.isInteger(ordre) && ordre >= 0 && ordre <= 999 ? { ordre } : {}) },
  });
  redirect(versLePack(packId, "ok", `Pack « ${nom} » enregistré.`));
}

export async function supprimerPack(form: FormData) {
  await exigerAdmin();
  const packId = id(form);
  if (!packId) return;
  // Ses lignes partent avec lui ; les articles, eux, ne changent pas.
  await prisma.pack.deleteMany({ where: { id: packId } });
  redirect(avecMessage("/admin/packs", "ok", "Pack supprimé. Ses articles restent en vente."));
}

/** Un article de plus dans un pack : en vente à un prix, et sans option à choisir (il part au panier d'un geste). */
export async function ajouterAuPack(form: FormData) {
  await exigerAdmin();
  const packId = id(form, "pack");
  const produitId = id(form, "produit");
  if (!packId || !produitId) return;
  const recherche = texte(form, "q").slice(0, 60);
  const [pack, produit] = await Promise.all([
    prisma.pack.findUnique({ where: { id: packId }, select: { lignes: { select: { produitId: true, ordre: true } } } }),
    prisma.produit.findUnique({ where: { id: produitId }, select: { nom: true, prix: true, options: true } }),
  ]);
  if (!pack) redirect(avecMessage("/admin/packs", "erreur", "Ce pack n'existe plus."));
  if (!produit) redirect(versLePack(packId, "erreur", "Cet article n'existe plus.", recherche));
  const refus = refusDansUnPack({ prix: produit.prix, aDesOptions: lireGroupes(produit.options).length > 0 });
  if (refus) redirect(versLePack(packId, "erreur", refus, recherche));
  if (pack.lignes.some((l) => l.produitId === produitId)) redirect(versLePack(packId, "erreur", `« ${produit.nom} » est déjà dans ce pack : change sa quantité.`, recherche));
  if (pack.lignes.length >= ARTICLES_MAX_PAR_PACK) redirect(versLePack(packId, "erreur", `Un pack contient ${ARTICLES_MAX_PAR_PACK} articles différents au plus.`, recherche));
  try {
    await prisma.lignePack.create({ data: { packId, produitId, quantite: 1, ordre: Math.max(0, ...pack.lignes.map((l) => l.ordre)) + 1 } });
  } catch (e) {
    // Deux ajouts au même instant : l'article vient d'entrer dans le pack.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
  redirect(versLePack(packId, "ok", `« ${produit.nom} » ajouté au pack.`, recherche));
}

export async function changerLigneDuPack(form: FormData) {
  await exigerAdmin();
  const packId = id(form, "pack");
  const ligneId = id(form, "ligne");
  if (!packId || !ligneId) return;
  const quantite = quantiteDansUnPack(texte(form, "quantite"));
  if (quantite === null) redirect(versLePack(packId, "erreur", "Quantité : un nombre de 1 à 20."));
  // La ligne doit être celle de ce pack : l'identifiant seul ne suffit pas.
  await prisma.lignePack.updateMany({ where: { id: ligneId, packId }, data: { quantite } });
  redirect(versLePack(packId, "ok", "Quantité enregistrée."));
}

export async function retirerDuPack(form: FormData) {
  await exigerAdmin();
  const packId = id(form, "pack");
  const ligneId = id(form, "ligne");
  if (!packId || !ligneId) return;
  await prisma.lignePack.deleteMany({ where: { id: ligneId, packId } });
  redirect(versLePack(packId, "ok", "Article retiré du pack."));
}
