import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { setup } from './helpers.js';
import { EXERCISE, EXERCISES, SLOTS, VIDEOS, imagesOf } from '../public/gym/exercises.js';
import { blockedIds, buildPlan, candidatesBySlot, cleanSettings, poolFor } from '../src/gym/api.js';

let t;
before(async () => {
  t = await setup();
});
after(() => t.dispose());

const gymOf = (u) => new Proxy({}, { get: (_, name) => (...args) => t.call(u.cookie, 'gym/' + name, ...args) });
const ids = (w) => w.exercises.map((e) => e.id);
const FULL = ['quads', 'hinge', 'chest', 'back', 'shoulders', 'core'];

/** Falošná AI: z promptu vyberie posledný cvik každej skupiny. */
const pickingAi = (extra = {}) => ({
  prompts: [],
  async run(model, input) {
    const p = input.messages[0].content;
    this.prompts.push(p);
    const exercises = [...p.matchAll(/^(\w+) \(choose \d+\): (.+)$/gm)].map((m) => ({ id: m[2].split(', ').pop().split(' ')[0], sets: 3, reps: '10', rest: 60 }));
    return { response: JSON.stringify({ title: 'Silný začiatok', note: 'Dýchaj.', exercises, ...extra }), usage: { neurons: 12 } };
  },
});

test('databáza cvikov: úplné údaje, jedinečné id a obrázky na disku', () => {
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length);
  for (const e of EXERCISES) {
    assert.ok(e.name && e.en && e.tip && e.steps.length >= 3, e.id);
    assert.ok(['gym', 'dumbbell', 'body'].includes(e.equip) && [1, 2, 3].includes(e.level), e.id);
    for (const src of imagesOf(e)) assert.ok(existsSync(new URL('../public' + src, import.meta.url)), src);
  }
  for (const id of VIDEOS) assert.ok(EXERCISE[id] && existsSync(new URL('../public/gym/video/' + id + '.mp4', import.meta.url)), id);
});

test('60 dní po sebe: každý deň celé telo a nikdy cvik zo včerajška (všetky nastavenia)', () => {
  for (const equipment of ['gym', 'dumbbell', 'body']) {
    for (const level of [1, 2, 3]) {
      for (const minutes of [30, 45, 60, 75]) {
        const settings = cleanSettings({ equipment, level, minutes });
        const days = [];
        for (let i = 0; i < 60; i++) {
          const today = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
          const plan = buildPlan(settings, candidatesBySlot(settings, days, today), null).exercises;
          const got = plan.map((e) => e.id);
          const label = [equipment, level, minutes, today].join(' ');
          for (const slot of FULL) assert.ok(got.some((id) => EXERCISE[id].slot === slot), label + ' chýba ' + slot);
          assert.equal(new Set(got).size, got.length, label);
          if (days.length) assert.deepEqual(got.filter((id) => days[0].ids.includes(id)), [], label);
          days.unshift({ day: today, ids: got });
        }
      }
    }
  }
});

test('zákaz platí pre posledný tréning aj po dňoch voľna a pre dva tréningy za deň', () => {
  const days = [{ day: '2026-01-05', ids: ['squat'] }, { day: '2026-01-03', ids: ['deadlift'] }];
  assert.deepEqual([...blockedIds(days, '2026-01-09')], ['squat']);
  assert.deepEqual([...blockedIds([{ day: '2026-01-09', ids: ['dips'] }, { day: '2026-01-08', ids: ['squat'] }], '2026-01-09')], ['dips', 'squat']);
});

test('odpoveď AI: cudzie cviky sa ignorujú, čísla sa orežú, skupinu smie vynechať len podľa poznámky', () => {
  const s = cleanSettings({ minutes: 30 });
  const cand = candidatesBySlot(s, [], '2026-01-01');
  const ai = { skip: ['quads'], exercises: [{ id: 'vymyslený' }, { id: cand.chest[1].id, sets: 50, reps: '500', rest: 9999 }, null] };
  const plan = buildPlan(s, cand, ai);
  assert.equal(plan.exercises.length, 6);
  assert.equal(plan.fromAi, 1);
  const chest = plan.exercises.find((e) => e.id === cand.chest[1].id);
  assert.deepEqual([chest.sets, chest.rest, chest.log.length], [3, 120, 3]);
  const noted = buildPlan(cleanSettings({ minutes: 30, note: 'bolí koleno' }), cand, ai);
  assert.ok(!noted.exercises.some((e) => EXERCISE[e.id].slot === 'quads'));
  assert.deepEqual(noted.skipped, ['quads']);
});

