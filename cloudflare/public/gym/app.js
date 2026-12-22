// GYM – tréning na celé telo na dnešný deň zostavený cez AI. Podaplikácia Family Grid.
//
// Tréning: nastavenie → plán → odškrtávanie sérií s časovačom prestávky → uloženie do histórie.
// Cviky z posledného tréningového dňa server do nového plánu nedá (src/gym/api.js).
// Pohyb cviku je prelínanie dvoch ilustrácií (začiatok a koniec), k tomu video na ukážku techniky.
// Odškrtnuté série sa ukladajú najprv do telefónu, takže sa dá cvičiť aj bez signálu.

import { EQUIPMENT, EXERCISE, EXERCISES, SLOTS, VIDEOS, VIDEO_CREDIT, VIDEO_NOTE, imagesOf } from './exercises.js';

const { $, esc, api, apiQuiet, toast, showError, openModal, closeModal, modalOpen, confirmDialog, readJson, writeStore } = window.FG;

const SNAP = 'gym.snap';
const PENDING = 'gym.pending'; // { id, logs } – série, ktoré ešte nie sú na serveri
const REST = 'gym.rest'; // koniec prestávky (ms)

const S = { data: null, tab: 'today', slot: '', form: null, generating: false };

const GOALS = { muscle: 'Svaly', strength: 'Sila', fitness: 'Kondícia' };
const LEVELS = { 1: 'Začiatočník', 2: 'Pokročilý', 3: 'Expert' };

// ---- Pomocné ---------------------------------------------------------------------------------

const plural = (n, one, few, many) => n + ' ' + (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
const kg = (n) => String(n).replace('.', ',');
const fmtDay = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('sk-SK', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' });
};
const doneSets = (w) => w.exercises.reduce((n, e) => n + e.log.filter((s) => s.done).length, 0);
const allSets = (w) => w.exercises.reduce((n, e) => n + e.log.length, 0);
const logsOf = (w) => Object.fromEntries(w.exercises.map((e) => [e.id, e.log]));
const repsText = (e, reps) => reps + (e.timed ? ' s' : '×') + (e.perSide ? ' na stranu' : '');

/** Posledný záznam cviku z histórie: { day, log }. */
function lastLog(id) {
  for (const w of S.data.history) {
    const e = w.exercises.find((x) => x.id === id);
    const log = e && e.log.filter((s) => s.done);
    if (log && log.length) return { day: w.day, log };
  }
  return null;
}

function setsText(e, log) {
  return log.map((s) => (s.r === null ? '✓' : s.r + (e.timed ? ' s' : '')) + (s.w ? ' × ' + kg(s.w) + ' kg' : '')).join(', ');
}

/** Pohyb cviku: dve ilustrácie, ktoré sa prelínajú (výdrž má jednu). */
function motionHtml(e, big) {
  const imgs = imagesOf(e);
  return (
    '<span class="gym-motion' + (imgs.length > 1 ? ' moves' : '') + (big ? ' big' : '') + '">' +
    imgs.map((src) => '<img src="' + src + '" alt="' + (big ? esc(e.name) : '') + '" loading="' + (big ? 'eager' : 'lazy') + '" width="512" height="512">').join('') +
    '</span>'
  );
}

// ---- Údaje a zápis sérií ------------------------------------------------------------------------

/** Údaje zo servera + série, ktoré sa naň ešte nestihli zapísať. */
function setData(data) {
  S.data = data;
  const p = readJson(PENDING);
  const w = data.open;
  if (p && w && p.id === w.id) w.exercises.forEach((e) => p.logs[e.id] && (e.log = p.logs[e.id]));
  writeStore(SNAP, JSON.stringify(data));
  // ilustrácie dnešného plánu do pamäte telefónu (service worker), nech sú aj bez signálu
  if (w && navigator.onLine) w.exercises.forEach((e) => EXERCISE[e.id] && imagesOf(EXERCISE[e.id]).forEach((src) => (new Image().src = src)));
}

let saveTimer = null;
function queueSave() {
  const w = S.data.open;
  writeStore(PENDING, JSON.stringify({ id: w.id, logs: logsOf(w) }));
  writeStore(SNAP, JSON.stringify(S.data));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush().catch(() => {}), 1200);
}

