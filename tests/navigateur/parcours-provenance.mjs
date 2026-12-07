// D'où viennent les clients (7 décembre 2026) : un lien et un QR code par partenaire (« ?via=<code> »), ce que
// le navigateur du visiteur en garde, la commande qui le note, et ce que le gérant en lit — la page
// « Partenaires » (arrivées, commandes, montant), la commande, la liste, l'export des ventes.
// Le QR code téléchargé est relu comme par un téléphone. Rien n'est montré au client.
// PASSE UNE COMMANDE et crée des partenaires : jeu de test local seulement, sur un serveur fraîchement démarré.
import { chromium, devices } from "playwright";
import sharp from "sharp";
import jsqr from "jsqr";

const BASE = process.env.BASE_URL || "http://localhost:3100";
const OUT = process.argv[2];
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error("Ce parcours passe une commande et crée des partenaires : base locale seulement.");
const lireLeQr = jsqr.default ?? jsqr;
const erreurs = [];
const ok = (m) => console.log("✓", m);
const verifier = (cond, m) => { if (!cond) throw new Error("ÉCHEC : " + m); ok(m); };
const espaces = (t) => t.replace(/[\s  ]+/g, " ").trim();
const deborde = (p) => p.evaluate(() => innerWidth > screen.width || document.documentElement.scrollWidth > innerWidth + 1);
const TELEPHONE = { ...devices["iPhone 13"], locale: "fr-FR" };
const SITE = "https://www.touristorder.com";

const navigateur = await chromium.launch();
const suivre = (p) => { p.on("pageerror", (e) => erreurs.push(String(e))); return p; };
const gerant = await navigateur.newContext(TELEPHONE);
const admin = suivre(await gerant.newPage());
/** Les chiffres d'un partenaire sur la page du gérant. */
const chiffres = async (code) => {
  await admin.goto(BASE + "/admin/partenaires", { waitUntil: "networkidle" });
  const carte = admin.locator(`[data-partenaire="${code}"]`);
  if ((await carte.count()) === 0) return null;
  const [arrivees, commandes, montant] = await carte.locator("dl dd.text-lg").allInnerTexts();
  return { arrivees: espaces(arrivees), commandes: espaces(commandes), montant: espaces(montant), texte: espaces(await carte.innerText()), supprimable: (await carte.getByRole("button", { name: "Supprimer" }).count()) === 1 };
};
/** Attend que le compteur d'arrivées d'un partenaire ait la valeur attendue (l'arrivée se note en arrière-plan). */
const arriveesDe = async (code, attendu) => {
  for (let i = 0; i < 20; i++) {
    const c = await chiffres(code);
    if (c?.arrivees === String(attendu)) return true;
    await new Promise((fini) => setTimeout(fini, 300));
  }
  return false;
};

