// Les packs tout prêts (7 décembre 2026) : le gérant compose un pack dans son espace (page « Packs » : nom,
// description, articles cherchés parmi ceux en vente, quantités, en ligne ou masqué), le client le voit sur
// l'accueil et le met au panier d'un geste — ses articles arrivent comme des lignes ordinaires, au prix
// habituel —, et la commande ne garde que les articles. Un pack n'est proposé qu'avec au moins deux articles
// disponibles ; un article masqué en sort tant qu'il le reste.
// PASSE UNE COMMANDE, crée un pack et masque un article : jeu de test local seulement, serveur fraîchement démarré.
import { chromium, devices } from "playwright";

const BASE = process.env.BASE_URL || "http://localhost:3100";
const OUT = process.argv[2];
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error("Ce parcours passe une commande et modifie le catalogue : base locale seulement.");
const erreurs = [];
const ok = (m) => console.log("✓", m);
const verifier = (cond, m) => { if (!cond) throw new Error("ÉCHEC : " + m); ok(m); };
const espaces = (t) => t.replace(/[\s  ]+/g, " ").trim();
const deborde = (p) => p.evaluate(() => innerWidth > screen.width || document.documentElement.scrollWidth > innerWidth + 1);
const TELEPHONE = { ...devices["iPhone 13"], locale: "fr-FR" };

const navigateur = await chromium.launch();
const suivre = (p) => { p.on("pageerror", (e) => erreurs.push(String(e))); return p; };
const gerant = await navigateur.newContext(TELEPHONE);
const admin = suivre(await gerant.newPage());
const visiteur = await navigateur.newContext(TELEPHONE);
const client = suivre(await visiteur.newPage());

const carteDuGerant = () => admin.locator('[data-pack="Pack arrivée"]');
const etat = async () => espaces(await carteDuGerant().locator("[data-etat]").innerText());
const resume = async () => espaces(await carteDuGerant().locator("[data-resume]").innerText());
/** Cherche un article dans le pack ouvert ; rend les noms proposés. */
const chercher = async (q) => {
  await carteDuGerant().getByLabel("Chercher un article à ajouter").fill(q);
  await carteDuGerant().getByRole("button", { name: "Chercher" }).click();
  await admin.waitForURL((u) => u.searchParams.get("q") === q);
  await admin.waitForLoadState("networkidle");
  return carteDuGerant().locator("[data-resultats] li p.font-semibold").allInnerTexts();
};
const ajouter = async (nom) => {
  await carteDuGerant().getByRole("button", { name: `Ajouter ${nom} au pack` }).click();
  await admin.getByText(`« ${nom} » ajouté au pack.`).waitFor();
};
/** Ce que l'accueil montre des packs à un visiteur. */
const surLAccueil = async (chemin = "/") => {
  await client.goto(BASE + chemin, { waitUntil: "networkidle" });
  const cartes = client.locator("#packs article[data-pack]");
  if ((await cartes.count()) === 0) return null;
  return { nombre: await cartes.count(), texte: espaces(await cartes.first().innerText()), titre: espaces(await client.locator("#titre-packs").innerText()) };
};
const compteurDuPanier = () => client.evaluate(() => JSON.parse(localStorage.getItem("panier-v1") ?? "[]").reduce((s, a) => s + a.quantite, 0));

