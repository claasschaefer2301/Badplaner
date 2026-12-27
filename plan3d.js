/* Badwerk – 3D-Plan
   Grundriss-Editor (SVG) + eigener kleiner WebGL-Renderer, ohne externe Bibliotheken.
   Koordinaten im Plan: x nach rechts, y nach unten, Meter. In 3D: Welt-x = x, Welt-z = y, Welt-y = Höhe. */
(function () {
"use strict";

/* ====================================================================== */
/* Hilfen                                                                  */
/* ====================================================================== */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 100) / 100;
const fmtM = v => r2(v).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m";
const fmtCm = v => Math.round(v * 100) + " cm";
const WAND = i => String.fromCharCode(65 + i);
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

const TYPEN = {
  wc:            { name: "Wand-WC",              kurz: "WC", w: 0.36, d: 0.54, farbe: "#ffffff" },
  waschtisch:    { name: "Waschtisch",           kurz: "WT", w: 0.60, d: 0.48, farbe: "#ffffff" },
  dusche:        { name: "Dusche",               kurz: "DU", w: 1.20, d: 0.90, farbe: "#eef3f8" },
  wanne:         { name: "Badewanne",            kurz: "BW", w: 1.70, d: 0.75, farbe: "#ffffff" },
  vorwand:       { name: "Vorwand Geberit GIS",  kurz: "VW", w: 1.20, d: 0.20, farbe: "#d9dfe9" },
  heizkoerper:   { name: "Badheizkörper",        kurz: "HK", w: 0.60, d: 0.10, farbe: "#f4f4f4" },
  waschmaschine: { name: "Waschmaschine",        kurz: "WM", w: 0.60, d: 0.60, farbe: "#ffffff" },
  innenwand:     { name: "Innenwand",            kurz: "IW", w: 2.00, d: 0.10, farbe: "#2f3f73" },
};
const WANDARTIG = { vorwand: 1, innenwand: 1 };
const NASS = { wc: 1, waschtisch: 1, dusche: 1, wanne: 1, waschmaschine: 1 };
/* Montagemaße je Objekt (cm über OK Fertigfußboden). Vorschlagswerte, im Notizbereich änderbar. */
const MASSE = {
  wc:            [["ok", "Oberkante Keramik", 40], ["aw", "Abwasser-Anschluss Mitte", 23], ["dp", "Betätigungsplatte Mitte", 100]],
  waschtisch:    [["ok", "Oberkante Waschtisch", 85], ["zl", "Eckventile", 55], ["aw", "Abwasser-Anschluss", 55], ["sp", "Spiegel Unterkante", 115]],
  dusche:        [["arm", "Armatur Mitte", 110], ["kb", "Kopfbrause Unterkante", 210]],
  wanne:         [["ok", "Oberkante Wanne", 58], ["arm", "Wannenarmatur Mitte", 75]],
  heizkoerper:   [["uk", "Unterkante", 20], ["h", "Bauhöhe", 120]],
  waschmaschine: [["zl", "Wasserzulauf", 90], ["aw", "Ablauf (Siphon)", 50]],
  vorwand:       [["h", "Höhe Vorwand", 114]],
};
const mass = (o, k) => {
  const def = (MASSE[o.typ] || []).find(x => x[0] === k);
  const v = o.mass && o.mass[k] != null && o.mass[k] !== "" ? Number(o.mass[k]) : (k === "h" && o.typ === "vorwand" && o.opt.hoch === "raum" ? 999 : def ? def[2] : 0);
  return v / 100;
};

/* Gestaltung für die Kundenansicht */
const WANDFLIESEN = {
  weiss:    { name: "Weiß 30×60",        farbe: "#f3f3f1", fuge: "#dcdcd8", w: 0.60, h: 0.30 },
  hellgrau: { name: "Hellgrau 60×120",   farbe: "#d8d9d7", fuge: "#c4c5c2", w: 0.60, h: 1.20 },
  beige:    { name: "Sand 30×60",        farbe: "#e2d6c3", fuge: "#cfc2ad", w: 0.60, h: 0.30 },
  anthrazit:{ name: "Anthrazit 60×120",  farbe: "#5a5d61", fuge: "#4a4d51", w: 0.60, h: 1.20 },
  gruen:    { name: "Salbei 7,5×30",     farbe: "#a9b8a3", fuge: "#e8ebe4", w: 0.075, h: 0.30 },
};
const BOEDEN = {
  eiche:    { name: "Holzoptik Eiche",   farbe: "#b08a62", art: "holz" },
  beton:    { name: "Betongrau 60×60",   farbe: "#9c9a95", fuge: "#86847f", w: 0.6, h: 0.6, art: "fliese" },
  anthrazit:{ name: "Anthrazit 60×60",   farbe: "#4e5054", fuge: "#3f4144", w: 0.6, h: 0.6, art: "fliese" },
  weiss:    { name: "Weiß 30×30",        farbe: "#eeeeea", fuge: "#d3d3cf", w: 0.3, h: 0.3, art: "fliese" },
};
const ARMATUREN = { chrom: { name: "Chrom", farbe: "#c9ced4", glanz: 1 }, schwarz: { name: "Schwarz matt", farbe: "#262628", glanz: 0.25 } };
const MOEBEL = { eiche: { name: "Eiche", farbe: "#a27a52" }, weiss: { name: "Weiß", farbe: "#f1f1ef" }, anthrazit: { name: "Anthrazit", farbe: "#45484d" } };

/* Leitungen (Installateuransicht) */
const MEDIEN = {
  kw:     { name: "Trinkwasser kalt",  farbe: "#1f8a4c", r: 0.010 },
  ww:     { name: "Trinkwasser warm",  farbe: "#d0352b", r: 0.010 },
  aw50:   { name: "Abwasser DN 50",    farbe: "#7a6a58", r: 0.025 },
  aw100:  { name: "Abwasser DN 100",   farbe: "#5d4f40", r: 0.055 },
};

function standardPlan() {
  return {
    v: 1,
    raum: {
      form: "rechteck", laenge: 2.80, breite: 2.20, hoehe: 2.50, lL: 0.90, lB: 0.80, ecke: "ro",
      tueren: [{ wand: 2, pos: 0.50, breite: 0.80 }],
      fenster: { wand: 0, pos: 1.55, breite: 0.80, bruestung: 1.10, hoehe: 1.00 },
      schraege: null,
    },
    strang: { wand: 1, pos: 0.05 },
    objekte: [
      { id: uid(), typ: "dusche", x: 0.60, y: 0.45, rot: 0, w: 1.20, d: 0.90, opt: { bodengleich: true } },
      { id: uid(), typ: "vorwand", x: 2.70, y: 1.05, rot: 90, w: 1.30, d: 0.20, opt: { hoch: "halb" } },
      { id: uid(), typ: "wc", x: 2.33, y: 0.95, rot: 90, w: 0.36, d: 0.54, opt: {} },
      { id: uid(), typ: "waschtisch", x: 0.24, y: 1.55, rot: 270, w: 0.60, d: 0.48, opt: { unterschrank: true, spiegel: true } },
    ],
    gestaltung: { wand: "weiss", boden: "eiche", armatur: "chrom", moebel: "eiche", fliesenhoehe: "raum" },
    stufe: "komfort",
  };
}

/* ====================================================================== */
/* Geometrie des Raums                                                      */
/* ====================================================================== */
function flaeche(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], n = p[(i + 1) % p.length]; a += q[0] * n[1] - n[0] * q[1]; } return a / 2; }
function polygon(r) {
  if (r.form === "frei" && Array.isArray(r.punkte) && r.punkte.length >= 3) {
    const p = r.punkte.map(q => [Number(q[0]), Number(q[1])]);
    return flaeche(p) < 0 ? p.reverse() : p;
  }
  const L = r.laenge, B = r.breite;
  if (r.form !== "L") return [[0, 0], [L, 0], [L, B], [0, B]];
  const a = clamp(r.lL, 0.3, L - 0.3), b = clamp(r.lB, 0.3, B - 0.3);
  let p = [[0, 0], [L - a, 0], [L - a, b], [L, b], [L, B], [0, B]]; // Ausschnitt rechts oben
  const mx = r.ecke === "lo" || r.ecke === "lu", my = r.ecke === "ru" || r.ecke === "lu";
  if (mx) p = p.map(([x, y]) => [L - x, y]);
  if (my) p = p.map(([x, y]) => [x, B - y]);
  if (mx !== my) p.reverse();
  let k = 0;
  p.forEach((q, i) => { if (q[1] < p[k][1] - 1e-9 || (Math.abs(q[1] - p[k][1]) < 1e-9 && q[0] < p[k][0])) k = i; });
  return p.slice(k).concat(p.slice(0, k));
}
function waende(r) {
  const p = polygon(r);
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    const dir = [dx / len, dy / len];
    return { i, a, b, len, dir, n: [-dir[1], dir[0]] };
  });
}
function innen(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/* Deckenhöhe an einem Punkt (mit Dachschräge) */
function deckeBei(r, W, x, y) {
  const H = r.hoehe, s = r.schraege;
  if (!s || !W[s.wand]) return H;
  const w = W[s.wand];
  const dist = (x - w.a[0]) * w.n[0] + (y - w.a[1]) * w.n[1];
  const kn = clamp(s.kniestock, 0.3, H), t = Math.max(0.2, s.tiefe);
  return dist >= t ? H : kn + (H - kn) * Math.max(0, dist) / t;
}
/* Achsen eines Objekts */
function achsen(o) {
  const t = o.rot * Math.PI / 180;
  const u = [Math.cos(t), Math.sin(t)];
  const b = [Math.sin(t), -Math.cos(t)];      // Rückseite zeigt hierhin (zur Wand)
  return { u, b, f: [-b[0], -b[1]] };
}
function ecken(o) {
  const { u, b } = achsen(o), hw = o.w / 2, hd = o.d / 2;
  return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([su, sb]) => [o.x + u[0] * hw * su + b[0] * hd * sb, o.y + u[1] * hw * su + b[1] * hd * sb]);
}
function rueckMitte(o) { const { b } = achsen(o); return [o.x + b[0] * o.d / 2, o.y + b[1] * o.d / 2]; }

/* Einrasten an Wand oder Vorwand-Front */
function einrastLinien(plan, ohneId) {
  const W = waende(plan.raum);
  const linien = W.map(w => ({ a: w.a, dir: w.dir, n: w.n, len: w.len, wand: w.i }));
  plan.objekte.forEach(v => {
    if (!WANDARTIG[v.typ] || v.id === ohneId) return;
    const { u, f, b } = achsen(v);
    const a = [v.x + f[0] * v.d / 2 - u[0] * v.w / 2, v.y + f[1] * v.d / 2 - u[1] * v.w / 2];
    linien.push({ a, dir: u, n: f, len: v.w, vorwand: v.id });
    if (v.typ === "innenwand") {
      // Rückseite der Innenwand: gleiche Linie in Gegenrichtung
      const a2 = [v.x + b[0] * v.d / 2 + u[0] * v.w / 2, v.y + b[1] * v.d / 2 + u[1] * v.w / 2];
      linien.push({ a: a2, dir: [-u[0], -u[1]], n: b, len: v.w, vorwand: v.id });
    }
  });
  return linien;
}
function einrasten(plan, o, weit) {
  if (o.typ === "innenwand") return false;
  const linien = einrastLinien(plan, o.id).filter(l => !(o.typ === "vorwand" && l.vorwand));
  let best = null;
  for (const l of linien) {
    const dx = o.x - l.a[0], dy = o.y - l.a[1];
    const along = dx * l.dir[0] + dy * l.dir[1];
    const dist = dx * l.n[0] + dy * l.n[1];
    if (along < -0.1 || along > l.len + 0.1 || dist < -0.15) continue;
    const score = Math.abs(dist - o.d / 2);
    if (score < (weit ? 9 : 0.30) && (!best || score < best.score)) best = { l, along, score };
  }
  if (!best) return false;
  const { l } = best;
  const b = [-l.n[0], -l.n[1]];
  o.rot = ((Math.round(Math.atan2(b[0], -b[1]) * 180 / Math.PI / 90) * 90) % 360 + 360) % 360;
  const along = l.len >= o.w ? clamp(best.along, o.w / 2, l.len - o.w / 2) : l.len / 2;
  o.x = l.a[0] + l.dir[0] * along + l.n[0] * o.d / 2;
  o.y = l.a[1] + l.dir[1] * along + l.n[1] * o.d / 2;
  return true;
}
function frei(plan, o) {
  const poly = polygon(plan.raum);
  const cx = plan.raum.laenge / 2, cy = plan.raum.breite / 2;
  const drin = ecken(o).every(([x, y]) => innen(poly, x + Math.sign(cx - x) * 0.006, y + Math.sign(cy - y) * 0.006));
  return drin && !plan.objekte.some(p => p !== o && !WANDARTIG[p.typ] && !WANDARTIG[o.typ] && ueberlappen(o, p))
    && !(o.typ === "vorwand" && plan.objekte.some(p => p !== o && p.typ !== "vorwand" && ueberlappen(o, p) && vorwandHinter(plan, p) !== o));
}
function platziere(plan, o) {
  const linien = einrastLinien(plan, o.id).filter(l => l.wand != null || o.typ !== "vorwand");
  for (const l of linien) {
    if (l.len < o.w) continue;
    const b = [-l.n[0], -l.n[1]];
    const rot = ((Math.round(Math.atan2(b[0], -b[1]) * 180 / Math.PI / 90) * 90) % 360 + 360) % 360;
    for (let a = o.w / 2; a <= l.len - o.w / 2 + 1e-6; a += 0.05) {
      o.rot = rot;
      o.x = l.a[0] + l.dir[0] * a + l.n[0] * o.d / 2; o.y = l.a[1] + l.dir[1] * a + l.n[1] * o.d / 2;
      if (frei(plan, o)) return true;
    }
  }
  einrasten(plan, o, true);
  return false;
}
function neuEinrasten(plan) {
  const vw = plan.objekte.filter(o => o.typ === "vorwand"), rest = plan.objekte.filter(o => o.typ !== "vorwand" && o.typ !== "innenwand");
  const davor = new Map(rest.map(o => [o, vorwandHinter(plan, o)]));
  vw.forEach(v => { const x = v.x, y = v.y; einrasten(plan, v, true); if (!frei(plan, v)) platziere(plan, v); const dx = v.x - x, dy = v.y - y; rest.forEach(o => { if (davor.get(o) === v) { o.x += dx; o.y += dy; o.rot = v.rot; } }); });
  rest.forEach(o => { einrasten(plan, o, true); if (!frei(plan, o)) platziere(plan, o); });
}
/* Abstand von der Objektachse zu den Wänden links und rechts (Achsmaß) */
function strahl(poly, p, d) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den;
    const s = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.min(best, t);
  }
  return best;
}
function achsmasse(plan, o) {
  const poly = polygon(plan.raum), { u, b } = achsen(o);
  const p = [o.x + b[0] * (o.d / 2 - 0.02), o.y + b[1] * (o.d / 2 - 0.02)];
  return { links: strahl(poly, p, [-u[0], -u[1]]), rechts: strahl(poly, p, u), p, u };
}
function ueberlappen(a, b) {
  // Achsparallele Objekte (0/90/180/270°) – Bounding-Box-Test reicht
  const bb = o => { const e = ecken(o); const xs = e.map(q => q[0]), ys = e.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const A = bb(a), B = bb(b);
  return A[0] < B[2] - 0.01 && B[0] < A[2] - 0.01 && A[1] < B[3] - 0.01 && B[1] < A[3] - 0.01;
}
function hinweise(plan) {
  const out = [], poly = polygon(plan.raum), ob = plan.objekte;
  for (let i = 0; i < ob.length; i++) {
    const o = ob[i];
    if (ecken(o).some(([x, y]) => !innen(poly, x + (x < plan.raum.laenge / 2 ? 0.005 : -0.005), y + (y < plan.raum.breite / 2 ? 0.005 : -0.005)))) out.push(`${TYPEN[o.typ].name} ragt aus dem Raum.`);
    for (let j = i + 1; j < ob.length; j++) {
      const p = ob[j];
      if (WANDARTIG[o.typ] || WANDARTIG[p.typ]) continue;
      if (ueberlappen(o, p)) out.push(`${TYPEN[o.typ].name} und ${TYPEN[p.typ].name} überschneiden sich.`);
    }
    if (o.typ === "innenwand") continue;
    if (o.typ === "dusche") { const h = deckeBei(plan.raum, waende(plan.raum), o.x, o.y); if (h < 2.0) out.push(`Dusche unter der Dachschräge: in der Duschmitte nur ${fmtCm(h)} Raumhöhe.`); }
    if (o.typ === "wc" && !vorwandHinter(plan, o)) out.push("Wand-WC ohne Vorwand: Spülkasten und Abwasser brauchen eine Vorwand oder Wandaussparung.");
  }
  return out;
}
/* Barrierefreiheit nach DIN 18040-2 (rollstuhlgerecht „R“) – vereinfachte Prüfung */
function feldVor(o, tiefe = 1.5, breite = 1.5, versatz = 0) {
  const { f, u } = achsen(o), m = o.x + f[0] * (o.d / 2 + tiefe / 2) + u[0] * versatz, n = o.y + f[1] * (o.d / 2 + tiefe / 2) + u[1] * versatz;
  return { x: m, y: n, rot: o.rot, w: breite, d: tiefe };
}
function bfStufe(plan) { return plan.barrierefrei === "B" ? "B" : plan.barrierefrei ? "R" : null; }
function feldSeite(o, sg, breite = 0.9, tiefe = 0.7) {
  const { u, b } = achsen(o), rm = rueckMitte(o);
  const off = o.w / 2 + breite / 2;
  return { x: rm[0] + u[0] * off * sg - b[0] * tiefe / 2, y: rm[1] + u[1] * off * sg - b[1] * tiefe / 2, rot: o.rot, w: breite, d: tiefe };
}
function feldFrei(plan, feld, ausser) {
  const poly = polygon(plan.raum);
  const drin = ecken(feld).every(([x, y]) => innen(poly, x + (x < plan.raum.laenge / 2 ? 0.01 : -0.01), y + (y < plan.raum.breite / 2 ? 0.01 : -0.01)));
  const teile = [];
  plan.objekte.forEach(p => {
    if (p === ausser || (p.typ === "dusche" && p.opt.bodengleich !== false) || p.typ === "heizkoerper") return;
    const dg = p.typ === "innenwand" ? (p.opt.durchgang || 0) : 0;
    if (dg > 0.2) {
      // Innenwand mit Durchgang: nur die festen Wandstücke sind Hindernis
      const { u } = achsen(p), dp = clamp(p.opt.dpos ?? (p.w - dg) / 2, 0, Math.max(0, p.w - dg));
      [[-p.w / 2, -p.w / 2 + dp], [-p.w / 2 + dp + dg, p.w / 2]].forEach(([a0, a1]) => {
        if (a1 - a0 < 0.01) return;
        const m = (a0 + a1) / 2;
        teile.push({ ...p, x: p.x + u[0] * m, y: p.y + u[1] * m, w: a1 - a0, _echt: p });
      });
    } else teile.push(p);
  });
  const h = teile.find(p => ueberlappen(feld, p)), hindernis = h && (h._echt || h);
  return { drin, hindernis };
}
function barrierePruefung(plan) {
  const ok = [], fehlt = [], felder = [];
  const r = plan.raum, wc = plan.objekte.filter(o => o.typ === "wc"), wt = plan.objekte.filter(o => o.typ === "waschtisch"), du = plan.objekte.filter(o => o.typ === "dusche");
  const R = bfStufe(plan) === "R", bf = R ? 1.5 : 1.2, bfT = R ? "150 × 150" : "120 × 120", tb = R ? 0.9 : 0.8;
  const tueren = r.tueren || [];
  if (!tueren.length) fehlt.push("Keine Tür eingetragen.");
  tueren.forEach((t, i) => (t.breite >= tb - 0.001 ? ok : fehlt).push(`Tür ${i + 1}: lichte Breite ${fmtCm(t.breite)} (mind. ${fmtCm(tb)}, nach außen aufschlagend oder Schiebetür).`));
  const pruefeFeld = (o, name) => {
    // Fläche darf seitlich versetzt liegen, solange das Objekt davor bleibt
    const spiel = Math.max(0, (bf - o.w) / 2);
    let best = null;
    suche: for (let v = 0; v <= spiel + 1e-9; v += 0.05) for (const sg of v ? [-1, 1] : [1]) {
      const f = feldVor(o, bf, bf, sg * v), e = feldFrei(plan, f, o);
      if (e.drin && !e.hindernis) { best = { f, e }; break suche; }
      if (!best) best = { f, e };
    }
    const { f, e } = best, gut = e.drin && !e.hindernis;
    felder.push({ ...f, gut, txt: bfT });
    if (gut) ok.push(`Bewegungsfläche ${bfT} cm vor ${name} frei.`);
    else fehlt.push(`Bewegungsfläche ${bfT} cm vor ${name} ${!e.drin ? "passt nicht in den Raum" : "wird von " + TYPEN[e.hindernis.typ].name + " eingeschränkt"}.`);
  };
  wc.forEach(o => {
    pruefeFeld(o, "dem WC");
    if (!R) { const h = Math.round(mass(o, "ok") * 100); (h >= 46 && h <= 48 ? ok : fehlt).push(`WC-Sitzhöhe ${h} cm (empfohlen 46–48 cm inkl. Sitz), Stützgriffe vorsehen.`); return; }
    const seiten = [-1, 1].map(sg => { const f = feldSeite(o, sg), e = feldFrei(plan, f, o); return { f, gut: e.drin && !e.hindernis }; });
    seiten.forEach(x => felder.push({ ...x.f, gut: x.gut, seite: true }));
    const n = seiten.filter(x => x.gut).length;
    if (n >= 1) ok.push(`WC: ${n === 2 ? "beidseitig" : "einseitig"} 90 × 70 cm Bewegungsfläche zum Umsetzen${n === 1 ? " (andere Seite mind. 30 cm zur Wand)" : ""}.`);
    else fehlt.push("WC: seitlich fehlt die Bewegungsfläche 90 × 70 cm zum Umsetzen aus dem Rollstuhl.");
    const h = Math.round(mass(o, "ok") * 100); (h >= 46 && h <= 48 ? ok : fehlt).push(`WC-Sitzhöhe ${h} cm (46–48 cm inkl. Sitz).`);
    if (o.d < 0.68) fehlt.push(`WC-Tiefe ${fmtCm(o.d)}: für Rollstuhlnutzer 70 cm Tiefe (Vorderkante bis Rückwand) vorsehen.`); else ok.push(`WC-Tiefe ${fmtCm(o.d)} (70 cm).`);
  });
  wt.forEach(o => {
    pruefeFeld(o, "dem Waschtisch");
    const h = Math.round(mass(o, "ok") * 100); (h <= 80 ? ok : fehlt).push(`Waschtisch-Oberkante ${h} cm (max. 80 cm, unterfahrbar, Unterputz- oder Flachaufputzsiphon).`);
    if (o.opt.unterschrank !== false) fehlt.push("Waschtisch mit Unterschrank: für Unterfahrbarkeit ohne Unterschrank planen.");
  });
  du.forEach(o => {
    const bg = o.opt.bodengleich !== false, gr = Math.min(o.w, o.d) >= bf - 0.005;
    (bg && gr ? ok : fehlt).push(`Dusche ${fmtCm(o.w)} × ${fmtCm(o.d)}${bg ? ", bodengleich" : ", nicht bodengleich"} (mind. ${bfT} cm bodengleich, Klappsitz 46–48 cm, Stützgriffe).`);
  });
  if (!du.length) fehlt.push(`Keine Dusche: bodengleiche Dusche ${bfT} cm vorsehen.`);
  return { ok, fehlt, felder };
}
function barrierePanel() {
  if (!plan.barrierefrei) return "";
  const b = barrierePruefung(plan);
  return `<div class="stapel p3barriere">
    <h2 style="margin-top:6px">${bfStufe(plan) === "R" ? "Rollstuhlgerecht nach DIN 18040-2 (R)" : "Barrierefrei nach DIN 18040-2"}</h2>
    <ul class="p3pruef">${b.fehlt.map(t => `<li class="nein">${esc(t)}</li>`).join("")}${b.ok.map(t => `<li class="ja">${esc(t)}</li>`).join("")}</ul>
    <p class="leise" style="margin:0">Vereinfachte Prüfung der Bewegungsflächen und Höhen. Ersetzt keine Fachplanung. Haltegriffe, Notruf und Beleuchtung im Detail prüfen.</p>
  </div>`;
}
function vorwandHinter(plan, o) {
  const rm = rueckMitte(o);
  return plan.objekte.find(v => {
    if (v.typ !== "vorwand") return false;
    const { u, f } = achsen(v);
    const front = [v.x + f[0] * v.d / 2, v.y + f[1] * v.d / 2];
    const along = (rm[0] - front[0]) * u[0] + (rm[1] - front[1]) * u[1];
    const dist = (rm[0] - front[0]) * f[0] + (rm[1] - front[1]) * f[1];
    return Math.abs(dist) < 0.03 && Math.abs(along) <= v.w / 2;
  });
}

/* ====================================================================== */
/* Leitungsführung                                                          */
/* ====================================================================== */
/* Umfang des Raums als Parameter s. Leitungen laufen 8 cm vor der Wand (in der Vorwand / im Schlitz). */
function umfang(plan) {
  const W = waende(plan.raum);
  let s = 0; const segs = W.map(w => { const g = { ...w, s0: s }; s += w.len; return g; });
  return { segs, P: s };
}
function sAufUmfang(U, x, y) {
  let best = null;
  for (const g of U.segs) {
    const t = clamp((x - g.a[0]) * g.dir[0] + (y - g.a[1]) * g.dir[1], 0, g.len);
    const px = g.a[0] + g.dir[0] * t, py = g.a[1] + g.dir[1] * t;
    const d = Math.hypot(x - px, y - py);
    if (!best || d < best.d) best = { d, s: g.s0 + t, px, py };
  }
  return best;
}
function punktAufUmfang(U, s, abst) {
  s = ((s % U.P) + U.P) % U.P;
  for (const g of U.segs) if (s <= g.s0 + g.len + 1e-9) {
    const t = s - g.s0;
    return [g.a[0] + g.dir[0] * t + g.n[0] * abst, g.a[1] + g.dir[1] * t + g.n[1] * abst];
  }
  return [0, 0];
}
function leitungen(plan) {
  const U = umfang(plan), W = waende(plan.raum);
  const sw = W[clamp(plan.strang.wand, 0, W.length - 1)];
  const sPos = clamp(plan.strang.pos, 0, sw.len);
  const sStrang = U.segs[sw.i].s0 + sPos;
  const ABST = 0.08;
  const laeufe = { kw: [], ww: [], aw50: [], aw100: [] };   // Intervalle auf dem Umfang
  const stiche = [];                                         // senkrechte/waagerechte Einzelstücke {m, pts:[[x,h,y],...]}
  const anschl = [];
  const H_KW = 0.30, H_WW = 0.36, H_AW = 0.06, GEF = 0.02;

  const kurz = (a, b) => { // kürzester Weg auf dem Umfang von a nach b: [start, länge, richtung]
    let d = ((b - a) % U.P + U.P) % U.P;
    return d <= U.P / 2 ? { von: a, len: d, dir: 1 } : { von: a, len: U.P - d, dir: -1 };
  };
  for (const o of plan.objekte) {
    if (!NASS[o.typ]) continue;
    const rm = rueckMitte(o);
    const hit = sAufUmfang(U, rm[0], rm[1]);
    const weg = kurz(hit.s, sStrang);
    const wandP = punktAufUmfang(U, hit.s, ABST);
    const medien = o.typ === "wc" ? ["kw", "aw100"] : o.typ === "waschmaschine" ? ["kw", "aw50"] : ["kw", "ww", "aw50"];
    const armH = { wc: 0.80, waschtisch: mass(o, "zl"), dusche: mass(o, "arm") - 0.05, wanne: mass(o, "arm") - 0.05, waschmaschine: mass(o, "zl") }[o.typ];
    const awH = { wc: mass(o, "aw"), waschtisch: mass(o, "aw"), waschmaschine: mass(o, "aw") }[o.typ];
    medien.forEach(m => laeufe[m].push(weg));
    // Steigleitungen am Objekt
    const fall = H_AW + GEF * weg.len;
    stiche.push({ m: "kw", pts: [[wandP[0], H_KW, wandP[1]], [wandP[0], armH, wandP[1]]] });
    if (medien.includes("ww")) { const q = punktAufUmfang(U, hit.s + 0.06 * (weg.dir || 1), ABST); stiche.push({ m: "ww", pts: [[q[0], H_WW, q[1]], [q[0], armH, q[1]]] }); }
    const awm = medien.includes("aw100") ? "aw100" : "aw50";
    if (awH != null) stiche.push({ m: awm, pts: [[wandP[0], fall, wandP[1]], [wandP[0], awH, wandP[1]]] });
    else {
      // Bodenablauf (Dusche/Wanne): unter dem Estrich zur Wand
      const ab = o.typ === "dusche" ? [o.x, o.y] : (() => { const { u } = achsen(o); return [o.x - u[0] * (o.w / 2 - 0.25), o.y - u[1] * (o.w / 2 - 0.25)]; })();
      const h0 = fall + GEF * Math.hypot(ab[0] - wandP[0], ab[1] - wandP[1]);
      stiche.push({ m: awm, pts: [[ab[0], h0 - 0.12, ab[1]], [wandP[0], fall - 0.12, wandP[1]], [wandP[0], fall, wandP[1]]], unterBoden: true });
    }
    anschl.push({ o, weg, fall });
  }
  // Vereinigung der Intervalle je Medium (auf dem Umfang, mit Überlauf)
  const segmente = {};
  for (const m in laeufe) {
    const marks = new Array(Math.ceil(U.P / 0.02) + 1).fill(0);
    laeufe[m].forEach(w => {
      const n = Math.round(w.len / 0.02);
      for (let k = 0; k < n; k++) { const s = w.von + w.dir * (k + 0.5) * 0.02; marks[Math.floor((((s % U.P) + U.P) % U.P) / 0.02)] = 1; }
    });
    segmente[m] = marks;
  }
  const hoehe = { kw: () => H_KW, ww: () => H_WW, aw50: s => H_AW + GEF * Math.min(kurz(s, sStrang).len, U.P), aw100: s => H_AW + 0.03 + GEF * kurz(s, sStrang).len };
  // Linienzüge erzeugen
  const zuege = [];
  for (const m in segmente) {
    const mk = segmente[m], n = mk.length - 1;
    let k = 0;
    while (k < n) {
      if (!mk[k]) { k++; continue; }
      let e = k; while (e < n && mk[e]) e++;
      const pts = [];
      const off = m === "ww" ? ABST + 0.03 : m.startsWith("aw") ? ABST + 0.02 : ABST;
      for (let s = k * 0.02; s <= e * 0.02 + 1e-9; s += 0.02) { const p = punktAufUmfang(U, s, off); pts.push([p[0], hoehe[m](s), p[1]]); }
      zuege.push({ m, pts });
      k = e;
    }
  }
  // Längen
  const laenge = { kw: 0, ww: 0, aw50: 0, aw100: 0 };
  const plus = (m, pts) => { for (let i = 1; i < pts.length; i++) laenge[m] += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); };
  zuege.forEach(z => plus(z.m, z.pts)); stiche.forEach(z => plus(z.m, z.pts));
  const strangP = punktAufUmfang(U, sStrang, 0.15);
  const maxFall = anschl.reduce((m, a) => Math.max(m, a.fall), 0);
  return { zuege, stiche, laenge, strangP, maxFall, anzahl: anschl.length };
}

