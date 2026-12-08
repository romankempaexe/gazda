// Kalkulačka liekov na teplotu pre deti – rovnaká logika a výsledky ako kalkulačka
// BezpečnáDávka (https://bezpecnadavka.sk/). Čisté výpočty bez DOM, aby sa dali otestovať.
//
// Dávka = váha × mg/kg (zaokrúhlené na celé mg); sirup: ml = mg ÷ koncentrácia (2 desatinné miesta);
// čípky a tablety: počet kusov = mg ÷ sila, zaokrúhlené na polovice. Počet dávok za deň = 24 ÷ min. interval.
// Vek a nízka váha výpočet neblokujú – len pridajú upozornenie (tak ako na stránke).

(function (root) {
  const SOURCE = { name: 'BezpečnáDávka – kalkulačka dávkovania liekov proti horúčke pre deti', url: 'https://bezpecnadavka.sk/' };

  const CONFIG = {
    paracetamol: { dosePerKg: 15, minIntervalHours: 6, maxIntervalHours: 8, maxDailyDosePerKg: 60, absoluteMaxDaily: 4000, defaultConcentration: 24, minAgeMonths: 2, minWeightKg: 4 },
    ibuprofen: { dosePerKg: 10, minIntervalHours: 6, maxIntervalHours: 8, maxDailyDosePerKg: 30, absoluteMaxDaily: 2400, defaultConcentration: 20, minAgeMonths: 6, minWeightKg: 5 },
  };

  const MEDS = {
    paracetamol: {
      name: 'Paracetamol',
      genericName: 'Acetaminofén',
      brands: ['Panadol', 'Paralen'],
      concentrations: [[24, '120mg/5ml (24mg/ml) - Detská suspenzia']],
      suppositories: [[100, '100mg - Deti od 7kg'], [125, '125mg - Deti od 9kg'], [250, '250mg - Deti od 15kg'], [500, '500mg - Deti od 33kg']],
      tablets: [[125, '125mg - Paralen 125'], [500, '500mg - Paralen 500 (staršie deti/dospelí)']],
    },
    ibuprofen: {
      name: 'Ibuprofén',
      genericName: 'Ibuprofén',
      brands: ['Nurofen', 'BRUFEN'],
      concentrations: [[20, '100mg/5ml (20mg/ml) - Detská suspenzia'], [40, '200mg/5ml (40mg/ml) - Suspenzia pre deti 6+ rokov']],
      suppositories: [[60, '60mg - Dojčatá 6-12 mesiacov (5-8kg)'], [125, '125mg - Deti 1-3 roky (8-12.5kg)']],
      tablets: [[200, '200mg - Nurofen 200'], [400, '400mg - Nurofen 400 (staršie deti/dospelí)']],
    },
  };

  const FORMS = { suspension: 'Suspenzia / Sirup', suppository: 'Čípky (rektálne)', tablet: 'Tablety' };
  // zoznam síl pre formu
  const STRENGTHS = { suspension: 'concentrations', suppository: 'suppositories', tablet: 'tablets' };

  const INFO = {
    disclaimer: [
      'Kalkulačka je len na informačné účely a nie je náhradou za odbornú lekársku starostlivosť – pred podaním lieku sa poraď s pediatrom.',
      'Vyhľadaj okamžitú lekársku pomoc, ak je dieťa vážne choré alebo sa jeho stav zhoršuje.',
      'Nikdy neprekračuj odporúčané dávkovanie alebo frekvenciu.',
      'Skontroluj štítok lieku – konkrétne pokyny a kontraindikácie.',
      'Nepodávaj viac liekov s rovnakou účinnou látkou.',
    ],
    combine: 'Pri opakovanom náraste teploty nad 38,5 °C je možné paracetamol a ibuprofén striedať každé 4 hodiny. Sleduj reakciu dieťaťa a neprekračuj maximálne denné dávky jednotlivých liekov.',
    doctor: 'Kontaktuj lekára alebo pohotovosť, ak má dieťa teplotu nad 40 °C, horúčku dlhšie ako 3 dni, ťažkosti s dýchaním, silnú bolesť hlavy, stuhnutý krk, nezvyčajnú vyrážku alebo vyzerá veľmi choré napriek lieku.',
    measure: [
      'Teplotu meraj digitálnym teplomerom v podpazuší alebo v konečníku – bezkontaktné (čelné) teplomery nie sú dostatočne presné.',
      'Pri meraní v konečníku odpočítaj 0,5 °C.',
      'Pri teplote 39 °C a viac pomôže aj fyzikálne chladenie vlažnou (nie studenou) vodou; pri triaške alebo modrých perách prestaň.',
    ],
  };

  /**
   * Výpočet ako na bezpecnadavka.sk.
   * p = { weightKg, medicine: 'paracetamol'|'ibuprofen', formulation: 'suspension'|'suppository'|'tablet',
   *       ageYears?, concentrationMgPerMl?, suppositoryStrengthMg?, tabletStrengthMg? }
   */
  function calculateDose(p) {
    const { weightKg: n, medicine: d, formulation: i, ageYears: u, concentrationMgPerMl: c, suppositoryStrengthMg: m } = p;
    const x = CONFIG[d];
    const warnings = [];
    if (n <= 0 || !isFinite(n)) {
      return { doseMg: 0, minIntervalHours: x.minIntervalHours, maxIntervalHours: x.maxIntervalHours, maxPerDayMg: 0, maxDosesPerDay: 0, warnings: ['Neplatná hmotnosť. Zadajte prosím platnú hmotnosť.'], isValid: false };
    }
    if (n < x.minWeightKg) warnings.push(`Upozornenie: Hmotnosť je pod odporúčaným minimom (${x.minWeightKg}kg) pre ${d === 'paracetamol' ? 'paracetamol' : 'ibuprofén'}. Poraďte sa prosím s pediatrom.`);
    if (u !== undefined) {
      const months = 12 * u;
      if (d === 'ibuprofen' && months < x.minAgeMonths) warnings.push('Upozornenie: Ibuprofén sa neodporúča pre deti mladšie ako 6 mesiacov bez lekárskeho poradenstva.');
      if (d === 'paracetamol' && months < x.minAgeMonths) warnings.push('Upozornenie: Dávkovanie paracetamolu pre dojčatá mladšie ako 2 mesiace vyžaduje lekársky dohľad.');
    }
    const doseMg = Math.round(n * x.dosePerKg);
    let maxPerDayMg = Math.round(n * x.maxDailyDosePerKg);
    if (maxPerDayMg > x.absoluteMaxDaily) {
      maxPerDayMg = x.absoluteMaxDaily;
      warnings.push(`Maximálna denná dávka je obmedzená na ${x.absoluteMaxDaily}mg bez ohľadu na hmotnosť.`);
    }
    const maxDosesPerDay = Math.floor(24 / x.minIntervalHours);
    if (doseMg * maxDosesPerDay > maxPerDayMg) warnings.push(`Dôležité: Neprekračujte ${maxDosesPerDay} dávok za 24 hodín.`);

    let doseMl, suppositoryCount, suppositoryStrengthMg, tabletCount, tabletStrengthMg;
    if (i === 'suspension') {
      const conc = c || x.defaultConcentration;
      if (conc > 0) doseMl = parseFloat((doseMg / conc).toFixed(2));
    } else if (i === 'suppository') {
      if (m && m > 0) {
        suppositoryCount = Math.round((doseMg / m) * 2) / 2;
        suppositoryStrengthMg = m;
        if (suppositoryCount > 1) warnings.push(`Upozornenie: Výpočet vyžaduje ${suppositoryCount} ${suppositoryCount === 1.5 ? 'čípku' : 'čípky'}. Zvážte použitie väčšej sily alebo sa poraďte s lekárom.`);
        else if (suppositoryCount === 0.5) warnings.push('Čípok je potrebné rozdeliť na polovicu.');
      }
    } else if (i === 'tablet') {
      if (p.tabletStrengthMg && p.tabletStrengthMg > 0) {
        tabletCount = Math.round(2 * (doseMg / p.tabletStrengthMg)) / 2;
        tabletStrengthMg = p.tabletStrengthMg;
        if (tabletCount > 1) warnings.push(`Upozornenie: Výpočet vyžaduje ${tabletCount} tabliet. Zvážte použitie väčšej sily alebo sa poraďte s lekárom.`);
        else if (tabletCount === 0.5) warnings.push('Tabletu je potrebné rozdeliť na polovicu.');
      } else warnings.push('Zadajte silu tablety v mg.');
    }
    if (warnings.length === 0) {
      if (i === 'suspension') warnings.push('Vždy používajte odmeriacie zariadenie priložené k lieku.');
      else if (i === 'suppository') warnings.push('Dodržujte pokyny na vkladanie čípkov podľa príbalového letáku.');
      else if (i === 'tablet') warnings.push('Tablety zapite dostatočným množstvom vody a dodržujte odporúčané dávkovanie.');
    }
    return { doseMg, doseMl, suppositoryCount, suppositoryStrengthMg, tabletCount, tabletStrengthMg, minIntervalHours: x.minIntervalHours, maxIntervalHours: x.maxIntervalHours, maxPerDayMg, maxDosesPerDay, warnings, isValid: true };
  }

  // ---- zápis výsledku (ako na stránke) ----

  const dec = (v) => String(v).replace('.', ',');
  const count = (v) => (v === 0.5 ? '½' : v === 1.5 ? '1½' : dec(v));
  const suppWord = (v) => (v === 1 ? 'čípok' : v === 0.5 || v === 1.5 ? 'čípku' : v >= 5 ? 'čípkov' : 'čípky');
  const tabWord = (v) => (v === 1 ? 'tableta' : v >= 5 ? 'tabliet' : 'tablety');
  const times = (strength, v) => strength + 'mg ' + (v > 1 || v === 0.5 ? '× ' + dec(v) : '');

  /** Výsledok na zobrazenie: { dose, detail, frequency, maxDoses, record: { amount, unit } }. */
  function describe(r) {
    let dose = r.doseMg + ' mg';
    let detail = '';
    let record = null;
    if (r.doseMl) {
      dose = dec(r.doseMl) + ' ml';
      detail = '(' + r.doseMg + ' mg)';
      record = { amount: r.doseMl, unit: 'ml' };
    } else if (r.suppositoryCount) {
      dose = count(r.suppositoryCount) + ' ' + suppWord(r.suppositoryCount);
      detail = '(' + times(r.suppositoryStrengthMg, r.suppositoryCount) + ' = ' + r.doseMg + ' mg)';
      record = { amount: r.suppositoryCount, unit: 'čípok' };
    } else if (r.tabletCount) {
      dose = count(r.tabletCount) + ' ' + tabWord(r.tabletCount);
      detail = '(' + times(r.tabletStrengthMg, r.tabletCount) + ' = ' + r.doseMg + ' mg)';
      record = { amount: r.tabletCount, unit: 'tbl' };
    }
    return {
      dose,
      detail,
      frequency: 'Každých ' + r.minIntervalHours + '–' + r.maxIntervalHours + ' hodín',
      maxDoses: 'Maximum ' + r.maxDosesPerDay + ' dávok denne',
      record,
    };
  }

  root.ZDRAVKO_FEVER = { SOURCE, CONFIG, MEDS, FORMS, STRENGTHS, INFO, calculateDose, describe };
})(typeof window !== 'undefined' ? window : globalThis);