let flushing = null;
/** Pošle neuložené série na server. Bez signálu ostanú v telefóne a pošlú sa neskôr. */
async function flush() {
  clearTimeout(saveTimer);
  if (flushing) await flushing.catch(() => {});
  const raw = window.FG.readStore(PENDING);
  if (!raw) return;
  const p = JSON.parse(raw);
  flushing = apiQuiet('gym/saveProgress', p.id, p.logs);
  try {
    await flushing;
  } catch (err) {
    if (err.status !== 404) throw err; // tréning bol vymazaný inde – série už nemajú kam ísť
  } finally {
    flushing = null;
  }
  if (window.FG.readStore(PENDING) === raw) writeStore(PENDING, null);
}

window.addEventListener('online', () => flush().catch(() => {}));
document.addEventListener('visibilitychange', async () => {
  if (!S.data || S.generating) return;
  try {
    await flush();
    if (document.hidden) return;
    const data = await apiQuiet('gym/getData');
    // počas čakania sa mohlo niečo zmeniť alebo človek práve píše
    if (modalOpen() || S.generating || window.FG.readStore(PENDING) || (document.activeElement && document.activeElement.matches('input, textarea'))) return;
    setData(data);
    render();
  } catch (e) {
    // obnova na pozadí je nepovinná
  }
});

/** Zavolá server, prevezme nové údaje a prekreslí. */
async function act(fn, ok) {
  try {
    await flush();
    setData(await fn());
    render();
    if (ok) toast(ok);
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

// ---- Kostra --------------------------------------------------------------------------------------

function render() {
  const nav = $('tabs');
  nav.innerHTML = [['today', 'fitness_center', 'Tréning'], ['history', 'history', 'História'], ['library', 'menu_book', 'Cviky']]
    .map(([id, icon, label]) => '<button data-tab="' + id + '" class="tab' + (id === S.tab ? ' active' : '') + '"><span class="ms">' + icon + '</span><span>' + label + '</span></button>')
    .join('');
  nav.classList.remove('hidden');
  document.body.classList.add('with-tabs');
  nav.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      S.tab = b.dataset.tab;
      render();
      window.scrollTo(0, 0);
    };
  });
  if (!S.data) {
    $('view').innerHTML = '<div class="center muted">Načítavam…</div>';
    return;
  }
  if (S.tab === 'history') renderHistory();
  else if (S.tab === 'library') renderLibrary();
  else if (S.data.open) renderWorkout();
  else renderSetup();
}

// ---- Nastavenie nového tréningu ----------------------------------------------------------------------

function seg(name, options, value) {
  return (
    '<div class="chips seg" role="group">' +
    options.map(([v, label]) => '<button type="button" class="chip' + (String(v) === String(value) ? ' active' : '') + '" data-set="' + name + '" data-v="' + v + '">' + esc(label) + '</button>').join('') +
    '</div>'
  );
}

function setupHtml() {
  const f = S.form;
  return (
    '<div class="field"><label>Koľko máš času</label>' + seg('minutes', [30, 45, 60, 75].map((m) => [m, m + ' min']), f.minutes) + '</div>' +
    '<div class="field"><label>Cieľ</label>' + seg('goal', Object.entries(GOALS), f.goal) + '</div>' +
    '<div class="field"><label>Úroveň</label>' + seg('level', Object.entries(LEVELS), f.level) + '</div>' +
    '<div class="field"><label for="equip">Vybavenie</label><select id="equip">' +
    Object.entries(EQUIPMENT).map(([v, l]) => '<option value="' + v + '"' + (v === f.equipment ? ' selected' : '') + '>' + l + '</option>').join('') +
    '</select></div>' +
    '<div class="field"><label for="note">Poznámka pre AI <span class="muted">(nepovinné)</span></label>' +
    '<input id="note" maxlength="200" autocomplete="off" placeholder="napr. bolí ma koleno" value="' + esc(f.note) + '"></div>' +
    '<button type="button" class="btn gym-generate" id="generate"><span class="ms">auto_awesome</span>Zostaviť tréning</button>'
  );
}

function bindSetup(root) {
  root.querySelectorAll('[data-set]').forEach((b) => {
    b.onclick = () => {
      const { set, v } = b.dataset;
      S.form[set] = set === 'goal' ? v : Number(v);
      b.parentNode.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
    };
  });
  root.querySelector('#equip').onchange = (ev) => (S.form.equipment = ev.target.value);
  root.querySelector('#note').oninput = (ev) => (S.form.note = ev.target.value);
  root.querySelector('#generate').onclick = generate;
}