/* ====================================================================== */
/* WebGL-Renderer                                                           */
/* ====================================================================== */
const VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec2 aUv;
uniform mat4 uVP;
out vec3 vPos; out vec3 vNor; out vec2 vUv;
void main(){ vPos=aPos; vNor=aNor; vUv=aUv; gl_Position=uVP*vec4(aPos,1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNor; in vec2 vUv;
uniform vec3 uColor; uniform vec3 uGrout; uniform vec2 uTile; uniform int uMode; uniform float uAlpha; uniform float uSpec; uniform vec3 uCam;
uniform vec4 uWalls[24]; uniform int uNW; uniform float uH; uniform vec4 uWin; uniform vec3 uWinN;
out vec4 o;
float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){
  vec3 c=uColor; float a=uAlpha; float kante=1.0;
  if(uMode==1){ // Fliese mit Fuge und leichter Kantenschattierung
    vec2 t=vUv/uTile; vec2 f=fract(t); vec2 g=min(f,1.0-f)*uTile;
    float m=min(g.x,g.y);
    float fu=1.0-smoothstep(0.0012,0.0032,m);
    kante=0.93+0.07*smoothstep(0.003,0.012,m);
    c=mix(c*(0.96+0.06*h21(floor(t))),uGrout,fu);
  } else if(uMode==2){ // Holzdielen
    vec2 t=vUv/vec2(1.20,0.20); t.x+=h21(vec2(floor(t.y),3.0))*0.9;
    vec2 f=fract(t); vec2 cell=floor(t);
    float v=0.85+0.22*h21(cell); float grain=0.05*sin(vUv.x*55.0+h21(cell)*20.0+sin(vUv.y*90.0)*1.5)+0.02*sin(vUv.x*210.0+h21(cell)*7.0);
    c=c*(v+grain);
    float fu=1.0-smoothstep(0.002,0.004,min(min(f.y,1.0-f.y)*0.20,min(f.x,1.0-f.x)*1.20));
    c=mix(c,c*0.55,fu);
  } else if(uMode==4){ // Kontaktschatten
    float d=length(vUv-0.5)*2.0; a=uAlpha*(1.0-smoothstep(0.30,1.0,d)); c=vec3(0.0);
    o=vec4(c,a*1.15); return;
  }
  if(max(c.r,max(c.g,c.b))>1.05){ o=vec4(min(c,vec3(1.0)),a); return; } // selbstleuchtend (LED, Decke)
  vec3 n=normalize(vNor); if(!gl_FrontFacing) n=-n;
  vec3 V=normalize(uCam-vPos);
  vec3 lin=pow(max(c,vec3(0.0)),vec3(2.2));

  // Umgebungsverdeckung an Raumkanten (Boden, Decke, Wandecken)
  vec2 p=vPos.xz; float dW=10.0;
  for(int i=0;i<24;i++){ if(i>=uNW) break;
    vec2 A=uWalls[i].xy, B=uWalls[i].zw, ab=B-A; float tt=clamp(dot(p-A,ab)/max(dot(ab,ab),1e-5),0.0,1.0);
    vec2 en=normalize(vec2(-ab.y,ab.x));
    if(abs(n.y)<0.5 && abs(dot(n.xz,en))>0.9) continue;
    dW=min(dW,length(p-(A+ab*tt)));
  }
  float ao;
  if(n.y>0.5 && vPos.y<0.02) ao=mix(0.42,1.0,smoothstep(0.0,0.55,dW));
  else ao=(0.55+0.45*smoothstep(0.0,0.5,vPos.y))*(0.75+0.25*smoothstep(0.0,0.4,uH-vPos.y))*(0.6+0.4*smoothstep(0.0,0.45,dW));

  // Licht: Himmel/Boden-Umgebung, gerichtetes Hauptlicht, Fensterlicht
  vec3 L=normalize(vec3(0.35,1.0,0.55));
  float hemi=0.5+0.5*n.y;
  vec3 amb=mix(vec3(0.27,0.25,0.23),vec3(0.60,0.62,0.66),hemi);
  float dif=max(dot(n,L),0.0)*0.42;
  vec3 licht=amb+vec3(dif);
  if(uWin.w>0.5){
    vec3 wl=uWin.xyz-vPos; float dist=length(wl); vec3 ld=wl/max(dist,1e-3);
    float vorn=step(0.0,dot(vPos-uWin.xyz,uWinN)+0.02);
    float durch=max(dot(-ld,uWinN),0.0);
    licht+=vec3(1.0,0.96,0.88)*max(dot(n,ld),0.0)*durch*vorn*1.25/(1.0+dist*dist*0.45);
  }
  vec3 col=lin*licht*ao*kante;

  // Glanz und Spiegelungen
  vec3 H=normalize(L+V);
  float sp=pow(max(dot(n,H),0.0),uSpec>0.6?90.0:28.0)*uSpec*0.6;
  float fr=pow(1.0-max(dot(n,V),0.0),5.0);
  vec3 R=reflect(-V,n);
  vec3 env=mix(vec3(0.16,0.15,0.14),vec3(0.95,0.96,0.98),smoothstep(-0.3,0.7,R.y));
  if(uSpec>0.6 && uMode!=3) col=mix(col,env*mix(vec3(1.0),lin*1.6,0.35),0.6)*ao;
  else col+=env*fr*uSpec*0.35*ao;
  col+=vec3(sp)*ao;
  if(uMode==3){ col=mix(col,env,fr*0.6); a=uAlpha+fr*0.3; }
  col=aces(col*1.05);
  o=vec4(pow(col,vec3(1.0/2.2)),a);
}`;

class Mesh {
  constructor(mat) { this.mat = mat; this.p = []; this.n = []; this.t = []; }
  tri(a, b, c, n, ta, tb, tc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (!n) { const l = Math.hypot(cx, cy, cz) || 1; n = [cx / l, cy / l, cz / l]; }
    else if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { [b, c] = [c, b]; [tb, tc] = [tc, tb]; }
    this.p.push(...a, ...b, ...c); this.n.push(...n, ...n, ...n);
    this.t.push(...(ta || [0, 0]), ...(tb || [0, 0]), ...(tc || [0, 0]));
  }
  quad(a, b, c, d, n, ta, tb, tc, td) { this.tri(a, b, c, n, ta, tb, tc); this.tri(a, c, d, n, ta, tc, td); }
}
/* Box in Objekt-Koordinaten (lx,ly,lz) mit Transformation T */
function box(m, T, x0, y0, z0, x1, y1, z1, uvScale) {
  const P = (x, y, z) => T(x, y, z);
  const N = (x, y, z) => T.dir(x, y, z);
  const uv = uvScale ? (a, b) => [a, b] : () => [0, 0];
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(q => P(...q));
  m.quad(v[0], v[1], v[2], v[3], N(0, 0, -1), uv(x0, y0), uv(x1, y0), uv(x1, y1), uv(x0, y1));
  m.quad(v[5], v[4], v[7], v[6], N(0, 0, 1), uv(x1, y0), uv(x0, y0), uv(x0, y1), uv(x1, y1));
  m.quad(v[4], v[0], v[3], v[7], N(-1, 0, 0), uv(z1, y0), uv(z0, y0), uv(z0, y1), uv(z1, y1));
  m.quad(v[1], v[5], v[6], v[2], N(1, 0, 0), uv(z0, y0), uv(z1, y0), uv(z1, y1), uv(z0, y1));
  m.quad(v[3], v[2], v[6], v[7], N(0, 1, 0), uv(x0, z0), uv(x1, z0), uv(x1, z1), uv(x0, z1));
  m.quad(v[4], v[5], v[1], v[0], N(0, -1, 0), uv(x0, z1), uv(x1, z1), uv(x1, z0), uv(x0, z0));
}
/* Superellipsoid (abgerundete Keramik) */
function blob(m, T, cx, cy, cz, rx, ry, rz, e1, e2, nur) {
  const S = 22, R = 14;
  const sg = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
  const pt = (i, j) => {
    const th = -Math.PI / 2 + Math.PI * j / R, ph = -Math.PI + 2 * Math.PI * i / S;
    const ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(ph), sp = Math.sin(ph);
    const x = rx * sg(ct, e1) * sg(cp, e2), y = ry * sg(st, e1), z = rz * sg(ct, e1) * sg(sp, e2);
    const nx = sg(ct, 2 - e1) * sg(cp, 2 - e2) / rx, ny = sg(st, 2 - e1) / ry, nz = sg(ct, 2 - e1) * sg(sp, 2 - e2) / rz;
    const l = Math.hypot(nx, ny, nz) || 1;
    return { p: T(cx + x, cy + y, cz + z), n: T.dir(nx / l, ny / l, nz / l) };
  };
  for (let j = (nur === "oben" ? R / 2 : 0); j < R; j++) for (let i = 0; i < S; i++) {
    const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
    const n = [(a.n[0] + c.n[0]) / 2, (a.n[1] + c.n[1]) / 2, (a.n[2] + c.n[2]) / 2];
    m.quad(a.p, b.p, c.p, d.p, n);
  }
}
function rohr(m, a, b, r) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
  if (L < 1e-4) return;
  const z = d.map(v => v / L);
  const hlp = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let x = [hlp[1] * z[2] - hlp[2] * z[1], hlp[2] * z[0] - hlp[0] * z[2], hlp[0] * z[1] - hlp[1] * z[0]];
  const lx = Math.hypot(...x); x = x.map(v => v / lx);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const S = 10;
  for (let i = 0; i < S; i++) {
    const t0 = 2 * Math.PI * i / S, t1 = 2 * Math.PI * (i + 1) / S;
    const n0 = [0, 1, 2].map(k => x[k] * Math.cos(t0) + y[k] * Math.sin(t0));
    const n1 = [0, 1, 2].map(k => x[k] * Math.cos(t1) + y[k] * Math.sin(t1));
    const p = (base, n) => [base[0] + n[0] * r, base[1] + n[1] * r, base[2] + n[2] * r];
    const nm = [0, 1, 2].map(k => (n0[k] + n1[k]) / 2);
    m.quad(p(a, n0), p(a, n1), p(b, n1), p(b, n0), nm);
  }
}

/* Transformation für Objekte: lokale x = Breite (u), z = nach vorn (f), Ursprung = Rückseite Mitte am Boden */
function objektT(o) {
  const { u, b, f } = achsen(o);
  const ox = o.x + b[0] * o.d / 2, oz = o.y + b[1] * o.d / 2;
  const T = (x, y, z) => [ox + u[0] * x + f[0] * z, y, oz + u[1] * x + f[1] * z];
  T.dir = (x, y, z) => [u[0] * x + f[0] * z, y, u[1] * x + f[1] * z];
  return T;
}

function baueSzene(plan, ansicht) {
  const r = plan.raum, W = waende(r), poly = polygon(r), g = plan.gestaltung;
  const inst = ansicht === "installateur";
  const meshes = [];
  const M = (props) => { const m = new Mesh(props); meshes.push(m); return m; };
  const wf = WANDFLIESEN[g.wand] || WANDFLIESEN.weiss, bo = BOEDEN[g.boden] || BOEDEN.eiche;
  const arm = ARMATUREN[g.armatur] || ARMATUREN.chrom, mb = MOEBEL[g.moebel] || MOEBEL.eiche;
  const wandAlpha = inst ? 0.28 : 1;
  const nass = g.fliesenhoehe === "nass";
  const nurDusche = g.fliesenhoehe === "dusche" || nass;
  // Fliesenspiegel hinter Waschtisch und WC (Modus "nass"): Breite + 10 cm je Seite, bis 1,20 m
  const spiegelZonen = nass ? plan.objekte.filter(o => o.typ === "waschtisch" || (o.typ === "wc" && !vorwandHinter(plan, o))).map(o => { const e = ecken(o), rand = 0.1; return { x0: Math.min(...e.map(q => q[0])) - rand, x1: Math.max(...e.map(q => q[0])) + rand, y0: Math.min(...e.map(q => q[1])) - rand, y1: Math.max(...e.map(q => q[1])) + rand, o }; }) : [];
  const imSpiegel = (x, y) => spiegelZonen.some(z => x > z.x0 && x < z.x1 && y > z.y0 && y < z.y1);
  const fliesH = g.fliesenhoehe === "120" ? 1.20 : 99;
  const duschen = plan.objekte.filter(o => o.typ === "dusche");
  const imDuschbereich = (x, y) => duschen.some(o => { const e = ecken(o), xs = e.map(q => q[0]), ys = e.map(q => q[1]); return x > Math.min(...xs) - 0.06 && x < Math.max(...xs) + 0.06 && y > Math.min(...ys) - 0.06 && y < Math.max(...ys) + 0.06; });

  const wandM = M({ color: hex(wf.farbe), mode: 1, tile: [wf.w, wf.h], grout: hex(wf.fuge), alpha: wandAlpha, cull: true, spec: 0.15 });
  const putzM = M({ color: hex("#f2f1ee"), mode: 0, alpha: wandAlpha, cull: true, spec: 0 });
  const bodenA = inst ? 0.45 : 1;
  const bodenM = bo.art === "holz" ? M({ color: hex(bo.farbe), mode: 2, alpha: bodenA, spec: 0.1 }) : M({ color: hex(bo.farbe), mode: 1, tile: [bo.w, bo.h], grout: hex(bo.fuge), alpha: bodenA, spec: 0.12 });
  const deckeM = M({ color: [1.32, 1.32, 1.31], mode: 0, alpha: 1, cull: true, spec: 0 });
  const keramik = M({ color: hex("#fbfbfb"), mode: 0, alpha: 1, spec: 0.55, cull: true });
  const chrom = M({ color: hex(arm.farbe), mode: 0, alpha: 1, spec: arm.glanz, cull: true });
  const holz = M({ color: hex(mb.farbe), mode: 0, alpha: 1, spec: 0.12, cull: true });
  const glas = M({ color: hex("#cfe3ee"), mode: 3, alpha: 0.16, spec: 0.8, transparent: true });
  const weiss = M({ color: hex("#f6f6f4"), mode: 0, alpha: 1, spec: 0.2, cull: true });
  const dunkel = M({ color: hex("#3b3d40"), mode: 0, alpha: 1, spec: 0.3, cull: true });
  const schatten = M({ color: [0, 0, 0], mode: 4, alpha: 0.32, transparent: true });
  const fensterGlas = M({ color: hex("#bcd8ec"), mode: 3, alpha: 0.35, spec: 0.8, transparent: true });

  /* Boden und Decke als Raster über dem Grundriss */
  const xs = [...new Set(poly.map(p => p[0]))], ys = [...new Set(poly.map(p => p[1]))];
  const fein = (arr, step) => { const mn = Math.min(...arr), mx = Math.max(...arr), out = new Set(arr); for (let v = mn; v < mx; v += step) out.add(r2(v)); return [...out].sort((a, b) => a - b); };
  const gx = fein(xs, 0.1), gy = fein(ys, 0.1);
  for (let i = 0; i < gx.length - 1; i++) for (let j = 0; j < gy.length - 1; j++) {
    const x0 = gx[i], x1 = gx[i + 1], y0 = gy[j], y1 = gy[j + 1];
    if (!innen(poly, (x0 + x1) / 2, (y0 + y1) / 2)) continue;
    bodenM.quad([x0, 0, y0], [x1, 0, y0], [x1, 0, y1], [x0, 0, y1], [0, 1, 0], [x0, y0], [x1, y0], [x1, y1], [x0, y1]);
    const d = (x, y) => deckeBei(r, W, x, y);
    const a = [x0, d(x0, y0), y0], b = [x1, d(x1, y0), y0], c = [x1, d(x1, y1), y1], e = [x0, d(x0, y1), y1];
    deckeM.tri(a, b, c, [0, -1, 0]); deckeM.tri(a, c, e, [0, -1, 0]);
  }

  /* Wände: Innenseite in Spalten zerlegt (Tür, Fenster, Dachschräge) */
  W.forEach(w => {
    const brk = new Set([0, w.len]);
    const loecher = [];
    (r.tueren || []).filter(t => t.wand === w.i).forEach(t => { const p0 = clamp(t.pos, 0, Math.max(0, w.len - 0.4)), p1 = Math.min(w.len, p0 + t.breite); loecher.push({ u0: p0, u1: p1, v0: 0, v1: 2.01, art: "tuer" }); });
    alleFenster(r).filter(f => f.wand === w.i).forEach(f => { const p0 = clamp(f.pos, 0, w.len - 0.3), p1 = Math.min(w.len, p0 + f.breite); loecher.push({ u0: p0, u1: p1, v0: f.bruestung, v1: f.bruestung + f.hoehe, art: "fenster" }); });
    const topW = u => deckeBei(r, W, w.a[0] + w.dir[0] * u, w.a[1] + w.dir[1] * u);
    loecher.forEach(l => { brk.add(l.u0); brk.add(l.u1); l.v1 = Math.min(l.v1, Math.min(topW(l.u0), topW(l.u1)) - 0.05); if (l.v1 <= l.v0 + 0.1) l.weg = true; });
    for (let i = loecher.length - 1; i >= 0; i--) if (loecher[i].weg) loecher.splice(i, 1);
    // Knickpunkt der Schräge auf dieser Wand
    if (r.schraege && W[r.schraege.wand] && r.schraege.wand !== w.i) {
      const sw = W[r.schraege.wand];
      const d0 = (w.a[0] - sw.a[0]) * sw.n[0] + (w.a[1] - sw.a[1]) * sw.n[1];
      const dd = w.dir[0] * sw.n[0] + w.dir[1] * sw.n[1];
      if (Math.abs(dd) > 1e-6) { const u = (r.schraege.tiefe - d0) / dd; if (u > 0 && u < w.len) brk.add(u); }
    }
    for (let v = 0.1; v < w.len; v += 0.5) brk.add(r2(v));
    // Kanten der Duschbereiche als Fliesengrenze
    if (nurDusche) duschen.forEach(o => ecken(o).forEach(q => { const u = (q[0] - w.a[0]) * w.dir[0] + (q[1] - w.a[1]) * w.dir[1]; if (u > 0.001 && u < w.len - 0.001) brk.add(u); }));
    spiegelZonen.forEach(z => [[z.x0, z.y0], [z.x1, z.y1], [z.x0, z.y1], [z.x1, z.y0]].forEach(q => { const u = (q[0] - w.a[0]) * w.dir[0] + (q[1] - w.a[1]) * w.dir[1]; if (u > 0.001 && u < w.len - 0.001) brk.add(u); }));
    const us = [...brk].sort((a, b) => a - b);
    const P = (u, h) => [w.a[0] + w.dir[0] * u, h, w.a[1] + w.dir[1] * u];
    const top = u => deckeBei(r, W, w.a[0] + w.dir[0] * u, w.a[1] + w.dir[1] * u);
    const n3 = [w.n[0], 0, w.n[1]];
    for (let k = 0; k < us.length - 1; k++) {
      const u0 = us[k], u1 = us[k + 1]; if (u1 - u0 < 1e-4) continue;
      const um = (u0 + u1) / 2;
      const loch = loecher.find(l => um > l.u0 && um < l.u1);
      const bands = loch ? [[0, loch.v0], [loch.v1, 99]] : [[0, 99]];
      for (const [v0, v1] of bands) {
        if (v1 <= v0) continue;
        // geteilt in Fliesen- und Putzbereich
        let fH = fliesH;
        if (nurDusche) { const pm = P(um, 0), qx = pm[0] + w.n[0] * 0.05, qy = pm[2] + w.n[1] * 0.05; fH = imDuschbereich(qx, qy) ? 99 : imSpiegel(qx, qy) ? 1.2 : 0; }
        const teile = [[v0, Math.min(v1, fH), wandM], [Math.max(v0, fH), v1, putzM]];
        for (const [a0, a1, mat] of teile) {
          const t0 = Math.min(a1, top(u0)), t1 = Math.min(a1, top(u1));
          if (t0 <= a0 + 1e-4 && t1 <= a0 + 1e-4) continue;
          mat.quad(P(u0, a0), P(u1, a0), P(u1, Math.max(a0, t1)), P(u0, Math.max(a0, t0)), n3, [u0, a0], [u1, a0], [u1, Math.max(a0, t1)], [u0, Math.max(a0, t0)]);
        }
      }
      // Leibungen
      if (loch && !inst) {
        const t = 0.18, out = [-w.n[0] * t, 0, -w.n[1] * t];
        const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
        if (loch.art === "fenster") {
          const a = P(u0, loch.v0), b = P(u1, loch.v0);
          weiss.quad(a, b, add(b, out), add(a, out), [0, 1, 0]);
          const c = P(u0, loch.v1), d = P(u1, loch.v1);
          putzM.quad(c, add(c, out), add(d, out), d, [0, -1, 0]);
          // Fensterbank
          const fb = [-w.n[0] * -0.04, 0, -w.n[1] * -0.04];
          weiss.quad(add(P(u0 - 0.03, loch.v0 + 0.02), fb), add(P(u1 + 0.03, loch.v0 + 0.02), fb), add(P(u1 + 0.03, loch.v0 + 0.02), out), add(P(u0 - 0.03, loch.v0 + 0.02), out), [0, 1, 0]);
        }
      }
    }
    // Tür und Fenster selbst
    loecher.forEach(l => {
      const t = 0.18, inward = (p, d) => [p[0] - w.n[0] * d, p[1], p[2] - w.n[1] * d];
      // Seitliche Leibungen
      [l.u0, l.u1].forEach((u, si) => {
        const a = P(u, l.v0), b = P(u, Math.min(l.v1, top(u)));
        const nn = si === 0 ? [w.dir[0], 0, w.dir[1]] : [-w.dir[0], 0, -w.dir[1]];
        (l.art === "fenster" ? putzM : weiss).quad(a, inward(a, t), inward(b, t), b, nn);
      });
      if (l.art === "tuer") {
        // geschlossenes Türblatt
        const T = (u, h, d) => inward(P(u, h), d);
        weiss.quad(T(l.u0 + 0.02, 0.01, 0.06), T(l.u1 - 0.02, 0.01, 0.06), T(l.u1 - 0.02, 1.99, 0.06), T(l.u0 + 0.02, 1.99, 0.06), [w.n[0], 0, w.n[1]]);
        const gx0 = l.u1 - 0.12;
        rohr(chrom, T(gx0, 1.05, 0.02), T(gx0 - 0.13, 1.05, 0.02), 0.009);
        weiss.quad(P(l.u0, 2.01), P(l.u1, 2.01), inward(P(l.u1, 2.01), t), inward(P(l.u0, 2.01), t), [0, -1, 0]);
      } else if (!inst) {
        const T = (u, h) => inward(P(u, h), 0.12);
        fensterGlas.quad(T(l.u0, l.v0), T(l.u1, l.v0), T(l.u1, l.v1), T(l.u0, l.v1), [w.n[0], 0, w.n[1]]);
        const um = (l.u0 + l.u1) / 2;
        rohr(weiss, T(um, l.v0), T(um, l.v1), 0.022);
        [l.u0 + 0.02, l.u1 - 0.02].forEach(u => rohr(weiss, T(u, l.v0), T(u, l.v1), 0.022));
        rohr(weiss, T(l.u0, l.v1 - 0.02), T(l.u1, l.v1 - 0.02), 0.022);
        rohr(weiss, T(l.u0, l.v0 + 0.02), T(l.u1, l.v0 + 0.02), 0.022);
      }
    });
  });

  /* Objekte */
  for (const o of plan.objekte) {
    const T = objektT(o), hw = o.w / 2, d = o.d;
    // Kontaktschatten
    if (!WANDARTIG[o.typ]) {
      const s = schatten;
      const c = [[-hw - 0.08, -0.04], [hw + 0.08, -0.04], [hw + 0.08, d + 0.10], [-hw - 0.08, d + 0.10]].map(([x, z]) => T(x, 0.003, z));
      s.quad(c[0], c[1], c[2], c[3], [0, 1, 0], [0, 0], [1, 0], [1, 1], [0, 1]);
    }
    if (o.typ === "vorwand") {
      const h = Math.min(mass(o, "h"), deckeBei(r, W, o.x, o.y) - 0.002);
      const vm = inst ? M({ color: hex("#c9d3e6"), mode: 0, alpha: 0.35, transparent: true, spec: 0 }) : (h > fliesH && !nurDusche ? putzM : wandM);
      if (inst) {
        box(vm, T, -hw, 0, 0, hw, h, d);
        // Geberit-GIS-Rahmen andeuten
        const rahmen = M({ color: hex("#8c96a8"), mode: 0, alpha: 1, spec: 0.3, cull: true });
        [-hw + 0.03, hw - 0.03].forEach(x => box(rahmen, T, x - 0.02, 0, 0.03, x + 0.02, h, 0.07));
        box(rahmen, T, -hw, h - 0.04, 0.03, hw, h, 0.07);
        box(rahmen, T, -hw, 0, 0.03, hw, 0.04, 0.07);
      } else {
        const mm = new Mesh(vm.mat); // UVs in Metern für Fliesen
        const Tuv = T;
        const add = (a, b, c, dd, n, ta, tb, tc, td) => vm.quad(Tuv(...a), Tuv(...b), Tuv(...c), Tuv(...dd), T.dir(...n), ta, tb, tc, td);
        add([-hw, 0, d], [hw, 0, d], [hw, h, d], [-hw, h, d], [0, 0, 1], [-hw, 0], [hw, 0], [hw, h], [-hw, h]);
        add([-hw, 0, 0], [-hw, 0, d], [-hw, h, d], [-hw, h, 0], [-1, 0, 0], [0, 0], [d, 0], [d, h], [0, h]);
        add([hw, 0, d], [hw, 0, 0], [hw, h, 0], [hw, h, d], [1, 0, 0], [0, 0], [d, 0], [d, h], [0, h]);
        add([-hw, h, 0], [hw, h, 0], [hw, h, d], [-hw, h, d], [0, 1, 0], [-hw, 0], [hw, 0], [hw, d], [-hw, d]);
        void mm;
      }
    } else if (o.typ === "innenwand") {
      const h = Math.min(deckeBei(r, W, o.x, o.y), r.hoehe) - 0.002;
      const im = inst ? M({ color: hex("#c9d3e6"), mode: 0, alpha: 0.35, transparent: true, spec: 0 }) : wandM;
      const dg = o.opt.durchgang || 0, dp = clamp(o.opt.dpos ?? (o.w - dg) / 2, 0, Math.max(0, o.w - dg));
      const teile = dg > 0.2 ? [[-hw, -hw + dp, 0, h], [-hw + dp + dg, hw, 0, h], [-hw + dp, -hw + dp + dg, 2.01, h]] : [[-hw, hw, 0, h]];
      teile.forEach(([x0, x1, y0, y1]) => {
        if (x1 - x0 < 0.005 || y1 - y0 < 0.005) return;
        const q = (a, b, c, e, n, ta, tb, tc, te) => im.quad(T(...a), T(...b), T(...c), T(...e), T.dir(...n), ta, tb, tc, te);
        q([x0, y0, d], [x1, y0, d], [x1, y1, d], [x0, y1, d], [0, 0, 1], [x0, y0], [x1, y0], [x1, y1], [x0, y1]);
        q([x1, y0, 0], [x0, y0, 0], [x0, y1, 0], [x1, y1, 0], [0, 0, -1], [-x1, y0], [-x0, y0], [-x0, y1], [-x1, y1]);
        q([x0, y0, 0], [x0, y0, d], [x0, y1, d], [x0, y1, 0], [-1, 0, 0], [0, y0], [d, y0], [d, y1], [0, y1]);
        q([x1, y0, d], [x1, y0, 0], [x1, y1, 0], [x1, y1, d], [1, 0, 0], [0, y0], [d, y0], [d, y1], [0, y1]);
        if (y1 < h - 0.01 || true) q([x0, y1, 0], [x1, y1, 0], [x1, y1, d], [x0, y1, d], [0, 1, 0], [x0, 0], [x1, 0], [x1, d], [x0, d]);
        if (y0 > 0.01) q([x0, y0, d], [x1, y0, d], [x1, y0, 0], [x0, y0, 0], [0, -1, 0], [x0, 0], [x1, 0], [x1, d], [x0, d]);
      });
      if (dg > 0.2 && o.opt.schiebetuer && !inst) {
        // Schiebetür offen neben dem Durchgang, vor der Wand laufend, mit Laufschiene
        const links = dp >= dg - 0.05 || dp >= (o.w - dp - dg);
        const a0 = links ? -hw + dp - dg : -hw + dp + dg, a1 = a0 + dg, z0 = d + 0.015, z1 = d + 0.055;
        box(weiss, T, a0, 0.01, z0, a1, 2.06, z1);
        box(chrom, T, (links ? a0 + 0.06 : a1 - 0.08), 0.95, z1, (links ? a0 + 0.08 : a1 - 0.06), 1.15, z1 + 0.012);
        rohr(chrom, T(Math.min(a0, -hw + dp) - 0.05, 2.1, d + 0.035), T(Math.max(a1, -hw + dp + dg) + 0.05, 2.1, d + 0.035), 0.012);
      }
    } else if (o.typ === "wc") {
      const dy = mass(o, "ok") - 0.40, dp = mass(o, "dp");
      if (!inst) { box(keramik, T, -0.15, 0.25 + dy, 0, 0.15, 0.40 + dy, 0.12); }
      blob(keramik, T, 0, 0.32 + dy, 0.30, 0.175, 0.10, 0.24, 0.45, 0.75);
      blob(weiss, T, 0, 0.425 + dy, 0.30, 0.18, 0.012, 0.245, 0.2, 0.75);
      if (vorwandHinter(plan, o)) box(inst ? dunkel : weiss, T, -0.12, dp - 0.08, -0.004, 0.12, dp + 0.08, 0.004);
    } else if (o.typ === "waschtisch") {
      const dy = mass(o, "ok") - 0.85;
      if (o.opt.unterschrank !== false) box(holz, T, -hw + 0.01, 0.40 + dy, 0.0, hw - 0.01, 0.80 + dy, d - 0.03);
      blob(keramik, T, 0, 0.835 + dy, d / 2, hw, 0.045, d / 2, 0.25, 0.35);
      blob(M({ color: hex("#e8edf0"), mode: 0, alpha: 1, spec: 0.5, cull: true }), T, 0, 0.872 + dy, d / 2 + 0.03, hw - 0.07, 0.006, d / 2 - 0.10, 0.3, 0.5);
      rohr(chrom, T(0, 0.88 + dy, 0.07), T(0, 1.02 + dy, 0.07), 0.018);
      rohr(chrom, T(0, 1.01 + dy, 0.07), T(0, 1.01 + dy, 0.19), 0.011);
      rohr(chrom, T(0.0, 1.04 + dy, 0.05), T(0.0, 1.04 + dy, 0.10), 0.006);
      if (o.opt.spiegel !== false) {
        // einseitig: von hinten (ausgeblendete Wand) unsichtbar
        const sp = M({ color: hex("#c3d0d8"), mode: 3, alpha: 1, spec: 0.9, cull: true });
        // Bei halbhoher Vorwand hängt der Spiegel an der Wand dahinter, oberhalb der Ablage
        const vw = vorwandHinter(plan, o), vh = vw ? mass(vw, "h") : 0;
        let su = mass(o, "sp"), zs = 0.015;
        if (vw && vh < r.hoehe - 0.3) { zs = 0.015 - vw.d; su = Math.max(su, vh + 0.08); }
        const so = Math.min(su + 0.75, r.hoehe - 0.1);
        sp.quad(T(-hw, su, zs), T(hw, su, zs), T(hw, so, zs), T(-hw, so, zs), T.dir(0, 0, 1));
        if (!inst) { const led = M({ color: [1.25, 1.2, 1.05], mode: 0, alpha: 1, spec: 0, cull: true }); led.quad(T(-hw + 0.05, so + 0.025, zs + 0.005), T(hw - 0.05, so + 0.025, zs + 0.005), T(hw - 0.05, so + 0.04, zs + 0.005), T(-hw + 0.05, so + 0.04, zs + 0.005), T.dir(0, 0, 1)); }
      }
    } else if (o.typ === "dusche") {
      const bg = o.opt.bodengleich !== false, th = bg ? 0.006 : 0.05;
      box(M({ color: hex("#ecebe7"), mode: 0, alpha: 1, spec: 0.3, cull: true }), T, -hw, 0, 0, hw, th, d);
      box(dunkel, T, -0.05, th, d / 2 - 0.05, 0.05, th + 0.002, d / 2 + 0.05);
      const abt = o.opt.abtrennung || "glas";
      if (abt === "glas") {
        // Glaswand an der vorderen Kante: Walk-in (bis 1 m) oder über die ganze Länge
        const voll = o.opt.glas === "voll";
        const gl = voll ? o.w : Math.min(o.w - 0.35, 1.0);
        const g0 = T(hw - gl, th, d), g1 = T(hw, th, d), g2 = T(hw, 2.0, d), g3 = T(hw - gl, 2.0, d);
        glas.quad(g0, g1, g2, g3, T.dir(0, 0, 1));
        rohr(chrom, T(hw - gl, 2.0, d), T(hw, 2.0, d), 0.007);
        if (voll) {
          // Profile an beiden Enden, Stabilisierungsstange zur Wand an der Seite mit Wand
          rohr(chrom, T(-hw + 0.005, th, d), T(-hw + 0.005, 2.0, d), 0.006);
          rohr(chrom, T(hw - 0.005, th, d), T(hw - 0.005, 2.0, d), 0.006);
        } else rohr(chrom, T(hw - gl + 0.01, 2.0, d), T(hw - gl + 0.01, 2.0, 0.0), 0.007);
      } else if (abt === "vorhang") {
        // Vorhangstange an allen offenen Seiten, Vorhang zur Wandseite hin zusammengeschoben
        const anWand = (x, z) => {
          const p = T(x, 1.0, z);
          if (!innen(poly, p[0], p[2])) return true;
          return plan.objekte.some(v => WANDARTIG[v.typ] && v !== o && innen(ecken(v), p[0], p[2]));
        };
        const kanten = [
          { a: [-hw, 0], b: [-hw, d], offen: !anWand(-hw - 0.06, d / 2) },
          { a: [-hw, d], b: [hw, d], offen: !anWand(0, d + 0.06) },
          { a: [hw, d], b: [hw, 0], offen: !anWand(hw + 0.06, d / 2) },
        ];
        const hS = 2.02;
        const stange = M({ color: hex("#c8ccd2"), mode: 0, alpha: 1, spec: 0.6, cull: true });
        const vh = M({ color: hex("#eef3f8"), mode: 0, alpha: 0.9, spec: 0.05, transparent: true });
        kanten.filter(k => k.offen).forEach(k => rohr(stange, T(k.a[0], hS, k.a[1]), T(k.b[0], hS, k.b[1]), 0.01));
        // Vorhang gerafft am Anfang der ersten offenen Kante (an der Wand)
        const k0 = kanten.find(k => k.offen);
        if (k0) {
          const len = Math.hypot(k0.b[0] - k0.a[0], k0.b[1] - k0.a[1]), lv = Math.min(0.45, len * 0.6);
          const dir = [(k0.b[0] - k0.a[0]) / len, (k0.b[1] - k0.a[1]) / len], nn = [-dir[1], dir[0]];
          const falten = 9;
          for (let k = 0; k < falten; k++) {
            const t0 = lv * k / falten, t1 = lv * (k + 1) / falten, z0 = (k % 2 ? 0.035 : -0.035), z1 = ((k + 1) % 2 ? 0.035 : -0.035);
            const q0 = [k0.a[0] + dir[0] * t0 + nn[0] * z0, k0.a[1] + dir[1] * t0 + nn[1] * z0], q1 = [k0.a[0] + dir[0] * t1 + nn[0] * z1, k0.a[1] + dir[1] * t1 + nn[1] * z1];
            const nrm = T.dir(-(q1[1] - q0[1]), 0, q1[0] - q0[0]);
            vh.quad(T(q0[0], th + 0.04, q0[1]), T(q1[0], th + 0.04, q1[1]), T(q1[0], hS - 0.03, q1[1]), T(q0[0], hS - 0.03, q0[1]), nrm);
            vh.quad(T(q1[0], th + 0.04, q1[1]), T(q0[0], th + 0.04, q0[1]), T(q0[0], hS - 0.03, q0[1]), T(q1[0], hS - 0.03, q1[1]), nrm.map(v => -v));
          }
        }
      }
      // Armatur, Regenbrause
      const am = mass(o, "arm");
      box(chrom, T, -0.08, am - 0.05, 0.0, 0.08, am + 0.05, 0.03);
      const kp = T(0, 0, 0.36), kh = Math.min(mass(o, "kb") + 0.02, deckeBei(r, W, kp[0], kp[2]) - 0.12);
      rohr(chrom, T(0, kh, 0.0), T(0, kh, 0.32), 0.009);
      blob(chrom, T, 0, kh - 0.01, 0.36, 0.13, 0.008, 0.13, 0.3, 0.3);
      if (!bg) box(keramik, T, -hw, 0, d - 0.01, hw, 0.05, d);
    } else if (o.typ === "wanne") {
      const wo = mass(o, "ok"), wa = mass(o, "arm");
      box(keramik, T, -hw, 0, 0, hw, wo - 0.02, d);
      blob(M({ color: hex("#e3ebf0"), mode: 0, alpha: 1, spec: 0.45, cull: true }), T, 0, wo - 0.018, d / 2, hw - 0.09, 0.004, d / 2 - 0.08, 0.35, 0.35);
      rohr(chrom, T(0, wa - 0.03, 0.0), T(0, wa - 0.03, 0.16), 0.014);
      box(chrom, T, -0.07, wa + 0.03, 0.0, 0.07, wa + 0.09, 0.025);
    } else if (o.typ === "heizkoerper" && o.opt.art === "platte") {
      // Flach-/Kompaktheizkörper
      const hu = mass(o, "uk"), ho = hu + mass(o, "h");
      box(weiss, T, -hw, hu, 0.03, hw, ho, d);
      const rille = M({ color: hex("#dfe3e8"), mode: 0, alpha: 1, spec: 0.1, cull: true });
      for (let x = -hw + 0.05; x < hw - 0.03; x += 0.05) box(rille, T, x - 0.004, hu + 0.03, d, x + 0.004, ho - 0.03, d + 0.002);
      box(chrom, T, hw - 0.06, hu - 0.06, d - 0.04, hw - 0.03, hu, d - 0.02);
    } else if (o.typ === "heizkoerper") {
      const hu = mass(o, "uk"), ho = hu + mass(o, "h");
      [-hw + 0.03, hw - 0.03].forEach(x => rohr(weiss, T(x, hu, 0.05), T(x, ho, 0.05), 0.016));
      for (let y = hu + 0.04; y < ho - 0.02; y += 0.06) rohr(weiss, T(-hw + 0.03, y, 0.05), T(hw - 0.03, y, 0.05), 0.009);
    } else if (o.typ === "waschmaschine") {
      box(weiss, T, -hw + 0.01, 0, 0.0, hw - 0.01, 0.85, d - 0.02);
      blob(dunkel, T, 0, 0.45, d - 0.02, 0.16, 0.16, 0.012, 1, 1);
    }
  }

  /* Leitungen */
  let netz = null;
  if (inst) {
    netz = leitungen(plan);
    const mats = {};
    for (const m in MEDIEN) mats[m] = M({ color: hex(MEDIEN[m].farbe), mode: 0, alpha: 1, spec: 0.35, cull: true });
    const zeichne = z => { for (let i = 1; i < z.pts.length; i++) rohr(mats[z.m], z.pts[i - 1], z.pts[i], MEDIEN[z.m].r); };
    netz.zuege.forEach(zeichne); netz.stiche.forEach(zeichne);
    // Strang/Schacht
    const sp = netz.strangP;
    const TS = (x, y, z) => [sp[0] + x, y, sp[1] + z]; TS.dir = (x, y, z) => [x, y, z];
    box(M({ color: hex("#6b7280"), mode: 0, alpha: 0.45, transparent: true, spec: 0 }), TS, -0.12, 0, -0.12, 0.12, r.hoehe, 0.12);
  }
  const lw = W.map(w => [w.a[0], w.a[1], w.b ? w.b[0] : w.a[0] + w.dir[0] * w.len, w.b ? w.b[1] : w.a[1] + w.dir[1] * w.len]);
  let win = [0, 0, 0, 0], winN = [0, 0, 1];
  if (r.fenster && W[r.fenster.wand]) { const w = W[r.fenster.wand], u = r.fenster.pos + r.fenster.breite / 2; win = [w.a[0] + w.dir[0] * u, (r.fenster.bruestung || 1.1) + (r.fenster.hoehe || 1) / 2, w.a[1] + w.dir[1] * u, 1]; winN = [w.n[0], 0, w.n[1]]; }
  return { meshes, netz, raum: { walls: lw, h: r.hoehe, win, winN } };
}

/* Matrizen */
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
function lookAt(e, c, up) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let l = Math.hypot(...z); z = z.map(v => v / l);
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; l = Math.hypot(...x); x = x.map(v => v / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1];
}
function mul(a, b) { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; }

class Renderer {
  constructor(canvas) {
    this.c = canvas;
    const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error("Dieses Gerät unterstützt kein WebGL 2. Bitte einen aktuellen Browser verwenden.");
    this.gl = gl;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.p = p; this.u = {};
    ["uVP", "uColor", "uGrout", "uTile", "uMode", "uAlpha", "uSpec", "uCam", "uWalls", "uNW", "uH", "uWin", "uWinN"].forEach(n => this.u[n] = gl.getUniformLocation(p, n));
    this.raum = { walls: [], h: 2.5, win: [0, 0, 0, 0], winN: [0, 0, 1] };
    this.a = { pos: gl.getAttribLocation(p, "aPos"), nor: gl.getAttribLocation(p, "aNor"), uv: gl.getAttribLocation(p, "aUv") };
    this.objs = [];
    this.cam = { modus: "orbit", yaw: -0.75, pitch: 0.85, dist: 6, ziel: [1.4, 0.9, 1.1], pos: [1, 1.6, 2], blick: 0, neig: -0.1 };
  }
  setze(meshes, raum) {
    const gl = this.gl;
    if (raum) this.raum = raum;
    this.objs.forEach(o => { gl.deleteVertexArray(o.vao); o.bufs.forEach(b => gl.deleteBuffer(b)); });
    this.objs = meshes.filter(m => m.p.length).map(m => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const mk = (arr, loc, n) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); return b; };
      const bufs = [mk(m.p, this.a.pos, 3), mk(m.n, this.a.nor, 3), mk(m.t, this.a.uv, 2)];
      gl.bindVertexArray(null);
      return { vao, bufs, n: m.p.length / 3, mat: m.mat };
    });
  }
  augen() {
    const c = this.cam;
    if (c.modus === "orbit") {
      const e = [c.ziel[0] + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), c.ziel[1] + c.dist * Math.sin(c.pitch), c.ziel[2] + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)];
      return { e, z: c.ziel };
    }
    const e = c.pos, z = [e[0] + Math.cos(c.neig) * Math.sin(c.blick), e[1] + Math.sin(c.neig), e[2] - Math.cos(c.neig) * Math.cos(c.blick)];
    return { e, z };
  }
  zeichne() {
    const gl = this.gl, c = this.c;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { e, z } = this.augen();
    const fov = this.cam.modus === "orbit" ? 0.75 : 1.15;
    const VP = mul(persp(fov, w / h, 0.05, 60), lookAt(e, z, [0, 1, 0]));
    gl.useProgram(this.p);
    gl.uniformMatrix4fv(this.u.uVP, false, new Float32Array(VP));
    gl.uniform3fv(this.u.uCam, e);
    const rw = this.raum, wa = new Float32Array(96); rw.walls.slice(0, 24).forEach((w, i) => wa.set(w, i * 4));
    gl.uniform4fv(this.u.uWalls, wa); gl.uniform1i(this.u.uNW, Math.min(24, rw.walls.length)); gl.uniform1f(this.u.uH, rw.h);
    gl.uniform4fv(this.u.uWin, rw.win); gl.uniform3fv(this.u.uWinN, rw.winN);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const draw = o => {
      const m = o.mat;
      if (m.cull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
      gl.uniform3fv(this.u.uColor, m.color); gl.uniform3fv(this.u.uGrout, m.grout || [0, 0, 0]);
      gl.uniform2fv(this.u.uTile, m.tile || [1, 1]); gl.uniform1i(this.u.uMode, m.mode || 0);
      gl.uniform1f(this.u.uAlpha, m.alpha ?? 1); gl.uniform1f(this.u.uSpec, m.spec || 0);
      gl.bindVertexArray(o.vao); gl.drawArrays(gl.TRIANGLES, 0, o.n);
    };
    const opak = this.objs.filter(o => !o.mat.transparent && (o.mat.alpha ?? 1) >= 1);
    const durch = this.objs.filter(o => o.mat.transparent || (o.mat.alpha ?? 1) < 1);
    gl.depthMask(true); opak.forEach(draw);
    gl.depthMask(false); durch.forEach(draw); gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}

/* ====================================================================== */
/* Oberfläche                                                               */
/* ====================================================================== */
let ctx = null;       // { sb, projekt, produkte, bausteine, einst, eur, box (DOM) }
let huelle = null;     // { v: 2, aktiv: "ist"|"neu", varianten: { ist?, neu? } }
let plan = null, ansicht = "kunde", auswahl = null, renderer = null, szene = null;
let speicherTimer = null, status = "", gespeichertIn = "db";
let rafPending = false;

function speichere() {
  if (ctx.nurAnsicht) return;
  status = "Wird gespeichert …"; zeigeStatus();
  clearTimeout(speicherTimer);
  speicherTimer = setTimeout(async () => {
    try {
      const { error } = await ctx.sb.from("bad_plaene").upsert({ projekt_id: ctx.projekt.id, daten: speicherDaten(), geaendert_am: new Date().toISOString() });
      if (error) throw error;
      gespeichertIn = "db"; status = "Gespeichert";
    } catch (e) {
      try { localStorage.setItem("badplan_" + ctx.projekt.id, JSON.stringify(speicherDaten())); gespeichertIn = "lokal"; status = "Nur auf diesem Gerät gespeichert"; }
      catch (_) { status = "Speichern fehlgeschlagen"; }
    }
    zeigeStatus();
  }, 900);
}
function alert2(t) { status = t; zeigeStatus(); }
function zeigeStatus() { const el = document.getElementById("p3Status"); if (el) el.textContent = status; }

function speicherDaten() { return { v: 2, aktiv: huelle.aktiv, varianten: huelle.varianten }; }
function huelleAus(d) {
  if (d && d.varianten) {
    const h = { v: 2, aktiv: d.aktiv || "neu", varianten: {} };
    ["ist", "neu"].forEach(k => { if (d.varianten[k]) h.varianten[k] = normalisiere(d.varianten[k]); });
    if (!h.varianten[h.aktiv]) h.aktiv = h.varianten.neu ? "neu" : "ist";
    if (!h.varianten.ist && !h.varianten.neu) { h.varianten.neu = normalisiere(standardPlan()); h.aktiv = "neu"; }
    return h;
  }
  // Pläne ohne Varianten gelten als Planung (Nachher)
  return { v: 2, aktiv: "neu", varianten: { neu: normalisiere(d || standardPlan()) } };
}
async function lade(projekt) {
  try {
    const { data, error } = await ctx.sb.from("bad_plaene").select("daten").eq("projekt_id", projekt.id).maybeSingle();
    if (!error && data && data.daten) return huelleAus(data.daten);
  } catch (_) { /* Tabelle fehlt o. ä. */ }
  try { const l = localStorage.getItem("badplan_" + projekt.id); if (l) return huelleAus(JSON.parse(l)); } catch (_) { }
  return huelleAus(null);
}
/* ---------- Handskizze einlesen ---------- */
let skizze = null;   // { laeuft, fehler, layouts:[{name, plan, png}], notes, assumptions }
function skizzeBox() {
  if (!skizze) return "";
  if (skizze.laeuft) return `<section class="karte stapel"><h2 style="margin:0">Handskizze wird gelesen …</h2><p class="leise" style="margin:0">Gemini wertet Raumform, Maße, Türen, Fenster und Objekte aus. Das dauert meist 20 bis 60 Sekunden.</p></section>`;
  if (skizze.fehler) return `<section class="karte stapel"><div class="fehler">${esc(skizze.fehler)}</div><div><button class="btn klein" data-skizze="weg">Schließen</button></div></section>`;
  const L = skizze.layouts, zwei = L.length >= 2;
  const titel = l => l.ziel === "ist" ? "Vorher" : l.ziel === "neu" ? "Nachher" : "Grundriss";
  return `<section class="karte stapel">
    <h2 style="margin:0">Aus der Handskizze erkannt</h2>
    <div class="zeile" style="gap:12px;align-items:flex-start;flex-wrap:wrap">
      ${L.map((l, i) => `<figure style="margin:0;flex:1 1 240px;max-width:360px"><img src="data:image/png;base64,${l.png}" alt="Erkannter Grundriss ${titel(l)}" style="width:100%;border:1px solid var(--linie);border-radius:2px;background:#fff"><figcaption class="leise">${titel(l)}: ${fmtM(l.plan.raum.laenge)} × ${fmtM(l.plan.raum.breite)}, ${l.plan.objekte.length} Objekte</figcaption>
        <div class="zeile" style="gap:6px;margin-top:6px"><button class="btn klein" data-skizze="ist" data-i="${i}">Als Vorher übernehmen</button><button class="btn klein" data-skizze="neu" data-i="${i}">Als Nachher übernehmen</button></div></figure>`).join("")}
    </div>
    ${skizze.assumptions?.length || skizze.notes?.length ? `<details><summary class="leise">Annahmen und nicht zugeordnete Notizen (${(skizze.assumptions?.length || 0) + (skizze.notes?.length || 0)})</summary><ul class="leise" style="margin:4px 0 0;padding-left:18px">${[...(skizze.assumptions || []), ...(skizze.notes || [])].map(t => `<li>${esc(t)}</li>`).join("")}</ul></details>` : ""}
    <div class="zeile" style="gap:8px">${zwei ? `<button class="btn primär" data-skizze="beide">Vorher und Nachher übernehmen</button>` : ""}<button class="btn klein text" data-skizze="weg">Verwerfen</button></div>
    <p class="leise" style="margin:0">Übernehmen ersetzt die jeweilige Variante. Maße danach im Grundriss prüfen und korrigieren.</p>
  </section>`;
}
function skizzeZuPlan(l, alt) {
  const num = v => Number(String(v).replace(",", "."));
  let pk = (l.room?.points || []).map(q => [num(q[0]), num(q[1])]).filter(q => isFinite(q[0]) && isFinite(q[1]));
  if (pk.length < 3) return null;
  const mx = Math.min(...pk.map(q => q[0])), my = Math.min(...pk.map(q => q[1]));
  const sh = q => [r2(num(q[0]) - mx), r2(num(q[1]) - my)];
  pk = pk.map(sh);
  if (flaeche(pk) < 0) pk.reverse();
  const raum = { ...standardPlan().raum, form: "frei", punkte: pk, laenge: Math.max(...pk.map(q => q[0])), breite: Math.max(...pk.map(q => q[1])), hoehe: num(l.room?.height) > 1.8 ? num(l.room.height) : 2.5, tueren: [], fenster: null, schraege: null };
  const W = waende(raum);
  const aufWand = (a, b) => {
    let best = null;
    W.forEach(w => {
      const pr = q => (q[0] - w.a[0]) * w.dir[0] + (q[1] - w.a[1]) * w.dir[1];
      const ab = q => Math.abs((q[0] - w.a[0]) * w.n[0] + (q[1] - w.a[1]) * w.n[1]);
      const u0 = pr(a), u1 = pr(b);
      const aus = Math.max(0, -Math.min(u0, u1)) + Math.max(0, Math.max(u0, u1) - w.len);
      const f = ab(a) + ab(b) + aus * 2;
      if (!best || f < best.f) best = { f, w, u0: Math.max(0, Math.min(u0, u1)), u1: Math.min(w.len, Math.max(u0, u1)) };
    });
    return best && best.u1 - best.u0 > 0.2 ? { wand: best.w.i, pos: r2(best.u0), breite: r2(best.u1 - best.u0) } : null;
  };
  (l.doors || []).forEach(t => { if (t.from && t.to) { const o = aufWand(sh(t.from), sh(t.to)); if (o) raum.tueren.push(o); } });
  const f0 = (l.windows || [])[0];
  if (f0?.from && f0?.to) { const o = aufWand(sh(f0.from), sh(f0.to)); if (o) raum.fenster = { ...o, bruestung: num(f0.sill) > 0 ? num(f0.sill) : 1.1, hoehe: 1.0 }; }
  const ROT = { oben: 0, rechts: 90, unten: 180, links: 270 };
  const objekte = [];
  (l.objects || []).forEach((o, i) => {
    const typ = TYPEN[o.type] ? o.type : null; if (!typ) return;
    const t = TYPEN[typ], op = o.options || {};
    const c = sh([o.x, o.y]);
    let rot = ROT[o.wall] ?? 0;
    if (typ === "innenwand") rot = o.wall === "links" || o.wall === "rechts" ? 90 : 0;
    const ob = { id: "s" + i + Math.random().toString(36).slice(2, 6), typ, x: c[0], y: c[1], rot, w: num(o.w) > 0.05 ? r2(num(o.w)) : t.w, d: num(o.d) > 0.02 ? r2(num(o.d)) : t.d, opt: {}, mass: {} };
    if (typ === "dusche") { if (op.bodengleich != null) ob.opt.bodengleich = !!op.bodengleich; if (op.abtrennung) ob.opt.abtrennung = op.abtrennung; }
    if (typ === "waschtisch" && op.unterschrank != null) ob.opt.unterschrank = !!op.unterschrank;
    if (typ === "heizkoerper") { ob.opt.art = op.art === "platte" ? "platte" : "bad"; if (ob.opt.art === "platte") ob.mass = { h: 60, uk: 15 }; }
    if (typ === "vorwand") ob.opt.hoch = op.hoch === "raum" ? "raum" : "halb";
    if (typ === "innenwand" && num(op.durchgang) > 0.2) ob.opt.durchgang = num(op.durchgang);
    objekte.push(ob);
  });
  // Strang: hinter dem WC, sonst Wand A
  let strang = { wand: 0, pos: 0.3 };
  const wc = objekte.find(o => o.typ === "wc");
  if (wc) { const rm = rueckMitte(wc); let best = null; W.forEach(w => { const u = (rm[0] - w.a[0]) * w.dir[0] + (rm[1] - w.a[1]) * w.dir[1], d = Math.abs((rm[0] - w.a[0]) * w.n[0] + (rm[1] - w.a[1]) * w.n[1]); if (u >= 0 && u <= w.len && (!best || d < best.d)) best = { d, wand: w.i, pos: r2(clamp(u, 0.05, w.len - 0.05)) }; }); if (best) strang = { wand: best.wand, pos: best.pos }; }
  const p = normalisiere({ ...standardPlan(), raum, objekte, strang, gestaltung: { ...(alt?.gestaltung || standardPlan().gestaltung) }, stufe: alt?.stufe || "komfort" });
  p.notizen = { ...(p.notizen || {}), text: "Aus Handskizze übernommen – Maße vor Ort prüfen." };
  return p;
}
async function skizzeEinlesen(datei) {
  skizze = { laeuft: true }; zeigeSkizze();
  try {
    const bild = await new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(datei);
      img.onload = () => { const s = Math.min(1, 2000 / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.9).split(",")[1]); };
      img.onerror = () => rej(new Error("Das Bild konnte nicht gelesen werden."));
      img.src = url;
    });
    const { data, error } = await ctx.sb.functions.invoke("bad-skizze", { body: { bild, mime: "image/jpeg" } });
    if (error) { let m = error.message; try { const j = await error.context.json(); if (j?.fehler) m = j.fehler; } catch (_) { } throw new Error(m); }
    if (!data?.ok) throw new Error(data?.fehler || "Die Skizze konnte nicht ausgelesen werden.");
    const layouts = [];
    data.layouts.forEach(l => {
      const n = String(l.name || "").toLowerCase();
      const ziel = /vor|ist|bestand/.test(n) ? "ist" : /nach|neu|plan/.test(n) && data.layouts.length > 1 ? "neu" : "";
      const pl = skizzeZuPlan(l, huelle.varianten[ziel || huelle.aktiv]);
      if (!pl) return;
      const W = waende(pl.raum), t0 = pl.raum.tueren[0], tw = t0 && W[t0.wand];
      const eye = tw ? [tw.a[0] + tw.dir[0] * (t0.pos + t0.breite / 2), tw.a[1] + tw.dir[1] * (t0.pos + t0.breite / 2)] : [pl.raum.laenge / 2, pl.raum.breite];
      layouts.push({ ziel, plan: pl, png: kiGrundriss(pl, eye, tw ? tw.n : [0, -1], true) });
    });
    if (!layouts.length) throw new Error("In der Skizze wurde kein Grundriss erkannt. Bitte gerade von oben, gut beleuchtet und formatfüllend fotografieren.");
    skizze = { layouts, notes: data.notes || [], assumptions: data.assumptions || [] };
  } catch (e) { skizze = { fehler: "Handskizze: " + (e.message || e) }; }
  zeigeSkizze();
}
function zeigeSkizze() { const b = document.getElementById("p3skizzeBox"); if (b) { b.innerHTML = skizzeBox(); bindeSkizze(); b.scrollIntoView({ behavior: "smooth", block: "start" }); } }
function bindeSkizze() {
  document.querySelectorAll("[data-skizze]").forEach(btn => btn.onclick = () => {
    const a = btn.dataset.skizze;
    if (a === "weg") { skizze = null; zeigeSkizze(); return; }
    const nimm = (l, k) => { const notiz = [...(skizze.assumptions || [])].slice(0, 8).join(" · "); l.plan.notizen.text = "Aus Handskizze übernommen – Maße vor Ort prüfen." + (notiz ? " Annahmen: " + notiz : ""); huelle.varianten[k] = l.plan; };
    if (a === "beide") { const v = skizze.layouts.find(l => l.ziel === "ist") || skizze.layouts[0], n = skizze.layouts.find(l => l.ziel === "neu") || skizze.layouts[1]; nimm(v, "ist"); nimm(n, "neu"); huelle.aktiv = "neu"; }
    else { nimm(skizze.layouts[Number(btn.dataset.i)], a); huelle.aktiv = a; }
    plan = huelle.varianten[huelle.aktiv]; auswahl = null; skizze = null;
    status = "Grundriss aus der Skizze übernommen – bitte Maße prüfen"; speichere(); zeichneSeite(); zeigeStatus();
  });
}

/* ---------- Plan per Text ändern (KI) ---------- */
let kiStand = { text: "", laeuft: false, fehler: "", ergebnis: null, alt: null, variante: null };
const KI_BEISPIELE = ["Badewanne wird zur Dusche", "Dusche bodengleich mit Glaswand", "Waschtisch 80 cm breit mit Unterschrank", "WC und Waschtisch an eine durchgehende Vorwand", "Bad barrierefrei planen"];
function kiBox() {
  const k = kiStand, e = k.ergebnis;
  return `<section class="p3ki" aria-label="Plan per Text ändern">
    <div class="p3ki-kopf"><span class="etikett">Plan per Text ändern · ${huelle.aktiv === "ist" ? "Vorher" : "Nachher"}</span></div>
    <form class="p3ki-zeile" id="p3kiForm">
      <input type="text" id="p3kiText" value="${esc(k.text)}" placeholder="z. B. Badewanne wird zur bodengleichen Dusche 120 × 90 mit Glaswand" autocomplete="off" enterkeyhint="send" ${k.laeuft ? "disabled" : ""}>
      <button class="btn primär" type="submit" ${k.laeuft ? "disabled" : ""}>${k.laeuft ? "Wird geplant …" : "Ändern"}</button>
    </form>
    ${!e && !k.laeuft && !k.fehler ? `<div class="p3ki-chips">${KI_BEISPIELE.map(b => `<button type="button" class="btn klein" data-kibsp="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : ""}
    ${k.laeuft ? `<p class="leise klein" style="margin:0">Gemini plant die Änderung, das dauert meist 10 bis 30 Sekunden.</p>` : ""}
    ${k.fehler ? `<div class="fehler">${esc(k.fehler)}</div>` : ""}
    ${e ? `<div class="p3ki-ergebnis">
      ${e.rueckfrage ? `<p style="margin:0"><b>Rückfrage:</b> ${esc(e.rueckfrage)}</p>` : ""}
      ${e.aenderungen?.length ? `<ul>${e.aenderungen.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
      ${e.annahmen?.length ? `<p class="leise klein" style="margin:0">Annahmen: ${esc(e.annahmen.join(" · "))}</p>` : ""}
      ${e.hinweise?.length ? `<div class="fehler" style="margin:0">Bitte prüfen: ${esc(e.hinweise.join(" · "))}</div>` : ""}
      <div class="zeile">${k.alt ? `<button type="button" class="btn klein" id="p3kiZurueck">Rückgängig</button>` : ""}<button type="button" class="btn klein text" id="p3kiOk">Fertig</button></div>
    </div>` : ""}
  </section>`;
}
function zeigeKi() { const b = document.getElementById("p3kiBox"); if (b) { b.innerHTML = kiBox(); bindeKi(); } }
function bindeKi() {
  const f = document.getElementById("p3kiForm"); if (!f) return;
  f.onsubmit = ev => { ev.preventDefault(); const t = document.getElementById("p3kiText").value.trim(); if (t) kiAendern(t); };
  document.querySelectorAll("[data-kibsp]").forEach(b => b.onclick = () => { const i = document.getElementById("p3kiText"); i.value = b.dataset.kibsp; i.focus(); });
  const z = document.getElementById("p3kiZurueck");
  if (z) z.onclick = () => {
    if (!kiStand.alt) return;
    huelle.varianten[kiStand.variante] = normalisiere(kiStand.alt); huelle.aktiv = kiStand.variante; plan = huelle.varianten[huelle.aktiv]; auswahl = null;
    kiStand = { text: kiStand.text, laeuft: false, fehler: "", ergebnis: null, alt: null, variante: null };
    status = "Änderung zurückgenommen"; speichere(); zeichneSeite(); zeigeStatus();
  };
  const ok = document.getElementById("p3kiOk");
  if (ok) ok.onclick = () => { kiStand = { text: "", laeuft: false, fehler: "", ergebnis: null, alt: null, variante: null }; zeigeKi(); };
}
function kiRaum(p) {
  const poly = polygon(p.raum), W = waende(p.raum);
  return {
    hoehe: p.raum.hoehe, umriss: poly.map(q => [r2(q[0]), r2(q[1])]),
    waende: W.map(w => ({ wand: WAND(w.i), index: w.i, von: [r2(w.a[0]), r2(w.a[1])], bis: [r2(w.b[0]), r2(w.b[1])], laenge: r2(w.len), innen_normal: [r2(w.n[0]), r2(w.n[1])] })),
    tueren: (p.raum.tueren || []).map(t => ({ ...t, wandBuchstabe: WAND(t.wand) })),
    fenster: alleFenster(p.raum).map(f => ({ ...f, wandBuchstabe: WAND(f.wand) })),
    fallstrang: p.strang ? { ...p.strang, wandBuchstabe: WAND(p.strang.wand) } : null,
  };
}
async function kiAendern(text) {
  const k = huelle.aktiv;
  kiStand = { text, laeuft: true, fehler: "", ergebnis: null, alt: null, variante: k }; zeigeKi();
  try {
    const p = plan;
    const katalog = { wand: Object.fromEntries(Object.entries(WANDFLIESEN).map(([a, b]) => [a, b.name])), boden: Object.fromEntries(Object.entries(BOEDEN).map(([a, b]) => [a, b.name])), armatur: Object.fromEntries(Object.entries(ARMATUREN).map(([a, b]) => [a, b.name])), moebel: Object.fromEntries(Object.entries(MOEBEL).map(([a, b]) => [a, b.name])), fliesenhoehe: { raum: "raumhoch", "120": "1,20 m", dusche: "nur Dusche raumhoch + Vorwand", nass: "Dusche raumhoch + Vorwand + Fliesenspiegel hinter Waschtisch/WC bis 1,20 m" } };
    const { data, error } = await ctx.sb.functions.invoke("bad-plan-ki", { body: { anweisung: text, plan: { objekte: p.objekte, gestaltung: p.gestaltung, barrierefrei: p.barrierefrei ?? false, raum: { tueren: p.raum.tueren } }, raum: kiRaum(p), katalog, variante: k } });
    if (error) { let m = error.message; try { const j = await error.context.json(); if (j?.fehler) m = j.fehler; } catch (_) { } throw new Error(m); }
    if (!data?.ok) throw new Error(data?.fehler || "Keine Antwort erhalten.");
    if (!Array.isArray(data.objekte)) { kiStand = { ...kiStand, laeuft: false, ergebnis: { rueckfrage: data.rueckfrage || "Bitte genauer beschreiben.", aenderungen: [] } }; zeigeKi(); return; }
    const alt = JSON.parse(JSON.stringify(p));
    const num = v => Number(String(v).replace(",", "."));
    const bb = (() => { const q = polygon(p.raum); return { x0: Math.min(...q.map(a => a[0])), x1: Math.max(...q.map(a => a[0])), y0: Math.min(...q.map(a => a[1])), y1: Math.max(...q.map(a => a[1])) }; })();
    const vorher = Object.fromEntries(p.objekte.map(o => [o.id, o]));
    const neu = [];
    data.objekte.forEach((o, i) => {
      if (!o || !TYPEN[o.typ]) return;
      const t = TYPEN[o.typ], a = vorher[o.id];
      const ob = { id: a ? o.id : (o.id && !vorher[o.id] ? String(o.id) : uid()) + (a ? "" : Math.random().toString(36).slice(2, 5)), typ: o.typ,
        x: isFinite(num(o.x)) ? r2(clamp(num(o.x), bb.x0, bb.x1)) : (a?.x ?? bb.x1 / 2), y: isFinite(num(o.y)) ? r2(clamp(num(o.y), bb.y0, bb.y1)) : (a?.y ?? bb.y1 / 2),
        rot: [0, 90, 180, 270].includes(Math.round(num(o.rot)) % 360) ? Math.round(num(o.rot)) % 360 : (a?.rot ?? 0),
        w: num(o.w) > 0.05 ? r2(clamp(num(o.w), 0.05, 6)) : (a?.w ?? t.w), d: num(o.d) > 0.02 ? r2(clamp(num(o.d), 0.02, 4)) : (a?.d ?? t.d),
        opt: { ...(a?.opt || {}), ...(o.opt || {}) }, mass: { ...(a?.mass || {}), ...(o.mass || {}) } };
      neu.push(ob);
    });
    if (!neu.length && p.objekte.length) throw new Error("Die Antwort enthielt keine Objekte – bitte noch einmal versuchen.");
    p.objekte = neu;
    // geänderte oder neue Objekte sauber an die Wand rücken
    neu.forEach(o => { const a = vorher[o.id]; if (!a || a.x !== o.x || a.y !== o.y || a.rot !== o.rot || a.w !== o.w || a.d !== o.d) { try { einrasten(p, o); } catch (_) { } } });
    if (data.gestaltung && typeof data.gestaltung === "object") {
      const g = data.gestaltung, erl = { wand: WANDFLIESEN, boden: BOEDEN, armatur: ARMATUREN, moebel: MOEBEL };
      Object.entries(erl).forEach(([key, kat]) => { if (g[key] && kat[g[key]]) p.gestaltung[key] = g[key]; });
      if (["raum", "120", "dusche", "nass"].includes(String(g.fliesenhoehe))) p.gestaltung.fliesenhoehe = String(g.fliesenhoehe);
    }
    if (data.barrierefrei !== undefined && [false, "B", "R"].includes(data.barrierefrei)) p.barrierefrei = data.barrierefrei;
    if (Array.isArray(data.tueren) && data.tueren.length) {
      const W = waende(p.raum);
      const t = data.tueren.map(x => ({ wand: clamp(Math.round(num(x.wand)), 0, W.length - 1), pos: r2(Math.max(0, num(x.pos) || 0)), breite: r2(clamp(num(x.breite) || 0.8, 0.6, 2)) })).filter(x => isFinite(x.pos));
      if (t.length) p.raum.tueren = t;
    }
    normalisiere(p);
    const hw = (() => { try { return hinweise(p); } catch (_) { return []; } })();
    auswahl = null;
    kiStand = { text, laeuft: false, fehler: "", alt, variante: k, ergebnis: { aenderungen: data.aenderungen || [], annahmen: data.annahmen || [], rueckfrage: data.rueckfrage || "", hinweise: hw } };
    status = "Plan per Text geändert – bitte prüfen"; speichere(); zeichneSeite(); zeigeStatus();
  } catch (e) {
    kiStand = { ...kiStand, laeuft: false, fehler: "Änderung per Text: " + (e.message || e) }; zeigeKi();
  }
}

function alleFenster(r) { return [r && r.fenster, ...((r && r.weitereFenster) || [])].filter(f => f && Number.isFinite(f.wand)); }
function fmtZahl(v) { return (Math.round(v * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: v < 10 ? 2 : 1, maximumFractionDigits: 2 }); }
function wechsleVariante(k) {
  if (!huelle.varianten[k]) {
    const quelle = huelle.varianten[k === "ist" ? "neu" : "ist"];
    huelle.varianten[k] = normalisiere(JSON.parse(JSON.stringify(quelle)));
    status = k === "neu" ? "Nachher aus dem Ist-Zustand übernommen – jetzt umplanen" : "Ist-Zustand aus der Planung übernommen – jetzt anpassen";
    speichere();
  }
  huelle.aktiv = k; plan = huelle.varianten[k]; auswahl = null;
  zeichneSeite();
  if (status) zeigeStatus();
}
function normalisiere(p) {
  const s = standardPlan();
  const hatteTuer = p.raum && p.raum.tuer;
  p.raum = { ...s.raum, ...(p.raum || {}) };
  if (hatteTuer && !(p.raum.tueren && p.raum.tueren.length && p.raum.tueren !== s.raum.tueren)) p.raum.tueren = [p.raum.tuer];
  delete p.raum.tuer;
  if (!Array.isArray(p.raum.weitereFenster)) p.raum.weitereFenster = [];
  p.gestaltung = { ...s.gestaltung, ...(p.gestaltung || {}) };
  p.strang = p.strang || s.strang; p.objekte = p.objekte || []; p.stufe = p.stufe || "komfort";
  p.objekte.forEach(o => { o.opt = o.opt || {}; o.mass = o.mass || {}; });
  p.notizen = { boden: "", fliese: "", strang: "", text: "", ...(p.notizen || {}) };
  return p;
}

function neuZeichnen3D() {
  if (!renderer) return;
  szene = baueSzene(plan, ansicht);
  renderer.setze(szene.meshes, szene.raum);
  frame();
}
function frame() {
  if (rafPending) return; rafPending = true;
  requestAnimationFrame(() => { rafPending = false; try { renderer && renderer.zeichne(); } catch (e) { console.error(e); } });
}
function kameraStart(modus) {
  const c = renderer.cam, r = plan.raum, poly = polygon(r);
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  c.ziel = [cx, 0.9, cy];
  if (modus === "oben") { c.modus = "orbit"; c.yaw = 0; c.pitch = 1.50; c.dist = span * 1.9 + 1.5; }
  else if (modus === "ecke") { c.modus = "orbit"; c.yaw = -0.7; c.pitch = 0.80; c.dist = span * 1.35 + 1.4; }
  else if (modus === "auge") {
    c.modus = "auge";
    const W = waende(r), t0 = (r.tueren || [])[0], t = t0 && W[t0.wand];
    let p = [cx, cy];
    if (t) { const u = clamp(t0.pos, 0, t.len) + t0.breite / 2; p = [t.a[0] + t.dir[0] * u + t.n[0] * 0.35, t.a[1] + t.dir[1] * u + t.n[1] * 0.35]; }
    c.pos = [p[0], 1.62, p[1]];
    c.blick = Math.atan2(cx - p[0], -(cy - p[1])); c.neig = -0.18;
  }
  const cv = renderer.c, asp = cv.clientWidth / Math.max(1, cv.clientHeight);
  if (c.modus === "orbit") c.dist *= Math.max(1, 1.2 / asp);
  ansichtKamera = modus;
  frame();
}
let ansichtKamera = "ecke";

function bindeKamera(canvas) {
  const zeiger = new Map(); let start = null;
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); zeiger.set(e.pointerId, [e.clientX, e.clientY]); start = null; });
  canvas.addEventListener("pointermove", e => {
    if (!zeiger.has(e.pointerId)) return;
    const prev = zeiger.get(e.pointerId); zeiger.set(e.pointerId, [e.clientX, e.clientY]);
    const c = renderer.cam;
    if (zeiger.size === 2) {
      const [a, b] = [...zeiger.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (start != null && c.modus === "orbit") c.dist = clamp(c.dist * start / d, 1.2, 25);
      start = d;
    } else {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      if (c.modus === "orbit") { c.yaw -= dx * 0.008; c.pitch = clamp(c.pitch + dy * 0.006, 0.08, 1.55); }
      else { c.blick += dx * 0.006; c.neig = clamp(c.neig - dy * 0.005, -1.2, 1.0); }
    }
    frame();
  });
  const ende = e => { zeiger.delete(e.pointerId); start = null; };
  canvas.addEventListener("pointerup", ende); canvas.addEventListener("pointercancel", ende);
  canvas.addEventListener("wheel", e => { e.preventDefault(); const c = renderer.cam; if (c.modus === "orbit") { c.dist = clamp(c.dist * (1 + Math.sign(e.deltaY) * 0.08), 1.2, 25); frame(); } }, { passive: false });
}
function gehe(schritt) {
  const c = renderer.cam; if (c.modus !== "auge") return;
  const poly = polygon(plan.raum);
  const nx = c.pos[0] + Math.sin(c.blick) * schritt, ny = c.pos[2] - Math.cos(c.blick) * schritt;
  if (innen(poly, nx, ny)) { c.pos = [nx, c.pos[1], ny]; frame(); }
}

/* ---------- SVG-Grundriss ---------- */
function svgPlan() {
  const r = plan.raum, poly = polygon(r), W = waende(r);
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 0.55, vbW = maxX - minX + 2 * pad, vbH = maxY - minY + 2 * pad;
  const sw = 0.012; // Linienstärke in Metern
  let s = `<svg id="p3svg" viewBox="${minX - pad} ${minY - pad} ${vbW} ${vbH}" role="img" aria-label="Grundriss" style="width:100%;height:auto;display:block;touch-action:none">`;
  s += `<defs><pattern id="p3schr" width="0.08" height="0.08" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="0.08" stroke="#b9c3d8" stroke-width="0.012"/></pattern></defs>`;
  s += `<polygon points="${poly.map(p => p.join(",")).join(" ")}" fill="#ffffff" stroke="none"/>`;
  // Dachschräge
  if (r.schraege && W[r.schraege.wand]) {
    const w = W[r.schraege.wand], t = r.schraege.tiefe;
    const q = [w.a, w.b, [w.b[0] + w.n[0] * t, w.b[1] + w.n[1] * t], [w.a[0] + w.n[0] * t, w.a[1] + w.n[1] * t]];
    s += `<clipPath id="p3clip"><polygon points="${poly.map(p => p.join(",")).join(" ")}"/></clipPath>`;
    s += `<polygon clip-path="url(#p3clip)" points="${q.map(p => p.join(",")).join(" ")}" fill="url(#p3schr)"/>`;
    s += `<line clip-path="url(#p3clip)" x1="${q[3][0]}" y1="${q[3][1]}" x2="${q[2][0]}" y2="${q[2][1]}" stroke="#7d8bb0" stroke-width="${sw}" stroke-dasharray="0.06 0.04"/>`;
  }
  // Leitungen (Installateur)
  if (ansicht === "installateur") {
    const netz = leitungen(plan);
    const pl = z => z.pts.map(p => `${r2(p[0])},${r2(p[2])}`).join(" ");
    netz.zuege.forEach(z => s += `<polyline points="${pl(z)}" fill="none" stroke="${MEDIEN[z.m].farbe}" stroke-width="${z.m.startsWith("aw") ? 0.035 : 0.018}" stroke-linecap="round" opacity="0.9"/>`);
    netz.stiche.filter(z => z.unterBoden).forEach(z => s += `<polyline points="${pl(z)}" fill="none" stroke="${MEDIEN[z.m].farbe}" stroke-width="0.035" stroke-dasharray="0.05 0.03" opacity="0.9"/>`);
    const sp = netz.strangP;
    s += `<g data-strang="1" style="cursor:grab"><rect x="${sp[0] - 0.13}" y="${sp[1] - 0.13}" width="0.26" height="0.26" rx="0.03" fill="#6b7280"/><text x="${sp[0]}" y="${sp[1] + 0.045}" font-size="0.13" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">S</text></g>`;
  }
  // Objekte
  plan.objekte.forEach(o => {
    const e = ecken(o), t = TYPEN[o.typ], sel = o.id === auswahl;
    const c = rueckMitte(o), { f } = achsen(o);
    const fill = o.typ === "innenwand" ? "#2f3f73" : o.typ === "vorwand" ? "#d9dfe9" : o.typ === "dusche" ? "#e9f1f8" : "#f7f9fc";
    s += `<g data-obj="${o.id}" style="cursor:grab">`;
    s += `<polygon points="${e.map(p => p.join(",")).join(" ")}" fill="${fill}" stroke="${sel ? "#2f3f73" : "#7d8bb0"}" stroke-width="${sel ? 0.03 : sw}"/>`;
    if (o.typ === "wc") s += `<ellipse cx="${o.x + f[0] * 0.06}" cy="${o.y + f[1] * 0.06}" rx="${Math.abs(f[0]) > 0.5 ? 0.2 : 0.15}" ry="${Math.abs(f[0]) > 0.5 ? 0.15 : 0.2}" fill="none" stroke="#7d8bb0" stroke-width="${sw}"/>`;
    if (o.typ === "dusche") s += `<circle cx="${o.x}" cy="${o.y}" r="0.05" fill="none" stroke="#7d8bb0" stroke-width="${sw}"/>`;
    if (o.typ === "dusche" && (o.opt.abtrennung || "glas") === "glas") {
      const T = objektT(o), hw = o.w / 2, gl = o.opt.glas === "voll" ? o.w : Math.min(o.w - 0.35, 1.0);
      const p = T(hw - gl, 0, o.d), q = T(hw, 0, o.d);
      s += `<line x1="${r2(p[0])}" y1="${r2(p[2])}" x2="${r2(q[0])}" y2="${r2(q[2])}" stroke="#5aa9dc" stroke-width="${sw * 2.4}" pointer-events="none"/>`;
    }
    if (o.typ === "dusche" && o.opt.abtrennung === "vorhang") {
      const T = objektT(o), hw = o.w / 2, poly2 = polygon(plan.raum);
      const wand = (x, z) => { const p = T(x, 0, z); return !innen(poly2, p[0], p[2]) || plan.objekte.some(v => WANDARTIG[v.typ] && innen(ecken(v), p[0], p[2])); };
      [[[-hw, 0], [-hw, o.d], [-hw - 0.06, o.d / 2]], [[-hw, o.d], [hw, o.d], [0, o.d + 0.06]], [[hw, o.d], [hw, 0], [hw + 0.06, o.d / 2]]].forEach(([a, b, t]) => {
        if (wand(t[0], t[1])) return;
        const p = T(a[0], 0, a[1]), q = T(b[0], 0, b[1]);
        s += `<line x1="${r2(p[0])}" y1="${r2(p[2])}" x2="${r2(q[0])}" y2="${r2(q[2])}" stroke="#5aa9dc" stroke-width="${sw * 1.8}" stroke-dasharray="0.03 0.02" pointer-events="none"/>`;
      });
    }
    if (o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2) {
      const { u } = achsen(o), dg = o.opt.durchgang, dp = clamp(o.opt.dpos ?? (o.w - dg) / 2, 0, Math.max(0, o.w - dg));
      const a = [o.x + u[0] * (-o.w / 2 + dp), o.y + u[1] * (-o.w / 2 + dp)], bb = [a[0] + u[0] * dg, a[1] + u[1] * dg];
      s += `<line x1="${r2(a[0])}" y1="${r2(a[1])}" x2="${r2(bb[0])}" y2="${r2(bb[1])}" stroke="#ffffff" stroke-width="${o.d + 0.02}"/>`;
    }
    if (o.typ !== "innenwand") s += `<text x="${o.x}" y="${o.y + (o.typ === "dusche" ? -0.12 : 0.05)}" font-size="0.14" text-anchor="middle" fill="#2f3f73" font-family="sans-serif" font-weight="700" pointer-events="none">${t.kurz}</text>`;
    s += `</g>`;
    void c;
  });
  // Wände dick zeichnen
  s += `<polygon points="${poly.map(p => p.join(",")).join(" ")}" fill="none" stroke="#2f3f73" stroke-width="0.09" stroke-linejoin="miter"/>`;
  // Tür, Fenster
  const P = (w, u, d = 0) => [w.a[0] + w.dir[0] * u + w.n[0] * d, w.a[1] + w.dir[1] * u + w.n[1] * d];
  (r.tueren || []).filter(t => W[t.wand]).forEach(t => {
    const w = W[t.wand], u0 = clamp(t.pos, 0, Math.max(0, w.len - 0.4)), u1 = Math.min(w.len, u0 + t.breite);
    const a = P(w, u0), b = P(w, u1), q = P(w, u0, u1 - u0);
    s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="0.1"/>`;
    s += `<line x1="${a[0]}" y1="${a[1]}" x2="${q[0]}" y2="${q[1]}" stroke="#2f3f73" stroke-width="${sw * 1.5}"/>`;
    s += `<path d="M ${q[0]} ${q[1]} A ${u1 - u0} ${u1 - u0} 0 0 ${0} ${b[0]} ${b[1]}" fill="none" stroke="#7d8bb0" stroke-width="${sw}" stroke-dasharray="0.03 0.02"/>`;
  });
  alleFenster(r).filter(f => W[f.wand]).forEach(f => {
    const w = W[f.wand], u0 = clamp(f.pos, 0, w.len - 0.3), u1 = Math.min(w.len, u0 + f.breite);
    const a = P(w, u0), b = P(w, u1);
    s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="0.1"/>`;
    [-0.025, 0.025].forEach(d => { const a2 = P(w, u0, d), b2 = P(w, u1, d); s += `<line x1="${a2[0]}" y1="${a2[1]}" x2="${b2[0]}" y2="${b2[1]}" stroke="#5aa9dc" stroke-width="${sw * 1.5}"/>`; });
  });
  // Wandbezeichnungen und Maße
  W.forEach(w => {
    const m = P(w, w.len / 2, -0.2);
    let ang = Math.atan2(w.dir[1], w.dir[0]) * 180 / Math.PI; if (ang > 90.1 || ang < -90.1) ang += 180;
    s += `<text x="${m[0]}" y="${m[1]}" transform="rotate(${r2(ang)} ${m[0]} ${m[1]})" dominant-baseline="middle" font-size="0.12" text-anchor="middle" fill="#5d6a88" font-family="sans-serif">${WAND(w.i)} · ${fmtM(w.len)}</text>`;
  });
  // Bewegungsflächen (Barrierefrei)
  if (plan.barrierefrei) barrierePruefung(plan).felder.forEach(f => {
    const e = ecken(f), farbe = f.gut ? "#2e8b57" : "#c2392b";
    s += `<polygon points="${e.map(q => r2(q[0]) + "," + r2(q[1])).join(" ")}" fill="${farbe}" fill-opacity="0.07" stroke="${farbe}" stroke-width="${sw}" stroke-dasharray="0.05 0.03" pointer-events="none"/>`;
    if (!f.seite) s += `<text x="${r2(f.x)}" y="${r2(f.y)}" font-size="0.09" text-anchor="middle" fill="${farbe}" font-family="sans-serif" pointer-events="none">${f.txt || ""}</text>`;
  });
  // Achsmaße des ausgewählten Objekts
  const o = plan.objekte.find(x => x.id === auswahl);
  if (o) {
    const am = achsmasse(plan, o);
    [["links", -1], ["rechts", 1]].forEach(([k, sg]) => {
      const d = am[k]; if (!isFinite(d)) return;
      const a = am.p, b = [a[0] + am.u[0] * d * sg, a[1] + am.u[1] * d * sg], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#c2392b" stroke-width="${sw}" stroke-dasharray="0.04 0.025"/>`;
      s += `<rect x="${mid[0] - 0.21}" y="${mid[1] - 0.09}" width="0.42" height="0.15" rx="0.03" fill="#fff" stroke="#c2392b" stroke-width="0.008"/>`;
      s += `<text x="${mid[0]}" y="${mid[1] + 0.025}" font-size="0.1" text-anchor="middle" fill="#c2392b" font-family="sans-serif" font-weight="700">${fmtCm(d)}</text>`;
    });
  }
  s += `</svg>`;
  return s;
}

function svgPunkt(svg, ev) {
  const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y];
}
function bindePlan() {
  if (ctx.nurAnsicht) return;
  const svg = document.getElementById("p3svg"); if (!svg || svg.dataset.gebunden) return; svg.dataset.gebunden = "1";
  let drag = null;
  svg.addEventListener("pointerdown", ev => {
    const g = ev.target.closest("[data-obj],[data-strang]");
    if (!g) { if (auswahl) { auswahl = null; aktualisiere({ nur2d: true }); } return; }
    ev.preventDefault();
    svg.setPointerCapture(ev.pointerId);
    const p = svgPunkt(svg, ev);
    if (g.dataset.strang) { drag = { strang: true }; return; }
    const o = plan.objekte.find(x => x.id === g.dataset.obj);
    if (auswahl !== o.id) { auswahl = o.id; }
    // Objekte, die vor einer Vorwand stehen, wandern mit
    const mit = o.typ === "vorwand" ? plan.objekte.filter(x => x !== o && vorwandHinter(plan, x) === o).map(x => ({ x, dx: x.x - o.x, dy: x.y - o.y })) : [];
    drag = { o, off: [o.x - p[0], o.y - p[1]], mit, bewegt: false };
    aktualisiere({ nur2d: true, panel: true });
  });
  svg.addEventListener("pointermove", ev => {
    if (!drag) return;
    const p = svgPunkt(svg, ev);
    if (drag.strang) {
      const U = umfang(plan), hit = sAufUmfang(U, p[0], p[1]);
      const g = U.segs.find(x => hit.s >= x.s0 - 1e-9 && hit.s <= x.s0 + x.len + 1e-9);
      plan.strang = { wand: g.i, pos: r2(hit.s - g.s0) };
      aktualisiere({ nur2d: true, ohneSpeichern: true });
      return;
    }
    const o = drag.o;
    o.x = p[0] + drag.off[0]; o.y = p[1] + drag.off[1];
    einrasten(plan, o);
    drag.mit.forEach(m => { m.x.x = o.x + m.dx; m.x.y = o.y + m.dy; });
    drag.bewegt = true;
    aktualisiere({ nur2d: true, ohneSpeichern: true });
  });
  const ende = () => { if (!drag) return; drag = null; aktualisiere({ panel: true }); };
  svg.addEventListener("pointerup", ende); svg.addEventListener("pointercancel", ende);
}

