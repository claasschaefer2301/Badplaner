// Edge Function "bad-skizze"
// Liest eine Handskizze (Foto) eines Badgrundrisses mit Gemini aus und liefert einen Plan als JSON.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MODELLE = (Deno.env.get("GEMINI_SKIZZE_MODEL") ?? "gemini-pro-latest,gemini-2.5-pro,gemini-flash-latest").split(",").map((m) => m.trim()).filter(Boolean);

const ANLEITUNG = `You read a HAND-DRAWN FLOOR PLAN SKETCH of a bathroom (German plumbing company). Convert it into exact JSON.

The sketch may show ONE layout, or TWO layouts side by side / one above the other (e.g. "Vorher"/"Bestand"/"Ist" = current state and "Nachher"/"Neu"/"Planung" = planned state). Return each layout you find.

COORDINATES (very important):
- Unit: metres. Origin (0,0) = the top-left corner of the room's INNER outline as drawn. x grows to the right, y grows DOWNWARD (like on paper).
- Read every dimension written on the sketch (cm, m or mm; e.g. "240", "2,40", "1.20 m"). Use them. Where nothing is written, estimate from proportions and from objects with known size (WC about 36×54 cm, washbasin 50–80 cm wide, standard doors 80 cm, shower trays 80–120 cm, bathtub 170×75 cm). If a size is written next to an object (e.g. "90×120"), use it.
- room.points: the inner outline corners in CLOCKWISE order (as seen on paper with y downward). Include chamfers, steps, chimney/shaft notches.
- room.height: written ceiling height or 2.50.

OPENINGS: give each door and window as two points ON the outline (start and end of the opening), in metres. For a window also give sill height if written (else 1.10).

OBJECTS: one entry per object. type is one of: "wc", "waschtisch" (washbasin), "dusche" (shower), "wanne" (bathtub), "vorwand" (pre-wall / installation wall), "heizkoerper" (radiator, also electric towel radiator), "waschmaschine", "innenwand" (inner partition wall).
- x, y = CENTRE of the object footprint; w = width along the wall it stands against; d = depth away from that wall (m).
- wall = which side of the object faces its wall: "oben" (wall above it on the paper), "rechts", "unten", "links". For a free-standing partition give the side as "oben" if it runs left-right, "links" if it runs up-down, and w = its length, d = thickness.
- Options (only if visible/written): dusche: "bodengleich" true/false, "abtrennung" "glas"|"vorhang"|"keine"; waschtisch: "unterschrank" true/false; heizkoerper: "art" "platte" (panel radiator) or "bad" (towel radiator); vorwand: "hoch" "halb"|"raum"; innenwand: "durchgang" width in m if there is an opening.
- Objects that are crossed out or marked "entfällt"/"raus" do NOT belong to the planned layout.

Also list the written notes you could not place, and every assumption you had to make (German, short).

Answer ONLY with JSON of this shape:
{"layouts":[{"name":"vorher"|"nachher"|"plan","room":{"points":[[x,y],...],"height":2.5},"doors":[{"from":[x,y],"to":[x,y]}],"windows":[{"from":[x,y],"to":[x,y],"sill":1.1}],"objects":[{"type":"wc","x":0,"y":0,"w":0.36,"d":0.54,"wall":"oben","options":{}}]}],"notes":["..."],"assumptions":["..."]}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ fehler: "Nur POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: istTeam } = await userClient.rpc("bad_ist_team");
    if (!istTeam) return json({ fehler: "Kein Zugriff. Bitte mit einem Team-Konto anmelden." }, 403);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let key = Deno.env.get("GEMINI_API_KEY");
    if (!key) { const { data: k } = await admin.rpc("bad_hole_gemini_key"); key = k ?? undefined; }
    if (!key) return json({ fehler: "Der Gemini-Schlüssel fehlt noch (Einstellungen → Gemini-Schlüssel)." }, 200);

    const { bild, mime = "image/jpeg", hinweis = "" } = await req.json();
    if (!bild || typeof bild !== "string" || bild.length < 1000) return json({ fehler: "Kein Bild der Skizze erhalten." }, 400);
    if (bild.length > 12_000_000) return json({ fehler: "Das Bild ist zu groß." }, 400);

    let letzterFehler = "";
    for (const m of MODELLE) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [
            { inline_data: { mime_type: mime, data: bild } },
            { text: ANLEITUNG + (hinweis ? `\n\nExtra information from the planner (German): ${hinweis}` : "") },
          ] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      });
      if (!r.ok) {
        const t = await r.text();
        letzterFehler = `${m}: ${r.status} ${t.slice(0, 200)}`;
        if (r.status === 429 || r.status === 401 || r.status === 403) return json({ fehler: "Gemini lehnt die Anfrage ab (Kontingent oder Schlüssel prüfen): " + t.slice(0, 200) }, 200);
        continue;
      }
      const b = await r.json();
      const txt = b?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      try {
        const j = JSON.parse(txt.replace(/^\s*```(?:json)?/, "").replace(/```\s*$/, "").trim());
        if (Array.isArray(j.layouts) && j.layouts.length) return json({ ok: true, modell: m, ...j });
        letzterFehler = `${m}: keine Grundrisse erkannt`;
      } catch (_) { letzterFehler = `${m}: Antwort nicht lesbar`; }
    }
    return json({ fehler: "Die Skizze konnte nicht ausgelesen werden. " + letzterFehler }, 200);
  } catch (e) {
    return json({ fehler: "Unerwarteter Fehler: " + (e as Error).message }, 500);
  }
});