function renderSetup() {
  S.form = S.form || { ...S.data.settings };
  const today = S.data.history.find((w) => w.day === S.data.today);
  $('view').innerHTML =
    (today
      ? '<div class="card gym-done"><span class="ms">check_circle</span><div><b>Dnes máš odcvičené</b><div class="muted">' + esc(today.title) + ' · ' + plural(doneSets(today), 'séria', 'série', 'sérií') + '</div></div></div>'
      : '') +
    '<div class="card gym-setup"><h2>' + (today ? 'Ďalší tréning' : 'Dnešný tréning na celé telo') + '</h2>' +
    '<p class="muted">Cviky z tvojho posledného tréningu sa nezopakujú.</p>' + setupHtml() + '</div>';
  bindSetup($('view'));
}

async function generate() {
  if (S.generating) return;
  S.generating = true;
  const form = { ...S.form };
  closeModal(true);
  $('view').innerHTML = '<div class="empty gym-wait"><span class="ms">auto_awesome</span><h2>Zostavujem tréning…</h2><div>Vyberám cviky na celé telo.</div></div>';
  try {
    await flush();
    setData(await apiQuiet('gym/generate', form));
    S.form = null;
    stopRest();
  } catch (err) {
    showError(err);
  }
  S.generating = false;
  render();
  window.scrollTo(0, 0);
}

function regenerateForm() {
  const w = S.data.open;
  S.form = { ...S.data.settings };
  openModal(
    '<h2>Zostaviť nový tréning</h2><div class="subtitle">' +
      (doneSets(w) ? 'Odcvičené série z tohto tréningu sa uložia do histórie.' : 'Tento plán sa nahradí novým.') +
      '</div>' + setupHtml(),
    bindSetup,
    { focus: false }
  );
}

// ---- Dnešný tréning --------------------------------------------------------------------------------------

function renderWorkout() {
  const w = S.data.open;
  $('view').innerHTML =
    '<div class="card gym-head"><div class="gym-title"><h2>' + esc(w.title) + '</h2>' +
    '<button type="button" class="icon-btn" id="again" title="Zostaviť nový tréning"><span class="ms">refresh</span></button></div>' +
    '<div class="muted">' + (w.day === S.data.today ? '' : esc(fmtDay(w.day)) + ' · ') + w.settings.minutes + ' min · ' + GOALS[w.settings.goal] + ' · ' + EQUIPMENT[w.settings.equipment] + '</div>' +
    (w.note ? '<p class="gym-note">' + esc(w.note) + '</p>' : '') +
    (w.source === 'ai'
      ? ''
      : '<p class="gym-note warn">AI teraz nebola dostupná, cviky sú vybrané náhodne.' + (w.settings.note ? ' Poznámka „' + esc(w.settings.note) + '“ preto nie je zohľadnená.' : '') + '</p>') +
    (w.skipped && w.skipped.length ? '<p class="gym-note">Vynechané podľa poznámky: ' + esc(w.skipped.map((s) => SLOTS[s]).join(', ')) + '.</p>' : '') +
    (w.missing && w.missing.length ? '<p class="gym-note">Bez cviku na: ' + esc(w.missing.map((s) => SLOTS[s].toLowerCase()).join(', ')) + ' – všetky vhodné máš čerstvo odcvičené.</p>' : '') +
    '<div class="gym-bar"><i id="bar"></i></div><div class="gym-count" id="count"></div></div>' +
    '<div class="gym-tip muted"><span class="ms">info</span>Pred prvým cvikom sa 5 minút zahrej (rotoped, veslovanie, krúženie kĺbov).</div>' +
    w.exercises.map(exerciseHtml).join('') +
    '<button type="button" class="btn gym-finish" id="finish"><span class="ms">flag</span>Ukončiť a uložiť</button>';
  $('again').onclick = regenerateForm;
  $('finish').onclick = finish;
  bindExercises();
  updateProgress();
}

