#!/usr/bin/env python3
"""Databáza doplnkov výživy pre Zdravko z e-shopu MojaLekáreň.sk (kategória Výživové doplnky a vitamíny).

Doplnky výživy ŠÚKL neregistruje, takže úradný zoznam ani príbalové letáky k nim nie sú – údaje z obalu
(zloženie, odporúčané dávkovanie, upozornenia) sú na stránkach lekární. Skript prejde podkategórie doplnkov,
stiahne stránku každého produktu (pomaly, 3 naraz) a z textu dávkovania odhadne, kedy a ako sa užíva.

    python3 scripts/mojalekaren_doplnky.py --cache /tmp/ml > public/zdravko/supplements-db.js

--cache: priečinok na medzivýsledky (zoznam produktov, stiahnuté údaje) – opakované spustenie pokračuje.
--offline: nič nesťahovať, len zostaviť súbor z cache.
"""
import argparse
import html
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

BASE = 'https://www.mojalekaren.sk'
PRODUCTS_ALL = set()  # všetky produkty zo sitemap (naplní collect)
ROOT = '/vyzivove-doplnky/'
ROOT_NAME = 'Výživové doplnky a vitamíny'


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def get(url):
    code = b''
    for i in range(4):
        r = subprocess.run(['curl', '-sS', '--compressed', '--max-time', '60', '-w', '\n%{http_code}', url], capture_output=True)
        body, _, code = r.stdout.rpartition(b'\n')
        if code == b'200':
            return body.decode('utf-8', 'replace')
        if code == b'404':
            return None
        time.sleep(3 * (i + 1))
    log('nepodarilo sa', url, code)
    return None


def sitemap(name):
    """Adresy zo sitemap (gzip alebo text), napr. product, product/1, category."""
    r = subprocess.run(['curl', '-sS', '--compressed', '--max-time', '120', BASE + '/feed/sitemap/' + name], capture_output=True)
    data = r.stdout
    if data[:2] == b'\x1f\x8b':
        import gzip
        data = gzip.decompress(data)
    return [u.replace(BASE, '') for u in re.findall(r'<loc>([^<]+)</loc>', data.decode('utf-8', 'replace'))]


def crumbs(s):
    nav = re.search(r'data-test="breadcrumbs"(.*?)</nav>', s, re.S)
    if not nav:
        return []
    return [html.unescape(re.sub(r'<svg.*?</svg>|<[^>]+>', '', x, flags=re.S)).strip()
            for x in re.findall(r'<a\s[^>]*?href="/[^"]+"[^>]*>(.*?)</a>', nav.group(1), re.S)]


# ---- 1) zoznam produktov z podkategórií --------------------------------------------------------------

def collect(cache):
    path = os.path.join(cache, 'catmap.json')
    if os.path.exists(path):
        return json.load(open(path))
    products = PRODUCTS_ALL
    for name in ['product'] + ['product/%d' % i for i in range(1, 10)]:
        got = sitemap(name)
        if not got and name != 'product':
            break
        products.update(got)
    cats = set(sitemap('category'))
    log('produktov v sitemap', len(products), 'kategórií', len(cats))
    seen, queue, catmap = set(), [ROOT], {}
    while queue:
        c = queue.pop(0)
        if c in seen:
            continue
        seen.add(c)
        s = get(BASE + c)
        time.sleep(0.7)
        if not s:
            continue
        cr = crumbs(s)
        if c != ROOT and (not cr or cr[0] != ROOT_NAME):
            continue
        links = list(dict.fromkeys(re.findall(r'href="(?:https://www\.mojalekaren\.sk)?(/[a-z0-9.\-]+/)"', s)))
        title = re.search(r'<h1[^>]*>(.*?)</h1>', s, re.S)
        catmap[c] = {
            'title': html.unescape(re.sub(r'<[^>]+>', '', title.group(1))).strip() if title else '',
            'crumbs': cr,
            'products': [u for u in links if u in products],
        }
        queue += [u for u in links if u in cats and u not in seen]
        log('kategória', len(catmap), c, len(catmap[c]['products']))
    json.dump(catmap, open(path, 'w'), ensure_ascii=False)
    return catmap


