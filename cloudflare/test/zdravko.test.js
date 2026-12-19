import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { dartToUtc, dartToYmd, mapZdravko } from '../src/zdravko/import.js';
import { sendZdravkoReminders } from '../src/zdravko/notifications.js';
import { localTime, recordMessage } from '../src/zdravko/api.js';
import { courseRecipients, dayPart, doseMessage, doseText, nextDoseMs, zonedMs } from '../src/zdravko/courses.js';
import { todayYmd } from '../src/domain.js';

let t;
before(async () => {
  t = await setup();
});
after(() => t.dispose());

const zd = (u) => new Proxy({}, { get: (_, name) => (...args) => t.call(u.cookie, 'zdravko/' + name, ...args) });

async function family(email, share = '') {
  const u = await t.user(email);
  const { households } = await u.api.createHousehold('Rodina', share);
  return { u, householdId: households[households.length - 1].id, api: zd(u) };
}

const inHours = (h) => new Date(Date.now() + h * 3600000).toISOString();

test('členovia rodiny – zdieľaní, kontrola údajov', async () => {
  const { householdId, api } = await family('mama@example.com', 'otec@example.com');
  const janko = await api.saveMember(householdId, { name: 'Janko', birthDate: '2021-05-02', weight: '14,5', isChild: true, gender: 'Muž' });
  assert.equal(janko.weight, 14.5);
  assert.equal(janko.isChild, true);
  await assert.rejects(api.saveMember(householdId, { name: '' , birthDate: '2021-05-02' }), /meno/);
  await assert.rejects(api.saveMember(householdId, { name: 'X' }), /dátum narodenia/);
  await assert.rejects(api.saveMember(householdId, { name: 'X', birthDate: '2000-01-01', email: 'zle' }), /e-mail/);
  const otec = await t.user('otec@example.com');
  assert.deepEqual((await zd(otec).getData(householdId)).members.map((m) => m.name), ['Janko']);
  const cudzi = await t.user('cudzi@example.com');
  await assert.rejects(zd(cudzi).getData(householdId), /nemáš prístup/);
  await assert.rejects(zd(cudzi).addRecords(janko.id, { recordedAt: new Date().toISOString(), temperature: 38 }), /nemáš prístup/);
});

test('záznamy choroby: teplota + liek + metóda naraz, striedanie liekov', async () => {
  const { householdId, api } = await family('z1@example.com');
  const m = await api.saveMember(householdId, { name: 'Anička', birthDate: '2020-01-10' });
  const given = new Date(Date.now() - 3600000).toISOString(); // pred hodinou
  const recs = await api.addRecords(m.id, {
    recordedAt: given,
    temperature: '38,6',
    medicine: { name: 'Ibuprofen', dosage: '5 ml', substanceId: 'ibuprofen' },
    rest: { method: 'rest_otieranie', durationHours: 0.5 },
  });
  assert.deepEqual(recs.map((r) => r.type), ['temperature', 'medicine', 'rest']);
  assert.equal(recs[0].temperature, 38.6);
  const rem = (await t.env.DB.prepare('SELECT kind, title FROM zdravko_reminders ORDER BY fire_at').all()).results;
  assert.deepEqual(rem.map((r) => r.kind), ['alt_4h', 'alt_6h']);
  assert.match(rem[0].title, /Anička: nad 39 °C môžeš podať Paracetamol/);
  assert.match(rem[1].title, /Anička: Ibuprofen sa už smie znova/);

  // ďalší liek nahradí čakajúce pripomienky
  await api.addRecords(m.id, { recordedAt: new Date().toISOString(), medicine: { name: 'Paracetamol', substanceId: 'paracetamol' } });
  const rem2 = (await t.env.DB.prepare('SELECT title FROM zdravko_reminders ORDER BY fire_at').all()).results;
  assert.equal(rem2.length, 2);
  assert.match(rem2[0].title, /môžeš podať Ibuprofen/);
  assert.match(rem2[1].title, /Paracetamol sa už smie znova/);

  await assert.rejects(api.addRecords(m.id, { recordedAt: given }), /Zadaj teplotu/);
  await assert.rejects(api.addRecords(m.id, { recordedAt: given, temperature: 50 }), /30 a 45/);
  await assert.rejects(api.addRecords(m.id, { recordedAt: inHours(48), temperature: 37 }), /budúcnosti/);

  const data = await api.getData(householdId);
  assert.equal(data.records.length, 4);
  await api.deleteRecord(recs[1].id);
  assert.equal((await api.getData(householdId)).records.length, 3);
});