try {
  await admin.goto(BASE + "/admin/connexion");
  await admin.getByLabel("Mot de passe").fill(process.env.ADMIN_PASSWORD || "admin123");
  await admin.getByRole("button", { name: "Se connecter" }).click();
  await admin.waitForURL(BASE + "/admin");

  // 1. La page « Partenaires » : créer un lien, le renommer, le supprimer
  verifier((await admin.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Partenaires" }).count()) === 1, "le menu du gérant mène à « Partenaires »");
  await admin.goto(BASE + "/admin/partenaires", { waitUntil: "networkidle" });
  await admin.getByRole("heading", { name: "Partenaires", exact: true }).waitFor();
  verifier(await admin.getByText("Aucun partenaire pour l'instant.").isVisible(), "jeu de test : aucun partenaire au départ");
  const creer = async (nom) => {
    await admin.getByLabel("Nom du partenaire").first().fill(nom);
    await admin.getByRole("button", { name: "Créer le lien" }).click();
    await admin.getByText(`Lien créé pour « ${nom} ».`).waitFor();
  };
  await creer("Elite Home Group");
  const elite = admin.locator('[data-partenaire="elite-home-group"]');
  verifier(espaces(await elite.locator("[data-lien]").innerText()) === `${SITE}/?via=elite-home-group`, "« Elite Home Group » : son lien est l'adresse du vrai site suivie de « ?via=elite-home-group »");
  verifier((await elite.locator("svg[role=img]").count()) === 1 && (await elite.locator("svg[role=img]").evaluate((s) => s.getBoundingClientRect().width)) >= 100, "son QR code est dessiné dans la page");
  await creer("Flyer");
  await creer("Elite Home Group");
  verifier((await admin.locator('[data-partenaire="elite-home-group-2"]').count()) === 1, "un second partenaire du même nom reçoit son propre lien (« elite-home-group-2 »)");
  await admin.locator('[data-partenaire="elite-home-group-2"]').getByRole("button", { name: "Supprimer" }).click();
  await admin.getByText("« Elite Home Group » supprimé.").waitFor();
  verifier((await admin.locator('[data-partenaire="elite-home-group-2"]').count()) === 0, "un partenaire sans commande se supprime");
  const flyer = admin.locator('[data-partenaire="flyer"]');
  await flyer.getByLabel("Nom du partenaire").fill("Flyer A5");
  await flyer.getByRole("button", { name: "Renommer" }).click();
  await admin.getByText("Nom enregistré : « Flyer A5 ». Son lien ne change pas.").waitFor();
  verifier(espaces(await admin.locator('[data-partenaire="flyer"] [data-lien]').innerText()) === `${SITE}/?via=flyer`, "renommé « Flyer A5 » : son lien ne change pas (le QR déjà imprimé reste bon)");
  await admin.getByLabel("Nom du partenaire").first().fill("x");
  await admin.getByLabel("Nom du partenaire").first().evaluate((i) => i.removeAttribute("minlength"));
  await admin.getByRole("button", { name: "Créer le lien" }).click();
  await admin.getByText("Donne un nom au partenaire (2 à 60 caractères).").waitFor();
  ok("un nom trop court est refusé, avec la raison");
  verifier(!(await deborde(admin)), "« Partenaires » : la page tient dans l'écran d'un téléphone");
  if (OUT) await admin.screenshot({ path: `${OUT}/provenance-1-partenaires.png`, fullPage: true });

  // 2. Le QR code à télécharger : relu comme par un téléphone
  const png = await gerant.request.get(BASE + "/admin/partenaires/qr/flyer.png");
  verifier(png.status() === 200 && png.headers()["content-type"] === "image/png" && /attachment; filename="qr-flyer\.png"/.test(png.headers()["content-disposition"] ?? ""), "le QR code se télécharge en PNG, sous le nom « qr-flyer.png »");
  const { data, info } = await sharp(await png.body()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const lu = lireLeQr(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height);
  verifier(lu?.data === `${SITE}/?via=flyer` && info.width === info.height && info.width >= 1000, `relu comme par un téléphone, il mène à « ${lu?.data} » (${info.width} × ${info.height} points)`);
  const svg = await gerant.request.get(BASE + "/admin/partenaires/qr/elite-home-group.svg");
  verifier(svg.status() === 200 && /image\/svg\+xml/.test(svg.headers()["content-type"]) && (await svg.text()).startsWith("<svg"), "et en SVG pour un imprimeur");
  verifier((await gerant.request.get(BASE + "/admin/partenaires/qr/inconnu.png")).status() === 404 && (await gerant.request.get(BASE + "/admin/partenaires/qr/flyer.gif")).status() === 404, "pas de QR pour un code qui n'est à aucun partenaire, ni dans un autre format");
  const sansConnexion = await navigateur.newContext();
  const refuse = await sansConnexion.request.get(BASE + "/admin/partenaires/qr/flyer.png", { maxRedirects: 0 });
  const pageRefusee = await sansConnexion.request.get(BASE + "/admin/partenaires", { maxRedirects: 0 });
  verifier(refuse.status() >= 300 && refuse.status() < 400 && pageRefusee.status() >= 300 && pageRefusee.status() < 400, "sans connexion : ni la page ni le QR code (renvoi vers la connexion)");
  await sansConnexion.close();

  // 3. Un visiteur arrive par le QR du flyer : son navigateur le retient, l'arrivée est comptée une fois
  const visiteur = await navigateur.newContext(TELEPHONE);
  const client = suivre(await visiteur.newPage());
  const garde = () => client.evaluate(() => { try { return JSON.parse(localStorage.getItem("provenance-v1") ?? "null")?.via ?? null; } catch { return "illisible"; } });
  await client.goto(BASE + "/?via=flyer", { waitUntil: "networkidle" });
  verifier((await garde()) === "flyer", "arrivé par « /?via=flyer » : le navigateur retient « flyer »");
  verifier(await arriveesDe("flyer", 1), "une arrivée de plus pour « Flyer A5 »");
  await client.reload({ waitUntil: "networkidle" });
  await client.goto(BASE + "/categorie/boissons?via=flyer", { waitUntil: "networkidle" });
  await client.waitForTimeout(800);
  verifier((await chiffres("flyer")).arrivees === "1", "revenir par le même lien ne compte pas deux fois");
  await client.goto(BASE + "/", { waitUntil: "networkidle" });
  verifier((await garde()) === "flyer", "une page sans lien : le navigateur garde « flyer »");
  verifier(!/flyer|partenaire/i.test(await client.locator("body").innerText()), "rien n'en est dit au visiteur");

  // 4. Il commande : la commande porte « flyer », et lui n'en voit rien
  await client.getByRole("button", { name: "Ajouter Pack d'eau 6 × 1,5 L au panier" }).first().click();
  await client.goto(BASE + "/panier", { waitUntil: "networkidle" });
  await client.getByText("Pack d'eau").first().waitFor();
  verifier((await client.locator('input[name="provenance"]').inputValue()) === "flyer", "le panier envoie « flyer » avec la commande (un champ caché)");
  await client.getByText("Demain", { exact: true }).click();
  await client.getByText("19:00 – 20:00", { exact: true }).click();
  await client.getByLabel("Ville").selectOption("Netanya");
  await client.getByText("Maison", { exact: true }).click();
  await client.getByLabel("Rue et numéro", { exact: true }).fill("Herzl 12");
  await client.getByLabel("Votre nom").fill("Dana Levi");
  await client.getByLabel("Votre numéro de téléphone (WhatsApp)").fill("+33 6 11 22 33 44");
  await client.getByLabel("Votre adresse e-mail").fill(`provenance${Date.now() % 100000}@exemple.test`);
  await client.getByRole("button", { name: /^Commander/ }).click();
  await client.waitForURL(/\/suivi\//);
  const suivi = await client.locator("body").innerText();
  verifier(/69,90/.test(espaces(suivi)) && !/flyer|partenaire|venu par/i.test(suivi), "la commande est passée au prix habituel (69,90 ₪) ; sa page de suivi ne dit rien du flyer");

  // 5. Ce que le gérant en lit
  await admin.goto(BASE + "/admin", { waitUntil: "networkidle" });
  const ligne = admin.locator("a.carte", { hasText: "Dana Levi" }).first();
  verifier(espaces(await ligne.locator("[data-provenance]").innerText()) === "via Flyer A5", "la liste des commandes : « via Flyer A5 »");
  await ligne.click();
  await admin.waitForURL(/\/admin\/commandes\//);
  const venuPar = admin.locator("[data-provenance]");
  verifier(espaces(await venuPar.innerText()) === "Venu par : Flyer A5" && (await venuPar.getByRole("link").getAttribute("href")) === "/admin/partenaires#p-flyer", "la commande : « Venu par : Flyer A5 », avec le lien vers ses chiffres");
  if (OUT) { await venuPar.scrollIntoViewIfNeeded(); await admin.screenshot({ path: `${OUT}/provenance-2-commande.png` }); }
  const bilan = await chiffres("flyer");
  verifier(bilan.arrivees === "1" && bilan.commandes === "1" && bilan.montant.startsWith("69,90") && /dont 1 sur 30 jours/.test(bilan.texte) && /Dernière commande le/.test(bilan.texte), `« Partenaires » : Flyer A5 — 1 arrivée, 1 commande, ${bilan.montant}`);
  verifier(!bilan.supprimable, "un partenaire qui a amené une commande ne se supprime plus");
  const autre = await chiffres("elite-home-group");
  verifier(autre.arrivees === "0" && autre.commandes === "0" && /Aucune commande par ce lien/.test(autre.texte) && autre.supprimable, "Elite Home Group : rien pour l'instant");
  verifier(/0 commande/.test(espaces(await admin.locator("[data-directes]").innerText())), "« Sans lien » : aucune commande arrivée directement");
  if (OUT) await admin.screenshot({ path: `${OUT}/provenance-3-bilan.png`, fullPage: true });
  const exportDesVentes = await (await gerant.request.get(BASE + "/admin/export/ventes?mois=tout")).text();
  const rangs = exportDesVentes.trim().split("\r\n");
  verifier(rangs[0].endsWith('"Venu par"') && rangs.some((r) => r.includes('"Dana Levi"') && r.endsWith('"Flyer A5"')), "l'export des ventes : une dernière colonne « Venu par », avec « Flyer A5 »");

  // 6. Un visiteur dont le téléphone est en anglais, par le lien de l'agence : la langue ne perd pas le lien
  const anglais = await navigateur.newContext({ ...devices["iPhone 13"], locale: "en-US" });
  const en = suivre(await anglais.newPage());
  await en.goto(BASE + "/?via=elite-home-group", { waitUntil: "networkidle" });
  verifier(new URL(en.url()).pathname === "/en" && new URL(en.url()).searchParams.get("via") === "elite-home-group", "téléphone en anglais : renvoyé vers « /en » avec son lien");
  verifier(await arriveesDe("elite-home-group", 1), "son arrivée est comptée pour l'agence");
  await anglais.close();

  // 7. Ce qui ne compte pas : un code inconnu, un code mal formé, et les essais du gérant connecté
  const curieux = await navigateur.newContext(TELEPHONE);
  const c2 = suivre(await curieux.newPage());
  await c2.goto(BASE + "/?via=%3Cscript%3Ealert(1)%3C/script%3E", { waitUntil: "networkidle" });
  verifier((await c2.evaluate(() => localStorage.getItem("provenance-v1"))) === null, "un code mal formé : rien n'est retenu");
  await c2.goto(BASE + "/?via=inconnu", { waitUntil: "networkidle" });
  await c2.waitForTimeout(800);
  await curieux.close();
  await admin.goto(BASE + "/?via=elite-home-group", { waitUntil: "networkidle" });
  await admin.waitForTimeout(800);
  const apres = [await chiffres("flyer"), await chiffres("elite-home-group"), await chiffres("inconnu")];
  verifier(apres[0].arrivees === "1" && apres[1].arrivees === "1" && apres[2] === null, "un code inconnu ne crée rien, et les essais du gérant connecté ne comptent pas");

  // 8. La page de confidentialité le dit
  await client.goto(BASE + "/confidentialite", { waitUntil: "networkidle" });
  verifier(/QR code d'un de nos partenaires/.test(await client.locator("main").innerText()) && /pendant 30 jours/.test(await client.locator("main").innerText()), "confidentialité : le lien d'un partenaire, gardé 30 jours, noté sur la commande");
  await client.goto(BASE + "/he/confidentialite", { waitUntil: "networkidle" });
  verifier(/QR/.test(await client.locator("main").innerText()) && !(await deborde(client)), "et en hébreu, la page tient dans l'écran");
} finally {
  console.log("Erreurs JS :", erreurs.length ? erreurs : "aucune");
  await navigateur.close();
}
if (erreurs.length) process.exitCode = 1;
