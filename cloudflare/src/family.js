// Family Grid – spoločná časť pre všetky podaplikácie (Gazda, Nákupy, Zdravko, Skládko, QuickStash, Financie):
// kto je prihlásený, jeho rodiny (= domácnosti z Gazdy), naposledy otvorená
// podaplikácia a krátky prehľad na dlaždice rozcestníka.

import { getHouseholds } from './api.js';
import { ALL, AppError, requireText } from './domain.js';

export const APPS = ['gazda', 'nakupy', 'zdravko', 'skladko', 'quickstash', 'financie', 'kontakty', 'gym'];

/** Člen rodiny (domácnosti)? Inak chyba 403. Spoločné pre Zdravka, Skládko, QuickStash a Financie. */
export async function requireFamilyMember(c, householdId) {
  const member = await c.db
    .prepare('SELECT * FROM members WHERE household_id = ? AND email = ?')
    .bind(String(householdId ?? ''), c.email)
    .first();
  if (!member) throw new AppError('K tejto rodine nemáš prístup.', 403);
  return member;
}

/** Údaje pre rozcestník: používateľ, rodiny, posledná podaplikácia a prehľad dlaždíc. */
export async function getFamily(c) {
  const res = await getHouseholds(c);
  const [user, gazda, skladko, zdravko, quickstash, financie, nakupy, kontakty, gym] = await c.db.batch([
    c.db.prepare('SELECT last_app, last_household_id FROM users WHERE email = ?').bind(c.email),
    // Gazda: moje domáce práce (aj spoločné) na dnes a po termíne – ako „Môj rozpis“ (nákupy sú v Nákupoch).
    c.db
      .prepare(
        `SELECT SUM(c.due_date = ?1) AS today, SUM(c.due_date < ?1) AS overdue
         FROM cinnosti c JOIN members m ON m.household_id = c.household_id AND m.email = ?2
         WHERE c.kind <> 'nakup' AND c.due_date <> '' AND c.due_date <= ?1 AND (c.assigned_to = ?2 OR c.assigned_to = '${ALL}')`
      )
      .bind(c.today, c.email),
    // Skládko: počet vecí, koľko dochádza a koľkým končí trvanlivosť (do 7 dní alebo už prešla).
    c.db
      .prepare(
        `SELECT COUNT(*) AS items, SUM(i.min_qty > 0 AND i.quantity <= i.min_qty) AS low,
                SUM(i.expiration_date <> '' AND i.expiration_date <= date(?1, '+7 days')) AS expiring
         FROM skladko_items i JOIN members m ON m.household_id = i.household_id AND m.email = ?2`
      )
      .bind(c.today, c.email),
    // Zdravko: najbližšia udalosť (lekár, vyšetrenie, očkovanie) od teraz.
    c.db
      .prepare(
        `SELECT COUNT(*) AS upcoming, MIN(r.event_at) AS next_at FROM zdravko_records r
         JOIN members m ON m.household_id = r.household_id AND m.email = ?2
         WHERE r.type = 'calendar_event' AND r.event_at >= ?1`
      )
      .bind(new Date().toISOString(), c.email),
    // QuickStash: počet položiek, ktoré používateľ vidí (spoločné a jeho súkromné).
    c.db
      .prepare(
        `SELECT COUNT(*) AS entries FROM quickstash_entries q
         JOIN members m ON m.household_id = q.household_id AND m.email = ?1
         WHERE q.owner_email = '' OR q.owner_email = ?1`
      )
      .bind(c.email),
    // Financie: príjmy a výdavky zvolenej rodiny (inak prvej) – koľko mesačne zostáva.
    c.db
      .prepare(
        `SELECT COUNT(*) AS items, SUM(CASE f.kind WHEN 'income' THEN f.amount ELSE 0 END) AS income,
                SUM(CASE f.kind WHEN 'monthly' THEN f.amount ELSE 0 END) AS monthly,
                SUM(CASE f.kind WHEN 'yearly' THEN f.amount ELSE 0 END) AS yearly
         FROM financie_items f
         WHERE f.household_id = COALESCE(
           (SELECT u.last_household_id FROM users u JOIN members m ON m.household_id = u.last_household_id AND m.email = u.email WHERE u.email = ?1),
           (SELECT household_id FROM members WHERE email = ?1 ORDER BY rowid LIMIT 1))`
      )
      .bind(c.email),
    // Nákupy: koľko vecí treba ešte kúpiť (nákupy sú spoločné pre celú rodinu) a kto práve nakupuje.
    c.db
      .prepare(
        `SELECT COUNT(DISTINCT c.id) AS lists,
                (SELECT COUNT(*) FROM polozky p WHERE p.cinnost_id IN (
                   SELECT c2.id FROM cinnosti c2 JOIN members m2 ON m2.household_id = c2.household_id AND m2.email = ?1
                   WHERE c2.kind = 'nakup')
                   AND p.done = 0 AND p.missing = 0) AS open,
                MAX(CASE WHEN c.shopping_by <> '' AND c.shopping_by <> ?1 THEN c.shopping_by ELSE '' END) AS shopping_by
         FROM cinnosti c JOIN members m ON m.household_id = c.household_id AND m.email = ?1
         WHERE c.kind = 'nakup'`
      )
      .bind(c.email),
    // Kontakty: počet kontaktov zvolenej rodiny (inak prvej).
    c.db
      .prepare(
        `SELECT COUNT(*) AS contacts FROM kontakty_entries k
         WHERE k.household_id = COALESCE(
           (SELECT u.last_household_id FROM users u JOIN members m ON m.household_id = u.last_household_id AND m.email = u.email WHERE u.email = ?1),
           (SELECT household_id FROM members WHERE email = ?1 ORDER BY rowid LIMIT 1))`
      )
      .bind(c.email),
    // GYM: moje tréningy – posledný odcvičený, počet za 7 dní a či mám pripravený plán (osobné, nie rodinné).
    c.db
      .prepare(
        `SELECT MAX(CASE WHEN status = 'done' THEN day END) AS last_day,
                SUM(status = 'done' AND day > date(?1, '-7 days')) AS week,
                SUM(status = 'open' AND day = ?1) AS ready
         FROM gym_workouts WHERE email = ?2`
      )
      .bind(c.today, c.email),
  ]);
  const u = user.results[0] || {};
  const n = nakupy.results[0] || {};
  const g = gazda.results[0] || {};
  const k = skladko.results[0] || {};
  const z = zdravko.results[0] || {};
  const q = quickstash.results[0] || {};
  const f = financie.results[0] || {};
  const kt = kontakty.results[0] || {};
  const gy = gym.results[0] || {};
  return {
    ...res,
    lastApp: APPS.includes(u.last_app) ? u.last_app : '',
    lastHouseholdId: u.last_household_id || '',
    overview: {
      gazda: { today: g.today || 0, overdue: g.overdue || 0 },
      nakupy: { lists: n.lists || 0, open: n.open || 0, ...(n.shopping_by && { shoppingBy: n.shopping_by }) },
      skladko: { items: k.items || 0, low: k.low || 0, expiring: k.expiring || 0 },
      zdravko: { upcoming: z.upcoming || 0, nextAt: z.next_at || '' },
      quickstash: { entries: q.entries || 0 },
      // zostáva za mesiac v centoch (ročné výdavky prepočítané na mesiac)
      kontakty: { contacts: kt.contacts || 0 },
      gym: { doneToday: gy.last_day === c.today, week: gy.week || 0, ready: Boolean(gy.ready) },
      financie: f.items ? { remaining: Math.round((f.income || 0) - (f.monthly || 0) - (f.yearly || 0) / 12) } : {},
    },
  };
}