test('udalosti u lekára: pripomienky, úprava a presun ich prepočíta', async () => {
  const { householdId, api, u } = await family('z2@example.com');
  const m = await api.saveMember(householdId, { name: 'Peťko', birthDate: '2019-03-03' });
  const at = inHours(30);
  const ev = await api.saveEvent(m.id, { eventType: 'doctor_visit', subtype: 'Pediatrička / pediater', eventAt: at, reminders: ['day_before', 'hour_before', 'week_before', 'nieco'], cost: '12,50' });
  assert.deepEqual(ev.reminders, ['day_before', 'hour_before', 'week_before']);
  assert.equal(ev.cost, 12.5);
  let rem = (await t.env.DB.prepare('SELECT kind, body FROM zdravko_reminders WHERE record_id = ? ORDER BY fire_at').bind(ev.id).all()).results;
  // týždeň pred je už v minulosti
  assert.deepEqual(rem.map((r) => r.kind), ['day_before', 'hour_before']);
  assert.match(rem[0].body, /^Pediatrička \/ pediater – zajtra o \d\d:\d\d$/);

  // presun o týždeň neskôr
  await api.saveEvent(m.id, { ...ev, eventAt: inHours(30 + 24 * 7) });
  rem = (await t.env.DB.prepare('SELECT kind FROM zdravko_reminders WHERE record_id = ? ORDER BY fire_at').bind(ev.id).all()).results;
  assert.deepEqual(rem.map((r) => r.kind), ['week_before', 'day_before', 'hour_before']);
  await assert.rejects(api.saveEvent(m.id, { eventType: 'doctor_visit', eventAt: at }), /podtyp/);

  const overview = (await u.api.getFamily()).overview.zdravko;
  assert.equal(overview.upcoming, 1);

  // cron pošle pripomienku, keď nastane čas (a len raz)
  await t.env.DB.prepare("INSERT INTO push_subscriptions (endpoint, email, p256dh, auth, created_at) VALUES ('https://push.example/z2', 'z2@example.com', 'x', 'y', '')").run();
  const later = new Date(Date.now() + (30 + 24 * 7 - 23) * 3600000); // po pripomienke „deň pred“
  await sendZdravkoReminders(t.env.DB, later);
  const sent = (await t.env.DB.prepare("SELECT kind, sent_at FROM zdravko_reminders WHERE record_id = ? ORDER BY fire_at").bind(ev.id).all()).results;
  assert.equal(sent[0].sent_at, 'missed'); // týždeň pred – zmeškaná o viac ako 6 h
  assert.notEqual(sent[1].sent_at, '');
  assert.equal(sent[2].sent_at, '');

  // vymazanie člena zmaže aj jeho záznamy a pripomienky
  await api.deleteMember(m.id);
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM zdravko_reminders WHERE record_id = ?').bind(ev.id).first()).n, 0);
});

test('miery dieťaťa a „nastaviť ako aktuálne“', async () => {
  const { householdId, api } = await family('z3@example.com');
  const m = await api.saveMember(householdId, { name: 'Bábo', birthDate: '2026-01-01', isChild: true });
  const x = await api.saveMeasurement(m.id, { measuredAt: '2026-10-01', weight: 7.85, height: 68, head: 43 });
  await assert.rejects(api.saveMeasurement(m.id, { measuredAt: '2026-10-01' }), /aspoň jednu/);
  const updated = await api.setCurrentMeasurement(x.id);
  assert.equal(updated.weight, 7.85);
  assert.equal(updated.height, 68);
  await api.saveMeasurement(m.id, { id: x.id, measuredAt: '2026-10-02', weight: 8 });
  const data = await api.getData(householdId);
  assert.deepEqual(data.measurements.map((y) => [y.measuredAt, y.weight, y.height]), [['2026-10-02', 8, null]]);
  await api.deleteMeasurement(x.id);
  assert.equal((await api.getData(householdId)).measurements.length, 0);
});