function exerciseHtml(item, i) {
  const e = EXERCISE[item.id];
  if (!e) return '';
  const last = lastLog(e.id);
  const noWeight = e.equip === 'body';
  return (
    '<section class="card gym-ex" data-ex="' + i + '">' +
    '<div class="gym-ex-head"><button type="button" class="gym-thumb" data-detail="' + e.id + '" title="Ako na to">' + motionHtml(e) + '</button>' +
    '<button type="button" class="gym-ex-name" data-detail="' + e.id + '"><small>' + esc(SLOTS[e.slot]) + '</small><b>' + esc(e.name) + '</b>' +
    '<span class="muted">' + item.log.length + ' × ' + repsText(e, item.reps) + ' · pauza ' + item.rest + ' s</span></button>' +
    '</div>' +
    (last ? '<div class="gym-last muted">Naposledy: ' + esc(setsText(e, last.log)) + '</div>' : '') +
    '<div class="gym-sets">' +
    item.log
      .map((s, n) => {
        const prev = last && (last.log[n] || last.log[last.log.length - 1]);
        const label = (what) => ' aria-label="' + (n + 1) + '. séria, ' + what + '"';
        return (
          '<div class="gym-set' + (s.done ? ' done' : '') + '" data-n="' + n + '"><span class="n">' + (n + 1) + '</span>' +
          (noWeight
            ? ''
            : '<label><input data-f="w" type="text" inputmode="decimal" maxlength="6"' + label('kilogramy') + ' value="' + (s.w === null ? '' : kg(s.w)) + '" placeholder="' + (prev && prev.w ? kg(prev.w) : '–') + '"><span>kg</span></label>') +
          '<label><input data-f="r" type="text" inputmode="numeric" maxlength="4"' + label(e.timed ? 'sekundy' : 'opakovania') + ' value="' + (s.r === null ? '' : s.r) + '" placeholder="' + target(item) + '"><span>' + (e.timed ? 's' : 'opak.') + '</span></label>' +
          '<button type="button" class="gym-check" aria-pressed="' + s.done + '"' + label('hotovo') + '><span class="ms">check</span></button></div>'
        );
      })
      .join('') +
    '</div><div class="gym-ex-actions"><button type="button" class="btn small text" data-detail="' + e.id + '"><span class="ms">play_circle</span>Ako na to</button>' +
    '<button type="button" class="btn small tonal" data-swap="' + e.id + '"><span class="ms">swap_horiz</span>Vymeniť cvik</button></div></section>'
  );
}

/** Cieľ do políčka: horná hranica opakovaní. */
const target = (item) => item.reps.split('-').pop();

function bindExercises() {
  const w = S.data.open;
  $('view').querySelectorAll('[data-detail]').forEach((b) => (b.onclick = () => showExercise(b.dataset.detail)));
  $('view').querySelectorAll('[data-swap]').forEach((b) => (b.onclick = () => swap(b.dataset.swap)));
  $('view').querySelectorAll('.gym-ex').forEach((card) => {
    const item = w.exercises[Number(card.dataset.ex)];
    card.querySelectorAll('.gym-set').forEach((row) => {
      const s = item.log[Number(row.dataset.n)];
      const read = (input) => {
        const v = input.value.replace(',', '.').trim();
        s[input.dataset.f] = v === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.min(1000, Number(v));
      };
      row.querySelectorAll('input').forEach((input) => {
        input.oninput = () => {
          read(input);
          queueSave();
        };
      });
      row.querySelector('.gym-check').onclick = (ev) => {
        s.done = !s.done;
        // prázdne políčka: platí to, čo ukazujú (cieľ a váha z minula)
        if (s.done) {
          row.querySelectorAll('input').forEach((input) => {
            if (!input.value.trim() && input.placeholder !== '–') input.value = input.placeholder;
            read(input);
          });
          // tá istá váha sa ponúkne aj v ďalších sériách
          if (s.w) card.querySelectorAll('.gym-set:not(.done) input[data-f=w]').forEach((input) => (input.placeholder = kg(s.w)));
        }
        row.classList.toggle('done', s.done);
        ev.currentTarget.setAttribute('aria-pressed', s.done);
        queueSave();
        updateProgress();
        if (s.done && doneSets(w) < allSets(w)) startRest(item.rest);
        else stopRest();
      };
    });
  });
}

