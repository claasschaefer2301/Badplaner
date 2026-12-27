// Edge Function "bad-generieren"
// Nimmt ein Vorher-Foto + ausgewählte Produkte und lässt Gemini das neue Bad einzeichnen.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("GEMINI_IMAGE_MODEL") ?? "gemini-3.1-flash-image";
const ASPECTS = ["1:1", "3:2", "2:3", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9"];

function toB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Sucht in einer beliebigen Gemini-Antwort das erste Bild (robust gegen unterschiedliche Antwortformen)
function findImage(node: any): { data: string; mime: string } | null {
  if (!node || typeof node !== "object") return null;
  const inline = node.inlineData ?? node.inline_data;
  if (inline?.data) return { data: inline.data, mime: inline.mimeType ?? inline.mime_type ?? "image/png" };
  if (typeof node.data === "string" && node.data.length > 1000 &&
      (String(node.mime_type ?? node.mimeType ?? "").startsWith("image") || node.type === "image")) {
    return { data: node.data, mime: node.mime_type ?? node.mimeType ?? "image/png" };
  }
  for (const v of Array.isArray(node) ? node : Object.values(node)) {
    const r = findImage(v);
    if (r) return r;
  }
  return null;
}

type Img = { mime: string; data: string };

async function callGemini(key: string, prompt: string, images: Img[], aspect: string, size: string) {
  // 1. Versuch: Interactions-API (aktuelle Doku)
  const r1 = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      input: [
        { type: "text", text: prompt },
        ...images.map((i) => ({ type: "image", mime_type: i.mime, data: i.data })),
      ],
      response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: aspect, image_size: size },
    }),
  });
  let t1 = "";
  if (r1.ok) {
    const img = findImage(await r1.json());
    if (img) return img;
    t1 = "Antwort ohne Bild";
  } else { const tx = await r1.text(); if ([401, 403, 429].includes(r1.status) || (r1.status === 400 && /api.?key/i.test(tx))) throw new Error(verstaendlich(r1.status, tx)); t1 = `${r1.status}: ${tx.slice(0, 400)}`; }

  // 2. Versuch: klassisches generateContent
  const r2 = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { text: prompt },
        ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })),
      ] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: aspect, imageSize: size } },
    }),
  });
  if (r2.ok) {
    const body = await r2.json();
    const img = findImage(body);
    if (img) return img;
    const reason = body?.candidates?.[0]?.finishReason ?? body?.promptFeedback?.blockReason ?? "unbekannt";
    throw new Error(`Gemini hat kein Bild geliefert (Grund: ${reason}).`);
  }
  const tx2 = await r2.text();
  if ([400, 401, 403, 429].includes(r2.status)) throw new Error(verstaendlich(r2.status, tx2));
  throw new Error(`Gemini-Fehler. Interactions: ${t1} | generateContent ${r2.status}: ${tx2.slice(0, 400)}`);
}

