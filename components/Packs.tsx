"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import type { ProduitPublic } from "@/lib/catalogue";
import type { PackPublic } from "@/lib/packs-lecture";
import { formatPrix } from "@/lib/argent";
import { compter, remplir } from "@/lib/langues";
import { rangDansLaCascade } from "@/lib/cascade";
import { envolVersLePanier } from "@/lib/envol";
import { couleurDuRayon } from "@/lib/couleurs-rayons";
import { usePanier } from "./panier/PanierProvider";
import { useTraduction } from "./LangueProvider";
import { RangeeQuiDefile } from "./Rangee";
import { Photo } from "./Photo";
import { Prix } from "./Prix";
import { IconeRayon } from "./IconeRayon";
import { ApercuEnVignette } from "./admin/ApercuGerant";

// Les packs tout prêts (lib/packs.ts) : une sélection d'articles que le client met au panier d'un geste.
// Ses articles arrivent au panier comme des lignes ordinaires, à leur prix du moment : il y change ensuite les
// quantités ou retire ce qu'il veut. Même forme que les cartes d'articles : l'image en haut, le « + » encre dans
// son coin haut gauche (dans toutes les langues), puis le prix, le nom, et ce qu'il y a dedans.

/** L'image d'un article d'un pack : sa photo ; celle que le serveur donne à qui a le droit de la voir (lib/vue-gerant.ts) ; sinon l'icône de son rayon. */
function Vignette({ produit }: { produit: ProduitPublic }) {
  if (produit.photoUrl) return <Photo src={produit.photoUrl} className="h-full w-full bg-white object-contain p-1" />;
  if (produit.repere) return <ApercuEnVignette repere={produit.repere} />;
  return (
    <span data-vignette-vide aria-hidden="true" className={`flex h-full w-full items-center justify-center ${couleurDuRayon(produit.categorie.slug).zone}`}>
      <IconeRayon slug={produit.categorie.slug} className="h-6 w-6" />
    </span>
  );
}

/** Met tous les articles du pack au panier : des lignes ordinaires, qui s'ajoutent à ce qu'il contient déjà. */
function useAjoutDuPack(pack: PackPublic) {
  const panier = usePanier();
  return () => {
    for (const { produit, quantite } of pack.lignes) {
      panier.ajouter({ produitId: produit.id, nom: produit.nom, optionsLibelle: "", prix: produit.prix, photoUrl: produit.photoUrl, emoji: produit.categorie.emoji }, quantite);
    }
  };
}

