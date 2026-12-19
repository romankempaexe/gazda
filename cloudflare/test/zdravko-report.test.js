import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { doseMath, guessMedicines, normalizeReport, parseDoseText, parseStrength, suggestTimes } from '../src/zdravko/report.js';
import { doseText } from '../src/zdravko/courses.js';

// Prepis správy z pohotovosti (taký, aký vráti model z fotky)
const REPORT = `11.12.2026 10:10 v noci vyšetrený na APS- pre úporný kašeľ, cez deň kašle vlhko, TT do 38,2
t.č. dýchanie- čisté, expírium voľné, eupnoe
odp.- ambrobene inhal ráno a poobede, na noc ditustat 13kv do ústupu kašľa,
atrovent 3x1 vdych 5 dní, isoprinosine 3x3ml 7 dní, fenistil 3x6kv do ústupu kašľa.
kontrola pri nelepšení stavu, lieky od tt
DIAG: J06.9;
RECEPT:(iba elektronicky) ISOPRINOSINE 50 MG/ML SIRUP: sir 1x150 ml (fľ.skl. hnedá), 3x3ml, 1.
Úč.látka:J05AX05 Inozínpranobex
ATROVENT N 20 µG: sol inh 1x10 ml/200 dávok (obal al tlakový), 3x1 vstrek, 1
MUDr. Moravčíková Miroslava`;

// Model sa pomýli v čísle (5 ml namiesto 3 ml) a zabudne na Fenistil v dávke – pravidlá z textu majú prednosť.
const AI_JSON = {
  date: '2026-12-11',
  time: '10:10',
  doctor: 'MUDr. Moravčíková Miroslava',
  place: 'Pohotovosť (APS)',
  reason: 'Úporný kašeľ v noci',
  diagnoses: [{ code: 'J06.9', name: 'Infekcia' }],
  findings: ['Teplota do 38,2 °C', 'Dýchanie čisté'],
  summary: 'Dieťa má virózu horných dýchacích ciest.',
  medicines: [
    { name: 'Ambrobene', text: 'ambrobene inhal ráno a poobede', route: 'inhalácia', purpose: 'rozpúšťa hlieny' },
    { name: 'Ditustat', text: 'na noc ditustat 13kv do ústupu kašľa', purpose: 'tlmí suchý kašeľ' },
    { name: 'Atrovent N 20 µg', strength: '20 µg/dávka', text: 'atrovent 3x1 vdych 5 dní' },
    { name: 'Isoprinosine 50 mg/ml sirup', text: 'isoprinosine 3x3ml 7 dní', amount: 5, unit: 'ml', perDay: 3, days: 7 },
    { name: 'Fenistil', text: 'fenistil' },
    { name: 'ISOPRINOSINE 50 MG/ML SIRUP', text: '3x3ml' },
  ],
  instructions: ['Lieky na teplotu podľa potreby'],
  followUp: 'pri nezlepšení stavu',
  feverMedicines: true,
};

test('dávkovanie z textu správy', () => {
  assert.deepEqual(parseDoseText('isoprinosine 3x3ml 7 dní'), { perDay: 3, amount: 3, unit: 'ml', days: 7 });
  assert.deepEqual(parseDoseText('na noc ditustat 13kv do ústupu kašľa'), { amount: 13, unit: 'kvp', until: 'do ústupu kašľa', when: 'na noc', perDay: 1 });
  assert.deepEqual(parseDoseText('atrovent 3x1 vdych 5 dní'), { perDay: 3, amount: 1, unit: 'vdych', days: 5 });
  assert.deepEqual(parseDoseText('ambrobene inhal ráno a poobede'), { when: 'ráno a poobede', perDay: 2, route: 'inhalácia' });
  assert.deepEqual(parseDoseText('Augmentin 2 x 7,5 ml 10 dní'), { perDay: 2, amount: 7.5, unit: 'ml', days: 10 });
  assert.deepEqual(parseDoseText('Zyrtec 1-0-1 kvapky'), { perDay: 2, amount: 1, slots: [true, false, true] });
  assert.equal(parseDoseText('Paralen 3x1/2 tbl').amount, 0.5);
  assert.equal(parseDoseText('Klacid 2x5ml 2 týždne').days, 14);

  assert.deepEqual(suggestTimes(2, 'ráno a poobede'), ['08:00', '15:00']);
  assert.deepEqual(suggestTimes(1, 'na noc'), ['20:00']);
  assert.deepEqual(suggestTimes(3, ''), ['08:00', '14:00', '20:00']);
  assert.deepEqual(suggestTimes(2, '', [true, false, true]), ['08:00', '19:00']);

  assert.deepEqual(parseStrength('50 MG/ML'), { mg: 50, per: 'ml', label: '50 MG/ML' });
  assert.equal(parseStrength('120 mg/5 ml').mg, 24);
  assert.equal(parseStrength('20 µg/dávka').mg, 0.02);
  assert.deepEqual(doseMath({ strength: '50 mg/ml', amount: 3, unit: 'ml', perDay: 3 }, 12), { doseMg: 150, dayMg: 450, mgPerKgDay: 37.5 });
  assert.equal(doseMath({ strength: '50 mg/ml', amount: 3, unit: 'kvp', perDay: 3 }, 12), null);
  assert.equal(doseText('1 vdych'), '1 vdych');
  assert.equal(doseText('2 vdych'), '2 vdychy');
});