test('časy zo starého Zdravka (miestny čas aj UTC)', () => {
  assert.equal(dartToUtc('2025-12-28T14:30:00.000'), '2025-12-28T13:30:00.000Z'); // zima +1
  assert.equal(dartToUtc('2025-07-01T08:00:00.123456'), '2025-07-01T06:00:00.123Z'); // leto +2
  assert.equal(dartToUtc('2025-07-01T00:00:00.000Z'), '2025-07-01T00:00:00.000Z');
  assert.equal(dartToUtc('nie'), '');
  assert.equal(dartToYmd('2019-04-03T00:00:00.000'), '2019-04-03');
  assert.equal(dartToYmd('2025-07-01T23:30:00.000Z'), '2025-07-02');
});

test('mapovanie Firestore: záznamy bez člena a vymazaných členov', () => {
  const doc = (id, data) => ({ id, path: ['x', id], data });
  const one = mapZdravko('H', 'a@b.c', {
    members: [doc('1', { name: 'Janko', dateOfBirth: '2020-02-02T00:00:00.000', isChild: true, weight: 15 })],
    records: [
      doc('100_temp', { type: 'temperature', timestamp: '2025-12-28T14:30:00.000', temperature: 38.2 }), // bez memberId
      doc('101_med', { type: 'medicine', memberId: '1', timestamp: '2025-12-28T14:31:00.000', medicineName: 'Ibuprofen', dosage: '5 ml', substanceId: 'ibuprofen' }),
      doc('102_rest', { type: 'rest', memberId: '1', timestamp: '2025-12-28T14:32:00.000', method: 'rest_sprcha', durationMinutes: 30 }),
      doc('103', { type: 'calendar_event', memberId: '1', timestamp: '2025-12-29T00:00:00.000Z', eventType: 'vaccination', subtype: 'Ovčie kiahne', appointmentTime: '2026-01-05T09:15:00.000', reminders: ['day_before'], cost: 20 }),
      doc('104', { type: 'temperature', memberId: 'vymazany', timestamp: '2025-12-28T10:00:00.000', temperature: 37 }),
    ],
    measurements: [doc('200', { memberId: '1', date: '2025-03-01T14:22:10.123456', weight: 12.5, height: 90 })],
  });
  assert.equal(one.members[0].birth_date, '2020-02-02');
  assert.equal(one.records.length, 4);
  assert.equal(one.records[0].member_id, 'fb-1'); // jediný člen dostane aj záznamy bez memberId
  assert.equal(one.records[2].duration_hours, 0.5);
  assert.equal(one.records[3].event_at, '2026-01-05T08:15:00.000Z');
  assert.equal(one.records[3].reminders, '["day_before"]');
  assert.equal(one.measurements[0].measured_at, '2025-03-01');
  assert.equal(one.skipped, 1);
});