/* ---------- Kosten aus dem Plan ---------- */
function kosten() {
  const st = plan.stufe, P = ctx.produkte.filter(p => p.stufe === st);
  const erste = k => P.find(p => p.kategorie === k);
  const pos = [];
  const add = (txt, preis) => pos.push({ txt, preis });
  for (const o of plan.objekte) {
    const ks = { wc: ["wc"], waschtisch: ["waschtisch", "waschtischarmatur"], dusche: ["duschwanne", "duscharmatur"], wanne: ["badewanne", "wannenarmatur"] }[o.typ];
    if (ks) ks.forEach(k => { const p = erste(k); if (p) add(p.bezeichnung, p.preis_eur); });
    if (o.typ === "waschtisch" && o.opt.spiegel !== false) { const p = erste("spiegel"); if (p) add(p.bezeichnung, p.preis_eur); }
    if (o.typ === "innenwand") {
      const b = ctx.bausteine.find(x => x.sortierung === 50);
      if (b) add(`${b.bezeichnung} (${fmtM(o.w)})`, b.preis_eur == null ? null : b.preis_eur * o.w);
    }
    if (o.typ === "vorwand") {
      const davor = plan.objekte.find(x => vorwandHinter(plan, x) === o);
      const sort = davor?.typ === "wc" ? (o.opt.hoch === "raum" ? 20 : 10) : davor?.typ === "waschtisch" ? 30 : davor?.typ === "dusche" ? 40 : (o.opt.hoch === "raum" ? 20 : 10);
      const b = ctx.bausteine.find(x => x.sortierung === sort);
      if (b) add(b.bezeichnung, b.preis_eur);
    }
  }
  const e = ctx.einst[st] || { pauschale_eur: 0, spanne_prozent: 15 };
  const mat = pos.reduce((s, p) => s + (Number(p.preis_eur ?? p.preis) || 0), 0);
  const fehlt = pos.filter(p => p.preis == null).length;
  const basis = mat + Number(e.pauschale_eur || 0), sp = Number(e.spanne_prozent || 15) / 100;
  return { pos, mat, fehlt, pauschale: Number(e.pauschale_eur || 0), von: basis * (1 - sp), bis: basis * (1 + sp), e };
}