try {
  await admin.goto(BASE + "/admin/connexion");
  await admin.getByLabel("Mot de passe").fill(process.env.ADMIN_PASSWORD || "admin123");
  await admin.getByRole("button", { name: "Se connecter" }).click();
  await admin.waitForURL(BASE + "/admin");

  // 1. La page « Packs » : créer un pack et choisir ce qu'il y a dedans
  verifier((await admin.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Packs", exact: true }).count()) === 1, "le menu du gérant mène à « Packs »");
  await admin.goto(BASE + "/admin/packs", { waitUntil: "networkidle" });
  verifier(await admin.getByText("Aucun pack pour l'instant.").isVisible(), "jeu de test : aucun pack au départ");
  verifier((await surLAccueil()) === null, "sans pack, l'accueil n'a pas de rangée « Packs tout prêts »");
  await admin.getByLabel("Nom du nouveau pack").fill("x");
  await admin.getByLabel("Nom du nouveau pack").evaluate((i) => i.removeAttribute("minlength"));
  await admin.getByRole("button", { name: "Créer le pack" }).click();
  await admin.getByText("Donne un nom au pack (2 à 60 caractères).").waitFor();
  ok("un nom trop court est refusé, avec la raison");
  await admin.getByLabel("Nom du nouveau pack").fill("Pack arrivée");
  await admin.getByLabel("Description du nouveau pack").fill("L'essentiel pour le premier soir et le petit-déjeuner du lendemain.");
  await admin.getByRole("button", { name: "Créer le pack" }).click();
  await admin.getByText("Pack « Pack arrivée » créé. Ajoute-lui ses articles.").waitFor();
  verifier((await etat()).startsWith("Pas proposé") && (await resume()) === "0 article · 0,00 ₪", "créé, ouvert sur ses articles : pas encore proposé (il lui faut 2 articles)");
  verifier((await chercher("eau")).includes("Pack d'eau 6 × 1,5 L"), "« eau » : le pack d'eau est proposé");
  await ajouter("Pack d'eau 6 × 1,5 L");
  verifier((await etat()).startsWith("Pas proposé") && (await surLAccueil()) === null, "un seul article : toujours pas proposé aux clients");
  verifier((await chercher("oeufs")).includes("Œufs × 12"), "« oeufs » (sans ligature) retrouve « Œufs × 12 »");
  await ajouter("Œufs × 12");
  verifier((await etat()) === "En ligne" && (await resume()) === "2 articles · 47,80 ₪", "deux articles : le pack est en ligne (24,90 + 22,90 = 47,80 ₪)");
  await chercher("lait");
  await ajouter("Lait 3 % 1 L");
  verifier(!(await chercher("lait")).includes("Lait 3 % 1 L"), "un article déjà dans le pack n'est plus proposé à l'ajout");
  verifier((await chercher("bamba")).length === 0 && (await carteDuGerant().getByText(/Aucun article en vente ne répond à « bamba »/).count()) === 1, "un article à options (« Bamba ») ne peut pas entrer dans un pack");
  const ligneDuLait = carteDuGerant().locator('[data-ligne="Lait 3 % 1 L"]');
  await ligneDuLait.getByLabel("Quantité de Lait 3 % 1 L").fill("0");
  await ligneDuLait.getByRole("button", { name: "OK" }).click();
  await admin.getByText("Quantité : un nombre de 1 à 20.").waitFor();
  await carteDuGerant().locator('[data-ligne="Lait 3 % 1 L"]').getByLabel("Quantité de Lait 3 % 1 L").fill("3");
  await carteDuGerant().locator('[data-ligne="Lait 3 % 1 L"]').getByRole("button", { name: "OK" }).click();
  await admin.getByText("Quantité enregistrée.").waitFor();
  verifier((await resume()) === "5 articles · 77,50 ₪", "trois laits : 5 articles, 24,90 + 22,90 + 3 × 9,90 = 77,50 ₪ (une quantité de 0 est refusée)");
  verifier(!(await deborde(admin)), "« Packs » : la page tient dans l'écran d'un téléphone");
  if (OUT) await admin.screenshot({ path: `${OUT}/packs-1-gerant.png`, fullPage: true });

  // 2. Le client : la rangée de l'accueil, le « + », la fiche du pack
  const accueil = await surLAccueil();
  verifier(accueil?.nombre === 1 && accueil.titre === "Packs tout prêts" && accueil.texte.includes("Pack arrivée") && accueil.texte.includes("77,50 ₪") && accueil.texte.includes("5 articles"), "accueil : « Packs tout prêts », le pack, 5 articles, 77,50 ₪");
  verifier(!(await deborde(client)), "accueil : la page tient dans l'écran");
  const carte = client.locator("#packs article[data-pack]").first();
  await carte.scrollIntoViewIfNeeded();
  if (OUT) await client.screenshot({ path: `${OUT}/packs-2-accueil.png` });
  await carte.getByRole("button", { name: "Ajouter Pack arrivée au panier" }).click();
  verifier((await compteurDuPanier()) === 5 && (await carte.getByRole("status").innerText()) === "Pack ajouté au panier", "le « + » met les 5 articles au panier d'un geste, et le dit");
  await carte.getByRole("button", { name: "Voir Pack arrivée" }).click();
  const fiche = client.locator("dialog[open]");
  await fiche.waitFor();
  const lignes = (await fiche.locator("li").allInnerTexts()).map(espaces);
  verifier(lignes.length === 3 && lignes.some((l) => l.startsWith("Lait 3 % 1 L × 3 29,70")) && espaces(await fiche.innerText()).includes("Vous pourrez changer les quantités"), "la fiche du pack : ses trois articles, « × 3 » pour le lait, et « vous pourrez changer les quantités »");
  if (OUT) await client.screenshot({ path: `${OUT}/packs-3-fiche.png` });
  await fiche.getByRole("button", { name: /^Ajouter le pack · 77,50/ }).click();
  await fiche.waitFor({ state: "detached" });
  verifier((await compteurDuPanier()) === 10, "« Ajouter le pack » depuis la fiche : il s'ajoute à ce que le panier contient déjà (10 articles)");

  // 3. Le panier : des lignes ordinaires, que le client change à sa guise ; puis la commande
  await client.goto(BASE + "/panier", { waitUntil: "networkidle" });
  await client.getByText("Pack d'eau").first().waitFor();
  const panier = espaces(await client.locator("main").innerText());
  verifier(panier.includes("Pack d'eau 6 × 1,5 L") && panier.includes("Lait 3 % 1 L") && panier.includes("Œufs × 12") && !/Pack arrivée/.test(panier), "panier : les articles du pack, comme des lignes ordinaires (le nom du pack n'y est pas)");
  await client.getByText("Demain", { exact: true }).click();
  await client.getByText("19:00 – 20:00", { exact: true }).click();
  await client.getByLabel("Ville").selectOption("Netanya");
  await client.getByText("Maison", { exact: true }).click();
  await client.getByLabel("Rue et numéro", { exact: true }).fill("Herzl 12");
  await client.getByLabel("Votre nom").fill("Noa Pack");
  await client.getByLabel("Votre numéro de téléphone (WhatsApp)").fill("+33 6 11 22 33 55");
  await client.getByLabel("Votre adresse e-mail").fill(`pack${Date.now() % 100000}@exemple.test`);
  await client.getByRole("button", { name: /^Commander/ }).click();
  await client.waitForURL(/\/suivi\//);
  // Deux packs : 155,00 ₪ d'articles, + 15 de service et 30 de livraison à Netanya.
  verifier(/200,00/.test(espaces(await client.locator("main").innerText())), "la commande passe au prix habituel : 2 × 77,50 + 15 + 30 = 200,00 ₪, sans remise");
  await admin.goto(BASE + "/admin", { waitUntil: "networkidle" });
  await admin.locator("a.carte", { hasText: "Noa Pack" }).first().click();
  await admin.waitForURL(/\/admin\/commandes\//);
  const commande = espaces(await admin.locator("main").innerText());
  verifier(commande.includes("Pack d'eau 6 × 1,5 L") && commande.includes("Lait 3 % 1 L") && !/Pack arrivée/.test(commande), "la commande du gérant : les articles à acheter, pas le pack");

  // 4. Un article masqué sort du pack tant qu'il le reste ; sous deux articles, le pack n'est plus proposé
  await admin.goto(BASE + "/admin/produits?q=" + encodeURIComponent("Œufs × 12"), { waitUntil: "networkidle" });
  await admin.getByRole("button", { name: "Masquer Œufs × 12" }).click();
  await admin.getByRole("button", { name: "Afficher Œufs × 12" }).waitFor();
  const sansOeufs = await surLAccueil();
  verifier(sansOeufs?.texte.includes("54,60 ₪") && sansOeufs.texte.includes("4 articles"), "les œufs masqués : le pack se propose sans eux (4 articles, 54,60 ₪)");
  await admin.goto(BASE + "/admin/packs", { waitUntil: "networkidle" });
  verifier(/masqué : pas proposé en ce moment/.test(espaces(await carteDuGerant().locator('[data-ligne="Œufs × 12"]').innerText())) && (await resume()) === "4 articles · 54,60 ₪" && (await etat()) === "En ligne", "« Packs » le dit au gérant : la ligne des œufs est marquée « masqué »");
  await carteDuGerant().getByRole("button", { name: "Retirer Lait 3 % 1 L du pack" }).click();
  await admin.getByText("Article retiré du pack.").waitFor();
  verifier((await etat()).startsWith("Pas proposé") && (await surLAccueil()) === null, "le lait retiré : il ne reste qu'un article disponible, le pack n'est plus proposé");
  await admin.goto(BASE + "/admin/produits?q=" + encodeURIComponent("Œufs × 12"), { waitUntil: "networkidle" });
  await admin.getByRole("button", { name: "Afficher Œufs × 12" }).click();
  await admin.getByRole("button", { name: "Masquer Œufs × 12" }).waitFor();
  verifier((await surLAccueil())?.texte.includes("47,80 ₪"), "les œufs remis en ligne : le pack revient tout seul (47,80 ₪)");

  // 5. En hébreu : le titre, et le nom du pack de départ traduit ; un pack masqué ; un pack supprimé
  const he = await surLAccueil("/he");
  verifier(he?.titre === "חבילות מוכנות" && he.texte.includes("חבילת הגעה") && (await client.evaluate(() => document.documentElement.dir)) === "rtl" && !(await deborde(client)), "en hébreu : « חבילות מוכנות », le pack de départ traduit (« חבילת הגעה »), la page tient dans l'écran");
  await admin.goto(BASE + "/admin/packs", { waitUntil: "networkidle" });
  await carteDuGerant().getByLabel("Proposé aux clients").uncheck();
  await carteDuGerant().getByRole("button", { name: "Enregistrer" }).click();
  await admin.getByText("Pack « Pack arrivée » enregistré.").waitFor();
  verifier((await etat()) === "Masqué" && (await surLAccueil()) === null, "décoché « Proposé aux clients » : masqué, il quitte l'accueil");
  await carteDuGerant().locator("summary", { hasText: "Supprimer ce pack" }).click();
  await carteDuGerant().getByRole("button", { name: "Supprimer « Pack arrivée »" }).click();
  await admin.getByText("Pack supprimé. Ses articles restent en vente.").waitFor();
  await client.goto(BASE + "/recherche?q=" + encodeURIComponent("pack d'eau"), { waitUntil: "networkidle" });
  verifier((await admin.getByText("Aucun pack pour l'instant.").count()) === 1 && (await client.getByRole("button", { name: /^Ajouter Pack d'eau/ }).count()) >= 1, "le pack supprimé, ses articles restent en vente");
  const sansConnexion = await navigateur.newContext();
  const refuse = await sansConnexion.request.get(BASE + "/admin/packs", { maxRedirects: 0 });
  verifier(refuse.status() >= 300 && refuse.status() < 400, "sans connexion : pas de page « Packs » (renvoi vers la connexion)");
  await sansConnexion.close();
} finally {
  console.log("Erreurs JS :", erreurs.length ? erreurs : "aucune");
  await navigateur.close();
}
if (erreurs.length) process.exitCode = 1;
