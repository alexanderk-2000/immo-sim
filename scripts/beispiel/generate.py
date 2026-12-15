#!/usr/bin/env python3
"""Generates the FICTITIOUS sample documents for the Leipzig example (apps/web/public/beispiel/).

Usage: python3 scripts/beispiel/generate.py   (needs reportlab + Pillow, DejaVu fonts)
All names, addresses and figures are invented. Values match
packages/engine/src/fixtures/leipzig-etw-3zi.ts, except for the deliberate deviations
listed in README_TEXT (so that the review step of the data room has something to find).
"""
import os
import zipfile

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'apps', 'web', 'public', 'beispiel')
FONT_DIR = '/usr/share/fonts/truetype/dejavu'
DISCLAIMER = 'Fiktives Beispiel – nur zu Testzwecken. Alle Namen, Adressen und Zahlen sind erfunden.'

pdfmetrics.registerFont(TTFont('DV', f'{FONT_DIR}/DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('DV-B', f'{FONT_DIR}/DejaVuSans-Bold.ttf'))
pdfmetrics.registerFontFamily('DV', normal='DV', bold='DV-B', italic='DV', boldItalic='DV-B')

H1 = ParagraphStyle('h1', fontName='DV-B', fontSize=17, leading=22, spaceAfter=6)
H2 = ParagraphStyle('h2', fontName='DV-B', fontSize=12, leading=16, spaceBefore=10, spaceAfter=4)
BODY = ParagraphStyle('b', fontName='DV', fontSize=9.5, leading=14, spaceAfter=4)
SMALL = ParagraphStyle('s', fontName='DV', fontSize=8, leading=11, textColor=colors.HexColor('#555555'))
CELL = ParagraphStyle('c', fontName='DV', fontSize=9, leading=12)
CELLB = ParagraphStyle('cb', parent=CELL, fontName='DV-B')


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont('DV-B', 8)
    canvas.setFillColor(colors.HexColor('#b91c1c'))
    canvas.drawString(2 * cm, 1.2 * cm, DISCLAIMER)
    canvas.setFillColor(colors.HexColor('#555555'))
    canvas.setFont('DV', 8)
    canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f'Seite {doc.page}')
    canvas.restoreState()


def table(rows, widths, header=False):
    data = [[Paragraph(str(c), CELLB if (header and i == 0) or j == 0 and not header else CELL)
             for j, c in enumerate(r)] for i, r in enumerate(rows)]
    t = Table(data, colWidths=[w * cm for w in widths])
    style = [
        ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#cbd5e1')),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e2e8f0') if header else colors.white),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ]
    if not header:
        style.append(('BACKGROUND', (0, 0), (0, -1), colors.HexColor('#f1f5f9')))
    t.setStyle(TableStyle(style))
    return t


def build(name, title, story):
    doc = SimpleDocTemplate(os.path.join(OUT, name), pagesize=A4, leftMargin=2 * cm,
                            rightMargin=2 * cm, topMargin=2 * cm, bottomMargin=2.2 * cm,
                            title=title, author='Fiktives Beispiel')
    doc.build(story, onFirstPage=footer, onLaterPages=footer)


def p(text, style=BODY):
    return Paragraph(text, style)


# ---------------------------------------------------------------- Exposé
def expose():
    s = [
        p('Exposé – 3-Zimmer-Eigentumswohnung in Leipzig', H1),
        p('Beispielstraße 12 (fiktiv), 04999 Beispielstadt-Leipzig · WE 7, 3. OG rechts', BODY),
        p(f'<b>{DISCLAIMER}</b>', BODY),
        p('Eckdaten', H2),
        table([
            ['Objektart', 'Eigentumswohnung, vermietet (Kapitalanlage)'],
            ['Lage', 'Leipzig, Sachsen – gewachsenes Gründerzeitviertel, Straßenbahn 250 m'],
            ['Baujahr', '1912, Vollsanierung der Treppenhäuser 1994'],
            ['Wohnfläche', 'ca. 79 m² (laut Exposé; Berechnung nach Wohnflächenverordnung prüfen)'],
            ['Zimmer', '3 (Wohnzimmer, Schlafzimmer, Kinderzimmer/Büro), Küche, Bad, Diele, Balkon'],
            ['Etage', '3. Obergeschoss, Aufzug nicht vorhanden'],
            ['Kaufpreis', '189.000 €'],
            ['Käuferprovision', '3,57 % inkl. MwSt. vom Kaufpreis'],
            ['Miteigentumsanteil', '86,4/1000 am Grundstück (1.100 m²)'],
        ], [4.5, 12.5]),
        p('Objektbeschreibung', H2),
        p('Helle, gut geschnittene Altbauwohnung mit hohen Decken (ca. 3,10 m), Dielenboden und '
          'Südwestbalkon zum ruhigen Innenhof. Die Wohnung ist seit September 2018 unbefristet '
          'an einen zuverlässigen Mieter („Mieter A“) vermietet. Die Fenster wurden 2001 durch '
          'Kunststofffenster mit Isolierverglasung ersetzt, das Bad wurde 2004 modernisiert. '
          'Das Dach wurde laut Verkäufer 2016 überarbeitet.'),
        PageBreak(),
        p('Vermietung und Kosten', H1),
        table([
            ['Mietverhältnis', 'seit 01.09.2018, unbefristet, Mieter A'],
            ['Kaltmiete', '585 € monatlich (7,50 €/m²), zuletzt erhöht zum 01.10.2023'],
            ['Nebenkosten-Vorauszahlung', '160 € monatlich'],
            ['Jahreskaltmiete', '7.020 €'],
            ['Kaufpreisfaktor', 'ca. 26,9-fache Jahreskaltmiete'],
            ['Hausgeld', 'ca. 340 € monatlich, davon nicht umlagefähig ca. 185 € (laut Verwalter, Wirtschaftsplan beachten)'],
            ['Erhaltungsrücklage', 'ca. 60.000 € (Gesamtobjekt, 12 Wohneinheiten)'],
            ['Verwaltung', 'Musterverwaltung GmbH (fiktiv)'],
        ], [4.5, 12.5]),
        p('Energieausweis', H2),
        table([
            ['Ausweisart', 'Verbrauchsausweis, ausgestellt 03/2023, gültig bis 03/2033'],
            ['Energieträger', 'Erdgas, zentrale Heizungsanlage (Niedertemperaturkessel), Baujahr Heizung 1996'],
            ['Endenergieverbrauch', '142 kWh/(m²·a)'],
            ['Energieeffizienzklasse', 'E'],
            ['Warmwasser', 'zentral, in der Heizkostenabrechnung enthalten'],
        ], [4.5, 12.5]),
        p('Hinweise', H2),
        p('Alle Angaben ohne Gewähr; sie beruhen auf Auskünften des Verkäufers. '
          'Wohnfläche, Hausgeld und Rücklage sind anhand der Originalunterlagen '
          '(Teilungserklärung, Wirtschaftsplan, Protokolle) zu verifizieren.', SMALL),
    ]
    build('Expose_Leipzig_ETW.pdf', 'Exposé Leipzig ETW (fiktiv)', s)


# ---------------------------------------------------------------- Wirtschaftsplan
def wirtschaftsplan():
    s = [
        p('Wirtschaftsplan 2026', H1),
        p('WEG Beispielstraße 12 (fiktiv), 04999 Beispielstadt-Leipzig · Verwaltung: Musterverwaltung GmbH (fiktiv)', BODY),
        p(f'<b>{DISCLAIMER}</b>', BODY),
        p('Einheit WE 7 (3. OG rechts) – Miteigentumsanteil 86,4/1000', H2),
        table([
            ['Position', 'WE 7 €/Jahr', 'WE 7 €/Monat', 'umlagefähig?'],
            ['Heizung und Warmwasser (Gas)', '936', '78,00', 'ja'],
            ['Wasser/Abwasser (Allgemein)', '264', '22,00', 'ja'],
            ['Müllabfuhr, Straßenreinigung', '144', '12,00', 'ja'],
            ['Hausmeister, Treppenhausreinigung', '180', '15,00', 'ja'],
            ['Gebäudeversicherung', '216', '18,00', 'ja'],
            ['Grundsteuer', '108', '9,00', 'ja'],
            ['Allgemeinstrom', '72', '6,00', 'ja'],
            ['<b>Summe umlagefähig</b>', '<b>1.920</b>', '<b>160,00</b>', ''],
            ['Zuführung Erhaltungsrücklage', '960', '80,00', 'nein'],
            ['Verwaltervergütung (WEG)', '420', '35,00', 'nein'],
            ['Laufende Instandhaltung', '660', '55,00', 'nein'],
            ['Bankgebühren, Sonstiges', '180', '15,00', 'nein'],
            ['<b>Summe nicht umlagefähig</b>', '<b>2.220</b>', '<b>185,00</b>', ''],
            ['<b>Hausgeld gesamt</b>', '<b>4.140</b>', '<b>345,00</b>', ''],
        ], [7, 3, 3.2, 3.2], header=True),
        p('Erhaltungsrücklage (Gesamtobjekt, 12 Wohneinheiten, 1.000/1.000 MEA)', H2),
        table([
            ['Stand 31.12.2025', '48.600 €'],
            ['Geplante Zuführung 2026', '11.111 € (davon WE 7: 960 €)'],
            ['Voraussichtlicher Stand 31.12.2026', '59.711 € (abzüglich geplanter Ausgaben)'],
            ['Geplante Entnahmen 2026', 'keine'],
        ], [6, 11]),
        p('Hinweise', H2),
        p('Die Zuführung zur Erhaltungsrücklage ist für den Eigentümer erst bei Verausgabung durch die WEG '
          'als Werbungskosten abziehbar. Wohnfläche WE 7 laut Teilungserklärung: 78,0 m². '
          'Gesamtwohnfläche des Hauses: 902 m².', BODY),
    ]
    build('Wirtschaftsplan_2026.pdf', 'Wirtschaftsplan 2026 (fiktiv)', s)


# ---------------------------------------------------------------- Protokoll
def protokoll():
    s = [
        p('Protokoll der ordentlichen Eigentümerversammlung 2026', H1),
        p('WEG Beispielstraße 12 (fiktiv) · 12.05.2026, 18:00 Uhr, Gemeindesaal Beispielstadt', BODY),
        p(f'<b>{DISCLAIMER}</b>', BODY),
        p('Anwesend: 9 von 12 Eigentümern (722,6/1000 MEA), Beschlussfähigkeit festgestellt. '
          'Versammlungsleitung: Frau Muster (Musterverwaltung GmbH, fiktiv).', BODY),
        p('TOP 1 – Genehmigung Wirtschaftsplan 2026', H2),
        p('Der Wirtschaftsplan 2026 mit einem Hausgeld für WE 7 von 345 €/Monat (davon 160 € umlagefähig) '
          'wird mehrheitlich genehmigt (9 Ja, 0 Nein, 0 Enthaltungen).'),
        p('TOP 2 – Sanierung des Daches', H2),
        p('Das Dach (Neueindeckung 1991, Ausbesserungen 2016 am Nordgiebel) weist Feuchtigkeitsschäden '
          'im Dachstuhl auf. Beschluss: Die vollständige <b>Dachsanierung wird für das Jahr 2028</b> '
          'vorgesehen. Geschätzte Gesamtkosten: 118.000 € (Angebot Dachdeckerei Beispiel, fiktiv). '
          'Finanzierung: Entnahme aus der Erhaltungsrücklage in Höhe von 45.000 € und '
          '<b>Sonderumlage von 73.000 €</b>, fällig zum 01.03.2028 nach Miteigentumsanteilen '
          '(Anteil WE 7: 86,4/1000 = 6.307 €). Abstimmung: 8 Ja, 1 Nein.'),
        p('TOP 3 – Heizungsanlage', H2),
        p('Die zentrale Gasheizung stammt aus dem <b>Baujahr 1996</b>. Der Verwalter wird beauftragt, '
          'bis zur nächsten Versammlung Angebote für einen Heizungstausch (Anforderungen GEG, '
          'kommunale Wärmeplanung) einzuholen. Ein Austausch bis spätestens 2029 wird angestrebt; '
          'ein Beschluss über die Kosten erfolgt noch nicht.'),
        p('TOP 4 – Fassade und Steigleitungen', H2),
        p('Die Fassade (Anstrich 1994) und die Steigleitungen (Baujahr 1989) werden beobachtet. '
          'Kein Beschluss; eine Kostenschätzung liegt nicht vor.'),
        p('TOP 5 – Verschiedenes', H2),
        p('Hausordnung bleibt unverändert. Nächste Versammlung voraussichtlich Mai 2027. '
          'Ende der Versammlung: 20:15 Uhr.'),
        Spacer(1, 12),
        p('Beispielstadt, 13.05.2026 – gez. Muster (Verwaltung), gez. Beispiel (Beirat) – fiktiv', SMALL),
    ]
    build('Protokoll_Eigentuemerversammlung_2026.pdf', 'Protokoll Eigentümerversammlung 2026 (fiktiv)', s)


# ---------------------------------------------------------------- Mietvertrag
def mietvertrag():
    s = [
        p('Wohnraummietvertrag – Auszug', H1),
        p(f'<b>{DISCLAIMER}</b>', BODY),
        table([
            ['Vermieter', 'Verkäufer Beispiel (fiktiv)'],
            ['Mieter', 'Mieter A (Name aus Datenschutzgründen entfernt)'],
            ['Mietobjekt', 'Beispielstraße 12, 04999 Beispielstadt-Leipzig, 3. OG rechts (WE 7), 3 Zimmer, Küche, Bad, Balkon, Kellerabteil Nr. 7'],
            ['Wohnfläche (vertraglich)', 'ca. 77,5 m²'],
            ['Vertragsschluss', '20.08.2018'],
            ['Mietbeginn', '01.09.2018, unbefristet'],
            ['Kaltmiete bei Mietbeginn', '520 € monatlich'],
            ['Letzte Mieterhöhung', 'zum 01.10.2023 auf 585 € monatlich (§ 558 BGB, Zustimmung erteilt)'],
            ['Aktuelle Kaltmiete', '585 € monatlich (7,50 €/m² bezogen auf 78 m²)'],
            ['Nebenkostenvorauszahlung', '160 € monatlich, jährliche Abrechnung'],
            ['Kaution', '1.560 € (drei Monatskaltmieten bei Mietbeginn), als Sparbuch angelegt'],
            ['Kündigungsfrist Mieter', '3 Monate'],
            ['Schönheitsreparaturen', 'Mieter trägt laufende Schönheitsreparaturen, Kleinreparaturen bis 100 € je Einzelfall, max. 8 % der Jahreskaltmiete'],
            ['Staffel-/Indexvereinbarung', 'keine'],
        ], [5, 12]),
        Spacer(1, 10),
        p('Auszug aus dem Mietvertrag vom 20.08.2018; nur ausgewählte Angaben, Unterschriften und '
          'personenbezogene Daten entfernt.', SMALL),
    ]
    build('Mietvertrag_Auszug.pdf', 'Mietvertrag Auszug (fiktiv)', s)


# ---------------------------------------------------------------- Grundriss
def grundriss():
    PPM = 118  # pixels per metre
    W, H = 1600, 1700
    ox, oy = 110, 300  # origin of the flat (top-left of the rooms)
    img = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(img)
    f = lambda sz, b=False: ImageFont.truetype(f'{FONT_DIR}/DejaVuSans{"-Bold" if b else ""}.ttf', sz)
    # rooms: name, x(m), y(m), w, h, fill, factor (WoFlV)
    rooms = [
        ('Wohnzimmer', 0, 0, 4.7, 4.5, '#fef3c7', 1.0),
        ('Schlafzimmer', 4.7, 0, 3.4, 4.5, '#dbeafe', 1.0),
        ('Kinderzimmer', 8.1, 0, 2.3, 4.5, '#dcfce7', 1.0),
        ('Diele / Flur', 0, 4.5, 4.7, 2.9, '#f1f5f9', 1.0),
        ('Bad', 4.7, 4.5, 2.3, 2.9, '#cffafe', 1.0),
        ('Küche', 7.0, 4.5, 3.4, 2.9, '#fee2e2', 1.0),
        ('Balkon', 0.9, -1.6, 3.0, 1.6, '#e7e5e4', 0.25),
    ]
    px = lambda x: ox + x * PPM
    py = lambda y: oy + y * PPM
    d.text((ox, 40), 'Grundriss WE 7, 3. OG rechts – Beispielstraße 12, Leipzig (fiktiv)', fill='black', font=f(34, True))
    d.text((ox, 90), 'Maße in Metern, Flächen nach WoFlV (Balkon zu 25 %) – Fiktives Beispiel – nur zu Testzwecken', fill='#b91c1c', font=f(22))
    total = 0.0
    lines = []
    for name, x, y, w, h, fill, k in rooms:
        d.rectangle([px(x), py(y), px(x + w), py(y + h)], fill=fill)
    for name, x, y, w, h, fill, k in rooms:
        wall = 4 if name == 'Balkon' else 8
        d.rectangle([px(x), py(y), px(x + w), py(y + h)], outline='#111827', width=wall)
        area = w * h
        total += area * k
        suffix = f' ({area:.2f} m² × 25 %)' if k < 1 else ''
        lines.append((name, w, h, area, k))
        cx, cy = px(x + w / 2), py(y + h / 2)
        d.text((cx, cy - 20), name, fill='black', font=f(26, True), anchor='mm')
        d.text((cx, cy + 14), f'{w:.2f} × {h:.2f} m', fill='#374151', font=f(21), anchor='mm')
        d.text((cx, cy + 42), f'{area:.2f} m²' + (' (25 %)' if k < 1 else ''), fill='#374151', font=f(21), anchor='mm')
    # doors (white gaps) and windows (blue bars)
    def gap(x1, y1, x2, y2, colr='white', wd=10):
        d.line([px(x1), py(y1), px(x2), py(y2)], fill=colr, width=wd)
    gap(2.0, 7.4, 3.0, 7.4)  # entrance door
    d.text((px(2.5), py(7.4) - 24), 'Wohnungstür', fill='#111827', font=f(20), anchor='mm')
    gap(1.2, 4.5, 2.2, 4.5)  # Diele -> Wohnzimmer
    gap(4.7, 3.0, 4.7, 3.9)  # WZ -> SZ? (kept closed in reality; visual door)
    gap(4.7, 5.3, 4.7, 6.2)  # Diele -> Bad
    gap(7.0, 5.0, 7.0, 6.0, 'white')  # Bad -> Küche passage
    gap(1.3, 0, 3.4, 0)  # Balkontür WZ
    for (x1, y1, x2, y2) in [(5.4, 0, 7.4, 0), (8.5, 0, 9.9, 0), (0, 1.0, 0, 3.2), (7.6, 7.4, 9.8, 7.4), (10.4, 5.2, 10.4, 6.6)]:
        gap(x1, y1, x2, y2, '#60a5fa', 10)
    # dimension lines
    def dim_h(x1, x2, y, label, off=0):
        yy = py(y) + off
        d.line([px(x1), yy, px(x2), yy], fill='#374151', width=2)
        for xx in (x1, x2):
            d.line([px(xx), yy - 9, px(xx), yy + 9], fill='#374151', width=2)
        d.text(((px(x1) + px(x2)) / 2, yy - 16), label, fill='#374151', font=f(20), anchor='mm')
    def dim_v(y1, y2, x, label, off=0):
        xx = px(x) + off
        d.line([xx, py(y1), xx, py(y2)], fill='#374151', width=2)
        for yy in (y1, y2):
            d.line([xx - 9, py(yy), xx + 9, py(yy)], fill='#374151', width=2)
        d.text((xx + 12, (py(y1) + py(y2)) / 2), label, fill='#374151', font=f(20), anchor='lm')
    dim_h(0, 4.7, 7.4, '4,70 m', 55)
    dim_h(4.7, 8.1, 7.4, '3,40 m', 55)
    dim_h(8.1, 10.4, 7.4, '2,30 m', 55)
    dim_h(0, 10.4, 7.4, 'Gesamtbreite 10,40 m', 105)
    dim_v(0, 4.5, 10.4, '4,50 m', 55)
    dim_v(4.5, 7.4, 10.4, '2,90 m', 55)
    dim_v(0, 7.4, 10.4, '7,40 m', 150)
    # area table
    ty = py(7.4) + 150
    d.text((ox, ty), 'Flächenberechnung (WoFlV)', fill='black', font=f(26, True))
    ty += 42
    for name, w, h, area, k in lines:
        d.text((ox, ty), f'{name}', fill='black', font=f(22))
        d.text((ox + 330, ty), f'{w:.2f} m × {h:.2f} m = {area:.2f} m²', fill='black', font=f(22))
        d.text((ox + 760, ty), f'× {int(k * 100)} %  = {area * k:.2f} m²', fill='black', font=f(22))
        ty += 32
    d.line([ox, ty, ox + 1000, ty], fill='black', width=2)
    d.text((ox, ty + 10), 'Wohnfläche gesamt', fill='black', font=f(24, True))
    d.text((ox + 760, ty + 10), f'{total:.2f} m²  (≈ 78 m²)', fill='black', font=f(24, True))
    # north arrow + scale bar
    d.polygon([(1400, 250), (1425, 310), (1400, 295), (1375, 310)], fill='#111827')
    d.text((1400, 230), 'N', fill='black', font=f(28, True), anchor='mm')
    d.line([1150, 200, 1150 + 2 * PPM, 200], fill='black', width=6)
    d.text((1150 + PPM, 178), 'Maßstab 2 m', fill='black', font=f(20), anchor='mm')
    img = img.convert('P', palette=Image.ADAPTIVE, colors=64)
    img.save(os.path.join(OUT, 'Grundriss_Leipzig_ETW.png'), optimize=True)
    return total


README_TEXT = f"""BEISPIELUNTERLAGEN – Leipzig-ETW 3 Zimmer (Immo-Sim)
{DISCLAIMER}

Zum Szenario "Leipzig-ETW 3-Zimmer (Beispiel)" (Startseite -> Beispielobjekte). Im Datenraum
(/datenraum) hochladen; die Extraktion schlaegt Werte mit Quelle vor, die du pruefst.

Dateien
- Expose_Leipzig_ETW.pdf                  Eckdaten, Beschreibung, Energieausweis, Miete, Hausgeld
- Wirtschaftsplan_2026.pdf                Hausgeld-Aufteilung, Erhaltungsruecklage, MEA 86,4/1000
- Protokoll_Eigentuemerversammlung_2026.pdf  Dachsanierung 2028, Sonderumlage, Heizung Baujahr 1996
- Mietvertrag_Auszug.pdf                  Mietbeginn, Kaltmiete, letzte Erhoehung, NK-Vorauszahlung
- Grundriss_Leipzig_ETW.png               bemasster Grundriss (fuer den 3D-Zwilling /zwilling)

Absichtliche Abweichungen (zum Pruefen im Review)
1. Wohnflaeche: Expose "ca. 79 m2", Mietvertrag "ca. 77,5 m2", Teilungserklaerung/Wirtschaftsplan und
   Grundriss (WoFlV) 78 m2 -> Szenario nutzt 78 m2.
2. Hausgeld: Expose "ca. 340 EUR", Wirtschaftsplan 345 EUR (160 umlagefaehig + 185 nicht umlagefaehig).
3. Erhaltungsruecklage: Expose "ca. 60.000 EUR", Wirtschaftsplan Stand 31.12.2025: 48.600 EUR.
4. Dach: Expose "2016 ueberarbeitet", Protokoll: Dachsanierung 2028 geplant (118.000 EUR, Sonderumlage
   73.000 EUR, Anteil WE 7: 6.307 EUR).
5. Heizung: Baujahr 1996 (Expose + Protokoll), Austausch bis ca. 2029 angestrebt, noch ohne Beschluss.
"""


def make_zip(files):
    with open(os.path.join(OUT, 'README.txt'), 'w', encoding='utf-8') as fh:
        fh.write(README_TEXT)
    zpath = os.path.join(OUT, 'Beispiel_Datenraum_Leipzig.zip')
    with zipfile.ZipFile(zpath, 'w', zipfile.ZIP_DEFLATED) as z:
        for name in files + ['README.txt']:
            z.write(os.path.join(OUT, name), name)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    expose()
    wirtschaftsplan()
    protokoll()
    mietvertrag()
    total = grundriss()
    print(f'Wohnfläche WoFlV: {total:.2f} m²')
    make_zip([
        'Expose_Leipzig_ETW.pdf',
        'Wirtschaftsplan_2026.pdf',
        'Protokoll_Eigentuemerversammlung_2026.pdf',
        'Grundriss_Leipzig_ETW.png',
        'Mietvertrag_Auszug.pdf',
    ])
