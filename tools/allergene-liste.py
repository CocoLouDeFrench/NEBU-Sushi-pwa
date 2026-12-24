#!/usr/bin/env python3
"""Allergen- und Zusatzstoffliste.
  python3 tools/allergene-liste.py export LISTE.xlsx              leere Liste zum Ausfüllen
  python3 tools/allergene-liste.py import LISTE.xlsx [ZIEL.json]  ausgefüllte Liste → shop-addon/allergene.json
Übernommen werden nur Zeilen mit Geprüft = Ja. Mixboxen ergeben sich aus ihren Sorten."""
import json, re, subprocess, sys, datetime
from pathlib import Path
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule

ROOT = Path(__file__).resolve().parent.parent
K = json.loads(subprocess.run(['node', str(ROOT / 'scripts/allergene-export.mjs')], capture_output=True, text=True, check=True).stdout)
A, Z, SPEISEN, KINDER = K['allergene'], K['zusatzstoffe'], K['speisen'], K['kinderhinweis']
BOXEN = {'p056': 'p015 p017 p027 p026', 'p057': 'p027 p029 p047', 'p058': 'p026 p017 p018 p031',
         'p059': 'p052 p051 p054 p053 p016 p018 p026 p027 p012 p013 p032 p031', 'p060': 'p015 p017 p041 p032 p031',
         'p061': 'p042 p015 p026 p012 p032', 'p062': 'p048 p047 p025 p028', 'p063': 'p027 p026 p029 p037 p047',
         'p064': 'p032 p031 p034 p033 p038 p039'}
BOXEN = {k: v.split() for k, v in BOXEN.items()}
# Nur Suchhilfe: Wort in Name oder Beschreibung → welche Packung und welche Spalten prüfen. Keine Aussage über den Inhalt.
HINWEISE = [
 (r'miso', 'Misopaste, Brühe (Dashi)', 'A D F', '4'), (r'edamame|tofu|inari', 'Soja/Tofu', 'F', ''), (r'inari', 'Marinade der Tofutaschen', 'A F', '4 9'),
 (r'kimchi', 'Kimchi (Fischsauce, Garnelenpaste)', 'A B D F', '2 4'), (r'wakame', 'Seetangsalat', 'A F K', '1 4 9'), (r'gyoza', 'Gyoza-Teig und Füllung', 'A F K', '4'),
 (r'lachs|salmon|sake|rainbow', 'Lachs', 'D', '1'), (r'thunfisch|tuna|maguro|tekka', 'Thunfisch', 'D', '1 3'), (r'masago', 'Masago', 'A D F', '1 2 4 9'),
 (r'surimi|kani', 'Surimi', 'A B C D F', '1 4'), (r'garnele|ebi', 'Garnelen', 'B L', '2 3 5 8'), (r'frittiert', 'Panade/Tempura, Frittierfett', 'A C F G', ''),
 (r'omelett|tamago', 'Omelett', 'A C D F', '2 4 9'), (r'frischkäse|cream', 'Frischkäse', 'G', '2'), (r'mayonnaise', 'Mayonnaise', 'A C F J', '2 3 4 9'),
 (r'trüffel', 'Trüffelprodukt', '', '4'), (r'teriyaki', 'Teriyakisauce', 'A F K', '1 2'), (r'sesam', 'Sesam', 'K', ''), (r'sesamsauce', 'Zutaten der Sesamsauce', 'A F H', ''),
 (r'sojasauce', 'Sojasauce', 'A F', '2'), (r'scharf|pikant|mariniert|sriracha', 'Marinade/Chilisauce', 'A D F K', '2 4'), (r'oshinko|rettich\b', 'Eingelegter Rettich', 'A F L', '1 2 4 5 9'),
 (r'kampyo|kanpyo|japanischem kürbis', 'Kampyo', 'A F L', '2 5'), (r'eingelegten roten zwiebeln', 'Eingelegte Zwiebeln', 'L', '5'), (r'ingwer', 'Eingelegter Ingwer', 'L', '1 2 5 9'),
 (r'wasabi|meerrettich', 'Wasabi', 'J', '1'), (r'reis|maki|nigiri|gunkan|roll|dragon|hot spicy|rainbow|salmon on fire|veggie dream', 'Reisessig-Mischung', 'A L', ''),
 (r'coca-cola', 'Etikett der Flasche', '', '1 11'), (r'zero', 'Etikett der Flasche', '', '9 10')]
