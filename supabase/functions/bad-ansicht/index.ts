// Edge Function "bad-ansicht"
// Öffentliche Kundenansicht: liefert zu einem Freigabe-Token den aktuellen Plan, Firmendaten und Bilder.
// Keine Anmeldung nötig – Zugriff nur mit gültigem, aktivem Token.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

function ohneNotizen(daten: any) {
  const d = structuredClone(daten ?? {});
  const leer = (v: any) => { if (v && typeof v === "object") v.notizen = { boden: "", fliese: "", strang: "", text: "" }; };
  if (d.varianten) { leer(d.varianten.ist); leer(d.varianten.neu); } else leer(d);
  return d;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    let t = new URL(req.url).searchParams.get("t") ?? "";
    if (!t && req.method === "POST") { try { t = (await req.json()).t ?? ""; } catch (_) { /* leer */ } }
    if (!/^[0-9a-f]{24,64}$/.test(t)) return json({ fehler: "Dieser Link ist ungültig." }, 404);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: f } = await admin.from("bad_freigaben").select("*").eq("token", t).maybeSingle();
    if (!f || !f.aktiv) return json({ fehler: "Dieser Link ist nicht mehr gültig. Bitte beim Betrieb einen neuen anfordern." }, 404);

    const [{ data: projekt }, { data: plan }, { data: firma }, { data: bilder }] = await Promise.all([
      admin.from("bad_projekte").select("id,kunde,ort,erstellt_am").eq("id", f.projekt_id).single(),
      admin.from("bad_plaene").select("daten,geaendert_am").eq("projekt_id", f.projekt_id).maybeSingle(),
      admin.from("bad_firma").select("name,zusatz,strasse,plz_ort,telefon,email,web,farbe,logo_pfad").eq("id", 1).maybeSingle(),
      admin.from("bad_bilder").select("id,art,vorher_id,stufe,storage_pfad,erstellt_am").eq("projekt_id", f.projekt_id).order("erstellt_am", { ascending: false }),
    ]);
    if (!projekt) return json({ fehler: "Projekt nicht gefunden." }, 404);

    // Neuester Entwurf und das dazugehörige Vorher-Foto
    const nach = (bilder ?? []).find((b: any) => b.art === "nachher");
    const vor = nach ? (bilder ?? []).find((b: any) => b.id === nach.vorher_id) : (bilder ?? []).find((b: any) => b.art === "vorher");
    const pfade = [vor, nach].filter(Boolean).map((b: any) => b.storage_pfad).filter((p: string) => !p.startsWith("demo/"));
    const urls: Record<string, string> = {};
    if (pfade.length) {
      const { data: s } = await admin.storage.from("bad-fotos").createSignedUrls(pfade, 3600 * 6);
      (s ?? []).forEach((x: any) => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
    }
    const url = (b: any) => b ? (b.storage_pfad.startsWith("demo/") ? null : urls[b.storage_pfad] ?? null) : null;
    const logo = firma?.logo_pfad ? admin.storage.from("bad-firma").getPublicUrl(firma.logo_pfad).data.publicUrl : null;

    return json({
      ok: true,
      projekt: { kunde: projekt.kunde, ort: projekt.ort },
      plan: plan?.daten ? ohneNotizen(plan.daten) : null,
      stand: plan?.geaendert_am ?? null,
      firma: firma ? { ...firma, logo_pfad: undefined, logo } : null,
      fotos: { vorher: url(vor), nachher: url(nach), stufe: nach?.stufe ?? null },
      preise: !!f.preise,
    });
  } catch (e) {
    return json({ fehler: "Unerwarteter Fehler: " + (e as Error).message }, 500);
  }
});