test('rozbor správy: pravidlá opravia čísla modelu, MKN-10, skratky, lieky na teplotu', () => {
  const r = normalizeReport(AI_JSON, REPORT, 12, '2026-12-11');
  assert.equal(r.isToday, true);
  assert.equal(r.diagnoses[0].name, 'Akútna infekcia horných dýchacích ciest (bližšie neurčená)');
  assert.equal(r.fever, true);
  const row = (m) => [m.name, m.amount, m.unit, m.perDay, m.times.join(' '), m.days, m.until];
  assert.deepEqual(r.medicines.map(row), [
    ['Ambrobene', null, '', 2, '08:00 15:00', null, ''],
    ['Ditustat', 13, 'kvp', 1, '20:00', null, 'do ústupu kašľa'],
    ['Atrovent N 20 µg', 1, 'vdych', 3, '08:00 14:00 20:00', 5, ''],
    ['Isoprinosine 50 mg/ml sirup', 3, 'ml', 3, '08:00 14:00 20:00', 7, ''],
    ['Fenistil', 6, 'kvp', 3, '08:00 14:00 20:00', null, 'do ústupu kašľa'],
  ]);
  assert.deepEqual(r.medicines[3].math, { doseMg: 150, dayMg: 450, mgPerKgDay: 37.5 });
  assert.deepEqual(r.medicines[0].missing, ['dávka', 'jednotka']);
  assert.ok(r.abbreviations.some((a) => a.abbr === 'APS'));
  assert.equal(r.treatmentDays, 7);
});

test('rozbor správy bez odpovede modelu – lieky z textu', () => {
  assert.deepEqual(guessMedicines(REPORT).map((m) => m.name), ['Ambrobene', 'Ditustat', 'Atrovent', 'Isoprinosine', 'Fenistil']);
  const r = normalizeReport(null, REPORT, 0, '2026-12-12');
  assert.equal(r.date, '2026-12-11');
  assert.equal(r.time, '10:10');
  assert.equal(r.doctor, 'MUDr. Moravčíková Miroslava');
  assert.equal(r.place, 'Pohotovosť (APS)');
  assert.equal(r.isToday, false);
  assert.equal(r.medicines.length, 5);
  assert.equal(r.medicines[3].math.mgPerKgDay, undefined);
});

let t;
let calls = [];
before(async () => {
  t = await setup();
  t.env.TODAY = '2026-12-11';
  t.env.TEST_AI = {
    run: async (model, input) => {
      calls.push(input);
      const content = input.messages[0].content;
      if (Array.isArray(content)) return { response: REPORT, usage: { neurons: 50 } }; // prepis z fotky
      return { response: '```json\n' + JSON.stringify(AI_JSON) + '\n```', usage: { neurons: 20 } };
    },
  };
});
after(() => t.dispose());