# Rezeptur vom Inhaber bestätigt: Die Angaben der Zutat müssen beim Gericht mindestens auch stehen.
# Spicy Mayonnaise = japanische Mayonnaise + Sriracha, enthalten in Hot Spicy Salmon, Hot Spicy Tuna, Red Dragon, Rainbow und Salmon on Fire.
REZEPTUR = {'p067': 'p068', **{i: 'p067' for i in ('p049', 'p050', 'p052', 'p053', 'p054')}}
AUSNAHME = {'p069': 'Eingelegter Rettich'}  # Wasabi: „Meerrettich“ ist kein Rettich-Pickle
def hinweis(s):
    if s['id'] in BOXEN: return 'Ergibt sich aus: ' + ', '.join(next(x['name'] for x in SPEISEN if x['id'] == i) for i in BOXEN[s['id']]), set(), set()
    t, namen, a, z = (s['name'] + ' ' + s['text']).lower(), [], set(), set()
    for muster, packung, al, zu in HINWEISE:
        if re.search(muster, t) and AUSNAHME.get(s['id']) != packung:
            if packung not in namen: namen.append(packung)
            a |= set(al.split()); z |= set(zu.split())
    ohne = 'Bowl OHNE Sauce ausfüllen. ' if s['sauce'] else ''
    return ohne + (('Packung prüfen: ' + ', '.join(namen)) if namen else 'Zutaten prüfen'), a, z

KOPF, START = 4, 5
C_ID, C_KAT, C_NAME, C_STAT, C_TEXT, C_HIN, C_A = 1, 2, 3, 4, 5, 6, 7
C_GET = C_A + len(A); C_NUSS = C_GET + 1; C_Z = C_NUSS + 1; C_SPUR = C_Z + len(Z); C_OK = C_SPUR + 1; C_VON = C_OK + 1; C_FARB = C_VON + 1
T_FARB = 'Farbstoff mit Kinderhinweis (E-Nummer)'
F = lambda **k: Font(name='Arial', size=k.pop('size', 10), **k)
fill = lambda c: PatternFill('solid', start_color=c)
GELB, HELL, GRAU, DUNKEL, GOLD = fill('FFF9D6'), fill('FFD98A'), fill('EDEDED'), fill('1A1A1A'), fill('F6C700')
duenn = Side(style='thin', color='CFCFCF'); RAHMEN = Border(left=duenn, right=duenn, top=duenn, bottom=duenn)