/** Zapamätá naposledy otvorenú podaplikáciu (na novom zariadení sa po prihlásení otvorí ona). */
export async function setLastApp(c, app) {
  if (!APPS.includes(app)) throw new AppError('Neznáma aplikácia.');
  await c.db.prepare('UPDATE users SET last_app = ? WHERE email = ? AND last_app <> ?').bind(app, c.email, app).run();
  return { lastApp: app };
}

/** Rodina, s ktorou pracujú všetky podaplikácie (Gazda ju otvorí, Zdravko a Skládko ukážu jej údaje). */
export async function setCurrentFamily(c, householdId) {
  await requireFamilyMember(c, householdId);
  await c.db
    .prepare('UPDATE users SET last_household_id = ? WHERE email = ? AND last_household_id <> ?')
    .bind(householdId, c.email, householdId)
    .run();
  return { householdId };
}

export async function renameFamily(c, householdId, name) {
  await requireFamilyMember(c, householdId);
  name = requireText(String(name ?? '').replace(/\s+/g, ' '), 'Zadaj názov rodiny.');
  if (name.length > 60) throw new AppError('Názov môže mať najviac 60 znakov.');
  await c.db.prepare('UPDATE households SET name = ? WHERE id = ?').bind(name, householdId).run();
  return getFamily(c);
}

/**
 * Odobratie člena z rodiny (prestane vidieť Gazdu, Zdravka, Skládko, QuickStash aj Financie tejto rodiny).
 * Zakladateľ môže odobrať kohokoľvek okrem seba, ostatní len seba (odísť z rodiny).
 */
export async function removeFamilyMember(c, householdId, email) {
  const me = await requireFamilyMember(c, householdId);
  email = String(email ?? '').trim().toLowerCase();
  const target = await c.db.prepare('SELECT * FROM members WHERE household_id = ? AND email = ?').bind(householdId, email).first();
  if (!target) throw new AppError('Tento človek v rodine nie je.', 404);
  if (target.role === 'owner') throw new AppError('Zakladateľa rodiny nemožno odobrať – rodinu môže len vymazať.', 403);
  if (email !== c.email && me.role !== 'owner') throw new AppError('Iných členov môže odobrať len zakladateľ rodiny.', 403);
  await c.db.batch([
    c.db.prepare('DELETE FROM members WHERE household_id = ? AND email = ?').bind(householdId, email),
    // jeho úlohy v Gazde ostanú nepridelené
    c.db.prepare("UPDATE cinnosti SET assigned_to = '' WHERE household_id = ? AND assigned_to = ?").bind(householdId, email),
    c.db.prepare("UPDATE users SET last_household_id = '' WHERE email = ? AND last_household_id = ?").bind(email, householdId),
    // jeho súkromné položky v QuickStashi tejto rodiny už nikto neuvidí
    c.db.prepare('DELETE FROM quickstash_entries WHERE household_id = ? AND owner_email = ?').bind(householdId, email),
    c.db.prepare('DELETE FROM quickstash_sync WHERE household_id = ? AND email = ?').bind(householdId, email),
  ]);
  return getFamily(c);
}
