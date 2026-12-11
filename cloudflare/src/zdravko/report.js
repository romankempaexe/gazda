// Zdravko – rozbor lekárskej správy cez AI (Workers AI, rovnaký model ako pri letákoch).
//
// 1. Fotka správy → prepis textu (model s obrázkom).
// 2. Prepis → štruktúrované údaje: dátum, lekár, diagnóza, nálezy, lieky s dávkovaním, pokyny.
// 3. Dávkovanie sa ešte prečíta aj pevnými pravidlami priamo z textu („3x3ml 7 dní“, „na noc 13kv“,
//    „ráno a poobede“) – čísla zo správy majú prednosť pred odhadom modelu – a k liekom sa doplnia časy
//    dávok, mg na dávku a na kg váhy, vysvetlenie diagnózy (MKN-10) a lekárskych skratiek.
//
// Výsledok sa nikam neukladá – appka ho ukáže na kontrolu a z vybraných liekov spustí dávkovania.

import { AppError, nowIso } from '../domain.js';
import { PRODUCTS_MODEL, addNeurons, neuronsToday } from '../leaflets.js';
import { findMember, findRow, toReport } from './api.js';

export const REPORT_MODEL = PRODUCTS_MODEL;
const DAILY_LIMIT = 9900; // bezplatný denný limit Workers AI (10 000 neurónov), spoločný s letákmi
const MAX_IMAGE = 1_000_000; // data URL (≈ 750 kB obrázok; telo požiadavky najviac 1 MB)
const MAX_TEXT = 6000;
const IMAGE_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/;

// ---- Prompty -------------------------------------------------------------------------------------

const OCR_PROMPT =
  'This is a photo of a Slovak medical report (lekárska správa) for a child, possibly with a prescription box (RECEPT). ' +
  'Transcribe ALL its text exactly as printed, line by line, in the original Slovak with diacritics. Keep every number, ' +
  'dose, unit, abbreviation, date, time and code exactly (e.g. "3x3ml", "13kv", "J06.9", "TT do 38,2"). ' +
  'Include the date, the doctor\'s name, the diagnosis and the prescription box. ' +
  'Skip the long standard consent paragraph about personal data and informed consent, but keep any sentence about ' +
  'fever medicines or check-ups. Do not translate, do not explain, do not add anything. Output plain text only.';

const GLOSSARY =
  'Slovak medical abbreviations: APS = ambulantná pohotovostná služba (emergency service), TT = telesná teplota (body temperature), ' +
  't.č. = toho času (currently), odp./odp = odporúčanie (recommendation), inhal = inhalácia (nebulizer), kv/kvp = kvapky (drops), ' +
  'vdych = puff (inhaler), vstrek = spray actuation, sir = sirup, sol inh = inhalation solution, tbl = tablet, sup/čípok = suppository, ' +
  '"3x1" = 3 times a day 1 unit, "3x3ml" = 3 times a day 3 ml, "3x6kv" = 3 times a day 6 drops, "na noc" = at bedtime (once a day), ' +
  '"ráno a poobede" = morning and afternoon (2 times a day), "do ústupu kašľa" = until the cough subsides (no fixed number of days), ' +
  '"7 dní" = for 7 days, "lieky od tt" / "antipyretiká" = fever medicines (paracetamol / ibuprofen) when temperature is high, ' +
  '"kontrola pri nelepšení stavu" = check-up if the condition does not improve, Dg./DIAG = diagnosis (ICD-10 code).';