function updateProgress() {
  const w = S.data.open;
  const done = doneSets(w);
  const all = allSets(w);
  $('bar').style.width = (100 * done) / all + '%';
  $('view').querySelectorAll('[data-swap]').forEach((b) => b.classList.toggle('hidden', !canSwap(b.dataset.swap)));
  $('count').textContent = done === all ? 'Všetko hotové, výborne!' : 'Série: ' + done + ' z ' + all;
  $('finish').classList.toggle('tonal', done < all);
  $('view').querySelectorAll('.gym-ex').forEach((card) => card.classList.toggle('complete', w.exercises[Number(card.dataset.ex)].log.every((s) => s.done)));
}

async function finish() {
  const w = S.data.open;
  const left = allSets(w) - doneSets(w);
  if (!doneSets(w)) return toast('Najprv odškrtni aspoň jednu sériu.', true);
  if (left && !(await confirmDialog('Ukončiť tréning?', 'Ešte nemáš odškrtnuté: ' + plural(left, 'séria', 'série', 'sérií') + '.', 'Ukončiť'))) return;
  if (await act(() => api('gym/finish', w.id, logsOf(w)), '✓ Tréning je v histórii')) {
    stopRest();
    window.scrollTo(0, 0);
  }
}

/** Vymeniť sa dá cvik z dnešného plánu, kým nemá odcvičené všetky série. */
function canSwap(id) {
  const item = S.tab === 'today' && S.data.open && S.data.open.exercises.find((e) => e.id === id);
  return Boolean(item && item.log.some((s) => !s.done));
}

async function swap(id) {
  const w = S.data.open;
  const started = w.exercises.find((e) => e.id === id).log.some((s) => s.done);
  let ids;
  try {
    await flush();
    ids = await api('gym/swapOptions', w.id, id);
  } catch (err) {
    return showError(err);
  }
  const fit = ids.filter((x) => EXERCISE[x].level <= w.settings.level);
  const random = (fit.length ? fit : ids)[Math.floor(Math.random() * (fit.length || ids.length))];
  if (!ids.length) return toast('Na túto skupinu teraz nie je iný cvik mimo nedávno cvičených.', true);
  openModal(
    '<h2>Vymeniť cvik</h2><div class="subtitle">' + esc(EXERCISE[id].name) + ' → iný cvik na: ' + esc(SLOTS[EXERCISE[id].slot].toLowerCase()) + '.' + (started ? ' Odcvičené série ostanú zapísané, nový cvik dostane zvyšné.' : '') + '</div>' +
      '<button type="button" class="btn tonal gym-random" data-pick="' + random + '"><span class="ms">auto_awesome</span>Vyber za mňa</button>' +
      '<div class="gym-list">' + ids.map((x) => rowHtml(EXERCISE[x], 'pick')).join('') + '</div>' +
      '<div class="actions"><button type="button" class="btn text" id="cancel">Zrušiť</button></div>',
    (root) => {
      root.scrollTop = $('modal').scrollTop = 0; // z detailu cviku mohlo ostať okno odrolované
      root.querySelector('#cancel').onclick = () => closeModal();
      root.querySelectorAll('[data-pick]').forEach((b) => {
        b.onclick = () => {
          closeModal(true);
          act(() => api('gym/swapExercise', w.id, id, b.dataset.pick), '✓ Cvik vymenený');
        };
      });
    },
    { focus: false }
  );
}

// ---- Prestávka medzi sériami --------------------------------------------------------------------------------

let restTimer = null;

function startRest(seconds) {
  writeStore(REST, String(Date.now() + seconds * 1000));
  showRest();
}

function stopRest() {
  writeStore(REST, null);
  clearInterval(restTimer);
  const el = $('rest');
  if (el) el.remove();
}

function showRest() {
  clearInterval(restTimer);
  const tick = () => {
    const left = Math.ceil((Number(window.FG.readStore(REST)) - Date.now()) / 1000);
    if (left <= 0) {
      const fresh = left > -5; // appka bola na pozadí – neohlasuj dávno skončenú prestávku
      stopRest();
      if (fresh) {
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
        toast('Pauza skončila, ďalšia séria!');
      }
      return;
    }
    let el = $('rest');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rest';
      el.className = 'gym-rest';
      el.innerHTML = '<span class="ms">timer</span><b></b><button type="button" class="btn small tonal" data-more>+15 s</button><button type="button" class="btn small text" data-skip>Preskočiť</button>';
      el.querySelector('[data-more]').onclick = () => {
        writeStore(REST, String(Number(window.FG.readStore(REST)) + 15000));
        tick();
      };
      el.querySelector('[data-skip]').onclick = stopRest;
      document.body.appendChild(el);
    }
    el.querySelector('b').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  };
  restTimer = setInterval(tick, 500);
  tick();
}