def export(ziel):
    wb = Workbook(); an = wb.active; an.title = 'Anleitung'; ws = wb.create_sheet('Liste')
    zeile = {s['id']: START + i for i, s in enumerate(SPEISEN)}; ende = START + len(SPEISEN) - 1
    ws['A1'] = 'NEBU Sushi: Allergene und Zusatzstoffe'; ws['A1'].font = F(size=16, bold=True)
    ws['A2'] = 'Gelbe Felder ausfüllen: „x“ = enthalten, leer = nicht enthalten. Orange = dort besonders genau auf der Packung nachsehen. Zeile fertig: Geprüft auf „Ja“ stellen.'; ws['A2'].font = F()
    for a, b, t in ((C_A, C_NUSS, 'ALLERGENE'), (C_Z, C_SPUR - 1, 'ZUSATZSTOFFE'), (C_SPUR, C_FARB, 'ABSCHLUSS')):
        ws.merge_cells(start_row=3, start_column=a, end_row=3, end_column=b); c = ws.cell(3, a, t); c.font = F(bold=True, color='FFFFFF'); c.fill = DUNKEL; c.alignment = Alignment(horizontal='center')
    kopf = {C_ID: 'Nr.', C_KAT: 'Kategorie', C_NAME: 'Gericht', C_STAT: 'Status', C_TEXT: 'Beschreibung im Shop', C_HIN: 'Suchhilfe', C_GET: 'Welches Getreide? (z. B. Weizen)', C_NUSS: 'Welche Nüsse?', C_SPUR: 'Kann Spuren enthalten von (freiwillig)', C_OK: 'Geprüft', C_VON: 'Wer und wann', C_FARB: T_FARB}
    kopf.update({C_A + i: f'{k}  {n}' for i, (k, n) in enumerate(A)}); kopf.update({C_Z + i: f'{k}  {n}' for i, (k, n) in enumerate(Z)})
    for c, t in kopf.items():
        x = ws.cell(KOPF, c, t); x.font = F(bold=True); x.fill = GOLD; x.border = RAHMEN
        hoch = C_A <= c < C_GET or C_Z <= c < C_SPUR
        x.alignment = Alignment(text_rotation=90 if hoch else 0, horizontal='center' if hoch else 'left', vertical='bottom', wrap_text=True)
        ws.column_dimensions[L(c)].width = {C_ID: 6, C_KAT: 13, C_NAME: 27, C_STAT: 17, C_TEXT: 40, C_HIN: 40, C_GET: 18, C_NUSS: 14, C_SPUR: 20, C_OK: 10, C_VON: 18, C_FARB: 20}.get(c, 5)
    ws.row_dimensions[KOPF].height = 190
    for s in SPEISEN:
        r, box = zeile[s['id']], BOXEN.get(s['id']); t, ha, hz = hinweis(s)
        ref = lambda c: [f'{L(c)}{zeile[i]}' for i in box]
        oder = lambda c: '=IF(OR(' + ','.join(f'{x}="x"' for x in ref(c)) + '),"x","")'
        for c, v in ((C_ID, s['id']), (C_KAT, s['kategorie']), (C_NAME, s['name']), (C_TEXT, s['text']), (C_HIN, t)): ws.cell(r, c, v)
        ca, ch, ok = f'{L(C_A)}{r}', f'{L(C_A + [k for k, _ in A].index("H"))}{r}', f'{L(C_OK)}{r}'
        ws.cell(r, C_STAT, f'=IF({ok}<>"Ja","offen",IF(AND({ca}="x",{L(C_GET)}{r}=""),"Getreide fehlt",IF(AND({ch}="x",{L(C_NUSS)}{r}=""),"Nussart fehlt","fertig")))')
        if box:
            for c in [*range(C_A, C_GET), *range(C_Z, C_SPUR)]: ws.cell(r, c, oder(c))
            ws.cell(r, C_GET, f'=IF({ca}="x","siehe Sorten","")'); ws.cell(r, C_NUSS, f'=IF({ch}="x","siehe Sorten","")')
            ws.cell(r, C_FARB, '=IF(OR(' + ','.join(f'LEFT({x},1)="E"' for x in ref(C_FARB)) + '),"siehe Sorten","")')
            ws.cell(r, C_OK, '=IF(AND(' + ','.join(f'{L(C_STAT)}{zeile[i]}="fertig"' for i in box) + '),"Ja","")')
        for c in range(1, C_FARB + 1):
            x = ws.cell(r, c); x.border = RAHMEN; x.font = F(bold=c == C_NAME); mitte = C_A <= c < C_GET or C_Z <= c < C_SPUR or c in (C_OK, C_STAT)
            x.alignment = Alignment(horizontal='center' if mitte else 'left', vertical='center', wrap_text=True)
            if c >= C_A: x.fill = GRAU if box else GELB
        for i, (k, _) in enumerate(A):
            if k in ha: ws.cell(r, C_A + i).fill = HELL
        for i, (k, _) in enumerate(Z):
            if k in hz: ws.cell(r, C_Z + i).fill = HELL
        ws.row_dimensions[r].height = 60 if s['id'] == 'p059' else 45 if len(s['text']) > 80 or len(t) > 80 else 30
    kreuz = DataValidation(type='list', formula1='"x"', allow_blank=True, showErrorMessage=True, error='Bitte „x“ eintragen oder leer lassen.'); ja = DataValidation(type='list', formula1='"Ja"', allow_blank=True, showErrorMessage=True, error='Bitte „Ja“ wählen oder leer lassen.')
    kreuz.add(f'{L(C_A)}{START}:{L(C_GET - 1)}{ende}'); kreuz.add(f'{L(C_Z)}{START}:{L(C_SPUR - 1)}{ende}'); ja.add(f'{L(C_OK)}{START}:{L(C_OK)}{ende}')
    ws.add_data_validation(kreuz); ws.add_data_validation(ja)
    st = f'{L(C_STAT)}{START}:{L(C_STAT)}{ende}'
    ws.conditional_formatting.add(st, FormulaRule(formula=[f'{L(C_STAT)}{START}="fertig"'], fill=PatternFill('solid', bgColor='BFE8C5')))
    ws.conditional_formatting.add(st, FormulaRule(formula=[f'RIGHT({L(C_STAT)}{START},5)="fehlt"'], fill=PatternFill('solid', bgColor='FFB3B3')))
    ws.freeze_panes = ws.cell(START, C_STAT); ws.auto_filter.ref = f'A{KOPF}:{L(C_FARB)}{ende}'
    ws.page_setup.orientation = 'landscape'; ws.page_setup.paperSize = 8; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0; ws.sheet_properties.pageSetUpPr.fitToPage = True; ws.print_title_rows = f'{KOPF}:{KOPF}'

    an.column_dimensions['A'].width = 34; an.column_dimensions['B'].width = 90
    z = [('Allergene und Zusatzstoffe ausfüllen', None, 'titel'),
     ('Stand', f'=COUNTIF(Liste!{st},"fertig")&" von {len(SPEISEN)} Zeilen fertig"', ''), (None, None, ''),
     ('So geht es', None, 'kopf'),
     ('1. Blatt „Liste“ öffnen', 'Nur die gelben Felder ausfüllen. „x“ heißt enthalten, leer heißt nicht enthalten.', ''),
     ('2. Packungen nehmen', 'Zutatenliste jeder verwendeten Zutat lesen, auch Saucen, Marinaden, Panade und Reisessig. Allergene sind dort hervorgehoben.', ''),
     ('3. Getreide und Nüsse benennen', 'Bei A (Gluten) und H (Schalenfrüchte) die genaue Sorte dazuschreiben, zum Beispiel Weizen oder Mandel.', ''),
     ('Farbstoffe', 'Steht auf der Packung ' + ', '.join(KINDER[:-1]) + ' oder ' + KINDER[-1] + ', die E-Nummern in die letzte Spalte schreiben. Der Shop zeigt dann den Hinweis „Kann Aktivität und Aufmerksamkeit bei Kindern beeinträchtigen“.', ''),
     ('4. Zeile abschließen', '„Geprüft“ auf „Ja“ stellen. Erst dann übernimmt der Shop die Zeile. Auch Gerichte ohne Allergene brauchen das „Ja“.', ''),
     ('5. Datei zurückschicken', 'Ich übernehme sie in den Shop.', ''), (None, None, ''),
     ('Mit ChatGPT ausfüllen', None, 'kopf'),
     ('Was ChatGPT braucht', 'Diese Datei, gut lesbare Fotos der Zutatenlisten auf den Packungen und zu jedem Gericht, was wirklich hineinkommt.', ''),
     ('Nichts raten', 'ChatGPT trägt nur ein, was auf einer Packung steht oder was du bestätigst. Die orangen Felder sind keine Vorlage. Bei fehlenden oder unklaren Angaben bleibt die Zeile offen.', ''),
     ('Nur du setzt „Ja“', 'ChatGPT lässt „Geprüft“ leer. Du vergleichst jede Zeile mit der Packung, stellst dann auf „Ja“ und trägst Name und Datum ein.', ''),
     ('Aufbau nicht ändern', 'Blattnamen, Spalten, Reihenfolge, Nummern und Gerichte bleiben gleich, die grauen Zeilen auch. Sonst kann ich die Datei nicht einlesen. Als Excel-Datei (.xlsx) speichern.', ''), (None, None, ''),
     ('Farben', None, 'kopf'),
     ('Orange', 'Suchhilfe: Bei solchen Zutaten kommt das oft vor. Es ist keine Aussage über euer Gericht. Auch hellgelbe Felder prüfen.', 'hell'),
     ('Hellgelb', 'Zum Ausfüllen', 'gelb'), ('Grau', 'Mixboxen: füllen sich aus den einzelnen Sorten von selbst.', 'grau'), (None, None, ''),
     ('Beispiel (erfunden)', None, 'kopf'),
     ('Beispielrolle', 'x bei A, D und F · Welches Getreide: Weizen · x bei 2 · Geprüft: Ja · Wer und wann: Name, 27.12.2026', ''), (None, None, ''),
     ('Hinweise', None, 'kopf'),
     ('Tataki = Tatar', '„Tataki“ in der Nebu Spezial Box und der Nigiri Box entspricht „Tatar“ bei den einzelnen Sorten (vom Inhaber bestätigt am 23.12.2026). Im Shop steht seit Version 29 „Tatar“.', ''),
     ('Sake Bowl und Yasai Bowl', 'Die Bowl ohne Sauce ausfüllen. Die sechs Saucen haben unter „Extras“ eigene Zeilen. Der Shop zeigt zur gewählten Sauce deren Angaben.', ''),
     ('„Vegan“ im Namen', 'Miso Shiru, Goma Wakame, Vegan Roll und Vegan Boxen bitte auf Fischbrühe, Ei und Milch prüfen.', ''),
     ('Beilagen', 'Sojasauce, Wasabi und Ingwer stehen unter „Extras“ und gehören nicht in die Zeilen der Gerichte. Der Shop zeigt ihre Angaben beim Gericht getrennt an.', ''), (None, None, ''),
     ('Grundlage', None, 'kopf'),
     ('Allergene A bis N', 'Die 14 Gruppen aus Anhang II der EU-Verordnung 1169/2011 (LMIV)', ''),
     ('Zusatzstoffe 1 bis 12', 'Übliche Angaben für Speisekarten nach § 5 LMZDV, dazu Koffein und Chinin. Die Bezeichnungen vor dem Start mit der Lebensmittelüberwachung Düsseldorf abgleichen. Bei Fertigprodukten gilt die Angabe des Lieferanten.', '')]
    for i, (a, b, art) in enumerate(z, 1):
        x, y = an.cell(i, 1, a), an.cell(i, 2, b)
        x.font = F(size=16 if art == 'titel' else 12 if art == 'kopf' else 10, bold=True); y.font = F()
        x.alignment = y.alignment = Alignment(wrap_text=art != 'titel', vertical='top')
        if art in ('hell', 'gelb', 'grau'): x.fill = {'hell': HELL, 'gelb': GELB, 'grau': GRAU}[art]
        if b and len(b) > 95: an.row_dimensions[i].height = 28 if len(b) < 190 else 42
    an.sheet_view.showGridLines = False; an.page_setup.fitToWidth = 1; an.page_setup.fitToHeight = 0; an.sheet_properties.pageSetUpPr.fitToPage = True
    wb.save(ziel); print(f'{len(SPEISEN)} Zeilen → {ziel}')

