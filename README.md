# Schaefer Badplaner

Tablet-App für die Badberatung vor Ort: Foto vom jetzigen Bad aufnehmen, Vigour-Ausstattung (clivia V2 / derby V3 / white V4) wählen, mit Google Gemini ein Nachher-Bild erzeugen und den Kostenrahmen zeigen.

- Frontend: `index.html` (statisch, GitHub Pages)
- Backend: Supabase-Projekt „Claude Gehirn“ (Tabellen `bad_*`, Speicher `bad-fotos`, `bad-produktbilder`)
- Edge Function: `supabase/functions/bad-generieren` (Secret `GEMINI_API_KEY`, optional `GEMINI_IMAGE_MODEL`)

## 3D-Plan (Reiter im Kundenprojekt)
- `plan3d.js`: Grundriss-Editor (Rechteck/L-Form, Tür, Fenster, Dachschräge) und eigener WebGL-Renderer ohne externe Bibliotheken
- Kundenansicht (Fliesen, Boden, Armaturen, Möbel, Kostenrahmen) und Installateuransicht (Geberit-GIS-Rahmen, Trinkwasser kalt/warm, Abwasser DN 50/100 mit 2 % Gefälle zum Strang, Längen, Kollisionen)
- Installateuransicht mit „Notizen & Maße“ (Montagehöhen je Objekt, wirken auf 3D und Leitungen) und automatischen Maßzeichnungen (Ansicht/Seitenansicht) inkl. Link/PDF der Herstellerzeichnung je Produkt
- Speicherung in Tabelle `bad_plaene` (Fallback: lokal im Browser)