/* ---------- Maßzeichnungen ---------- */
const PRODUKTKAT = { wc: ["wc"], waschtisch: ["waschtisch", "waschtischarmatur", "spiegel"], dusche: ["duschwanne", "duscharmatur"], wanne: ["badewanne", "wannenarmatur"] };
function zeichnungTeile(o) {
  const w = o.w, d = o.d, hw = w / 2, m = k => mass(o, k);
  const F = [], S = [], P = [], H = [];   // Ansicht, Seite, Anschlüsse, Höhenmaße
  if (o.typ === "wc") {
    F.push({ x0: -0.18, x1: 0.18, y0: m("ok") - 0.33, y1: m("ok"), r: 0.07 }, { x0: -0.18, x1: 0.18, y0: m("ok"), y1: m("ok") + 0.02 }, { x0: -0.12, x1: 0.12, y0: m("dp") - 0.08, y1: m("dp") + 0.08, fein: 1 });
    S.push({ x0: 0, x1: d, y0: m("ok") - 0.33, y1: m("ok"), r: 0.07 }, { x0: 0, x1: d, y0: m("ok"), y1: m("ok") + 0.02 });
    P.push({ x: 0, y: m("aw"), t: "aw100" });
    H.push(["ok", m("ok")], ["aw", m("aw")], ["dp", m("dp")]);
  } else if (o.typ === "waschtisch") {
    F.push({ x0: -hw, x1: hw, y0: m("ok") - 0.12, y1: m("ok"), r: 0.02 }, { x0: -0.02, x1: 0.02, y0: m("ok"), y1: m("ok") + 0.16, fein: 1 });
    S.push({ x0: 0, x1: d, y0: m("ok") - 0.12, y1: m("ok"), r: 0.02 }, { x0: 0.05, x1: 0.09, y0: m("ok"), y1: m("ok") + 0.16, fein: 1 });
    if (o.opt.unterschrank !== false) { F.push({ x0: -hw + 0.01, x1: hw - 0.01, y0: m("ok") - 0.52, y1: m("ok") - 0.12, fein: 1 }); S.push({ x0: 0, x1: d - 0.03, y0: m("ok") - 0.52, y1: m("ok") - 0.12, fein: 1 }); }
    if (o.opt.spiegel !== false) { F.push({ x0: -hw, x1: hw, y0: m("sp"), y1: m("sp") + 0.75, fein: 1 }); S.push({ x0: 0, x1: 0.03, y0: m("sp"), y1: m("sp") + 0.75, fein: 1 }); H.push(["sp", m("sp")]); }
    P.push({ x: -0.07, y: m("zl"), t: "kw" }, { x: 0.07, y: m("zl"), t: "ww" }, { x: 0, y: m("aw"), t: "aw50" });
    H.push(["ok", m("ok")], ["zl", m("zl")], ["aw", m("aw")]);
  } else if (o.typ === "dusche") {
    const th = o.opt.bodengleich !== false ? 0.01 : 0.05;
    F.push({ x0: -hw, x1: hw, y0: 0, y1: th }, { x0: -0.08, x1: 0.08, y0: m("arm") - 0.05, y1: m("arm") + 0.05, fein: 1 }, { x0: -0.13, x1: 0.13, y0: m("kb"), y1: m("kb") + 0.02, fein: 1 });
    S.push({ x0: 0, x1: d, y0: 0, y1: th }, { x0: 0, x1: 0.36, y0: m("kb") + 0.04, y1: m("kb") + 0.06, fein: 1 }, { x0: 0.23, x1: 0.49, y0: m("kb"), y1: m("kb") + 0.02, fein: 1 }, { x0: d - 0.01, x1: d, y0: th, y1: 2.0, fein: 1 });
    P.push({ x: -0.03, y: m("arm"), t: "kw" }, { x: 0.03, y: m("arm"), t: "ww" }, { x: 0, y: 0, t: "aw50", boden: true });
    H.push(["arm", m("arm")], ["kb", m("kb")]);
  } else if (o.typ === "wanne") {
    F.push({ x0: -hw, x1: hw, y0: 0, y1: m("ok") }, { x0: -0.07, x1: 0.07, y0: m("arm") + 0.03, y1: m("arm") + 0.09, fein: 1 });
    S.push({ x0: 0, x1: d, y0: 0, y1: m("ok") });
    P.push({ x: -0.03, y: m("arm"), t: "kw" }, { x: 0.03, y: m("arm"), t: "ww" }, { x: -hw + 0.25, y: 0.03, t: "aw50" });
    H.push(["ok", m("ok")], ["arm", m("arm")]);
  } else if (o.typ === "heizkoerper") {
    F.push({ x0: -hw, x1: hw, y0: m("uk"), y1: m("uk") + m("h") });
    S.push({ x0: 0.02, x1: d, y0: m("uk"), y1: m("uk") + m("h") });
    H.push(["uk", m("uk")], ["oben", m("uk") + m("h")]);
  } else if (o.typ === "waschmaschine") {
    F.push({ x0: -hw, x1: hw, y0: 0, y1: 0.85 }); S.push({ x0: 0.05, x1: d, y0: 0, y1: 0.85 });
    P.push({ x: hw - 0.08, y: m("zl"), t: "kw" }, { x: hw - 0.16, y: m("aw"), t: "aw50" });
    H.push(["zl", m("zl")], ["aw", m("aw")]);
  } else if (o.typ === "vorwand") {
    const h = Math.min(m("h"), plan.raum.hoehe);
    F.push({ x0: -hw, x1: hw, y0: 0, y1: h }); S.push({ x0: 0, x1: d, y0: 0, y1: h }); H.push(["h", h]);
  }
  return { F, S, P, H };
}
function svgAnsicht(teile, breite, punkte, hoehen, titel, achs, ymaxFest) {
  const ymax = ymaxFest;
  const xmin = Math.min(...teile.map(t => t.x0), 0) - 0.05, xmax = Math.max(...teile.map(t => t.x1), 0) + 0.05;
  const f = ymax * 0.045, sw = ymax * 0.004, sp = f * 1.5;          // Schrift und Linien relativ zur Höhe
  const L = 0.06 + hoehen.length * sp + f, R = 0.08, B = f * 3.2, T = f * 1.8;
  const vx = xmin - L, vw = xmax - xmin + L + R, vy = -ymax - T, vh = ymax + T + B;
  const Y = y => -y;
  let s = `<svg viewBox="${r2(vx)} ${r2(vy)} ${r2(vw)} ${r2(vh)}" class="p3mz" role="img" aria-label="${esc(titel)}">`;
  s += `<text x="${r2(vx + f * 0.4)}" y="${r2(vy + f * 1.2)}" font-size="${f}" fill="#5d6a88" font-family="sans-serif" font-weight="700">${esc(titel)}</text>`;
  // Boden und Wand
  s += `<line x1="${r2(xmin - 0.05)}" y1="0" x2="${r2(xmax)}" y2="0" stroke="#2f3f73" stroke-width="${sw * 2}"/>`;
  s += `<text x="${r2(xmax)}" y="${r2(f * 1.1)}" font-size="${f * 0.8}" fill="#5d6a88" font-family="sans-serif" text-anchor="end">OKFF</text>`;
  if (breite == null) s += `<line x1="0" y1="${r2(Y(ymax))}" x2="0" y2="0" stroke="#2f3f73" stroke-width="${sw * 2}"/>`;
  teile.forEach(t => s += `<rect x="${r2(t.x0)}" y="${r2(Y(t.y1))}" width="${r2(t.x1 - t.x0)}" height="${r2(Math.max(0.004, t.y1 - t.y0))}" rx="${t.r || 0}" fill="${t.fein ? "none" : "#f4f7fc"}" stroke="#2f3f73" stroke-width="${t.fein ? sw * 0.8 : sw * 1.4}"/>`);
  // Anschlüsse
  punkte.forEach(q => { const c = MEDIEN[q.t].farbe; s += `<circle cx="${r2(q.x)}" cy="${r2(Y(q.y))}" r="${q.t.startsWith("aw") ? 0.03 : 0.018}" fill="#fff" stroke="${c}" stroke-width="${sw * 1.6}"/>`; });
  // Höhenmaße links, gestaffelt
  const hs = [...hoehen].sort((a, b) => a[1] - b[1]);
  hs.forEach(([k, h], i) => {
    const x = xmin - 0.05 - (i + 0.5) * sp;
    s += `<line x1="${r2(x)}" y1="0" x2="${r2(x)}" y2="${r2(Y(h))}" stroke="#c2392b" stroke-width="${sw * 0.8}"/>`;
    s += `<line x1="${r2(x - 0.02)}" y1="${r2(Y(h))}" x2="${r2(xmin)}" y2="${r2(Y(h))}" stroke="#c2392b" stroke-width="${sw * 0.6}" stroke-dasharray="0.015 0.01"/>`;
    s += `<text x="${r2(x - 0.012)}" y="${r2(Y(h / 2))}" font-size="${f * 0.85}" fill="#c2392b" font-family="sans-serif" font-weight="700" text-anchor="middle" transform="rotate(-90 ${r2(x - 0.012)} ${r2(Y(h / 2))})">${Math.round(h * 100)}</text>`;
  });
  // Breite bzw. Ausladung unten
  const b0 = breite != null ? -breite / 2 : 0, b1 = breite != null ? breite / 2 : achs;
  if (b1 != null) {
    const yb = f * 1.9;
    s += `<line x1="${r2(b0)}" y1="${yb}" x2="${r2(b1)}" y2="${yb}" stroke="#2f3f73" stroke-width="${sw * 0.8}"/>`;
    [b0, b1].forEach(x => s += `<line x1="${r2(x)}" y1="${r2(yb - f * 0.4)}" x2="${r2(x)}" y2="${r2(yb + f * 0.4)}" stroke="#2f3f73" stroke-width="${sw * 0.8}"/>`);
    s += `<text x="${r2((b0 + b1) / 2)}" y="${r2(yb + f * 1.1)}" font-size="${f * 0.85}" fill="#2f3f73" font-family="sans-serif" text-anchor="middle">${Math.round((b1 - b0) * 100)}</text>`;
  }
  s += `</svg>`;
  return s;
}
function massZeichnungen() {
  const HAUPT = { wc: "wc", waschtisch: "waschtisch", dusche: "duschwanne", wanne: "badewanne" };
  const reihen = plan.objekte.filter(o => o.typ !== "innenwand").map(o => {
    const t = TYPEN[o.typ], z = zeichnungTeile(o), am = achsmasse(plan, o);
    const ym = Math.max(1.2, ...z.F.map(q => q.y1), ...z.H.map(h => h[1])) + 0.1;
    const ansicht = svgAnsicht(z.F, o.w, z.P, z.H, "Ansicht", null, ym);
    const p = HAUPT[o.typ] && ctx.produkte.find(x => x.stufe === plan.stufe && x.kategorie === HAUPT[o.typ]);
    let hersteller = "";
    if (p) {
      const name = esc(p.bezeichnung);
      const inhalt = p.datenblatt_pfad
        ? `<div class="p3hz" data-dbpfad="${esc(p.datenblatt_pfad)}" data-art="${/\.pdf$/i.test(p.datenblatt_pfad) ? "pdf" : "bild"}"><span class="leise">Herstellerzeichnung wird geladen …</span></div>`
        : p.datenblatt_url
          ? `<div class="p3hz"><a class="btn klein" href="${esc(p.datenblatt_url)}" target="_blank" rel="noopener">Herstellerzeichnung öffnen</a></div>`
          : `<div class="p3hz"><span class="leise">Noch keine Herstellerzeichnung hinterlegt. Unter „Einstellungen“ als PDF oder Bild hochladen.</span></div>`;
      hersteller = `<div class="p3hzbox"><div class="p3hztitel">${name}</div>${inhalt}</div>`;
    }
    return `<div class="karte stapel p3mzkarte">
      <div class="zeile" style="justify-content:space-between"><h3>${esc(t.name)}</h3><span class="leise">${Math.round(o.w * 100)} × ${Math.round(o.d * 100)} cm${isFinite(am.links) && o.typ !== "vorwand" ? ` · Achse ${Math.round(am.links * 100)} / ${Math.round(am.rechts * 100)} cm` : ""}</span></div>
      <div class="p3mzpaar"><div class="p3mzansicht">${ansicht}</div>${hersteller}</div>
    </div>`;
  }).join("");
  return `<section class="karte stapel">
    <div class="zeile" style="justify-content:space-between"><h2>Maßzeichnungen</h2><span class="leise">Maße in cm über OKFF · Stufe ${esc(ctx.einst[plan.stufe]?.bezeichnung || plan.stufe)}</span></div>
    <div class="stapel">${reihen || '<p class="leise">Noch keine Objekte im Plan.</p>'}</div>
  </section>`;
}
function notizenPanel() {
  const n = plan.notizen;
  const feld = (id, label, val, ph) => `<label class="feld" for="${id}" style="flex:1 1 150px">${label}<input type="text" id="${id}" data-notiz="${id.slice(4)}" value="${esc(val)}" placeholder="${esc(ph)}"></label>`;
  const objekte = plan.objekte.filter(o => MASSE[o.typ]).map(o => `
    <fieldset class="p3nf"><legend>${esc(TYPEN[o.typ].name)}</legend>
      <div class="zeile">${MASSE[o.typ].map(([k, label, def]) => {
        const d = o.typ === "vorwand" && k === "h" && o.opt.hoch === "raum" ? "raumhoch" : def;
        return `<label class="feld" for="m_${o.id}_${k}" style="flex:1 1 120px">${label} (cm)<input type="number" inputmode="numeric" id="m_${o.id}_${k}" data-mobj="${o.id}" data-mk="${k}" value="${(o.mass || {})[k] ?? ""}" placeholder="${d}"></label>`;
      }).join("")}</div>
    </fieldset>`).join("");
  return `<h2 style="margin-top:6px">Notizen &amp; Maße</h2>
    <p class="leise" style="margin:0">Höhen in cm über Oberkante Fertigfußboden. Leere Felder nutzen den grauen Vorschlagswert. Änderungen wirken direkt auf 3D-Ansicht, Leitungen und Maßzeichnungen.</p>
    <div class="zeile">${feld("p3n_boden", "Fußbodenaufbau", n.boden, "z. B. 8 cm Estrich + Fliese")}${feld("p3n_fliese", "Fliese inkl. Kleber", n.fliese, "z. B. 15 mm")}${feld("p3n_strang", "Strang / Fallleitung", n.strang, "z. B. DN 100 HT, Gusseisen alt")}</div>
    ${objekte}
    <label class="feld" for="p3ntext">Notizen<textarea id="p3ntext" rows="4" placeholder="z. B. Wasserzähler im Keller, Absperrung Küche, Fliesen bauseits, Heizkörper bleibt …">${esc(n.text)}</textarea></label>`;
}