test('API: fotka správy → prepis → rozbor; prístup len pre rodinu', async () => {
  const u = await t.user('rodic@example.com');
  const { households } = await u.api.createHousehold('Rodina', '');
  const hid = households[households.length - 1].id;
  const kid = await t.call(u.cookie, 'zdravko/saveMember', hid, { name: 'Miško', birthDate: '2024-02-01', weight: '12', isChild: true });
  const image = 'data:image/jpeg;base64,' + Buffer.from('fake jpeg').toString('base64');
  const r = await t.call(u.cookie, 'zdravko/analyzeReport', kid.id, { image });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].messages[0].content[0].image_url.url, image);
  assert.match(calls[1].messages[0].content, /ditustat 13kv/);
  assert.equal(r.text, REPORT);
  assert.equal(r.summary, 'Dieťa má virózu horných dýchacích ciest.');
  assert.equal(r.medicines[3].amount, 3);
  assert.equal(r.medicines[3].math.mgPerKgDay, 37.5);
  assert.equal(r.partial, false);

  // história: správa je uložená aj s fotkou
  assert.ok(r.id);
  assert.equal(r.memberId, kid.id);
  assert.equal(r.hasImage, true);
  let data = await t.call(u.cookie, 'zdravko/getData', hid);
  assert.deepEqual(data.reports.map((x) => [x.id, x.date, x.diagnoses[0].code]), [[r.id, '2026-12-11', 'J06.9']]);
  assert.equal(data.reports[0].image, undefined, 'fotky sa s údajmi neposielajú');
  assert.equal(await t.call(u.cookie, 'zdravko/getReportImage', r.id), image);

  // opravený text tej istej správy – bez fotky, len rozbor; prepíše ju (fotka ostane)
  calls = [];
  const again = await t.call(u.cookie, 'zdravko/analyzeReport', kid.id, { text: REPORT + '\nPoznámka', reportId: r.id });
  assert.equal(calls.length, 1);
  assert.equal(again.id, r.id);
  assert.equal(again.hasImage, true);
  data = await t.call(u.cookie, 'zdravko/getData', hid);
  assert.equal(data.reports.length, 1);
  assert.match(data.reports[0].text, /Poznámka$/);

  // z výsledku sa dá spustiť dávkovanie s novými jednotkami
  const course = await t.call(u.cookie, 'zdravko/saveCourse', kid.id, { medicineName: 'ATROVENT N 20 µg', dosage: '1 vdych', times: ['08:00', '14:00', '20:00'], startDate: new Date().toISOString().slice(0, 10), days: 5 });
  assert.equal(course.dosage, '1 vdych');

  await assert.rejects(t.call(u.cookie, 'zdravko/analyzeReport', kid.id, {}), /Odfoť správu/);
  await assert.rejects(t.call(u.cookie, 'zdravko/analyzeReport', kid.id, { image: 'data:text/html;base64,AAAA' }), /Fotku sa nepodarilo/);
  const cudzi = await t.user('cudzi@example.com');
  await assert.rejects(t.call(cudzi.cookie, 'zdravko/analyzeReport', kid.id, { image }), /nemáš prístup/);
  await assert.rejects(t.call(cudzi.cookie, 'zdravko/getReportImage', r.id), /nemáš prístup/);
  await assert.rejects(t.call(cudzi.cookie, 'zdravko/deleteReport', r.id), /nemáš prístup/);
  await t.call(u.cookie, 'zdravko/deleteReport', r.id);
  assert.equal((await t.call(u.cookie, 'zdravko/getData', hid)).reports.length, 0);
});

test('API: zlyhanie rozboru – lieky aj tak z prepisu', async () => {
  t.env.TEST_AI = { run: async () => { throw new Error('boom'); } };
  const u = await t.user('rodic2@example.com');
  const { households } = await u.api.createHousehold('Rodina 2', '');
  const kid = await t.call(u.cookie, 'zdravko/saveMember', households[households.length - 1].id, { name: 'Ela', birthDate: '2023-02-01' });
  const r = await t.call(u.cookie, 'zdravko/analyzeReport', kid.id, { text: REPORT });
  assert.equal(r.partial, true);
  assert.equal(r.medicines.length, 5);
  // fotka bez modelu = chyba
  await assert.rejects(t.call(u.cookie, 'zdravko/analyzeReport', kid.id, { image: 'data:image/png;base64,AAAA' }), /nepodarilo prečítať/);
});