function structurePrompt(text) {
  return (
    'You read a Slovak pediatric medical report (transcribed below) for parents. ' + GLOSSARY + '\n\n' +
    'Return ONLY one JSON object (no markdown) with these keys, all texts in Slovak, simple language for parents:\n' +
    '{"date":"YYYY-MM-DD or empty","time":"HH:MM or empty","doctor":"doctor name or empty","place":"e.g. Pohotovosť (APS) or Pediatrická ambulancia or empty",' +
    '"reason":"why the child came, e.g. úporný kašeľ","diagnoses":[{"code":"J06.9","name":"name in Slovak"}],' +
    '"findings":["each finding explained in plain Slovak, e.g. Teplota do 38,2 °C","Dýchanie čisté – na pľúcach nič nepočuť"],' +
    '"summary":"2-4 sentences: what the child has and what to do, for parents",' +
    '"medicines":[{"name":"brand name as written (full name from RECEPT if present, e.g. Isoprinosine 50 mg/ml sirup)",' +
    '"text":"the exact original words of the report about this medicine, e.g. isoprinosine 3x3ml 7 dní",' +
    '"form":"sirup|kvapky|inhalácia|sprej|tablety|čípky|...","strength":"e.g. 50 mg/ml or empty","amount":3,"unit":"ml|kvp|vdych|vstrek|tbl|čípok|kps|g or empty",' +
    '"perDay":3,"when":"e.g. ráno a poobede / na noc / empty","days":7,"until":"e.g. do ústupu kašľa or empty",' +
    '"route":"ústami|inhalácia|do nosa|na kožu|...","purpose":"what it is for, in plain Slovak (e.g. na rozpúšťanie hlienov)","notes":"extra instructions or empty"}],' +
    '"instructions":["other instructions for parents in plain Slovak"],"followUp":"when to come for a check-up, or empty",' +
    '"feverMedicines":true}\n' +
    'Rules: list EVERY medicine mentioned in the recommendation (odp.) and in the prescription box exactly once ' +
    '(merge a prescription entry with the same medicine in the recommendation). Use numbers from the report only, never invent doses; ' +
    'use null when not stated. "feverMedicines" is true when the report says to give fever medicines (lieky od tt). ' +
    'Do not include personal data consent text.\n\nReport:\n' + text
  );
}

// ---- MKN-10 (najčastejšie diagnózy u detí) --------------------------------------------------------------

export const ICD10 = {
  'A08.4': 'Vírusová črevná infekcia (bližšie neurčená)',
  'A09': 'Hnačka a zápal žalúdka a čriev pravdepodobne infekčného pôvodu',
  'B01.9': 'Ovčie kiahne bez komplikácií',
  'B08.4': 'Vírusová infekcia úst a končatín (ruka-noha-ústa)',
  'B09': 'Vírusová infekcia s vyrážkou (bližšie neurčená)',
  'B34.9': 'Vírusová infekcia (bližšie neurčená)',
  'B86': 'Svrab',
  'H10.9': 'Zápal spojoviek',
  'H65.9': 'Nehnisavý zápal stredného ucha',
  'H66.0': 'Akútny hnisavý zápal stredného ucha',
  'H66.9': 'Zápal stredného ucha',
  'J00': 'Akútny zápal nosohltana (nádcha)',
  'J01.9': 'Akútny zápal prinosových dutín',
  'J02.9': 'Akútny zápal hltana (angína bližšie neurčená)',
  'J03.0': 'Streptokoková angína',
  'J03.9': 'Akútny zápal mandlí (angína)',
  'J04.0': 'Akútny zápal hrtana',
  'J05.0': 'Akútny zápal hrtana so zúžením (pseudokrup)',
  'J06.0': 'Akútny zápal hrtana a hltana',
  'J06.9': 'Akútna infekcia horných dýchacích ciest (bližšie neurčená)',
  'J10.1': 'Chrípka s inými prejavmi na dýchacích cestách',
  'J11.1': 'Chrípka (vírus nezistený)',
  'J18.9': 'Zápal pľúc',
  'J20.9': 'Akútny zápal priedušiek (bronchitída)',
  'J21.9': 'Akútny zápal priedušničiek (bronchiolitída)',
  'J45.9': 'Astma',
  'K52.9': 'Neinfekčný zápal žalúdka a čriev',
  'K59.0': 'Zápcha',
  'L20.9': 'Atopický ekzém',
  'L22': 'Plienková dermatitída',
  'L50.9': 'Žihľavka',
  'N39.0': 'Infekcia močových ciest',
  'R05': 'Kašeľ',
  'R50.9': 'Horúčka',
  'R11': 'Nevoľnosť a vracanie',
  'T78.4': 'Alergia (bližšie neurčená)',
  'U07.1': 'COVID-19',
  'Z00.1': 'Preventívna prehliadka dieťaťa',
  'Z23': 'Očkovanie',
};