def importieren(quelle, ziel):
    wb = load_workbook(quelle)
    if 'Liste' not in wb.sheetnames: sys.exit('Das Blatt „Liste“ fehlt.')
    ws = wb['Liste']; farbe = str(ws.cell(KOPF, C_FARB).value or '').strip() == T_FARB; t = lambda r, c: str(ws.cell(r, c).value or '').strip(); fehler, g, gesehen = [], {}, set()
    namen = {s['id']: s['name'] for s in SPEISEN}
    if [t(KOPF, C_A + i).split()[:1] for i in range(len(A))] != [[k] for k, _ in A] or [t(KOPF, C_Z + i).split()[:1] for i in range(len(Z))] != [[k] for k, _ in Z] or t(KOPF, C_OK) != 'Geprüft': sys.exit('Spalten wurden verändert.')
    for r in range(START, ws.max_row + 1):
        i = t(r, C_ID)
        if not i: continue
        if i not in namen or namen[i] != t(r, C_NAME) or i in gesehen: fehler.append(f'Zeile {r}: Nummer und Gericht passen nicht zur Karte'); continue
        gesehen.add(i)
        if i in BOXEN: continue
        def kreuze(start, liste):
            for n, (k, _) in enumerate(liste):
                v = t(r, start + n).lower()
                if v == 'x': yield k
                elif v: fehler.append(f'{namen[i]}: „{v}“ bei {k}, erlaubt ist nur x')
        a, z, ok = list(kreuze(C_A, A)), list(kreuze(C_Z, Z)), t(r, C_OK).lower()
        if ok not in ('', 'ja'): fehler.append(f'{namen[i]}: Geprüft muss „Ja“ oder leer sein')
        if ok != 'ja': continue
        if 'A' in a and not t(r, C_GET): fehler.append(f'{namen[i]}: Getreideart fehlt')
        if 'H' in a and not t(r, C_NUSS): fehler.append(f'{namen[i]}: Nussart fehlt')
        eintrag = t(r, C_FARB) if farbe else ''; dazu = [e for e in KINDER if re.search(e[0] + r'\s*' + e[1:] + r'(?!\d)', eintrag, re.I)]
        rest = re.sub(r'E\s*\d+', '', eintrag, flags=re.I).strip(' ,;/')
        if rest and rest.lower() != 'keine' or len(dazu) != len(re.findall(r'\d+', eintrag)): fehler.append(f'{namen[i]}: „{eintrag}“ bei Farbstoff mit Kinderhinweis, erlaubt sind ' + ', '.join(KINDER) + ' oder „keine“')
        if dazu and '1' not in z: fehler.append(f'{namen[i]}: Farbstoff {dazu[0]} ohne x bei 1')
        notiz = ' '.join(x.comment.text for x in ws[r] if x.comment); genannt = [e for e in KINDER if re.search(e[0] + r'\s*' + e[1:] + r'(?!\d)', notiz)]
        if genannt and not eintrag: fehler.append(f'{namen[i]}: Notiz nennt ' + ', '.join(genannt) + ', die Spalte „' + T_FARB + '“ ist leer. E-Nummer oder „keine“ eintragen')
        g[i] = {'a': a, 'z': z, **{k: v for k, v in (('getreide', t(r, C_GET)), ('nuesse', t(r, C_NUSS)), ('spuren', t(r, C_SPUR)), ('farbstoffe', dazu)) if v}}
    for i, zutat in REZEPTUR.items():
        if i in g and zutat in g:
            fehlt = [x for f in ('a', 'z', 'farbstoffe') for x in g[zutat].get(f, []) if x not in g[i].get(f, [])]
            if fehlt: fehler.append(f'{namen[i]}: enthält {namen[zutat]}, dort steht zusätzlich ' + ', '.join(fehlt))
    if len(gesehen) != len(namen): fehler.append('Es fehlen Zeilen: ' + ', '.join(sorted(set(namen) - gesehen)))
    if fehler: sys.exit('Nicht übernommen:\n- ' + '\n- '.join(fehler))
    for b, teile in BOXEN.items():
        if not all(i in g for i in teile): continue
        k = {'a': [x for x, _ in A if any(x in g[i]['a'] for i in teile)], 'z': [x for x, _ in Z if any(x in g[i]['z'] for i in teile)]}
        for f in ('getreide', 'nuesse', 'spuren'):
            w = []
            for i in teile:
                for x in re.split(r'\s*[,;/]\s*', g[i].get(f, '')):
                    if x and x.lower() not in [y.lower() for y in w]: w.append(x)
            if w: k[f] = ', '.join(w)
        w = [e for e in KINDER if any(e in g[i].get('farbstoffe', []) for i in teile)]
        if w: k['farbstoffe'] = w
        k['teile'] = teile
        g[b] = k
    Path(ziel).write_text(json.dumps({'hinweis': 'Wird mit tools/allergene-liste.py aus der ausgefüllten Excel-Liste erzeugt. Nicht von Hand ändern.', 'stand': datetime.date.today().isoformat(), 'gerichte': dict(sorted(g.items()))}, ensure_ascii=False, indent=1) + '\n', encoding='utf8')
    print(f'{len(g)} von {len(namen)} übernommen → {ziel}')

if __name__ == '__main__':
    if len(sys.argv) < 3 or sys.argv[1] not in ('export', 'import'): sys.exit(__doc__)
    export(sys.argv[2]) if sys.argv[1] == 'export' else importieren(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else ROOT / 'shop-addon/allergene.json')