/* ---------- Seitenaufbau ---------- */
function html() {
  const r = plan.raum, W = waende(r), g = plan.gestaltung;
  const wandOpt = (sel, leer) => (leer ? `<option value="-1" ${sel == null || sel < 0 ? "selected" : ""}>${leer}</option>` : "") + W.map(w => `<option value="${w.i}" ${sel === w.i ? "selected" : ""}>Wand ${WAND(w.i)} (${fmtM(w.len)})</option>`).join("");
  const num = (id, val, label, step = 0.01, min = 0, max = 20) => `<label class="feld" for="${id}">${label}<input type="number" id="${id}" value="${r2(val)}" step="${step}" min="${min}" max="${max}" inputmode="decimal"></label>`;
  const sel = (id, label, opts, val) => `<label class="feld" for="${id}">${label}<select id="${id}">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${k === val ? "selected" : ""}>${esc(v.name || v)}</option>`).join("")}</select></label>`;
  const nur = !!ctx.nurAnsicht;
  if (nur) ansicht = "kunde";
  const inst = ansicht === "installateur";
  return `
  ${nur ? "" : `<div id="p3skizzeBox">${skizzeBox()}</div>`}
  <div class="p3leiste p3oben">
      <div class="p3umschalter p3var" role="group" aria-label="Variante">
        ${[["ist", "Vorher"], ["neu", "Nachher"]].filter(([k]) => !nur || huelle.varianten[k]).map(([k, t]) => `<button class="btn klein ${huelle.aktiv === k ? "primär" : ""}" data-variante="${k}" aria-pressed="${huelle.aktiv === k}">${huelle.varianten[k] ? t : "+ " + t + " anlegen"}</button>`).join("")}
      </div>
      ${nur ? "" : `<label class="btn klein" for="p3skizzeDatei" title="Foto einer Handskizze einlesen">Aus Handskizze …<input type="file" id="p3skizzeDatei" accept="image/*" hidden></label>`}
      ${nur ? "" : `<div class="p3umschalter" role="group" aria-label="Ansicht">
        <button class="btn klein ${!inst ? "primär" : ""}" data-ansicht="kunde" aria-pressed="${!inst}">Kundenansicht</button>
        <button class="btn klein ${inst ? "primär" : ""}" data-ansicht="installateur" aria-pressed="${inst}">Installateur</button>
      </div>`}
  </div>
  ${nur ? "" : `<div id="p3kiBox">${kiBox()}</div>`}
  <div class="p3split">
   <section class="p3buehne">
    <div class="p3canvaswrap">
      <canvas id="p3canvas" aria-label="3D-Ansicht des Bades"></canvas>
      <div class="p3kamera" role="group" aria-label="Kamera">
        <button class="eckig" data-kamera="ecke" title="Schräg von oben">Ecke</button>
        <button class="eckig" data-kamera="oben" title="Draufsicht">Oben</button>
        <button class="eckig" data-kamera="auge" title="Auf Augenhöhe durchgehen">Auge</button>
      </div>
      <span class="p3marke">${huelle.aktiv === "ist" ? "Vorher" : "Nachher"}${inst ? " · Installateur" : ""}</span>
      <div class="p3geh" id="p3geh" ${renderer && renderer.cam.modus === "auge" ? "" : "hidden"}>
        <button class="btn klein" id="p3vor" aria-label="Vorwärts">▲</button>
        <button class="btn klein" id="p3zur" aria-label="Rückwärts">▼</button>
      </div>
      <p class="p3tipp">${renderer && renderer.cam.modus === "auge" ? "Wischen zum Umschauen, Pfeile zum Gehen" : "Wischen zum Drehen, zwei Finger oder Mausrad zum Zoomen"}</p>
    </div>
    ${inst ? legende() : ""}
   </section>
   <aside class="p3dunkel">
      <div class="p3dkopf">
        <div><span class="dz-gross">${huelle.aktiv === "ist" ? "Vorher" : "Nachher"}</span><span class="dz-klein">Grundriss · <span id="p3Status">${esc(status)}</span></span></div>
        <div style="text-align:right"><span class="dz-gross">${fmtZahl(Math.abs(flaeche(polygon(r))))} M²</span><span class="dz-klein">Bodenfläche</span></div>
      </div>
      <div id="p3plan" class="p3plan-dunkel">${svgPlan()}</div>
      <div class="dz-werte">
        <div><span class="dz-klein">Raumhöhe</span><b>${fmtZahl(r.hoehe)} M</b></div>
        <div><span class="dz-klein">Objekte</span><b>${plan.objekte.filter(o => o.typ !== "innenwand").length}</b></div>
        <div><span class="dz-klein">Türen</span><b>${(r.tueren || []).length}</b></div>
      </div>
      ${nur ? `<div class="dz-legende">${legendeKunde()}</div>` : `<div class="dz-neu">${Object.entries(TYPEN).map(([k, t]) => `<button class="eckig hell" data-neu="${k}">+ ${t.kurz === "VW" ? "Vorwand" : esc(t.name)}</button>`).join("")}</div>
      <p class="dz-klein" style="margin:0">Objekte ziehen, sie rasten an Wand oder Vorwand ein. Antippen zeigt Achsmaße und Einstellungen.${inst ? " Das „S“ ist der Strang." : ""}</p>`}
   </aside>
  </div>

  <div class="layout${nur ? " layout-voll" : ""}">
    ${nur ? "" : `<section class="karte stapel"><div class="abschnitt klein"><span class="etikett">03</span><h2>Ausgewähltes Objekt</h2></div><div id="p3panel">${panel()}</div></section>`}

    <section class="karte stapel">
      ${inst ? installateurPanel() : kundenPanel()}