// ---- Skratky v správe ---------------------------------------------------------------------------------

const ABBREVIATIONS = [
  [/\bAPS\b/, 'APS', 'ambulantná pohotovostná služba (pohotovosť)'],
  [/\bTT\b|\btt\b/, 'TT', 'telesná teplota'],
  [/\bt\.\s?č\./i, 't. č.', 'toho času – teraz, pri vyšetrení'],
  [/\bodp\b\.?/i, 'odp.', 'odporúčanie – čo lekár odporúča'],
  [/\binhal/i, 'inhal', 'inhalácia (inhalátor / nebulizátor)'],
  [/\d\s*kv\b|\bkvp\b/i, 'kv', 'kvapky'],
  [/\bvdych/i, 'vdych', 'jeden vdych z inhalátora'],
  [/\bvstrek/i, 'vstrek', 'jeden vstrek (stlačenie dávkovača)'],
  [/\d\s*[x×]\s*\d/, '3x1', 'koľkokrát denne × koľko naraz (3x1 = 3-krát denne po 1)'],
  [/\bDIAG\b|\bDg\b\.?/i, 'DIAG', 'diagnóza – kód podľa MKN-10'],
  [/eupno/i, 'eupnoe', 'normálne, pokojné dýchanie'],
  [/dyspno/i, 'dyspnoe', 'sťažené dýchanie, dýchavičnosť'],
  [/expírium voľné|exspírium voľné/i, 'expírium voľné', 'výdych bez prekážky – nepočuť pískanie'],
  [/dýchanie\W+čisté/i, 'dýchanie čisté', 'na pľúcach nič nepočuť (bez chrapotov)'],
  [/\bsir\b|sirup/i, 'sir', 'sirup'],
  [/sol\.?\s*inh/i, 'sol inh', 'roztok na inhaláciu'],
  [/\btbl\b/i, 'tbl', 'tableta'],
  [/\bsupp?\b/i, 'sup', 'čípok'],
  [/\bp\.\s?o\./i, 'p. o.', 'ústami'],
  [/Úč\.?\s?látka/i, 'Úč. látka', 'účinná látka lieku (s kódom ATC)'],
  [/RECEPT/i, 'RECEPT (iba elektronicky)', 'e-recept – v lekárni stačí kartička poistenca alebo občiansky preukaz'],
  [/fľ\.?\s?skl/i, 'fľ. skl.', 'sklenená fľaša'],
  [/do ústupu/i, 'do ústupu', 'podávať, kým príznak neustúpi'],
  [/lieky od tt/i, 'lieky od tt', 'lieky na teplotu (paracetamol, ibuprofén) podľa potreby'],
  [/\bsubfebril/i, 'subfebrílie', 'mierne zvýšená teplota (37,1 – 38 °C)'],
  [/\bfebril/i, 'febrílie', 'horúčka (nad 38 °C)'],
  [/\bAT\b|\bATB\b/, 'ATB', 'antibiotiká'],
  [/\bKO\b/, 'KO', 'krvný obraz'],
  [/\bCRP\b/, 'CRP', 'zápalový ukazovateľ v krvi (vyšší pri bakteriálnej infekcii)'],
  [/\bPN\b/, 'PN', 'práceneschopnosť / OČR'],
  [/\bOČR\b/, 'OČR', 'ošetrovanie člena rodiny (pre rodiča do práce)'],
];

export function abbreviationsIn(text) {
  const out = [];
  for (const [re, abbr, meaning] of ABBREVIATIONS) if (re.test(text)) out.push({ abbr, meaning });
  return out;
}

// ---- Dávkovanie pevnými pravidlami ------------------------------------------------------------------