// Schritt 1 (nur Text, günstig): welche Plan-Objekte liegen im Bildausschnitt, und was genau ist an welcher Bildstelle zu ändern?
const TEXT_MODELLE = (Deno.env.get("GEMINI_TEXT_MODEL") ?? "gemini-pro-latest,gemini-2.5-pro,gemini-flash-latest,gemini-2.5-flash").split(",").map((m) => m.trim()).filter(Boolean);
async function analysiere(key: string, foto: Img, planText: string): Promise<{ aenderungen: string[]; sichtbar: string; kamera: string } | null> {
  const frage = [
    "You help a bathroom planner. Image 1 is a photo of the CURRENT bathroom. Below is the FLOOR PLAN in bird's-eye view with lettered walls, the CURRENT objects and the PLANNED objects.",
    "STEP 1 – locate the camera: compare the objects visible in the photo (toilet, basin, bathtub, radiator, window, door, partition) with the CURRENT STATE list. Decide which room the camera is in, which lettered wall it looks at, and which walls appear on the left and right of the image. The plan's top/left/right are NOT the photo's directions.",
    "STEP 2 – translate the PLANNED STATE into the photo: for every planned object decide whether it lies inside the camera's field of view (same room and in front of the camera, or glimpsed through an open passage). Objects behind the camera, in the other room or outside the frame are NOT shown.",
    "STEP 3 – list the concrete EDITS that turn exactly this photo into the planned bathroom:",
    "- Each edit names the image position (left/centre/right, foreground/background, which wall in the image) and what is there now, e.g. 'Replace the old toilet in the centre background with a wall-hung toilet in front of a half-height tiled pre-wall', 'Remove the bathtub in the right foreground; floor and wall there become ...'.",
    "- If a planned object stands at a spot that is visible but currently empty, say where exactly to add it.",
    "- Include wall and floor surface changes as described in the plan, applied only to the visible surfaces.",
    "- Pre-walls: state their exact extent in the image. A pre-wall that runs along an entire wall must appear as one continuous pre-wall.",
    "- POSITIONS: when a planned object stands somewhere else than the old one (e.g. the plan says 'centred directly below the window' but the old toilet is beside it), write an explicit MOVE edit using visible landmarks: 'Remove the old toilet at <old position>; install the new wall-hung toilet centred directly below the window, in front of the pre-wall'. Never keep an old position just because something stood there before.",
    "- OPEN PASSAGE: if the passage in the partition is visible, work out which planned objects of the other room can be seen through it from this camera position (look diagonally through the opening towards the far end of that room) and add them as edits, e.g. 'Through the passage on the right, show the bright shower room: tiled shower area with a curtain at the far wall'. Do not leave the other room empty if the plan puts objects there that are in the line of sight.",
    "- Respect the MUST NOT APPEAR list strictly (e.g. a curtain shower gets NO glass at all).",
    "- Never suggest changing the camera, crop or room shape. Windows, doors and walls stay as in the photo.",
    'Answer ONLY as JSON: {"kamera": "<which room, which wall it faces, what is left/right>", "sichtbar": "<one sentence: what part of the room the photo shows>", "aenderungen": ["<edit 1>", "<edit 2>", ...]}',
    "PLAN:",
    planText,
  ].join("\n");
  for (const m of TEXT_MODELLE) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ inline_data: { mime_type: foto.mime, data: foto.data } }, { text: frage }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      });
      if (!r.ok) continue;
      const b = await r.json();
      const txt = b?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      const j = JSON.parse(txt.replace(/^```json|```$/g, "").trim());
      if (Array.isArray(j.aenderungen) && j.aenderungen.length) return { aenderungen: j.aenderungen.map(String).slice(0, 14), sichtbar: String(j.sichtbar ?? ""), kamera: String(j.kamera ?? "") };
    } catch (_) { /* nächstes Modell */ }
  }
  return null;
}

function verstaendlich(status: number, text: string): string {
  const t = text.toLowerCase();
  if (status === 429 && (t.includes("free_tier") || t.includes("limit: 0") || t.includes("limit 0")))
    return "Google lehnt Bilder im kostenlosen Kontingent ab. Bitte in AI Studio die Abrechnung für genau das Projekt aktivieren, zu dem dieser Schlüssel gehört, und Guthaben aufladen.";
  if (status === 429) return "Zu viele Anfragen oder Monatslimit erreicht. Bitte kurz warten oder in AI Studio das Ausgabenlimit prüfen.";
  if (status === 400 && t.includes("api key")) return "Der Gemini-Schlüssel ist ungültig. Bitte in AI Studio neu kopieren und unter „Einstellungen“ erneut speichern.";
  if (status === 401 || status === 403) return "Der Schlüssel hat keinen Zugriff auf das Bildmodell. Bitte in AI Studio prüfen, ob die Gemini API für das Projekt aktiv ist und die Abrechnung eingerichtet ist.";
  if (status === 404) return `Das Bildmodell ${MODEL} wurde nicht gefunden. Bitte Claude Bescheid geben, dann wird das Modell angepasst.`;
  return `Gemini-Fehler ${status}: ${text.slice(0, 300)}`;
}