test('prenos z Firebase do rodiny', async () => {
  const { householdId, api } = await family('fbz@example.com');
  const keys = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
  t.env.FIREBASE_ZDRAVKO_SA = JSON.stringify({
    project_id: 'zdravko-test',
    client_email: 'x@zdravko-test.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\n' + pkcs8 + '\n-----END PRIVATE KEY-----\n',
  });
  const S = (v) => ({ stringValue: v });
  const doc = (path, fields) => ({ name: 'projects/zdravko-test/databases/(default)/documents/' + path, fields });
  const future = new Date(Date.now() + 3 * 86400000).toISOString();
  t.env.TEST_FETCH = async (url, init = {}) => {
    url = String(url);
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'T' });
    if (url.includes('accounts:lookup')) return Response.json({ users: [{ localId: 'UID' }] });
    if (url.includes('/users/UID/family_members?')) {
      return Response.json({ documents: [doc('users/UID/family_members/1', { name: S('Janko'), dateOfBirth: S('2020-02-02T00:00:00.000'), isChild: { booleanValue: true } })] });
    }
    if (url.includes('/users/UID/medical_records?')) {
      if (!url.includes('pageToken')) {
        return Response.json({
          documents: [doc('users/UID/medical_records/1_temp', { type: S('temperature'), memberId: S('1'), timestamp: S('2025-12-28T14:30:00.000'), temperature: { doubleValue: 38.5 } })],
          nextPageToken: 'P2',
        });
      }
      return Response.json({
        documents: [doc('users/UID/medical_records/2', { type: S('calendar_event'), memberId: S('1'), timestamp: S(future), eventType: S('doctor_visit'), subtype: S('Zubár'), appointmentTime: S(future), reminders: { arrayValue: { values: [S('day_before')] } } })],
      });
    }
    if (url.includes('/users/UID/child_measurements?')) return Response.json({});
    throw new Error('neočakávané ' + url);
  };
  try {
    const res = await api.importFirebase(householdId);
    assert.deepEqual([res.members, res.records, res.measurements, res.skipped], [1, 2, 0, 0]);
    const again = await api.importFirebase(householdId);
    assert.equal(again.records, 2);
    const data = await api.getData(householdId);
    assert.equal(data.members.length, 1);
    assert.equal(data.records.length, 2);
    const rem = (await t.env.DB.prepare("SELECT kind FROM zdravko_reminders WHERE record_id = 'fb-2' AND sent_at = ''").all()).results;
    assert.deepEqual(rem.map((r) => r.kind), ['day_before']); // nezdvojí sa
  } finally {
    delete t.env.TEST_FETCH;
    delete t.env.FIREBASE_ZDRAVKO_SA;
  }
});

test('upozornenie na nameranú teplotu a podaný liek', () => {
  const m = { id: 'm1', name: 'Adam' };
  const at = '2026-10-24T12:30:00.000Z';
  const temp = (t) => ({ type: 'temperature', temperature: t });
  assert.deepEqual(recordMessage('Jana', m, at, temp(38.6), null), {
    title: '🔴 Adam: 38,6 °C',
    body: 'Jana zmeral(a) teplotu · ' + localTime(at),
    tag: 'temperature-m1',
  });
  assert.equal(recordMessage('Jana', m, at, temp(37.8), null).title, '🟠 Adam: 37,8 °C');
  assert.equal(recordMessage('Jana', m, at, temp(36.6), null).title, '🌡️ Adam: 36,6 °C');
  // liek aj s teplotou = jedno upozornenie
  const med = { medicine_name: 'Ibuprofen', dosage: '5 ml' };
  assert.deepEqual(recordMessage('Jana', m, at, temp(39), med), {
    title: '💊 Jana podal(a) Ibuprofen 5 ml',
    body: 'Adam · 39 °C · ' + localTime(at),
    tag: 'medicine-m1',
  });
  assert.equal(recordMessage('Jana', m, at, null, null), null); // len fyzikálna metóda
});

test('dávkovanie: časy v Bratislave aj cez zmenu času, ďalšia dávka', () => {
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(iso(zonedMs('2026-07-01', '08:00')), '2026-07-01T06:00:00.000Z');
  assert.equal(iso(zonedMs('2026-12-01', '08:00')), '2026-12-01T07:00:00.000Z');
  assert.equal(iso(zonedMs('2026-03-29', '08:00')), '2026-03-29T06:00:00.000Z'); // deň zmeny na letný čas
  assert.equal(iso(zonedMs('2026-10-25', '20:00')), '2026-10-25T19:00:00.000Z'); // a späť
  const course = { times: JSON.stringify(['20:00', '08:00']), start_date: '2026-12-01', end_date: '2026-12-02' };
  assert.equal(iso(nextDoseMs(course, Date.parse('2026-11-20T10:00:00Z'))), '2026-12-01T07:00:00.000Z'); // ešte nezačalo
  assert.equal(iso(nextDoseMs(course, Date.parse('2026-12-01T07:00:00Z'))), '2026-12-01T19:00:00.000Z');
  assert.equal(iso(nextDoseMs(course, Date.parse('2026-12-01T20:00:00Z'))), '2026-12-02T07:00:00.000Z');
  assert.equal(nextDoseMs(course, Date.parse('2026-12-02T19:00:00Z')), null); // posledná dávka prešla
  assert.equal(iso(nextDoseMs({ ...course, end_date: '' }, Date.parse('2027-02-10T12:00:00Z'))), '2027-02-10T19:00:00.000Z');
});

