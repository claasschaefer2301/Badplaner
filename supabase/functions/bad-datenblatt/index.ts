// Edge Function "bad-datenblatt"
// Lädt das Datenblatt / die Maßzeichnung eines Produkts von dessen Link (PDF oder Bild)
// und legt es im Bucket "bad-datenblaetter" ab, damit es in die Montageunterlage eingebunden werden kann.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ fehler: "Nur POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: istTeam } = await userClient.rpc("bad_ist_team");
    if (!istTeam) return json({ fehler: "Kein Zugriff." }, 403);

    const { produkt_id } = await req.json();
    const { data: p } = await admin.from("bad_produkte").select("id,datenblatt_url").eq("id", produkt_id).maybeSingle();
    if (!p?.datenblatt_url || !/^https:\/\//i.test(p.datenblatt_url)) return json({ fehler: "Kein gültiger Link (https://…) hinterlegt." }, 200);

    const r = await fetch(p.datenblatt_url, { headers: UA, redirect: "follow" });
    if (!r.ok) return json({ fehler: `Link nicht erreichbar (${r.status}).` }, 200);
    const typ = (r.headers.get("content-type") ?? "").split(";")[0].trim();
    const buf = await r.arrayBuffer();
    const kopf = new Uint8Array(buf.slice(0, 5));
    const istPdf = typ === "application/pdf" || String.fromCharCode(...kopf) === "%PDF-";
    if (!istPdf && !typ.startsWith("image/")) return json({ fehler: "Der Link führt zu einer Webseite, nicht direkt zu einem PDF oder Bild. Bitte den Link zur PDF-Datei nehmen oder die Datei hochladen." }, 200);
    if (buf.byteLength > 15 * 1024 * 1024) return json({ fehler: "Datei ist größer als 15 MB." }, 200);
    const endung = istPdf ? "pdf" : typ.includes("png") ? "png" : typ.includes("webp") ? "webp" : "jpg";
    const pfad = `${p.id}/datenblatt-link.${endung}`;
    const ct = istPdf ? "application/pdf" : typ;
    const { error: e } = await admin.storage.from("bad-datenblaetter").upload(pfad, new Blob([buf], { type: ct }), { upsert: true, contentType: ct });
    if (e) return json({ fehler: "Speichern fehlgeschlagen: " + e.message }, 500);
    await admin.from("bad_produkte").update({ datenblatt_pfad: pfad }).eq("id", p.id);
    return json({ ok: true, datenblatt_pfad: pfad, bytes: buf.byteLength });
  } catch (e) {
    return json({ fehler: "Unerwarteter Fehler: " + (e as Error).message }, 500);
  }
});