def paginate(cache, catmap):
    """Hlavné podkategórie (Vitamíny, Imunita …) strana po strane – prvá strana ukáže len 24 produktov."""
    path = os.path.join(cache, 'catmap.json')
    for c, v in catmap.items():
        if v.get('paged') or v['crumbs'] != [ROOT_NAME]:
            continue
        have = set(v['products'])
        for n in range(2, 400):
            s = get(BASE + c + '?strana=%d' % n)
            time.sleep(0.7)
            if not s:
                break
            links = list(dict.fromkeys(re.findall(r'href="(?:https://www\.mojalekaren\.sk)?(/[a-z0-9.\-]+/)"', s)))
            new = [u for u in links if u in PRODUCTS_ALL and u not in have]
            if not new:
                break
            v['products'] += new
            have.update(new)
        v['paged'] = True
        log('strany', c, len(v['products']))
        json.dump(catmap, open(path, 'w'), ensure_ascii=False)
    return catmap


# ---- 2) údaje z obalu na stránke produktu -----------------------------------------------------------

# nadpisy častí popisu (rôzne výrobky ich píšu rôzne)
HEAD_RE = re.compile(r'^(Zloženie produktu|Zložka|Hodnoty|Odporúčané dávkovanie.*|Odporúčané použitie.*|Dávkovanie.*|Spôsob použitia.*|'
                     r'Dôležité upozornenia|Upozornenie|Upozornenia|Množstvo v balení|Informácie o produkte|Popis produktu|Výživové údaje)$')
DOSAGE_RE = re.compile(r'^(Odporúčané dávkovanie.*|Odporúčané použitie.*|Dávkovanie.*|Spôsob použitia.*)$')


def text_lines(s):
    t = re.sub(r'<script.*?</script>|<style.*?</style>|<svg.*?</svg>', '', s, flags=re.S)
    t = re.sub(r'<br\s*/?>', '\n', t)
    t = html.unescape(re.sub(r'<[^>]+>', '\n', t)).replace('\xa0', ' ')
    t = re.sub(r'[ \t]+', ' ', t)
    return [l.strip() for l in t.split('\n') if l.strip()]


def section(lines, head):
    """Text pod nadpisom (head = text alebo regulárny výraz) po ďalší nadpis."""
    match = head.match if hasattr(head, 'match') else (lambda l: l == head)
    i = next((k for k, l in enumerate(lines) if len(l) < 70 and match(l)), None)
    if i is None:
        return ''
    out = []
    for l in lines[i + 1:]:
        if (len(l) < 70 and HEAD_RE.match(l)) or len(out) > 40:
            break
        out.append(l)
    return '\n'.join(out)


def info(lines, label):
    for i, l in enumerate(lines):
        if l == label + ':' and i + 1 < len(lines):
            return lines[i + 1]
    return ''


