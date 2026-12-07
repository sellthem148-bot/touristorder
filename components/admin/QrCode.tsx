import { coteDuQr, ENCRE_DU_QR, modulesDuQr, traceDuQr } from "@/lib/qr";

/** Le QR code d'une adresse, dessiné dans la page (espace du gérant). */
export function QrCode({ texte, nom, className = "" }: { texte: string; nom: string; className?: string }) {
  const modules = modulesDuQr(texte);
  const cote = coteDuQr(modules);
  return (
    <svg viewBox={`0 0 ${cote} ${cote}`} shapeRendering="crispEdges" role="img" aria-label={`QR code du lien de ${nom}`} className={className}>
      <path fill="#ffffff" d={`M0 0h${cote}v${cote}H0z`} />
      <path fill={ENCRE_DU_QR} d={traceDuQr(modules)} />
    </svg>
  );
}