${nur ? "" : `      <details class="p3raum" ${plan._raumOffen ? "open" : ""}>
        <summary><h3 style="display:inline">Raum, Türen, Fenster, Dachschräge</h3></summary>
        <div class="stapel" style="margin-top:10px">
          <div class="zeile">${sel("p3form", "Form", { rechteck: "Rechteck", L: "L-Form", frei: "Frei (Eckpunkte)" }, r.form)}${r.form !== "frei" ? num("p3L", r.laenge, "Länge (m)", 0.01, 1, 12) + num("p3B", r.breite, "Breite (m)", 0.01, 1, 12) : ""}${num("p3H", r.hoehe, "Raumhöhe (m)", 0.01, 1.8, 4)}</div>
          ${r.form === "frei" ? `<label class="feld" for="p3pkt">Eckpunkte im Uhrzeigersinn, je Zeile „x ; y“ in Metern (x nach rechts, y nach unten)<textarea id="p3pkt" rows="6" style="font-family:ui-monospace,Menlo,Consolas,monospace">${esc(polygon(r).map(q => r2(q[0]).toLocaleString("de-DE") + " ; " + r2(q[1]).toLocaleString("de-DE")).join("\n"))}</textarea></label>` : ""}
          ${r.form === "L" ? `<div class="zeile">${sel("p3ecke", "Ausschnitt-Ecke", { ro: "rechts oben", ru: "rechts unten", lu: "links unten", lo: "links oben" }, r.ecke)}${num("p3lL", r.lL, "Ausschnitt Länge (m)", 0.01, 0.3, 10)}${num("p3lB", r.lB, "Ausschnitt Breite (m)", 0.01, 0.3, 10)}</div>` : ""}
          ${(r.tueren || []).map((t, i) => `<div class="zeile"><label class="feld" for="p3tw${i}">Tür ${i + 1} in<select id="p3tw${i}" data-tuer="${i}" data-tk="wand">${wandOpt(t.wand)}</select></label>${num("p3tp" + i, t.pos, "Abstand vom Wandanfang (m)").replace("<input", `<input data-tuer="${i}" data-tk="pos"`)}${num("p3tb" + i, t.breite, "Türbreite (m)", 0.01, 0.5, 1.5).replace("<input", `<input data-tuer="${i}" data-tk="breite"`)}<button type="button" class="btn klein text" data-tuerweg="${i}" style="align-self:flex-end">Entfernen</button></div>`).join("")}
          <div><button type="button" class="btn klein" id="p3tneu">+ Tür</button></div>
          <div class="zeile"><label class="feld" for="p3fw">Fenster${(r.weitereFenster || []).length ? " 1" : ""} in<select id="p3fw">${wandOpt(r.fenster ? r.fenster.wand : -1, "kein Fenster")}</select></label>${r.fenster ? num("p3fp", r.fenster.pos, "Abstand vom Wandanfang (m)") + num("p3fb", r.fenster.breite, "Breite (m)", 0.01, 0.3, 4) + num("p3fbr", r.fenster.bruestung, "Brüstung (m)", 0.01, 0, 2.2) + num("p3fh", r.fenster.hoehe, "Höhe (m)", 0.01, 0.3, 2.5) : ""}</div>
          ${(r.weitereFenster || []).map((f, i) => `<div class="zeile"><label class="feld" for="p3xw${i}">Fenster ${i + 2} in<select id="p3xw${i}" data-xf="${i}" data-xk="wand">${wandOpt(f.wand)}</select></label>${num("p3xp" + i, f.pos, "Abstand vom Wandanfang (m)").replace("<input", `<input data-xf="${i}" data-xk="pos"`)}${num("p3xb" + i, f.breite, "Breite (m)", 0.01, 0.3, 4).replace("<input", `<input data-xf="${i}" data-xk="breite"`)}${num("p3xbr" + i, f.bruestung, "Brüstung (m)", 0.01, 0, 2.2).replace("<input", `<input data-xf="${i}" data-xk="bruestung"`)}${num("p3xh" + i, f.hoehe, "Höhe (m)", 0.01, 0.3, 2.5).replace("<input", `<input data-xf="${i}" data-xk="hoehe"`)}<button type="button" class="btn klein text" data-xfweg="${i}" style="align-self:flex-end">Entfernen</button></div>`).join("")}
          ${r.fenster ? `<div><button type="button" class="btn klein" id="p3fneu">+ weiteres Fenster</button></div>` : ""}
          <div class="zeile"><label class="feld" for="p3sw">Dachschräge an<select id="p3sw">${wandOpt(r.schraege ? r.schraege.wand : -1, "keine Schräge")}</select></label>${r.schraege ? num("p3sk", r.schraege.kniestock, "Kniestock (m)", 0.01, 0.3, 2.5) + num("p3st", r.schraege.tiefe, "Schräge bis volle Höhe nach (m)", 0.01, 0.2, 5) : ""}</div>
          <div class="zeile">${sel("p3bf", "Barrierefrei prüfen (DIN 18040-2)", { aus: "nicht prüfen", B: "barrierefrei – Flächen 120 × 120", R: "rollstuhlgerecht R – Flächen 150 × 150" }, bfStufe(plan) || "aus")}</div>
          <p class="leise" style="margin:0">Wände werden im Uhrzeigersinn ab der oberen linken Ecke benannt (A, B, C …). Der Wandanfang ist jeweils die Ecke, an der die Wand im Uhrzeigersinn beginnt.</p>
        </div>
      </details>`}
    </section>
  </div>
  ${inst ? massZeichnungen() : ""}`;
}
function legende() {
  return `<div class="zeile p3legende">${Object.values(MEDIEN).map(m => `<span><i style="background:${m.farbe}"></i>${m.name}</span>`).join("")}<span><i style="background:#6b7280"></i>Strang</span></div>`;
}
function legendeKunde() {
  const da = new Set(plan.objekte.map(o => o.typ));
  const namen = { wc: "WC", waschtisch: "Waschtisch", dusche: "Dusche", wanne: "Badewanne", vorwand: "Vorwand (Geberit GIS)", heizkoerper: "Heizkörper", waschmaschine: "Waschmaschine" };
  const teile = Object.keys(namen).filter(k => da.has(k)).map(k => `<span><b>${TYPEN[k].kurz}</b> ${namen[k]}</span>`);
  return `<div class="zeile p3legende leise" style="gap:6px 16px">${teile.join("")}</div>`;
}
function beschreibeObjekt(o) {
      const t = TYPEN[o.typ].name, gr = `${fmtCm(o.w)} × ${fmtCm(o.d)}`;
      if (o.typ === "dusche") return `${t} ${gr}${o.opt.bodengleich !== false ? ", bodengleich" : ""}${o.opt.abtrennung === "vorhang" ? ", mit Duschvorhang" : o.opt.abtrennung === "keine" ? "" : o.opt.glas === "voll" ? ", mit Glaswand über die ganze Länge" : ", mit Glaswand (Walk-in)"}`;
      if (o.typ === "waschtisch") return `${t} ${fmtCm(o.w)}${o.opt.unterschrank === false ? ", unterfahrbar" : ", mit Unterschrank"}${o.opt.spiegel !== false ? ", mit Spiegel" : ""}`;
      if (o.typ === "heizkoerper") return o.opt.art === "platte" ? `Heizkörper ${Math.round(o.w * 1000)} × ${Math.round(mass(o, "h") * 1000)} mm` : `Badheizkörper ${fmtCm(o.w)}`;
      if (o.typ === "vorwand") return `Vorwand ${o.opt.hoch === "raum" ? "raumhoch" : "halbhoch mit Ablage"}, ${fmtCm(o.w)} lang`;
      if (o.typ === "innenwand" && o.opt.schiebetuer && (o.opt.durchgang || 0) > 0.2) return `Großer Durchgang ${fmtCm(o.opt.durchgang)} mit Schiebetür`;
      if (o.typ === "innenwand") return `Großer Durchgang ${fmtCm(o.opt.durchgang)} zwischen den Räumen`;
      if (o.typ === "wc") return `Wand-WC${o.mass?.ok ? `, Sitzhöhe ${Math.round(mass(o, "ok") * 100)} cm` : ""}`;
      return `${t} ${fmtCm(o.w)}`;
    }
function sichtbareObjekte(p) { return p.objekte.filter(o => !WANDARTIG[o.typ] || o.typ === "vorwand" || (o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2)); }
function gestaltungText(p) {
  const g = p.gestaltung, n = (obj, v) => obj[v]?.name || v || "–";
  return [["Wandfliese", n(WANDFLIESEN, g.wand)], ["Fliesen", g.fliesenhoehe === "raum" ? "raumhoch" : g.fliesenhoehe === "dusche" ? "Dusche raumhoch, sonst nur Vorwand" : g.fliesenhoehe === "nass" ? "Dusche raumhoch, Vorwand und Fliesenspiegel an Waschtisch/WC" : "1,20 m, darüber Putz"], ["Boden", n(BOEDEN, g.boden)], ["Armaturen", n(ARMATUREN, g.armatur)], ["Möbel", n(MOEBEL, g.moebel)]];
}
/* Daten für die Montageunterlage (globales plan = p) */
function monteurDaten(p) {
  const HAUPT = { wc: ["wc"], waschtisch: ["waschtisch", "waschtischarmatur"], dusche: ["duschwanne", "duscharmatur"], wanne: ["badewanne", "wannenarmatur"] };
  const P = ctx.produkte.filter(x => x.stufe === p.stufe && x.aktiv !== false);
  const n = leitungen(p), W = waende(p.raum);
  const objekte = p.objekte.filter(o => o.typ !== "innenwand").map(o => {
    const z = zeichnungTeile(o), am = achsmasse(p, o);
    const ym = Math.max(1.2, ...z.F.map(q => q.y1), ...z.H.map(x => x[1])) + 0.1;
    const lab = Object.fromEntries((MASSE[o.typ] || []).map(([k, l]) => [k, l]));
    const produkte = (HAUPT[o.typ] || []).map(k => P.find(x => x.kategorie === k)).filter(Boolean);
    if (o.typ === "waschtisch" && o.opt.spiegel !== false) { const sp = P.find(x => x.kategorie === "spiegel"); if (sp) produkte.push(sp); }
    return {
      id: o.id, typ: o.typ, name: o.typ === "heizkoerper" ? (o.opt.art === "platte" ? "Heizkörper" : "Badheizkörper") : TYPEN[o.typ].name, text: beschreibeObjekt(o),
      groesse: `${Math.round(o.w * 100)} × ${Math.round(o.d * 100)} cm`,
      achse: isFinite(am.links) && o.typ !== "vorwand" ? `${Math.round(am.links * 100)} cm / ${Math.round(am.rechts * 100)} cm` : "",
      svg: svgAnsicht(z.F, o.w, z.P, z.H, "Ansicht", null, ym),
      hoehen: z.H.map(([k, hh]) => [lab[k] || (k === "oben" ? "Oberkante" : k), Math.round(hh * 100) + " cm"]),
      produkte: produkte.map(x => ({ id: x.id, hersteller: x.hersteller || "", bezeichnung: x.bezeichnung, artikelnummer: x.artikelnummer || "", zeichnungen: x.zeichnungen || [], datenblatt_pfad: x.datenblatt_pfad || null, datenblatt_url: x.datenblatt_url || null, seite: x.produkt_seite || null })),
    };
  });
  const material = [];
  objekte.forEach(o => o.produkte.forEach(x => { const m = material.find(y => y.id === x.id); if (m) m.menge++; else material.push({ ...x, menge: 1 }); }));
  const strang = p.strang ? `Wand ${WAND(clamp(p.strang.wand, 0, W.length - 1))}, ${fmtM(p.strang.pos)} vom Wandanfang` : "";
  return {
    leitungen: ["kw", "ww", "aw50", "aw100"].filter(m => n.laenge[m] > 0.005).map(m => [MEDIEN[m].name, fmtM(n.laenge[m])]),
    gefaelle: n.anzahl ? `Entferntester Abwasseranschluss ${fmtCm(n.maxFall)} über Rohsohle am Strang` : "",
    strang, hinweise: hinweise(p), notizen: p.notizen || {}, objekte, material,
    stufe: ctx.einst[p.stufe]?.bezeichnung || p.stufe,
    raumform: polygon(p.raum).length + " Ecken",
    waende: W.map(w => [`Wand ${WAND(w.i)}`, fmtM(w.len)]),
    tueren: (p.raum.tueren || []).map((t, i) => `Tür ${i + 1}: Wand ${WAND(t.wand)}, ${fmtM(t.pos)} vom Wandanfang, ${fmtCm(t.breite)} breit`),
    fenster: alleFenster(p.raum).map((f, i, a) => `Fenster${a.length > 1 ? " " + (i + 1) : ""}: Wand ${WAND(f.wand)}, ${fmtM(f.pos)} vom Wandanfang, ${fmtCm(f.breite)} breit, Brüstung ${fmtCm(f.bruestung)}`).join(" · "),
  };
}
/* Bilder und Texte für Kunden-PDF: rendert Vorher/Nachher unsichtbar */
async function bericht(daten, opt = {}) {
  const h = huelleAus(daten), monteur = !!opt.monteur;
  const alt = { plan, huelle, renderer, ansichtKamera, ansicht, auswahl, ctx };
  ctx = { produkte: [], bausteine: [], einst: {}, eur: v => v, ...(ctx || {}), ...(opt.ctx || {}) };
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:fixed;left:-4000px;top:0;width:1200px;height:820px;pointer-events:none";
  document.body.appendChild(cv);
  const out = { varianten: {} };
  try {
    const r = new Renderer(cv);
    renderer = r; huelle = h; ansicht = monteur ? "installateur" : "kunde"; auswahl = null;
    for (const k of ["ist", "neu"]) {
      const p = h.varianten[k]; if (!p) continue;
      plan = p;
      const sz = baueSzene(p, ansicht); r.setze(sz.meshes, sz.raum);
      const bilder = {};
      for (const m of ["ecke", "oben"]) {
        kameraStart(m); r.zeichne();
        bilder[m] = cv.toDataURL("image/jpeg", 0.88);
        await new Promise(res => setTimeout(res, 30));
      }
      const b = p.barrierefrei ? barrierePruefung(p) : null;
      out.varianten[k] = {
        bilder, svg: svgPlan().replace(/ id="p3svg"/, ""),
        flaeche: Math.abs(flaeche(polygon(p.raum))), hoehe: p.raum.hoehe,
        gestaltung: gestaltungText(p),
        objekte: sichtbareObjekte(p).map(beschreibeObjekt),
        barriere: b ? { titel: bfStufe(p) === "R" ? "Rollstuhlgerecht nach DIN 18040-2 (R)" : "Barrierefrei nach DIN 18040-2", ok: b.ok, fehlt: b.fehlt } : null,
      };
      if (monteur) Object.assign(out.varianten[k], monteurDaten(p));
    }
    try { r.gl.getExtension("WEBGL_lose_context")?.loseContext(); } catch (_) { }
  } finally {
    cv.remove();
    plan = alt.plan; huelle = alt.huelle; renderer = alt.renderer; ansichtKamera = alt.ansichtKamera; ansicht = alt.ansicht; auswahl = alt.auswahl; ctx = alt.ctx;
  }
  return out;
}
function kundenPanel() {
  const g = plan.gestaltung;
  if (ctx.nurAnsicht) {
    const name = (obj, v) => esc(obj[v]?.name || v || "–");
    const objekte = sichtbareObjekte(plan);
    const beschr = beschreibeObjekt;
    const k = ctx.preise ? kosten() : null;
    return `<div class="p3kv"><div>
    <h2>Gestaltung</h2>
    <dl class="summe">
      <dt>Wandfliese</dt><dd>${name(WANDFLIESEN, g.wand)}</dd>
      <dt>Fliesen</dt><dd>${g.fliesenhoehe === "raum" ? "raumhoch" : g.fliesenhoehe === "dusche" ? "Dusche raumhoch, sonst nur Vorwand" : g.fliesenhoehe === "nass" ? "Dusche raumhoch, Vorwand und Fliesenspiegel an Waschtisch/WC" : "1,20 m, darüber Putz"}</dd>
      <dt>Boden</dt><dd>${name(BOEDEN, g.boden)}</dd>
      <dt>Armaturen</dt><dd>${name(ARMATUREN, g.armatur)}</dd>
      <dt>Möbel</dt><dd>${name(MOEBEL, g.moebel)}</dd>
    </dl></div><div>
    <h2>${huelle.aktiv === "ist" ? "Heute im Bad" : "Ausstattung"}</h2>
    <ul class="p3dbl">${objekte.map(o => `<li>${esc(beschr(o))}</li>`).join("")}</ul></div></div>
    ${huelle.aktiv === "neu" ? barrierePanel() : ""}
    ${k && huelle.aktiv === "neu" ? `<h2 style="margin-top:6px">Kostenrahmen</h2><dl class="summe"><dt>Voraussichtlich</dt><dd class="gross">${ctx.eur(k.von)} – ${ctx.eur(k.bis)}</dd></dl>` : ""}`;
  }
  const k = kosten();
  const stufen = ["basis", "komfort", "premium"];
  const opt = (id, label, obj, val) => `<label class="feld" for="${id}">${label}<select id="${id}">${Object.entries(obj).map(([key, v]) => `<option value="${key}" ${key === val ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></label>`;
  return `
    <h2>Gestaltung</h2>
    <div class="zeile">${opt("p3gw", "Wandfliese", WANDFLIESEN, g.wand)}${opt("p3gb", "Boden", BOEDEN, g.boden)}</div>
    <div class="zeile">${opt("p3gh", "Fliesenhöhe", { raum: { name: "Raumhoch" }, "120": { name: "1,20 m, darüber Putz" }, dusche: { name: "Dusche raumhoch, sonst nur Vorwand" }, nass: { name: "Dusche + Vorwand + Spiegel an Waschtisch/WC" } }, g.fliesenhoehe)}${opt("p3ga", "Armaturen", ARMATUREN, g.armatur)}${opt("p3gm", "Möbel", MOEBEL, g.moebel)}</div>
    ${barrierePanel()}
    ${huelle.aktiv === "ist" ? `<div class="hinweis">Das ist der Ist-Zustand. Den Kostenrahmen siehst du in der Variante „Nachher“.</div>` : `<h2 style="margin-top:6px">Kostenrahmen</h2>
    <div class="stufen" role="group" aria-label="Ausstattung">${stufen.map(s => `<button class="stufe" data-p3stufe="${s}" aria-pressed="${s === plan.stufe}"><b>${esc(ctx.einst[s]?.bezeichnung || s)}</b><span>${esc(ctx.einst[s]?.serie || "")}</span></button>`).join("")}</div>
    <dl class="summe">
      ${k.pos.map(p => `<dt>${esc(p.txt)}</dt><dd>${p.preis == null ? '<span class="fehlt">Preis fehlt</span>' : ctx.eur(p.preis)}</dd>`).join("")}
      <dt>Pauschale Rückbau, Installation, Fliesen, Montage</dt><dd>${k.pauschale ? ctx.eur(k.pauschale) : '<span class="fehlt">nicht hinterlegt</span>'}</dd>
      <dt style="padding-top:8px">Voraussichtlich</dt><dd class="gross" style="padding-top:4px">${ctx.eur(k.von)} – ${ctx.eur(k.bis)}</dd>
    </dl>
    ${k.fehlt ? `<div class="hinweis">${k.fehlt} Position(en) ohne Preis. Unter „Einstellungen“ ergänzen.</div>` : ""}`}`;
}
function installateurPanel() {
  const n = leitungen(plan), h = hinweise(plan);
  const zeile = (m) => n.laenge[m] > 0.005 ? `<dt><i class="p3dot" style="background:${MEDIEN[m].farbe}"></i>${MEDIEN[m].name}</dt><dd>${fmtM(n.laenge[m])}</dd>` : "";
  const W = waende(plan.raum);
  return `${barrierePanel()}
    <h2>Leitungen</h2>
    <dl class="summe">${["kw", "ww", "aw50", "aw100"].map(zeile).join("") || "<dt>Keine Entnahmestellen im Plan</dt><dd></dd>"}</dl>
    <p class="leise" style="margin:0">Richtwerte ohne Formteile und Verschnitt. Trinkwasser waagerecht in 30 / 36 cm Höhe in der Vorwand, Abwasser mit 2 % Gefälle zum Strang.</p>
    ${n.anzahl ? `<div class="hinweis">Gefälle: Der entfernteste Abwasseranschluss liegt <b>${fmtCm(n.maxFall)}</b> über Rohsohle am Strang. Strang in Wand ${WAND(clamp(plan.strang.wand, 0, W.length - 1))}, ${fmtM(plan.strang.pos)} vom Wandanfang.</div>` : ""}
    ${h.length ? h.map(x => `<div class="fehler">${esc(x)}</div>`).join("") : `<p class="leise" style="margin:0">Keine Kollisionen gefunden.</p>`}
    ${notizenPanel()}`;
}
function panel() {
  const o = plan.objekte.find(x => x.id === auswahl);
  if (!o) return `<p class="leise" style="margin:0">Kein Objekt ausgewählt.</p>`;
  const t = TYPEN[o.typ], am = achsmasse(plan, o);
  const num = (id, val, label) => `<label class="feld" for="${id}" style="flex:1 1 110px">${label}<input type="number" id="${id}" value="${Math.round(val * 100)}" step="1" min="10" max="400" inputmode="numeric"></label>`;
  let opt = "";
  if (o.typ === "vorwand") opt = `<label class="feld" for="p3oh" style="flex:1 1 150px">Höhe<select id="p3oh"><option value="halb" ${o.opt.hoch !== "raum" ? "selected" : ""}>halbhoch mit Ablage (114 cm)</option><option value="raum" ${o.opt.hoch === "raum" ? "selected" : ""}>raumhoch</option></select></label>`;
  if (o.typ === "innenwand") opt = `<label class="feld" for="p3odg" style="flex:1 1 140px">Durchgang (cm, 0 = keiner)<input type="number" id="p3odg" value="${Math.round((o.opt.durchgang || 0) * 100)}" min="0" max="300" step="1" inputmode="numeric"></label><label class="feld" for="p3odp" style="flex:1 1 140px">Durchgang ab Wandende (cm)<input type="number" id="p3odp" value="${Math.round((o.opt.dpos ?? Math.max(0, (o.w - (o.opt.durchgang || 0)) / 2)) * 100)}" min="0" max="1000" step="1" inputmode="numeric"></label>${(o.opt.durchgang || 0) > 0.2 ? `<label class="feld" for="p3ost" style="flex:1 1 160px">Durchgang<select id="p3ost"><option value="offen" ${!o.opt.schiebetuer ? "selected" : ""}>offen, eckig</option><option value="schiebe" ${o.opt.schiebetuer ? "selected" : ""}>mit Schiebetür (vor der Wand)</option></select></label>` : ""}`;
  if (o.typ === "heizkoerper") opt = `<label class="feld" for="p3oart" style="flex:1 1 160px">Bauart<select id="p3oart"><option value="bad" ${o.opt.art !== "platte" ? "selected" : ""}>Badheizkörper (Handtuch)</option><option value="platte" ${o.opt.art === "platte" ? "selected" : ""}>Flach-/Kompaktheizkörper</option></select></label>`;
  if (o.typ === "dusche") opt = `<label class="feld" for="p3oab" style="flex:1 1 140px">Abtrennung<select id="p3oab">${[["glas", "Glaswand"], ["vorhang", "Duschvorhang"], ["keine", "keine"]].map(([k, t]) => `<option value="${k}" ${(o.opt.abtrennung || "glas") === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>${(o.opt.abtrennung || "glas") === "glas" ? `<label class="feld" for="p3ogl" style="flex:1 1 140px">Glaswand<select id="p3ogl"><option value="walkin" ${o.opt.glas !== "voll" ? "selected" : ""}>Walk-in (bis 1 m)</option><option value="voll" ${o.opt.glas === "voll" ? "selected" : ""}>Über die ganze Länge</option></select></label>` : ""}<label class="zeile" for="p3obg" style="gap:8px;align-self:flex-end;min-height:46px"><input type="checkbox" id="p3obg" ${o.opt.bodengleich !== false ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--blau)"> bodengleich</label>`;
  if (o.typ === "waschtisch") opt = `<label class="zeile" for="p3ous" style="gap:8px;min-height:46px"><input type="checkbox" id="p3ous" ${o.opt.unterschrank !== false ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--blau)"> Unterschrank</label><label class="zeile" for="p3osp" style="gap:8px;min-height:46px"><input type="checkbox" id="p3osp" ${o.opt.spiegel !== false ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--blau)"> Spiegel</label>`;
  return `<div class="stapel" style="gap:10px;border-top:1px solid var(--linie);padding-top:12px">
    <div class="zeile" style="justify-content:space-between"><h3>${esc(t.name)}</h3>
      <div class="zeile" style="gap:6px"><button class="btn klein" id="p3dreh">Drehen</button><button class="btn klein" id="p3weg">Entfernen</button></div></div>
    <div class="zeile">${num("p3ow", o.w, "Breite (cm)")}${num("p3od", o.d, "Tiefe (cm)")}${opt}</div>
    <div class="zeile" style="gap:6px;align-items:center">
      <span class="leise">Verschieben entlang der Wand:</span>
      <button class="btn klein" data-schub="-0.05">−5</button><button class="btn klein" data-schub="-0.01">−1</button>
      <button class="btn klein" data-schub="0.01">+1</button><button class="btn klein" data-schub="0.05">+5 cm</button>
    </div>
    ${o.typ === "innenwand" ? `<div class="zeile" style="gap:6px;align-items:center"><span class="leise">Quer verschieben:</span><button class="btn klein" data-quer="-0.05">−5</button><button class="btn klein" data-quer="-0.01">−1</button><button class="btn klein" data-quer="0.01">+1</button><button class="btn klein" data-quer="0.05">+5 cm</button></div>` : ""}
    <p class="leise" style="margin:0">Achsmaß zur Wand links <b>${isFinite(am.links) ? fmtCm(am.links) : "–"}</b>, rechts <b>${isFinite(am.rechts) ? fmtCm(am.rechts) : "–"}</b>.</p>
  </div>`;
}

function aktualisiere(o = {}) {
  if (!ctx || !ctx.box.isConnected) return;
  if (o.nur2d) {
    const alt = document.getElementById("p3svg");
    const tmp = document.createElement("div"); tmp.innerHTML = svgPlan();
    const neu = tmp.firstElementChild;
    if (alt) { alt.setAttribute("viewBox", neu.getAttribute("viewBox")); alt.innerHTML = neu.innerHTML; }
    else { document.getElementById("p3plan").innerHTML = ""; document.getElementById("p3plan").appendChild(neu); bindePlan(); }
    if (o.panel) { document.getElementById("p3panel").innerHTML = panel(); bindePanel(); }
    clearTimeout(aktualisiere._t); aktualisiere._t = setTimeout(neuZeichnen3D, 60);
    if (!o.ohneSpeichern) speichere();
    return;
  }
  zeichneSeite();
  if (!o.ohneSpeichern) speichere();
}

function zeichneSeite() {
  const cam = renderer ? { ...renderer.cam } : null;
  if (renderer) { try { renderer.gl.getExtension("WEBGL_lose_context")?.loseContext(); } catch (_) { } }
  const offen = ctx.box.querySelector("details.p3raum")?.open; if (offen != null) plan._raumOffen = offen;
  ctx.box.innerHTML = html();
  const canvas = document.getElementById("p3canvas");
  try {
    renderer = new Renderer(canvas);
    if (cam) renderer.cam = cam; else kameraStart("ecke");
    bindeKamera(canvas);
    new ResizeObserver(() => frame()).observe(canvas);
    neuZeichnen3D();
  } catch (e) {
    canvas.replaceWith(Object.assign(document.createElement("div"), { className: "fehler", textContent: e.message }));
    renderer = null;
  }
  bindePlan(); bindePanel(); bindeFormular();
}

function bindePanel() {
  if (ctx.nurAnsicht) return;
  const o = plan.objekte.find(x => x.id === auswahl);
  if (!o) return;
  const $ = id => document.getElementById(id);
  $("p3dreh").onclick = () => { o.rot = (o.rot + 90) % 360; aktualisiere({ nur2d: true, panel: true }); };
  $("p3weg").onclick = () => { plan.objekte = plan.objekte.filter(x => x !== o); auswahl = null; aktualisiere({ nur2d: true, panel: true }); };
  $("p3ow").onchange = e => { o.w = clamp(Number(e.target.value) / 100, 0.1, 4); einrasten(plan, o); aktualisiere({ nur2d: true, panel: true }); };
  $("p3od").onchange = e => { o.d = clamp(Number(e.target.value) / 100, 0.05, 3); einrasten(plan, o); aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3ost")) $("p3ost").onchange = e => { o.opt.schiebetuer = e.target.value === "schiebe"; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3odg")) $("p3odg").onchange = e => { o.opt.durchgang = clamp(Number(e.target.value) / 100, 0, o.w); setTimeout(() => aktualisiere({ nur2d: true, panel: true }), 0); };
  if ($("p3odp")) $("p3odp").onchange = e => { o.opt.dpos = clamp(Number(e.target.value) / 100, 0, o.w); setTimeout(() => aktualisiere({ nur2d: true, panel: true }), 0); };
  document.querySelectorAll("[data-quer]").forEach(b => b.onclick = () => { const { b: bk } = achsen(o), d = Number(b.dataset.quer); o.x += bk[0] * d; o.y += bk[1] * d; aktualisiere({ nur2d: true, panel: true }); });
  if ($("p3oh")) $("p3oh").onchange = e => { o.opt.hoch = e.target.value; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3oart")) $("p3oart").onchange = e => { o.opt.art = e.target.value; if (e.target.value === "platte" && !o.mass?.h) { o.mass = { ...(o.mass || {}), h: 60, uk: 15 }; } setTimeout(() => aktualisiere({ nur2d: true, panel: true }), 0); };
  if ($("p3oab")) $("p3oab").onchange = e => { o.opt.abtrennung = e.target.value; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3ogl")) $("p3ogl").onchange = e => { o.opt.glas = e.target.value; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3obg")) $("p3obg").onchange = e => { o.opt.bodengleich = e.target.checked; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3ous")) $("p3ous").onchange = e => { o.opt.unterschrank = e.target.checked; aktualisiere({ nur2d: true, panel: true }); };
  if ($("p3osp")) $("p3osp").onchange = e => { o.opt.spiegel = e.target.checked; aktualisiere({ nur2d: true, panel: true }); };
  document.querySelectorAll("[data-schub]").forEach(b => b.onclick = () => {
    const { u } = achsen(o), d = Number(b.dataset.schub);
    const mit = o.typ === "vorwand" ? plan.objekte.filter(x => x !== o && vorwandHinter(plan, x) === o) : [];
    o.x += u[0] * d; o.y += u[1] * d; mit.forEach(m => { m.x += u[0] * d; m.y += u[1] * d; });
    aktualisiere({ nur2d: true, panel: true });
  });
}
function bindeFormular() {
  const $ = id => document.getElementById(id);
  const r = plan.raum;
  document.querySelectorAll("[data-variante]").forEach(b => b.onclick = () => { if (b.dataset.variante !== huelle.aktiv) wechsleVariante(b.dataset.variante); });
  if ($("p3skizzeDatei")) $("p3skizzeDatei").onchange = e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) skizzeEinlesen(f); };
  bindeSkizze(); bindeKi();
  if ($("p3bf")) $("p3bf").onchange = e => { const v = e.target.value; plan.barrierefrei = v === "aus" ? false : v; setTimeout(() => aktualisiere({ panel: true }), 0); };
  document.querySelectorAll("[data-ansicht]").forEach(b => b.onclick = () => { ansicht = b.dataset.ansicht; aktualisiere({ ohneSpeichern: true }); });
  document.querySelectorAll("[data-kamera]").forEach(b => b.onclick = () => { if (!renderer) return; kameraStart(b.dataset.kamera); $("p3geh").hidden = renderer.cam.modus !== "auge"; ctx.box.querySelector(".p3tipp").textContent = renderer.cam.modus === "auge" ? "Wischen zum Umschauen, Pfeile zum Gehen" : "Wischen zum Drehen, zwei Finger oder Mausrad zum Zoomen"; });
  if ($("p3vor")) { $("p3vor").onclick = () => gehe(0.25); $("p3zur").onclick = () => gehe(-0.25); }
  if (ctx.nurAnsicht) return;
  document.querySelectorAll("[data-neu]").forEach(b => b.onclick = () => {
    const typ = b.dataset.neu, t = TYPEN[typ], poly = polygon(r);
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const o = { mass: {}, id: uid(), typ, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, rot: 0, w: t.w, d: t.d, opt: typ === "vorwand" ? { hoch: "halb" } : typ === "dusche" ? { bodengleich: true } : typ === "waschtisch" ? { unterschrank: true, spiegel: true } : {} };
    plan.objekte.push(o);
    if (typ === "innenwand") { o.rot = 90; o.w = Math.min(2.0, Math.max(...ys) - Math.min(...ys)); } else platziere(plan, o);
    if (typ === "wc" && !vorwandHinter(plan, o)) {
      // Vorwand automatisch dahinter setzen
      const { b: bk, u } = achsen(o);
      const v = { id: uid(), typ: "vorwand", x: o.x + bk[0] * (o.d / 2 + 0.10) , y: o.y + bk[1] * (o.d / 2 + 0.10), rot: o.rot, w: 1.20, d: 0.20, opt: { hoch: "halb" } };
      plan.objekte.push(v); einrasten(plan, v, true);
      const { f } = achsen(v);
      o.x = v.x + f[0] * (v.d / 2 + o.d / 2); o.y = v.y + f[1] * (v.d / 2 + o.d / 2); o.rot = v.rot;
      void u;
    }
    auswahl = o.id; aktualisiere({ nur2d: true, panel: true });
  });
  document.querySelectorAll("[data-notiz]").forEach(i => i.onchange = () => { plan.notizen[i.dataset.notiz] = i.value; speichere(); });
  if ($("p3ntext")) $("p3ntext").onchange = e => { plan.notizen.text = e.target.value; speichere(); };
  document.querySelectorAll("[data-mobj]").forEach(i => i.onchange = () => {
    const o = plan.objekte.find(x => x.id === i.dataset.mobj); if (!o) return;
    const v = i.value.trim(); if (v === "") delete o.mass[i.dataset.mk]; else o.mass[i.dataset.mk] = clamp(Number(v), 0, 400);
    aktualisiere();
  });
  document.querySelectorAll("[data-dbpfad]").forEach(async el => {
    try {
      const { data } = await ctx.sb.storage.from("bad-datenblaetter").createSignedUrl(el.dataset.dbpfad, 3600 * 6);
      const url = data?.signedUrl; if (!url) throw 0;
      el.innerHTML = el.dataset.art === "pdf"
        ? `<iframe src="${esc(url)}#view=FitH&toolbar=0" title="Herstellerzeichnung"></iframe><a class="btn klein" href="${esc(url)}" target="_blank" rel="noopener">PDF in voller Größe öffnen</a>`
        : `<img src="${esc(url)}" alt="Herstellerzeichnung">`;
    } catch (_) { el.innerHTML = `<span class="leise">Herstellerzeichnung konnte nicht geladen werden.</span>`; }
  });
  document.querySelectorAll("[data-p3stufe]").forEach(b => b.onclick = () => { plan.stufe = b.dataset.p3stufe; aktualisiere(); });
  const g = plan.gestaltung;
  const gs = { p3gw: "wand", p3gb: "boden", p3gh: "fliesenhoehe", p3ga: "armatur", p3gm: "moebel" };
  Object.entries(gs).forEach(([id, k]) => { if ($(id)) $(id).onchange = e => { g[k] = e.target.value; aktualisiere(); }; });
  const n = id => Number($(id).value);
  const raumAend = () => { neuEinrasten(plan); aktualisiere(); };
  $("p3form").onchange = e => {
    if (e.target.value === "frei" && r.form !== "frei") r.punkte = polygon(r).map(q => [r2(q[0]), r2(q[1])]);
    r.form = e.target.value; raumAend();
  };
  if ($("p3L")) $("p3L").onchange = () => { r.laenge = clamp(n("p3L"), 1, 12); raumAend(); };
  if ($("p3B")) $("p3B").onchange = () => { r.breite = clamp(n("p3B"), 1, 12); raumAend(); };
  if ($("p3pkt")) $("p3pkt").onchange = e => {
    const pkte = e.target.value.split(/\n/).map(z => z.trim()).filter(Boolean).map(z => z.split(/[;\t]/).map(v => Number(v.trim().replace(",", "."))));
    if (pkte.length < 3 || pkte.some(q => q.length < 2 || !q.every(isFinite))) { alert2("Bitte mindestens drei Eckpunkte im Format „x ; y“ eingeben."); return; }
    r.punkte = pkte.map(q => [q[0], q[1]]);
    const xs = r.punkte.map(q => q[0]), ys = r.punkte.map(q => q[1]); r.laenge = Math.max(...xs); r.breite = Math.max(...ys);
    setTimeout(raumAend, 0);
  };
  $("p3H").onchange = () => { r.hoehe = clamp(n("p3H"), 1.8, 4); raumAend(); };
  if ($("p3ecke")) { $("p3ecke").onchange = e => { r.ecke = e.target.value; raumAend(); }; $("p3lL").onchange = () => { r.lL = n("p3lL"); raumAend(); }; $("p3lB").onchange = () => { r.lB = n("p3lB"); raumAend(); }; }
  document.querySelectorAll("[data-tuer]").forEach(el => el.onchange = () => { const t = r.tueren[Number(el.dataset.tuer)]; t[el.dataset.tk] = Number(el.value); setTimeout(raumAend, 0); });
  document.querySelectorAll("[data-tuerweg]").forEach(b => b.onclick = () => { r.tueren.splice(Number(b.dataset.tuerweg), 1); raumAend(); });
  $("p3tneu").onclick = () => { r.tueren = r.tueren || []; r.tueren.push({ wand: 0, pos: 0.3, breite: 0.8 }); raumAend(); };
  $("p3fw").onchange = e => { const v = Number(e.target.value); if (v < 0 && (r.weitereFenster || []).length) { r.fenster = r.weitereFenster.shift(); raumAend(); return; } r.fenster = v < 0 ? null : { wand: v, pos: r.fenster?.pos ?? 0.5, breite: r.fenster?.breite ?? 0.8, bruestung: r.fenster?.bruestung ?? 1.1, hoehe: r.fenster?.hoehe ?? 1.0 }; raumAend(); };
  if (r.fenster) ["p3fp:pos", "p3fb:breite", "p3fbr:bruestung", "p3fh:hoehe"].forEach(s => { const [id, k] = s.split(":"); $(id).onchange = () => { r.fenster[k] = n(id); raumAend(); }; });
  document.querySelectorAll("[data-xf]").forEach(el => el.onchange = () => { const f = r.weitereFenster[Number(el.dataset.xf)]; f[el.dataset.xk] = el.tagName === "SELECT" ? Number(el.value) : n(el.id); raumAend(); });
  document.querySelectorAll("[data-xfweg]").forEach(b => b.onclick = () => { r.weitereFenster.splice(Number(b.dataset.xfweg), 1); raumAend(); });
  if ($("p3fneu")) $("p3fneu").onclick = () => { (r.weitereFenster = r.weitereFenster || []).push({ wand: r.fenster.wand, pos: 0.2, breite: 0.8, bruestung: 1.1, hoehe: 1.0 }); raumAend(); };
  $("p3sw").onchange = e => { const v = Number(e.target.value); r.schraege = v < 0 ? null : { wand: v, kniestock: r.schraege?.kniestock ?? 1.0, tiefe: r.schraege?.tiefe ?? 1.2 }; raumAend(); };
  if (r.schraege) { $("p3sk").onchange = () => { r.schraege.kniestock = n("p3sk"); raumAend(); }; $("p3st").onchange = () => { r.schraege.tiefe = n("p3st"); raumAend(); }; }
}


