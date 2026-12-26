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

  window.KundenPDF = {
    async speichere(o) {
      const doc = await erstelle(o);
      const name = "Badplanung_" + String(o.kunde || "Kunde").replace(/[^\wäöüÄÖÜß-]+/g, "_") + ".pdf";
      doc.save(name);
      return name;
    },
    erstelle,
  };
})();