def parse(url, s, leaflets):
    ld = {}
    for m in re.finditer(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', s, re.S):
        try:
            j = json.loads(m.group(1))
        except ValueError:
            continue
        if isinstance(j, dict) and j.get('@type') == 'Product':
            ld = j
    lines = text_lines(s)
    return {
        'url': url,
        'name': html.unescape(ld.get('name', '')),
        'brand': html.unescape((ld.get('brand') or {}).get('name', '')),
        'desc': html.unescape(re.sub(r'<[^>]+>', ' ', ld.get('description', ''))).replace('\xa0', ' ').strip(),
        'crumbs': crumbs(s),
        'per_dose': section(lines, 'Zložka') or section(lines, 'Hodnoty'),
        'dosage': section(lines, DOSAGE_RE),
        'warnings': section(lines, 'Dôležité upozornenia'),
        'form': info(lines, 'Forma výrobku'),
        'contains': info(lines, 'Obsahuje zložku'),
        'for': info(lines, 'Určené pre'),
        'leaflet': (url + 'pribalovy-letak/') in leaflets,
    }


def download(cache, urls):
    path = os.path.join(cache, 'products.jsonl')
    done = set()
    if os.path.exists(path):
        for l in open(path):
            try:
                done.add(json.loads(l)['url'])
            except ValueError:
                pass
    todo = [u for u in urls if u not in done]
    log('stiahnuť', len(todo), 'z', len(urls))
    if not todo:
        return
    leaflets = set(sitemap('product-attachment'))
    out = open(path, 'a')

    def work(u):
        s = get(BASE + u)
        time.sleep(0.5)
        return u, s

    with ThreadPoolExecutor(3) as ex:
        for n, (u, s) in enumerate(ex.map(work, todo), 1):
            if s:
                out.write(json.dumps(parse(u, s, leaflets), ensure_ascii=False) + '\n')
                out.flush()
            if n % 100 == 0:
                log('stiahnuté', n, '/', len(todo))


# ---- 3) kedy a ako užiť – z textu dávkovania ----------------------------------------------------------

def fold(s):
    s = re.sub(r'[\u2010-\u2015\u2212]', '-', s.lower())
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


NUMBERS = {'jednu': 1, 'jedna': 1, 'jeden': 1, 'jedno': 1, 'dve': 2, 'dva': 2, 'dvoch': 2, 'tri': 3, 'styri': 4, 'pat': 5, 'polovicu': 0.5, 'pol': 0.5}
UNITS = [  # (regex na zložený text, jednotka vo formulári Zdravka)
    (r'kapsul|kapsl|tobolk|cps|kaps\b', 'kps'),
    (r'tablet|tbl|pastil|dražé|draze|cmuk', 'tbl'),
    (r'gumov|gumik|zelatin|medved|cukrik', 'kúsok'),
    (r'kvap', 'kvp'),
    (r'vreck|sacok|sacku', 'vrecko'),
    (r'odmer', 'odmerka'),
    (r'\bml\b|mililit', 'ml'),
    (r'\bg\b|gram', 'g'),
    (r'strek|sprej|dav(ok|ka|ku) spreja|stlacen', 'vstrek'),
]
WORD_TIMES = {'raz': 1, 'jedenkrat': 1, 'jedenkrát': 1, 'dvakrat': 2, 'trikrat': 3, 'styrikrat': 4}


def per_day(t):
    # pri rozsahu („1 - 3 x denne“) dolná hranica
    m = re.search(r'(\d)\s*(?:-|az)\s*\d\s*(?:x|×|krat)\s*(?:denne|za den)', t) or re.search(r'(\d)\s*(?:x|×|krat)\s*(?:denne|za den|dene)', t)
    if m:
        return int(m.group(1))
    for w, n in WORD_TIMES.items():
        if re.search(r'\b' + w + r'\s+(?:denne|za den)', t):
            return n
    if re.search(r'\bdenne\b', t):
        return 1
    return None


def amount(t):
    for m in re.finditer(r'(\d+(?:[.,]\d+)?|\b(?:' + '|'.join(NUMBERS) + r')\b)\s*(?:(?:-|až)\s*\d+\s*)?((?:[a-z]+\s+){0,1}[a-z.]+)', t):
        word = m.group(2)
        for rx, unit in UNITS:
            if re.search(rx, word):
                n = m.group(1)
                n = NUMBERS.get(n, n)
                return str(n).replace(',', '.'), unit
    return '', ''


def timing(text):
    """Z textu dávkovania: časti dňa, vzťah k jedlu, koľkokrát denne, dávka (pre dospelých – prvá zmienka)."""
    t = fold(text)
    # dospelí – ak je text rozdelený podľa veku, berieme časť pre dospelých
    adult = re.search(r'dospel[a-z]*[^.:]*[:\-–]?\s*([^\n]+)', t)
    main = adult.group(1) if adult else t
    slots = []
    if re.search(r'\branna?\b|\brano\b|\branajk|\bdopoludnia|\bdoobeda', t):
        slots.append('morning')
    if re.search(r'\bobed|\bna obed|\bpoludn|\bpopoludn', t):
        slots.append('noon')
    if re.search(r'\bvecer|\bvecere|\bvečer', t):
        slots.append('evening')
    if re.search(r'pred spanim|pred spankom|pred spat|na noc', t):
        slots.append('bed')
    meal = ''
    kinds = sum(bool(re.search(x, t)) for x in (r'nalacno', r'pred jedl', r's jedlom|pocas jedla|pri jedle', r'po jedle'))
    if kinds > 1 and re.search(r'\b(aj|alebo|ci)\b', t):
        meal = 'any'
    elif re.search(r'nalacno|na lacny zaludok|na prazdny zaludok', t):
        meal = 'empty'
    elif re.search(r'pred jedlom|pred jedl|pred ranajkami|pred hlavnym jedlom', t):
        meal = 'before'
    elif re.search(r's jedlom|pocas jedla|pri jedle|spolu s jedlom|k jedlu|s ranajkami|pocas ranajok|pri ranajkach|s hlavnym jedlom|s vecerou|so stravou', t):
        meal = 'with'
    elif re.search(r'po jedle|po jedl|po ranajkach', t):
        meal = 'after'
    elif re.search(r'nezavisle (?:od|na) jedl|bez ohladu na jedl|kedykolvek', t):
        meal = 'any'
    n = per_day(main) or per_day(t)
    a, unit = amount(main)
    return slots, meal, n, a, unit


# ---- 4) výstup --------------------------------------------------------------------------------------------

def clean(text, limit):
    text = re.sub(r'\s*\n\s*', ' · ', text.strip())
    return text if len(text) <= limit else text[:limit - 1].rsplit(' ', 1)[0] + '…'


def build(cache, catmap):
    items = {}
    for l in open(os.path.join(cache, 'products.jsonl')):
        try:
            p = json.loads(l)
        except ValueError:
            continue
        if not p['name'] or (p['crumbs'] and p['crumbs'][0] != ROOT_NAME):
            continue
        items[p['url']] = p
    # upozornenia, ktoré sú takmer na každom obale („Uchovávajte mimo dosahu detí …“), vynecháme
    sent = lambda w: [x.strip() for x in re.split(r'(?<=[.!])\s+', w.replace('\n', ' ')) if x.strip()]
    common = Counter(x for p in items.values() for x in set(sent(p['warnings'])))
    boring = {x for x, n in common.items() if n >= max(8, len(items) // 100)}
    groups = {}
    rows = []
    for p in sorted(items.values(), key=lambda p: fold(p['name'])):
        if not p['dosage'] and not p['per_dose']:
            continue
        slots, meal, n, a, unit = timing(p['dosage'])
        group = p['crumbs'][1] if len(p['crumbs']) > 1 else ''
        gi = groups.setdefault(group, len(groups))
        warn = ' '.join(x for x in sent(p['warnings']) if x not in boring)
        per = re.sub(r'\s*·\s*RVH.*$', '', clean(p['per_dose'], 260))
        rows.append([
            p['name'], p['brand'], gi, p['form'], clean(p['dosage'], 420), per, clean(warn, 240),
            p['url'].strip('/'), 1 if p['leaflet'] else 0, p['for'],
            ''.join({'morning': 'r', 'noon': 'o', 'evening': 'v', 'bed': 's'}[s] for s in slots), meal, n or 0, a, unit,
        ])
    log('doplnkov s údajmi', len(rows), 'z', len(items))
    stamp = time.strftime('%Y-%m-%d')
    out = sys.stdout
    out.write('// Databáza doplnkov výživy pre Zdravko – vygenerované skriptom scripts/mojalekaren_doplnky.py z údajov z obalov\n')
    out.write('// na MojaLekáreň.sk (kategória Výživové doplnky a vitamíny). Needitovať ručne.\n')
    out.write('// items: [názov, značka, skupina, forma, dávkovanie z obalu, zložky v dávke, zvláštne upozornenia, adresa (slug),\n')
    out.write('//         1 = má príbalový leták, určené pre, časti dňa (r/o/v/s), jedlo, koľkokrát denne, dávka, jednotka]\n')
    out.write('window.ZDRAVKO_SUPPS_DB = ')
    json.dump({'source': 'MojaLekáreň.sk – výživové doplnky, ' + stamp, 'base': BASE + '/', 'groups': list(groups), 'items': rows},
              out, ensure_ascii=False, separators=(',', ':'))
    out.write(';\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--offline', action='store_true')
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    catmap = collect(args.cache) if not args.offline else json.load(open(os.path.join(args.cache, 'catmap.json')))
    if not args.offline:
        if not PRODUCTS_ALL:
            for name in ['product'] + ['product/%d' % i for i in range(1, 10)]:
                got = sitemap(name)
                if not got and name != 'product':
                    break
                PRODUCTS_ALL.update(got)
        catmap = paginate(args.cache, catmap)
    urls = list(dict.fromkeys(u for v in catmap.values() for u in v['products']))
    if not args.offline:
        download(args.cache, urls)
    build(args.cache, catmap)


if __name__ == '__main__':
    main()
