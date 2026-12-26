/* Kunden-PDF: baut aus Plan, Fotos und Firmendaten eine A4-Badplanung (jsPDF, im Browser) */
(function () {
  "use strict";
  const JSPDF_URL = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
  const SCHWARZ = [18, 18, 18], GRAU = [107, 107, 102], LINIE = [214, 214, 208], FLAECHE = [245, 245, 243];
  const A4 = { w: 210, h: 297 }, RAND = 14, BREITE = A4.w - 2 * RAND;

  function ladeSkript(url) {
    return new Promise((res, rej) => {
      if (window.jspdf) return res();
      const s = document.createElement("script"); s.src = url; s.onload = () => res(); s.onerror = () => rej(new Error("PDF-Baustein konnte nicht geladen werden. Internetverbindung prüfen."));
      document.head.appendChild(s);
    });
  }
  // Text auf Zeichen begrenzen, die die Standardschrift kann
  const txt = s => String(s ?? "").replace(/[−–—]/g, "–").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[▲▼✓✗]/g, "").replace(/[^\x00-\xFF€–„“”‚‘’…•·×]/g, "");

  async function alsDataUrl(src) {
    if (!src) return null;
    if (src.startsWith("data:")) return src;
    try {
      const r = await fetch(src); if (!r.ok) return null;
      const b = await r.blob();
      return await new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => res(null); f.readAsDataURL(b); });
    } catch (_) { return null; }
  }
  function bildInfo(url) {
    return new Promise(res => {
      if (!url) return res(null);
      const i = new Image();
      i.onload = () => {
        // immer als JPEG weitergeben (kleiner, jsPDF-sicher), Transparenz auf Weiß
        const c = document.createElement("canvas"), s = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight));
        c.width = Math.round(i.naturalWidth * s); c.height = Math.round(i.naturalHeight * s);
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
        res({ url: c.toDataURL("image/jpeg", 0.9), w: c.width, h: c.height });
      };
      i.onerror = () => res(null);
      i.src = url;
    });
  }
  async function svgZuBild(svg) {
    if (!svg) return null;
    const m = svg.match(/viewBox="([-\d.\s]+)"/); if (!m) return null;
    const [, , vw, vh] = m[1].trim().split(/\s+/).map(Number);
    const W = 1600, H = Math.round(W * vh / vw);
    const s = svg.replace(/<svg /, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" `).replace(/style="[^"]*"/, "");
    const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" }));
    try { return await bildInfo(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
  }

  async function erstelle(o) {
    await ladeSkript(JSPDF_URL);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    const f = o.firma || {};
    const akzent = /^#[0-9a-f]{6}$/i.test(f.farbe || "") ? [1, 3, 5].map(i => parseInt(f.farbe.slice(i, i + 2), 16)) : SCHWARZ;
    const [logo, fotoVor, fotoNach] = await Promise.all([bildInfo(await alsDataUrl(o.logo)), bildInfo(await alsDataUrl(o.fotos?.vorher)), bildInfo(await alsDataUrl(o.fotos?.nachher))]);
    const B = o.bericht.varianten, neu = B.neu, ist = B.ist;
    const bild3d = async u => u ? await bildInfo(u) : null;
    const v3 = {
      neuEcke: await bild3d(neu?.bilder.ecke), neuOben: await bild3d(neu?.bilder.oben),
      istEcke: await bild3d(ist?.bilder.ecke), istOben: await bild3d(ist?.bilder.oben),
      neuPlan: await svgZuBild(neu?.svg), istPlan: await svgZuBild(ist?.svg),
    };

    const farbe = c => doc.setTextColor(...c);
    const schrift = (gr, st = "normal") => { doc.setFont("helvetica", st); doc.setFontSize(gr); };
    const etikett = (t, x, y, c = GRAU, align = "left") => { schrift(7.2, "bold"); farbe(c); doc.text(txt(t).toUpperCase(), x, y, { charSpace: 0.35, align }); };
    // Bild in Rahmen einpassen (ganz sichtbar, zentriert)
    const passe = (b, x, y, w, h, hinter = true) => {
      if (hinter) { doc.setFillColor(...FLAECHE); doc.rect(x, y, w, h, "F"); }
      if (!b) return;
      const s = Math.min(w / b.w, h / b.h), bw = b.w * s, bh = b.h * s;
      doc.addImage(b.url, "JPEG", x + (w - bw) / 2, y + (h - bh) / 2, bw, bh, undefined, "FAST");
    };
    // Bild füllend zuschneiden
    const fuelle = (b, x, y, w, h) => {
      doc.setFillColor(...FLAECHE); doc.rect(x, y, w, h, "F");
      if (!b) return;
      const c = document.createElement("canvas"), r = w / h;
      const i = new Image(); i.src = b.url;
      let sw = b.w, sh = b.w / r; if (sh > b.h) { sh = b.h; sw = b.h * r; }
      c.width = Math.round(sw); c.height = Math.round(sh);
      c.getContext("2d").drawImage(i, (b.w - sw) / 2, (b.h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
      doc.addImage(c.toDataURL("image/jpeg", 0.9), "JPEG", x, y, w, h, undefined, "FAST");
    };
    // Bilder fürs Zuschneiden einmal dekodieren
    await Promise.all([fotoVor, fotoNach, v3.neuEcke].filter(Boolean).map(b => new Promise(r => { const i = new Image(); i.onload = r; i.onerror = r; i.src = b.url; })));

    const kopf = (titel) => {
      doc.setFillColor(...SCHWARZ); doc.rect(0, 0, A4.w, 7, "F");
      schrift(6.8, "bold"); farbe([235, 235, 230]); doc.text(txt(f.zusatz || f.name || "").toUpperCase(), RAND, 4.6, { charSpace: 0.4 });
      schrift(6.8, "normal"); doc.text(txt(`${o.kunde}${o.ort ? " · " + o.ort : ""}`).toUpperCase(), A4.w - RAND, 4.6, { align: "right", charSpace: 0.4 });
      if (titel) {
        schrift(22, "bold"); farbe(SCHWARZ); doc.text(txt(titel).toUpperCase(), RAND, 22);
        doc.setDrawColor(...SCHWARZ); doc.setLineWidth(0.5); doc.line(RAND, 25.5, A4.w - RAND, 25.5);
      }
    };
    const fuss = () => {
      const y = A4.h - 11;
      doc.setDrawColor(...LINIE); doc.setLineWidth(0.25); doc.line(RAND, y, A4.w - RAND, y);
      schrift(7, "bold"); farbe(SCHWARZ); doc.text(txt(f.name || ""), RAND, y + 4.2);
      schrift(7, "normal"); farbe(GRAU);
      doc.text(txt([[f.strasse, f.plz_ort].filter(Boolean).join(", "), f.telefon ? "Tel. " + f.telefon : "", f.email, f.web].filter(Boolean).join("  ·  ")), RAND, y + 7.6);
    };
    // Faktenblock: große Zahlen
    const zahl = (wert, einheit, label, x, y) => {
      schrift(20, "bold"); farbe(SCHWARZ); doc.text(txt(wert), x, y);
      const w = doc.getTextWidth(txt(wert)); schrift(9, "bold"); doc.text(txt(einheit), x + w + 1, y);
      etikett(label, x, y + 4.5);
    };
    const tabelle = (zeilen, x, y, w) => {
      zeilen.forEach(([a, b]) => {
        schrift(8.6, "normal"); farbe(GRAU); doc.text(txt(a), x, y);
        schrift(8.6, "bold"); farbe(SCHWARZ);
        const t = doc.splitTextToSize(txt(b), w * 0.6); doc.text(t, x + w, y, { align: "right" });
        y += 4.6 * t.length; doc.setDrawColor(...LINIE); doc.setLineWidth(0.2); doc.line(x, y - 3.2, x + w, y - 3.2);
      });
      return y;
    };
    const liste = (punkte, x, y, w) => {
      schrift(8.8, "normal"); farbe(SCHWARZ);
      punkte.forEach(p => { const t = doc.splitTextToSize(txt(p), w - 4); doc.setFillColor(...SCHWARZ); doc.rect(x, y - 1.9, 1.3, 1.3, "F"); doc.text(t, x + 4, y); y += 4.3 * t.length + 0.6; });
      return y;
    };
    const fmt = n => Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    /* ---------- Seite 1: Titel ---------- */
    kopf(null);
    let y = 14;
    if (logo) { const h = 16, w = Math.min(70, logo.w / logo.h * h); doc.addImage(logo.url, "JPEG", RAND, y, w, w / (logo.w / logo.h), undefined, "FAST"); }
    etikett("Badplanung", A4.w - RAND, y + 4, GRAU, "right");
    schrift(8.5, "normal"); farbe(GRAU); doc.text(txt(new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" })), A4.w - RAND, y + 9, { align: "right" });
    y = 46;
    schrift(40, "bold"); farbe(SCHWARZ); doc.text("IHR NEUES BAD", RAND - 0.8, y);
    schrift(13, "normal"); farbe(GRAU); doc.text(txt(`${o.kunde}${o.ort ? ", " + o.ort : ""}`), RAND, y + 8);
    doc.setFillColor(...akzent); doc.rect(RAND, y + 12, 24, 1.4, "F");
    y += 20;
    const heldBild = fotoNach || v3.neuEcke || v3.istEcke;
    const heldText = fotoNach ? "Foto-Entwurf · so könnte Ihr Bad aussehen" : neu ? "3D-Plan · Nachher" : "3D-Plan · Bestand";
    fuelle(heldBild, RAND, y, BREITE, 128); etikett(heldText, RAND, y + 133);
    y += 140;
    const klein = fotoNach ? [[fotoVor, "Foto · heute"], [v3.neuEcke, "3D-Plan · Nachher"]] : [[v3.istEcke, "3D-Plan · Vorher"], [v3.neuOben || v3.istOben, "Grundriss · von oben"]];
    const kw = (BREITE - 6) / 2;
    klein.forEach(([b, t], i) => { const x = RAND + i * (kw + 6); if (b) { fuelle(b, x, y, kw, 66); etikett(t, x, y + 71); } });
    fuss();

    /* ---------- Planseiten ---------- */
    const planSeite = (v, titel, bildEcke, planBild, listenTitel) => {
      doc.addPage(); kopf(titel);
      let y = 31;
      passe(bildEcke, RAND, y, BREITE, 108, false); y += 112;
      const lw = 84, rx = RAND + lw + 10, rw = BREITE - lw - 10;
      etikett("Grundriss", RAND, y + 2);
      if (planBild) { const s = Math.min(lw / planBild.w, 95 / planBild.h); doc.addImage(planBild.url, "JPEG", RAND, y + 5, planBild.w * s, planBild.h * s, undefined, "FAST"); }
      zahl(fmt(v.flaeche), "m²", "Bodenfläche", rx, y + 8);
      zahl(fmt(v.hoehe), "m", "Raumhöhe", rx + rw / 2, y + 8);
      let ry = y + 22;
      etikett("Gestaltung", rx, ry); ry = tabelle(v.gestaltung, rx, ry + 5, rw) + 3;
      etikett(listenTitel, rx, ry); ry = liste(v.objekte, rx, ry + 5, rw);
      fuss();
      return Math.max(ry, y + 100);
    };
    if (neu) {
      planSeite(neu, "Nachher · 3D-Plan", v3.neuEcke, v3.neuPlan, "Ausstattung");
      if (neu.barriere) {
        doc.addPage(); kopf("Barrierefreiheit");
        let y = 34; schrift(11, "bold"); farbe(SCHWARZ); doc.text(txt(neu.barriere.titel), RAND, y); y += 7;
        const zeile = (t, gut) => {
          const z = doc.splitTextToSize(txt(t), BREITE - 12), h = 4.4 * z.length + 3;
          doc.setFillColor(...(gut ? [238, 246, 240] : [252, 238, 235])); doc.rect(RAND, y - 4, BREITE, h, "F");
          schrift(9, "bold"); farbe(gut ? [31, 120, 70] : [178, 52, 40]); doc.text(gut ? "OK" : "!", RAND + 2.5, y);
          schrift(9, "normal"); farbe(SCHWARZ); doc.text(z, RAND + 10, y); y += h + 1.5;
        };
        neu.barriere.fehlt.forEach(t => zeile(t, false)); neu.barriere.ok.forEach(t => zeile(t, true));
        schrift(8, "normal"); farbe(GRAU); doc.text(doc.splitTextToSize("Vereinfachte Prüfung der Bewegungsflächen und Höhen nach DIN 18040-2. Ersetzt keine Fachplanung. Haltegriffe, Notruf und Beleuchtung werden im Detail abgestimmt.", BREITE), RAND, y + 3);
        fuss();
      }
    }
    if (ist) planSeite(ist, "Vorher · Bestand", v3.istEcke, v3.istPlan, "Heute im Bad");

    // Hinweis auf letzter Seite, Seitenzahlen überall
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); schrift(7, "normal"); farbe(GRAU);
      doc.text(`${i} / ${n}`, A4.w - RAND, A4.h - 7.2 + 3.8, { align: "right" });
      if (i === n) doc.text(txt("3D-Darstellung und Foto-Entwurf zur Orientierung. Farben und Produkte können abweichen, alle Maße werden vor Ort final aufgenommen."), RAND, A4.h - 14);
    }
    return doc;
  }


  /* ====================== Montageunterlage für den Monteur ====================== */
  const PDFLIB_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
  function ladeLib(url, test) {
    return new Promise((res, rej) => {
      if (test()) return res();
      const s = document.createElement("script"); s.src = url; s.onload = () => res(); s.onerror = () => rej(new Error("Baustein konnte nicht geladen werden. Internetverbindung prüfen."));
      document.head.appendChild(s);
    });
  }
  async function erstelleMonteur(o) {
    await ladeSkript(JSPDF_URL);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    const f = o.firma || {}, B = o.bericht.varianten, neu = B.neu || B.ist, ist = B.neu ? B.ist : null;
    const ROT = [178, 52, 40];
    const logo = await bildInfo(await alsDataUrl(o.logo));
    const b = {
      ecke: await bildInfo(neu.bilder.ecke), oben: await bildInfo(neu.bilder.oben), plan: await svgZuBild(neu.svg),
      istEcke: ist ? await bildInfo(ist.bilder.ecke) : null, istPlan: ist ? await svgZuBild(ist.svg) : null,
    };
    for (const ob of neu.objekte) ob._bild = await svgZuBild(ob.svg);

    const farbe = c => doc.setTextColor(...c);
    const schrift = (gr, st = "normal") => { doc.setFont("helvetica", st); doc.setFontSize(gr); };
    const etikett = (t, x, y, c = GRAU, align = "left") => { schrift(7.2, "bold"); farbe(c); doc.text(txt(t).toUpperCase(), x, y, { charSpace: 0.35, align }); };
    const passe = (bi, x, y, w, h) => { if (!bi) return 0; const s = Math.min(w / bi.w, h / bi.h); doc.addImage(bi.url, "JPEG", x + (w - bi.w * s) / 2, y, bi.w * s, bi.h * s, undefined, "FAST"); return bi.h * s; };
    const kopf = titel => {
      doc.setFillColor(...SCHWARZ); doc.rect(0, 0, A4.w, 7, "F");
      schrift(6.8, "bold"); farbe([235, 235, 230]); doc.text("MONTAGEUNTERLAGE · NUR FÜR DEN INTERNEN GEBRAUCH", RAND, 4.6, { charSpace: 0.4 });
      schrift(6.8, "normal"); doc.text(txt(`${o.kunde}${o.ort ? " · " + o.ort : ""}`).toUpperCase(), A4.w - RAND, 4.6, { align: "right", charSpace: 0.4 });
      schrift(20, "bold"); farbe(SCHWARZ); doc.text(txt(titel).toUpperCase(), RAND, 21);
      doc.setDrawColor(...SCHWARZ); doc.setLineWidth(0.5); doc.line(RAND, 24.5, A4.w - RAND, 24.5);
      return 31;
    };
    const fuss = () => {
      const y = A4.h - 11; doc.setDrawColor(...LINIE); doc.setLineWidth(0.25); doc.line(RAND, y, A4.w - RAND, y);
      schrift(7, "normal"); farbe(GRAU); doc.text(txt(`${f.name || ""}${f.telefon ? " · Tel. " + f.telefon : ""}  ·  Maße in cm über OKFF, vor Ort prüfen`), RAND, y + 4.2);
    };
    let y = 0;
    const neueSeite = t => { fuss(); doc.addPage(); y = kopf(t); };
    const platz = (h, t) => { if (y + h > A4.h - 16) neueSeite(t); };
    const tabelle = (zeilen, x, w, tTitel, links = 0.42) => {
      zeilen.forEach(([a, v]) => {
        const t = doc.splitTextToSize(txt(v), w * (1 - links) - 2); platz(4.6 * t.length + 1, tTitel);
        schrift(8.6, "normal"); farbe(GRAU); doc.text(txt(a), x, y);
        schrift(8.6, "bold"); farbe(SCHWARZ); doc.text(t, x + w * links, y);
        y += 4.6 * t.length; doc.setDrawColor(...LINIE); doc.setLineWidth(0.2); doc.line(x, y - 3.2, x + w, y - 3.2);
      });
    };
    const absatz = (t, gr = 8.8, c = SCHWARZ, st = "normal", tTitel = "") => { schrift(gr, st); farbe(c); const z = doc.splitTextToSize(txt(t), BREITE); platz(z.length * gr * 0.45 + 1, tTitel); doc.text(z, RAND, y); y += z.length * gr * 0.45 + 1.2; };
    const abschnitt = (t, tTitel) => { platz(12, tTitel); y += 2; etikett(t, RAND, y); y += 5; };

    /* Seite 1: Überblick */
    y = kopf("Montageunterlage");
    if (logo) { const h = 11, w = Math.min(50, logo.w / logo.h * h); doc.addImage(logo.url, "JPEG", A4.w - RAND - w, 9.5, w, h, undefined, "FAST"); }
    schrift(10, "normal"); farbe(GRAU);
    doc.text(txt(`${o.kunde}${o.ort ? ", " + o.ort : ""}  ·  Stand ${new Date().toLocaleDateString("de-DE")}  ·  Ausstattung ${neu.stufe || ""}`), RAND, y); y += 5;
    const hb = passe(b.ecke, RAND, y, BREITE, 92); y += hb + 3;
    etikett("3D mit Leitungen · Kaltwasser blau, Warmwasser rot, Abwasser grau", RAND, y); y += 6;
    const lw = 92, rx = RAND + lw + 8, rw = BREITE - lw - 8, y0 = y;
    etikett("Grundriss mit Maßen", RAND, y); passe(b.plan, RAND, y + 3, lw, 110);
    y = y0; etikett("Raum", rx, y); y += 5;
    tabelle([["Bodenfläche", Number(neu.flaeche).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " m²"], ["Raumhöhe", Number(neu.hoehe).toLocaleString("de-DE", { minimumFractionDigits: 2 }) + " m"], ...neu.waende], rx, rw, "Montageunterlage");
    y += 2; etikett("Öffnungen", rx, y); y += 5;
    schrift(8.4, "normal"); farbe(SCHWARZ);
    [...neu.tueren, neu.fenster].filter(Boolean).forEach(t => { const z = doc.splitTextToSize(txt(t), rw); doc.text(z, rx, y); y += z.length * 3.9 + 1; });
    if (neu.strang) { y += 2; etikett("Fallstrang", rx, y); y += 5; schrift(8.4, "bold"); farbe(SCHWARZ); doc.text(doc.splitTextToSize(txt(neu.strang), rw), rx, y); y += 6; }
    fuss();

    /* Seite 2: Leitungen, Hinweise, Notizen, Material */
    doc.addPage(); y = kopf("Installation & Material");
    abschnitt("Leitungen (Richtwerte ohne Formteile und Verschnitt)", "Installation & Material");
    if (neu.leitungen.length) tabelle(neu.leitungen, RAND, 110, "Installation & Material", 0.6); else absatz("Keine Entnahmestellen im Plan.");
    if (neu.gefaelle) absatz("Gefälle: " + neu.gefaelle + ". Abwasser mit 2 % Gefälle zum Strang, Trinkwasser waagerecht in 30 / 36 cm Höhe in der Vorwand.", 8.4, GRAU);
    if (neu.hinweise.length) { abschnitt("Achtung", "Installation & Material"); neu.hinweise.forEach(h => absatz("! " + h, 8.8, ROT, "bold")); }
    const N = neu.notizen || {}, nz = [["Boden", N.boden], ["Fliese", N.fliese], ["Strang / Anschluss", N.strang], ["Notiz", N.text]].filter(([, v]) => v && String(v).trim());
    if (nz.length) { abschnitt("Notizen aus der Planung", "Installation & Material"); tabelle(nz, RAND, BREITE, "Installation & Material", 0.25); }
    abschnitt("Material", "Installation & Material");
    if (neu.material.length) {
      platz(8); schrift(7.2, "bold"); farbe(GRAU);
      doc.text("MENGE", RAND, y); doc.text("ARTIKEL-NR.", RAND + 14, y); doc.text("BEZEICHNUNG", RAND + 48, y); y += 4.5;
      neu.material.forEach(m => {
        const z = doc.splitTextToSize(txt(`${m.hersteller ? m.hersteller + " " : ""}${m.bezeichnung}`), BREITE - 48); platz(z.length * 4 + 2, "Installation & Material");
        schrift(8.6, "bold"); farbe(SCHWARZ); doc.text(`${m.menge}×`, RAND, y); doc.text(txt(m.artikelnummer || "–"), RAND + 14, y);
        schrift(8.6, "normal"); doc.text(z, RAND + 48, y); y += z.length * 4 + 1.4;
        doc.setDrawColor(...LINIE); doc.setLineWidth(0.2); doc.line(RAND, y - 2.8, A4.w - RAND, y - 2.8);
      });
    } else absatz("Keine Produkte für diese Ausstattungsstufe hinterlegt.", 8.6, GRAU);
    const vw = neu.objekte.filter(x => x.typ === "vorwand");
    if (vw.length) { abschnitt("Vorwand (Geberit GIS)", "Installation & Material"); vw.forEach(x => absatz(x.text + (x.hoehen[0] ? ", " + x.hoehen.map(h => h.join(" ")).join(", ") : ""))); }

    /* Maßskizzen je Objekt */
    neueSeite("Maßskizzen");
    const objs = neu.objekte.filter(x => x.typ !== "vorwand");
    objs.forEach(ob => {
      const bildH = ob._bild ? Math.min(60, 66 * ob._bild.h / ob._bild.w) : 0;
      const hoch = Math.max(bildH, 10 + ob.hoehen.length * 4.6 + ob.produkte.length * 9) + 10;
      platz(hoch, "Maßskizzen");
      schrift(11, "bold"); farbe(SCHWARZ); doc.text(txt(ob.name).toUpperCase(), RAND, y);
      schrift(8.4, "normal"); farbe(GRAU); doc.text(txt(`${ob.groesse}${ob.achse ? "  ·  Achse von links / rechts: " + ob.achse : ""}`), A4.w - RAND, y, { align: "right" });
      y += 3; const ys = y;
      if (ob._bild) passe(ob._bild, RAND, y, 66, 60);
      y = ys + 3; const tx = RAND + 76, tw = BREITE - 76;
      if (ob.hoehen.length) { etikett("Höhen über OKFF", tx, y); y += 5; tabelle(ob.hoehen, tx, tw, "Maßskizzen", 0.62); }
      if (ob.produkte.length) { y += 1; etikett("Produkt", tx, y); y += 4.6; ob.produkte.forEach(pr => { schrift(8.2, "normal"); farbe(SCHWARZ); const z = doc.splitTextToSize(txt(`${pr.artikelnummer ? pr.artikelnummer + " · " : ""}${pr.bezeichnung}`), tw); doc.text(z, tx, y); y += z.length * 3.7 + 1; }); }
      y = Math.max(y, ys + bildH) + 6;
      doc.setDrawColor(...LINIE); doc.setLineWidth(0.25); doc.line(RAND, y - 3, A4.w - RAND, y - 3);
    });
    if (neu.barriere) {
      abschnitt(neu.barriere.titel, "Maßskizzen");
      neu.barriere.fehlt.forEach(t => absatz("! " + t, 8.6, ROT, "bold", "Maßskizzen"));
      neu.barriere.ok.forEach(t => absatz("OK  " + t, 8.6, SCHWARZ, "normal", "Maßskizzen"));
    }

    /* Bestand / Rückbau */
    if (ist) {
      neueSeite("Bestand · Rückbau");
      const h1 = passe(b.istEcke, RAND, y, BREITE, 85); y += h1 + 4;
      const y1 = y; passe(b.istPlan, RAND, y, 92, 100);
      y = y1; etikett("Heute im Bad (Rückbau)", RAND + 100, y); y += 5;
      ist.objekte.forEach(ob => { schrift(8.6, "normal"); farbe(SCHWARZ); const z = doc.splitTextToSize("– " + txt(ob.text), BREITE - 100); doc.text(z, RAND + 100, y); y += z.length * 4 + 0.8; });
    }

    /* Herstellerunterlagen: Übersicht, danach Bilder und PDFs */
    const prods = []; neu.material.forEach(m => { if (!prods.find(x => x.id === m.id)) prods.push(m); });
    neueSeite("Herstellerunterlagen");
    const anhaengePdfs = [];
    for (const pr of prods) {
      platz(12, "Herstellerunterlagen");
      schrift(9, "bold"); farbe(SCHWARZ); doc.text(doc.splitTextToSize(txt(`${pr.artikelnummer ? pr.artikelnummer + " · " : ""}${pr.bezeichnung}`), BREITE), RAND, y); y += 4.4;
      schrift(8.2, "normal");
      if (pr.datenblatt_pfad) {
        if (/\.pdf$/i.test(pr.datenblatt_pfad)) { farbe(GRAU); doc.text("Datenblatt / Maßzeichnung: im Anhang dieses Dokuments", RAND, y); anhaengePdfs.push(pr); }
        else { farbe(GRAU); doc.text("Maßzeichnung: folgende Seite", RAND, y); pr._bildDatei = true; }
      } else if (pr.datenblatt_url) { farbe([30, 80, 170]); doc.textWithLink(txt("Datenblatt öffnen: " + pr.datenblatt_url).slice(0, 110), RAND, y, { url: pr.datenblatt_url }); }
      else if (pr.seite) { farbe([30, 80, 170]); doc.textWithLink(txt("Produktseite: " + pr.seite).slice(0, 110), RAND, y, { url: pr.seite }); }
      else { farbe(GRAU); doc.text("Keine Herstellerzeichnung hinterlegt (Einstellungen → Produkte).", RAND, y); }
      y += 6;
    }
    if (!prods.length) absatz("Keine Produkte im Plan.", 8.6, GRAU);
    for (const pr of prods.filter(x => x._bildDatei)) {
      const daten = await o.holeDatei(pr.datenblatt_pfad);
      const bi = daten ? await bildInfo(daten) : null;
      if (!bi) continue;
      neueSeite("Maßzeichnung Hersteller");
      schrift(9, "bold"); farbe(SCHWARZ); doc.text(doc.splitTextToSize(txt(`${pr.artikelnummer ? pr.artikelnummer + " · " : ""}${pr.bezeichnung}`), BREITE), RAND, y); y += 6;
      passe(bi, RAND, y, BREITE, A4.h - y - 18);
    }
    fuss();
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); schrift(7, "normal"); farbe(GRAU); doc.text(`${i} / ${n}`, A4.w - RAND, A4.h - 6.8, { align: "right" }); }

    // PDFs der Hersteller hinten anhängen
    let bytes = doc.output("arraybuffer");
    if (anhaengePdfs.length) {
      try {
        await ladeLib(PDFLIB_URL, () => window.PDFLib);
        const ziel = await PDFLib.PDFDocument.load(bytes);
        for (const pr of anhaengePdfs) {
          const roh = await o.holeDatei(pr.datenblatt_pfad, true);
          if (!roh) continue;
          try { const q = await PDFLib.PDFDocument.load(roh, { ignoreEncryption: true }); const seiten = await ziel.copyPages(q, q.getPageIndices()); seiten.forEach(s => ziel.addPage(s)); } catch (_) { /* defektes PDF überspringen */ }
        }
        bytes = await ziel.save();
      } catch (e) { console.warn("Anhänge nicht eingebunden", e); }
    }
    return new Blob([bytes], { type: "application/pdf" });
  }
  function dateiname(art, kunde) { return `${art}_${String(kunde || "Kunde").replace(/[^\wäöüÄÖÜß-]+/g, "_")}.pdf`; }
  function speichereBlob(blob, name) {
    const u = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000);
  }

  window.KundenPDF = {
    async speichere(o) {
      const doc = await erstelle(o);
      const name = "Badplanung_" + String(o.kunde || "Kunde").replace(/[^\wäöüÄÖÜß-]+/g, "_") + ".pdf";
      doc.save(name);
      return name;
    },
    erstelle,
    async monteur(o) { const blob = await erstelleMonteur(o); return { blob, name: dateiname("Montage", o.kunde) }; },
    speichereBlob,
    async teile(blob, name, titel) {
      const datei = new File([blob], name, { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [datei] })) { await navigator.share({ files: [datei], title: titel || name }); return "geteilt"; }
      speichereBlob(blob, name); return "gespeichert";
    },
    drucke(blob) { const u = URL.createObjectURL(blob); const w = window.open(u, "_blank"); if (!w) speichereBlob(blob, "Druck.pdf"); setTimeout(() => URL.revokeObjectURL(u), 120000); },
  };
})();
