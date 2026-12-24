// Edge Function "bad-produktbild"
// Holt das Produktbild von einer Hersteller-Produktseite (og:image) oder direkt von einer Bild-URL
// und speichert es im Bucket "bad-produktbilder" beim Produkt.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wartung",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" };

function bildAusSeite(html: string, basis: string): string[] {
  const kand: string[] = [];
  const meta = (p: string) => [...html.matchAll(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)["']`, "gi")), ...html.matchAll(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, "gi"))].map(m => m[1]);
  kand.push(...meta("og:image"), ...meta("twitter:image"));
  // Drupal-PIM (vigour.de): größte Variante bevorzugen
  for (const m of html.matchAll(/["'](\/sites\/default\/files\/[^"']*pim_image_product[^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi)) kand.push(m[1]);
  const abs = kand.map(u => new URL(u.replace(/&amp;/g, "&"), basis).toString());
  const besser: string[] = [];
  for (const u of abs) {
    // Original ohne Bildstil zuerst versuchen
    const orig = u.replace(/\/styles\/[^/]+\/public\//, "/").replace(/\?itok=.*$/, "");
    besser.push(orig, u);
  }
  return [...new Set(besser)];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ fehler: "Nur POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const wartung = req.headers.get("x-wartung");
    let erlaubt = false;
    if (wartung) {
      const { data: t } = await admin.rpc("bad_hole_wartung");
      erlaubt = !!t && t === wartung;
    } else {
      const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: istTeam } = await userClient.rpc("bad_ist_team");
      erlaubt = !!istTeam;
    }
    if (!erlaubt) return json({ fehler: "Kein Zugriff." }, 403);

    const { produkt_id, quelle } = await req.json();
    if (!produkt_id || !quelle || !/^https?:\/\//i.test(quelle)) return json({ fehler: "Produkt und Link (https://…) angeben." }, 400);

    let r = await fetch(quelle, { headers: UA, redirect: "follow" });
    if (!r.ok) return json({ fehler: `Seite nicht erreichbar (${r.status}).` }, 200);
    let typ = r.headers.get("content-type") ?? "";
    let bild: ArrayBuffer | null = null, bildUrl = quelle;
    if (typ.startsWith("image/")) bild = await r.arrayBuffer();
    else {
      const html = await r.text();
      for (const k of bildAusSeite(html, r.url || quelle)) {
        const b = await fetch(k, { headers: UA });
        const t = b.headers.get("content-type") ?? "";
        if (b.ok && t.startsWith("image/")) { bild = await b.arrayBuffer(); typ = t; bildUrl = k; break; }
      }
    }
    if (!bild) return json({ fehler: "Auf der Seite wurde kein Produktbild gefunden. Bitte den Link direkt zum Bild nehmen." }, 200);
    if (bild.byteLength > 8 * 1024 * 1024) return json({ fehler: "Bild ist größer als 8 MB." }, 200);
    const endung = typ.includes("png") ? "png" : typ.includes("webp") ? "webp" : "jpg";
    const pfad = `${produkt_id}/hersteller.${endung}`;
    const { error: upErr } = await admin.storage.from("bad-produktbilder").upload(pfad, new Blob([bild], { type: typ }), { upsert: true, contentType: typ });
    if (upErr) return json({ fehler: "Speichern fehlgeschlagen: " + upErr.message }, 500);
    const { error: dbErr } = await admin.from("bad_produkte").update({ bild_pfad: pfad }).eq("id", produkt_id);
    if (dbErr) return json({ fehler: "Produkt nicht aktualisiert: " + dbErr.message }, 500);
    return json({ ok: true, bild_pfad: pfad, bild_url: bildUrl, bytes: bild.byteLength });
  } catch (e) {
    return json({ fehler: "Unerwarteter Fehler: " + (e as Error).message }, 500);
  }
});