test('dávkovanie lieku: uloženie, podaná dávka, pripomienky cronom, ukončenie', async () => {
  const { householdId, api } = await family('z5@example.com');
  const m = await api.saveMember(householdId, { name: 'Ninka', birthDate: '2020-02-02' });
  const course = await api.saveCourse(m.id, {
    medicineName: 'Amoksiklav 457 mg/5 ml',
    dosage: '5 ml',
    times: ['20:00', '08:00', '14:00'],
    startDate: todayYmd(),
    days: 7,
    notes: 'po jedle',
  });
  assert.deepEqual(course.times, ['08:00', '14:00', '20:00']);
  assert.ok(Date.parse(course.nextAt) > Date.now());
  assert.equal(course.endDate > course.startDate, true);
  assert.equal((await api.getData(householdId)).courses.length, 1);

  await assert.rejects(api.saveCourse(m.id, { medicineName: '', times: ['08:00'], startDate: todayYmd() }), /Vyber liek/);
  await assert.rejects(api.saveCourse(m.id, { medicineName: 'X', times: [], startDate: todayYmd() }), /koľkokrát denne/);
  await assert.rejects(api.saveCourse(m.id, { medicineName: 'X', times: ['8:00'], startDate: todayYmd() }), /HH:MM/);
  await assert.rejects(api.saveCourse(m.id, { medicineName: 'X', times: ['08:00', '08:00'], startDate: todayYmd() }), /rovnakom čase/);
  await assert.rejects(api.saveCourse(m.id, { medicineName: 'X', times: ['08:00'], startDate: '2020-01-01', days: 3 }), /skončilo/);
  await assert.rejects(api.saveCourse(m.id, { medicineName: 'X', times: ['08:00'], startDate: todayYmd(), days: 0 }), /od 1 do/);

  // podaná dávka z dávkovania (ibuprofen) – bez pripomienok striedania liekov proti horúčke
  const ibu = await api.saveCourse(m.id, { medicineName: 'Nurofen', substanceId: 'ibuprofen', dosage: '5 ml', times: ['08:00'], startDate: todayYmd(), days: null });
  assert.equal(ibu.endDate, '');
  const [rec] = await api.addRecords(m.id, { recordedAt: new Date().toISOString(), medicine: { name: 'Nurofen', dosage: '5 ml', substanceId: 'ibuprofen', courseId: ibu.id } });
  assert.equal(rec.courseId, ibu.id);
  assert.equal((await t.env.DB.prepare('SELECT COUNT(*) AS n FROM zdravko_reminders WHERE record_id = ?').bind(rec.id).first()).n, 0);
  await assert.rejects(api.addRecords(m.id, { recordedAt: new Date().toISOString(), medicine: { name: 'X', courseId: 'nie' } }), /Dávkovanie neexistuje/);

  // cron: dávka, ktorej čas nastal, sa pripomenie a dávkovanie sa posunie na ďalšiu
  const due = new Date(Date.now() - 5 * 60000).toISOString();
  await t.env.DB.prepare('UPDATE zdravko_courses SET next_at = ? WHERE id = ?').bind(due, course.id).run();
  await sendZdravkoReminders(t.env.DB, new Date());
  const row = await t.env.DB.prepare('SELECT next_at, followup_at, followup_dose FROM zdravko_courses WHERE id = ?').bind(course.id).first();
  assert.ok(Date.parse(row.next_at) > Date.now());
  // nikto dávku nezapísal → o pol hodiny od jej času pripomienka znova, potom každú pol hodinu, najviac 6-krát
  assert.equal(row.followup_dose, due);
  assert.equal(row.followup_at, new Date(Date.parse(due) + 30 * 60000).toISOString());
  const followup = () => t.env.DB.prepare('SELECT followup_at, followup_count FROM zdravko_courses WHERE id = ?').bind(course.id).first();
  const far = new Date(Date.now() + 12 * 3600000).toISOString(); // ďalšia dávka ďaleko (test nezávisí od hodiny)
  await t.env.DB.prepare('UPDATE zdravko_courses SET next_at = ? WHERE id = ?').bind(far, course.id).run();
  await sendZdravkoReminders(t.env.DB, new Date(Date.now() + 10 * 60000)); // ešte nie
  assert.deepEqual({ ...(await followup()) }, { followup_at: new Date(Date.parse(due) + 30 * 60000).toISOString(), followup_count: 0 });
  const at = (i) => new Date(Date.parse(due) + i * 30 * 60000 + 60000); // tesne po i-tej polhodine
  for (let i = 1; i <= 5; i++) {
    await sendZdravkoReminders(t.env.DB, at(i));
    assert.deepEqual({ ...(await followup()) }, { followup_at: new Date(Date.parse(due) + (i + 1) * 30 * 60000).toISOString(), followup_count: i });
  }
  await sendZdravkoReminders(t.env.DB, at(6)); // 6. opakovanie je posledné
  assert.equal((await followup()).followup_at, '');
  await sendZdravkoReminders(t.env.DB, at(7));
  assert.equal((await followup()).followup_at, '');

  // opakovanie sa skončí pred časom ďalšej dávky
  await t.env.DB.prepare("UPDATE zdravko_courses SET followup_at = ?, followup_dose = ?, followup_count = 0, next_at = ? WHERE id = ?")
    .bind(new Date(Date.parse(due) + 30 * 60000).toISOString(), due, new Date(Date.parse(due) + 80 * 60000).toISOString(), course.id).run();
  await sendZdravkoReminders(t.env.DB, at(1));
  assert.equal((await followup()).followup_count, 1); // o 60 min ešte áno (ďalšia dávka o 80 min)
  await sendZdravkoReminders(t.env.DB, at(2));
  assert.equal((await followup()).followup_at, ''); // o 90 min už nie

  // zapísaná dávka → opakovaná pripomienka nepríde
  const due2 = new Date(Date.now() - 5 * 60000).toISOString();
  await t.env.DB.prepare('UPDATE zdravko_courses SET next_at = ? WHERE id = ?').bind(due2, ibu.id).run();
  await sendZdravkoReminders(t.env.DB, new Date());
  assert.equal((await t.env.DB.prepare('SELECT followup_at FROM zdravko_courses WHERE id = ?').bind(ibu.id).first()).followup_at, '');

  // úprava (napr. iné časy) prepočíta ďalšiu dávku; ukončenie ju zruší
  const edited = await api.saveCourse(m.id, { ...course, times: ['09:00', '21:00'] });
  assert.deepEqual(edited.times, ['09:00', '21:00']);
  const stopped = await api.stopCourse(course.id);
  assert.equal(stopped.nextAt, '');
  assert.notEqual(stopped.stoppedAt, '');

  // vymazanie dávkovania nechá podané dávky ako obyčajné lieky; vymazanie člena zmaže dávkovania
  await api.deleteCourse(ibu.id);
  assert.equal((await api.getData(householdId)).records.find((r) => r.id === rec.id).courseId, '');
  await api.deleteMember(m.id);
  assert.equal((await api.getData(householdId)).courses.length, 0);
});