// ---- Ukážka cviku --------------------------------------------------------------------------------------------

function showExercise(id) {
  const e = EXERCISE[id];
  const hasVideo = VIDEOS.has(id);
  let videoUrl = '';
  const last = lastLog(id);
  openModal(
    '<h2>' + esc(e.name) + '</h2><div class="subtitle">' + esc(SLOTS[e.slot]) + ' · ' + esc(e.en) + '</div>' +
      motionHtml(e, true) +
      '<ol class="gym-steps">' + e.steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
      '<div class="gym-warn"><span class="ms">warning</span><span>' + esc(e.tip) + '</span></div>' +
      (last ? '<p class="muted">Naposledy ' + esc(fmtDay(last.day)) + ': ' + esc(setsText(e, last.log)) + '</p>' : '') +
      (hasVideo
        ? '<div id="videoBox"><video class="gym-video" id="video" controls muted loop playsinline aria-label="Video: ' + esc(e.name) + '"></video>' +
          '<p class="gym-credit">' + (VIDEO_NOTE[id] ? esc(VIDEO_NOTE[id]) + ' ' : '') + 'Video: ' + VIDEO_CREDIT.author + ', <a href="' + VIDEO_CREDIT.source + '" target="_blank" rel="noopener">wger.de</a>, ' +
          '<a href="' + VIDEO_CREDIT.licenseUrl + '" target="_blank" rel="noopener">' + VIDEO_CREDIT.license + '</a>, skrátené a zmenšené.</p></div>'
        : '') +
      '<div class="actions"><a class="btn tonal" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=' + encodeURIComponent(e.en + ' proper form') + '"><span class="ms">smart_display</span>YouTube</a>' +
      (canSwap(id) ? '<button type="button" class="btn tonal" id="swapThis"><span class="ms">swap_horiz</span>Vymeniť</button>' : '') +
      '<button type="button" class="btn" id="ok">Zavrieť</button></div>',
    async (root) => {
      root.querySelector('#ok').onclick = () => closeModal();
      const swapBtn = root.querySelector('#swapThis');
      if (swapBtn) {
        swapBtn.onclick = () => {
          closeModal(true);
          swap(id);
        };
      }
      const video = root.querySelector('#video');
      if (!video) return;
      try {
        // celé naraz (~400 kB): iPhone nechce video zo servera bez „Range“ a takto ostane aj v pamäti pre cvičenie bez signálu
        const res = await fetch('/gym/video/' + id + '.mp4');
        if (!res.ok) throw new Error('Video ' + res.status);
        const blob = await res.blob();
        if (!video.isConnected) return;
        videoUrl = URL.createObjectURL(blob);
        video.src = videoUrl;
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => {});
      } catch (err) {
        if (video.isConnected) root.querySelector('#videoBox').innerHTML = '<p class="gym-credit">Video sa bez internetu nedá načítať.</p>';
      }
    },
    { focus: false, onClose: () => videoUrl && URL.revokeObjectURL(videoUrl) }
  );
}

function rowHtml(e, attr) {
  return (
    '<button type="button" class="gym-row" data-' + attr + '="' + e.id + '"><span class="gym-thumb">' + motionHtml(e) + '</span>' +
    '<span class="gym-row-text"><b>' + esc(e.name) + '</b><small class="muted">' + esc(EQUIPMENT_SHORT[e.equip]) + ' · ' + LEVELS[e.level].toLowerCase() + (VIDEOS.has(e.id) ? ' · video' : '') + '</small></span></button>'
  );
}
const EQUIPMENT_SHORT = { gym: 'gym', dumbbell: 'jednoručky', body: 'vlastná váha' };

// ---- História --------------------------------------------------------------------------------------------------

