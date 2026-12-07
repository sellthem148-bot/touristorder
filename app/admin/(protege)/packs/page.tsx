/* eslint-disable @next/next/no-img-element -- vignettes d'articles : photos du stockage, déjà réduites */
import Link from "next/link";
import { exigerAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { formatPrix } from "@/lib/argent";
import { rechercher } from "@/lib/catalogue";
import { lireGroupes } from "@/lib/options";
import { photoRepere } from "@/lib/reperes-wolt";
import { ARTICLES_MAX_PAR_PACK, ARTICLES_MIN_POUR_PROPOSER, DESCRIPTION_DE_PACK_MAX, ligneEnSommeil, NOM_DE_PACK_MAX, QUANTITE_MAX_DANS_UN_PACK } from "@/lib/packs";
import { Messages } from "@/components/admin/Messages";
import { PhotoWolt } from "@/components/admin/PhotoWolt";
import { ajouterAuPack, changerLigneDuPack, creerPack, enregistrerPack, retirerDuPack, supprimerPack } from "../actions";

export const metadata = { title: "Packs" };

const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const articles = (n: number) => `${n} article${n > 1 ? "s" : ""}`;

/** La petite image d'un article dans ton espace : sa photo sur le site, sinon celle de Wolt, sinon rien. */
function Vignette({ nom, photoUrl, photoWolt }: { nom: string; photoUrl: string; photoWolt: string | null }) {
  if (photoUrl) return <img src={photoUrl} alt="" loading="lazy" className="h-[60px] w-20 shrink-0 rounded-xl border border-slate-200 bg-white object-contain" />;
  if (photoWolt) return <PhotoWolt photo={photoWolt} nom={nom} taille="liste" />;
  return <span aria-hidden="true" className="h-[60px] w-20 shrink-0 rounded-xl border border-dashed border-slate-200 bg-slate-50" />;
}

export default async function PagePacks({ searchParams }: PageProps<"/admin/packs">) {
  await exigerAdmin();
  const params = await searchParams;
  const choisi = un(params.pack).slice(0, 40);
  const q = un(params.q).trim().slice(0, 60);
  const packs = await prisma.pack.findMany({
    orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
    select: {
      id: true, nom: true, description: true, ordre: true, actif: true,
      lignes: {
        orderBy: [{ ordre: "asc" }, { id: "asc" }],
        select: {
          id: true, quantite: true,
          produit: { select: { id: true, nom: true, prix: true, actif: true, epuise: true, options: true, photoUrl: true, nomWolt: true, categorie: { select: { active: true } } } },
        },
      },
    },
  });
  const ouvert = packs.find((p) => p.id === choisi) ?? (packs.length === 1 ? packs[0] : undefined);
  // Les articles en vente qui répondent à la recherche, moins ceux que le pack ouvert contient déjà.
  const dejaLa = new Set(ouvert?.lignes.map((l) => l.produit.id));
  const trouves = ouvert && q.length >= 2 ? (await rechercher(q, "fr", 30)).filter((p) => !dejaLa.has(p.id) && p.options.length === 0).slice(0, 12) : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">Packs</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Des sélections toutes prêtes (« Pack arrivée », « Pack apéro »…) que le client met au panier d&apos;un geste, depuis l&apos;accueil.
          C&apos;est toi qui choisis ce qu&apos;il y a dedans. Un pack n&apos;a pas de prix à lui : c&apos;est la somme de ses articles, à leur prix du moment, sans remise.
        </p>
      </div>
      <Messages params={params} />

      <section className="carte p-4">
        <h2 className="mb-3 font-bold">Nouveau pack</h2>
        <form action={creerPack} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input name="nom" placeholder="Nom du pack (ex. Pack plage)" aria-label="Nom du nouveau pack" required minLength={2} maxLength={NOM_DE_PACK_MAX} className="champ py-2 sm:w-64" />
          <input name="description" placeholder="Une phrase pour le client (facultatif)" aria-label="Description du nouveau pack" maxLength={DESCRIPTION_DE_PACK_MAX} className="champ min-w-0 py-2 sm:flex-1" />
          <button type="submit" className="bouton py-2">Créer le pack</button>
        </form>
      </section>

      {packs.length === 0 ? (
        <p className="carte p-4 text-sm text-slate-600">Aucun pack pour l&apos;instant.</p>
      ) : (
        <ul className="space-y-3">
          {packs.map((pack) => {
            const lignes = pack.lignes.map((l) => ({
              ...l,
              sommeil: ligneEnSommeil({ actif: l.produit.actif, prix: l.produit.prix, epuise: l.produit.epuise, aDesOptions: lireGroupes(l.produit.options).length > 0, categorieActive: l.produit.categorie.active }),
            }));
            const proposees = lignes.filter((l) => !l.sommeil);
            const total = proposees.reduce((s, l) => s + l.produit.prix * l.quantite, 0);
            const nombre = proposees.reduce((s, l) => s + l.quantite, 0);
            const enLigne = pack.actif && proposees.length >= ARTICLES_MIN_POUR_PROPOSER;
            const estOuvert = pack.id === ouvert?.id;
            return (
              <li key={pack.id} id={`pack-${pack.id}`} data-pack={pack.nom} className="carte scroll-mt-32 overflow-hidden">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 p-4">
                  <h2 className="font-bold">{pack.nom}</h2>
                  <span data-etat className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${enLigne ? "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200" : pack.actif ? "bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-300" : "bg-slate-100 text-slate-600"}`}>
                    {enLigne ? "En ligne" : pack.actif ? `Pas proposé : il lui faut ${ARTICLES_MIN_POUR_PROPOSER} articles disponibles` : "Masqué"}
                  </span>
                  <span data-resume className="text-sm text-slate-600">{articles(nombre)} · {formatPrix(total)}</span>
                  <Link href={estOuvert ? "/admin/packs" : `/admin/packs?pack=${pack.id}#pack-${pack.id}`} className="ml-auto text-sm font-semibold text-marque hover:underline">
                    {estOuvert ? "Refermer" : "Modifier"}
                  </Link>
                </div>

                {estOuvert && (
                  <div className="space-y-5 border-t border-slate-100 p-4">
                    <form action={enregistrerPack} className="space-y-2">
                      <input type="hidden" name="id" value={pack.id} />
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <div className="sm:w-64">
                          <label htmlFor={`nom-${pack.id}`} className="etiquette">Nom</label>
                          <input id={`nom-${pack.id}`} name="nom" defaultValue={pack.nom} required minLength={2} maxLength={NOM_DE_PACK_MAX} className="champ py-2" />
                        </div>
                        <div className="min-w-0 sm:flex-1">
                          <label htmlFor={`description-${pack.id}`} className="etiquette">Une phrase pour le client (facultatif)</label>
                          <input id={`description-${pack.id}`} name="description" defaultValue={pack.description} maxLength={DESCRIPTION_DE_PACK_MAX} className="champ py-2" />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                        <div className="w-24">
                          <label htmlFor={`ordre-${pack.id}`} className="etiquette">Rang</label>
                          <input id={`ordre-${pack.id}`} name="ordre" defaultValue={pack.ordre} inputMode="numeric" className="champ py-2" />
                        </div>
                        <label className="flex items-center gap-1.5 pb-2.5 text-sm">
                          <input type="checkbox" name="actif" defaultChecked={pack.actif} /> Proposé aux clients
                        </label>
                        <button type="submit" className="bouton-secondaire py-2 text-sm">Enregistrer</button>
                      </div>
                      <p className="text-xs text-slate-500">Rang : les plus petits passent d&apos;abord sur l&apos;accueil. Un nom que tu écris toi-même s&apos;affiche tel quel dans toutes les langues.</p>
                    </form>

                    <section aria-label={`Articles de ${pack.nom}`} className="space-y-2">
                      <h3 className="text-sm font-bold">Ce qu&apos;il y a dedans</h3>
                      {lignes.length === 0 ? (
                        <p className="text-sm text-slate-600">Encore aucun article : cherche-les juste en dessous.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                          {lignes.map((l) => (
                            <li key={l.id} data-ligne={l.produit.nom} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-2.5">
                              <Vignette nom={l.produit.nom} photoUrl={l.produit.photoUrl} photoWolt={photoRepere(l.produit.nom, l.produit.nomWolt)} />
                              <div className="min-w-0 flex-1 basis-40">
                                <p className="text-sm font-semibold leading-snug">{l.produit.nom}</p>
                                <p className="text-xs text-slate-500">
                                  {formatPrix(l.produit.prix)} l&apos;unité
                                  {l.sommeil && <span className="ms-2 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900 ring-1 ring-inset ring-amber-300">{l.sommeil} : pas proposé en ce moment</span>}
                                </p>
                              </div>
                              <form action={changerLigneDuPack} className="flex items-center gap-1.5">
                                <input type="hidden" name="pack" value={pack.id} />
                                <input type="hidden" name="ligne" value={l.id} />
                                <label htmlFor={`quantite-${l.id}`} className="sr-only">Quantité de {l.produit.nom}</label>
                                <input id={`quantite-${l.id}`} name="quantite" defaultValue={l.quantite} inputMode="numeric" className="champ w-16 px-2 py-1.5 text-center" />
                                <button type="submit" className="bouton-secondaire px-3 py-1.5 text-sm">OK</button>
                              </form>
                              <form action={retirerDuPack}>
                                <input type="hidden" name="pack" value={pack.id} />
                                <input type="hidden" name="ligne" value={l.id} />
                                <button type="submit" className="text-sm text-red-700 hover:underline" aria-label={`Retirer ${l.produit.nom} du pack`}>Retirer</button>
                              </form>
                            </li>
                          ))}
                        </ul>
                      )}
                      <p className="text-xs text-slate-500">
                        Quantité : de 1 à {QUANTITE_MAX_DANS_UN_PACK}. {ARTICLES_MAX_PAR_PACK} articles différents au plus. Un article masqué, épuisé ou sans prix reste dans le pack, mais n&apos;est pas proposé tant qu&apos;il le reste.
                      </p>
                    </section>

                    <section aria-label={`Ajouter un article à ${pack.nom}`} className="space-y-2">
                      <h3 className="text-sm font-bold">Ajouter un article</h3>
                      <form method="get" action="/admin/packs" className="flex gap-2">
                        <input type="hidden" name="pack" value={pack.id} />
                        <input name="q" defaultValue={q} placeholder="Chercher parmi les articles en vente (lait, eau, pain…)" aria-label="Chercher un article à ajouter" className="champ min-w-0 flex-1 py-2" />
                        <button type="submit" className="bouton-secondaire py-2 text-sm">Chercher</button>
                      </form>
                      {q.length >= 2 && (
                        trouves.length === 0 ? (
                          <p className="text-sm text-slate-600">Aucun article en vente ne répond à « {q} » (ou ils sont déjà dans le pack).</p>
                        ) : (
                          <ul data-resultats className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                            {trouves.map((p) => (
                              <li key={p.id} className="flex items-center gap-3 p-2.5">
                                <Vignette nom={p.nom} photoUrl={p.photoUrl} photoWolt={p.repere?.photo ?? null} />
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold leading-snug">{p.nom}</p>
                                  <p className="text-xs text-slate-500">{formatPrix(p.prix)}</p>
                                </div>
                                <form action={ajouterAuPack}>
                                  <input type="hidden" name="pack" value={pack.id} />
                                  <input type="hidden" name="produit" value={p.id} />
                                  <input type="hidden" name="q" value={q} />
                                  <button type="submit" className="bouton px-3 py-1.5 text-sm" aria-label={`Ajouter ${p.nom} au pack`}>Ajouter</button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        )
                      )}
                    </section>

                    <details className="text-sm">
                      <summary className="cursor-pointer text-slate-500">Supprimer ce pack</summary>
                      <form action={supprimerPack} className="mt-2 flex flex-wrap items-center gap-3">
                        <input type="hidden" name="id" value={pack.id} />
                        <span className="text-slate-600">Le pack disparaît de l&apos;accueil. Ses articles restent en vente.</span>
                        <button type="submit" className="rounded-xl border border-red-300 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50">Supprimer « {pack.nom} »</button>
                      </form>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-1 text-xs text-slate-500">
        <p>Un pack est un raccourci : ses articles arrivent dans le panier du client comme s&apos;il les avait ajoutés un par un, et il peut ensuite changer les quantités ou en retirer. Dans la commande, tu vois les articles, pas le pack.</p>
        <p>Un pack est proposé sur l&apos;accueil tant qu&apos;il est coché « Proposé aux clients » et qu&apos;il lui reste au moins {ARTICLES_MIN_POUR_PROPOSER} articles disponibles. Son montant suit les prix de ses articles.</p>
      </div>
    </div>
  );
}