/** La fiche d'un pack : ce qu'il y a dedans, article par article, et son montant du moment. */
function FichePack({ pack, fermer }: { pack: PackPublic; fermer: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { langue, t } = useTraduction();
  const ajouterLePack = useAjoutDuPack(pack);
  const [seFerme, setSeFerme] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // Comme la fiche d'un article : elle redescend avant de se fermer (`dialog.fiche[data-se-ferme]`).
  function fermerEnDouceur(ensuite?: () => void) {
    const d = ref.current;
    if (!d || seFerme) return;
    const finir = () => {
      if (d.open) d.close();
      ensuite?.();
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return finir();
    setSeFerme(true);
    window.setTimeout(finir, 180);
  }

  function ajouter() {
    const depart = ref.current?.querySelector("h2")?.getBoundingClientRect();
    ajouterLePack();
    fermerEnDouceur(() => envolVersLePanier(depart));
  }

  return (
    <dialog
      ref={ref}
      onClose={fermer}
      onCancel={(e) => {
        e.preventDefault();
        fermerEnDouceur();
      }}
      onClick={(e) => {
        if (e.target === ref.current) fermerEnDouceur();
      }}
      data-se-ferme={seFerme ? "" : undefined}
      aria-labelledby={`pack-${pack.id}`}
      className="fiche mx-0 mb-0 mt-auto max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-3xl bg-white p-0 text-encre sm:m-auto sm:max-w-lg sm:rounded-3xl"
    >
      <div className="sticky top-0 z-10 h-0">
        <button
          type="button"
          onClick={() => fermerEnDouceur()}
          className="absolute end-3 top-3 flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition duration-150 hover:bg-slate-50 active:scale-90"
          aria-label={t.commun.fermer}
          autoFocus
        >
          <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5 p-5">
        <div className="apparait space-y-1.5 pe-10" style={rangDansLaCascade(1)}>
          <p className="inline-flex items-center rounded-full bg-soleil/25 px-2.5 py-1 text-xs font-semibold text-amber-900">{t.packs.titre}</p>
          <h2 id={`pack-${pack.id}`} className="text-xl font-bold leading-tight"><bdi>{pack.nom}</bdi></h2>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <Prix prix={pack.total} prixBarre={null} grand etiquette langue={langue} />
            <span className="text-sm text-slate-500">{compter(langue, pack.articles, t.commun.articles)}</span>
          </div>
          {pack.description && <p className="pt-1 text-slate-600"><bdi>{pack.description}</bdi></p>}
        </div>

        <section aria-labelledby={`contenu-${pack.id}`} className="apparait space-y-2" style={rangDansLaCascade(2)}>
          <h3 id={`contenu-${pack.id}`} className="text-sm font-semibold">{t.packs.contenu}</h3>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {pack.lignes.map(({ produit, quantite }) => (
              <li key={produit.id} className="flex items-center gap-3 p-2.5">
                <span className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-white"><Vignette produit={produit} /></span>
                <span className="min-w-0 flex-1 text-sm font-medium leading-snug"><bdi>{produit.nom}</bdi></span>
                {/* « × 6 » se lit de gauche à droite dans toutes les langues. */}
                <span dir="ltr" className="shrink-0 text-sm tabular-nums text-slate-500">× {quantite}</span>
                <span className="w-[4.5rem] shrink-0 text-end text-sm font-semibold tabular-nums">{formatPrix(produit.prix * quantite, langue)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">{t.packs.libre}</p>
        </section>

        <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-slate-200 bg-white p-4">
          <button type="button" onClick={ajouter} className="bouton w-full py-3.5">{remplir(t.packs.ajouter, { prix: formatPrix(pack.total, langue) })}</button>
        </div>
      </div>
    </dialog>
  );
}

/** Un pack, présenté comme une carte d'article : quatre de ses articles en image, le « + » qui met tout au panier, son montant, son nom. */
function CartePack({ pack, rang }: { pack: PackPublic; rang: number }) {
  const [ouvert, setOuvert] = useState(false);
  const [ajoute, setAjoute] = useState(false);
  const { langue, t } = useTraduction();
  const ajouterLePack = useAjoutDuPack(pack);
  const images = pack.lignes.slice(0, 4);

  return (
    <article
      data-pack={pack.id}
      className="group/tuile apparait relative flex h-full flex-col overflow-hidden rounded-xl bg-white shadow-(--shadow-tuile) transition duration-200 hover:-translate-y-0.5 hover:shadow-(--shadow-tuile-survol) active:scale-[0.985]"
      style={rangDansLaCascade(rang)}
    >
      <div className="relative">
        {/* Quatre de ses articles : on voit d'un coup d'œil ce qu'il y a dedans. */}
        <div className="grid aspect-[4/3] grid-cols-2 grid-rows-2 gap-px bg-slate-100">
          {images.map(({ produit }) => (
            <div key={produit.id} className="min-h-0 overflow-hidden bg-white"><Vignette produit={produit} /></div>
          ))}
          {Array.from({ length: 4 - images.length }, (_, i) => <div key={i} className="bg-white" />)}
        </div>
        {/* Le « + » en haut à gauche, quelle que soit la langue — comme sur les cartes d'articles. */}
        <div className="absolute left-0 top-0 z-10">
          <button
            type="button"
            onClick={(e) => {
              ajouterLePack();
              envolVersLePanier(e.currentTarget.getBoundingClientRect());
              setAjoute(true);
              window.setTimeout(() => setAjoute(false), 1800);
            }}
            className="flex h-9 min-w-9 items-center justify-center rounded-br-xl bg-action px-2 text-sur-action transition duration-150 hover:bg-action-fonce active:scale-90"
            aria-label={remplir(t.produit.ajouterAuPanier, { nom: pack.nom })}
          >
            {ajoute ? <Check key="fait" className="saute h-4 w-4" strokeWidth={2.4} aria-hidden="true" /> : <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden="true" />}
          </button>
        </div>
        <p className="pointer-events-none absolute bottom-1.5 right-1.5">
          <span className="inline-block rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-slate-700 shadow-sm">{compter(langue, pack.articles, t.commun.articles)}</span>
        </p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col px-3 pb-3 pt-2.5">
        <Prix prix={pack.total} prixBarre={null} etiquette langue={langue} />
        <h3 className="mt-1 text-sm font-semibold leading-snug text-encre">
          {/* Le bouton s'étend à toute la carte (after:inset-0) : elle ouvre la fiche du pack. */}
          <button type="button" onClick={() => setOuvert(true)} className="line-clamp-2 text-start after:absolute after:inset-0 after:rounded-xl" aria-label={remplir(t.produit.voir, { nom: pack.nom })}>
            <bdi>{pack.nom}</bdi>
          </button>
        </h3>
        <p className="mt-auto line-clamp-2 pt-2 text-xs text-slate-500"><bdi>{pack.description || pack.lignes.map((l) => l.produit.nom).join(", ")}</bdi></p>
      </div>
      {/* Annoncé aux lecteurs d'écran ; l'œil, lui, voit la coche et le compteur du panier. */}
      <span role="status" className="sr-only">{ajoute ? t.packs.ajoute : ""}</span>
      {ouvert && <FichePack pack={pack} fermer={() => setOuvert(false)} />}
    </article>
  );
}

/** La rangée des packs de l'accueil : elle défile de côté, comme les rangées d'articles. */
export function RailPacks({ packs }: { packs: PackPublic[] }) {
  return (
    <RangeeQuiDefile>
      {packs.map((pack, i) => (
        // Plus larges que des cartes d'articles : sur grand écran, trois tombent juste à côté de la colonne des rayons.
        <div key={pack.id} className="w-[13.5rem] shrink-0 snap-start sm:w-64 lg:w-[calc((100%_-_2.5rem)/3)]">
          <CartePack pack={pack} rang={i} />
        </div>
      ))}
    </RangeeQuiDefile>
  );
}