test('dávkovanie: upozornenie so všetkými údajmi o dávke', () => {
  assert.equal(doseText('5 ml'), '5 ml');
  assert.equal(doseText('1 tbl'), '1 tableta');
  assert.equal(doseText('0.5 tbl'), '0,5 tablety');
  assert.equal(doseText('10 kvp'), '10 kvapiek');
  assert.equal(doseText('2 čípok'), '2 čípky');
  const course = {
    id: 'c1', member_name: 'Elena', medicine_name: 'Amoksiklav 457 mg/5 ml', dosage: '5 ml', notes: 'po jedle',
    times: JSON.stringify(['08:00', '14:00', '20:00']), start_date: '2026-11-15', end_date: '2026-11-21',
  };
  const msg = doseMessage(course, '2026-11-17T13:00:00.000Z'); // 14:00 v Bratislave
  assert.equal(msg.title, '💊 Elena: Amoksiklav 457 mg/5 ml · 5 ml');
  assert.equal(msg.body, [
    'Podaj: 5 ml – Amoksiklav 457 mg/5 ml',
    'Čas: 14:00 · 2. dávka z 3 dnes',
    'Liečba: deň 3/7 (do 21. 11.)',
    'Rozpis: 3× denne – 8:00, 14:00, 20:00',
    'Ďalšia dávka: 20:00',
    'Poznámka: po jedle',
  ].join('\n'));
  const late = doseMessage(course, '2026-11-21T19:00:00.000Z', 1); // posledná dávka, nezapísaná
  assert.match(late.title, /^⏰ Ešte nepodané \(1\/6\) – Elena/);
  assert.match(doseMessage(course, '2026-11-21T19:00:00.000Z', 2).title, /^⏰ Ešte nepodané \(2\/6\) – Elena/);
  assert.match(late.body, /^⏰ Dávka z 20:00 ešte nie je zapísaná/);
  assert.match(late.body, /Toto je posledná dávka liečby/);
  assert.match(doseMessage(course, '2026-11-17T19:00:00.000Z').body, /Ďalšia dávka: zajtra 8:00/);
});