/* ---------- Vorgabe für die Bild-KI (Foto-Entwurf) aus dem 3D-Plan ---------- */
const KI_WAND = { weiss: "white matte tiles 30×60 cm, laid horizontally", hellgrau: "light grey large-format tiles 60×120 cm", beige: "warm sand-beige tiles 30×60 cm, laid horizontally", anthrazit: "anthracite large-format tiles 60×120 cm", gruen: "sage-green small tiles 7.5×30 cm" };
const KI_BODEN = { eiche: "oak-look wood-plank porcelain floor tiles", beton: "concrete-grey floor tiles 60×60 cm", anthrazit: "anthracite floor tiles 60×60 cm", weiss: "white floor tiles 30×30 cm" };
const KI_NAME = { wc: "TOILET", waschtisch: "BASIN", dusche: "SHOWER", wanne: "BATHTUB", vorwand: "PRE-WALL", heizkoerper: "RADIATOR", waschmaschine: "WASHING MACHINE", innenwand: "PARTITION" };
function kiPlan(daten) {
  const h = huelleAus(daten);
  const neu = h.varianten.neu; if (!neu) return null;
  const ist = h.varianten.ist;
  const r = neu.raum, W = waende(r), poly = polygon(r);
  const cm = v => Math.round(v * 100), m2 = v => v.toFixed(2).replace(".", ",");
  const seite = w => w.n[1] > 0.7 ? "top" : w.n[1] < -0.7 ? "bottom" : w.n[0] > 0.7 ? "left" : w.n[0] < -0.7 ? "right" : "diagonal";
  const wandTxt = w => `wall ${WAND(w.i)} (${seite(w)} side of the plan)`;
  // Trennwände und Räume
  const trenn = neu.objekte.filter(o => o.typ === "innenwand");
  const raumVon = (pl, pt) => {
    if (!trenn.length) return "";
    return trenn.map((t, i) => { const { b } = achsen(t), d = (pt[0] - t.x) * b[0] + (pt[1] - t.y) * b[1]; const sx = Math.abs(b[0]) > 0.5 ? (d * b[0] < 0 ? "LEFT" : "RIGHT") : (d * b[1] < 0 ? "UPPER" : "LOWER"); return sx; }).join("/") + " room";
  };
  // An welcher Wand steht ein Objekt?
  const anWand = (pl, o) => {
    const rm = rueckMitte(o);
    let best = null;
    W.forEach(w => { const u = (rm[0] - w.a[0]) * w.dir[0] + (rm[1] - w.a[1]) * w.dir[1], d = Math.abs((rm[0] - w.a[0]) * w.n[0] + (rm[1] - w.a[1]) * w.n[1]); if (u > -0.1 && u < w.len + 0.1 && d < 0.6 && (!best || d < best.d)) best = { w, u, d }; });
    const vw = ["wc", "waschtisch"].includes(o.typ) ? vorwandHinter(pl, o) : null;
    if (vw) { const x = anWand(pl, vw); return { ...x, vor: true }; }
    if (best && best.d < 0.12 + (best.d >= 0.12 ? 0 : 0)) return best;
    const it = pl.objekte.find(t => t.typ === "innenwand" && innen(ecken(t).map(q => q), rm[0] - achsen(o).b[0] * 0.05, rm[1] - achsen(o).b[1] * 0.05));
    if (it) return { innenwand: true };
    return best;
  };
  const lageTxt = (pl, o) => {
    const x = anWand(pl, o), raum = raumVon(pl, [o.x, o.y]);
    if (!x) return `free-standing at about x ${m2(o.x)} m / y ${m2(o.y)} m${raum ? ", " + raum : ""}`;
    if (x.innenwand) return `against the PARTITION wall${raum ? ", in the " + raum : ""}`;
    const { w, u } = x, hw = o.w / 2, von = Math.max(0, u - hw), bis = Math.min(w.len, u + hw);
    const naheA = von < 0.12, naheB = w.len - bis < 0.12;
    const ecke = `${m2(von)}–${m2(bis)} m from its corner with wall ${WAND((w.i - 1 + W.length) % W.length)}${naheA ? `, i.e. right in that corner` : naheB ? `, right in the corner with wall ${WAND((w.i + 1) % W.length)}` : ""}`;
    // Bezug zu Fenstern an derselben Wand (wichtig für die Lage im Foto)
    const bezug = alleFenster(pl.raum).filter(f => f.wand === w.i).map(f => {
      const f0 = f.pos, f1 = f.pos + f.breite, ueber = Math.max(0, Math.min(bis, f1) - Math.max(von, f0));
      if (ueber >= Math.min(o.w, f.breite) * 0.5) return Math.abs((von + bis) / 2 - (f0 + f1) / 2) < 0.15 ? "centred directly BELOW the window" : "directly below the window (partly)";
      if (bis <= f0 && f0 - bis < 0.6) return `just LEFT of the window when facing wall ${WAND(w.i)}`;
      if (von >= f1 && von - f1 < 0.6) return `just RIGHT of the window when facing wall ${WAND(w.i)}`;
      return "";
    }).filter(Boolean);
    // Mittig auf dem Wandabschnitt dieses Raums (Trennwand begrenzt die Wand)?
    let s0 = 0, s1 = w.len, grenze = "";
    pl.objekte.filter(t => t.typ === "innenwand").forEach(t => {
      const { u: tu } = achsen(t);
      [[t.x - tu[0] * t.w / 2, t.y - tu[1] * t.w / 2], [t.x + tu[0] * t.w / 2, t.y + tu[1] * t.w / 2]].forEach(e => {
        const dn = Math.abs((e[0] - w.a[0]) * w.n[0] + (e[1] - w.a[1]) * w.n[1]), ue = (e[0] - w.a[0]) * w.dir[0] + (e[1] - w.a[1]) * w.dir[1];
        if (dn < 0.15 && ue > 0.1 && ue < w.len - 0.1) { if (ue <= von + 0.01) { s0 = Math.max(s0, ue); grenze = "partition"; } else if (ue >= bis - 0.01) { s1 = Math.min(s1, ue); grenze = "partition"; } }
      });
    });
    const mitte = Math.abs((von + bis) / 2 - (s0 + s1) / 2) < 0.12 && (s1 - s0) > o.w + 0.3;
    if (mitte) bezug.unshift(`CENTRED on ${grenze ? `this room's section of wall ${WAND(w.i)} (${m2(s1 - s0)} m between the corner and the partition)` : `wall ${WAND(w.i)}`} — equal free wall space left and right of it`);
    return `against ${wandTxt(w)}${x.vor ? " (in front of the pre-wall)" : ""}, ${ecke}${bezug.length ? ", " + bezug.join(", ") : ""}${raum ? ", in the " + raum : ""}`;
  };
  const besch = o => {
    const g = `${cm(o.w)} × ${cm(o.d)} cm`;
    switch (o.typ) {
      case "wc": return `wall-hung toilet mounted on the pre-wall, seat height ${cm(mass(o, "ok"))} cm`;
      case "waschtisch": return `wall-hung washbasin ${cm(o.w)} cm wide${o.opt.unterschrank === false ? ", WITHOUT vanity unit (free space underneath)" : " with vanity unit"}${o.opt.spiegel !== false ? ", mirror above it on the wall" : ""}`;
      case "dusche": return `${o.opt.bodengleich !== false ? "floor-level walk-in shower (tiled floor, linear/point drain)" : "shower with flat shower tray"} ${g}, ${o.opt.abtrennung === "vorhang" ? "with a shower CURTAIN on a rod (no glass)" : o.opt.abtrennung === "keine" ? "without any screen" : o.opt.glas === "voll" ? "with a frameless clear glass wall along the ENTIRE open long side of the shower" : "with a frameless clear glass walk-in panel (about 1 m)"}`;
      case "wanne": return `built-in bathtub ${g}`;
      case "vorwand": {
        // Wandlänge, an der die Vorwand steht, und was davor montiert ist
        const rm = rueckMitte(o); let wl = 0;
        W.forEach(w => { const u = (rm[0] - w.a[0]) * w.dir[0] + (rm[1] - w.a[1]) * w.dir[1], d = Math.abs((rm[0] - w.a[0]) * w.n[0] + (rm[1] - w.a[1]) * w.n[1]); if (d < 0.08 && u > -0.05 && u < w.len + 0.05) wl = Math.max(wl, w.len); });
        const davor = neu.objekte.filter(x => x !== o && ["wc", "waschtisch"].includes(x.typ) && vorwandHinter(neu, x) === o).map(x => KI_NAME[x.typ].toLowerCase());
        const ganz = wl && o.w >= wl * 0.85;
        const hoehe = o.opt.hoch === "raum" ? "floor-to-ceiling" : `half height (${cm(mass(o, "h"))} cm) with a continuous tiled shelf on top`;
        return `${ganz ? "ONE CONTINUOUS" : ""} tiled pre-wall ${cm(o.w)} cm long${ganz ? " running along the ENTIRE wall from corner to corner (not just behind one object)" : ""}, ${hoehe}${davor.length ? `; the ${davor.join(" AND the ")} ${davor.length > 1 ? "are" : "is"} mounted in front of this same pre-wall` : ""}`;
      }
      case "heizkoerper": return o.opt.art === "platte" ? `white flat panel radiator ${Math.round(o.w * 1000)} × ${Math.round(mass(o, "h") * 1000)} mm` : `white towel-rail radiator ${cm(o.w)} cm wide, ${cm(mass(o, "h"))} cm high`;
      case "waschmaschine": return "washing machine";
      default: return TYPEN[o.typ]?.name || o.typ;
    }
  };
  const g = neu.gestaltung || {};
  const vwTxt = "Every pre-wall is FULLY TILED with these wall tiles: its front face, its sides and its top shelf (half-height pre-walls: tiles up to the shelf at 1,14 m, painted wall above)";
  const fl = g.fliesenhoehe === "dusche" ? `Tiles floor-to-ceiling ONLY inside the shower area. ${vwTxt}. ALL other wall surfaces are smooth painted plaster in off-white — no tiles there.` : g.fliesenhoehe === "nass" ? `Tiles floor-to-ceiling inside the shower area. ${vwTxt}. Behind the washbasin (and behind a toilet without pre-wall) a tiled splash-back panel about 20 cm wider than the object, from the floor up to 1,20 m. ALL other wall surfaces are smooth painted plaster in off-white.` : g.fliesenhoehe === "120" ? "Wall tiles up to 1.20 m height on all walls, smooth painted off-white plaster above." : "Wall tiles floor-to-ceiling on all walls.";
  // Wände mit Türen und Fenstern
  const wandZeilen = W.map(w => {
    const teile = [];
    (r.tueren || []).forEach((t, i) => { if (t.wand === w.i) teile.push(`door ${cm(t.breite)} cm wide at ${m2(t.pos)}–${m2(t.pos + t.breite)} m${raumVon(neu, [w.a[0] + w.dir[0] * (t.pos + t.breite / 2) + w.n[0] * 0.2, w.a[1] + w.dir[1] * (t.pos + t.breite / 2) + w.n[1] * 0.2]) ? " (into the " + raumVon(neu, [w.a[0] + w.dir[0] * (t.pos + t.breite / 2) + w.n[0] * 0.2, w.a[1] + w.dir[1] * (t.pos + t.breite / 2) + w.n[1] * 0.2]) + ")" : ""}`); });
    alleFenster(r).filter(f => f.wand === w.i).forEach(f => { const pm = [w.a[0] + w.dir[0] * (f.pos + f.breite / 2) + w.n[0] * 0.2, w.a[1] + w.dir[1] * (f.pos + f.breite / 2) + w.n[1] * 0.2], rv = raumVon(neu, pm); teile.push(`window ${cm(f.breite)} cm wide at ${m2(f.pos)}–${m2(f.pos + f.breite)} m, sill ${cm(f.bruestung)} cm${rv ? " (in the " + rv + ")" : ""}`); });
    return `- ${wandTxt(w)}: ${m2(w.len)} m long${teile.length ? "; " + teile.join("; ") : ""}`;
  }).filter(Boolean);
  const objZeilen = pl => pl.objekte.filter(o => o.typ !== "innenwand").map(o => `- ${KI_NAME[o.typ] || o.typ}: ${pl === neu ? besch(o) : (TYPEN[o.typ]?.name || o.typ) + " " + cm(o.w) + " × " + cm(o.d) + " cm"}, ${lageTxt(pl, o)}.`);
  const bbx = { x0: Math.min(...poly.map(q => q[0])), x1: Math.max(...poly.map(q => q[0])), y0: Math.min(...poly.map(q => q[1])), y1: Math.max(...poly.map(q => q[1])) };
  const trennZeilen = pl => pl.objekte.filter(o => o.typ === "innenwand").map(o => {
    const { u } = achsen(o), senk = Math.abs(u[1]) > 0.5, dg = o.opt.durchgang || 0;
    const groesse = senk ? `LEFT room about ${m2(o.x - bbx.x0)} m wide, RIGHT room about ${m2(bbx.x1 - o.x)} m wide (both ${m2(bbx.y1 - bbx.y0)} m deep)` : `UPPER room about ${m2(o.y - bbx.y0)} m deep, LOWER room about ${m2(bbx.y1 - o.y)} m deep`;
    let off = "";
    if (dg > 0.2) {
      const dp = clamp(o.opt.dpos ?? (o.w - dg) / 2, 0, Math.max(0, o.w - dg)), a = [o.x + u[0] * (-o.w / 2 + dp), o.y + u[1] * (-o.w / 2 + dp)], b = [o.x + u[0] * (-o.w / 2 + dp + dg), o.y + u[1] * (-o.w / 2 + dp + dg)];
      off = senk ? `, with a wide RECTANGULAR passage (straight flat lintel, sharp square corners, NO arch) ${cm(dg)} cm wide and about 2,10 m high${o.opt.schiebetuer ? `, fitted with a white flush sliding door that runs on a rail in front of the wall on the ${achsen(o).b[0] > 0 ? "LEFT" : "RIGHT"} room side and is shown OPEN, slid aside ${(dp >= dg - 0.05) === (u[1] > 0) ? "towards the top side of the plan" : "towards the bottom side of the plan"}, covering the wall next to the opening` : ""}, from ${m2(Math.min(a[1], b[1]) - bbx.y0)} m to ${m2(Math.max(a[1], b[1]) - bbx.y0)} m measured from the top side of the plan` : `, with a wide RECTANGULAR passage (straight flat lintel, NO arch) ${cm(dg)} cm wide and about 2,10 m high${o.opt.schiebetuer ? ", fitted with a white sliding door shown OPEN beside the opening" : ""}, from ${m2(Math.min(a[0], b[0]) - bbx.x0)} m to ${m2(Math.max(a[0], b[0]) - bbx.x0)} m measured from the left side of the plan`;
    }
    return `- PARTITION wall (${cm(o.d)} cm thick) dividing the bathroom into two rooms: ${groesse}${dg > 0.2 ? off : ", closed (no opening)"}.`;
  });
  // Blick durch den Durchgang: der andere Raum ist hell, groß, eigenes Fenster
  const durchblick = (() => {
    const t = neu.objekte.find(o => o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2); if (!t) return "";
    const { u } = achsen(t), senk = Math.abs(u[1]) > 0.5;
    const raeume = senk ? [["LEFT", o => o.x < t.x, t.x - bbx.x0], ["RIGHT", o => o.x > t.x, bbx.x1 - t.x]] : [["UPPER", o => o.y < t.y, t.y - bbx.y0], ["LOWER", o => o.y > t.y, bbx.y1 - t.y]];
    return raeume.map(([name, drin, breite]) => {
      const fen = alleFenster(r).filter(f => { const w = W[f.wand]; if (!w) return false; const m = [w.a[0] + w.dir[0] * (f.pos + f.breite / 2), w.a[1] + w.dir[1] * (f.pos + f.breite / 2)]; return drin({ x: m[0], y: m[1] }); });
      const ob = neu.objekte.filter(o => o.typ !== "innenwand" && drin(o)).map(o => (KI_NAME[o.typ] || o.typ).toLowerCase());
      return `If the camera stands in the other room and looks through the passage, the ${name} room appears as a spacious, BRIGHT room (about ${m2(breite)} m wide${fen.length ? `, with its own window giving daylight` : ""}) containing: ${ob.join(", ") || "nothing"}. Same floor tiles continue level through the passage, same wall colour and lighting – it must NOT look like a narrow dark niche.`;
    }).join("\n");
  })();
  // Was darf nicht erscheinen?
  const verbot = [];
  const hat = t => neu.objekte.some(o => o.typ === t);
  if (!hat("wanne")) verbot.push("any bathtub");
  if (!hat("waschmaschine")) verbot.push("a washing machine");
  const du = neu.objekte.filter(o => o.typ === "dusche");
  if (du.length && du.every(o => o.opt.abtrennung === "vorhang")) verbot.push("any glass panel, glass wall or glass shower screen (the shower is closed ONLY by a curtain)");
  if (du.length && du.every(o => o.opt.abtrennung === "keine")) verbot.push("any shower screen or curtain");
  if (du.length && du.every(o => o.opt.bodengleich !== false)) verbot.push("a raised shower tray or step (the shower floor is level with the bathroom floor)");
  if (neu.objekte.filter(o => o.typ === "waschtisch").every(o => o.opt.unterschrank === false)) verbot.push("a cabinet under the washbasin");
  verbot.push("a bidet, a second toilet or a second washbasin unless listed above");
  { const wt = neu.objekte.filter(o => o.typ === "waschtisch"); verbot.push(wt.length ? "any mirror, cabinet or lamp left over from the old bathroom — the ONLY mirror is the one directly above the new washbasin" : "any mirror"); }
  if (neu.objekte.some(o => o.typ === "vorwand")) verbot.push("a painted or plastered pre-wall — pre-walls are always tiled");
  if (neu.objekte.some(o => o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2)) verbot.push("an arched, rounded or curved passage — the opening in the partition is strictly rectangular with a straight horizontal lintel");
  // Nebenraum hinter dem Durchgang: Größe verbindlich machen (geht auch in den Bild-Prompt)
  neu.objekte.filter(o => o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2).forEach(t => {
    const { u } = achsen(t), senk = Math.abs(u[1]) > 0.5;
    const seiten = senk ? [["LEFT", t.x - bbx.x0, q => q.x < t.x], ["RIGHT", bbx.x1 - t.x, q => q.x > t.x]] : [["UPPER", t.y - bbx.y0, q => q.y < t.y], ["LOWER", bbx.y1 - t.y, q => q.y > t.y]];
    const tiefe = senk ? bbx.y1 - bbx.y0 : bbx.x1 - bbx.x0;
    seiten.forEach(([name, breite, drin], i) => {
      const andere = seiten[1 - i];
      const ob = neu.objekte.filter(o => o.typ !== "innenwand" && drin(o));
      const dusche = ob.find(o => o.typ === "dusche");
      const fen = alleFenster(r).some(f => { const w = W[f.wand]; if (!w) return false; const m = [w.a[0] + w.dir[0] * (f.pos + f.breite / 2), w.a[1] + w.dir[1] * (f.pos + f.breite / 2)]; return drin({ x: m[0], y: m[1] }); });
      verbot.push(`a small, narrow, shallow or dark ${name} room seen through the passage — that room is ${m2(breite)} m wide and ${m2(tiefe)} m deep${breite > andere[1] + 0.2 ? ` (clearly LARGER than the ${andere[0]} room, ${m2(andere[1])} m)` : ""}${fen ? ", bright with daylight from its own window" : ""}${dusche ? `; its floor-level shower area (${cm(dusche.w)} × ${cm(dusche.d)} cm) is ${lageTxt(neu, dusche).replace(/, in the [A-Z]+ room$/, "")}, touching ${W.filter(w => { const e = ecken(dusche); return e.filter(q => Math.abs((q[0] - w.a[0]) * w.n[0] + (q[1] - w.a[1]) * w.n[1]) < 0.08 && (q[0] - w.a[0]) * w.dir[0] + (q[1] - w.a[1]) * w.dir[1] > -0.05 && (q[0] - w.a[0]) * w.dir[0] + (q[1] - w.a[1]) * w.dir[1] < w.len + 0.05).length >= 2; }).map(w => "wall " + WAND(w.i)).join(" and ") || "one wall"} only, and occupies ONLY that part of the room — the rest of that room is open floor, so the curtain and shower tiles must not run along all walls` : ""}; the passage is ${cm(t.opt.durchgang)} cm wide and about 2,10 m high, so the view through it goes deep into a spacious room`);
    });
  });
  const entfallen = [];
  if (ist) {
    const anz = (v, t) => v.objekte.filter(o => o.typ === t).length;
    ["wanne", "dusche", "waschmaschine", "waschtisch", "wc"].forEach(t => { if (anz(ist, t) > anz(neu, t)) entfallen.push(`The old ${(KI_NAME[t] || t).toLowerCase()} is REMOVED completely — fill its place with wall and floor as described.`); });
    if (ist.objekte.some(o => o.typ === "innenwand" && !(o.opt.durchgang > 0.2)) && neu.objekte.some(o => o.typ === "innenwand" && o.opt.durchgang > 0.2)) entfallen.push("A wide opening is cut into the existing partition wall.");
  }
  const text = [
    `FLOOR PLAN (bird's-eye view; "top/bottom/left/right side of the plan" are plan directions, NOT directions in the photo). Bathroom about ${m2(r.laenge)} × ${m2(r.breite)} m, ceiling height ${m2(r.hoehe)} m, ${r.schraege ? "with a sloped ceiling exactly as visible in the photo" : "FLAT ceiling — there is NO sloped ceiling, do not add one"}.`,
    "WALLS (lettered clockwise; positions on a wall are measured from its corner with the PREVIOUS letter, e.g. on wall B from the corner A/B):",
    ...wandZeilen,
    ...(trenn.length ? ["ROOMS:", ...trennZeilen(neu)] : []),
    ...(ist ? ["CURRENT STATE (what the photo should show today – use it to find out where the camera stands and which wall it looks at):", ...trennZeilen(ist), ...objZeilen(ist)] : []),
    "PLANNED STATE (renovated bathroom – exactly these objects, nothing else):",
    ...objZeilen(neu),
    ...entfallen,
    `Wall tiles: ${KI_WAND[g.wand] || "white matte tiles"}. ${fl}`,
    `Floor: ${KI_BODEN[g.boden] || "neutral floor tiles"}. Fittings: ${g.armatur === "schwarz" ? "matte black" : "chrome"}. Furniture: ${({ eiche: "oak", weiss: "white", anthrazit: "anthracite" })[g.moebel] || "oak"}.`,
    ...(durchblick ? ["VIEW THROUGH THE PASSAGE:", durchblick] : []),
    "If the photo contradicts the plan about walls, windows or doors (e.g. a window the plan does not show), the PHOTO is right for the building itself; the plan decides only the sanitary objects and surfaces.",
    "Only the part of the bathroom visible in the photo appears in the result. Objects in another room or outside the field of view stay invisible (an object in the other room may only be glimpsed through the open passage if the passage is in view).",
    "MUST NOT APPEAR:",
    ...verbot.map(v => "- " + v),
  ].join("\n");
  const t0 = (r.tueren || [])[0], tw = t0 && W[t0.wand];
  const eye = tw ? [tw.a[0] + tw.dir[0] * (t0.pos + t0.breite / 2), tw.a[1] + tw.dir[1] * (t0.pos + t0.breite / 2)] : [r.laenge / 2, r.breite];
  return { text, png: kiGrundriss(neu, eye, tw ? tw.n : [0, -1]) };
}
function kiGrundriss(p, eye, n, de = false) {
  const NAME = de ? { wc: "WC", waschtisch: "WASCHTISCH", dusche: "DUSCHE", wanne: "WANNE", vorwand: "VORWAND", heizkoerper: "HK", waschmaschine: "WM", innenwand: "WAND" } : KI_NAME;
  const r = p.raum, poly = polygon(r), xs = poly.map(q => q[0]), ys = poly.map(q => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), L = Math.max(...xs) - x0, B = Math.max(...ys) - y0;
  const S = 1024, rand = 110, sk = Math.min((S - 2 * rand) / L, (S - 2 * rand) / B);
  const c = document.createElement("canvas"); c.width = S; c.height = S;
  const g = c.getContext("2d");
  const P = (x, y) => [rand + (x - x0) * sk + (S - 2 * rand - L * sk) / 2, rand + (y - y0) * sk + (S - 2 * rand - B * sk) / 2];
  g.fillStyle = "#fff"; g.fillRect(0, 0, S, S);
  g.beginPath(); poly.forEach((q, i) => { const [a, b] = P(...q); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath();
  g.fillStyle = "#f4f4f4"; g.fill(); g.lineWidth = 14; g.strokeStyle = "#111"; g.stroke();
  const W = waende(r);
  const loch = (w, u0, u1, farbe, txt) => {
    const a = P(w.a[0] + w.dir[0] * u0, w.a[1] + w.dir[1] * u0), b = P(w.a[0] + w.dir[0] * u1, w.a[1] + w.dir[1] * u1);
    g.lineWidth = 16; g.strokeStyle = farbe; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
    const m = [(a[0] + b[0]) / 2 - w.n[0] * 38, (a[1] + b[1]) / 2 - w.n[1] * 38];
    g.fillStyle = farbe; g.font = "bold 26px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, ...m);
  };
  (r.tueren || []).forEach(t => { const w = W[t.wand]; if (w) loch(w, t.pos, Math.min(w.len, t.pos + t.breite), "#d33", de ? "TÜR" : "DOOR"); });
  alleFenster(r).filter(f => W[f.wand]).forEach(f => { const w = W[f.wand]; loch(w, f.pos, Math.min(w.len, f.pos + f.breite), "#2a7de1", de ? "FENSTER" : "WINDOW"); });
  const farben = { wc: "#ffffff", waschtisch: "#ffffff", dusche: "#cfe6f7", wanne: "#ffffff", vorwand: "#c9c9c9", heizkoerper: "#ffe2b8", innenwand: "#111", waschmaschine: "#ffffff" };
  p.objekte.slice().sort((a, b) => (a.typ === "vorwand" ? -1 : 0) - (b.typ === "vorwand" ? -1 : 0)).forEach(o => {
    const e = ecken(o).map(q => P(...q));
    g.beginPath(); e.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.closePath();
    g.fillStyle = farben[o.typ] || "#fff"; g.fill(); g.lineWidth = 3; g.strokeStyle = "#333"; g.stroke();
    if (o.typ === "innenwand" && (o.opt.durchgang || 0) > 0.2) {
      const { u } = achsen(o), dg = o.opt.durchgang, dp = clamp(o.opt.dpos ?? (o.w - dg) / 2, 0, Math.max(0, o.w - dg));
      const a = P(o.x + u[0] * (-o.w / 2 + dp), o.y + u[1] * (-o.w / 2 + dp)), b = P(o.x + u[0] * (-o.w / 2 + dp + dg), o.y + u[1] * (-o.w / 2 + dp + dg));
      g.lineWidth = o.d * sk + 6; g.strokeStyle = "#f4f4f4"; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
    }
    if (o.typ !== "innenwand") {
      const m = P(o.x, o.y); g.fillStyle = "#111"; g.font = `bold ${o.typ === "vorwand" || o.typ === "heizkoerper" ? 18 : 24}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(NAME[o.typ] || o.typ, m[0], m[1]);
      if (o.typ === "dusche" && o.opt.abtrennung === "vorhang") { g.font = "18px sans-serif"; g.fillText(de ? "(Vorhang)" : "(curtain)", m[0], m[1] + 26); }
      if (de && o.typ !== "vorwand" && o.typ !== "heizkoerper") { g.font = "18px sans-serif"; g.fillStyle = "#555"; g.fillText(`${Math.round(o.w * 100)} × ${Math.round(o.d * 100)}`, m[0], m[1] + (o.typ === "dusche" && o.opt.abtrennung === "vorhang" ? 50 : 26)); }
    }
  });
  // Blickrichtung der Kamera
  const ep = P(eye[0] - n[0] * 0.05, eye[1] - n[1] * 0.05), ziel = [ep[0] + n[0] * 120, ep[1] + n[1] * 120];
  g.strokeStyle = "#d33"; g.fillStyle = "#d33"; g.lineWidth = 6; g.beginPath(); g.moveTo(...ep); g.lineTo(...ziel); g.stroke();
  const ang = Math.atan2(n[1], n[0]); g.beginPath(); g.moveTo(...ziel); g.lineTo(ziel[0] - 26 * Math.cos(ang - 0.4), ziel[1] - 26 * Math.sin(ang - 0.4)); g.lineTo(ziel[0] - 26 * Math.cos(ang + 0.4), ziel[1] - 26 * Math.sin(ang + 0.4)); g.closePath(); g.fill();
  if (!de) {
    g.font = "bold 22px sans-serif"; g.textAlign = "center"; g.fillText("CAMERA VIEW", ziel[0] + n[0] * 34, ziel[1] + n[1] * 34);
    g.fillStyle = "#333"; g.font = "22px sans-serif"; g.textAlign = "left"; g.fillText("Top view of the renovated bathroom (planning). Not to be drawn into the photo.", 20, S - 24);
  } else {
    g.fillStyle = "#333"; g.font = "22px sans-serif"; g.textAlign = "left";
    g.fillText(`Raum ca. ${(p.raum.laenge).toFixed(2).replace(".", ",")} × ${(p.raum.breite).toFixed(2).replace(".", ",")} m (Innenmaß, aus der Skizze)`, 20, S - 24);
  }
  return c.toDataURL("image/png").split(",")[1];
}

window.Plan3D = {
  kiPlan,
  bericht,
  async zeige(box, c) {
    ctx = { ...c, box };
    box.innerHTML = `<p class="leise">3D-Plan wird geladen …</p>`;
    huelle = await lade(c.projekt); plan = huelle.varianten[huelle.aktiv];
    auswahl = null; status = ""; renderer = null;
    zeichneSeite();
  },
  // für Tests
  _intern: { skizzeZuPlan, barrierePruefung, polygon, waende, leitungen, einrasten, standardPlan, achsmasse, hinweise, platziere, frei, neuEinrasten, ecken, ueberlappen },
};
})();