const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Jednotka zo správy → jednotka dávkovania (ako v appke). */
export function normUnit(u) {
  const f = fold(u).replace(/\.$/, '').trim();
  if (!f) return '';
  if (/^ml|^mililit/.test(f)) return 'ml';
  if (/^kv|^kap(?!s)|^gtt/.test(f)) return 'kvp';
  if (/^vdych|^inh|^puff|^davk/.test(f)) return 'vdych';
  if (/^vstrek|^strek|^sprej/.test(f)) return 'vstrek';
  if (/^tb|^tab/.test(f)) return 'tbl';
  if (/^cip|^sup/.test(f)) return 'čípok';
  if (/^kps|^kaps|^cps|^cap/.test(f)) return 'kps';
  if (/^g$|^gram/.test(f)) return 'g';
  if (/^vreck|^sac/.test(f)) return 'vrecko';
  if (/^odmer/.test(f)) return 'odmerka';
  return '';
}

const UNIT_RE = '(ml|mililitr\\w*|kvapk\\w*|kvp|kv|gtt|vdych\\w*|vstrek\\w*|tbl\\.?|tablet\\w*|čípk\\w*|čípok|sup|kps|kapsul\\w*|g|vreck\\w*|odmerk\\w*)';
const num = (s) => Number(String(s).replace(',', '.'));

/**
 * Dávkovanie z pôvodných slov správy, napr. „isoprinosine 3x3ml 7 dní“, „na noc ditustat 13kv do ústupu kašľa“,
 * „ambrobene inhal ráno a poobede“ → { perDay, amount, unit, days, until, when }. Čo v texte nie je, chýba.
 */
export function parseDoseText(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ');
  const out = {};
  // „3x3ml“, „3 x 1 vdych“, „3×6kv“, „1-0-1“
  let m = new RegExp('(\\d+)\\s*[x×]\\s*(1/2|½|\\d+(?:[.,]\\d+)?)\\s*' + UNIT_RE + '?(?![\\wáäčďéíĺľňóôŕšťúýž])', 'i').exec(t);
  if (m) {
    out.perDay = Number(m[1]);
    out.amount = m[2] === '1/2' || m[2] === '½' ? 0.5 : num(m[2]);
    if (m[3]) out.unit = normUnit(m[3]);
  } else if ((m = /\b(\d(?:[.,]\d)?)\s*-\s*(\d(?:[.,]\d)?)\s*-\s*(\d(?:[.,]\d)?)(?:\s*-\s*(\d(?:[.,]\d)?))?\b/.exec(t))) {
    const parts = m.slice(1).filter((x) => x !== undefined).map(num);
    const given = parts.filter((x) => x > 0);
    if (given.length && given.every((x) => x === given[0])) {
      out.perDay = given.length;
      out.amount = given[0];
      out.slots = parts.map((x) => x > 0); // ráno – obed – večer (– noc)
    }
  } else if ((m = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + UNIT_RE + '(?![\\wáäčďéíĺľňóôŕšťúýž])', 'i').exec(t))) {
    // „13kv“ bez počtu denne (napr. „na noc 13kv“)
    out.amount = num(m[1]);
    out.unit = normUnit(m[2]);
  }
  const f = fold(t);
  if ((m = /(\d+)\s*(?:dni|dn\.|dna|den)\b/.exec(f))) out.days = Number(m[1]);
  else if ((m = /(\d+)\s*(?:tyzd|tyz\.)/.exec(f))) out.days = Number(m[1]) * 7;
  const until = /\bdo (ustupu|vymiznutia|zlepsenia|odvolania)[\s\w]*?(?=[,.;]|$)/.exec(f);
  if (until) {
    const start = until.index;
    out.until = t.slice(start, start + until[0].length).trim();
  }
  const when = [];
  if (/\brano\b/.test(f)) when.push('ráno');
  if (/\bna obed|\bnapoludnie|\bobed\b/.test(f)) when.push('na obed');
  if (/\bpoobede|\bpopoludni/.test(f)) when.push('poobede');
  if (/\bvecer/.test(f)) when.push('večer');
  if (/\bna noc|\bpred spanim/.test(f)) when.push('na noc');
  if (when.length) {
    out.when = when.length > 1 ? when.slice(0, -1).join(', ') + ' a ' + when[when.length - 1] : when[0];
    if (!out.perDay) out.perDay = when.length;
  }
  if (/\binhal/.test(f)) out.route = 'inhalácia';
  return out;
}

