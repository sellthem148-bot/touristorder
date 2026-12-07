import { ImageResponse } from "next/og";
import { exigerAdmin } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { ADRESSE_DU_SITE } from "@/lib/marque";
import { codeDeProvenance, lienDuPartenaire } from "@/lib/provenance";
import { coteDuQr, ENCRE_DU_QR, modulesDuQr, svgDuQr, traceDuQr } from "@/lib/qr";

export const dynamic = "force-dynamic";

/**
 * Le QR code du lien d'un partenaire, à télécharger : /admin/partenaires/qr/<code>.png (pour WhatsApp, Canva,
 * une impression) ou <code>.svg (net à toutes les tailles, pour un graphiste).
 * Une route n'est pas protégée par le layout : exigerAdmin() d'abord. Seuls les partenaires de la liste ont un QR.
 */
export async function GET(_requete: Request, { params }: { params: Promise<{ fichier: string }> }) {
  await exigerAdmin();
  const { fichier } = await params;
  const lu = /^(.+)\.(png|svg)$/.exec(fichier);
  const code = codeDeProvenance(lu?.[1]);
  if (!lu || !code) return new Response("QR code inconnu.", { status: 404 });
  const partenaire = await prisma.partenaire.findUnique({ where: { code }, select: { code: true } });
  if (!partenaire) return new Response("QR code inconnu.", { status: 404 });

  const lien = lienDuPartenaire(ADRESSE_DU_SITE, partenaire.code);
  const entetes = { "content-disposition": `attachment; filename="qr-${partenaire.code}.${lu[2]}"`, "cache-control": "no-store" };
  if (lu[2] === "svg") return new Response(svgDuQr(lien), { headers: { ...entetes, "content-type": "image/svg+xml; charset=utf-8" } });

  // En PNG : chaque module fait un nombre entier de points (des bords nets), pour une image d'environ 1 200 points.
  const modules = modulesDuQr(lien);
  const cote = coteDuQr(modules);
  const taille = cote * Math.max(1, Math.round(1200 / cote));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#ffffff" }}>
        <svg width={taille} height={taille} viewBox={`0 0 ${cote} ${cote}`}>
          <path fill={ENCRE_DU_QR} d={traceDuQr(modules)} />
        </svg>
      </div>
    ),
    { width: taille, height: taille, headers: entetes },
  );
}
