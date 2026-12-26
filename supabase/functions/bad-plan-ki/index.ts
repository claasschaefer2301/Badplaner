// Edge Function "bad-plan-ki"
// Ändert einen Badgrundriss nach einer Anweisung in Alltagssprache ("Badewanne wird zur Dusche").
// Eingabe: aktueller Plan (eine Variante) + Raumbeschreibung + Kataloge. Ausgabe: geänderte Objekte/Gestaltung + Liste der Änderungen.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const MODELLE = (Deno.env.get("GEMINI_PLAN_MODEL") ?? "gemini-pro-latest,gemini-2.5-pro,gemini-flash-latest,gemini-2.5-flash").split(",").map(m => m.trim()).filter(Boolean);

const ANLEITUNG = `You are a bathroom planner in a German plumbing company (SHK). You edit an existing bathroom FLOOR PLAN according to the planner's instruction (German, everyday language, e.g. "Badewanne wird zur Dusche", "WC an die andere Wand", "Waschtisch 80 cm breit", "barrierefrei machen").

PLAN MODEL (all lengths in metres):
- The room outline (polygon) and its walls are given in ROOM. Coordinates: x to the right, y DOWNWARD (y=0 is the top wall on the drawing). Wall letters A, B, C … follow the outline; each wall is given with its start/end point, length and inward normal.
- OBJECTS: {id, typ, x, y, rot, w, d, opt, mass}
  - typ: "wc" (wall-hung WC), "waschtisch" (washbasin), "dusche" (shower area/tray), "wanne" (bathtub), "vorwand" (Geberit GIS pre-wall, holds WC/basin connections), "heizkoerper" (radiator), "waschmaschine", "innenwand" (partition wall inside the room).
  - x, y = CENTRE of the footprint. w = width ALONG the wall the object stands against, d = depth AWAY from that wall.
  - rot = which wall the BACK of the object touches: 0 = back to a wall above it (wall is at smaller y; object extends downward), 90 = back to a wall on its right, 180 = back to a wall below it, 270 = back to a wall on its left. For rot 0/180 the footprint is w (in x) by d (in y); for rot 90/270 it is d (in x) by w (in y).
  - An object standing against a wall must touch it: e.g. rot 0 → y - d/2 equals the wall's y; rot 270 → x - d/2 equals the wall's x; and so on. If a pre-wall (vorwand) stands at that wall, WC and basin stand in FRONT of the pre-wall (add its depth).
  - opt: dusche {bodengleich: true|false, abtrennung: "glas"|"vorhang"|"keine", glas: "walkin" (glass panel up to 1 m, open entrance) | "voll" (glass along the entire open long side)}; waschtisch {unterschrank: bool, spiegel: bool}; vorwand {hoch: "halb"|"raum"}; heizkoerper {art: "bad"|"platte"}; innenwand {durchgang: width in m, dpos: position of the opening along the wall in m}.
  - mass: optional installation heights in cm (keep existing values unless asked).
- Typical sizes: WC 0.36×0.54 (needs 0.20 free on each side and 0.55 in front), basin 0.50–0.90 wide × 0.40–0.50 deep, shower 0.90–1.40 × 0.80–1.20, bathtub 1.70×0.75 or 1.80×0.80, pre-wall depth 0.15–0.20 (half height 1.14 m), towel radiator 0.50–0.60 wide × 0.10.
- "Wanne wird zur Dusche": remove the bathtub, put a shower in the same corner/wall position, sized to fit that space (normally 1.20 × 0.90 or the tub length if asked), default bodengleich true and abtrennung "glas", unless told otherwise.
- "barrierefrei": shower bodengleich, at least 1.20×1.20 free movement areas in front of WC, basin and in the shower, basin without cabinet, WC side clearance; set "barrierefrei":"B" (or "R" for wheelchair use, 1.50×1.50).
- Keep everything the instruction does NOT mention exactly as it is (same id, position, size, options). Keep ids of changed objects; new objects get new ids like "k1", "k2".
- Objects must stay inside the room, must not overlap each other (except WC/basin in front of a pre-wall), must not block the door swing (keep about 0.70 m in front of the door free) and must not cover a window unless low enough.
- If the instruction is unclear or impossible, do the most sensible thing and say what you assumed. Ask back only if really nothing sensible is possible.

GESTALTUNG (design) may be changed only if the instruction asks for it. Allowed keys are listed in CATALOG.

Answer ONLY with JSON:
{"objekte":[ ...complete list of ALL objects after the change... ],
 "gestaltung": { ...only if changed... },
 "barrierefrei": false|"B"|"R" (only if changed),
 "tueren": [...] (only if the instruction changes doors; same format as input),
 "aenderungen": ["short German sentence per change, e.g. 'Badewanne entfernt', 'Dusche 120 × 90 cm bodengleich mit Glaswand an Wand B'"],
 "annahmen": ["short German assumptions, if any"],
 "rueckfrage": "German question only if nothing sensible could be done, else empty"}`;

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

    const { anweisung, plan, raum, katalog, variante } = await req.json();
    if (!anweisung || String(anweisung).trim().length < 3) return json({ fehler: "Bitte beschreiben, was sich ändern soll." }, 400);
    if (!plan || !Array.isArray(plan.objekte)) return json({ fehler: "Kein Plan erhalten." }, 400);
    if (JSON.stringify(plan).length > 200_000) return json({ fehler: "Plan zu groß." }, 400);

    const eingabe = `ROOM:\n${JSON.stringify(raum)}\n\nCURRENT PLAN (${variante === "ist" ? "current state / Vorher" : "planned state / Nachher"}):\n${JSON.stringify({ objekte: plan.objekte, gestaltung: plan.gestaltung, barrierefrei: plan.barrierefrei ?? false, tueren: plan.raum?.tueren ?? [] })}\n\nCATALOG:\n${JSON.stringify(katalog ?? {})}\n\nINSTRUCTION (German): ${String(anweisung).slice(0, 1500)}`;
    let letzterFehler = "";
    for (const m of MODELLE) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: ANLEITUNG + "\n\n" + eingabe }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      });
      if (!r.ok) {
        const t = await r.text();
        letzterFehler = `${m}: ${r.status} ${t.slice(0, 160)}`;
        if (r.status === 429 || r.status === 401 || r.status === 403) return json({ fehler: "Gemini lehnt die Anfrage ab (Kontingent oder Schlüssel prüfen): " + t.slice(0, 160) }, 200);
        continue;
      }
      const b = await r.json();
      const txt = b?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      try {
        const j = JSON.parse(txt.replace(/^\s*```(?:json)?/, "").replace(/```\s*$/, "").trim());
        if (Array.isArray(j.objekte)) return json({ ok: true, modell: m, ...j });
        if (j.rueckfrage) return json({ ok: true, modell: m, rueckfrage: j.rueckfrage, aenderungen: [] });
        letzterFehler = `${m}: keine Objekte in der Antwort`;
      } catch (_) { letzterFehler = `${m}: Antwort nicht lesbar`; }
    }
    return json({ fehler: "Die Änderung konnte nicht berechnet werden. " + letzterFehler }, 200);
  } catch (e) {
    return json({ fehler: "Unerwarteter Fehler: " + (e as Error).message }, 500);
  }
});