function renderHistory() {
  const { history, total, today } = S.data;
  if (!history.length) {
    $('view').innerHTML = '<div class="empty"><span class="ms">history</span><h2>Zatiaľ žiadny tréning</h2><div>Každý ukončený tréning sa uloží sem aj s váhami a opakovaniami.</div></div>';
    return;
  }
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
  const week = history.filter((w) => w.day >= since).length;
  $('view').innerHTML =
    '<div class="gym-stats"><div class="card"><b>' + week + '</b><span>za 7 dní</span></div><div class="card"><b>' + total + '</b><span>spolu</span></div></div>' +
    history
      .map(
        (w) =>
          '<details class="card gym-hist"><summary><span><b>' + esc(w.title) + '</b><small class="muted">' + esc(fmtDay(w.day)) + ' · ' + plural(doneSets(w), 'séria', 'série', 'sérií') + volumeText(w) + '</small></span><span class="ms">expand_more</span></summary>' +
          w.exercises
            .filter((x) => EXERCISE[x.id] && x.log.some((s) => s.done))
            .map((x) => '<button type="button" class="gym-hist-ex" data-detail="' + x.id + '"><b>' + esc(EXERCISE[x.id].name) + '</b><span class="muted">' + esc(setsText(EXERCISE[x.id], x.log.filter((s) => s.done))) + '</span></button>')
            .join('') +
          '<button type="button" class="btn small text danger-text" data-del="' + esc(w.id) + '"><span class="ms">delete</span>Vymazať</button></details>'
      )
      .join('') +
    (total > history.length ? '<p class="center muted">Zobrazených je posledných ' + history.length + ' tréningov.</p>' : '');
  $('view').querySelectorAll('[data-detail]').forEach((b) => (b.onclick = () => showExercise(b.dataset.detail)));
  $('view').querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmDialog('Vymazať tréning z histórie?', 'Zmažú sa aj zapísané váhy a opakovania.', 'Vymazať', true))) return;
      act(() => api('gym/deleteWorkout', b.dataset.del), 'Vymazané');
    };
  });
}

/** Zdvihnuté kilogramy spolu (len série so zapísanou váhou). */
function volumeText(w) {
  const sum = w.exercises.reduce((n, e) => n + (EXERCISE[e.id] && EXERCISE[e.id].timed ? 0 : e.log.reduce((m, s) => m + (s.done ? (s.w || 0) * (s.r || 0) : 0), 0)), 0);
  return sum ? ' · ' + Math.round(sum).toLocaleString('sk-SK') + ' kg' : '';
}

// ---- Cviky -------------------------------------------------------------------------------------------------------

function renderLibrary() {
  const slots = [['', 'Všetky'], ...Object.entries(SLOTS)];
  const list = EXERCISES.filter((e) => !S.slot || e.slot === S.slot);
  $('view').innerHTML =
    '<div class="chips wrap gym-filter">' + slots.map(([id, label]) => '<button type="button" class="chip' + (id === S.slot ? ' active' : '') + '" data-slot="' + id + '">' + esc(label) + '</button>').join('') + '</div>' +
    '<div class="gym-list">' + list.map((e) => rowHtml(e, 'detail')).join('') + '</div>' +
    '<p class="gym-credit">Ilustrácie a zoznam cvikov: <a href="https://repdb.co" target="_blank" rel="noopener">Exercise data by RepDB (repdb.co)</a>. Popisy sú informatívne a nenahrádzajú radu trénera ani lekára.</p>';
  $('view').querySelectorAll('[data-slot]').forEach((b) => {
    b.onclick = () => {
      S.slot = b.dataset.slot;
      renderLibrary();
    };
  });
  $('view').querySelectorAll('[data-detail]').forEach((b) => (b.onclick = () => showExercise(b.dataset.detail)));
}

// ---- Štart ---------------------------------------------------------------------------------------------------------

async function start() {
  if (!S.data) {
    const snap = readJson(SNAP);
    if (snap && snap.email === window.FG.state.email) setData(snap);
  }
  render();
  if (Number(window.FG.readStore(REST)) > Date.now() && S.data && S.data.open) showRest();
  try {
    await flush().catch((err) => {
      if (!err.offline) throw err;
    });
    setData(await apiQuiet('gym/getData'));
    render();
  } catch (err) {
    if (err.offline && S.data) return; // cvičí sa z pamäte telefónu
    if (err.offline) $('view').innerHTML = '<div class="empty"><span class="ms">fitness_center</span><h2>Bez internetu</h2><div>Tréning sa načíta, keď bude pripojenie.</div></div>';
    else showError(err);
  }
}

window.FG.start({ onReady: () => start() });