test('doplnok výživy: upozornenie len mne, zelené, ráno s jedlom, najviac 2 opakovania', async () => {
  const { householdId, api } = await family('supp@example.com', 'supp2@example.com');
  const m = await api.saveMember(householdId, { name: 'Ivka', birthDate: '2019-04-04', weight: 20 });
  for (const [ep, email] of [['s1', 'supp@example.com'], ['s2', 'supp2@example.com']]) {
    await t.env.DB.prepare("INSERT INTO push_subscriptions (endpoint, email, p256dh, auth, created_at) VALUES (?, ?, 'x', 'y', '')").bind('https://push.example/' + ep, email).run();
  }
  const supp = await api.saveCourse(m.id, {
    kind: 'supplement', medicineName: 'DeVit Forte 1500 IU kvapky', dosage: '1 kvp', times: ['08:00'], meal: 'with', startDate: todayYmd(), days: null,
  });
  assert.equal(supp.kind, 'supplement');
  assert.equal(supp.meal, 'with');
  assert.equal(supp.notifyTo, 'supp@example.com'); // doplnok predvolene len mne
  assert.equal(supp.substanceId, '');
  const row = await t.env.DB.prepare('SELECT * FROM zdravko_courses WHERE id = ?').bind(supp.id).first();
  assert.deepEqual((await courseRecipients(t.env.DB, row)).map((r) => r.email), ['supp@example.com']);
  // skúšobná pripomienka: rovnakí príjemcovia ako z cronu
  const probe = await api.testCourse(supp.id);
  assert.deepEqual(probe.targets, ['supp@example.com']);
  assert.deepEqual(probe.withPush, ['supp@example.com']);
  assert.deepEqual(probe.times, ['08:00']);

  // celej rodine / liek predvolene celej rodine / liek len mne
  const all = await api.saveCourse(m.id, { ...supp, notify: 'all' });
  assert.equal(all.notifyTo, '');
  const allRow = await t.env.DB.prepare('SELECT * FROM zdravko_courses WHERE id = ?').bind(supp.id).first();
  assert.deepEqual((await courseRecipients(t.env.DB, allRow)).map((r) => r.email).sort(), ['supp2@example.com', 'supp@example.com']);
  const drug = await api.saveCourse(m.id, { medicineName: 'Amoksiklav', times: ['08:00'], startDate: todayYmd(), days: 5 });
  assert.equal(drug.kind, 'drug');
  assert.equal(drug.notifyTo, '');
  assert.equal((await api.saveCourse(m.id, { ...drug, notify: 'me' })).notifyTo, 'supp@example.com');
  await api.saveCourse(m.id, { ...supp, notify: 'me' });

  // nezapísaný doplnok sa pripomenie znova najviac 2-krát
  const due = new Date(Date.now() - 5 * 60000).toISOString();
  await t.env.DB.prepare('UPDATE zdravko_courses SET next_at = ? WHERE id = ?').bind(due, supp.id).run();
  await sendZdravkoReminders(t.env.DB, new Date());
  const far = new Date(Date.now() + 20 * 3600000).toISOString();
  await t.env.DB.prepare('UPDATE zdravko_courses SET next_at = ? WHERE id = ?').bind(far, supp.id).run();
  const followup = () => t.env.DB.prepare('SELECT followup_at, followup_count FROM zdravko_courses WHERE id = ?').bind(supp.id).first();
  const at = (i) => new Date(Date.parse(due) + i * 30 * 60000 + 60000);
  await sendZdravkoReminders(t.env.DB, at(1));
  assert.equal((await followup()).followup_count, 1);
  await sendZdravkoReminders(t.env.DB, at(2));
  assert.equal((await followup()).followup_at, ''); // 2. opakovanie je posledné
});

