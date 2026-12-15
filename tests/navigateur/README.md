# Parcours dans un vrai navigateur (Playwright)

Ils pilotent le site comme un client et comme le gérant, sur téléphone, et
vérifient les montants de bout en bout. Ils MODIFIENT les données : à lancer
sur une base locale fraîche, jamais sur la production.

```bash
# base locale neuve + prix d'exemple
psql "$DATABASE_URL" -c 'TRUNCATE "LigneCommande","Commande","Client","Produit","Categorie","PlageTarifaire","Ville","Reglages" CASCADE;'
npm run seed:demo           # le jeu de test : la base du catalogue + 18 prix inventés, SANS les articles réels de Wolt
psql "$DATABASE_URL" -c "UPDATE \"Reglages\" SET whatsapp='+972 50 123 4567';"
npm run dev -- -p 3100

# dans un autre terminal (Playwright installé : npm i -D playwright && npx playwright install chromium)
mkdir -p /tmp/captures
node tests/navigateur/parcours-client-et-admin.mjs /tmp/captures
node tests/navigateur/parcours-prix-et-tarifs.mjs /tmp/captures
node tests/navigateur/parcours-villes.mjs /tmp/captures
node tests/navigateur/parcours-soir.mjs /tmp/captures
node tests/navigateur/parcours-journee.mjs /tmp/captures   # après les trois premiers : ses commandes s'ajoutent aux statistiques du jour
node tests/navigateur/parcours-espace-client.mjs /tmp/captures   # depuis la racine du projet : lit les e-mails dans .courriels/ (EMAIL_GERANT="gerant@exemple.test" dans .env)
node tests/navigateur/parcours-paiement.mjs /tmp/captures   # demande hors catalogue, paiement, complément, remboursement, reçu, exports, pages d'information
node tests/navigateur/parcours-logement.mjs /tmp/captures   # appartement, maison, hôtel (« nous ne montons pas dans les chambres ») ; la référence de commande à la place du numéro ; le bouton « Payer avec Bit »
node tests/navigateur/parcours-telegram.mjs /tmp/captures   # l'alerte Telegram contre un faux Telegram local : relancer le site avec TELEGRAM_API=http://127.0.0.1:3199 npm run dev -- -p 3100
node tests/navigateur/parcours-langues.mjs /tmp/captures   # les cinq langues, chacune à son adresse (/he/…) : ce que lit un moteur de recherche, les redirections selon le navigateur, la carte d'aperçu, chaque page, une commande en hébreu refusée sans étage ni téléphone, e-mail et message WhatsApp dans la langue du client, langue de l'espace client (lit .courriels/, comme le parcours de l'espace client)
BASE_URL=http://localhost:3101 node tests/navigateur/langues-en-production.mjs   # à lancer sur « npm run build && npx next start -p 3101 » : les liens y sont préchargés comme sur le vrai site (pas en développement) — commande en hébreu, changement de langue en pleine saisie, retour au français qui tient
node tests/navigateur/largeur.mjs /tmp/captures     # aucune page plus large qu'un téléphone de 320 px
node tests/navigateur/repere-wolt.mjs /tmp/captures   # le repère Wolt du gérant : nom en hébreu à copier et lien « Images » dans Ma journée, la commande et Prix rapides
node tests/navigateur/parcours-rayons.mjs /tmp/captures   # le catalogue « comme sur Wolt » : sous-rayons, tuiles, colonne des rayons. Sur le catalogue ENTIER : base vide, puis « npx tsx tests/outils/base-complete.ts » (ne modifie rien)
node tests/navigateur/photos-wolt.mjs /tmp/captures   # les photos de Wolt dans l'espace du gérant : liste « Produits », fiche d'un article, « Photos rapides » — en grand, étiquetées « Wolt », jamais côté client ni sans connexion. Sur le catalogue ENTIER (ne modifie rien)
node tests/navigateur/photos-coller.mjs /tmp/captures   # « Photos rapides » : coller sur un article l'image qu'on vient de copier (bouton « Coller », Ctrl + V, image glissée), vignette refusée, même image signalée, la photo visible côté client. MODIFIE la base (images d'essai sur cinq articles) : base locale seulement
node tests/navigateur/recherche-vivante.mjs /tmp/captures   # la recherche de l'en-tête : les articles s'affichent pendant qu'on tape (sans valider), le champ garde le curseur, « retour » ramène d'où l'on vient, « coca zero » / « oeufs » / « cafe » trouvent ; téléphone, hébreu, sans JavaScript. Sur le catalogue ENTIER, comme parcours-rayons (ne modifie rien)
node tests/navigateur/mouvement.mjs /tmp/captures   # le mouvement côté client : rien ne reste invisible, rien n'élargit la page, la rangée collée reste collée ; sans JavaScript et avec « moins d'animations ». Sur le catalogue ENTIER, comme parcours-rayons (ne modifie rien)
node tests/navigateur/mouvement-commande.mjs /tmp/captures   # le mouvement sur le panier et la page de suivi (ligne qui se replie, champ refusé qui se secoue, coche, barre d'avancement, halo). PASSE UNE COMMANDE : jeu de test local, serveur fraîchement démarré (le site limite le nombre de commandes par visiteur)
node tests/navigateur/contrastes.mjs /tmp/captures   # les contrastes côté client : chaque texte face au fond qu'il a réellement derrière lui (refusé sous 3) — indispensable depuis que le fond de la boutique est sombre (lib/fond.ts) : un texte resté foncé y devient invisible sans que rien ne casse. Téléphone, hébreu, ordinateur ; ne modifie rien. Une page du jeu de test en plus : SEULES=1 node tests/navigateur/contrastes.mjs /suivi/<jeton>
node tests/navigateur/parcours-zones.mjs /tmp/captures   # les zones définies par les adresses : la grille du gérant, les repères d'une zone, l'avis au panier quand l'adresse désigne une autre zone (français et hébreu), la commande signalée « Zone à vérifier », la zone changée par le gérant et le total recalculé. PASSE UNE COMMANDE et modifie les villes : jeu de test local, serveur fraîchement démarré
node tests/navigateur/parcours-provenance.mjs /tmp/captures   # d'où viennent les clients : la page « Partenaires » (créer un lien, le renommer, le supprimer), le QR code téléchargé puis RELU comme par un téléphone, un visiteur arrivé par « ?via=flyer » (retenu par son navigateur, compté une fois), sa commande qui porte la provenance sans qu'il en voie rien, ce que le gérant en lit (liste, commande, bilan, export), un téléphone en anglais, un code inconnu ou mal formé, les essais du gérant connecté. PASSE UNE COMMANDE et crée des partenaires : jeu de test local, serveur fraîchement démarré
node tests/navigateur/parcours-packs.mjs /tmp/captures   # les packs tout prêts : le gérant compose un pack (page « Packs » : nom, articles cherchés parmi ceux en vente, quantités, un article à options refusé), le client le voit sur l'accueil, le met au panier d'un geste (le « + », ou la fiche du pack), commande au prix habituel — la commande ne garde que les articles ; un article masqué sort du pack tant qu'il le reste, sous deux articles le pack n'est plus proposé ; en hébreu ; pack masqué puis supprimé. PASSE UNE COMMANDE, crée un pack et masque un article : jeu de test local, serveur fraîchement démarré
NEXT_PUBLIC_GOOGLE_MAPS_KEY=cle-d-essai npm run dev -- -p 3100   # puis : node tests/navigateur/parcours-adresse-google.mjs /tmp/captures   # l'adresse vérifiée par Google, avec un FAUX Google qui répond comme le vrai (le script de Maps est intercepté : rien ne part chez Google) : propositions, clavier, zone posée toute seule, quartier reconnu par la rue (un repère du gérant), ville hors zones, hôtel, commande signalée au gérant, Waze, hébreu et russe, Google injoignable ou clé refusée. Sur un serveur lancé SANS la variable : SANS_CLE=1 node … prouve qu'aucune demande ne part vers Google
NEXT_PUBLIC_GOOGLE_MAPS_KEY="<la clé de lib/google-maps.ts>" npx next start -p 3101   # puis : node tests/navigateur/adresse-google-reelle.mjs   # le même champ devant le VRAI Google (le navigateur croit être sur le site, les pages viennent du serveur local) : cinq langues, zone posée, avis « hors zones », logo de Google — quelques dizaines de demandes comptées dans le quota du gérant, aucune commande
node tests/navigateur/menu-gerant.mjs               # le menu du gérant : aucun lien hors de l'écran, de l'ordinateur au petit téléphone (ne modifie rien)
```

Variables : `BASE_URL` (défaut http://localhost:3100), `ADMIN_PASSWORD` (défaut admin123).
Base fraîche : `repere-wolt`, `parcours-zones` et `parcours-provenance` se lancent chacun sur un jeu de test remis à neuf — après `parcours-villes` (qui change les prix des villes) et les parcours qui commandent au nom de « Dana Levi », ils échouent sans que le site y soit pour rien. Un parcours interrompu en plein milieu peut aussi laisser un réglage coché (« frais regroupés ») : remettre la base à neuf avant de conclure à une panne.
Les parcours qui choisissent « Demain » (client et admin, prix et tarifs) ne se lancent ni un jeudi ni un vendredi : il choisit
« Demain » comme jour de semaine ordinaire et un « Vendredi » plus loin pour le week-end.
