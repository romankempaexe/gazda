// Zdravko – zdravie rodiny. Podaplikácia Family Grid.
//
// Údaje rodiny (členovia, záznamy, miery) sa načítajú naraz (zdravko/getData), zmeny
// sa posielajú po jednej a každých pár sekúnd sa overí verzia (getRev) – zápis od
// druhého rodiča (napr. podaný liek) sa ukáže sám.

(function () {
  const { $, esc, api, apiQuiet, toast, showError, openModal, closeModal, modalOpen } = FG;
  const DATA = window.ZDRAVKO_DATA;

  const EVENT_TYPES = {
    doctor_visit: { name: 'Návšteva lekára', icon: 'local_hospital', color: '#1d72b8' },
    examination: { name: 'Vyšetrenie', icon: 'medical_services', color: '#7c3aed' },
    vaccination: { name: 'Očkovanie', icon: 'vaccines', color: '#059669' },
  };
  const REST_METHODS = {
    rest_telo_na_telo: 'Telo na telo',
    rest_zabal_koncatin: 'Zábal končatín',
    rest_zabal_cekeho_tela: 'Zábal celého tela',
    rest_obklad_na_hlavu: 'Obklad na hlavu',
    'rest_kupeľ': 'Kúpeľ',
    rest_sprcha: 'Sprcha',
    rest_lad_do_podpazusia_ci_slabin: 'Ľad do podpazušia alebo slabín',
    rest_otieranie: 'Otieranie',
  };
  const REMINDERS = { week_before: '1 týždeň pred', day_before: '1 deň pred', hour_before: '1 hodinu pred' };
  const UNITS = [['tbl', 'tableta'], ['ml', 'mililiter'], ['kvp', 'kvapky'], ['kps', 'kapsula'], ['g', 'gram'], ['čípok', 'čípok'], ['vdych', 'vdych (inhalátor)'], ['vstrek', 'vstrek (sprej)'], ['vrecko', 'vrecko']];
  // ten istý liek proti horúčke najskôr o 6 h (drmoravcikova.sk/teplota-u-dietata)
  const SAME_MS = 6 * 3600000;
  const RECENT_MS = 48 * 3600000; // prehľad navrchu a predvyplnenie: posledné 2 dni
  const RANGES = [['day', 'Deň', 1], ['3days', '3 dni', 3], ['week', 'Týždeň', 7], ['month', 'Mesiac', 30], ['3months', '3 mesiace', 90]];
  const MONTHS = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
  const WEEKDAYS = ['Nedeľa', 'Pondelok', 'Utorok', 'Streda', 'Štvrtok', 'Piatok', 'Sobota'];

  const S = {
    hh: null,
    data: null,
    view: { name: 'home', tab: 'members' },
    range: FG.readStore('zdravko.range') || '3days',
    day: null, // vybraný deň v zázname choroby (yyyy-MM-dd), null = dnes
    calMonth: null, // { y, m } v kalendári
    calDay: null,
  };

  const snapKey = () => 'zdravko.snap.' + S.hh;
  // Naposledy otvorená osoba (a jej karta) v rodine – pri ďalšom otvorení Zdravka sa otvorí rovno ona.
  const lastKey = () => 'zdravko.lastMember.' + S.hh;

  // ---- Pomocné: dátumy a čísla -----------------------------------------------------------

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const parseYmd = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (s, n) => {
    const d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  };
  const hm = (iso) => {
    const d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const dm = (iso) => {
    const d = new Date(iso);
    return d.getDate() + '. ' + (d.getMonth() + 1) + '.';
  };
  const dmy = (s) => {
    const d = s.length === 10 ? parseYmd(s) : new Date(s);
    return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
  };
  const dayLabel = (s) => {
    if (s === today()) return 'Dnes';
    if (s === addDays(today(), -1)) return 'Včera';
    if (s === addDays(today(), 1)) return 'Zajtra';
    const d = parseYmd(s);
    return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + '. ' + (d.getMonth() + 1) + '.' + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  };
  const localInput = (iso) => {
    const d = iso ? new Date(iso) : new Date();
    return ymd(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const fmt = (n, digits = 1) => (n === null || n === undefined ? '' : String(Math.round(n * 10 ** digits) / 10 ** digits).replace('.', ','));
  const plural = (n, one, few, many) => n + ' ' + (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

  /** Vek ako v mobilnom Zdravkovi: „2 roky, 3 mesiace a 5 dní“ (k dátumu at). */
  function age(birth, at) {
    if (!birth) return '';
    const b = parseYmd(birth);
    const t = at ? parseYmd(at) : new Date();
    let y = t.getFullYear() - b.getFullYear();
    let m = t.getMonth() - b.getMonth();
    let d = t.getDate() - b.getDate();
    if (d < 0) {
      m--;
      d += new Date(t.getFullYear(), t.getMonth(), 0).getDate();
    }
    if (m < 0) {
      y--;
      m += 12;
    }
    if (y < 0) return '';
    const parts = [];
    if (y) parts.push(plural(y, 'rok', 'roky', 'rokov'));
    if (m) parts.push(plural(m, 'mesiac', 'mesiace', 'mesiacov'));
    if (d || !parts.length) parts.push(plural(d, 'deň', 'dni', 'dní'));
    if (y >= 3) return parts[0]; // staršie deti a dospelí – stačia roky
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' a ' + parts[parts.length - 1] : parts[0];
  }

  function ago(iso) {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (min < 1) return 'práve teraz';
    if (min < 60) return 'pred ' + min + ' min';
    const h = Math.floor(min / 60);
    if (h < 24) return 'pred ' + h + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
    const days = Math.floor(h / 24);
    return 'pred ' + days + (days === 1 ? ' dňom' : ' dňami');
  }

  const tempClass = (t) => (t <= 37.2 ? 'ok' : t <= 38 ? 'warn' : 'bad');

  const member = (id) => S.data.members.find((m) => m.id === id);
  const recordsOf = (memberId) => S.data.records.filter((r) => r.memberId === memberId);
  // lieky pridané v chorobe (bez dávok z dávkovania – tie majú courseId)
  const isSickMed = (r) => r.type === 'medicine' && !r.courseId;
  const events = () => S.data.records.filter((r) => r.type === 'calendar_event');

  function recordTitle(r) {
    if (r.type === 'temperature') return 'Teplota';
    if (r.type === 'medicine') return r.medicineName;
    if (r.type === 'rest') return REST_METHODS[r.method] || 'Fyzikálna metóda';
    return EVENT_TYPES[r.eventType].name;
  }

  function recordDetail(r) {
    if (r.type === 'temperature') return fmt(r.temperature) + ' °C';
    if (r.type === 'medicine') return r.dosage || 'liek';
    if (r.type === 'rest') return fmt(r.durationHours) + ' h';
    return r.subtype;
  }

  const recordIcon = (r) => ({ temperature: 'thermometer', medicine: 'medication', rest: 'water_drop' })[r.type] || EVENT_TYPES[r.eventType].icon;

  // ---- Databáza liekov (drugs.js) ---------------------------------------------------------------

  // Zoznam registrovaných liekov ŠÚKL (≈ 1 MB) sa načíta až pri otvorení karty Lieky alebo hľadaní lieku.
  let DRUGS = null;
  let DRUG_CATS = {};
  let drugsLoading = null;
  function loadDrugs() {
    if (DRUGS) return Promise.resolve(DRUGS);
    if (!drugsLoading) {
      drugsLoading = new Promise((resolve, reject) => {
        const done = () => {
          if (!window.ZDRAVKO_DRUGS) return reject(new Error('Databázu liekov sa nepodarilo načítať.'));
          DRUGS = window.ZDRAVKO_DRUGS;
          DRUG_CATS = Object.fromEntries(DRUGS.categories.map(([id, name, icon]) => [id, { name, icon }]));
          resolve(DRUGS);
        };
        if (window.ZDRAVKO_DRUGS) return done();
        const el = document.createElement('script');
        el.src = '/zdravko/drugs.js';
        el.onload = done;
        el.onerror = () => {
          drugsLoading = null;
          el.remove();
          reject(new Error('Databázu liekov sa nepodarilo načítať. Skontroluj pripojenie na internet.'));
        };
        document.head.appendChild(el);
      });
    }
    return drugsLoading;
  }
  /** Malé písmená bez diakritiky – hľadá sa aj „paralen“, „ucinna latka“. */
  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let drugIndex = null;
  /** Prípravky: { name, atc, subs (látka podľa ATC), cat, forms: [[forma, sily]], otc, sid }. */
  function drugList() {
    if (!DRUGS) return [];
    if (!drugIndex) {
      drugIndex = DRUGS.drugs.map(([name, atc, forms, otc, sid]) => {
        const [subs, cat] = DRUGS.atc[atc] || ['', 'other'];
        const list = forms.split('|').filter(Boolean).map((f) => {
          const i = f.indexOf(':');
          return i < 0 ? [f, ''] : [f.slice(0, i), f.slice(i + 1)];
        });
        const group = (DRUGS.groups && DRUGS.groups[atc.slice(0, 5)]) || '';
        return { name, atc, subs, group, cat, forms: list, otc: Boolean(otc), sid: sid || '', fname: fold(name), fall: fold(name + ' ' + subs + ' ' + atc + ' ' + group + ' ' + forms) };
      });
    }
    return drugIndex;
  }
  const drugByName = (name) => drugList().find((d) => d.name === name);

  /** Hľadanie v názve, účinnej látke, ATC kóde aj forme; najprv tie, ktorých názov začína hľadaným slovom. */
  function searchDrugs(q, cat) {
    const words = fold(q).trim().split(/\s+/).filter(Boolean);
    const hits = drugList().filter((d) => (!cat || d.cat === cat) && words.every((w) => d.fall.includes(w)));
    if (!words.length) return hits;
    const rank = (d) => (d.fname.startsWith(words[0]) ? 0 : d.fname.includes(words[0]) ? 1 : 2);
    return hits.map((d, i) => [rank(d), i, d]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  }

  /** Látka pre pripomienky striedania liekov proti horúčke (ibuprofén, paracetamol aj v kombináciách). */
  const drugSubstanceId = (d) => (d ? d.sid : '');

  // Popis z príbalového letáku („Čo je X a na čo sa používa“) – 32 častí podľa názvu (scripts/sukl_letaky.py).
  const drugInfoShards = {};
  function drugShard(name) {
    let h = 0;
    for (const ch of name) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
    return h % 32;
  }
  function drugInfo(name) {
    const n = drugShard(name);
    if (!drugInfoShards[n]) {
      drugInfoShards[n] = fetch('/zdravko/drug-info/' + String(n).padStart(2, '0') + '.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .catch((err) => {
          delete drugInfoShards[n];
          throw err;
        });
    }
    return drugInfoShards[n].then((s) => (s.names[name] ? s.pil[s.names[name]] : ''));
  }

  /**
   * Popisy liekov aj bez internetu: všetkých 32 častí (≈ 5 MB) sa raz stiahne do pamäte telefónu
   * (ukladá ich service worker). Pri ďalšom otvorení sa sťahujú len tie, ktoré v pamäti chýbajú.
   */
  let drugInfoCaching = false;
  async function cacheDrugInfo() {
    if (drugInfoCaching || !window.caches || !navigator.serviceWorker || !navigator.serviceWorker.controller || navigator.onLine === false) return;
    drugInfoCaching = true;
    try {
      for (let n = 0; n < 32; n++) {
        const url = '/zdravko/drug-info/' + String(n).padStart(2, '0') + '.json';
        if (await caches.match(url)) continue;
        const res = await fetch(url); // service worker si odpoveď uloží
        if (!res.ok) break;
        await res.arrayBuffer();
      }
    } catch (e) {
      // skúsi sa pri ďalšom otvorení
    } finally {
      drugInfoCaching = false;
    }
  }

  const drugForms = (d) => d.forms.map(([f, sily]) => f + (sily ? ' – ' + sily : ''));

  // ---- Databáza lekárov (doctors.js) ------------------------------------------------------------

  // Ambulancie a lekárne z kódov poskytovateľov ÚDZS (≈ 1,3 MB) – načítajú sa až pri otvorení karty Lekári.
  let DOCTORS = null;
  let DOC_CATS = {};
  let doctorsLoading = null;
  function loadDoctors() {
    if (DOCTORS) return Promise.resolve(DOCTORS);
    if (!doctorsLoading) {
      doctorsLoading = new Promise((resolve, reject) => {
        const done = () => {
          if (!window.ZDRAVKO_DOCTORS) return reject(new Error('Databázu lekárov sa nepodarilo načítať.'));
          DOCTORS = window.ZDRAVKO_DOCTORS;
          DOC_CATS = Object.fromEntries(DOCTORS.categories.map(([id, name, icon]) => [id, { name, icon }]));
          resolve(DOCTORS);
        };
        if (window.ZDRAVKO_DOCTORS) return done();
        const el = document.createElement('script');
        el.src = '/zdravko/doctors.js';
        el.onload = done;
        el.onerror = () => {
          doctorsLoading = null;
          el.remove();
          reject(new Error('Databázu lekárov sa nepodarilo načítať. Skontroluj pripojenie na internet.'));
        };
        document.head.appendChild(el);
      });
    }
    return doctorsLoading;
  }

  // Odbornosť (kód ÚDZS) → podtyp návštevy v kalendári (data.js); ostatné dostanú názov odbornosti.
  const SPEC_SUBTYPE = {
    '001': 'Internista', '002': 'Infektológ', '003': 'Pneumológ', '004': 'Neurológ', '005': 'Psychiater', '006': 'Pracovné lekárstvo',
    '007': 'Pediatrička / pediater', '008': 'Všeobecný lekár pre deti a dorast', '009': 'Gynekológ', '010': 'Chirurg', '011': 'Ortopéd',
    '012': 'Urológ', '013': 'Traumatológ', '014': 'ORL lekár', '015': 'Oftalmológ', '016': 'Zubný lekár / Stomatológ', '017': 'Detský gynekológ',
    '018': 'Dermatológ', '019': 'Onkológ', '020': 'Praktický lekár', '023': 'Rádiológ', '025': 'Anesteziológ', '027': 'Rehabilitačný lekár / Fyziater',
    '031': 'Hematológ', '037': 'Neurochirurg', '038': 'Plastický chirurg', '040': 'Alergológ / Imunológ', '043': 'Radiačný onkológ',
    '045': 'Reumatológ', '046': 'Algeziológ (ambulancia bolesti)', '048': 'Gastroenterológ', '049': 'Kardiológ', '050': 'Diabetológ',
    '051': 'Neonatológ', '053': 'Ortodontista', '056': 'Angiológ', '060': 'Geriater', '062': 'Genetik (klinická genetika)', '063': 'Nefrológ',
    '064': 'Endokrinológ', '068': 'Cievny chirurg', '104': 'Detský neurológ', '105': 'Detský psychiater', '107': 'Detský chirurg',
    '108': 'Detský ortopéd', '109': 'Detský urológ', '114': 'Detský ORL lekár', '115': 'Detský zubný lekár', '116': 'Detský dermatológ',
    '140': 'Detský alergológ / imunológ', '141': 'Logopéd', '144': 'Klinický psychológ', '153': 'Detský endokrinológ',
    '154': 'Detský gastroenterológ', '155': 'Detský kardiológ', '156': 'Detský pneumológ', '163': 'Detský nefrológ',
    '174': 'Pohotovosť (ambulantná pohotovostná služba)', '176': 'Pohotovosť (ambulantná pohotovostná služba)',
    '178': 'Pohotovosť (ambulantná pohotovostná služba)', '216': 'Hepatológ', '271': 'Mamológ', '334': 'Paliatívna medicína',
    '336': 'Detský oftalmológ', '340': 'Sexuológ', '802': 'Zubný lekár / Stomatológ', '931': 'Dentálna hygiena',
  };

  let doctorIndex = null;
  /** Pracoviská: { name, code, spec, cats, street, town, psc, er, fall }. */
  function doctorList() {
    if (!DOCTORS) return [];
    if (!doctorIndex) {
      doctorIndex = DOCTORS.rows.map(([n, code, street, t, psc, er], i) => {
        const [spec, ...cats] = DOCTORS.spec[code] || ['', 'spec'];
        const name = DOCTORS.names[n];
        const town = DOCTORS.towns[t];
        if (er && !cats.includes('er')) cats.push('er');
        return { i, name, code, spec, cats, street, town, psc, er: Boolean(er), ftown: fold(town), fall: fold(name + ' ' + spec + ' ' + (SPEC_SUBTYPE[code] || '') + ' ' + street + ' ' + town + ' ' + psc + ' ' + psc.replace(' ', '')) };
      });
    }
    return doctorIndex;
  }

  /** Hľadanie v mene/názve, odbornosti, adrese a PSČ; najprv pracoviská v obci, ktorej názov začína niektorým slovom. */
  function searchDoctors(q, cat) {
    const words = fold(q).trim().split(/\s+/).filter(Boolean);
    const hits = doctorList().filter((d) => (!cat || d.cats.includes(cat)) && words.every((w) => d.fall.includes(w)));
    if (!words.length) return hits;
    const rank = (d) => (words.some((w) => d.ftown.startsWith(w)) ? 0 : 1);
    return hits.map((d) => [rank(d), d]).sort((a, b) => a[0] - b[0] || a[1].i - b[1].i).map((x) => x[1]);
  }

  const doctorSubtype = (d) => (d.er && !SPEC_SUBTYPE[d.code] ? 'Urgentný príjem' : SPEC_SUBTYPE[d.code] || d.spec.charAt(0).toUpperCase() + d.spec.slice(1));
  const doctorAddress = (d) => d.street + ', ' + d.psc + ' ' + d.town;

  // Lekár vybraný z databázy sa ukladá na začiatok poznámky udalosti: „názov\nulica, PSČ obec“ (bez zmeny servera).
  const ADDRESS_LINE = /^.+, \d{3} \d{2} .+$/;
  /** Poznámka → { doctor: [názov, adresa] | null, rest } – blok lekára len na začiatku poznámky. */
  function splitDoctorNotes(notes) {
    const lines = String(notes || '').split('\n');
    if (lines.length >= 2 && lines[0].trim() && ADDRESS_LINE.test(lines[1])) return { doctor: [lines[0], lines[1]], rest: lines.slice(2).join('\n').replace(/^\n+/, '') };
    return { doctor: null, rest: String(notes || '') };
  }
  const joinDoctorNotes = (doctor, rest) => (doctor ? doctor.join('\n') + (rest ? '\n' + rest : '') : rest);
  const mapsUrl = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

  // ---- Navigácia ------------------------------------------------------------------------------

  function go(view, replace) {
    S.view = view;
    if (replace) history.replaceState(view, '');
    else history.pushState(view, '');
    render();
    window.scrollTo(0, 0);
  }

  window.addEventListener('popstate', (e) => {
    if (modalOpen()) closeModal(true);
    S.view = e.state && e.state.name ? e.state : { name: 'home', tab: 'members' };
    render();
  });

  $('backBtn').onclick = () => {
    if (history.state && history.state.name === 'member') history.back();
    else go({ name: 'home', tab: 'members' }, true);
  };

  // ---- Načítanie ------------------------------------------------------------------------------

  async function load(quiet) {
    if (!S.hh) return;
    const fresh = await (quiet ? apiQuiet : api)('zdravko/getData', S.hh);
    if (fresh.householdId !== S.hh) return;
    try {
      localStorage.setItem(snapKey(), JSON.stringify(fresh));
    } catch (e) {}
    S.data = fresh;
    mergeOutbox();
  }

  let checking = false;
  async function checkRev() {
    if (document.hidden || !S.data || checking || modalOpen()) return;
    checking = true;
    try {
      const rev = await apiQuiet('zdravko/getRev', S.hh);
      if (rev !== S.data.rev) {
        await load(true);
        if (!modalOpen()) render();
      }
    } catch (e) {
      // nepovinné
    } finally {
      checking = false;
    }
  }
  setInterval(checkRev, 8000);
  document.addEventListener('visibilitychange', () => !document.hidden && checkRev());

  // ---- Záznamy bez internetu ------------------------------------------------------------------------
  // Teplota, liek, zábal aj podaná dávka sa dajú zapísať aj bez signálu: uložia sa v telefóne
  // (s časom podania) a odošlú sa samé, keď je internet. Kým nie sú na serveri, ukazujú sa so
  // štítkom „Čaká na odoslanie“. clientId zaručí, že ani opakované odoslanie nič nezapíše dvakrát.

  const outboxKey = (hh) => 'zdravko.outbox.' + hh;
  const readOutbox = (hh = S.hh) => FG.readJson(outboxKey(hh)) || [];
  const writeOutbox = (hh, list) => FG.writeStore(outboxKey(hh), list.length ? JSON.stringify(list) : null);
  const PART = { t: 'temperature', m: 'medicine', r: 'rest' };
  const QUEUED_MSG = 'Bez internetu – záznam je uložený v telefóne a odošle sa sám, keď bude signál';

  function newClientId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
  }

  /** Chyba, po ktorej sa oplatí skúsiť odoslať znova (bez signálu, výpadok servera, odhlásenie). */
  const transient = (err) => Boolean(err && (err.offline || FG.isLoginRequired(err) || !err.status || err.status >= 500 || err.status === 429));

  /** Záznamy z fronty v tvare ako zo servera (id také, aké dostanú na serveri). */
  function outboxRecords(item) {
    const d = item.data;
    const base = { memberId: item.memberId, recordedAt: d.recordedAt, createdBy: '', pending: true, failed: item.error || '' };
    const out = [];
    if (d.temperature !== undefined && d.temperature !== null && d.temperature !== '') {
      out.push({ ...base, id: item.cid + '-t', type: 'temperature', temperature: Number(String(d.temperature).replace(',', '.')) });
    }
    if (d.medicine) {
      const x = d.medicine;
      out.push({ ...base, id: item.cid + '-m', type: 'medicine', medicineName: x.name, dosage: x.dosage || '', substanceId: x.substanceId || '', courseId: x.courseId || '' });
    }
    if (d.rest) out.push({ ...base, id: item.cid + '-r', type: 'rest', method: d.rest.method, durationHours: d.rest.durationHours ?? 1 });
    return out;
  }

  /** Pridá do S.data.records ešte neodoslané záznamy (zoradené podľa času ako zo servera). */
  function mergeOutbox() {
    if (!S.data || S.data.householdId !== S.hh) return;
    const server = S.data.records.filter((r) => !r.pending);
    const known = new Set(server.map((r) => r.id));
    const extra = readOutbox().flatMap(outboxRecords).filter((r) => !known.has(r.id));
    S.data.records = extra.length ? server.concat(extra).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)) : server;
  }

  function updateOutbox(hh, cid, change) {
    const list = readOutbox(hh);
    const i = list.findIndex((x) => x.cid === cid);
    if (i === -1) return;
    const item = change(list[i]);
    if (item) list[i] = item;
    else list.splice(i, 1);
    writeOutbox(hh, list);
  }

  /** Zruší jednu časť neodoslaného záznamu (teplotu, liek alebo zábal). */
  function dropPending(id) {
    const cid = id.slice(0, -2);
    updateOutbox(S.hh, cid, (item) => {
      const data = { ...item.data };
      delete data[PART[id.slice(-1)]];
      return data.temperature !== undefined || data.medicine || data.rest ? { ...item, data } : null;
    });
    mergeOutbox();
  }

  /**
   * Uloží záznam (teplota / liek / zábal naraz). S internetom hneď na server, bez neho (alebo pri
   * výpadku servera) do fronty v telefóne. Vráti 'sent' alebo 'queued'; zlé údaje vyhodia chybu.
   */
  async function addRecord(m, data) {
    const item = { cid: newClientId(), memberId: m.id, data: { ...data } };
    item.data.clientId = item.cid;
    if (navigator.onLine !== false) {
      try {
        await api('zdravko/addRecords', m.id, item.data);
        try {
          await load(true);
        } catch (e) {
          // uložené je – čerstvé údaje prídu s ďalšou kontrolou
        }
        return 'sent';
      } catch (err) {
        if (!transient(err)) throw err;
      }
    }
    if (item.data.temperature !== undefined && item.data.temperature !== '') {
      const t = Number(String(item.data.temperature).replace(',', '.'));
      if (!(t >= 30 && t <= 45)) throw new Error('Teplota musí byť medzi 30 a 45 °C.');
    }
    const hh = S.hh;
    writeOutbox(hh, [...readOutbox(hh), item]);
    if (!readOutbox(hh).some((x) => x.cid === item.cid)) throw new Error('Bez internetu sa záznam nepodarilo uložiť ani do telefónu (plná pamäť?).');
    mergeOutbox();
    return 'queued';
  }

  let flushing = false;
  /** Odošle čakajúce záznamy (v poradí, ako vznikli). */
  async function flushOutbox() {
    const hh = S.hh;
    if (flushing || !hh || navigator.onLine === false || !readOutbox(hh).some((x) => !x.error)) return;
    flushing = true;
    let sent = 0;
    let failed = 0;
    try {
      for (const item of readOutbox(hh)) {
        if (item.error) continue;
        try {
          await apiQuiet('zdravko/addRecords', item.memberId, item.data);
          updateOutbox(hh, item.cid, () => null);
          sent++;
        } catch (err) {
          if (transient(err)) break;
          // napr. dávkovanie medzičasom niekto vymazal – ostane v zozname s chybou, nech sa nestratí
          updateOutbox(hh, item.cid, (x) => ({ ...x, error: FG.errorMessage(err) }));
          failed++;
        }
      }
    } finally {
      flushing = false;
    }
    if (S.hh !== hh) return;
    if (sent) {
      try {
        await load(true);
      } catch (e) {
        mergeOutbox();
      }
    } else mergeOutbox();
    if (!modalOpen()) render();
    if (failed) toast('Niektorý záznam z obdobia bez internetu sa nepodarilo uložiť – pozri záznamy', true);
    else if (sent) toast(sent === 1 ? 'Záznam z obdobia bez internetu odoslaný' : 'Záznamy z obdobia bez internetu odoslané (' + sent + ')');
  }

  window.addEventListener('online', () => flushOutbox());
  document.addEventListener('visibilitychange', () => !document.hidden && flushOutbox());
  setInterval(flushOutbox, 20000);

  async function act(fn, ok) {
    try {
      const res = await fn();
      closeModal(true);
      await load(true);
      render();
      if (ok) toast(ok);
      return res;
    } catch (err) {
      showError(err);
      return null;
    }
  }

  // ---- Kostra obrazovky ---------------------------------------------------------------------------

  function header(title, showBack) {
    $('title').textContent = title;
    $('backBtn').classList.toggle('hidden', !showBack);
    $('brand').classList.toggle('hidden', showBack);
  }

  function tabs(list, active, onPick) {
    const nav = $('tabs');
    if (!list) {
      nav.classList.add('hidden');
      document.body.classList.remove('with-tabs');
      return;
    }
    nav.innerHTML = list
      .map(([id, icon, label]) => '<button data-tab="' + id + '" class="tab' + (id === active ? ' active' : '') + '"><span class="ms">' + icon + '</span><span>' + esc(label) + '</span></button>')
      .join('');
    nav.classList.remove('hidden');
    document.body.classList.add('with-tabs');
    nav.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => onPick(b.dataset.tab)));
  }

  function fab(html, bind) {
    const el = $('fab');
    el.innerHTML = html || '';
    el.classList.toggle('hidden', !html);
    if (bind) bind(el);
  }

  function render() {
    if (!S.hh) {
      header('Zdravko', false);
      tabs(null);
      fab('');
      $('view').innerHTML = FG.emptyFamilyHtml('Členovia a ich zdravotné záznamy');
      FG.bindEmptyFamily(() => start());
      return;
    }
    if (!S.data) {
      $('view').innerHTML = '<div class="center muted">Načítavam…</div>';
      return;
    }
    if (S.view.name === 'member') {
      const m = member(S.view.memberId);
      if (!m) {
        FG.writeStore(lastKey(), null);
        return go({ name: 'home', tab: 'members' }, true);
      }
      FG.writeStore(lastKey(), JSON.stringify({ memberId: m.id, tab: S.view.tab || 'sick' }));
      return renderMember(m);
    }
    renderHome();
  }

  // ---- Domov: členovia a kalendár rodiny ------------------------------------------------------------

  function renderHome() {
    header('Zdravko', false);
    const tab = S.view.tab || 'members';
    tabs([['members', 'group', 'Členovia'], ['calendar', 'calendar_month', 'Kalendár'], ['drugs', 'medication', 'Lieky'], ['doctors', 'stethoscope', 'Lekári']], tab, (t) => go({ name: 'home', tab: t }, true));
    if (tab === 'calendar') return renderCalendar(null);
    if (tab === 'drugs') return renderDrugs();
    if (tab === 'doctors') return renderDoctors();
    const d = S.data;
    const cards = d.members
      .map((m) => {
        const recs = recordsOf(m.id);
        const lastTemp = [...recs].reverse().find((r) => r.type === 'temperature');
        const lastMed = [...recs].reverse().find(isSickMed);
        const recent = (r) => r && Date.now() - Date.parse(r.recordedAt) < 48 * 3600000;
        const next = events().filter((e) => e.memberId === m.id && Date.parse(e.eventAt) >= Date.now()).sort((a, b) => a.eventAt.localeCompare(b.eventAt))[0];
        const dose = nextCourseDose(m);
        const facts = [m.weight ? fmt(m.weight) + ' kg' : '', m.height ? fmt(m.height, 0) + ' cm' : '', m.bloodGroup].filter(Boolean).join(' · ');
        return (
          '<div class="card zd-member" data-member="' + esc(m.id) + '">' +
          '<div class="zd-avatar' + (m.isChild ? ' child' : '') + '"><span class="ms">' + (m.isChild ? 'child_care' : 'person') + '</span></div>' +
          '<div class="card-body"><div class="card-title">' + esc(m.name) + '</div>' +
          '<div class="card-sub">' + esc(age(m.birthDate)) + (facts ? ' · ' + esc(facts) : '') + '</div>' +
          (recent(lastTemp) || recent(lastMed) || next || dose
            ? '<div class="zd-chips">' +
              (dose
                ? '<span class="zd-chip course' + (isSupp(dose.course) ? ' supp' : '') + (dose.due ? ' bad' : '') + '"><span class="ms">' + (dose.due ? 'notifications_active' : isSupp(dose.course) ? 'eco' : 'medication') + '</span>' +
                  (dose.due ? 'Teraz ' : '') + hmMs(dose.ms) + ' · ' + esc(dose.course.medicineName) + '</span>'
                : '') +
              (recent(lastTemp) ? '<span class="zd-chip ' + tempClass(lastTemp.temperature) + '"><span class="ms">thermometer</span>' + fmt(lastTemp.temperature) + ' °C · ' + esc(ago(lastTemp.recordedAt)) + '</span>' : '') +
              (recent(lastMed) ? '<span class="zd-chip"><span class="ms">medication</span>' + esc(lastMed.medicineName) + ' · ' + esc(ago(lastMed.recordedAt)) + '</span>' : '') +
              (next ? '<span class="zd-chip event"><span class="ms">' + EVENT_TYPES[next.eventType].icon + '</span>' + esc(dm(next.eventAt)) + ' ' + hm(next.eventAt) + ' · ' + esc(next.subtype) + '</span>' : '') +
              '</div>'
            : '') +
          '</div><span class="ms zd-go">chevron_right</span></div>'
        );
      })
      .join('');
    $('view').innerHTML =
      FG.householdPickerHtml() +
      '<div class="page-head"><h2>Rodina</h2><p>' + (d.members.length ? plural(d.members.length, 'člen', 'členovia', 'členov') : 'Pridaj členov rodiny – deti aj dospelých.') + '</p></div>' +
      (cards ||
        '<div class="empty"><span class="ms">favorite</span><h2>Zatiaľ nikto</h2><div>Pridaj prvého člena rodiny. Máš údaje v mobilnom Zdravkovi? ' +
          'Prenesieš ich v <b>Môj účet</b> → <b>Preniesť z mobilného Zdravka</b>.</div></div>');
    FG.bindHouseholdPicker((id) => {
      S.hh = id;
      S.data = FG.readJson(snapKey());
      render();
      load(true).then(render).catch(showError);
    });
    $('view').querySelectorAll('[data-member]').forEach((el) => (el.onclick = () => go({ name: 'member', memberId: el.dataset.member, tab: 'sick' })));
    fab('<button type="button" class="btn" id="addMember"><span class="ms">add</span>Člen rodiny</button>', (el) => {
      el.querySelector('#addMember').onclick = () => memberForm(null);
    });
  }

  /** Najbližšia (alebo práve čakajúca) dávka z dávkovaní člena – čip na karte v zozname rodiny. */
  function nextCourseDose(m) {
    let best = null;
    for (const c of coursesOf(m.id).filter(courseActive)) {
      const st = courseState(c);
      const s = st.due ? { ms: st.due.ms, due: true } : st.next ? { ms: st.next.ms, due: false } : null;
      if (s && (!best || (s.due && !best.due) || (s.due === best.due && s.ms < best.ms))) best = { ...s, course: c };
    }
    return best;
  }

  function memberForm(m) {
    let gender = m ? m.gender : '';
    openModal(
      '<h2>' + (m ? 'Upraviť člena rodiny' : 'Nový člen rodiny') + '</h2><form id="f">' +
        '<div class="field"><label>Meno</label><input name="name" required maxlength="60" value="' + esc(m ? m.name : '') + '" placeholder="napr. Janko"></div>' +
        '<div class="field"><label>Dátum narodenia</label><input type="date" name="birthDate" required max="' + today() + '" value="' + esc(m ? m.birthDate : '') + '"></div>' +
        '<label class="switch"><input type="checkbox" name="isChild"' + (m && m.isChild ? ' checked' : '') + '><span class="switch-track"></span>Dieťa (sledovať miery – váha, výška, obvod hlavičky)</label>' +
        '<div class="row"><div class="field"><label>Váha (kg)</label><input name="weight" inputmode="decimal" value="' + esc(m && m.weight ? fmt(m.weight, 2) : '') + '"></div>' +
        '<div class="field"><label>Výška (cm)</label><input name="height" inputmode="decimal" value="' + esc(m && m.height ? fmt(m.height) : '') + '"></div></div>' +
        '<div class="row"><div class="field"><label>Krvná skupina</label><select name="bloodGroup"><option value="">–</option>' +
        ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => '<option' + (m && m.bloodGroup === b ? ' selected' : '') + '>' + b + '</option>').join('') + '</select></div>' +
        '<div class="field"><label>Pohlavie</label><div class="chips zd-seg">' +
        ['Muž', 'Žena'].map((g) => '<button type="button" class="chip' + (gender === g ? ' active' : '') + '" data-gender="' + g + '">' + g + '</button>').join('') + '</div></div></div>' +
        '<div class="field"><label>E-mail (nepovinné – na pozvánky do kalendára)</label><input type="email" name="email" value="' + esc(m ? m.email : '') + '"></div>' +
        '<div class="actions">' + (m ? '<button type="button" class="btn text danger-text" id="del" style="margin-right:auto"><span class="ms">delete</span>Vymazať</button>' : '') +
        '<button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn">Uložiť</button></div></form>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        root.querySelectorAll('[data-gender]').forEach((b) => {
          b.onclick = () => {
            gender = gender === b.dataset.gender ? '' : b.dataset.gender;
            root.querySelectorAll('[data-gender]').forEach((x) => x.classList.toggle('active', x.dataset.gender === gender));
          };
        });
        const del = root.querySelector('#del');
        if (del) {
          del.onclick = async () => {
            if (!(await FG.confirmDialog('Vymazať ' + m.name + '?', 'Vymažú sa aj všetky jeho záznamy, udalosti a miery. Nedá sa to vrátiť.', 'Vymazať', true))) return;
            await act(() => api('zdravko/deleteMember', m.id), m.name + ' vymazaný z rodiny');
            go({ name: 'home', tab: 'members' }, true);
          };
        }
        root.querySelector('#f').onsubmit = (e) => {
          e.preventDefault();
          const f = e.target;
          act(
            () => api('zdravko/saveMember', S.hh, {
              id: m && m.id,
              name: f.name.value,
              birthDate: f.birthDate.value,
              isChild: f.isChild.checked,
              weight: f.weight.value,
              height: f.height.value,
              bloodGroup: f.bloodGroup.value,
              gender,
              email: f.email.value,
            }),
            m ? 'Uložené' : f.name.value.trim() + ' pridaný do rodiny'
          );
        };
      }
    );
  }

  // ---- Detail člena ------------------------------------------------------------------------------

  function renderMember(m) {
    header(m.name, true);
    const tab = S.view.tab || 'sick';
    const list = [['sick', 'thermometer', 'Choroba'], ['meds', 'medication', 'Dávky'], ['calendar', 'calendar_month', 'Kalendár'], ['dose', 'calculate', 'Kalkulačka']];
    if (m.isChild) list.push(['growth', 'straighten', 'Miery']);
    tabs(list, tab, (t) => go({ ...S.view, tab: t }, true));
    const head =
      '<div class="zd-head"><div class="zd-avatar' + (m.isChild ? ' child' : '') + '"><span class="ms">' + (m.isChild ? 'child_care' : 'person') + '</span></div>' +
      '<div><div class="card-title">' + esc(m.name) + '</div><div class="card-sub">' + esc(age(m.birthDate)) +
      [m.weight ? fmt(m.weight, 2) + ' kg' : '', m.height ? fmt(m.height) + ' cm' : '', m.bloodGroup].filter(Boolean).map((x) => ' · ' + esc(x)).join('') +
      '</div></div><button type="button" class="icon-btn" id="editMember" title="Upraviť"><span class="ms">edit</span></button></div>';
    if (tab === 'calendar') renderCalendar(m, head);
    else if (tab === 'meds' && S.view.report && S.report && S.report.memberId === m.id) renderReport(m, head);
    else if (tab === 'meds') renderCourses(m, head);
    else if (tab === 'dose') renderDosage(m, head);
    else if (tab === 'growth' && m.isChild) renderGrowth(m, head);
    else renderSickness(m, head);
    $('editMember').onclick = () => memberForm(m);
  }

  // ---- Databáza liekov ------------------------------------------------------------------------------

  const DRUG_PAGE = 60;

  /** Karta „Lieky“: hľadanie podľa názvu alebo účinnej látky, filter podľa oblasti, detail lieku. */
  function renderDrugs() {
    fab('');
    if (!DRUGS) {
      $('view').innerHTML = '<div class="center muted">Načítavam databázu liekov…</div>';
      loadDrugs()
        .then(() => S.view.name === 'home' && S.view.tab === 'drugs' && renderDrugs())
        .catch((err) => ($('view').innerHTML = '<div class="empty"><span class="ms">warning</span><div>' + esc(err.message) + '</div></div>'));
      return;
    }
    const st = S.drugs || (S.drugs = { q: '', cat: '', shown: DRUG_PAGE });
    const total = drugList().length;
    $('view').innerHTML =
      '<div class="page-head"><h2>Databáza liekov</h2><p>' + plural(total, 'prípravok', 'prípravky', 'prípravkov') + ' zo zoznamu ŠÚKL – hľadaj podľa názvu, účinnej látky alebo ATC kódu</p></div>' +
      '<div class="field zd-drug-search"><span class="ms">search</span><input type="search" id="drugQ" placeholder="napr. Nurofen, ibuprofén, sirup…" autocomplete="off" value="' + esc(st.q) + '"></div>' +
      '<div class="chips zd-drug-cats">' +
      [['', 'Všetko', 'apps'], ...DRUGS.categories]
        .map(([id, name, icon]) => '<button type="button" class="chip' + (id === st.cat ? ' active' : '') + '" data-cat="' + esc(id) + '"><span class="ms">' + icon + '</span>' + esc(name) + '</button>')
        .join('') +
      '</div><div id="drugRes"></div>' +
      '<div class="grid-note">Zdroj: ' + esc(DRUGS.source) + '. Len na vyhľadanie a zápis podaného lieku – dávkovanie a upozornenia vždy podľa príbalového letáku, lekára alebo lekárnika.</div>';
    const results = () => {
      const hits = searchDrugs(st.q, st.cat);
      const box = $('drugRes');
      if (!hits.length) {
        box.innerHTML = '<div class="empty compact"><span class="ms">search</span><div>Nič sa nenašlo. Skús iný názov alebo účinnú látku (aj bez diakritiky).</div></div>';
        return;
      }
      box.innerHTML =
        '<div class="zd-drug-count muted">' + plural(hits.length, 'výsledok', 'výsledky', 'výsledkov') + '</div>' +
        hits.slice(0, st.shown).map((d) => drugCard(d)).join('') +
        (hits.length > st.shown ? '<button type="button" class="btn text" id="drugMore"><span class="ms">expand_more</span>Zobraziť ďalšie (' + (hits.length - st.shown) + ')</button>' : '');
      box.querySelectorAll('[data-drug]').forEach((el) => (el.onclick = () => drugDetail(drugByName(el.dataset.drug))));
      const more = $('drugMore');
      if (more) more.onclick = () => ((st.shown += DRUG_PAGE * 2), results());
    };
    $('drugQ').oninput = (e) => {
      st.q = e.target.value;
      st.shown = DRUG_PAGE;
      results();
    };
    $('view').querySelectorAll('[data-cat]').forEach((b) => {
      b.onclick = () => {
        st.cat = b.dataset.cat;
        st.shown = DRUG_PAGE;
        $('view').querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('active', x === b));
        results();
      };
    });
    results();
  }

  function drugCard(d) {
    const cat = DRUG_CATS[d.cat] || { name: '', icon: 'medication' };
    return (
      '<div class="card zd-drug" data-drug="' + esc(d.name) + '"><div class="zd-drug-icon"><span class="ms">' + cat.icon + '</span></div>' +
      '<div class="card-body"><div class="card-title">' + esc(d.name) + '</div>' +
      '<div class="card-sub">' + esc(d.subs || d.atc) + (d.otc ? ' · <span class="zd-otc">bez predpisu</span>' : '') + '</div>' +
      '<div class="zd-drug-forms">' + esc(drugForms(d).join(' · ')) + '</div></div><span class="ms zd-go">chevron_right</span></div>'
    );
  }

  /** Detail lieku: látka, formy a sily, iné prípravky s rovnakou látkou, zápis podania členovi. */
  function drugDetail(d) {
    if (!d) return;
    const cat = DRUG_CATS[d.cat] || { name: '', icon: 'medication' };
    const same = drugList().filter((x) => x !== d && x.atc === d.atc);
    const members = (S.data && S.data.members) || [];
    openModal(
      '<h2>' + esc(d.name) + '</h2>' +
        '<div class="zd-drug-detail">' +
        '<div><span class="muted">Účinná látka (ATC ' + esc(d.atc) + ')</span><b>' + esc(d.subs || '–') + '</b>' +
        (d.group ? '<div class="zd-drug-group">' + esc(d.group) + '</div>' : '') + '</div>' +
        '<div><span class="muted">Na čo sa používa</span><div class="zd-desc" id="drugDesc"><span class="muted">Načítavam z príbalového letáku…</span></div></div>' +
        '<div><span class="muted">Výdaj</span><b>' + (d.otc ? 'Aj bez lekárskeho predpisu' : 'Na lekársky predpis') + '</b></div>' +
        '<div><span class="muted">Oblasť</span><b><span class="ms">' + cat.icon + '</span>' + esc(cat.name) + '</b></div>' +
        '<div><span class="muted">Liekové formy a sily</span><ul>' + drugForms(d).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul></div>' +
        (same.length
          ? '<div><span class="muted">Rovnaká účinná látka (' + same.length + ')</span><div class="chips wrap">' +
            same.slice(0, 24).map((x) => '<button type="button" class="chip" data-same="' + esc(x.name) + '">' + esc(x.name) + '</button>').join('') + '</div></div>'
          : '') +
        '</div>' +
        '<div class="hint"><span class="ms">info</span> Dávkovanie a upozornenia podľa príbalového letáku alebo lekára.</div>' +
        (members.length ? '<div class="field"><label>Zapísať podanie</label><div class="chips wrap">' +
          members.map((m) => '<button type="button" class="chip" data-give="' + esc(m.id) + '"><span class="ms">' + (m.isChild ? 'child_care' : 'person') + '</span>' + esc(m.name) + '</button>').join('') +
          '</div></div>' +
          '<div class="field"><label>Naplánovať dávkovanie s pripomienkami</label><div class="chips wrap">' +
          members.map((m) => '<button type="button" class="chip" data-plan="' + esc(m.id) + '"><span class="ms">schedule</span>' + esc(m.name) + '</button>').join('') +
          '</div></div>' : '') +
        '<div class="actions"><button type="button" class="btn text" id="close">Zavrieť</button></div>',
      (root) => {
        root.querySelector('#close').onclick = closeModal;
        const box = root.querySelector('#drugDesc');
        drugInfo(d.name).then(
          (text) => {
            if (!box.isConnected) return; // medzitým iný liek
            box.innerHTML = text
              ? text.split('\n').map((p) => '<p>' + esc(p) + '</p>').join('') + '<div class="zd-desc-src">Z príbalového letáku (ŠÚKL)</div>'
              : '<span class="muted">Popis nie je k dispozícii – pri tomto lieku nie je v databáze ŠÚKL príbalový leták (napr. lieky schválené celoeurópsky).</span>';
          },
          () => box.isConnected && (box.innerHTML = '<span class="muted">Popis sa nepodarilo načítať (bez internetu?).</span>')
        );
        root.querySelectorAll('[data-same]').forEach((b) => (b.onclick = () => drugDetail(drugByName(b.dataset.same))));
        root.querySelectorAll('[data-give]').forEach((b) => {
          b.onclick = () => {
            const m = member(b.dataset.give);
            if (m) recordForm(m, d.name);
          };
        });
        root.querySelectorAll('[data-plan]').forEach((b) => {
          b.onclick = () => {
            const m = member(b.dataset.plan);
            if (m) courseForm(m, null, d.name);
          };
        });
      },
      { focus: false }
    );
  }

  const DOC_PAGE = 50;

  /** Karta „Lekári“: hľadanie ambulancie podľa mena, odbornosti a obce, filter podľa druhu, detail s mapou. */
  function renderDoctors() {
    fab('');
    if (!DOCTORS) {
      $('view').innerHTML = '<div class="center muted">Načítavam databázu lekárov…</div>';
      loadDoctors()
        .then(() => S.view.name === 'home' && S.view.tab === 'doctors' && renderDoctors())
        .catch((err) => ($('view').innerHTML = '<div class="empty"><span class="ms">warning</span><div>' + esc(err.message) + '</div></div>'));
      return;
    }
    // hľadanie (napr. „Trnava pediater“) si zariadenie pamätá – rodina hľadá zvyčajne v tej istej obci
    const st = S.doctors || (S.doctors = { q: FG.readStore('zdravko.doctorQ') || '', cat: FG.readStore('zdravko.doctorCat') || '', shown: DOC_PAGE });
    $('view').innerHTML =
      '<div class="page-head"><h2>Lekári a ambulancie</h2><p>' + plural(doctorList().length, 'pracovisko', 'pracoviská', 'pracovísk') + ' na Slovensku – hľadaj podľa obce, odbornosti alebo mena lekára</p></div>' +
      '<div class="field zd-drug-search"><span class="ms">search</span><input type="search" id="docQ" placeholder="napr. Trnava pediater, zubár Petržalka…" autocomplete="off" value="' + esc(st.q) + '"></div>' +
      '<div class="chips zd-drug-cats">' +
      [['', 'Všetko', 'apps'], ...DOCTORS.categories]
        .map(([id, name, icon]) => '<button type="button" class="chip' + (id === st.cat ? ' active' : '') + '" data-dcat="' + esc(id) + '"><span class="ms">' + icon + '</span>' + esc(name) + '</button>')
        .join('') +
      '</div><div id="docRes"></div>' +
      '<div class="grid-note">Zdroj: ' + esc(DOCTORS.source) + ' a číselník odborností NCZI. Obsahuje adresu pracoviska, nie telefón ani ordinačné hodiny – tie nájdeš cez tlačidlo v detaile. Či lekár prijíma nových pacientov, over priamo v ambulancii.</div>';
    const results = () => {
      const box = $('docRes');
      if (!st.q.trim() && !st.cat) {
        box.innerHTML = '<div class="empty compact"><span class="ms">stethoscope</span><div>Napíš obec, časť mesta alebo PSČ a odbornosť – napr. <b>Žilina gynekológ</b> alebo <b>Ružinov zubár</b>.</div></div>';
        return;
      }
      const hits = searchDoctors(st.q, st.cat);
      if (!hits.length) {
        box.innerHTML = '<div class="empty compact"><span class="ms">search</span><div>Nič sa nenašlo. Skús iný názov obce alebo odbornosti (aj bez diakritiky), prípadne zruš filter.</div></div>';
        return;
      }
      box.innerHTML =
        '<div class="zd-drug-count muted">' + plural(hits.length, 'výsledok', 'výsledky', 'výsledkov') + '</div>' +
        hits.slice(0, st.shown).map((d) => doctorCard(d)).join('') +
        (hits.length > st.shown ? '<button type="button" class="btn text" id="docMore"><span class="ms">expand_more</span>Zobraziť ďalšie (' + (hits.length - st.shown) + ')</button>' : '');
      box.querySelectorAll('[data-doc]').forEach((el) => (el.onclick = () => doctorDetail(doctorList()[Number(el.dataset.doc)])));
      const more = $('docMore');
      if (more) more.onclick = () => ((st.shown += DOC_PAGE * 2), results());
    };
    $('docQ').oninput = (e) => {
      st.q = e.target.value;
      st.shown = DOC_PAGE;
      FG.writeStore('zdravko.doctorQ', st.q);
      results();
    };
    $('view').querySelectorAll('[data-dcat]').forEach((b) => {
      b.onclick = () => {
        st.cat = b.dataset.dcat;
        st.shown = DOC_PAGE;
        FG.writeStore('zdravko.doctorCat', st.cat);
        $('view').querySelectorAll('[data-dcat]').forEach((x) => x.classList.toggle('active', x === b));
        results();
      };
    });
    results();
  }

  const doctorIcon = (d) => (DOC_CATS[d.er ? 'er' : d.cats[0]] || { icon: 'stethoscope' }).icon;

  function doctorCard(d) {
    return (
      '<div class="card zd-drug" data-doc="' + d.i + '"><div class="zd-drug-icon zd-doc-icon"><span class="ms">' + doctorIcon(d) + '</span></div>' +
      '<div class="card-body"><div class="card-title">' + esc(d.name) + '</div>' +
      '<div class="card-sub">' + esc(d.spec) + (d.er ? ' · <b>pohotovosť / príjem</b>' : '') + '</div>' +
      '<div class="zd-drug-forms">' + esc(doctorAddress(d)) + '</div></div><span class="ms zd-go">chevron_right</span></div>'
    );
  }

  /** Detail pracoviska: odbornosť, adresa, mapa, vyhľadanie telefónu a hodín, naplánovanie návštevy členovi. */
  function doctorDetail(d) {
    if (!d) return;
    const members = (S.data && S.data.members) || [];
    const addr = doctorAddress(d);
    const maps = mapsUrl(d.name + ', ' + addr);
    const web = 'https://www.google.com/search?q=' + encodeURIComponent(d.name + ' ' + d.street + ' ' + d.town + ' ordinačné hodiny telefón');
    const here = doctorList().filter((x) => x !== d && x.name === d.name && x.street === d.street && x.town === d.town);
    const pharmacy = d.cats.includes('pharm');
    openModal(
      '<h2>' + esc(d.name) + '</h2>' +
        '<div class="zd-drug-detail">' +
        '<div><span class="muted">' + (pharmacy ? 'Pracovisko' : 'Odbornosť') + '</span><b><span class="ms zd-doc-ms">' + doctorIcon(d) + '</span>' + esc(d.spec.charAt(0).toUpperCase() + d.spec.slice(1)) + '</b>' +
        (d.er ? '<div class="zd-drug-group">Ambulancia centrálneho príjmu alebo ústavnej pohotovostnej služby</div>' : '') + '</div>' +
        '<div><span class="muted">Adresa</span><b>' + esc(d.street) + '</b><div>' + esc(d.psc + ' ' + d.town) + '</div></div>' +
        (here.length
          ? '<div><span class="muted">Na tej istej adrese (' + here.length + ')</span><div class="chips wrap">' +
            here.slice(0, 24).map((x) => '<button type="button" class="chip" data-here="' + x.i + '">' + esc(x.spec) + '</button>').join('') + '</div></div>'
          : '') +
        '</div>' +
        '<div class="pick-list"><a class="btn tonal" href="' + esc(maps) + '" target="_blank" rel="noopener"><span class="ms">location_on</span>Ukázať na mape</a>' +
        '<a class="btn tonal" href="' + esc(web) + '" target="_blank" rel="noopener"><span class="ms">search</span>Nájsť telefón a ordinačné hodiny</a></div>' +
        (members.length && !pharmacy
          ? '<div class="field"><label>Naplánovať návštevu</label><div class="chips wrap">' +
            members.map((m) => '<button type="button" class="chip" data-visit="' + esc(m.id) + '"><span class="ms">' + (m.isChild ? 'child_care' : 'person') + '</span>' + esc(m.name) + '</button>').join('') +
            '</div></div>'
          : '') +
        '<div class="actions"><button type="button" class="btn text" id="close">Zavrieť</button></div>',
      (root) => {
        root.querySelector('#close').onclick = closeModal;
        root.querySelectorAll('[data-here]').forEach((b) => (b.onclick = () => doctorDetail(doctorList()[Number(b.dataset.here)])));
        root.querySelectorAll('[data-visit]').forEach((b) => {
          b.onclick = () => {
            const m = member(b.dataset.visit);
            if (m) eventForm(m, null, { doctor: d });
          };
        });
      },
      { focus: false }
    );
  }

  // ---- Záznam choroby ------------------------------------------------------------------------------

  function period() {
    const days = (RANGES.find((r) => r[0] === S.range) || RANGES[1])[2];
    const end = S.day || today();
    const from = parseYmd(addDays(end, -(days - 1)));
    const to = parseYmd(addDays(end, 1));
    return { from: from.getTime(), to: to.getTime(), days, end };
  }

  function renderSickness(m, head) {
    const p = period();
    const recs = recordsOf(m.id)
      .filter((r) => r.type !== 'calendar_event')
      // užité doplnky výživy (vitamíny …) do choroby nepatria – sú na karte Dávky
      .filter((r) => !(r.courseId && isSupp(findCourse(r.courseId))))
      .filter((r) => {
        const t = Date.parse(r.recordedAt);
        return t >= p.from && t < p.to;
      });
    const temps = recs.filter((r) => r.type === 'temperature');
    const meds = recordsOf(m.id).filter((r) => isSickMed(r) && Date.now() - Date.parse(r.recordedAt) < 72 * 3600000);
    const tempView = FG.readStore('zdravko.tempView') || 'chart';

    $('view').innerHTML =
      head +
      lastBox(m) +
      '<div class="zd-period"><select id="range">' + RANGES.map(([id, label]) => '<option value="' + id + '"' + (id === S.range ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>' +
      '<button type="button" class="icon-btn" id="prevDay" title="Skôr"><span class="ms">chevron_left</span></button>' +
      '<label class="zd-date"><span>' + esc(dayLabel(p.end)) + '</span><input type="date" id="day" max="' + today() + '" value="' + p.end + '"></label>' +
      '<button type="button" class="icon-btn" id="nextDay" title="Neskôr"' + (p.end >= today() ? ' disabled' : '') + '><span class="ms">chevron_right</span></button></div>' +
      // lieky za posledné 3 dni + kedy smie ďalší
      (meds.length ? medsBox(meds) : '') +
      '<div class="section-title zd-sec"><span class="ms">thermometer</span>Teplota' +
      '<div class="chips zd-mini"><button type="button" class="chip' + (tempView === 'chart' ? ' active' : '') + '" data-tv="chart"><span class="ms">show_chart</span></button>' +
      '<button type="button" class="chip' + (tempView === 'table' ? ' active' : '') + '" data-tv="table"><span class="ms">table_rows</span></button></div></div>' +
      (temps.length
        ? tempView === 'chart'
          ? chartSvg(temps, p)
          : '<div class="zd-table">' + [...temps].reverse().map((r) => '<div><span>' + dm(r.recordedAt) + ' ' + hm(r.recordedAt) + '</span><b class="t-' + tempClass(r.temperature) + '">' + fmt(r.temperature) + ' °C</b></div>').join('') + '</div>'
        : '<div class="empty compact"><div>Žiadne merania teploty v tomto období.</div></div>') +
      '<div class="section-title zd-sec"><span class="ms">history</span>Záznamy</div>' +
      (recs.length ? timeline(recs) : '<div class="empty compact"><span class="ms">healing</span><div>Bez záznamov v tomto období. Teplotu, liek alebo zábal pridáš tlačidlom dole.</div></div>');

    $('range').onchange = (e) => {
      S.range = e.target.value;
      FG.writeStore('zdravko.range', S.range);
      render();
    };
    $('day').onchange = (e) => {
      S.day = e.target.value && e.target.value < today() ? e.target.value : null;
      render();
    };
    $('prevDay').onclick = () => {
      S.day = addDays(p.end, -p.days);
      render();
    };
    $('nextDay').onclick = () => {
      const next = addDays(p.end, p.days);
      S.day = next >= today() ? null : next;
      render();
    };
    $('view').querySelectorAll('[data-tv]').forEach((b) => (b.onclick = () => {
      FG.writeStore('zdravko.tempView', b.dataset.tv);
      render();
    }));
    $('view').querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        const rec = S.data.records.find((r) => r.id === b.dataset.del);
        if (rec && rec.pending) {
          if (!(await FG.confirmDialog('Zrušiť neodoslaný záznam?', 'Záznam je zatiaľ len v tomto telefóne.', 'Zrušiť záznam', true))) return;
          dropPending(rec.id);
          render();
          return toast('Neodoslaný záznam zrušený');
        }
        if (!(await FG.confirmDialog('Vymazať záznam?', '', 'Vymazať', true))) return;
        act(() => api('zdravko/deleteRecord', b.dataset.del), 'Záznam vymazaný');
      };
    });
    // Pridať záznam: plávajúce tlačidlo vpravo dole (aj ťuknutie na posledný liek / teplotu).
    fab('<button type="button" class="btn" id="addRec"><span class="ms">add</span>Pridať záznam</button>', (el) => {
      el.querySelector('#addRec').onclick = () => recordForm(m);
    });
    $('view').querySelectorAll('[data-quick]').forEach((b) => (b.onclick = () => recordForm(m)));
  }

  // ---- Časovač posledného lieku z choroby (v karte „Posledný liek“ + upozornenie v telefóne) ----

  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  };

  /** Posledný liek z choroby člena (za 2 dni); pri ibuprofene/paracetamole s odpočtom 6 h. */
  function sickTimer(m) {
    const r = recordsOf(m.id).filter(isSickMed).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
    if (!r || Date.now() - Date.parse(r.recordedAt) >= RECENT_MS) return null;
    const anti = r.substanceId === 'ibuprofen' || r.substanceId === 'paracetamol';
    return { m, r, since: Date.parse(r.recordedAt), until: anti ? Date.parse(r.recordedAt) + SAME_MS : 0 };
  }

  // odpočet v karte každú sekundu; keď uplynie 6 h, karta aj upozornenie v telefóne sa prepnú na „už sa smie“
  setInterval(() => {
    let ended = null;
    document.querySelectorAll('.zd-last [data-until]').forEach((c) => {
      const until = Number(c.dataset.until);
      if (until && until <= Date.now()) ended = c.dataset.member;
      else c.textContent = until ? clock(until - Date.now()) : '+' + clock(Date.now() - Number(c.dataset.since));
    });
    if (ended) {
      timerNotification(ended, false);
      if (!modalOpen()) render();
    }
  }, 1000);

  const timerTag = (memberId) => 'zdravko:medtimer-' + memberId;
  async function notificationReg() {
    if (!('Notification' in window) || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return null;
    try {
      return await navigator.serviceWorker.ready;
    } catch (e) {
      return null;
    }
  }

  /** Trvalé upozornenie v telefóne (zostane, kým ho človek nezavrie): kedy bol liek podaný a kedy sa smie znova. */
  async function timerNotification(memberId, fresh) {
    const mm = S.data && member(memberId);
    const t = mm && sickTimer(mm);
    const reg = await notificationReg();
    if (!t || !reg) return;
    const counting = t.until > Date.now();
    try {
      await reg.showNotification(t.m.name + ': ' + t.r.medicineName + (t.r.dosage ? ' ' + t.r.dosage : ''), {
        body: counting
          ? '⏱️ Znova najskôr o ' + hm(new Date(t.until).toISOString()) + ' (podaný o ' + hm(t.r.recordedAt) + ')'
          : t.until
            ? '✅ Už sa smie podať znova (podaný o ' + hm(t.r.recordedAt) + ')'
            : '⏱️ Podaný o ' + hm(t.r.recordedAt),
        tag: timerTag(memberId),
        renotify: !fresh,
        silent: Boolean(fresh),
        requireInteraction: true,
        timestamp: t.since,
        icon: '/icons/zdravko/icon-192.png',
        badge: '/icons/zdravko/badge-96.png',
        lang: 'sk',
        data: { url: '/zdravko/' },
      });
    } catch (e) {
      // upozornenie je len doplnok – pruh v aplikácii ostáva
    }
  }

  /**
   * Vždy navrchu: posledný podaný liek a posledná nameraná teplota (bez ohľadu na zvolené obdobie),
   * kedy to bolo a pri ibuprofene/paracetamole kedy sa smie podať znova.
   */
  function lastBox(m) {
    const all = recordsOf(m.id).filter((r) => Date.now() - Date.parse(r.recordedAt) < RECENT_MS);
    const latest = (test) => all.filter(test).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
    const med = latest(isSickMed);
    const temp = latest((r) => r.type === 'temperature');
    if (!med && !temp) return ''; // za posledné 2 dni nič
    const when = (r) =>
      esc(dayLabel(ymd(new Date(r.recordedAt)))) + ' ' + hm(r.recordedAt) + ' · <span data-ago="' + esc(r.recordedAt) + '">' + esc(ago(r.recordedAt)) + '</span>' +
      (r.pending ? ' · <span class="zd-pending-inline">čaká na odoslanie</span>' : '');
    let next = '';
    const t = med && sickTimer(m);
    if (t) {
      const now = Date.now();
      const counting = t.until > now;
      next =
        '<div class="zd-last-next' + (t.until && !counting ? ' ok' : counting ? '' : ' since') + '">' +
        '<span class="ms">' + (t.until && !counting ? 'check_circle' : 'timer') + '</span>' +
        '<span class="zd-last-clock" data-member="' + esc(m.id) + '" data-since="' + t.since + '" data-until="' + (counting ? t.until : 0) + '">' +
        (counting ? clock(t.until - now) : '+' + clock(now - t.since)) + '</span>' +
        '<span>' + (counting ? 'znova o ' + hm(new Date(t.until).toISOString()) : t.until ? 'už sa smie podať znova' : 'od podania') + '</span></div>';
    }
    return (
      '<div class="zd-last">' +
      (med
        ? '<button type="button" class="zd-last-card med" data-quick="med"><span class="zd-last-icon"><span class="ms">medication</span></span><div>' +
          '<div class="zd-last-label">Posledný liek</div>' +
          '<div class="zd-last-value">' + esc(med.medicineName) + (med.dosage ? ' <small>' + esc(med.dosage) + '</small>' : '') + '</div><div class="zd-last-when">' + when(med) + '</div>' + next +
          '</div></button>'
        : '') +
      (temp
        ? '<button type="button" class="zd-last-card temp t-' + tempClass(temp.temperature) + '" data-quick="temp"><span class="zd-last-icon"><span class="ms">thermometer</span></span><div>' +
          '<div class="zd-last-label">Posledná teplota</div>' +
          '<div class="zd-last-value">' + fmt(temp.temperature) + ' °C</div><div class="zd-last-when">' + when(temp) + '</div>' +
          '</div></button>'
        : '') +
      '</div>'
    );
  }

  // „pred X min“ v prehľade navrchu sa obnovuje samo
  setInterval(() => {
    document.querySelectorAll('.zd-last [data-ago]').forEach((el) => (el.textContent = ago(el.dataset.ago)));
  }, 30000);

  function medsBox(meds) {
    const bySubstance = {};
    for (const r of meds) if (r.substanceId) bySubstance[r.substanceId] = r; // posledný
    const hints = ['ibuprofen', 'paracetamol']
      .filter((s) => bySubstance[s])
      .map((s) => {
        const last = Date.parse(bySubstance[s].recordedAt);
        const ok = last + SAME_MS;
        const name = s === 'ibuprofen' ? 'Ibuprofen' : 'Paracetamol';
        return ok <= Date.now()
          ? '<div><span class="ms">check_circle</span>' + name + ' sa už smie podať znova</div>'
          : '<div><span class="ms">timer</span>' + name + ' znova najskôr o ' + hm(new Date(ok).toISOString()) + ' (6 h od ' + hm(bySubstance[s].recordedAt) + ')</div>';
      });
    return (
      '<div class="section-title zd-sec"><span class="ms">medication</span>Lieky za posledné 3 dni</div><div class="members zd-meds">' +
      [...meds].reverse().slice(0, 8).map((r) => '<div><span class="ms">medication</span><b>' + esc(r.medicineName) + '</b>' + (r.dosage ? ' ' + esc(r.dosage) : '') +
        '<span class="muted">' + dm(r.recordedAt) + ' ' + hm(r.recordedAt) + ' · ' + esc(ago(r.recordedAt)) + '</span></div>').join('') +
      hints.join('') + '</div>'
    );
  }

  /** Štítok záznamu, ktorý ešte nie je na serveri. */
  function pendingTag(r) {
    if (!r.pending) return '';
    return r.failed
      ? '<div class="zd-pending failed"><span class="ms">warning</span>Neuložené: ' + esc(r.failed) + '</div>'
      : '<div class="zd-pending"><span class="ms">schedule</span>Čaká na odoslanie</div>';
  }

  function timeline(recs) {
    const groups = [];
    for (const r of [...recs].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))) {
      const key = r.recordedAt.slice(0, 16);
      const g = groups.find((x) => x.key === key);
      if (g) g.items.push(r);
      else groups.push({ key, at: r.recordedAt, items: [r] });
    }
    let lastDay = '';
    return (
      '<div class="zd-timeline">' +
      groups
        .map((g) => {
          const day = ymd(new Date(g.at));
          const dayHead = day !== lastDay ? '<div class="zd-day">' + esc(dayLabel(day)) + '</div>' : '';
          lastDay = day;
          return (
            dayHead +
            '<div class="zd-tl"><div class="zd-time">' + hm(g.at) + '</div><div class="zd-tl-items">' +
            g.items
              .map((r) =>
                '<div class="zd-rec ' + r.type + (r.type === 'temperature' ? ' t-' + tempClass(r.temperature) : '') + '"><span class="ms">' + recordIcon(r) + '</span>' +
                '<div><b>' + esc(recordTitle(r)) + '</b> ' + esc(recordDetail(r)) + pendingTag(r) + '</div>' +
                '<button type="button" class="icon-btn small" data-del="' + esc(r.id) + '" title="Vymazať"><span class="ms">delete</span></button></div>')
              .join('') +
            '</div></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  /** Graf teploty (SVG): pásma 36–37 zelená, 37–38 oranžová, nad 38 červená. */
  function chartSvg(temps, p) {
    const W = 640;
    const H = 230;
    const L = 40;
    const R = 10;
    const T = 10;
    const B = 26;
    const minY = 35.5;
    const maxY = 41.5;
    const x = (t) => L + ((t - p.from) / (p.to - p.from)) * (W - L - R);
    const y = (v) => T + ((maxY - Math.max(minY, Math.min(maxY, v))) / (maxY - minY)) * (H - T - B);
    const band = (a, b, cls) => '<rect class="' + cls + '" x="' + L + '" width="' + (W - L - R) + '" y="' + y(b) + '" height="' + (y(a) - y(b)) + '"/>';
    let grid = '';
    for (let v = 36; v <= 41; v++) grid += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="yl" x="' + (L - 6) + '" y="' + (y(v) + 4) + '">' + v + '°</text>';
    // popisky času: hodiny pri dni, inak dni
    const step = p.days === 1 ? 3 * 3600000 : Math.ceil(p.days / 8) * 86400000;
    let labels = '';
    for (let t = p.from; t < p.to; t += step) {
      const d = new Date(t);
      labels += '<text class="xl" x="' + x(t) + '" y="' + (H - 8) + '">' + (p.days === 1 ? pad(d.getHours()) + ':00' : d.getDate() + '.' + (d.getMonth() + 1) + '.') + '</text>';
    }
    const pts = [...temps].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).map((r) => [x(Date.parse(r.recordedAt)), y(r.temperature), r]);
    const line = pts.length > 1 ? '<polyline class="line" points="' + pts.map(([a, b]) => a.toFixed(1) + ',' + b.toFixed(1)).join(' ') + '"/>' : '';
    const dots = pts
      .map(([a, b, r]) => '<circle class="t-' + tempClass(r.temperature) + '" cx="' + a.toFixed(1) + '" cy="' + b.toFixed(1) + '" r="5"><title>' + dm(r.recordedAt) + ' ' + hm(r.recordedAt) + ' – ' + fmt(r.temperature) + ' °C</title></circle>')
      .join('');
    const max = Math.max(...temps.map((r) => r.temperature));
    return (
      '<div class="zd-chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Graf teploty">' +
      band(36, 37, 'b-ok') + band(37, 38, 'b-warn') + band(38, maxY, 'b-bad') + grid + labels + line + dots + '</svg>' +
      '<div class="zd-chart-note">Najvyššia: <b class="t-' + tempClass(max) + '">' + fmt(max) + ' °C</b> · meraní: ' + temps.length + '</div></div>'
    );
  }

  /** Pridať záznam: teplota, liek a fyzikálna metóda naraz (v jednom čase). */
  // ---- Rýchle pridanie záznamu (teplota / liek / zábal) ---------------------------------------------

  /** Čas záznamu: Teraz, −15 min, −30 min, −1 h alebo iný (dátum a čas). */
  function whenHtml() {
    return (
      '<div class="field"><label>Kedy</label><div class="chips wrap zd-when">' +
      [['0', 'Teraz'], ['-15', '−15 m'], ['-30', '−30 m'], ['-60', '−1 h'], ['other', '<span class="ms" title="Iný čas">schedule</span>']]
        .map(([v, l], i) => '<button type="button" class="chip' + (i ? '' : ' active') + '" data-when="' + v + '">' + l + '</button>')
        .join('') +
      '</div><input type="datetime-local" name="at" class="hidden" style="margin-top:8px" max="' + localInput(new Date(Date.now() + 3600000).toISOString()) + '"></div>'
    );
  }

  function bindWhen(root, f) {
    let shift = 0;
    root.querySelectorAll('[data-when]').forEach((b) => {
      b.onclick = () => {
        root.querySelectorAll('[data-when]').forEach((x) => x.classList.toggle('active', x === b));
        const other = b.dataset.when === 'other';
        f.at.classList.toggle('hidden', !other);
        if (other) {
          if (!f.at.value) f.at.value = localInput();
          f.at.focus();
        } else shift = Number(b.dataset.when);
      };
    });
    return () => (f.at.classList.contains('hidden') ? new Date(Date.now() + shift * 60000) : new Date(f.at.value || Date.now())).toISOString();
  }

  /** Posledný záznam člena daného druhu (voliteľne len za posledné 2 dni). */
  function lastOf(m, test, recent) {
    return recordsOf(m.id)
      .filter((r) => test(r) && (!recent || Date.now() - Date.parse(r.recordedAt) < RECENT_MS))
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
  }

  async function saveQuick(m, data, button, message) {
    button.disabled = true;
    try {
      const how = await addRecord(m, data);
      closeModal(true);
      render();
      if (data.medicine && !data.medicine.courseId) timerNotification(m.id, true);
      toast(how === 'queued' ? QUEUED_MSG : message);
    } catch (err) {
      button.disabled = false;
      showError(err);
    }
  }

  /**
   * Pridať záznam: teplota hore, liek pod ňou, zábal na požiadanie. Uloží sa len to, čo človek
   * naozaj zadal – teplota, keď ju zmenil (−/+, čip, prepísanie), liek, keď ho vybral; dávka je
   * nepovinná. Všetko naraz s jedným časom.
   */
  function recordForm(m, presetName, presetDose) {
    const subs = DATA.substances;
    const lastTemp = lastOf(m, (r) => r.type === 'temperature', true);
    // naposledy podané lieky mimo základných látok (napr. Nurofen pre deti z databázy liekov)
    const isBase = (n) => subs.some((x) => x.name === n);
    const used = [...new Set(recordsOf(m.id).filter((r) => r.type === 'medicine' && !isBase(r.medicineName)).map((r) => r.medicineName))].slice(-4);
    const options = [...subs.map((x) => [x.id, x.name]), ...used.map((n) => ['name:' + n, n]), ['other', 'Iný liek']];
    let tempOn = false; // teplota sa uloží, len keď ju človek zmení
    let choice = null; // vybraný liek
    let doseOn = false;
    let rest = null; // fyzikálna metóda
    let hours = 1;
    openModal(
      '<h2>Pridať záznam – ' + esc(m.name) + '</h2><form id="f">' +
        // teplota
        '<div class="zd-part" id="partTemp"><div class="zd-part-head"><span class="ms">thermometer</span>Teplota' +
        '<button type="button" class="icon-btn small hidden" id="tempOff" title="Bez teploty"><span class="ms">close</span></button></div>' +
        '<div class="zd-big"><button type="button" class="zd-step" data-step="-0.1" title="Menej"><span class="ms">remove</span></button>' +
        '<label class="zd-big-val"><input name="temp" inputmode="decimal" autocomplete="off"><span>°C</span></label>' +
        '<button type="button" class="zd-step" data-step="0.1" title="Viac"><span class="ms">add</span></button></div>' +
        '<div class="chips wrap zd-quick-vals">' + ['36,6', '37,5', '38', '38,5', '39'].map((v) => '<button type="button" class="chip" data-temp="' + v + '">' + v + '</button>').join('') + '</div></div>' +
        // liek
        '<div class="zd-part" id="partMed"><div class="zd-part-head"><span class="ms">medication</span>Liek</div>' +
        '<div class="chips wrap zd-meds-pick">' + options.map(([id, name]) => '<button type="button" class="chip" data-med="' + esc(id) + '">' + esc(name) + '</button>').join('') + '</div>' +
        '<div class="field zd-med-search"><span class="ms">search</span><input type="search" name="medSearch" placeholder="Hľadať v databáze liekov ŠÚKL…" autocomplete="off"></div>' +
        '<div class="zd-med-found" id="medFound"></div>' +
        '<input name="medName" class="hidden" placeholder="Názov lieku" maxlength="80" style="margin:-4px 0 12px">' +
        '<div id="medHint"></div>' +
        '<button type="button" class="btn text small hidden" id="doseOn" style="padding-left:0"><span class="ms">add</span>Dávka (nepovinné)</button>' +
        '<div class="field zd-qdose hidden" id="dose"><div class="row"><input name="amount" inputmode="decimal" placeholder="napr. 5" autocomplete="off">' +
        '<select name="unit">' + UNITS.map(([u, label]) => '<option value="' + u + '">' + label + '</option>').join('') + '</select></div></div></div>' +
        // zábal (nepovinné)
        '<div class="zd-part" id="partRest"><button type="button" class="btn text small" id="restOn" style="padding-left:0"><span class="ms">add</span>Zábal / fyzikálna metóda</button>' +
        '<div id="restBox" class="hidden"><div class="zd-part-head"><span class="ms">water_drop</span>Fyzikálna metóda</div>' +
        '<div class="hint zd-warn"><span class="ms">warning</span>Len ak má dieťa teplé končatiny.</div>' +
        '<div class="chips wrap" style="margin:8px 0">' + Object.entries(REST_METHODS).map(([k, v]) => '<button type="button" class="chip" data-rest="' + esc(k) + '">' + esc(v) + '</button>').join('') + '</div>' +
        '<div class="chips" style="margin-bottom:8px">' + [[0.5, '½ h'], [1, '1 h'], [2, '2 h']].map(([h, l]) => '<button type="button" class="chip' + (h === hours ? ' active' : '') + '" data-hours="' + h + '">' + l + '</button>').join('') + '</div></div></div>' +
        whenHtml() +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn" id="save"></button></div></form>',
      (root) => {
        const f = root.querySelector('#f');
        const at = bindWhen(root, f);
        const tempValue = () => Number(String(f.temp.value).replace(',', '.'));
        const nameOf = () =>
          !choice ? '' : choice === 'other' ? f.medName.value.trim() : choice.startsWith('name:') ? choice.slice(5) : subs.find((x) => x.id === choice).name;
        const test = (c) => (r) => r.type === 'medicine' && (c.startsWith('name:') ? r.medicineName === c.slice(5) : r.substanceId === c);
        // látka pre pripomienky (základný liek alebo prípravok z databázy, napr. Nurofen → ibuprofen)
        const sidOf = (c, name) => {
          if (!c) return '';
          if (subs.some((x) => x.id === c)) return c;
          const prev = recordsOf(m.id).filter((r) => r.type === 'medicine' && r.medicineName === name && r.substanceId).pop();
          return drugSubstanceId(drugByName(name)) || (prev ? prev.substanceId : '');
        };

        const show = () => {
          const t = tempValue();
          const tOk = t >= 30 && t <= 45;
          root.querySelector('.zd-big').className = 'zd-big' + (tempOn ? (tOk ? ' t-' + tempClass(t) : '') : ' idle');
          root.querySelector('#tempOff').classList.toggle('hidden', !tempOn);
          root.querySelector('#doseOn').classList.toggle('hidden', !choice || doseOn);
          root.querySelector('#dose').classList.toggle('hidden', !choice || !doseOn);
          const parts = [];
          if (tempOn && tOk) parts.push(fmt(t) + ' °C');
          if (nameOf()) parts.push(esc(nameOf()) + (doseOn && f.amount.value.trim() ? ' ' + esc(f.amount.value.trim()) + ' ' + esc(f.unit.value) : ''));
          if (rest) parts.push(esc(REST_METHODS[rest].toLowerCase()));
          const save = root.querySelector('#save');
          save.disabled = !parts.length;
          save.innerHTML = '<span class="ms">check</span>' + (parts.length ? 'Uložiť ' + parts.join(' + ') : 'Zmeň teplotu alebo vyber liek');
        };
        const setTemp = (t, touched) => {
          f.temp.value = fmt(Math.round(Math.min(45, Math.max(30, t)) * 10) / 10);
          if (touched) tempOn = true;
          show();
        };
        const pick = (id) => {
          choice = choice === id ? null : id; // druhé ťuknutie liek zruší
          root.querySelectorAll('[data-med]').forEach((x) => x.classList.toggle('active', x.dataset.med === choice));
          f.medName.classList.toggle('hidden', choice !== 'other');
          if (choice === 'other') f.medName.focus();
          // dávka (ak ju človek otvorí) ako naposledy pri tomto lieku
          const prev = choice && choice !== 'other' ? lastOf(m, test(choice)) : null;
          const d = prev && /^([\d.,]+)\s*(.*)$/.exec(prev.dosage || '');
          f.amount.value = d ? d[1].replace('.', ',') : '';
          if (d && UNITS.some(([u]) => u === d[2])) f.unit.value = d[2];
          // ibuprofen / paracetamol: kedy naposledy a či sa už smie
          let hint = '';
          const sid = sidOf(choice, nameOf());
          if (sid === 'ibuprofen' || sid === 'paracetamol') {
            const p = lastOf(m, test(sid));
            const ok = p ? Date.parse(p.recordedAt) + SAME_MS : 0;
            const when = p ? esc(dayLabel(ymd(new Date(p.recordedAt)))).toLowerCase() + ' o ' + hm(p.recordedAt) : '';
            if (p && ok > Date.now()) {
              hint = '<div class="zd-med-hint warn"><span class="ms">warning</span>Naposledy ' + when + ' – znova najskôr o ' + hm(new Date(ok).toISOString()) + '</div>';
            } else if (p && Date.now() - Date.parse(p.recordedAt) < RECENT_MS) {
              hint = '<div class="zd-med-hint ok"><span class="ms">check_circle</span>Naposledy ' + when + ' – už sa smie</div>';
            }
          }
          root.querySelector('#medHint').innerHTML = hint;
          show();
        };

        setTemp(lastTemp ? lastTemp.temperature : 37, false);
        f.temp.oninput = () => ((tempOn = true), show());
        f.medName.oninput = show;
        f.amount.oninput = show;
        f.unit.onchange = show;
        root.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => setTemp(tempValue() + Number(b.dataset.step), true)));
        root.querySelectorAll('[data-temp]').forEach((b) => (b.onclick = () => setTemp(Number(b.dataset.temp.replace(',', '.')), true)));
        root.querySelector('#tempOff').onclick = () => {
          tempOn = false;
          setTemp(lastTemp ? lastTemp.temperature : 37, false);
        };
        root.querySelectorAll('[data-med]').forEach((b) => (b.onclick = () => pick(b.dataset.med)));
        // liek z databázy: pridá sa ako čip (pred „Iný liek“) a vyberie sa
        const pickName = (name) => {
          const base = subs.find((x) => x.name === name);
          if (base) {
            if (choice !== base.id) pick(base.id);
            return;
          }
          const id = 'name:' + name;
          if (![...root.querySelectorAll('[data-med]')].some((x) => x.dataset.med === id)) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'chip';
            b.dataset.med = id;
            b.textContent = name;
            b.onclick = () => pick(id);
            root.querySelector('[data-med="other"]').before(b);
          }
          if (choice !== id) pick(id);
        };
        const found = root.querySelector('#medFound');
        let hits = [];
        loadDrugs().catch(() => {}); // vopred, kým človek píše
        f.medSearch.oninput = () => {
          const q = f.medSearch.value.trim();
          if (!DRUGS && q.length >= 2) {
            found.innerHTML = '<div class="muted">Načítavam databázu liekov…</div>';
            return loadDrugs().then(() => f.medSearch.oninput(), (err) => (found.innerHTML = '<div class="muted">' + esc(err.message) + '</div>'));
          }
          hits = q.length < 2 ? [] : searchDrugs(q).slice(0, 8);
          found.innerHTML = q.length < 2 ? '' : hits.length
            ? hits.map((d, i) => '<button type="button" data-hit="' + i + '"><b>' + esc(d.name) + '</b><span>' + esc(d.subs || drugForms(d)[0] || '') + '</span></button>').join('')
            : '<div class="muted">Nenašlo sa – zvoľ „Iný liek“ a napíš názov.</div>';
          found.querySelectorAll('[data-hit]').forEach((b) => (b.onclick = () => choose(hits[Number(b.dataset.hit)])));
        };
        const choose = (d) => {
          if (!d) return;
          f.medSearch.value = '';
          found.innerHTML = '';
          hits = [];
          pickName(d.name);
        };
        f.medSearch.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            choose(hits[0]);
          }
        };
        root.querySelector('#doseOn').onclick = () => {
          doseOn = true;
          show();
          f.amount.focus();
        };
        root.querySelector('#restOn').onclick = () => {
          root.querySelector('#restOn').classList.add('hidden');
          root.querySelector('#restBox').classList.remove('hidden');
        };
        root.querySelectorAll('[data-rest]').forEach((b) => {
          b.onclick = () => {
            rest = rest === b.dataset.rest ? null : b.dataset.rest;
            root.querySelectorAll('[data-rest]').forEach((x) => x.classList.toggle('active', x.dataset.rest === rest));
            show();
          };
        });
        root.querySelectorAll('[data-hours]').forEach((b) => {
          b.onclick = () => {
            hours = Number(b.dataset.hours);
            root.querySelectorAll('[data-hours]').forEach((x) => x.classList.toggle('active', x === b));
          };
        });
        show();
        if (presetName) pickName(presetName);
        // dávka z kalkulačky (napr. 4 ml, ¾ čípku)
        if (presetDose && UNITS.some(([u]) => u === presetDose.unit)) {
          doseOn = true;
          f.amount.value = fmt(presetDose.amount, 2);
          f.unit.value = presetDose.unit;
          show();
        }
        root.querySelector('#cancel').onclick = closeModal;
        f.onsubmit = (e) => {
          e.preventDefault();
          const data = { recordedAt: at() };
          if (tempOn) data.temperature = f.temp.value.trim();
          let substanceId = '';
          if (choice) {
            const name = nameOf();
            if (!name) return toast('Zadaj názov lieku.', true);
            const amount = doseOn ? f.amount.value.trim().replace(',', '.') : '';
            substanceId = sidOf(choice, name);
            data.medicine = { name, substanceId, dosage: amount ? amount + ' ' + f.unit.value : '' };
          }
          if (rest) data.rest = { method: rest, durationHours: hours };
          if (!data.temperature && !data.medicine && !data.rest) return toast('Zmeň teplotu alebo vyber liek.', true);
          saveQuick(m, data, root.querySelector('#save'),
            'Uložené' + (['ibuprofen', 'paracetamol'].includes(substanceId) ? ' – o 6 h príde pripomienka (pri teplote nad 39 °C už o 4 h)' : ''));
        };
      },
      { focus: false }
    );
  }

  // ---- Kalendár (rodiny alebo člena) ------------------------------------------------------------------

  function renderCalendar(m, head) {
    const now = new Date();
    if (!S.calMonth) S.calMonth = { y: now.getFullYear(), m: now.getMonth() };
    const { y, m: mon } = S.calMonth;
    const list = events()
      .filter((e) => !m || e.memberId === m.id)
      .sort((a, b) => a.eventAt.localeCompare(b.eventAt));
    const inMonth = list.filter((e) => {
      const d = new Date(e.eventAt);
      return d.getFullYear() === y && d.getMonth() === mon;
    });
    const sickDays = m ? new Set(recordsOf(m.id).filter((r) => r.type !== 'calendar_event').map((r) => ymd(new Date(r.recordedAt)))) : new Set();
    const eventDays = new Set(inMonth.map((e) => ymd(new Date(e.eventAt))));
    // Celý mesiac naraz ako v mobilnom Zdravkovi: týždeň od pondelka, pod číslom bodky udalostí
    // (farba podľa druhu) a červená bodka za záznam choroby.
    const daysInMonth = new Date(y, mon + 1, 0).getDate();
    const lead = (new Date(y, mon, 1).getDay() + 6) % 7;
    let days = ['po', 'ut', 'st', 'št', 'pi', 'so', 'ne'].map((w) => '<div class="zd-wd">' + w + '</div>').join('') + '<span></span>'.repeat(lead);
    for (let d = 1; d <= daysInMonth; d++) {
      const key = ymd(new Date(y, mon, d));
      const types = [...new Set(inMonth.filter((e) => ymd(new Date(e.eventAt)) === key).map((e) => e.eventType))];
      const dots =
        types.slice(0, 3).map((t) => '<i style="background:' + EVENT_TYPES[t].color + '"></i>').join('') + (sickDays.has(key) ? '<i class="sick"></i>' : '');
      days +=
        '<button type="button" class="zd-mday' + (key === today() ? ' today' : '') + (key === S.calDay ? ' selected' : '') + (types.length ? ' has-ev' : '') + '" data-day="' + key + '">' +
        '<span class="num">' + d + '</span><span class="zd-dots">' + dots + '</span></button>';
    }
    const shown = S.calDay ? inMonth.filter((e) => ymd(new Date(e.eventAt)) === S.calDay) : inMonth;
    const upcoming = list.filter((e) => Date.parse(e.eventAt) >= Date.now()).slice(0, 5);
    let lastDay = '';
    const cards = shown
      .map((e) => {
        const day = ymd(new Date(e.eventAt));
        const dh = day !== lastDay ? '<div class="zd-day">' + esc(dayLabel(day)) + '</div>' : '';
        lastDay = day;
        return dh + eventCard(e, !m);
      })
      .join('');
    $('view').innerHTML =
      (head || FG.householdPickerHtml()) +
      (!m && upcoming.length && !S.calDay
        ? '<div class="section-title zd-sec"><span class="ms">event</span>Najbližšie</div>' + upcoming.map((e) => eventCard(e, true)).join('')
        : '') +
      '<div class="calendar"><div class="cal-head"><span class="month">' + MONTHS[mon].replace(/^./, (c) => c.toUpperCase()) + ' ' + y + '</span>' +
      '<button type="button" class="icon-btn" id="prevM"><span class="ms">chevron_left</span></button><button type="button" class="icon-btn" id="nextM"><span class="ms">chevron_right</span></button></div>' +
      '<div class="zd-month" id="month">' + days + '</div></div>' +
      '<div class="zd-legend">' + Object.values(EVENT_TYPES).map((t) => '<span><i class="dot" style="background:' + t.color + '"></i>' + esc(t.name.toLowerCase()) + '</span>').join('') +
      (m ? '<span><i class="dot sick"></i>choroba</span>' : '') + '</div>' +
      (!m ? '<button type="button" class="btn tonal small zd-widget" id="calFeed"><span class="ms">event</span>Kalendár na plochu (Google Kalendár)</button>' : '') +
      (cards || '<div class="empty compact"><span class="ms">calendar_month</span><div>' + (S.calDay ? 'V tento deň nič.' : 'V tomto mesiaci žiadne udalosti.') + '</div></div>');
    FG.bindHouseholdPicker((id) => {
      S.hh = id;
      S.data = FG.readJson(snapKey());
      render();
      load(true).then(render).catch(showError);
    });
    const shift = (n) => {
      const d = new Date(y, mon + n, 1);
      S.calMonth = { y: d.getFullYear(), m: d.getMonth() };
      S.calDay = null;
      render();
    };
    if ($('calFeed')) $('calFeed').onclick = FG.showCalendarFeed;
    $('prevM').onclick = () => shift(-1);
    $('nextM').onclick = () => shift(1);
    $('view').querySelectorAll('[data-day]').forEach((b) => {
      b.onclick = () => {
        S.calDay = S.calDay === b.dataset.day ? null : b.dataset.day;
        if (m && S.calDay && sickDays.has(S.calDay) && !eventDays.has(S.calDay)) {
          S.day = S.calDay < today() ? S.calDay : null;
          S.range = 'day';
          S.calDay = null;
          return go({ ...S.view, tab: 'sick' }, true);
        }
        render();
      };
    });
    // potiahnutie prstom do strany = iný mesiac (ako v mobilnom)
    let touchX = null;
    $('month').addEventListener('touchstart', (e) => (touchX = e.touches[0].clientX), { passive: true });
    $('month').addEventListener('touchend', (e) => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) > 60) shift(dx < 0 ? 1 : -1);
    });
    $('view').querySelectorAll('[data-event]').forEach((el) => (el.onclick = () => eventDetail(S.data.records.find((r) => r.id === el.dataset.event))));
    fab('<button type="button" class="btn" id="addEvent"><span class="ms">add</span>Udalosť</button>', (el) => {
      el.querySelector('#addEvent').onclick = () => {
        if (m) return eventForm(m, null);
        if (!S.data.members.length) return toast('Najprv pridaj člena rodiny.', true);
        if (S.data.members.length === 1) return eventForm(S.data.members[0], null);
        pickMember((x) => eventForm(x, null));
      };
    });
  }

  function pickMember(then) {
    openModal(
      '<h2>Pre koho?</h2><div class="pick-list">' + S.data.members.map((x) => '<button type="button" class="btn tonal" data-m="' + esc(x.id) + '">' + esc(x.name) + '</button>').join('') +
        '</div><div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button></div>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        root.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => then(member(b.dataset.m))));
      },
      { focus: false }
    );
  }

  function eventCard(e, showMember) {
    const t = EVENT_TYPES[e.eventType];
    const past = Date.parse(e.eventAt) < Date.now();
    const who = member(e.memberId);
    return (
      '<div class="card zd-event' + (past ? ' past' : '') + '" data-event="' + esc(e.id) + '" style="--ev:' + t.color + '">' +
      '<div class="zd-ev-icon"><span class="ms">' + t.icon + '</span></div>' +
      '<div class="card-body"><div class="card-title">' + esc(e.subtype) + '</div>' +
      '<div class="card-sub">' + esc(t.name) + (showMember && who ? ' · ' + esc(who.name) : '') + ' · ' + esc(dm(e.eventAt)) + ' o ' + hm(e.eventAt) +
      (e.cost ? ' · ' + fmt(e.cost, 2) + ' €' : '') + (e.reminders.length ? ' · <span class="ms" style="font-size:14px;vertical-align:-2px">notifications_active</span>' : '') + '</div></div></div>'
    );
  }

  function icsDate(iso) {
    return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  }

  function eventDetail(e) {
    const t = EVENT_TYPES[e.eventType];
    const who = member(e.memberId);
    const end = new Date(Date.parse(e.eventAt) + 3600000).toISOString();
    const title = (who ? who.name + ' – ' : '') + t.name + ': ' + e.subtype;
    const details = [e.notes, e.cost ? 'Cena: ' + fmt(e.cost, 2) + ' €' : ''].filter(Boolean).join('\n');
    const doc = splitDoctorNotes(e.notes).doctor;
    const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
      '&dates=' + icsDate(e.eventAt) + '/' + icsDate(end) + '&details=' + encodeURIComponent(details) +
      (who && who.email ? '&add=' + encodeURIComponent(who.email) : '');
    openModal(
      '<h2>' + esc(e.subtype) + '</h2><div class="subtitle">' + esc(t.name) + (who ? ' · ' + esc(who.name) : '') + '</div>' +
        '<div class="members"><div><span class="ms">schedule</span>' + esc(dayLabel(ymd(new Date(e.eventAt)))) + ' o ' + hm(e.eventAt) + '</div>' +
        (e.reminders.length ? '<div><span class="ms">notifications_active</span>Pripomenúť: ' + e.reminders.map((r) => REMINDERS[r]).join(', ') + '</div>' : '') +
        (e.cost ? '<div><span class="ms">payments</span>' + fmt(e.cost, 2) + ' €</div>' : '') +
        (e.notes ? '<div><span class="ms">notes</span>' + esc(e.notes) + '</div>' : '') + '</div>' +
        '<div class="pick-list">' +
        (doc ? '<a class="btn tonal" href="' + esc(mapsUrl(doc.join(', '))) + '" target="_blank" rel="noopener"><span class="ms">location_on</span>Ukázať na mape</a>' : '') +
        '<a class="btn tonal" href="' + esc(gcal) + '" target="_blank" rel="noopener"><span class="ms">open_in_new</span>Pridať do Google Kalendára</a>' +
        '<button type="button" class="btn tonal" id="ics"><span class="ms">download</span>Stiahnuť do kalendára (.ics)</button></div>' +
        '<div class="actions"><button type="button" class="btn text danger-text" id="del" style="margin-right:auto"><span class="ms">delete</span>Vymazať</button>' +
        '<button type="button" class="btn text" id="cancel">Zavrieť</button><button type="button" class="btn" id="edit"><span class="ms">edit</span>Upraviť</button></div>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        root.querySelector('#edit').onclick = () => eventForm(who, e);
        root.querySelector('#ics').onclick = () => {
          const esc2 = (s) => String(s).replace(/[\\,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
          const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family Grid//Zdravko//SK', 'BEGIN:VEVENT', 'UID:' + e.id + '@family-grid',
            'DTSTAMP:' + icsDate(new Date().toISOString()), 'DTSTART:' + icsDate(e.eventAt), 'DTEND:' + icsDate(end), 'SUMMARY:' + esc2(title),
            ...(details ? ['DESCRIPTION:' + esc2(details)] : []), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
          a.download = 'zdravko-' + ymd(new Date(e.eventAt)) + '.ics';
          a.click();
        };
        root.querySelector('#del').onclick = async () => {
          if (!(await FG.confirmDialog('Vymazať udalosť?', esc(e.subtype) + ' – ' + dm(e.eventAt) + ' o ' + hm(e.eventAt), 'Vymazať', true))) return;
          act(() => api('zdravko/deleteRecord', e.id), 'Udalosť vymazaná');
        };
      },
      { focus: false }
    );
  }

  /** pre = predvyplnenie novej návštevy z karty Lekári: { doctor } (pracovisko z databázy lekárov). */
  function eventForm(m, e, pre) {
    let type = e ? e.eventType : 'doctor_visit';
    const day = S.calDay && S.calDay >= today() ? S.calDay : addDays(today(), 1);
    const at = e ? localInput(e.eventAt) : day + 'T09:00';
    // lekár / ambulancia: v poznámke ako blok navrchu, vo formulári ako vybraná položka a poznámka bez neho
    const split = splitDoctorNotes(e ? e.notes : '');
    let doctor = pre && pre.doctor ? [pre.doctor.name, doctorAddress(pre.doctor)] : split.doctor;
    const subtype0 = e ? e.subtype : pre && pre.doctor ? doctorSubtype(pre.doctor) : '';
    openModal(
      '<h2>' + (e ? 'Upraviť udalosť' : 'Nová udalosť') + ' – ' + esc(m.name) + '</h2><form id="f">' +
        '<div class="chips zd-types">' + Object.entries(EVENT_TYPES).map(([k, v]) => '<button type="button" class="chip' + (k === type ? ' active' : '') + '" data-type="' + k + '"><span class="ms">' + v.icon + '</span>' + v.name + '</button>').join('') + '</div>' +
        '<div class="field"><label>Podtyp (lekár, vyšetrenie, očkovanie)</label><input name="subtype" list="subtypes" required maxlength="120" autocomplete="off" placeholder="Začni písať, napr. pediater" value="' + esc(subtype0) + '"><datalist id="subtypes"></datalist></div>' +
        '<div class="field"><label>Lekár / ambulancia</label><div id="docPicked"></div>' +
        '<div class="zd-med-search" id="docSearch"><span class="ms">search</span><input type="search" name="docSearch" placeholder="Hľadať, napr. Trnava pediater, zubár Petržalka…" autocomplete="off"></div>' +
        '<div class="zd-med-found" id="docFound"></div></div>' +
        '<div class="field"><label>Dátum a čas</label><input type="datetime-local" name="at" required value="' + at + '"></div>' +
        '<div class="field"><label>Poznámky</label><textarea name="notes" rows="2" maxlength="1000" placeholder="napr. vziať kartičku poistenca">' + esc(split.rest) + '</textarea></div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn">Uložiť</button></div></form>',
      (root) => {
        const f = root.querySelector('#f');
        const fill = () => {
          root.querySelector('#subtypes').innerHTML = DATA.subtypes[type].map((n) => '<option value="' + esc(n) + '">').join('');
        };
        fill();
        root.querySelector('#cancel').onclick = closeModal;
        const picked = root.querySelector('#docPicked');
        const found = root.querySelector('#docFound');
        let hits = [];
        const showPicked = () => {
          picked.innerHTML = doctor
            ? '<div class="zd-doc-picked"><span class="ms">location_on</span><div><b>' + esc(doctor[0]) + '</b><span>' + esc(doctor[1]) + '</span></div>' +
              '<button type="button" class="icon-btn" id="docClear" title="Odobrať lekára"><span class="ms">close</span></button></div>'
            : '';
          root.querySelector('#docSearch').classList.toggle('hidden', Boolean(doctor));
          const clear = root.querySelector('#docClear');
          if (clear) clear.onclick = () => ((doctor = null), showPicked(), f.docSearch.focus());
        };
        showPicked();
        const choose = (d) => {
          if (!d) return;
          doctor = [d.name, doctorAddress(d)];
          // podtyp podľa odbornosti, len pri návšteve lekára a keď ešte nie je vyplnený
          if (type === 'doctor_visit' && !f.subtype.value.trim()) f.subtype.value = doctorSubtype(d);
          f.docSearch.value = '';
          found.innerHTML = '';
          hits = [];
          showPicked();
        };
        f.docSearch.oninput = () => {
          const q = f.docSearch.value.trim();
          if (!DOCTORS && q.length >= 2) {
            found.innerHTML = '<div class="muted">Načítavam databázu lekárov…</div>';
            return loadDoctors().then(() => f.docSearch.oninput(), (err) => (found.innerHTML = '<div class="muted">' + esc(err.message) + '</div>'));
          }
          hits = q.length < 2 ? [] : searchDoctors(q, '').filter((d) => !d.cats.includes('pharm')).slice(0, 8);
          found.innerHTML = q.length < 2 ? '' : hits.length
            ? hits.map((d, i) => '<button type="button" data-dhit="' + i + '"><b>' + esc(d.name) + '</b><span>' + esc(d.spec + ' · ' + doctorAddress(d)) + '</span></button>').join('')
            : '<div class="muted">Nenašlo sa – skús obec a odbornosť (napr. „Nitra kardiológ“), alebo lekára napíš do poznámky.</div>';
          found.querySelectorAll('[data-dhit]').forEach((b) => (b.onclick = () => choose(hits[Number(b.dataset.dhit)])));
        };
        f.docSearch.onkeydown = (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            choose(hits[0]);
          }
        };
        root.querySelectorAll('[data-type]').forEach((b) => {
          b.onclick = () => {
            if (type !== b.dataset.type) f.subtype.value = '';
            type = b.dataset.type;
            root.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('active', x === b));
            fill();
          };
        });
        f.onsubmit = (ev) => {
          ev.preventDefault();
          act(
            () => api('zdravko/saveEvent', m.id, {
              id: e && e.id,
              eventType: type,
              subtype: f.subtype.value,
              eventAt: new Date(f.at.value).toISOString(),
              // bez výberu vo formulári: nová udalosť pripomenie deň vopred, úprava ponechá pôvodné
              reminders: e ? e.reminders : ['day_before'],
              cost: e && e.cost ? String(e.cost) : '',
              notes: doctor ? joinDoctorNotes(doctor, f.notes.value.trim()) : f.notes.value,
            }),
            e ? 'Udalosť uložená' : 'Udalosť pridaná'
          );
        };
      },
      { focus: e || pre ? false : '[name=subtype]' }
    );
  }

  // ---- Dávkovanie (ibuprofen, paracetamol) --------------------------------------------------------------

  const FEVER = window.ZDRAVKO_FEVER;

  /**
   * Kalkulačka liekov na teplotu – rovnaká logika ako bezpecnadavka.sk (fever.js): forma, váha, liek,
   * koncentrácia / sila → jedna dávka, frekvencia, max. počet dávok. Bez doplnkových textov a upozornení.
   */
  function renderDosage(m, head) {
    if (!S.dose || !S.dose.formulation) S.dose = { formulation: 'suspension', med: 'paracetamol' };
    const st = S.dose;
    const med = FEVER.MEDS[st.med];
    const strengths = med[FEVER.STRENGTHS[st.formulation]];
    if (!strengths.some(([v]) => v === st.strength)) st.strength = strengths[0][0];
    const weight = st.weight ?? m.weight ?? '';
    const chips = (list, active, attr) =>
      '<div class="chips wrap zd-seg">' + list.map(([k, v]) => '<button type="button" class="chip' + (String(k) === String(active) ? ' active' : '') + '" data-' + attr + '="' + k + '">' + esc(v) + '</button>').join('') + '</div>';
    const strengthLabel = { suspension: 'Koncentrácia lieku', suppository: 'Sila čípku', tablet: 'Sila tablety' }[st.formulation];
    $('view').innerHTML =
      head +
      '<div class="section-title zd-sec"><span class="ms">calculate</span>Lieky na teplotu</div>' +
      '<div class="field"><label>Forma</label>' + chips(Object.entries(FEVER.FORMS), st.formulation, 'formulation') + '</div>' +
      '<div class="field"><label>Hmotnosť dieťaťa (kg)</label><input id="w" inputmode="decimal" value="' + esc(weight === '' ? '' : fmt(weight, 2)) + '"></div>' +
      '<div class="field"><label>Typ lieku</label>' + chips(Object.entries(FEVER.MEDS).map(([k, v]) => [k, v.name]), st.med, 'med') + '</div>' +
      '<div class="field"><label>' + strengthLabel + '</label>' + chips(strengths, st.strength, 'strength') + '</div>' +
      '<div class="zd-dose hidden" id="doseBox"></div>';

    const update = () => {
      const w = parseFloat(String($('w').value).replace(',', '.'));
      st.weight = Number.isFinite(w) ? w : '';
      const box = $('doseBox');
      if (!w || w <= 0) {
        box.className = 'zd-dose hidden';
        return;
      }
      const r = FEVER.calculateDose({
        weightKg: w,
        medicine: st.med,
        formulation: st.formulation,
        concentrationMgPerMl: st.formulation === 'suspension' ? st.strength : undefined,
        suppositoryStrengthMg: st.formulation === 'suppository' ? st.strength : undefined,
        tabletStrengthMg: st.formulation === 'tablet' ? st.strength : undefined,
      });
      box.className = 'zd-dose';
      const d = FEVER.describe(r);
      box.innerHTML =
        '<div class="muted">Jedna dávka</div><b>' + esc(d.dose) + '</b>' +
        (d.detail ? '<div class="hint">' + esc(d.detail) + '</div>' : '') +
        '<div class="hint"><span class="ms">timer</span>' + esc(d.frequency) + '</div>' +
        '<div class="hint"><span class="ms">warning</span>' + esc(d.maxDoses) + '</div>' +
        '<button type="button" class="btn small" id="give"><span class="ms">add</span>Zapísať podanie</button>';
      $('give').onclick = () => recordForm(m, med.name === 'Ibuprofén' ? 'Ibuprofen' : med.name, d.record);
    };
    $('w').oninput = update;
    update();
    const on = (attr, fn) => $('view').querySelectorAll('[data-' + attr + ']').forEach((b) => (b.onclick = () => { fn(b.dataset[attr]); render(); }));
    on('formulation', (v) => { st.formulation = v; st.strength = null; });
    on('med', (v) => { st.med = v; st.strength = null; });
    on('strength', (v) => { st.strength = Number(v); });
    fab('');
  }

  // ---- Dávkovanie liekov (liečba podľa rozpisu) ---------------------------------------------------------

  // Dávka zapísaná najviac hodinu pred časom sa ráta k nej (ako na serveri – pripomienka potom nepríde).
  const EARLY_MS = 3600000;
  const DURATIONS = [3, 5, 7, 10, 14];

  const coursesOf = (memberId) => (S.data.courses || []).filter((c) => c.memberId === memberId);
  const courseActive = (c) => !c.stoppedAt && (!c.endDate || c.endDate >= today());
  const hmMs = (ms) => hm(new Date(ms).toISOString());
  const localMs = (day, time) => {
    const [h, mi] = time.split(':').map(Number);
    const d = parseYmd(day);
    d.setHours(h, mi, 0, 0);
    return d.getTime();
  };
  const daysDiff = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
  const courseTotalDays = (c) => (c.endDate ? daysDiff(c.startDate, c.endDate) + 1 : null);
  const shortTime = (t) => t.replace(/^0(\d)/, '$1');

  /** Dávky dávkovania v dňoch from…to (vrátane) ako časy v ms. */
  function courseSlots(c, from, to) {
    const out = [];
    for (let day = from < c.startDate ? c.startDate : from; day <= to; day = addDays(day, 1)) {
      if (c.endDate && day > c.endDate) break;
      for (const t of [...c.times].sort()) out.push(localMs(day, t));
    }
    return out;
  }

  /**
   * Stav dávok dnes: každá podaná dávka (záznam s courseId) patrí k dávke, do ktorej okna spadá
   * (od hodiny pred jej časom po hodinu pred ďalšou). Vráti { slots: [{ ms, given, state }], next, due }.
   */
  function courseState(c) {
    const now = Date.now();
    const day = today();
    const all = courseSlots(c, addDays(day, -1), addDays(day, 1));
    const gap = all.reduce((min, ms, i) => (i ? Math.min(min, ms - all[i - 1]) : min), 86400000);
    const early = Math.min(EARLY_MS, gap / 2);
    const given = S.data.records.filter((r) => r.courseId === c.id).map((r) => Date.parse(r.recordedAt));
    const created = Date.parse(c.createdAt || '') || 0; // dávky pred spustením dávkovania sa neukazujú
    const info = all.filter((ms) => ms >= created - early).map((ms, i, list) => {
      const end = (list[i + 1] ?? ms + gap) - early;
      const g = given.filter((t) => t >= ms - early && t < end).sort((a, b) => a - b)[0];
      let state = 'later';
      if (g) state = 'given';
      else if (now >= end) state = 'missed';
      else if (now >= ms) state = 'due';
      return { ms, end, given: g || null, state };
    });
    const stopped = !courseActive(c) || c.stoppedAt;
    const slots = info.filter((s) => ymd(new Date(s.ms)) === day);
    const due = stopped ? null : info.find((s) => s.state === 'due') || null;
    const next = stopped ? null : info.find((s) => s.state === 'later' && s.ms > now) || null;
    return { slots, due, next };
  }

  function untilText(ms) {
    const min = Math.max(0, Math.round((ms - Date.now()) / 60000));
    if (min < 60) return 'o ' + min + ' min';
    const h = Math.floor(min / 60);
    return 'o ' + h + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
  }
  const whenText = (ms) => dayLabel(ymd(new Date(ms))).toLowerCase() + ' o ' + hmMs(ms);

  /** Karta „Dávkovanie“: prebiehajúce lieky s rozpisom dávok na dnes, ďalšou dávkou a zápisom podania. */
  function renderCourses(m, head) {
    const list = coursesOf(m.id);
    const active = list.filter(courseActive);
    const activeDrugs = active.filter((c) => !isSupp(c));
    const activeSupps = active.filter(isSupp);
    const done = list.filter((c) => !courseActive(c)).sort((a, b) => (b.endDate || b.startDate).localeCompare(a.endDate || a.startDate));
    $('view').innerHTML =
      head +
      (activeDrugs.length
        ? activeDrugs.map((c) => courseCard(c)).join('')
        : '<div class="empty compact"><span class="ms">medication</span><div>Žiadne prebiehajúce dávkovanie lieku. Pridaj liek z databázy, nastav dávku a koľkokrát denne – ' +
          'Zdravko pripomenie každú dávku.</div></div>') +
      '<div class="zd-supp-title"><span class="ms">eco</span>Doplnky výživy' + (activeSupps.length ? ' <span>' + activeSupps.length + '</span>' : '') + '</div>' +
      (activeSupps.length
        ? activeSupps.map((c) => courseCard(c)).join('')
        : '<button type="button" class="zd-supp-empty" id="addSuppEmpty"><span class="ms">add</span><div><b>Pridať doplnok výživy</b>' +
          '<span>Vitamín D, probiotiká, horčík … – poradím, kedy a ako ho užiť, a pripomeniem ho len tebe.</span></div></button>') +
      (done.length
        ? '<details class="zd-course-done"><summary>Ukončené (' + done.length + ')</summary>' + done.map((c) => courseCard(c)).join('') + '</details>'
        : '') +
      reportHistory(m) +
      '<div class="grid-note">Pripomienka príde v čase každej dávky všetkým v rodine so zapnutými upozorneniami (ak už dávku niekto nezapísal); ' +
      'kým ju nikto nezapíše ako podanú, príde znova každú pol hodinu (najviac 6-krát, nie po ďalšej dávke). Pri dávkovaní nastavenom „len mne“ príde len tomu, kto ho nastavil. ' +
      'Doplnky výživy majú zelenú pripomienku 🌿 a pripomenú sa znova najviac 2-krát. Dávkovanie vždy podľa lekára, príbalového letáku alebo obalu.</div>';
    const addSupp = $('addSuppEmpty');
    if (addSupp) addSupp.onclick = () => supplementForm(m, null);
    $('view').querySelectorAll('[data-give-course]').forEach((b) => (b.onclick = () => giveDose(m, findCourse(b.dataset.giveCourse), b)));
    $('view').querySelectorAll('[data-course]').forEach((b) => (b.onclick = () => courseMenu(m, findCourse(b.dataset.course))));
    $('view').querySelectorAll('[data-report]').forEach((b) => (b.onclick = () => openReport(m, b.dataset.report)));
    fab(
      '<button type="button" class="btn tonal" id="scanReport" title="Správa od lekára – dávkovanie cez AI"><span class="ms">document_scanner</span>Správa</button>' +
        '<button type="button" class="btn supp" id="addSupp"><span class="ms">eco</span>Doplnok</button>' +
        '<button type="button" class="btn" id="addCourse"><span class="ms">add</span>Liek</button>',
      (el) => {
        el.querySelector('#addCourse').onclick = () => courseForm(m, null);
        el.querySelector('#addSupp').onclick = () => supplementForm(m, null);
        el.querySelector('#scanReport').onclick = () => reportStart(m);
      }
    );
  }

  const findCourse = (id) => (S.data.courses || []).find((c) => c.id === id);

  function courseCard(c) {
    const on = courseActive(c);
    const st = courseState(c);
    const total = courseTotalDays(c);
    const dayN = Math.min(daysDiff(c.startDate, today()) + 1, total || Infinity);
    const started = c.startDate <= today();
    const supp = isSupp(c);
    const sub = [
      supp ? [...new Set(c.times.map(dayPartOf))].join(' + ') : c.times.length + '× denne',
      supp && c.meal ? MEAL_TEXT[c.meal] : '',
      on ? (started ? (supp && !total ? 'od ' + dmy(c.startDate) : 'deň ' + dayN + (total ? ' z ' + total : '')) : 'od ' + dmy(c.startDate)) : total ? plural(total, 'deň', 'dni', 'dní') : '',
      c.notes,
    ].filter(Boolean);
    let status = '';
    if (!on) {
      status = '<div class="zd-course-next muted"><span class="ms">check_circle</span>' +
        (c.stoppedAt ? 'Ukončené ' + dmy(c.stoppedAt) : 'Skončilo ' + dmy(c.endDate)) + '</div>';
    } else if (st.due) {
      status = '<div class="zd-course-next due"><span class="ms">notifications_active</span>Teraz: dávka o ' + hmMs(st.due.ms) + '</div>';
    } else if (st.next) {
      status = '<div class="zd-course-next"><span class="ms">timer</span>Ďalšia dávka ' + esc(whenText(st.next.ms)) + ' <span class="muted">· ' + esc(untilText(st.next.ms)) + '</span></div>';
    } else {
      status = '<div class="zd-course-next ok"><span class="ms">check_circle</span>Dnes posledná dávka podaná – dávkovanie končí</div>';
    }
    const slots = on && started && st.slots.length
      ? '<div class="zd-slots">' +
        st.slots
          .map((s) => {
            const label = { given: 'podané ' + hmMs(s.given), due: 'teraz', missed: 'vynechané', later: '' }[s.state];
            return '<span class="zd-slot ' + s.state + '"><span class="ms">' + { given: 'check_circle', due: 'notifications_active', missed: 'warning', later: 'schedule' }[s.state] + '</span>' +
              '<b>' + hmMs(s.ms) + '</b>' + (label ? '<small>' + esc(label) + '</small>' : '') + '</span>';
          })
          .join('') +
        '</div>'
      : '';
    const progress = on && total && started
      ? '<div class="zd-progress"><i style="width:' + Math.round((dayN / total) * 100) + '%"></i></div>'
      : '';
    return (
      '<div class="card zd-course' + (supp ? ' supp' : '') + (on ? '' : ' done') + (st.due && on ? ' is-due' : '') + '">' +
      '<div class="zd-course-head"><div class="zd-drug-icon' + (supp ? ' supp' : '') + '"><span class="ms">' + (supp ? 'eco' : 'medication') + '</span></div>' +
      '<div class="card-body"><div class="card-title">' + esc(c.medicineName) + (c.dosage ? ' <span class="zd-course-dose">' + esc(c.dosage) + '</span>' : '') + '</div>' +
      '<div class="card-sub">' + esc(sub.join(' · ')) + '</div>' +
      '<div class="zd-course-times">' + c.times.map((t) => '<span>' + shortTime(t) + '</span>').join('') +
      (on && (supp || c.notifyTo) ? '<span class="zd-notify' + (c.notifyTo ? ' me' : '') + '"><span class="ms">' + (c.notifyTo ? 'person' : 'groups') + '</span>' + esc(notifyLabel(c)) + '</span>' : '') +
      '</div></div>' +
      '<button type="button" class="icon-btn" data-course=""' + esc(c.id) + '" title="Možnosti"><span class="ms">more_vert</span></button></div>' +
      progress + status + slots +
      (on && started
        ? '<button type="button" class="btn ' + (st.due ? '' : 'tonal ') + 'small zd-give" data-give-course="' + esc(c.id) + '"><span class="ms">check</span>' + (supp ? 'Zapísať užitie' : 'Zapísať podanú dávku') + '</button>'
        : '') +
      '</div>'
    );
  }

  async function giveDose(m, c, button) {
    if (!c) return;
    button.disabled = true;
    try {
      const how = await addRecord(m, {
        recordedAt: new Date().toISOString(),
        medicine: { name: c.medicineName, dosage: c.dosage, substanceId: c.substanceId, courseId: c.id },
      });
      render();
      const st = courseState(c);
      toast((how === 'queued' ? 'Dávka zapísaná v telefóne – odošle sa, keď bude internet' : isSupp(c) ? 'Užitie zapísané' : 'Dávka zapísaná') + (st.next ? ' – ďalšia ' + whenText(st.next.ms) : ''));
    } catch (err) {
      button.disabled = false;
      showError(err);
    }
  }

  function courseMenu(m, c) {
    if (!c) return;
    const on = courseActive(c);
    const doses = S.data.records.filter((r) => r.courseId === c.id).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    openModal(
      '<h2>' + (isSupp(c) ? '<span class="ms zd-supp-ico">eco</span>' : '') + esc(c.medicineName) + '</h2><div class="subtitle">' +
        esc([c.dosage, c.times.length + '× denne (' + c.times.map((t) => (isSupp(c) ? dayPartOf(t) + ' ' : '') + shortTime(t)).join(', ') + ')', isSupp(c) && c.meal ? MEAL_TEXT[c.meal] : ''].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="members">' +
        '<div><span class="ms">event</span>Od ' + dmy(c.startDate) + (c.endDate ? ' do ' + dmy(c.endDate) + ' (' + plural(courseTotalDays(c), 'deň', 'dni', 'dní') + ')' : ' – do odvolania') + '</div>' +
        (c.notes ? '<div><span class="ms">notes</span>' + esc(c.notes) + '</div>' : '') +
        '<div><span class="ms">' + (c.notifyTo ? 'person' : 'groups') + '</span>' + esc(notifyLabel(c).replace(/^u/, 'U')) + '</div>' +
        '<div><span class="ms">history</span>' + (isSupp(c) ? 'Užité' : 'Podaných dávok') + ': ' + doses.length + (doses[0] ? ' (naposledy ' + esc(dayLabel(ymd(new Date(doses[0].recordedAt))).toLowerCase()) + ' o ' + hm(doses[0].recordedAt) + ')' : '') + '</div>' +
        '</div>' +
        '<div class="pick-list">' +
        (on
          ? '<button type="button" class="btn tonal" id="edit"><span class="ms">edit</span>Upraviť (dávka, časy, počet dní' + (isSupp(c) ? ', komu pripomenúť' : '') + ')</button>' +
            '<button type="button" class="btn tonal" id="stop"><span class="ms">close</span>' + (isSupp(c) ? 'Ukončiť doplnok' : 'Ukončiť dávkovanie') + '</button>'
          : '<button type="button" class="btn tonal" id="again"><span class="ms">sync</span>Spustiť znova od dnes</button>') +
        '</div>' +
        '<div class="actions"><button type="button" class="btn text danger-text" id="del" style="margin-right:auto"><span class="ms">delete</span>Vymazať</button>' +
        '<button type="button" class="btn text" id="cancel">Zavrieť</button></div>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        const edit = root.querySelector('#edit');
        const form = isSupp(c) ? supplementForm : courseForm;
        if (edit) edit.onclick = () => form(m, c);
        const again = root.querySelector('#again');
        if (again) {
          again.onclick = () =>
            form(m, { ...c, id: null, startDate: today(), endDate: c.endDate ? addDays(today(), courseTotalDays(c) - 1) : '' });
        }
        const stop = root.querySelector('#stop');
        if (stop) {
          stop.onclick = async () => {
            if (!(await FG.confirmDialog('Ukončiť dávkovanie?', esc(c.medicineName) + ' – ďalšie pripomienky už neprídu.', 'Ukončiť', true))) return;
            act(() => api('zdravko/stopCourse', c.id), 'Dávkovanie ukončené');
          };
        }
        root.querySelector('#del').onclick = async () => {
          if (!(await FG.confirmDialog('Vymazať dávkovanie?', esc(c.medicineName) + ' – podané dávky ostanú v záznamoch choroby.', 'Vymazať', true))) return;
          act(() => api('zdravko/deleteCourse', c.id), 'Dávkovanie vymazané');
        };
      },
      { focus: false }
    );
  }

  /** Časy rovnomerne cez deň od prvej dávky (2× denne = každých 12 h, 3× = každých 8 h …). */
  function spreadTimes(first, count) {
    const [h, mi] = first.split(':').map(Number);
    const start = h * 60 + mi;
    const step = (24 * 60) / count;
    return Array.from({ length: count }, (_, i) => {
      const t = Math.round((start + i * step) / 5) * 5 % (24 * 60);
      return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
    });
  }

  /**
   * Nové / upravené dávkovanie: liek (rýchle čipy, databáza ŠÚKL alebo vlastný názov), dávka,
   * koľkokrát denne a časy (rovnomerne od prvej dávky, dajú sa upraviť), od kedy a koľko dní.
   */
  function courseForm(m, c, presetName) {
    const subs = DATA.substances;
    const editing = Boolean(c && c.id);
    const used = [...new Set([
      ...coursesOf(m.id).filter((x) => !isSupp(x)).map((x) => x.medicineName),
      ...recordsOf(m.id).filter((r) => r.type === 'medicine' && !(r.courseId && isSupp(findCourse(r.courseId)))).map((r) => r.medicineName),
    ])].filter((n) => !subs.some((x) => x.name === n)).slice(-5);
    const sel = {
      name: c ? c.medicineName : presetName || '',
      sid: c ? c.substanceId : '',
    };
    const nowH = new Date();
    const firstDefault = pad((nowH.getHours() + 1) % 24) + ':00';
    let times = c ? [...c.times] : [firstDefault];
    let count = times.length;
    const days = c ? courseTotalDays(c) : 7;
    const dose = c && /^([\d.,]+)\s*(.*)$/.exec(c.dosage || '');
    const durChips = [...DURATIONS.map((d) => [String(d), plural(d, 'deň', 'dni', 'dní')]), ['0', 'Do odvolania']];
    openModal(
      '<h2>' + (editing ? 'Upraviť dávkovanie' : 'Dávkovanie') + ' – ' + esc(m.name) + '</h2><form id="f">' +
        '<div class="zd-part" id="partMed"><div class="zd-part-head"><span class="ms">medication</span>Liek</div>' +
        '<div id="medSel"></div>' +
        '<div class="chips wrap zd-meds-pick" id="medChips">' + [...subs.map((x) => x.name), ...used].map((n) => '<button type="button" class="chip" data-mname="' + esc(n) + '">' + esc(n) + '</button>').join('') + '</div>' +
        '<div class="field zd-med-search"><span class="ms">search</span><input type="search" name="medSearch" placeholder="Hľadať v databáze liekov ŠÚKL…" autocomplete="off"></div>' +
        '<div class="zd-med-found" id="medFound"></div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">medication</span>Dávka</div>' +
        '<div class="field"><div class="row"><input name="amount" inputmode="decimal" placeholder="napr. 5" autocomplete="off" value="' + esc(dose ? dose[1].replace('.', ',') : '') + '">' +
        '<select name="unit">' + UNITS.map(([u, label]) => '<option value="' + u + '"' + (dose && dose[2] === u ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div></div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">schedule</span>Koľkokrát denne</div>' +
        '<div class="chips zd-seg" id="countChips">' + [1, 2, 3, 4, 5, 6].map((n) => '<button type="button" class="chip" data-count="' + n + '">' + n + '×</button>').join('') + '</div>' +
        '<div class="zd-times" id="times"></div>' +
        '<div class="hint" id="timesHint"></div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">event</span>Ako dlho</div>' +
        '<div class="row"><div class="field"><label>Od</label><input type="date" name="start" required value="' + esc(c ? c.startDate : today()) + '"></div>' +
        '<div class="field"><label>Počet dní</label><input name="days" inputmode="numeric" placeholder="do odvolania" value="' + esc(days ? String(days) : '') + '"></div></div>' +
        '<div class="chips wrap zd-seg" id="durChips">' + durChips.map(([v, l]) => '<button type="button" class="chip" data-days="' + v + '">' + l + '</button>').join('') + '</div></div>' +
        '<div class="field"><label>Poznámka (nepovinné)</label><input name="notes" maxlength="200" placeholder="napr. po jedle, zapiť vodou" value="' + esc(c ? c.notes : '') + '"></div>' +
        '<div class="field"><label>Upozornenie na dávku</label><div class="chips zd-seg" id="notify">' +
        '<button type="button" class="chip" data-notify="all"><span class="ms">groups</span>Celej rodine</button>' +
        '<button type="button" class="chip" data-notify="me"><span class="ms">person</span>Len mne</button></div></div>' +
        '<div class="zd-course-sum" id="sum"></div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn" id="save"><span class="ms">notifications_active</span>' +
        (editing ? 'Uložiť' : 'Spustiť dávkovanie') + '</button></div></form>',
      (root) => {
        const f = root.querySelector('#f');
        root.querySelector('#cancel').onclick = closeModal;

        // ---- liek
        const showMed = () => {
          const d = sel.name ? drugByName(sel.name) : null;
          root.querySelector('#medSel').innerHTML = sel.name
            ? '<div class="zd-med-picked"><span class="ms">check_circle</span><div><b>' + esc(sel.name) + '</b>' +
              (d ? '<span>' + esc([d.subs, drugForms(d).slice(0, 3).join(' · ')].filter(Boolean).join(' – ')) + '</span>' : '') + '</div>' +
              '<button type="button" class="icon-btn small" id="medClear" title="Iný liek"><span class="ms">close</span></button></div>'
            : '';
          root.querySelector('#medChips').classList.toggle('hidden', Boolean(sel.name));
          root.querySelector('.zd-med-search').classList.toggle('hidden', Boolean(sel.name));
          const clear = root.querySelector('#medClear');
          if (clear) clear.onclick = () => {
            sel.name = '';
            sel.sid = '';
            showMed();
            f.medSearch.focus();
          };
          summary();
        };
        const pickMed = (name, d) => {
          const base = subs.find((x) => x.name === name);
          sel.name = name;
          sel.sid = base ? base.id : drugSubstanceId(d || drugByName(name)) || (c && c.medicineName === name ? c.substanceId : '');
          if (!f.amount.value) {
            const prev = lastOf(m, (r) => r.type === 'medicine' && r.medicineName === name);
            const pd = prev && /^([\d.,]+)\s*(.*)$/.exec(prev.dosage || '');
            if (pd) {
              f.amount.value = pd[1].replace('.', ',');
              if (UNITS.some(([u]) => u === pd[2])) f.unit.value = pd[2];
            }
          }
          f.medSearch.value = '';
          found.innerHTML = '';
          showMed();
        };
        root.querySelectorAll('[data-mname]').forEach((b) => (b.onclick = () => pickMed(b.dataset.mname)));
        const found = root.querySelector('#medFound');
        let hits = [];
        loadDrugs().then(showMed, () => {});
        f.medSearch.oninput = () => {
          const q = f.medSearch.value.trim();
          if (!DRUGS && q.length >= 2) {
            found.innerHTML = '<div class="muted">Načítavam databázu liekov…</div>';
            return loadDrugs().then(() => f.medSearch.oninput(), (err) => (found.innerHTML = '<div class="muted">' + esc(err.message) + '</div>'));
          }
          hits = q.length < 2 ? [] : searchDrugs(q).slice(0, 8);
          found.innerHTML = q.length < 2 ? '' :
            hits.map((d, i) => '<button type="button" data-hit="' + i + '"><b>' + esc(d.name) + '</b><span>' + esc(d.subs || drugForms(d)[0] || '') + '</span></button>').join('') +
            '<button type="button" data-own="1"><b>„' + esc(q) + '“</b><span>Použiť vlastný názov lieku</span></button>';
          found.querySelectorAll('[data-hit]').forEach((b) => (b.onclick = () => pickMed(hits[Number(b.dataset.hit)].name, hits[Number(b.dataset.hit)])));
          const own = found.querySelector('[data-own]');
          if (own) own.onclick = () => pickMed(q.replace(/\s+/g, ' ').slice(0, 80));
        };
        f.medSearch.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (hits[0]) pickMed(hits[0].name, hits[0]);
          }
        };

        // ---- časy dávok
        const showTimes = () => {
          root.querySelectorAll('[data-count]').forEach((x) => x.classList.toggle('active', Number(x.dataset.count) === count));
          root.querySelector('#times').innerHTML = times
            .map((t, i) => '<label><span>' + (i + 1) + '. dávka</span><input type="time" data-time="' + i + '" value="' + t + '" required></label>')
            .join('');
          root.querySelector('#timesHint').textContent = count > 1 ? 'Rovnomerne cez deň od 1. dávky (každých ' + fmt(24 / count) + ' h) – časy môžeš upraviť.' : '';
          root.querySelectorAll('[data-time]').forEach((inp) => {
            inp.onchange = () => {
              const i = Number(inp.dataset.time);
              if (!inp.value) return;
              // zmena prvej dávky posunie ostatné, ďalšie sa upravia samostatne
              times = i === 0 && count > 1 ? spreadTimes(inp.value, count) : times.map((t, j) => (j === i ? inp.value : t));
              showTimes();
            };
          });
          summary();
        };
        root.querySelectorAll('[data-count]').forEach((b) => {
          b.onclick = () => {
            count = Number(b.dataset.count);
            times = spreadTimes(times[0] || firstDefault, count);
            showTimes();
          };
        });

        // ---- trvanie
        const showDays = () => {
          const v = f.days.value.trim();
          root.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('active', x.dataset.days === (v || '0')));
          summary();
        };
        root.querySelectorAll('[data-days]').forEach((b) => {
          b.onclick = () => {
            f.days.value = b.dataset.days === '0' ? '' : b.dataset.days;
            showDays();
          };
        });
        f.days.oninput = showDays;
        f.start.onchange = summary;

        // ---- zhrnutie: prvá a posledná dávka
        function summary() {
          const box = root.querySelector('#sum');
          if (!box) return;
          const start = f.start.value;
          const n = parseInt(f.days.value, 10);
          if (!start || !times.length) return (box.innerHTML = '');
          const fake = { startDate: start, endDate: n > 0 ? addDays(start, n - 1) : '', times };
          const now = Date.now();
          const upcoming = courseSlots(fake, start < today() ? today() : start, start < today() ? addDays(today(), 1) : addDays(start, 1)).find((ms) => ms > now);
          const last = fake.endDate ? localMs(fake.endDate, [...times].sort().pop()) : null;
          box.innerHTML =
            '<span class="ms">notifications_active</span><div>' +
            (upcoming ? 'Prvá pripomienka <b>' + esc(whenText(upcoming)) + '</b>' : 'Bez ďalšej dávky – skontroluj začiatok a počet dní') +
            (last ? '<br>Posledná dávka ' + esc(whenText(last)) + (n > 0 ? ' · spolu ' + plural(n * times.length, 'dávka', 'dávky', 'dávok') : '') : '<br>Do odvolania – ukončíš ho sám') +
            '</div>';
        }

        let notify = c && c.notifyTo ? 'me' : 'all';
        const showNotify = () => root.querySelectorAll('[data-notify]').forEach((x) => x.classList.toggle('active', x.dataset.notify === notify));
        root.querySelectorAll('[data-notify]').forEach((b) => {
          b.onclick = () => {
            notify = b.dataset.notify;
            showNotify();
          };
        });

        showMed();
        showTimes();
        showDays();
        showNotify();

        f.onsubmit = (e) => {
          e.preventDefault();
          if (!sel.name) return toast('Vyber liek.', true);
          const amount = f.amount.value.trim().replace(',', '.');
          const n = f.days.value.trim();
          if (n && !(Number(n) >= 1)) return toast('Počet dní zadaj ako číslo (alebo nechaj prázdne = do odvolania).', true);
          act(
            () => api('zdravko/saveCourse', m.id, {
              id: editing ? c.id : null,
              medicineName: sel.name,
              substanceId: sel.sid,
              dosage: amount ? amount + ' ' + f.unit.value : '',
              times,
              startDate: f.start.value,
              days: n ? Number(n) : null,
              notes: f.notes.value,
              kind: 'drug',
              notify,
            }),
            editing ? 'Dávkovanie uložené' : 'Dávkovanie spustené – pripomenieme každú dávku'
          ).then((res) => {
            if (!res || (S.view.name === 'member' && S.view.memberId === m.id && S.view.tab === 'meds')) return;
            go({ name: 'member', memberId: m.id, tab: 'meds' }, S.view.name === 'member');
          });
        };
      },
      { focus: false }
    );
  }

  // ---- Doplnky výživy (vitamíny, probiotiká …) ----------------------------------------------------------
  //
  // Dávkovanie ako pri liekoch, ale: časť dňa (ráno / na obed / večer / pred spaním), vzťah k jedlu
  // (nalačno, s jedlom …), odporúčanie z databázy doplnkov (supplements.js) a upozornenie predvolene len mne.

  const SUPPS = window.ZDRAVKO_SUPPS || { slots: [], meals: [], ingredients: {}, apart: [], products: [] };
  const MEAL_TEXT = { empty: 'nalačno', before: 'pred jedlom', with: 's jedlom', after: 'po jedle', any: 'nezáleží na jedle' };
  const SUPP_UNITS = [...UNITS.filter(([u]) => !['čípok', 'vdych', 'vstrek'].includes(u)), ['odmerka', 'odmerka'], ['kúsok', 'kúsok (gumík)']];
  const isSupp = (c) => c && c.kind === 'supplement';
  const slotName = (id) => (SUPPS.slots.find((s) => s[0] === id) || [id, id])[1];
  const minutes = (t) => {
    const [h, mi] = t.split(':').map(Number);
    return h * 60 + mi;
  };
  /** Časť dňa podľa času (ako na serveri v upozornení). */
  function dayPartOf(t) {
    const x = minutes(t);
    if (x >= 300 && x < 600) return 'ráno';
    if (x >= 600 && x < 690) return 'doobeda';
    if (x >= 690 && x < 840) return 'na obed';
    if (x >= 840 && x < 1050) return 'poobede';
    if (x >= 1050 && x < 1260) return 'večer';
    if (x >= 1260 && x < 1410) return 'pred spaním';
    return 'v noci';
  }
  /** Kto dostane pripomienku dávky. */
  function notifyLabel(c) {
    if (!c.notifyTo) return 'upozornenie celej rodine';
    if (c.notifyTo === FG.state.email) return 'upozornenie len mne';
    return 'upozornenie len pre ' + c.notifyTo.split('@')[0];
  }

  const suppKeyRe = {};
  /** Zložky doplnku podľa slov v názve (aj vlastnom), napr. „Magnézium B6“ → horčík, B-komplex. */
  function suppIngredients(name) {
    const n = ' ' + fold(name) + ' ';
    return Object.entries(SUPPS.ingredients)
      .filter(([id, x]) => {
        if (!suppKeyRe[id]) suppKeyRe[id] = new RegExp('(^|[^a-z0-9])(' + x.keys.map((k) => fold(k).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')');
        return suppKeyRe[id].test(n);
      })
      .map(([id]) => id);
  }
  /** Overený výrobok podľa názvu; vlastný názov („Devit kvapky“) sa porovná aj voľnejšie – nie však doplnok z obalov. */
  const suppProductByName = (name) => {
    const n = fold(name).trim();
    const exact = SUPPS.products.find((p) => fold(p.name) === n || p.aka.some((a) => fold(a) === n));
    if (exact || sdbByName(name)) return exact || null;
    return SUPPS.products.find((p) => n.startsWith(fold(p.name)) || p.aka.some((a) => a.length >= 5 && n.includes(fold(a)))) || null;
  };

  // Doplnky z obalov (MojaLekáreň.sk, scripts/mojalekaren_doplnky.py) – načítajú sa až pri hľadaní doplnku.
  let SDB = null;
  let sdbLoading = null;
  let sdbIndex = null;
  function loadSuppDb() {
    if (SDB) return Promise.resolve(SDB);
    if (!sdbLoading) {
      sdbLoading = new Promise((resolve, reject) => {
        const done = () => {
          if (!window.ZDRAVKO_SUPPS_DB) return reject(new Error('Databázu doplnkov sa nepodarilo načítať.'));
          SDB = window.ZDRAVKO_SUPPS_DB;
          resolve(SDB);
        };
        if (window.ZDRAVKO_SUPPS_DB) return done();
        const el = document.createElement('script');
        el.src = '/zdravko/supplements-db.js';
        el.onload = done;
        el.onerror = () => {
          sdbLoading = null;
          el.remove();
          reject(new Error('Databázu doplnkov sa nepodarilo načítať. Skontroluj pripojenie na internet.'));
        };
        document.head.appendChild(el);
      });
    }
    return sdbLoading;
  }
  const SLOT_CODES = { r: 'morning', o: 'noon', v: 'evening', s: 'bed' };
  /** Doplnky z obalov: { name, brand, group, form, dosage, perDose, warn, url, leaflet, forWho, slots, meal, perDay, amount, unit }. */
  function sdbList() {
    if (!SDB) return [];
    if (!sdbIndex) {
      sdbIndex = SDB.items.map(([name, brand, group, form, dosage, perDose, warn, slug, leaflet, forWho, slots, meal, perDay, amount, unit]) => ({
        name, brand, group: SDB.groups[group] || '', form, dosage, perDose, warn,
        url: SDB.base + slug + '/', leaflet: leaflet ? SDB.base + slug + '/pribalovy-letak/' : '', forWho,
        slots: [...slots].map((c) => SLOT_CODES[c]).filter(Boolean), meal, perDay, amount, unit,
        fname: fold(name), fall: fold(name + ' ' + brand + ' ' + (SDB.groups[group] || '')),
      }));
    }
    return sdbIndex;
  }
  const sdbByName = (name) => sdbList().find((d) => d.name === name) || null;

  /** Hľadanie doplnku: overené výrobky, doplnky z obalov (MojaLekáreň.sk), potom všeobecné zložky (Vitamín D3, Horčík …). */
  function searchSupps(q) {
    const words = fold(q).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const has = (text) => words.every((w) => text.includes(w));
    const products = SUPPS.products
      .filter((p) => has(fold([p.name, ...p.aka, ...p.ing.map((i) => SUPPS.ingredients[i].name)].join(' '))))
      .map((p) => ({ name: p.name, sub: [p.ing.map((i) => SUPPS.ingredients[i].name).join(', '), p.age].filter(Boolean).join(' · '), product: true }));
    const rank = (d) => (d.fname.startsWith(words[0]) ? 0 : d.fname.includes(words[0]) ? 1 : 2);
    const db = sdbList()
      .filter((d) => has(d.fall))
      .map((d, i) => [rank(d), i, d])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .slice(0, 12)
      .map(([, , d]) => ({ name: d.name, sub: [d.form, d.group].filter(Boolean).join(' · '), product: true }));
    const ings = Object.values(SUPPS.ingredients)
      .filter((x) => has(fold(x.name + ' ' + x.keys.join(' '))))
      .map((x) => ({ name: x.name, sub: 'Všeobecné odporúčanie', product: false }));
    return [...products, ...db, ...ings.slice(0, 3)].slice(0, 15);
  }

  /** Celé roky veku (pre „od 3 rokov“). */
  function ageYears(birth) {
    if (!birth) return null;
    const b = parseYmd(birth);
    const t = new Date();
    return t.getFullYear() - b.getFullYear() - (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate()) ? 1 : 0);
  }

  /**
   * Odporúčanie pre doplnok: z výrobku (dávka z obalu) alebo zo zložiek – kedy (časti dňa), ako (jedlo),
   * dávka (pri Imunoglukáne podľa váhy) a rady. null = doplnok nepoznáme.
   */
  function suppAdvice(name, m) {
    const product = suppProductByName(name);
    const db = sdbByName(name);
    const ingIds = [...new Set([...(product ? product.ing : []), ...suppIngredients(name)])];
    const generic = Object.values(SUPPS.ingredients).find((x) => x.name === name);
    if (generic && !ingIds.length) ingIds.push(Object.keys(SUPPS.ingredients).find((k) => SUPPS.ingredients[k] === generic));
    // z názvu nič – skús zložky v dávke z obalu (prvá rozpoznaná)
    if (db && !ingIds.length) ingIds.push(...suppIngredients(db.perDose).slice(0, 1));
    if (!product && !db && !ingIds.length) return null;
    const ings = ingIds.map((id) => SUPPS.ingredients[id]);
    const main = ings[0] || {};
    let slots = product ? product.slots : db && db.slots.length ? db.slots : main.slots || ['morning'];
    // koľkokrát denne podľa obalu (2× = ráno a večer, 3× = aj na obed …)
    const per = db && !product ? Math.min(db.perDay || 0, 4) : 0;
    if (per > slots.length) {
      const order = per === 2 ? ['morning', 'evening'] : per === 3 ? ['morning', 'noon', 'evening'] : ['morning', 'noon', 'evening', 'bed'];
      slots = [...new Set([...slots, ...order])].slice(0, per);
    }
    const meal = product ? product.meal : (db && db.meal) || main.meal || '';
    // odkiaľ je čas a jedlo: z obalu, alebo odhad podľa zložky
    const fromLabel = Boolean(product || (db && (db.slots.length || db.meal)));
    let amount = product ? product.amount || '' : db && db.amount && SUPP_UNITS.some(([u]) => u === db.unit) ? db.amount : '';
    if (product && product.perKg && m.weight) amount = String(Math.max(0.5, Math.round(m.weight * product.perKg * 2) / 2));
    const warn = [];
    const years = ageYears(m.birthDate);
    const minAge = product && /od (\d+) rok/.exec(product.age || '');
    if (minAge && years !== null && years < Number(minAge[1])) warn.push(esc(product.name) + ' je podľa obalu ' + esc(product.age) + ' – ' + esc(m.name) + ' má ' + years + ' r. Poraď sa s lekárom alebo lekárnikom.');
    if (product && product.perKg && !m.weight) warn.push('Dávka sa ráta podľa váhy – doplň váhu člena, vypočítam ju.');
    if (db && /dospel/i.test(db.forWho || '') && !/det/i.test(db.forWho || '') && years !== null && years < 18) {
      warn.push('Podľa obalu je ' + esc(db.name) + ' určený pre dospelých – pri deťoch sa poraď s lekárom alebo lekárnikom.');
    }
    return {
      product,
      db,
      fromLabel,
      ingIds,
      slots,
      meal,
      amount,
      unit: product ? product.unit : db && db.unit && SUPP_UNITS.some(([u]) => u === db.unit) ? db.unit : main.unit || 'tbl',
      perKgNote: product && product.perKg && m.weight ? fmt(m.weight) + ' kg × ' + fmt(product.perKg) + ' ml/kg' : '',
      tips: ings.map((x) => [x.name, x.tip]),
      warn,
    };
  }

  /** Upozornenia na doplnky, ktoré sa nemajú užívať naraz (železo s vápnikom …) a na antibiotiká pri probiotikách. */
  function suppConflicts(m, name, times, selfId) {
    const mine = suppIngredients(name);
    const prod = suppProductByName(name);
    if (prod) mine.push(...prod.ing);
    const out = [];
    const others = coursesOf(m.id).filter((x) => courseActive(x) && x.id !== selfId);
    for (const o of others) {
      if (!isSupp(o)) {
        const d = DRUGS ? drugByName(o.medicineName) : null;
        if (mine.includes('probiotic') && (!d || d.atc.startsWith('J01'))) {
          out.push(esc(m.name) + ' užíva aj <b>' + esc(o.medicineName) + '</b>' + (d ? ' (antibiotikum)' : '') + ' – ' +
            (d ? '' : 'ak je to antibiotikum, ') + 'probiotikum daj s odstupom 2 – 3 h, najlepšie v strede medzi jeho dávkami.');
        }
        if (mine.includes('fiber')) out.push('Vláknina môže znížiť vstrebávanie <b>' + esc(o.medicineName) + '</b> – odstup aspoň 2 h.');
        continue;
      }
      const theirs = [...suppIngredients(o.medicineName), ...((suppProductByName(o.medicineName) || {}).ing || [])];
      for (const [a, b, hours] of SUPPS.apart) {
        const clash = (x, y) => mine.includes(x) && (y === '*' ? true : theirs.includes(y));
        if (!(clash(a, b) || clash(b, a) || (b === '*' && theirs.includes(a)))) continue;
        const close = times.some((t) => o.times.some((u) => Math.abs(minutes(t) - minutes(u)) < hours * 60));
        if (!close) continue;
        out.push('<b>' + esc(o.medicineName) + '</b> (' + o.times.map(shortTime).join(', ') + ') a tento doplnok užívaj s odstupom aspoň ' + hours + ' h – ' +
          esc([a, b].filter((x) => x !== '*').map((x) => SUPPS.ingredients[x].name).join(' a ')) + ' sa navzájom horšie vstrebávajú.');
        break;
      }
    }
    return [...new Set(out)];
  }

  /** Časy doplnku → časti dňa (ráno …), čo najbližšie k predvoleným časom. */
  function timesToSlots(times) {
    const slotTimes = Object.fromEntries(SUPPS.slots.map(([id, , t]) => [id, t]));
    const chosen = [];
    for (const t of [...times].sort()) {
      const free = SUPPS.slots.filter(([id]) => !chosen.includes(id));
      if (!free.length) break;
      const best = free.reduce((a, b) => (Math.abs(minutes(b[2]) - minutes(t)) < Math.abs(minutes(a[2]) - minutes(t)) ? b : a));
      chosen.push(best[0]);
      slotTimes[best[0]] = t;
    }
    return { chosen, slotTimes };
  }

  /** Nový / upravený doplnok výživy: čo, koľko, kedy (časti dňa), ako (jedlo), ako dlho, komu upozornenie. */
  function supplementForm(m, c, presetName) {
    const editing = Boolean(c && c.id);
    const used = [...new Set((S.data.courses || []).filter(isSupp).map((x) => x.medicineName))].slice(-6);
    const quick = [
      ...SUPPS.products.slice(0, 4).map((p) => p.name),
      ...['vitd', 'omega3', 'magnesium', 'probiotic', 'iron', 'vitc', 'multi'].map((k) => SUPPS.ingredients[k].name),
    ];
    const sel = { name: c ? c.medicineName : presetName || '' };
    const init = c ? timesToSlots(c.times) : { chosen: [], slotTimes: Object.fromEntries(SUPPS.slots.map(([id, , t]) => [id, t])) };
    let chosen = init.chosen;
    const slotTimes = init.slotTimes;
    let meal = c ? c.meal || '' : '';
    let notify = c ? (c.notifyTo ? 'me' : 'all') : 'me';
    let touched = editing; // pri úprave odporúčanie nič neprepíše samo
    const dose = c && /^([\d.,]+)\s*(.*)$/.exec(c.dosage || '');
    const days = c ? courseTotalDays(c) : null;
    const durChips = [['30', '30 dní'], ['60', '2 mesiace'], ['90', '3 mesiace'], ['0', 'Do odvolania']];
    openModal(
      '<h2>' + (editing ? 'Upraviť doplnok' : 'Doplnok výživy') + ' – ' + esc(m.name) + '</h2><form id="f" class="zd-supp-form">' +
        '<div class="zd-part" id="partSupp"><div class="zd-part-head"><span class="ms">eco</span>Doplnok výživy</div>' +
        '<div id="medSel"></div>' +
        '<div class="chips wrap zd-meds-pick" id="medChips">' + [...new Set([...used, ...quick])].map((n) => '<button type="button" class="chip" data-mname="' + esc(n) + '">' + esc(n) + '</button>').join('') + '</div>' +
        '<div class="field zd-med-search"><span class="ms">search</span><input type="search" name="medSearch" placeholder="Hľadať doplnok (napr. DeVit, Probio-Fix, horčík)…" autocomplete="off"></div>' +
        '<div class="zd-med-found" id="medFound"></div></div>' +
        '<div id="advice"></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">eco</span>Dávka</div>' +
        '<div class="field"><div class="row"><input name="amount" inputmode="decimal" placeholder="napr. 1" autocomplete="off" value="' + esc(dose ? dose[1].replace('.', ',') : '') + '">' +
        '<select name="unit">' + SUPP_UNITS.map(([u, label]) => '<option value="' + u + '"' + (dose && dose[2] === u ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div></div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">schedule</span>Kedy</div>' +
        '<div class="zd-supp-slots" id="slots"></div>' +
        '<div class="zd-part-sub">Ako</div>' +
        '<div class="chips wrap zd-seg" id="meals">' + SUPPS.meals.map(([id, label, icon]) => '<button type="button" class="chip" data-meal="' + id + '"><span class="ms">' + icon + '</span>' + label + '</button>').join('') + '</div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">event</span>Ako dlho</div>' +
        '<div class="row"><div class="field"><label>Od</label><input type="date" name="start" required value="' + esc(c ? c.startDate : today()) + '"></div>' +
        '<div class="field"><label>Počet dní</label><input name="days" inputmode="numeric" placeholder="do odvolania" value="' + esc(days ? String(days) : '') + '"></div></div>' +
        '<div class="chips wrap zd-seg" id="durChips">' + durChips.map(([v, l]) => '<button type="button" class="chip" data-days="' + v + '">' + l + '</button>').join('') + '</div></div>' +
        '<div class="zd-part"><div class="zd-part-head"><span class="ms">notifications</span>Upozornenie na dávku</div>' +
        '<div class="chips zd-seg" id="notify"><button type="button" class="chip" data-notify="me"><span class="ms">person</span>Len mne</button>' +
        '<button type="button" class="chip" data-notify="all"><span class="ms">groups</span>Celej rodine</button></div>' +
        '<div class="hint" id="notifyHint"></div></div>' +
        '<div class="field"><label>Poznámka (nepovinné)</label><input name="notes" maxlength="200" placeholder="napr. zapiť pohárom vody" value="' + esc(c ? c.notes : '') + '"></div>' +
        '<div id="conflicts"></div>' +
        '<div class="zd-course-sum supp" id="sum"></div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn supp" id="save"><span class="ms">eco</span>' +
        (editing ? 'Uložiť' : 'Spustiť doplnok') + '</button></div></form>',
      (root) => {
        const f = root.querySelector('#f');
        root.querySelector('#cancel').onclick = closeModal;
        const times = () => chosen.map((id) => slotTimes[id]).sort();

        // ---- doplnok a odporúčanie
        let advice = null;
        const applyAdvice = (force) => {
          if (!advice || (touched && !force)) return;
          chosen = [...advice.slots];
          meal = advice.meal || '';
          if (advice.amount) f.amount.value = advice.amount.replace('.', ',');
          if (SUPP_UNITS.some(([u]) => u === advice.unit)) f.unit.value = advice.unit;
          showSlots();
          showMeal();
        };
        const showAdvice = () => {
          const box = root.querySelector('#advice');
          advice = sel.name ? suppAdvice(sel.name, m) : null;
          if (!sel.name) return (box.innerHTML = '');
          if (!advice) {
            box.innerHTML = '<div class="zd-supp-advice muted"><span class="ms">info</span><div>Tento doplnok v databáze nemáme – dávku a čas užitia nastav podľa obalu. ' +
              'Tip: ak je v názve zložka (napr. „horčík“, „vitamín D“), poradím podľa nej.</div></div>';
            return;
          }
          const p = advice.product;
          const db = advice.db;
          const when = advice.slots.map(slotName).join(' + ') + (advice.meal ? ' · ' + MEAL_TEXT[advice.meal] : '');
          box.innerHTML =
            '<div class="zd-supp-advice"><div class="zd-supp-advice-head"><span class="ms">tips_and_updates</span><b>Odporúčanie</b>' +
            '<button type="button" class="btn text small" id="useAdvice"><span class="ms">auto_fix_high</span>Použiť</button></div>' +
            '<div class="zd-supp-when"><span class="ms">schedule</span>' + esc(when) +
            (advice.amount ? ' · <b>' + esc(advice.amount.replace('.', ',') + ' ' + advice.unit) + '</b>' + (advice.perKgNote ? ' <span class="muted">(' + esc(advice.perKgNote) + ')</span>' : '') : '') + '</div>' +
            (p ? '<div class="zd-supp-label"><span class="ms">description</span><div><b>Z obalu' + (p.age ? ' · ' + esc(p.age) : '') + ':</b> ' + esc(p.dose) + '</div></div>' : '') +
            (!p && db
              ? '<div class="zd-supp-label"><span class="ms">description</span><div><b>Z obalu' + (db.forWho ? ' · pre ' + esc(db.forWho.toLowerCase()) : '') + ':</b> ' +
                esc(db.dosage || 'dávkovanie na obale neuvedené') + '</div></div>' +
                (db.perDose ? '<details class="zd-supp-more"><summary>Zloženie v dávke</summary><div>' + esc(db.perDose) + '</div></details>' : '') +
                (db.warn ? '<div class="zd-supp-tip"><b>Upozornenie z obalu:</b> ' + esc(db.warn) + '</div>' : '') +
                (advice.fromLabel ? '' : '<div class="zd-supp-tip muted">Čas a jedlo obal neuvádza – odporúčanie je podľa zložky.</div>')
              : '') +
            advice.tips.map(([n, t]) => '<div class="zd-supp-tip"><b>' + esc(n) + ':</b> ' + esc(t) + '</div>').join('') +
            advice.warn.map((w) => '<div class="hint warn"><span class="ms">warning</span>' + w + '</div>').join('') +
            (p && p.src ? '<a class="zd-supp-src" href="' + esc(p.src) + '" target="_blank" rel="noopener">Zdroj dávkovania <span class="ms">open_in_new</span></a>' : '') +
            (!p && db
              ? '<div class="zd-supp-links"><a class="zd-supp-src" href="' + esc(db.url) + '" target="_blank" rel="noopener">Obal na MojaLekáreň.sk <span class="ms">open_in_new</span></a>' +
                (db.leaflet ? '<a class="zd-supp-src" href="' + esc(db.leaflet) + '" target="_blank" rel="noopener">Príbalový leták <span class="ms">open_in_new</span></a>' : '') + '</div>'
              : '') +
            '<div class="zd-supp-foot">Pri doplnkoch vždy platí dávkovanie na obale; pri liekoch, tehotenstve a u malých detí sa poraď s lekárom alebo lekárnikom.</div></div>';
          box.querySelector('#useAdvice').onclick = () => {
            applyAdvice(true);
            toast('Odporúčanie použité – časy môžeš upraviť');
          };
        };
        const showMed = () => {
          const p = sel.name ? suppProductByName(sel.name) : null;
          const db = sel.name && !p ? sdbByName(sel.name) : null;
          root.querySelector('#medSel').innerHTML = sel.name
            ? '<div class="zd-med-picked supp"><span class="ms">check_circle</span><div><b>' + esc(sel.name) + '</b>' +
              (p ? '<span>' + esc(p.ing.map((i) => SUPPS.ingredients[i].name).join(', ')) + '</span>' : '') +
              (db ? '<span>' + esc([db.brand, db.form, db.group].filter(Boolean).join(' · ')) + '</span>' : '') + '</div>' +
              '<button type="button" class="icon-btn small" id="medClear" title="Iný doplnok"><span class="ms">close</span></button></div>'
            : '';
          root.querySelector('#medChips').classList.toggle('hidden', Boolean(sel.name));
          root.querySelector('.zd-med-search').classList.toggle('hidden', Boolean(sel.name));
          const clear = root.querySelector('#medClear');
          if (clear) clear.onclick = () => {
            sel.name = '';
            showMed();
            f.medSearch.focus();
          };
          showAdvice();
          summary();
        };
        const pickMed = (name) => {
          sel.name = name;
          f.medSearch.value = '';
          found.innerHTML = '';
          if (!editing) {
            touched = false;
            f.amount.value = '';
          }
          showMed();
          applyAdvice(false);
          if (!chosen.length) {
            chosen = ['morning'];
            showSlots();
          }
        };
        root.querySelectorAll('[data-mname]').forEach((b) => (b.onclick = () => pickMed(b.dataset.mname)));
        const found = root.querySelector('#medFound');
        let hits = [];
        f.medSearch.oninput = () => {
          const q = f.medSearch.value.trim();
          if (!SDB && q.length >= 2) {
            found.innerHTML = '<div class="muted">Načítavam databázu doplnkov…</div>';
            return loadSuppDb().then(() => f.medSearch.oninput(), () => {
              SDB = { groups: [], items: [], base: '' }; // bez databázy aspoň overené výrobky a zložky
              f.medSearch.oninput();
            });
          }
          hits = q.length < 2 ? [] : searchSupps(q);
          found.innerHTML = q.length < 2 ? '' :
            hits.map((d, i) => '<button type="button" data-hit="' + i + '"><b>' + esc(d.name) + '</b><span>' + esc(d.sub) + '</span></button>').join('') +
            '<button type="button" data-own="1"><b>„' + esc(q) + '“</b><span>Použiť vlastný názov doplnku</span></button>';
          found.querySelectorAll('[data-hit]').forEach((b) => (b.onclick = () => pickMed(hits[Number(b.dataset.hit)].name)));
          const own = found.querySelector('[data-own]');
          if (own) own.onclick = () => pickMed(q.replace(/\s+/g, ' ').slice(0, 80));
        };
        f.medSearch.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const q = f.medSearch.value.trim();
            if (hits[0]) pickMed(hits[0].name);
            else if (q) pickMed(q.replace(/\s+/g, ' ').slice(0, 80));
          }
        };

        // ---- kedy: časti dňa (viac naraz) s časom, ktorý sa dá upraviť
        function showSlots() {
          root.querySelector('#slots').innerHTML = SUPPS.slots
            .map(([id, label, , icon]) => {
              const on = chosen.includes(id);
              return '<div class="zd-supp-slot' + (on ? ' on' : '') + '"><button type="button" data-slot="' + id + '"><span class="ms">' + (on ? 'check_circle' : icon) + '</span>' + label + '</button>' +
                (on ? '<input type="time" data-slot-time="' + id + '" value="' + slotTimes[id] + '" required>' : '') + '</div>';
            })
            .join('');
          root.querySelectorAll('[data-slot]').forEach((b) => {
            b.onclick = () => {
              const id = b.dataset.slot;
              touched = true;
              chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
              showSlots();
            };
          });
          root.querySelectorAll('[data-slot-time]').forEach((inp) => {
            inp.onchange = () => {
              if (!inp.value) return;
              touched = true;
              slotTimes[inp.dataset.slotTime] = inp.value;
              summary();
            };
          });
          summary();
        }
        function showMeal() {
          root.querySelectorAll('[data-meal]').forEach((x) => x.classList.toggle('active', x.dataset.meal === meal));
        }
        root.querySelectorAll('[data-meal]').forEach((b) => {
          b.onclick = () => {
            touched = true;
            meal = meal === b.dataset.meal ? '' : b.dataset.meal;
            showMeal();
            summary();
          };
        });

        // ---- trvanie
        const showDays = () => {
          const v = f.days.value.trim();
          root.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('active', x.dataset.days === (v || '0')));
          summary();
        };
        root.querySelectorAll('[data-days]').forEach((b) => {
          b.onclick = () => {
            f.days.value = b.dataset.days === '0' ? '' : b.dataset.days;
            showDays();
          };
        });
        f.days.oninput = showDays;
        f.start.onchange = summary;

        // ---- komu upozornenie
        const showNotify = () => {
          root.querySelectorAll('[data-notify]').forEach((x) => x.classList.toggle('active', x.dataset.notify === notify));
          root.querySelector('#notifyHint').textContent = notify === 'me'
            ? 'Pripomienka 🌿 príde len na tvoje zariadenia (' + FG.state.email + '), ostatní v rodine ju nedostanú.'
            : 'Pripomienka 🌿 príde všetkým v rodine so zapnutými upozorneniami.';
        };
        root.querySelectorAll('[data-notify]').forEach((b) => {
          b.onclick = () => {
            notify = b.dataset.notify;
            showNotify();
          };
        });

        // ---- zhrnutie a upozornenia na kombinácie
        function summary() {
          const box = root.querySelector('#sum');
          if (!box) return;
          const t = times();
          const conflicts = sel.name && t.length ? suppConflicts(m, sel.name, t, editing ? c.id : null) : [];
          root.querySelector('#conflicts').innerHTML = conflicts.map((x) => '<div class="hint warn"><span class="ms">warning</span><div>' + x + '</div></div>').join('');
          const start = f.start.value;
          const n = parseInt(f.days.value, 10);
          if (!start || !t.length) return (box.innerHTML = t.length ? '' : '<span class="ms">schedule</span><div>Vyber, kedy počas dňa – ráno, na obed, večer alebo pred spaním.</div>');
          const fake = { startDate: start, endDate: n > 0 ? addDays(start, n - 1) : '', times: t };
          const now = Date.now();
          const upcoming = courseSlots(fake, start < today() ? today() : start, start < today() ? addDays(today(), 1) : addDays(start, 1)).find((ms) => ms > now);
          box.innerHTML =
            '<span class="ms">notifications_active</span><div>' +
            '<b>' + esc(t.map((x) => dayPartOf(x) + ' ' + shortTime(x)).join(', ')) + '</b>' + (meal ? ' · ' + esc(MEAL_TEXT[meal]) : '') + '<br>' +
            (upcoming ? 'Prvá pripomienka ' + esc(whenText(upcoming)) : 'Bez ďalšej dávky – skontroluj začiatok a počet dní') +
            (fake.endDate ? ' · posledná ' + esc(dmy(fake.endDate)) : ' · do odvolania') +
            '</div>';
        }

        showMed();
        showSlots();
        showMeal();
        showDays();
        showNotify();
        if (!editing && sel.name) applyAdvice(false);
        // doplnok z obalov (napr. pri úprave) – odporúčanie, keď sa databáza načíta
        loadSuppDb().then(() => {
          if (!sel.name || !sdbByName(sel.name)) return;
          showMed();
          if (!editing) applyAdvice(false);
        }, () => {});

        f.onsubmit = (e) => {
          e.preventDefault();
          if (!sel.name) return toast('Vyber doplnok.', true);
          if (!chosen.length) return toast('Vyber, kedy počas dňa (ráno, na obed, večer …).', true);
          const amount = f.amount.value.trim().replace(',', '.');
          const n = f.days.value.trim();
          if (n && !(Number(n) >= 1)) return toast('Počet dní zadaj ako číslo (alebo nechaj prázdne = do odvolania).', true);
          act(
            () => api('zdravko/saveCourse', m.id, {
              id: editing ? c.id : null,
              kind: 'supplement',
              medicineName: sel.name,
              dosage: amount ? amount + ' ' + f.unit.value : '',
              times: times(),
              meal,
              notify,
              startDate: f.start.value,
              days: n ? Number(n) : null,
              notes: f.notes.value,
            }),
            editing ? 'Doplnok uložený' : 'Doplnok spustený – pripomenieme ' + (notify === 'me' ? 'tebe' : 'celej rodine')
          ).then((res) => {
            if (!res || (S.view.name === 'member' && S.view.memberId === m.id && S.view.tab === 'meds')) return;
            go({ name: 'member', memberId: m.id, tab: 'meds' }, S.view.name === 'member');
          });
        };
      },
      { focus: false }
    );
  }

  // ---- Správa od lekára cez AI ---------------------------------------------------------------------------
  //
  // Fotka (alebo text) správy → server (zdravko/analyzeReport) ju prečíta a rozoberie → obrazovka na kontrolu:
  // diagnóza, nálezy, zhrnutie, lieky s dávkovaním (dajú sa upraviť), lieky na teplotu podľa váhy, skratky.
  // Vybrané lieky sa jedným ťuknutím spustia ako dávkovania a návšteva sa zapíše do kalendára.

  const REPORT_TIMES = {
    1: ['08:00'],
    2: ['08:00', '20:00'],
    3: ['08:00', '14:00', '20:00'],
    4: ['08:00', '12:00', '16:00', '20:00'],
    5: ['07:00', '11:00', '15:00', '19:00', '22:00'],
    6: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'],
  };
  const UNIT_LABEL = { tbl: 'tbl', ml: 'ml', kvp: 'kvapiek', kps: 'kps', g: 'g', 'čípok': 'čípok', vdych: 'vdych', vstrek: 'vstrek', vrecko: 'vrecko', odmerka: 'odmerka' };

  /** Fotka → JPEG data URL do ~900 kB (dlhšia strana najviac 1800 px – text musí ostať čitateľný). */
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        let side = 1800;
        let quality = 0.85;
        let out = '';
        for (let k = 0; k < 6; k++) {
          const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.naturalWidth * scale);
          cv.height = Math.round(img.naturalHeight * scale);
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          out = cv.toDataURL('image/jpeg', quality);
          if (out.length < 900000) break;
          side = Math.round(side * 0.8);
          quality = Math.max(0.6, quality - 0.05);
        }
        resolve(out);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Fotku sa nepodarilo otvoriť. Skús iný formát (JPG, PNG).'));
      };
      img.src = url;
    });
  }

  /** Úvod: odfotiť správu, vybrať fotku z galérie alebo vložiť text (napr. z eZdravia). */
  function reportStart(m) {
    openModal(
      '<h2>Správa od lekára – ' + esc(m.name) + '</h2>' +
        '<div class="subtitle">AI prečíta správu a pripraví dávkovanie liekov, vysvetlí diagnózu a skratky. Všetko pred uložením skontroluješ.</div>' +
        '<div class="pick-list">' +
        '<label class="btn"><span class="ms">photo_camera</span>Odfotiť správu<input type="file" accept="image/*" capture="environment" id="cam" hidden></label>' +
        '<label class="btn tonal"><span class="ms">image</span>Vybrať fotku z galérie<input type="file" accept="image/*" id="gal" hidden></label>' +
        '<button type="button" class="btn tonal" id="txt"><span class="ms">notes</span>Vložiť text správy</button>' +
        '</div>' +
        '<div class="hint">Tip: odfoť správu rovno, zblízka a pri dobrom svetle – nech je na fotke len text.</div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button></div>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        const pick = (inp) => {
          inp.onchange = async () => {
            const file = inp.files && inp.files[0];
            if (!file) return;
            try {
              const image = await shrinkImage(file);
              runReport(m, { image });
            } catch (err) {
              showError(err);
            }
          };
        };
        pick(root.querySelector('#cam'));
        pick(root.querySelector('#gal'));
        root.querySelector('#txt').onclick = () => reportTextForm(m, '', null);
      },
      { focus: false }
    );
  }

  function reportTextForm(m, text, reportId) {
    openModal(
      '<h2>Text správy</h2><form id="f">' +
        '<div class="field"><textarea name="text" rows="10" maxlength="6000" placeholder="Vlož alebo prepíš text správy od lekára…">' + esc(text) + '</textarea></div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn"><span class="ms">auto_awesome</span>Rozobrať</button></div></form>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        root.querySelector('#f').onsubmit = (e) => {
          e.preventDefault();
          const t = e.target.text.value.trim();
          if (t.length < 10) return toast('Vlož text správy.', true);
          runReport(m, reportId ? { text: t, reportId } : { text: t });
        };
      },
      { focus: 'textarea' }
    );
  }

  async function runReport(m, input) {
    openModal(
      '<div class="zd-ai-wait"><div class="zd-ai-bar"><div class="spinner"></div></div><b>' + (input.image ? 'Čítam správu…' : 'Rozoberám správu…') + '</b>' +
        '<div class="muted">AI ' + (input.image ? 'prepisuje text z fotky a ' : '') + 'pripravuje dávkovanie. Môže to trvať do pol minúty.</div></div>',
      null,
      { persistent: true, focus: false }
    );
    try {
      const res = await apiQuiet('zdravko/analyzeReport', m.id, input);
      closeModal(true);
      await loadDrugs().catch(() => {});
      S.report = reportState(m, res);
      load(true).catch(() => {}); // nová správa v histórii
      go({ name: 'member', memberId: m.id, tab: 'meds', report: 1 }, S.view.report);
    } catch (err) {
      closeModal(true);
      showError(err);
    }
  }

  /** Najpodobnejší liek z databázy ŠÚKL (názov + forma podľa jednotky a spôsobu podania). */
  function matchDrug(med) {
    const words = fold(med.name).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    const first = words.find((w) => w.length >= 4);
    if (!first || !DRUGS) return null;
    const hits = searchDrugs(first).filter((d) => d.fname.startsWith(first));
    if (!hits.length) return null;
    const route = fold(med.route + ' ' + med.form);
    const score = (d) => {
      const forms = fold(d.forms.map((f) => f.join(' ')).join(' '));
      let sc = 0;
      for (const w of words) if (w !== first && d.fall.includes(w)) sc += 2;
      if (med.unit === 'ml' && /sirup|suspenz|roztok/.test(forms)) sc += 1;
      if (med.unit === 'kvp' && /gto|kvapk|roztok/.test(forms)) sc += 1;
      if ((med.unit === 'vdych' || med.unit === 'vstrek' || /inhal/.test(route)) && /inhal/.test(forms)) sc += 2;
      if (/inhal/.test(route) && /roztok/.test(forms)) sc += 1;
      if (/sirup/.test(route) && /sirup/.test(forms)) sc += 1;
      if (med.unit === 'tbl' && /tablet/.test(forms)) sc += 1;
      if (med.unit === 'čípok' && /cip|supp/.test(forms)) sc += 1;
      if (/injek|infuz/.test(forms)) sc -= 3;
      return sc;
    };
    return hits.map((d, i) => [score(d), i, d]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0][2];
  }

  /** Výsledok zo servera → stav obrazovky (každý liek sa dá upraviť a vybrať na spustenie). */
  function reportState(m, res, fromHistory) {
    const t = today();
    const start = res.date && res.date > t ? res.date : t;
    const passed = res.date && res.date < t ? daysDiff(res.date, t) : 0;
    const meds = res.medicines.map((x) => {
      const d = matchDrug(x);
      const strength = x.strength || (d && d.forms[0] && d.forms[0][1]) || '';
      return {
        ...x,
        drug: d ? d.name : '',
        drugSubs: d ? d.subs : '',
        substanceId: d ? drugSubstanceId(d) : '',
        strength,
        courseName: d ? d.name : x.name,
        on: !fromHistory && x.perDay > 0,
        // dni od dátumu správy – ak je správa staršia, zostáva menej dní
        courseDays: x.days ? Math.max(1, x.days - passed) : null,
      };
    });
    return { memberId: m.id, res, meds, start, passed, saveEvent: !fromHistory, eventSaved: Boolean(fromHistory), fromHistory: Boolean(fromHistory), saved: false };
  }

  const unitText = (n, u) => fmt(n, 2) + ' ' + (u === 'kvp' ? (n === 1 ? 'kvapka' : n >= 2 && n <= 4 ? 'kvapky' : 'kvapiek') : UNIT_LABEL[u] || u);
  const mgText = (mg) => (mg < 1 ? fmt(mg * 1000, 0) + ' µg' : fmt(mg, 1) + ' mg');

  function reportMedCard(x, i) {
    const dur = x.courseDays ? plural(x.courseDays, 'deň', 'dni', 'dní') : x.until || 'do odvolania';
    const math = x.math
      ? '<div class="hint"><span class="ms">science</span>' + esc(mgText(x.math.doseMg) + ' v jednej dávke' + (x.math.dayMg ? ' · ' + mgText(x.math.dayMg) + ' za deň' : '') +
        (x.math.mgPerKgDay ? ' · ' + fmt(x.math.mgPerKgDay, 1) + ' mg/kg/deň' : '')) + '</div>'
      : '';
    return (
      '<div class="card zd-rmed' + (x.on ? '' : ' off') + '" data-rmed="' + i + '">' +
      '<label class="zd-rmed-head"><input type="checkbox" data-on="' + i + '"' + (x.on ? ' checked' : '') + '>' +
      '<div class="card-body"><div class="card-title">' + esc(x.drug || x.name) + '</div>' +
      '<div class="card-sub">' + esc([x.drugSubs, x.route].filter(Boolean).join(' · ')) + '</div></div></label>' +
      '<div class="zd-rmed-dose"><b>' + esc((x.amount ? unitText(x.amount, x.unit) : 'dávka neuvedená') + ' · ' + x.perDay + '× denne') + '</b>' +
      '<span>' + esc([x.when, dur].filter(Boolean).join(' · ')) + '</span></div>' +
      '<div class="zd-course-times">' + x.times.map((t) => '<span>' + shortTime(t) + '</span>').join('') + '</div>' +
      (x.text ? '<div class="zd-rmed-src"><span class="ms">format_quote</span>' + esc(x.text) + '</div>' : '') +
      (x.purpose ? '<div class="hint"><span class="ms">info</span>' + esc(x.purpose) + '</div>' : '') +
      math +
      (x.missing && x.missing.length && x.on ? '<div class="hint warn"><span class="ms">warning</span>V správe chýba ' + esc(x.missing.join(' a ')) + ' – doplň podľa lekára alebo príbalového letáku.</div>' : '') +
      (x.drug ? '<details class="zd-rmed-pil" data-pil="' + i + '"><summary>Na čo sa liek používa (príbalový leták)</summary><div class="muted">Načítavam…</div></details>' : '') +
      '<button type="button" class="btn text small" data-edit="' + i + '"><span class="ms">edit</span>Upraviť dávkovanie</button>' +
      '</div>'
    );
  }

  function feverCard(m) {
    const w = Number(m.weight) || Number(S.report.res.memberWeight) || 0;
    if (!w) {
      return '<div class="zd-dose none"><b>Lieky na teplotu</b><div class="hint">Zadaj váhu dieťaťa (ikona ceruzky navrchu pri mene) – vypočítam dávku paracetamolu a ibuprofénu.</div></div>';
    }
    const row = (medicine, conc, label) => {
      const r = FEVER.calculateDose({ weightKg: w, medicine, formulation: 'suspension', concentrationMgPerMl: conc });
      const d = FEVER.describe(r);
      return '<div class="zd-fever-row"><b>' + esc(label) + ': ' + esc(d.dose) + '</b><div class="hint">' + esc([d.detail, d.frequency, d.maxDoses].filter(Boolean).join(' · ')) + '</div></div>';
    };
    return (
      '<div class="zd-dose"><div class="muted">Lieky na teplotu pre ' + fmt(w, 2) + ' kg (sirup) – podľa bezpecnadavka.sk</div>' +
      row('paracetamol', 24, 'Paracetamol 24 mg/ml (Panadol, Paralen)') +
      row('ibuprofen', 20, 'Ibuprofén 20 mg/ml (Nurofen)') +
      '<div class="hint"><span class="ms">info</span>Ten istý liek najskôr o 6 h; pri teplote nad 39 °C môžeš o 4 h dať ten druhý (podľa pokynov MUDr. Moravčíkovej).</div>' +
      '<button type="button" class="btn small tonal" id="feverCalc"><span class="ms">calculate</span>Kalkulačka (čípky, tablety)</button></div>'
    );
  }

  function renderReport(m, head) {
    const R = S.report;
    const res = R.res;
    $('title').textContent = 'Správa od lekára';
    const sec = (icon, title) => '<div class="section-title zd-sec"><span class="ms">' + icon + '</span>' + title + '</div>';
    const ul = (items) => '<ul class="zd-rlist">' + items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const chosen = R.meds.filter((x) => x.on).length;
    $('view').innerHTML =
      head +
      '<div class="card zd-rhead"><div class="card-title">' + esc(m.name) + (res.date ? ' · ' + dmy(res.date) + (res.time ? ' ' + esc(res.time) : '') : '') + '</div>' +
      '<div class="card-sub">' + esc([res.doctor, res.place].filter(Boolean).join(' · ') || 'Lekárska správa') + '</div>' +
      (res.reason ? '<div class="zd-rreason">' + esc(res.reason) + '</div>' : '') + '</div>' +
      (res.partial ? '<div class="hint warn"><span class="ms">warning</span>AI správu nerozobrala celú – lieky a dávkovanie sú prečítané z textu, vysvetlenia chýbajú.</div>' : '') +
      (res.diagnoses.length
        ? sec('stethoscope', 'Diagnóza') +
          res.diagnoses.map((d) => '<div class="card zd-rdiag"><span class="zd-code">' + esc(d.code) + '</span><div>' + esc(d.name || 'Kód podľa MKN-10') + '</div></div>').join('')
        : '') +
      (res.summary ? sec('info', 'Čo to znamená') + '<div class="card zd-rtext">' + esc(res.summary) + '</div>' : '') +
      (res.findings.length ? sec('monitor_heart', 'Nálezy pri vyšetrení') + ul(res.findings) : '') +
      sec('medication', 'Lieky a dávkovanie') +
      (R.meds.length ? R.meds.map(reportMedCard).join('') : '<div class="empty compact"><span class="ms">medication</span><div>V správe sa nenašli lieky. Skontroluj prepis nižšie.</div></div>') +
      (R.passed ? '<div class="hint"><span class="ms">event</span>Správa je z ' + dmy(res.date) + ' – dávkovanie začne dnes a počet dní je skrátený o ' + plural(R.passed, 'deň', 'dni', 'dní') + '.</div>' : '') +
      (res.fever ? sec('thermometer', 'Pri teplote') + feverCard(m) : '') +
      (res.instructions.length || res.followUp ? sec('checklist', 'Pokyny') + ul([...res.instructions, ...(res.followUp ? ['Kontrola: ' + res.followUp] : [])]) : '') +
      (res.abbreviations.length
        ? '<details class="zd-rdetails"><summary><span class="ms">menu_book</span>Skratky v správe (' + res.abbreviations.length + ')</summary><dl class="zd-abbr">' +
          res.abbreviations.map((a) => '<dt>' + esc(a.abbr) + '</dt><dd>' + esc(a.meaning) + '</dd>').join('') + '</dl></details>'
        : '') +
      '<details class="zd-rdetails"><summary><span class="ms">notes</span>Prepis správy</summary><pre class="zd-rtextraw">' + esc(res.text) + '</pre>' +
      '<button type="button" class="btn small tonal" id="fixText"><span class="ms">edit</span>Opraviť text a rozobrať znova</button></details>' +
      (res.hasImage ? '<details class="zd-rdetails" id="photoBox"><summary><span class="ms">image</span>Fotka správy</summary><div class="zd-rphoto muted">Načítavam…</div></details>' : '') +
      '<div class="zd-ractions"><button type="button" class="btn tonal small" id="printReport"><span class="ms">picture_as_pdf</span>PDF / tlač</button>' +
      (res.hasImage ? '<button type="button" class="btn tonal small" id="downloadPhoto"><span class="ms">download</span>Stiahnuť fotku</button>' : '') +
      '<button type="button" class="btn text small danger-text" id="delReport"><span class="ms">delete</span>Vymazať z histórie</button></div>' +
      (R.eventSaved ? '' : '<label class="zd-rcheck"><input type="checkbox" id="saveEvent"' + (R.saveEvent ? ' checked' : '') + '> Zapísať návštevu do kalendára (diagnóza a lieky v poznámke)</label>') +
      '<div class="grid-note">Rozbor robí AI a môže sa pomýliť – dávky vždy skontroluj podľa správy, lekára alebo príbalového letáku.</div>';

    const view = $('view');
    view.querySelectorAll('[data-on]').forEach((b) => (b.onchange = () => {
      R.meds[Number(b.dataset.on)].on = b.checked;
      render();
    }));
    view.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => reportMedForm(m, Number(b.dataset.edit))));
    view.querySelectorAll('[data-pil]').forEach((el) => {
      el.addEventListener('toggle', () => {
        if (!el.open || el.dataset.loaded) return;
        el.dataset.loaded = '1';
        drugInfo(R.meds[Number(el.dataset.pil)].drug).then(
          (txt) => (el.querySelector('div').textContent = txt || 'Popis nie je k dispozícii.'),
          () => (el.querySelector('div').textContent = 'Popis sa nepodarilo načítať.')
        );
      });
    });
    const fc = $('feverCalc');
    if (fc) fc.onclick = () => go({ name: 'member', memberId: m.id, tab: 'dose' });
    $('fixText').onclick = () => reportTextForm(m, res.text, res.id);
    $('printReport').onclick = () => printReport(m, R);
    if (res.hasImage) {
      $('downloadPhoto').onclick = () => downloadReportPhoto(m, res);
      $('photoBox').addEventListener('toggle', () => {
        const box = $('photoBox');
        if (!box.open || box.dataset.loaded) return;
        box.dataset.loaded = '1';
        reportPhoto(res).then(
          (url) => {
            const div = box.querySelector('.zd-rphoto');
            div.classList.remove('muted');
            div.innerHTML = '<img src="' + esc(url) + '" alt="Fotka správy">';
          },
          (err) => (box.querySelector('.zd-rphoto').textContent = err.message)
        );
      });
    }
    $('delReport').onclick = async () => {
      if (!(await FG.confirmDialog('Vymazať správu z histórie?', 'Spustené dávkovania a záznam v kalendári ostanú.', 'Vymazať', true))) return;
      try {
        await api('zdravko/deleteReport', res.id);
        S.report = null;
        await load(true);
        go({ name: 'member', memberId: m.id, tab: 'meds' }, true);
        toast('Správa vymazaná');
      } catch (err) {
        showError(err);
      }
    };
    if ($('saveEvent')) $('saveEvent').onchange = (e) => (R.saveEvent = e.target.checked);
    fab(
      R.saved || (R.fromHistory && !chosen) ? '' : '<button type="button" class="btn" id="startAll"><span class="ms">notifications_active</span>' +
        (chosen ? 'Spustiť ' + plural(chosen, 'dávkovanie', 'dávkovania', 'dávkovaní') : 'Uložiť') + '</button>',
      (el) => {
        const b = el.querySelector('#startAll');
        if (b) b.onclick = () => saveReport(m);
      }
    );
  }

  /** Úprava jedného lieku zo správy: názov, dávka, koľkokrát denne a časy, počet dní, poznámka. */
  function reportMedForm(m, i) {
    const x = S.report.meds[i];
    let times = [...x.times];
    openModal(
      '<h2>' + esc(x.drug || x.name) + '</h2>' + (x.text ? '<div class="subtitle">V správe: „' + esc(x.text) + '“</div>' : '') + '<form id="f">' +
        '<div class="field"><label>Názov lieku</label><input name="name" maxlength="80" required value="' + esc(x.courseName) + '"></div>' +
        '<div class="field"><label>Dávka</label><div class="row"><input name="amount" inputmode="decimal" placeholder="napr. 2" value="' + esc(x.amount ? fmt(x.amount, 2) : '') + '">' +
        '<select name="unit">' + UNITS.map(([u, label]) => '<option value="' + u + '"' + (x.unit === u ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div></div>' +
        '<div class="field"><label>Koľkokrát denne</label><div class="chips zd-seg" id="countChips">' + [1, 2, 3, 4, 5, 6].map((n) => '<button type="button" class="chip" data-count="' + n + '">' + n + '×</button>').join('') + '</div></div>' +
        '<div class="zd-times" id="times"></div>' +
        '<div class="field"><label>Počet dní (prázdne = ' + esc(x.until || 'do odvolania') + ')</label><input name="days" inputmode="numeric" value="' + esc(x.courseDays ? String(x.courseDays) : '') + '"></div>' +
        '<div class="field"><label>Poznámka</label><input name="notes" maxlength="200" value="' + esc(x.notes || '') + '" placeholder="napr. po jedle"></div>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn">Hotovo</button></div></form>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        const show = () => {
          root.querySelectorAll('[data-count]').forEach((b) => b.classList.toggle('active', Number(b.dataset.count) === times.length));
          root.querySelector('#times').innerHTML = times.map((t, j) => '<label><span>' + (j + 1) + '. dávka</span><input type="time" data-time="' + j + '" value="' + t + '" required></label>').join('');
          root.querySelectorAll('[data-time]').forEach((inp) => (inp.onchange = () => inp.value && (times[Number(inp.dataset.time)] = inp.value)));
        };
        root.querySelectorAll('[data-count]').forEach((b) => (b.onclick = () => {
          times = [...REPORT_TIMES[Number(b.dataset.count)]];
          show();
        }));
        show();
        root.querySelector('#f').onsubmit = (e) => {
          e.preventDefault();
          const f = e.target;
          const amount = Number(f.amount.value.trim().replace(',', '.'));
          const days = f.days.value.trim();
          if (days && !(Number(days) >= 1)) return toast('Počet dní zadaj ako číslo (alebo nechaj prázdne).', true);
          if (new Set(times).size !== times.length) return toast('Dve dávky nemôžu byť v rovnakom čase.', true);
          Object.assign(x, {
            courseName: f.name.value.trim().replace(/\s+/g, ' ') || x.courseName,
            amount: amount > 0 ? amount : null,
            unit: f.unit.value,
            times: [...times].sort(),
            perDay: times.length,
            courseDays: days ? Number(days) : null,
            notes: f.notes.value.trim(),
            on: true,
          });
          x.missing = [!x.amount && 'dávka'].filter(Boolean);
          x.math = null; // mg sa po úprave už neprepočítavajú
          closeModal();
          render();
        };
      },
      { focus: false }
    );
  }

  /** Poznámka k návšteve v kalendári: lekár, diagnóza, zhrnutie, lieky, kontrola (najviac 1000 znakov). */
  function reportNotes(R) {
    const res = R.res;
    const meds = R.meds.map((x) =>
      '• ' + (x.drug || x.name) + ': ' + [x.amount ? unitText(x.amount, x.unit) : '', x.perDay + '× denne', x.when, x.courseDays ? plural(x.days || x.courseDays, 'deň', 'dni', 'dní') : x.until].filter(Boolean).join(', ')
    );
    return [
      [res.doctor, res.place].filter(Boolean).join(' · '),
      res.reason ? 'Dôvod: ' + res.reason : '',
      res.diagnoses.map((d) => 'Diagnóza: ' + d.code + ' – ' + d.name).join('\n'),
      res.summary,
      meds.length ? 'Lieky:\n' + meds.join('\n') : '',
      res.followUp ? 'Kontrola: ' + res.followUp : '',
    ].filter(Boolean).join('\n').slice(0, 1000);
  }

  // ---- História správ a PDF ----------------------------------------------------------------------------

  const reportsOf = (memberId) => (S.data.reports || []).filter((r) => r.memberId === memberId);

  /** Zoznam správ od lekára pod dávkovaním (najnovšie navrchu). */
  function reportHistory(m) {
    const list = reportsOf(m.id);
    if (!list.length) return '';
    return (
      '<div class="section-title zd-sec"><span class="ms">history</span>Správy od lekára (' + list.length + ')</div>' +
      list
        .map((r) => {
          const diag = (r.diagnoses || []).map((d) => d.code + ' ' + d.name).join(', ');
          const meds = (r.medicines || []).map((x) => x.name.split(' ')[0]).join(', ');
          return (
            '<button type="button" class="card zd-rhist" data-report="' + esc(r.id) + '">' +
            '<div class="zd-drug-icon"><span class="ms">' + (r.hasImage ? 'document_scanner' : 'notes') + '</span></div>' +
            '<div class="card-body"><div class="card-title">' + esc((r.date ? dmy(r.date) : dmy(r.createdAt)) + (r.place ? ' · ' + r.place : r.doctor ? ' · ' + r.doctor : '')) + '</div>' +
            '<div class="card-sub">' + esc(diag || r.reason || 'Lekárska správa') + '</div>' +
            (meds ? '<div class="card-sub"><span class="ms">medication</span>' + esc(meds) + '</div>' : '') +
            '</div><span class="ms">chevron_right</span></button>'
          );
        })
        .join('')
    );
  }

  // Fotky správ sa sťahujú až keď treba a v rámci otvorenej appky sa pamätajú.
  const reportPhotos = {};
  function reportPhoto(res) {
    if (!reportPhotos[res.id]) {
      reportPhotos[res.id] = apiQuiet('zdravko/getReportImage', res.id).catch((err) => {
        delete reportPhotos[res.id];
        throw err;
      });
    }
    return reportPhotos[res.id];
  }

  /** Uloží fotku správy do telefónu (súbor JPG „Sprava-misko-2026-12-11.jpg“). */
  async function downloadReportPhoto(m, res) {
    try {
      const url = await reportPhoto(res);
      if (!url) return toast('Táto správa bola zadaná textom – fotka nie je.', true);
      const blob = await (await fetch(url)).blob();
      // bez diakritiky – inak prehliadač názov zahodí a uloží súbor ako „download“
      const name = ('Sprava-' + fold(m.name) + '-' + (res.date || today())).replace(/[^a-z0-9-]+/gi, '-') + '.jpg';
      const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (err) {
      showError(err);
    }
  }

  async function openReport(m, id) {
    const rep = reportsOf(m.id).find((r) => r.id === id);
    if (!rep) return;
    await loadDrugs().catch(() => {});
    S.report = reportState(m, rep, true);
    go({ name: 'member', memberId: m.id, tab: 'meds', report: 1 });
  }

  /**
   * PDF: správa sa vykreslí do samostatného bloku a otvorí sa tlač – v nej „Uložiť ako PDF“.
   * Pri tlači sa skryje celá appka a ostane len tento blok (zdravko.css, @media print).
   */
  async function printReport(m, R) {
    const res = R.res;
    let image = '';
    if (res.hasImage) {
      try {
        image = await reportPhoto(res);
      } catch (err) {
        // PDF aj bez fotky
      }
    }
    const w = Number(m.weight) || Number(res.memberWeight) || 0;
    const row = (label, value) => (value ? '<tr><th>' + esc(label) + '</th><td>' + esc(value) + '</td></tr>' : '');
    const sec = (title, html) => (html ? '<h2>' + esc(title) + '</h2>' + html : '');
    const ul = (items) => (items.length ? '<ul>' + items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '');
    const meds = R.meds
      .map((x) => {
        const dur = x.courseDays || x.days ? plural(x.courseDays || x.days, 'deň', 'dni', 'dní') : x.until || 'do odvolania';
        const math = x.math ? mgText(x.math.doseMg) + ' / dávka' + (x.math.dayMg ? ', ' + mgText(x.math.dayMg) + ' / deň' : '') + (x.math.mgPerKgDay ? ', ' + fmt(x.math.mgPerKgDay, 1) + ' mg/kg/deň' : '') : '';
        return (
          '<tr><td><b>' + esc(x.drug || x.name) + '</b>' + (x.drugSubs ? '<br><small>' + esc(x.drugSubs) + '</small>' : '') + '</td>' +
          '<td>' + esc(x.amount ? unitText(x.amount, x.unit) : 'neuvedená') + '</td>' +
          '<td>' + x.perDay + '× denne' + (x.when ? '<br><small>' + esc(x.when) + '</small>' : '') + '</td>' +
          '<td>' + x.times.map(shortTime).join(', ') + '</td>' +
          '<td>' + esc(dur) + '</td>' +
          '<td>' + esc([x.purpose, math, x.route, x.notes].filter(Boolean).join(' · ')) + (x.text ? '<br><small>„' + esc(x.text) + '“</small>' : '') + '</td></tr>'
        );
      })
      .join('');
    let fever = '';
    if (res.fever && w) {
      const line = (medicine, conc, label) => {
        const d = FEVER.describe(FEVER.calculateDose({ weightKg: w, medicine, formulation: 'suspension', concentrationMgPerMl: conc }));
        return label + ': ' + d.dose + ' ' + [d.detail, d.frequency, d.maxDoses].filter(Boolean).join(' · ');
      };
      fever = ul([
        line('paracetamol', 24, 'Paracetamol 24 mg/ml (Panadol, Paralen)'),
        line('ibuprofen', 20, 'Ibuprofén 20 mg/ml (Nurofen)'),
        'Ten istý liek najskôr o 6 h; pri teplote nad 39 °C môžeš o 4 h dať ten druhý.',
      ]);
    }
    const html =
      '<div class="pr-head"><div><h1>Správa od lekára – ' + esc(m.name) + '</h1>' +
      '<div class="pr-sub">' + esc([res.date ? dmy(res.date) + (res.time ? ' ' + res.time : '') : '', res.doctor, res.place].filter(Boolean).join(' · ')) + '</div></div>' +
      '<div class="pr-brand">Zdravko · Family Grid</div></div>' +
      '<table class="pr-info">' +
      row('Pacient', m.name + (m.birthDate ? ', nar. ' + dmy(m.birthDate) + ' (' + age(m.birthDate, res.date || undefined) + ')' : '') + (w ? ', ' + fmt(w, 2) + ' kg' : '')) +
      row('Dôvod', res.reason) +
      row('Diagnóza', res.diagnoses.map((d) => d.code + ' – ' + d.name).join('; ')) +
      row('Kontrola', res.followUp) +
      '</table>' +
      sec('Čo to znamená', res.summary ? '<p>' + esc(res.summary) + '</p>' : '') +
      sec('Nálezy pri vyšetrení', ul(res.findings)) +
      sec('Lieky a dávkovanie', meds ? '<table class="pr-meds"><thead><tr><th>Liek</th><th>Dávka</th><th>Koľkokrát</th><th>Časy</th><th>Ako dlho</th><th>Poznámka</th></tr></thead><tbody>' + meds + '</tbody></table>' : '') +
      sec('Pri teplote (podľa váhy ' + fmt(w, 2) + ' kg)', fever) +
      sec('Pokyny', ul(res.instructions)) +
      sec('Skratky v správe', res.abbreviations.length ? '<table class="pr-abbr">' + res.abbreviations.map((a) => '<tr><th>' + esc(a.abbr) + '</th><td>' + esc(a.meaning) + '</td></tr>').join('') + '</table>' : '') +
      sec('Prepis správy', '<pre>' + esc(res.text) + '</pre>') +
      (image ? '<h2 class="pr-break">Fotka správy</h2><img src="' + esc(image) + '" alt="Fotka správy">' : '') +
      '<p class="pr-foot">Rozbor urobila AI a môže sa pomýliť – dávky vždy skontroluj podľa originálu správy, lekára alebo príbalového letáku. ' +
      'Vytvorené ' + dmy(today()) + ' v aplikácii Zdravko.</p>';
    let box = document.getElementById('zdPrint');
    if (!box) {
      box = document.createElement('div');
      box.id = 'zdPrint';
      document.body.appendChild(box);
    }
    box.innerHTML = html;
    const title = document.title;
    // názov súboru PDF = názov dokumentu
    document.title = 'Sprava ' + m.name + ' ' + (res.date || today());
    document.body.classList.add('printing');
    const done = () => {
      document.body.classList.remove('printing');
      document.title = title;
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    const img = box.querySelector('img');
    if (img && !img.complete) await new Promise((r) => ((img.onload = img.onerror = r), setTimeout(r, 3000)));
    window.print();
  }

  async function saveReport(m) {
    const R = S.report;
    const chosen = R.meds.filter((x) => x.on);
    const failed = [];
    let started = 0;
    $('busy').classList.remove('hidden');
    try {
      for (const x of chosen) {
        try {
          await apiQuiet('zdravko/saveCourse', m.id, {
            medicineName: x.courseName,
            substanceId: x.substanceId,
            dosage: x.amount ? String(x.amount) + ' ' + x.unit : '',
            times: x.times,
            startDate: R.start,
            days: x.courseDays,
            notes: [x.courseDays ? '' : x.until, x.route === 'inhalácia' ? 'inhalácia' : '', x.notes].filter(Boolean).join(' · ').slice(0, 200),
          });
          started++;
          x.on = false;
        } catch (err) {
          failed.push((x.drug || x.name) + ': ' + err.message);
        }
      }
      if (R.saveEvent && !R.eventSaved) {
        const at = R.res.date ? new Date(R.res.date + 'T' + (R.res.time || '09:00')) : new Date();
        try {
          await apiQuiet('zdravko/saveEvent', m.id, {
            eventType: 'doctor_visit',
            subtype: /pohotov|APS/i.test(R.res.place) ? 'Pohotovosť (ambulantná pohotovostná služba)' : m.isChild ? 'Pediatrička / pediater' : 'Praktický lekár',
            eventAt: (Number.isNaN(at.getTime()) ? new Date() : at).toISOString(),
            notes: reportNotes(R),
            reminders: [],
          });
          R.eventSaved = true;
        } catch (err) {
          failed.push('Kalendár: ' + err.message);
        }
      }
      await load(true);
    } finally {
      $('busy').classList.add('hidden');
    }
    if (failed.length) {
      render();
      return showError(new Error(failed.join('\n')));
    }
    R.saved = true;
    S.report = null;
    go({ name: 'member', memberId: m.id, tab: 'meds' }, true);
    toast(started ? plural(started, 'dávkovanie spustené', 'dávkovania spustené', 'dávkovaní spustených') + ' – pripomenieme každú dávku' : 'Uložené');
  }

  // Stav dávok (teraz / vynechané / ďalšia o …) sa na karte Dávkovanie obnovuje sám.
  setInterval(() => {
    if (!document.hidden && S.data && S.view.name === 'member' && S.view.tab === 'meds' && !modalOpen()) render();
  }, 60000);

  // ---- Miery dieťaťa -----------------------------------------------------------------------------------

  function growthChart(list, key, unit, label) {
    const pts = list.filter((x) => x[key] !== null && x[key] !== undefined);
    if (pts.length < 2) return '';
    const W = 640;
    const H = 160;
    const L = 46;
    const R = 12;
    const T = 12;
    const B = 24;
    const t0 = parseYmd(pts[0].measuredAt).getTime();
    const t1 = parseYmd(pts[pts.length - 1].measuredAt).getTime() || t0 + 1;
    const vals = pts.map((x) => x[key]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad2 = (hi - lo) * 0.15 || 1;
    const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
    const y = (v) => T + ((hi + pad2 - v) / (hi - lo + 2 * pad2)) * (H - T - B);
    const line = pts.map((p) => x(parseYmd(p.measuredAt).getTime()).toFixed(1) + ',' + y(p[key]).toFixed(1)).join(' ');
    return (
      '<div class="zd-chart small"><div class="zd-chart-title">' + label + '</div><svg viewBox="0 0 ' + W + ' ' + H + '">' +
      '<text class="yl" x="' + (L - 6) + '" y="' + (y(hi) + 4) + '">' + fmt(hi, 2) + '</text><text class="yl" x="' + (L - 6) + '" y="' + (y(lo) + 4) + '">' + fmt(lo, 2) + '</text>' +
      '<text class="xl" x="' + L + '" y="' + (H - 6) + '" style="text-anchor:start">' + dmy(pts[0].measuredAt) + '</text>' +
      '<text class="xl" x="' + (W - R) + '" y="' + (H - 6) + '" style="text-anchor:end">' + dmy(pts[pts.length - 1].measuredAt) + '</text>' +
      '<polyline class="line growth" points="' + line + '"/>' +
      pts.map((p) => '<circle class="g" cx="' + x(parseYmd(p.measuredAt).getTime()).toFixed(1) + '" cy="' + y(p[key]).toFixed(1) + '" r="4"><title>' + dmy(p.measuredAt) + ': ' + fmt(p[key], 2) + ' ' + unit + '</title></circle>').join('') +
      '</svg></div>'
    );
  }

  function renderGrowth(m, head) {
    const list = S.data.measurements.filter((x) => x.memberId === m.id).sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
    $('view').innerHTML =
      head +
      growthChart(list, 'weight', 'kg', 'Váha (kg)') +
      growthChart(list, 'height', 'cm', 'Výška (cm)') +
      '<div class="section-title zd-sec"><span class="ms">straighten</span>Merania</div>' +
      (list.length
        ? [...list].reverse().map((x) =>
            '<div class="card zd-meas"><div class="card-body"><div class="card-title">' + dmy(x.measuredAt) + ' <span class="muted">· ' + esc(age(m.birthDate, x.measuredAt)) + '</span></div>' +
            '<div class="card-sub">' + [x.weight ? Math.round(x.weight * 1000) + ' g' : '', x.height ? fmt(x.height) + ' cm' : '', x.head ? 'hlavička ' + fmt(x.head) + ' cm' : ''].filter(Boolean).join(' · ') + '</div></div>' +
            '<button type="button" class="icon-btn" data-cur="' + esc(x.id) + '" title="Nastaviť ako aktuálne"><span class="ms">check_circle</span></button>' +
            '<button type="button" class="icon-btn" data-edit="' + esc(x.id) + '" title="Upraviť"><span class="ms">edit</span></button></div>').join('')
        : '<div class="empty compact"><span class="ms">monitor_weight</span><div>Zatiaľ žiadne merania. Zapíš váhu, výšku a obvod hlavičky (napr. z poradne).</div></div>');
    $('view').querySelectorAll('[data-cur]').forEach((b) => {
      b.onclick = async () => {
        if (!(await FG.confirmDialog('Nastaviť ako aktuálne?', 'Váha a výška z tohto merania sa uložia ako aktuálne údaje dieťaťa.', 'Nastaviť'))) return;
        act(() => api('zdravko/setCurrentMeasurement', b.dataset.cur), 'Váha a výška dieťaťa aktualizované');
      };
    });
    $('view').querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => measurementForm(m, S.data.measurements.find((x) => x.id === b.dataset.edit))));
    fab('<button type="button" class="btn" id="addMeas"><span class="ms">add</span>Meranie</button>', (el) => {
      el.querySelector('#addMeas').onclick = () => measurementForm(m, null);
    });
  }

  function measurementForm(m, x) {
    openModal(
      '<h2>' + (x ? 'Upraviť meranie' : 'Nové meranie') + ' – ' + esc(m.name) + '</h2><form id="f">' +
        '<div class="field"><label>Dátum</label><input type="date" name="date" required max="' + today() + '" value="' + (x ? x.measuredAt : today()) + '"></div>' +
        '<div class="row"><div class="field"><label>Váha (g)</label><input name="grams" inputmode="numeric" value="' + (x && x.weight ? Math.round(x.weight * 1000) : '') + '" placeholder="napr. 7850"></div>' +
        '<div class="field"><label>Výška (cm)</label><input name="height" inputmode="decimal" value="' + esc(x && x.height ? fmt(x.height) : '') + '"></div></div>' +
        '<div class="field"><label>Obvod hlavičky (cm, nepovinné)</label><input name="head" inputmode="decimal" value="' + esc(x && x.head ? fmt(x.head) : '') + '"></div>' +
        '<div class="actions">' + (x ? '<button type="button" class="btn text danger-text" id="del" style="margin-right:auto"><span class="ms">delete</span>Vymazať</button>' : '') +
        '<button type="button" class="btn text" id="cancel">Zrušiť</button><button class="btn">Uložiť</button></div></form>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        const del = root.querySelector('#del');
        if (del) {
          del.onclick = async () => {
            if (!(await FG.confirmDialog('Vymazať meranie?', '', 'Vymazať', true))) return;
            act(() => api('zdravko/deleteMeasurement', x.id), 'Meranie vymazané');
          };
        }
        root.querySelector('#f').onsubmit = (e) => {
          e.preventDefault();
          const f = e.target;
          const grams = parseFloat(String(f.grams.value).replace(',', '.'));
          act(
            () => api('zdravko/saveMeasurement', m.id, {
              id: x && x.id,
              measuredAt: f.date.value,
              weight: Number.isFinite(grams) ? grams / 1000 : null,
              height: f.height.value,
              head: f.head.value,
            }),
            'Meranie uložené'
          );
        };
      }
    );
  }

  // ---- Prenos z mobilného Zdravka ---------------------------------------------------------------------

  function importDialog() {
    const h = FG.currentHousehold();
    openModal(
      '<h2>Preniesť z mobilného Zdravka</h2>' +
        '<div class="subtitle">Prenesie členov rodiny, záznamy choroby (teplota, lieky, zábaly), udalosti u lekára s pripomienkami a miery detí ' +
        'z aplikácie Zdravko v telefóne do rodiny <b>' + esc(h ? h.name : '') + '</b>. Použije sa účet Zdravka s e-mailom <b>' + esc(FG.state.email) + '</b>.</div>' +
        '<ol class="steps"><li>Dá sa zopakovať – nič sa nezdvojí.</li><li>Záznamy vymazaných členov (mobilný Zdravko ich nechal vo Firebase) sa nepreniesú.</li></ol>' +
        '<button type="button" class="btn text" id="other" style="padding-left:0"><span class="ms">swap_horiz</span>Zdravko v telefóne má iný Google účet</button>' +
        '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button><button type="button" class="btn" id="go"><span class="ms">sync</span>Preniesť</button></div>',
      (root) => {
        root.querySelector('#cancel').onclick = closeModal;
        root.querySelector('#other').onclick = () => FG.otherAccountImport('Zdravko', runImport);
        root.querySelector('#go').onclick = () => {
          closeModal();
          runImport();
        };
      },
      { focus: false }
    );
  }

  /** credential = Google ID token iného účtu (inak účet prihláseného). */
  async function runImport(credential) {
    try {
      const res = await api('zdravko/importFirebase', S.hh, credential || null);
      await load(true);
      render();
      toast(res.members
        ? 'Prenesené: ' + plural(res.members, 'člen', 'členovia', 'členov') + ', ' + plural(res.records, 'záznam', 'záznamy', 'záznamov') + ', ' + plural(res.measurements, 'meranie', 'merania', 'meraní')
        : 'V mobilnom Zdravkovi nie sú žiadni členovia rodiny.');
    } catch (err) {
      showError(err);
    }
  }

  // ---- Štart ---------------------------------------------------------------------------------------------

  async function start() {
    const h = FG.currentHousehold();
    S.hh = h ? h.id : null;
    if (!S.hh) return render();
    FG.setHousehold(S.hh);
    if (!S.data || S.data.householdId !== S.hh) S.data = FG.readJson(snapKey());
    mergeOutbox();
    reopenLast();
    render();
    try {
      await load(Boolean(S.data));
      render();
    } catch (err) {
      if (err.offline && S.data) toast('Bez internetu – ukazujem posledné uložené údaje');
      else if (!FG.isLoginRequired(err)) showError(err);
    }
    flushOutbox();
    cacheDrugInfo();
  }

  S.view = history.state && history.state.name ? history.state : { name: 'home', tab: 'members' };
  history.replaceState(S.view, '');
  let reopened = Boolean(history.state && history.state.name === 'member'); // obnovená stránka už osobu má

  /**
   * Pri otvorení Zdravka rovno naposledy otvorená osoba (raz, nie pri prepnutí rodiny).
   * Pod ňou ostane zoznam rodiny, takže Späť vedie na členov.
   */
  function reopenLast() {
    if (reopened || S.view.name !== 'home') return;
    reopened = true;
    const last = FG.readJson(lastKey());
    if (!last || !last.memberId) return;
    S.view = { name: 'member', memberId: last.memberId, tab: last.tab || 'sick' };
    history.pushState(S.view, '');
  }

  FG.start({
    onReady: () => start(),
    accountExtra: () => [
      '<button type="button" class="btn tonal small" id="zdImport" style="margin:4px 0 12px"><span class="ms">sync</span>Preniesť z mobilného Zdravka</button>',
      (root) => {
        root.querySelector('#zdImport').onclick = () => {
          if (!S.hh) return toast('Najprv vytvor rodinu.', true);
          importDialog();
        };
      },
    ],
  });
})();