test('tréning cez AI: zápis sérií, história, neopakovanie, výmena cviku', async () => {
  const u = await t.user('gym@example.com');
  const gym = gymOf(u);
  const ai = (t.env.TEST_AI = pickingAi());
  t.env.TODAY = '2026-03-01';
  try {
    let d = await gym.getData();
    assert.deepEqual([d.open, d.history, d.total], [null, [], 0]);

    d = await gym.generate({ minutes: 45, level: 2, goal: 'muscle', equipment: 'gym', note: 'bez skákania' });
    assert.equal(d.open.source, 'ai');
    assert.equal(d.open.title, 'Silný začiatok');
    assert.equal(d.open.exercises.length, 8);
    assert.match(ai.prompts[0], /bez skákania/);
    assert.equal(d.settings.note, 'bez skákania');

    // výmena za iný cvik na tú istú skupinu
    const first = d.open.exercises[0].id;
    const options = await gym.swapOptions(d.open.id, first);
    assert.ok(options.length && !options.includes(first) && options.every((id) => EXERCISE[id].slot === EXERCISE[first].slot));
    await assert.rejects(gym.swapExercise(d.open.id, first, 'plank'), /nedá vybrať/);
    d = await gym.swapExercise(d.open.id, first, options[0]);
    assert.equal(d.open.exercises[0].id, options[0]);

    // rozcvičený cvik: odcvičené série ostanú, nový dostane zvyšné
    const chest = d.open.exercises[2];
    await gym.saveProgress(d.open.id, { [chest.id]: chest.log.map((s, i) => ({ done: i === 0, w: 20, r: 10 })) });
    const other2 = (await gym.swapOptions(d.open.id, chest.id))[0];
    d = await gym.swapExercise(d.open.id, chest.id, other2);
    assert.deepEqual(d.open.exercises.slice(2, 4).map((e) => [e.id, e.log.map((s) => s.done)]), [[chest.id, [true]], [other2, chest.log.slice(1).map(() => false)]]);
    await gym.saveProgress(d.open.id, { [chest.id]: [{ done: false, w: null, r: null }] });

    // bez odcvičenej série sa neukončí
    await assert.rejects(gym.finish(d.open.id, {}), /aspoň jednu/);
    const logs = Object.fromEntries(d.open.exercises.map((e) => [e.id, e.log.map(() => ({ done: true, w: '22.5', r: 10 }))]));
    await gym.saveProgress(d.open.id, logs);
    await assert.rejects(gym.swapExercise(d.open.id, d.open.exercises[1].id, (await gym.swapOptions(d.open.id, d.open.exercises[1].id))[0]), /celý odcvičený/);
    assert.deepEqual((await u.api.getFamily()).overview.gym, { doneToday: false, week: 0, ready: true });
    d = await gym.finish(d.open.id, logs);
    assert.equal(d.open, null);
    assert.equal(d.total, 1);
    assert.deepEqual(d.history[0].exercises[0].log[0], { done: true, w: 22.5, r: 10 });
    assert.deepEqual((await u.api.getFamily()).overview.gym, { doneToday: true, week: 1, ready: false });

    // na druhý deň sa AI ani neponúknu včerajšie cviky
    const yesterday = ids(d.history[0]);
    t.env.TODAY = '2026-03-02';
    d = await gym.generate(d.settings);
    assert.deepEqual(ids(d.open).filter((id) => yesterday.includes(id)), []);
    const offered = [...ai.prompts.at(-1).matchAll(/\(choose \d+\): (.+)$/gm)].flatMap((m) => m[1].split(', '));
    assert.deepEqual(offered.filter((id) => yesterday.includes(id)), []);
    for (const e of d.open.exercises) for (const id of await gym.swapOptions(d.open.id, e.id)) assert.ok(!yesterday.includes(id));

    // rozcvičený tréning ide pri novom do histórie, nezačatý sa zahodí
    const started = d.open;
    await gym.saveProgress(started.id, { [started.exercises[0].id]: [{ done: true, w: null, r: 12 }] });
    d = await gym.generate(d.settings);
    assert.equal(d.total, 2);
    assert.ok(!ids(d.open).includes(started.exercises[0].id));
    d = await gym.generate(d.settings);
    assert.equal(d.total, 2);

    // tréningy sú osobné
    const other = gymOf(await t.user('iny@example.com'));
    assert.equal((await other.getData()).total, 0);
    await assert.rejects(other.deleteWorkout(d.open.id), (e) => e.status === 404);
    await assert.rejects(other.saveProgress(d.open.id, {}), (e) => e.status === 404);
    d = await gym.deleteWorkout(d.history[0].id);
    assert.equal(d.total, 1);
  } finally {
    delete t.env.TODAY;
    delete t.env.TEST_AI;
  }
});

test('bez AI (výpadok alebo nezmysel) sa tréning zostaví náhodne', async () => {
  const gym = gymOf(await t.user('noai@example.com'));
  for (const run of [async () => { throw new Error('boom'); }, async () => ({ response: 'prepáč' })]) {
    t.env.TEST_AI = { run };
    const d = await gym.generate({ minutes: 60, equipment: 'body' });
    assert.equal(d.open.source, 'random');
    for (const slot of FULL) assert.ok(d.open.exercises.some((e) => EXERCISE[e.id].slot === slot), slot);
  }
  delete t.env.TEST_AI;
});

test('Family Grid pozná GYM; v gyme sa neponúkajú náhrady bez náčinia', async () => {
  const u = await t.user('gymivo@example.com');
  assert.deepEqual(await u.api.setLastApp('gym'), { lastApp: 'gym' });
  const manifest = await (await t.fetch('/manifest.webmanifest')).json();
  assert.ok(manifest.shortcuts.some((s) => s.url === '/gym/'));
  for (const slot of Object.keys(SLOTS)) if (!['core', 'calves'].includes(slot)) assert.ok(poolFor(slot, { equipment: 'gym', level: 2 }).every((e) => e.equip !== 'body'));
});
