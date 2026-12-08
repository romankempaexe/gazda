// Kalkulačka liekov na teplotu (public/zdravko/fever.js) – výsledky rovnaké ako na https://bezpecnadavka.sk/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL('../public/zdravko/fever.js', import.meta.url), 'utf8'), ctx);
const { calculateDose, describe } = ctx.window.ZDRAVKO_FEVER;

const calc = (medicine, formulation, weightKg, strength, ageYears) =>
  calculateDose({
    weightKg,
    medicine,
    formulation,
    ageYears,
    concentrationMgPerMl: formulation === 'suspension' ? strength : undefined,
    suppositoryStrengthMg: formulation === 'suppository' ? strength : undefined,
    tabletStrengthMg: formulation === 'tablet' ? strength : undefined,
  });
const plain = (o) => JSON.parse(JSON.stringify(o));

test('paracetamol sirup 24 mg/ml – 15 mg/kg, max 60 mg/kg/deň, 4 dávky', () => {
  const r = calc('paracetamol', 'suspension', 12, 24);
  assert.deepEqual(plain(r), {
    doseMg: 180, doseMl: 7.5, minIntervalHours: 6, maxIntervalHours: 8, maxPerDayMg: 720, maxDosesPerDay: 4,
    warnings: ['Vždy používajte odmeriacie zariadenie priložené k lieku.'], isValid: true,
  });
  assert.equal(calc('paracetamol', 'suspension', 10, 24).doseMl, 6.25);
  assert.equal(calc('paracetamol', 'suspension', 7.3, 24).doseMl, 4.58); // 110 mg / 24
  const d = describe(r);
  assert.equal(d.dose, '7,5 ml');
  assert.equal(d.detail, '(180 mg)');
  assert.equal(d.frequency, 'Každých 6–8 hodín');
  assert.equal(d.maxDoses, 'Maximum 4 dávok denne');
  assert.deepEqual(plain(d.record), { amount: 7.5, unit: 'ml' });
});

test('paracetamol – strop 4000 mg denne', () => {
  const r = calc('paracetamol', 'suspension', 70, 24);
  assert.equal(r.doseMg, 1050);
  assert.equal(r.doseMl, 43.75);
  assert.equal(r.maxPerDayMg, 4000);
  assert.deepEqual(plain(r.warnings), [
    'Maximálna denná dávka je obmedzená na 4000mg bez ohľadu na hmotnosť.',
    'Dôležité: Neprekračujte 4 dávok za 24 hodín.',
  ]);
});

test('ibuprofen sirup – 10 mg/kg, max 30 mg/kg/deň (vždy upozornenie na 4 dávky)', () => {
  const r = calc('ibuprofen', 'suspension', 12, 20);
  assert.equal(r.doseMg, 120);
  assert.equal(r.doseMl, 6);
  assert.equal(r.maxPerDayMg, 360);
  assert.equal(r.maxDosesPerDay, 4);
  assert.deepEqual(plain(r.warnings), ['Dôležité: Neprekračujte 4 dávok za 24 hodín.']);
  assert.equal(calc('ibuprofen', 'suspension', 12, 40).doseMl, 3);
  assert.equal(calc('ibuprofen', 'suspension', 7.3, 20).doseMl, 3.65);
  assert.equal(calc('ibuprofen', 'suspension', 300, 20).maxPerDayMg, 2400);
});

test('čípky – zaokrúhlenie na polovice', () => {
  let r = calc('paracetamol', 'suppository', 8, 100); // 120 mg → 1,2 → 1
  assert.equal(r.suppositoryCount, 1);
  assert.deepEqual(plain(r.warnings), ['Dodržujte pokyny na vkladanie čípkov podľa príbalového letáku.']);
  assert.equal(describe(r).dose, '1 čípok');
  assert.equal(describe(r).detail, '(100mg  = 120 mg)');

  r = calc('paracetamol', 'suppository', 4, 100); // 60 mg → ½
  assert.equal(r.suppositoryCount, 0.5);
  assert.deepEqual(plain(r.warnings), ['Čípok je potrebné rozdeliť na polovicu.']);
  assert.equal(describe(r).dose, '½ čípku');

  r = calc('paracetamol', 'suppository', 20, 125); // 300 mg → 2,4 → 2,5
  assert.equal(r.suppositoryCount, 2.5);
  assert.deepEqual(plain(r.warnings), ['Upozornenie: Výpočet vyžaduje 2.5 čípky. Zvážte použitie väčšej sily alebo sa poraďte s lekárom.']);

  r = calc('ibuprofen', 'suppository', 9, 60); // 90 mg → 1,5
  assert.equal(r.suppositoryCount, 1.5);
  assert.deepEqual(plain(r.warnings), [
    'Dôležité: Neprekračujte 4 dávok za 24 hodín.',
    'Upozornenie: Výpočet vyžaduje 1.5 čípku. Zvážte použitie väčšej sily alebo sa poraďte s lekárom.',
  ]);
  assert.equal(describe(r).dose, '1½ čípku');
  assert.equal(describe(r).detail, '(60mg × 1,5 = 90 mg)');
  assert.deepEqual(plain(describe(r).record), { amount: 1.5, unit: 'čípok' });
});

test('tablety', () => {
  let r = calc('paracetamol', 'tablet', 33, 500); // 495 mg → 1
  assert.equal(r.tabletCount, 1);
  assert.equal(describe(r).dose, '1 tableta');
  r = calc('paracetamol', 'tablet', 25, 125); // 375 mg → 3
  assert.equal(r.tabletCount, 3);
  assert.equal(describe(r).dose, '3 tablety');
  r = calc('ibuprofen', 'tablet', 10, 200); // 100 mg → ½
  assert.equal(r.tabletCount, 0.5);
  assert.ok(r.warnings.includes('Tabletu je potrebné rozdeliť na polovicu.'));
});

test('vek a nízka váha len upozornia, neplatná váha nie', () => {
  assert.ok(calc('ibuprofen', 'suspension', 7, 20, 0.4).warnings.includes('Upozornenie: Ibuprofén sa neodporúča pre deti mladšie ako 6 mesiacov bez lekárskeho poradenstva.'));
  assert.equal(calc('ibuprofen', 'suspension', 7, 20, 0.5).warnings.length, 1);
  assert.ok(calc('paracetamol', 'suspension', 4, 24, 1 / 12).warnings.includes('Upozornenie: Dávkovanie paracetamolu pre dojčatá mladšie ako 2 mesiace vyžaduje lekársky dohľad.'));
  const low = calc('paracetamol', 'suspension', 3, 24);
  assert.equal(low.isValid, true);
  assert.equal(low.doseMl, 1.88); // 45 mg / 24
  assert.equal(low.warnings[0], 'Upozornenie: Hmotnosť je pod odporúčaným minimom (4kg) pre paracetamol. Poraďte sa prosím s pediatrom.');
  assert.equal(calc('paracetamol', 'suspension', 0, 24).isValid, false);
});