const WHEN_TIMES = { 'ráno': '08:00', 'na obed': '12:00', 'poobede': '15:00', 'večer': '19:00', 'na noc': '20:00' };
const DEFAULT_TIMES = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '14:00', '20:00'],
  4: ['08:00', '12:00', '16:00', '20:00'],
  5: ['07:00', '11:00', '15:00', '19:00', '22:00'],
  6: ['06:00', '10:00', '14:00', '18:00', '22:00', '02:00'],
};

/** Časy dávok cez deň podľa počtu a slov („ráno a poobede“ → 8:00 a 15:00, „na noc“ → 20:00). */
export function suggestTimes(perDay, when, slots) {
  const words = String(when ?? '').split(/,| a /).map((w) => w.trim()).filter((w) => WHEN_TIMES[w]);
  if (words.length && (!perDay || words.length === perDay)) return [...new Set(words.map((w) => WHEN_TIMES[w]))].sort();
  if (Array.isArray(slots) && slots.filter(Boolean).length === perDay) {
    const base = slots.length === 4 ? ['08:00', '12:00', '18:00', '21:00'] : ['08:00', '13:00', '19:00'];
    return base.filter((_, i) => slots[i]).sort();
  }
  const n = Math.min(6, Math.max(1, Math.round(Number(perDay) || 1)));
  return [...DEFAULT_TIMES[n]].sort();
}

/** „50 mg/ml“, „50 MG/ML“, „20 µg/dávka“ → { mg za jednotku, jednotka } (µg prepočítané na mg). */
export function parseStrength(s) {
  const m = /(\d+(?:[.,]\d+)?)\s*(mg|µg|μg|ug|mcg|g)\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(ml|dávk\w*|davk\w*|vdych\w*|vstrek\w*|tbl|tablet\w*|kvapk\w*|kv)?/i.exec(String(s ?? ''));
  if (!m) return null;
  let mg = num(m[1]);
  const u = m[2].toLowerCase();
  if (u === 'g') mg *= 1000;
  if (/µg|μg|ug|mcg/.test(u)) mg /= 1000;
  const per = m[3] ? num(m[3]) : 1;
  const perUnit = m[4] ? normUnit(m[4]) || (/^d/i.test(m[4]) ? 'vdych' : '') : 'ml';
  return { mg: mg / per, per: perUnit, label: m[0].trim() };
}

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Koľko mg je v jednej dávke a za deň, a na kg váhy (len keď to ide z koncentrácie spočítať). */
export function doseMath(med, weight) {
  const s = parseStrength(med.strength);
  if (!s || !med.amount || !med.unit) return null;
  if (s.per !== med.unit && !(s.per === 'vdych' && med.unit === 'vstrek')) return null;
  const dose = s.mg * med.amount;
  const out = { doseMg: round(dose, dose < 1 ? 3 : 1) };
  if (med.perDay) out.dayMg = round(dose * med.perDay, dose < 1 ? 3 : 1);
  if (weight > 0 && med.perDay && dose >= 1) out.mgPerKgDay = round((dose * med.perDay) / weight, 1);
  return out;
}

// ---- Normalizácia odpovede modelu -----------------------------------------------------------------------

