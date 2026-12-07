import { exigerAdmin } from "@/lib/admin";
import { formatPrix } from "@/lib/argent";
import { formatDateHeure } from "@/lib/dates";
import { ADRESSE_DU_SITE } from "@/lib/marque";
import { JOURS_DE_PROVENANCE, lienDuPartenaire } from "@/lib/provenance";
import { lireLeBilanDesProvenances } from "@/lib/provenance-lecture";
import { Messages } from "@/components/admin/Messages";
import { BoutonCopier } from "@/components/admin/BoutonCopier";
import { QrCode } from "@/components/admin/QrCode";
import { ajouterPartenaire, renommerPartenaire, supprimerPartenaire } from "../actions";

export const metadata = { title: "Partenaires" };

function Chiffre({ titre, valeur, detail }: { titre: string; valeur: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <dt className="text-xs font-semibold text-slate-500">{titre}</dt>
      <dd className="whitespace-nowrap text-lg font-extrabold tabular-nums">{valeur}</dd>
      {detail && <dd className="text-xs text-slate-500">{detail}</dd>}
    </div>
  );
}

const commandes = (n: number) => `${n} commande${n > 1 ? "s" : ""}`;

export default async function PagePartenaires({ searchParams }: PageProps<"/admin/partenaires">) {
  await exigerAdmin();
  const params = await searchParams;
  const { partenaires, lignes, directes } = await lireLeBilanDesProvenances();
  const idDe = new Map(partenaires.map((p) => [p.code, p.id]));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold">Partenaires</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          D&apos;où viennent tes clients. Chaque partenaire (une agence de location, ton flyer, une affiche) a son lien et son QR code.
          Quand un client arrive par ce lien, sa commande le note : tu vois ici qui t&apos;amène des visiteurs et des commandes.
        </p>
      </div>
      <Messages params={params} />

      <section className="carte p-4">
        <h2 className="mb-1 font-bold">Nouveau partenaire</h2>
        <p className="mb-3 text-sm text-slate-600">Donne son nom : le site crée son lien et son QR code. Le client ne voit jamais ce nom.</p>
        <form action={ajouterPartenaire} className="flex flex-wrap items-center gap-2">
          <input name="nom" placeholder="Nom de l'agence ou du support" aria-label="Nom du partenaire" required minLength={2} maxLength={60} className="champ min-w-48 flex-1 py-2" />
          <button type="submit" className="bouton py-2">Créer le lien</button>
        </form>
      </section>

      {lignes.length === 0 ? (
        <p className="carte p-4 text-sm text-slate-600">Aucun partenaire pour l&apos;instant.</p>
      ) : (
        <ul className="space-y-3">
          {lignes.map((l) => {
            const lien = lienDuPartenaire(ADRESSE_DU_SITE, l.code);
            const partenaireId = idDe.get(l.code);
            return (
              <li key={l.code} id={`p-${l.code}`} data-partenaire={l.code} className="carte scroll-mt-32 space-y-3 p-4">
                {l.connu && partenaireId ? (
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <div className="w-36 shrink-0 self-center sm:self-start">
                      <QrCode texte={lien} nom={l.nom} className="w-full rounded-xl border border-slate-200" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-3">
                      <form action={renommerPartenaire} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={partenaireId} />
                        <input name="nom" defaultValue={l.nom} aria-label="Nom du partenaire" required minLength={2} maxLength={60} className="champ min-w-40 flex-1 py-2 font-bold" />
                        <button type="submit" className="bouton-secondaire py-2 text-sm">Renommer</button>
                      </form>
                      <div>
                        <p className="text-xs font-semibold text-slate-500">Son lien</p>
                        <p dir="ltr" data-lien className="break-all font-mono text-sm">{lien}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <BoutonCopier texte={lien} libelle="Copier le lien" />
                        <a href={`/admin/partenaires/qr/${l.code}.png`} className="bouton-secondaire px-3 py-1.5 text-sm">Télécharger le QR code</a>
                        <a href={`/admin/partenaires/qr/${l.code}.svg`} className="text-sm text-marque hover:underline">pour un imprimeur (SVG)</a>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="font-bold">{l.nom}</p>
                    <p className="text-sm text-slate-600">
                      Des commandes portent ce lien, mais il n&apos;est à aucun partenaire de ta liste (un partenaire supprimé, ou un lien écrit à la main).
                    </p>
                  </div>
                )}
                <dl className="grid grid-cols-3 gap-2">
                  <Chiffre titre="Arrivées" valeur={l.arrivees === null ? "—" : String(l.arrivees)} />
                  <Chiffre titre="Commandes" valeur={String(l.commandes)} detail={l.commandes > 0 ? `dont ${l.commandesDuMois} sur 30 jours` : undefined} />
                  <Chiffre titre="Montant" valeur={formatPrix(l.montant)} />
                </dl>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                  <p>{l.derniere ? `Dernière commande le ${formatDateHeure(l.derniere)}.` : "Aucune commande par ce lien pour l'instant."}</p>
                  {l.connu && partenaireId && l.commandes === 0 && (
                    <form action={supprimerPartenaire}>
                      <input type="hidden" name="id" value={partenaireId} />
                      <button type="submit" className="text-sm text-red-700 hover:underline">Supprimer</button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <section className="carte p-4" data-directes>
        <h2 className="font-bold">Sans lien</h2>
        <p className="mt-1 text-sm text-slate-600">
          Les clients arrivés directement sur le site (l&apos;adresse tapée, une recherche, le lien d&apos;un ami) :{" "}
          <strong className="text-slate-900">{commandes(directes.commandes)}</strong>
          {directes.commandes > 0 && <> pour <strong className="text-slate-900">{formatPrix(directes.montant)}</strong>, dont {directes.commandesDuMois} sur 30 jours</>}.
        </p>
      </section>

      <div className="space-y-1 text-xs text-slate-500">
        <p><strong>Arrivées</strong> : les visiteurs venus par le lien, comptés une fois par téléphone. Tes propres essais ne comptent pas tant que tu es connecté à ton espace sur l&apos;appareil.</p>
        <p><strong>Commandes</strong> et <strong>montant</strong> : les commandes non annulées, depuis le début. Le téléphone du client retient le lien {JOURS_DE_PROVENANCE} jours : s&apos;il commande trois fois pendant son séjour, les trois commandes comptent.</p>
        <p>Le lien d&apos;un partenaire ne change jamais, même si tu le renommes : un QR code imprimé reste bon. Rien de tout cela ne change un prix, et le client n&apos;en voit rien.</p>
      </div>
    </div>
  );
}