test('doplnok výživy: text upozornenia', () => {
  assert.equal(dayPart('07:30'), 'ráno');
  assert.equal(dayPart('12:30'), 'na obed');
  assert.equal(dayPart('19:00'), 'večer');
  assert.equal(dayPart('21:30'), 'pred spaním');
  const course = {
    id: 's1', kind: 'supplement', meal: 'with', member_name: 'Roman', medicine_name: 'DeVit Forte 1500 IU kvapky', dosage: '1 kvp', notes: '',
    times: JSON.stringify(['08:00']), start_date: '2026-11-15', end_date: '',
  };
  const msg = doseMessage(course, '2026-11-17T07:00:00.000Z'); // 8:00 v Bratislave
  assert.equal(msg.title, '🌿 Doplnok – Roman: DeVit Forte 1500 IU kvapky · 1 kvapka');
  assert.equal(msg.icon, '/icons/zdravko-doplnok/icon-192.png');
  assert.equal(msg.body, ['Užiť: 1 kvapka – DeVit Forte 1500 IU kvapky', 'Kedy: ráno 08:00 · s jedlom'].join('\n'));
  const two = doseMessage({ ...course, times: JSON.stringify(['08:00', '19:00']), meal: 'empty' }, '2026-11-17T07:00:00.000Z', 1);
  assert.match(two.title, /^⏰ Ešte neužité \(1\/2\) – Roman/);
  assert.match(two.body, /Rozpis: 2× denne – ráno 8:00, večer 19:00/);
  assert.match(two.body, /Kedy: ráno 08:00 · nalačno/);
  assert.match(two.body, /Ďalšia dávka: 19:00/);
});

test('záznam zapísaný bez internetu: opakované odoslanie s clientId sa neuloží dvakrát', async () => {
  const { householdId, api } = await family('offline@example.com');
  const m = await api.saveMember(householdId, { name: 'Ferko', birthDate: '2022-03-01' });
  const clientId = '0b7c2c1e-5a8f-4d2e-9f00-1234567890ab';
  const given = new Date(Date.now() - 2 * 3600000).toISOString(); // podané pred 2 h, odoslané až teraz
  const data = { clientId, recordedAt: given, temperature: 38.9, medicine: { name: 'Paracetamol', dosage: '5 ml', substanceId: 'paracetamol' } };
  const first = await api.addRecords(m.id, data);
  assert.deepEqual(first.map((r) => r.id), [clientId + '-t', clientId + '-m']);
  assert.equal(first[1].recordedAt, given);
  const second = await api.addRecords(m.id, data);
  assert.deepEqual(second, first);
  const recs = (await api.getData(householdId)).records.filter((r) => r.memberId === m.id);
  assert.equal(recs.length, 2);
  // pripomienka „o 4 h“ ešte platí, staré (už minulé) sa nevytvárajú
  const rem = (await t.env.DB.prepare('SELECT kind FROM zdravko_reminders WHERE record_id = ?').bind(clientId + '-m').all()).results;
  assert.deepEqual(rem.map((r) => r.kind), ['alt_4h', 'alt_6h']);
  // neplatné clientId sa ignoruje – záznam dostane bežné id
  const [plain] = await api.addRecords(m.id, { clientId: 'x', recordedAt: given, temperature: 37 });
  assert.notEqual(plain.id, 'x-t');
});