/** Prvý objekt JSON v odpovedi modelu (Workers AI niekedy vráti rovno objekt). */
export function readJson(answer) {
  if (answer && typeof answer === 'object') return answer;
  const text = String(answer ?? '').replace(/```(?:json)?/gi, '');
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a === -1 || b <= a) return null;
  try {
    return JSON.parse(text.slice(a, b + 1));
  } catch {
    // časté chyby: čiarky na konci
    try {
      return JSON.parse(text.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
}

const str = (v, max = 300) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const posNum = (v, max) => {
  const n = typeof v === 'number' ? v : num(String(v ?? '').replace(/[^\d.,]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
};
const list = (v, max = 12) => (Array.isArray(v) ? v.map((x) => str(typeof x === 'object' && x ? x.text || x.name || '' : x, 300)).filter(Boolean).slice(0, max) : []);

const STRENGTH_RE = /(\d+(?:[.,]\d+)?\s*(?:mg|µg|μg|mcg|ug)\s*\/\s*(?:\d+(?:[.,]\d+)?\s*)?(?:ml|dávk\w*|davk\w*))/i;
const strengthIn = (s) => (STRENGTH_RE.exec(String(s ?? '')) || [])[1] || '';

/** Sila lieku pri jeho názve kdekoľvek v správe (najmä v časti RECEPT: „ISOPRINOSINE 50 MG/ML SIRUP“). */
export function strengthNear(text, name) {
  const word = fold(name).split(/[^a-z0-9]+/).find((w) => w.length >= 4);
  if (!word) return '';
  const flat = String(text ?? '').replace(/\s+/g, ' ');
  const f = fold(flat);
  for (let i = f.indexOf(word); i >= 0; i = f.indexOf(word, i + 1)) {
    const found = strengthIn(flat.slice(i, i + word.length + 25));
    if (found) return found;
  }
  return '';
}

/** Úsek textu správy, ktorý hovorí o lieku (od názvu po ďalšiu čiarku / bodku za číslami). */
export function snippetFor(text, name) {
  const words = fold(name).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  if (!words.length) return '';
  const flat = String(text ?? '').replace(/\s+/g, ' ');
  const f = fold(flat);
  const i = f.indexOf(words[0].slice(0, 7));
  if (i < 0) return '';
  // začiatok: od predchádzajúcej čiarky (zachytí aj „na noc ditustat …“)
  // začiatok: za predchádzajúcim oddeľovačom, ak je blízko (zachytí aj „na noc ditustat …“)
  const prev = Math.max(...[',', ';', ':', '\n', '- ', '. '].map((sep) => f.lastIndexOf(sep, i - 1) + sep.length - 1));
  const from = prev >= 0 && i - prev < 25 ? prev + 1 : i;
  let end = f.length;
  for (const sep of [',', ';', '\n', '. ']) {
    const j = f.indexOf(sep, i);
    if (j > 0 && j < end) end = j;
  }
  return flat.slice(from, Math.min(end, i + 120)).trim();
}

/** Odpoveď modelu + prepis → výsledok pre appku (dávkovanie overené pravidlami, časy, mg). */
export function normalizeReport(data, text, weight, today) {
  data = data && typeof data === 'object' ? data : {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : dateFromText(text) || '';
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(data.time) ? data.time : (/\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text) || []).slice(1).map((x, i) => (i ? x : x.padStart(2, '0'))).join(':');

  // diagnózy: z modelu + kódy priamo z textu, názvy z MKN-10
  const diag = [];
  const addDiag = (code, name) => {
    code = str(code, 10).toUpperCase().replace(/;$/, '');
    if (!/^[A-Z]\d{2}(\.\d{1,2})?$/.test(code) || diag.some((d) => d.code === code)) return;
    diag.push({ code, name: ICD10[code] || ICD10[code.split('.')[0]] || str(name, 120) });
  };
  for (const d of Array.isArray(data.diagnoses) ? data.diagnoses : []) if (d && typeof d === 'object') addDiag(d.code, d.name);
  for (const m of String(text).matchAll(/\b([A-TV-Z]\d{2}(?:\.\d{1,2})?)\s*;/g)) addDiag(m[1], '');

  const meds = [];
  const fromAi = Array.isArray(data.medicines) && data.medicines.length ? data.medicines : guessMedicines(text);
  for (const raw of fromAi.slice(0, 15)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = str(raw.name, 80);
    if (!name) continue;
    if (meds.some((x) => fold(x.name).split(' ')[0] === fold(name).split(' ')[0])) continue; // ten istý liek dvakrát
    const source = str(raw.text, 200);
    // pravidlá z pôvodného textu: najprv z úseku pri názve lieku v prepise, potom z úseku od modelu
    const fromText = parseDoseText(snippetFor(text, name));
    const fromSource = parseDoseText(source);
    const pick = (k) => fromText[k] ?? fromSource[k];
    const med = {
      name,
      text: snippetFor(text, name) || source,
      form: str(raw.form, 40),
      strength: str(raw.strength, 40) || strengthIn(name) || strengthNear(text, name),
      amount: pick('amount') ?? posNum(raw.amount, 1000),
      unit: pick('unit') || normUnit(raw.unit),
      perDay: pick('perDay') ?? posNum(raw.perDay, 12),
      when: pick('when') || str(raw.when, 60),
      days: pick('days') ?? posNum(raw.days, 365),
      until: pick('until') || str(raw.until, 80),
      route: pick('route') || str(raw.route, 40),
      purpose: str(raw.purpose, 200),
      notes: str(raw.notes, 200),
    };
    if (med.perDay) med.perDay = Math.min(12, Math.round(med.perDay));
    if (med.days) med.days = Math.round(med.days);
    if (med.until && med.days) med.until = '';
    med.times = suggestTimes(med.perDay, med.when, fromText.slots || fromSource.slots);
    if (!med.perDay) med.perDay = med.times.length;
    med.math = doseMath(med, weight);
    med.missing = [!med.amount && 'dávka', !med.unit && 'jednotka'].filter(Boolean);
    meds.push(med);
  }

  const fever = Boolean(data.feverMedicines) || /lieky (od|na) (tt|teplot)|antipyret|lieky na znizenie teploty/i.test(fold(text));
  const days = Math.max(0, ...meds.map((m) => m.days || 0));
  return {
    date,
    time,
    isToday: date === today,
    doctor: str(data.doctor, 80) || (/MUDr\.?\s+[^\n,]{3,40}/.exec(text) || [''])[0].trim(),
    place: str(data.place, 80) || (/\bAPS\b/.test(text) ? 'Pohotovosť (APS)' : ''),
    reason: str(data.reason, 200),
    diagnoses: diag,
    findings: list(data.findings),
    summary: str(data.summary, 800),
    medicines: meds,
    instructions: list(data.instructions),
    followUp: str(data.followUp, 200),
    fever,
    treatmentDays: days || null,
    abbreviations: abbreviationsIn(text),
  };
}

const NOT_NAMES = new Set(['na', 'noc', 'rano', 'poobede', 'vecer', 'obed', 'do', 'od', 'po', 'pri', 'a', 'odp', 'liek', 'lieky', 'sir', 'sirup', 'tbl', 'inhal', 'kontrola', 'tt']);

/** Bez AI odpovede: úseky odporúčania s dávkovaním („atrovent 3x1 vdych 5 dní“) → { name, text }. */
export function guessMedicines(text) {
  const body = String(text ?? '').replace(/RECEPT[\s\S]*/i, '').replace(/\s+/g, ' ');
  const from = fold(body).search(/\bodp\b|odporuc|\bth\b|terapia|liecba/);
  const out = [];
  for (const seg of body.slice(Math.max(0, from)).split(/[,;]|\.\s/)) {
    const d = parseDoseText(seg);
    if (!d.amount && !d.perDay && !d.route) continue;
    const name = seg
      .replace(/^.*?(odp|odporúča\w*)\.?\s*-?\s*/i, '')
      .split(/\s+/)
      .find((w) => /^[a-zA-ZáäčďéíĺľňóôŕšťúýžÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ]{4,}$/.test(w) && !NOT_NAMES.has(fold(w)));
    if (name) out.push({ name: name.charAt(0).toUpperCase() + name.slice(1), text: seg.trim() });
  }
  return out;
}

const dateFromText = (text) => {
  const m = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d{2})\b/.exec(String(text));
  return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
};

// ---- API -------------------------------------------------------------------------------------------------

async function runAi(c, input, maxTokens) {
  if (!c.ai) throw new AppError('Rozbor cez AI teraz nie je dostupný.', 503);
  if ((await neuronsToday(c)) >= DAILY_LIMIT) {
    throw new AppError('Dnešný bezplatný limit AI je vyčerpaný. Skús to zajtra alebo zadaj dávkovanie ručne.', 429);
  }
  let answer;
  try {
    answer = await c.ai.run(REPORT_MODEL, { ...input, max_tokens: maxTokens, temperature: 0 });
  } catch (err) {
    console.error('Rozbor správy: ' + err);
    if (/4006|neurons|daily|limit/i.test(String(err))) {
      throw new AppError('Dnešný bezplatný limit AI je vyčerpaný. Skús to zajtra alebo zadaj dávkovanie ručne.', 429);
    }
    throw new AppError('Správu sa teraz nepodarilo prečítať. Skús to znova.', 502);
  }
  await addNeurons(c, Number(answer && answer.usage && answer.usage.neurons) || 60);
  return answer && answer.response;
}

/**
 * Rozbor lekárskej správy pre člena rodiny – výsledok sa uloží do histórie správ.
 * input = { image: data URL fotky } alebo { text: prepis (napr. opravený), reportId?: správa z histórie,
 * ktorá sa rozoberie znova – fotka ostane, výsledok sa prepíše }.
 */
export async function analyzeReport(c, memberId, input) {
  const m = await findMember(c, memberId);
  input = input && typeof input === 'object' ? input : {};
  let old = null;
  if (input.reportId) {
    old = await findRow(c, 'zdravko_reports', input.reportId, 'Správa');
    if (old.member_id !== m.id) throw new AppError('Správa patrí inému členovi rodiny.', 403);
  }
  let text = String(input.text ?? '').trim().slice(0, MAX_TEXT);
  let image = '';
  if (!text) {
    image = String(input.image ?? '');
    if (!image) throw new AppError('Odfoť správu od lekára alebo vlož jej text.');
    if (image.length > MAX_IMAGE || !IMAGE_RE.test(image)) throw new AppError('Fotku sa nepodarilo spracovať – skús ju odfotiť znova.');
    const answer = await runAi(c, { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }, { type: 'text', text: OCR_PROMPT }] }] }, 1500);
    text = (typeof answer === 'string' ? answer : JSON.stringify(answer ?? '')).replace(/```\w*/g, '').trim().slice(0, MAX_TEXT);
    if (text.length < 15) throw new AppError('Na fotke sa nepodarilo nájsť text. Odfoť správu zblízka, rovno a pri dobrom svetle.', 422);
  }
  // Keď rozbor zlyhá, lieky a dávkovanie sa aj tak prečítajú z prepisu pravidlami (bez vysvetlení).
  let data = null;
  try {
    const answer = await runAi(c, { messages: [{ role: 'user', content: structurePrompt(text) }] }, 2500);
    data = readJson(answer);
    if (!data) console.error('Rozbor správy – neplatná odpoveď: ' + String(answer).slice(0, 500));
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
  }
  const result = { text, ...normalizeReport(data, text, Number(m.weight) || 0, c.today), partial: !data, memberWeight: m.weight || null };
  const now = nowIso();
  const id = old ? old.id : crypto.randomUUID();
  if (old) {
    await c.db.prepare('UPDATE zdravko_reports SET report_date = ?, data = ?, updated_at = ? WHERE id = ?').bind(result.date, JSON.stringify(result), now, id).run();
  } else {
    await c.db
      .prepare('INSERT INTO zdravko_reports (id, household_id, member_id, report_date, data, image, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, m.household_id, m.id, result.date, JSON.stringify(result), image, c.email, now, now)
      .run();
  }
  return toReport(await c.db.prepare("SELECT id, member_id, report_date, data, image <> '' AS has_image, created_by, created_at FROM zdravko_reports WHERE id = ?").bind(id).first());
}

/** Fotka správy z histórie (data URL, alebo '' keď bola zadaná textom). */
export async function getReportImage(c, reportId) {
  const row = await findRow(c, 'zdravko_reports', reportId, 'Správa');
  return row.image;
}

export async function deleteReport(c, reportId) {
  const row = await findRow(c, 'zdravko_reports', reportId, 'Správa');
  await c.db.prepare('DELETE FROM zdravko_reports WHERE id = ?').bind(row.id).run();
  return { ok: true };
}