const KAT_LABEL: Record<string, string> = {
  wc: "toilet", waschtisch: "washbasin", waschtischarmatur: "basin faucet", duschsystem: "shower system",
  duscharmatur: "shower fittings", duschwanne: "shower tray", duschabtrennung: "shower enclosure",
  badewanne: "bathtub", wannenarmatur: "bath fittings", badmoebel: "vanity unit", spiegel: "mirror", zubehoer: "accessory",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ fehler: "Nur POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: istTeam, error: teamErr } = await userClient.rpc("bad_ist_team");
    if (teamErr || !istTeam) return json({ fehler: "Kein Zugriff. Bitte mit einem Team-Konto anmelden." }, 403);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let key = Deno.env.get("GEMINI_API_KEY");
    if (!key) {
      const { data: k } = await admin.rpc("bad_hole_gemini_key");
      key = k ?? undefined;
    }
    if (!key) return json({ fehler: "Der Gemini-Schlüssel fehlt noch. In der App unter „Einstellungen“ → „Gemini-Schlüssel“ eintragen." }, 500);

    const body = await req.json();
    if (body.test) {
      // Schlüssel prüfen, ohne ein Bild zu erzeugen (kostenlos)
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}`, { headers: { "x-goog-api-key": key } });
      if (r.ok) return json({ ok: true, modell: MODEL, hinweis: "Schlüssel gültig und Bildmodell erreichbar. Ob die Abrechnung aktiv ist, zeigt erst das erste erzeugte Bild." });
      return json({ ok: false, fehler: verstaendlich(r.status, await r.text()) }, 200);
    }
    const { vorher_id, stufe, produkt_ids = [], bausteine = [], wunsch = "", aspect = "4:3", size = "1K", plan_text = "", plan_bild = "" } = body;
    if (!vorher_id) return json({ fehler: "vorher_id fehlt" }, 400);

    const { data: vorher, error: vErr } = await admin.from("bad_bilder").select("*").eq("id", vorher_id).single();
    if (vErr || !vorher) return json({ fehler: "Vorher-Foto nicht gefunden" }, 404);

    const { data: foto, error: fErr } = await admin.storage.from("bad-fotos").download(vorher.storage_pfad);
    if (fErr || !foto) return json({ fehler: "Foto konnte nicht geladen werden" }, 500);
    const images: Img[] = [{ mime: foto.type || "image/jpeg", data: toB64(await foto.arrayBuffer()) }];
    // Grundriss aus dem 3D-Plan als verbindliche Vorgabe (Bild #2)
    const mitPlan = typeof plan_text === "string" && plan_text.length > 20;
    if (mitPlan && typeof plan_bild === "string" && plan_bild.length > 100 && plan_bild.length < 4_000_000) images.push({ mime: "image/png", data: plan_bild });
    const planBildNr = mitPlan && images.length === 2 ? 2 : 0;

    const { data: produkte } = produkt_ids.length
      ? await admin.from("bad_produkte").select("*").in("id", produkt_ids)
      : { data: [] as any[] };

    // Produkte, die dem Plan widersprechen, nicht als Vorlage mitschicken (z. B. Glasabtrennung bei Vorhang, Wanne ohne Wanne)
    const pt = mitPlan ? plan_text : "";
    const passt = (p: any) => {
      if (!mitPlan) return true;
      const k = p.kategorie;
      if ((k === "badewanne" || k === "wannenarmatur") && /- any bathtub/.test(pt)) return false;
      if (k === "duschabtrennung" && /glass shower screen/.test(pt)) return false;
      if (k === "duschwanne" && /raised shower tray/.test(pt)) return false;
      if (k === "badmoebel" && /cabinet under the washbasin/.test(pt)) return false;
      return true;
    };
    const zeilen: string[] = [];
    for (const p of (produkte ?? []).filter(passt)) {
      let ref = "";
      if (p.bild_pfad && images.length < 8) {
        const { data: pb } = await admin.storage.from("bad-produktbilder").download(p.bild_pfad);
        if (pb) {
          images.push({ mime: pb.type || "image/jpeg", data: toB64(await pb.arrayBuffer()) });
          ref = ` (reference image #${images.length} shows exactly this product – reproduce its shape and finish faithfully)`;
        }
      }
      zeilen.push(`- ${KAT_LABEL[p.kategorie] ?? p.kategorie}: ${p.bild_beschreibung ?? p.bezeichnung}${ref}`);
    }

    const bauIds = (bausteine as any[]).map((b) => b.id).filter(Boolean);
    const { data: bauDaten } = bauIds.length
      ? await admin.from("bad_bausteine").select("*").in("id", bauIds)
      : { data: [] as any[] };
    const bauZeilen = (bauDaten ?? []).map((b: any) => {
      const menge = Number((bausteine as any[]).find((x) => x.id === b.id)?.menge) || 1;
      return `- ${b.ki_text}${b.einheit === "m" ? ` (about ${menge} m long)` : menge > 1 ? ` (${menge}x)` : ""}`;
    });

    const analyse = mitPlan ? await analysiere(key, images[0], plan_text) : null;
    const verbote = mitPlan && plan_text.includes("MUST NOT APPEAR:") ? plan_text.split("MUST NOT APPEAR:")[1].split("\n").map((z: string) => z.trim()).filter((z: string) => z.startsWith("- ")) : [];

    const prompt = [
      "You are a photorealistic bathroom renovation visualizer for a German plumbing company.",
      "Image #1 is a photo of the customer's CURRENT bathroom. EDIT this photo so it shows the same bathroom after a complete, professional renovation. This is an edit of image #1, not a new picture.",
      "PERSPECTIVE (most important rule): the output must be pixel-aligned with image #1 — same camera position, same viewing direction, same lens, same crop and same aspect ratio. Every wall edge, corner, ceiling line, window frame and door frame stays at exactly the same position in the image. Never rotate, pan, zoom or widen the view, and never show parts of the room that are not visible in image #1.",
      "ROOM: keep the room geometry exactly: walls, ceiling and ceiling height, windows (position, size, view outside). Do NOT invent sloped ceilings, niches, beams or windows that are not in image #1. Do not remove existing sloped ceilings either.",
      "REMOVE everything personal or decorative from the old photo: curtains and blinds at the window, plants, decoration, rugs and bath mats, towels, cosmetics, bottles, shelves with items, laundry. Windows get a clean, bare look (white frame, no curtain).",
      ...(analyse ? [
        `The photo shows: ${analyse.sichtbar}`,
        ...(analyse.kamera ? [`Camera position (keep it): ${analyse.kamera}`] : []),
        "Make EXACTLY these edits at the stated image positions and nothing else (everything else in the frame stays where it is, only renovated):",
        ...analyse.aenderungen.map((a) => `- ${a}`),
        "Do not add any object that is not mentioned in these edits, even if it is listed in the products below.",
        ...(verbote.length ? ["MUST NOT APPEAR anywhere in the image:", ...verbote] : []),
      ] : mitPlan ? [
        "Within the visible part of image #1, follow this planning for the objects; planned objects outside the frame are simply not shown. The camera and the room geometry always stay exactly as in image #1.",
        "PLAN DETAILS:",
        plan_text,
      ] : ["Place the new sanitary items at the positions where the corresponding old items are, unless the customer wish says otherwise."]),
      analyse ? "Product designs to use for the objects you edit (only where such an object is visible after the edits):" : "Install these products:",
      ...(zeilen.length ? zeilen : ["- modern white sanitary ceramics and chrome fittings"]),
      ...(bauZeilen.length && !mitPlan ? ["Construction work (pre-walls built with a dry-construction installation system, all tiled to match):", ...bauZeilen] : []),
      wunsch ? `Customer wishes (German, follow them): ${wunsch}` : "",
      mitPlan ? "Finish: use exactly the wall/floor surfaces and tile layout described above, clean grout lines, same lighting as the original photo, no people, no text, no logos, no watermarks." : "Finish: new tiles and walls in a calm, contemporary style matching the products, clean grout lines, good natural lighting, no people, no text, no logos, no watermarks.",
      "The result must look like a real photograph of a finished bathroom, not a 3D render. Final check before output: the framing, perspective and room shape must be identical to image #1.",
    ].filter(Boolean).join("\n");

    const asp = ASPECTS.includes(aspect) ? aspect : "4:3";
    const sz = ["1K", "2K"].includes(size) ? size : "1K";
    const bild = await callGemini(key, prompt, images, asp, sz);

    const ext = bild.mime.includes("png") ? "png" : "jpg";
    const pfad = `${vorher.projekt_id}/nachher-${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await admin.storage.from("bad-fotos").upload(pfad, fromB64(bild.data), { contentType: bild.mime });
    if (upErr) return json({ fehler: "Speichern fehlgeschlagen: " + upErr.message }, 500);

    const { data: zeile, error: insErr } = await admin.from("bad_bilder").insert({
      projekt_id: vorher.projekt_id, art: "nachher", vorher_id, stufe: stufe ?? null,
      storage_pfad: pfad, produkt_ids, bausteine, wunsch, ki_analyse: analyse,
    }).select().single();
    if (insErr) return json({ fehler: insErr.message }, 500);

    const { data: signed } = await admin.storage.from("bad-fotos").createSignedUrl(pfad, 3600);
    return json({ bild: zeile, url: signed?.signedUrl, analyse });
  } catch (e) {
    return json({ fehler: e instanceof Error ? e.message : String(e) }, 500);
  }
});
