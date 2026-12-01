'use strict';

// 3 predicates x 4 access conditions = 12 cells.
// Each participant reads THREE DIFFERENT vignettes per cell (36 vignettes total).
// Across 12 counterbalancing lists each vignette appears once in every cell.
const PREDICATES = ['looks', 'sounds', 'seems'];
const ACCESSES = ['both', 'visual_only', 'auditory_only', 'neither'];
const NUM_ITEMS = 36;
const NUM_CELLS = 12;
const NUM_LISTS = 12;
// Each consecutive group of 12 items has one instance of every base cell.
// Fixed across participants: NEVER randomize these mappings independently in browsers.
// The list rotation adds an offset modulo 12, so every item visits every cell.
const BASE_CELL_BY_ITEM = [
  2, 7, 11, 0, 5, 9, 4, 1, 10, 6, 3, 8,
  9, 3, 5, 11, 1, 6, 0, 8, 2, 10, 7, 4,
  4, 10, 0, 6, 8, 2, 11, 5, 7, 3, 1, 9
];
// One fixed, shuffled order of list labels for sequential DataPipe allocations.
// This balances *allocated lists* per block of 12; it does not re-shuffle each
// block or guarantee balanced numbers of completed participants after dropout.
const ALLOCATION_LIST_ORDER = [7, 2, 11, 4, 9, 0, 5, 1, 10, 6, 3, 8];
const CONFIG = window.EXPERIMENT_CONFIG;
const PRACTICE_STORIES = window.PRACTICE_STORIES || [];
const NUM_PRACTICE = CONFIG.practiceItems === undefined ? 1 : Number(CONFIG.practiceItems);


// The CSV uses e.g. "visual_only" rather than "visual-only".
// The participant's LIST is fixed, but the CONDITION varies across vignettes.

function parseCSV(csv) {
  const text = csv.replace(/^﻿/, '');
  const records = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        if (row.some(x => x !== '')) records.push(row);
        row = []; field = '';
      } else field += c;
    }
  }
  if (inQuotes) throw new Error('Malformed CSV: missing closing quote.');
  if (row.length || field !== '') { row.push(field); records.push(row); }
  const [columns, ...data] = records;
  if (!columns?.length) throw new Error('CSV is empty.');
  return data.map((values, i) => {
    if (values.length !== columns.length)
      throw new Error(`CSV row ${i + 2} has ${values.length} fields; expected ${columns.length}.`);
    return Object.fromEntries(columns.map((name, j) => [name, values[j]]));
  });
}

async function loadCSV(file) {
  const response = await fetch(file, {cache: 'no-store'});
  if (!response.ok) throw new Error(`Unable to load ${file}: HTTP ${response.status}`);
  return parseCSV(await response.text());
}

function esc(input) {
  return String(input).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function words(text) { return text.trim().split(/\s+/u).filter(Boolean); }
function normalizeAccess(value) { return value.trim().toLowerCase().replace(/[\s-]+/g, '_'); }
function notEmpty(array) { return array.filter(x => String(x || '').trim()); }
function parseKey(value) { const k = Number(value); return Number.isInteger(k) ? k : NaN; }

function validateData(rows, questionRows) {
  if (rows.length !== NUM_ITEMS * NUM_CELLS) throw new Error(`Expected 432 stimuli, found ${rows.length}.`);
  const seen = new Set();
  const itemIds = new Set();
  const questionIds = new Set(questionRows.map(q => q.item_id));
  if (questionIds.size !== NUM_ITEMS || questionRows.length !== NUM_ITEMS)
    throw new Error('Expected exactly 36 question-option records with unique item_id values.');
  for (const row of rows) {
    const a = normalizeAccess(row.access);
    const key = `${row.item_id}|${row.predicate}|${a}`;
    if (seen.has(key)) throw new Error(`Duplicate stimulus: ${key}`);
    seen.add(key); itemIds.add(row.item_id);
    if (!PREDICATES.includes(row.predicate) || !ACCESSES.includes(a))
      throw new Error(`Unknown predicate/access: ${key}`);
    if (!questionIds.has(row.item_id)) throw new Error(`Missing question options for ${row.item_id}`);
    if (!words(row.critical).length || Array.from({length:5}, (_, i) => row[`context_${i + 1}`]).some(text => !String(text || '').trim()))
      throw new Error(`Expected five context sentences and a critical sentence: ${key}`);
    const expectedVerb = {looks: 'looked', sounds: 'sounded', seems: 'seemed'}[row.predicate];
    if (!row.q_impression.includes(` ${expectedVerb} `))
      throw new Error(`Q2 does not match the predicate in ${key}`);
    if (!row.critical.trim().endsWith('.'))
      throw new Error(`Critical sentence must end with a period: ${key}`);
    if (parseKey(row.access_key) < 1 || parseKey(row.access_key) > 4)
      throw new Error(`Invalid access answer key in ${key}`);
  }
  if (itemIds.size !== NUM_ITEMS) throw new Error(`Expected 36 distinct vignettes, found ${itemIds.size}.`);
  for (const predicate of PREDICATES) {
    for (const access of ACCESSES) {
      const subset = rows.filter(r => r.predicate === predicate && normalizeAccess(r.access) === access);
      if (subset.length !== NUM_ITEMS || new Set(subset.map(r => r.item_id)).size !== NUM_ITEMS)
        throw new Error(`Incomplete condition: ${predicate} × ${access}`);
    }
  }
  return true;
}

function cellFromNumber(n) {
  if (!Number.isInteger(n) || n < 0 || n >= NUM_CELLS)
    throw new Error(`Cell must be an integer from 0 to 11, got: ${n}`);
  return {
    cell: n,
    predicate: PREDICATES[Math.floor(n / ACCESSES.length)],
    access: ACCESSES[n % ACCESSES.length]
  };
}

function listFromNumber(n) {
  if (!Number.isInteger(n) || n < 0 || n >= NUM_LISTS)
    throw new Error(`Counterbalancing list must be an integer from 0 to 11, got: ${n}`);
  return {list: n};
}

function assignedCell(itemNum, listNum) {
  if (!Number.isInteger(itemNum) || itemNum < 1 || itemNum > NUM_ITEMS)
    throw new Error(`Invalid item number: ${itemNum}`);
  if (!Number.isInteger(listNum) || listNum < 0 || listNum >= NUM_LISTS)
    throw new Error(`Invalid list number: ${listNum}`);
  return cellFromNumber((BASE_CELL_BY_ITEM[itemNum - 1] + listNum) % NUM_CELLS);
}

// Pick exactly one version per item, and three items in every predicate x access cell.
function selectList(rows, listNum) {
  const lookup = new Map(rows.map(r => [
    `${r.item_num}|${r.predicate}|${normalizeAccess(r.access)}`, r
  ]));
  const selected = [];
  const perCell = Array(NUM_CELLS).fill(0);
  const items = new Set();
  for (let itemNum = 1; itemNum <= NUM_ITEMS; itemNum++) {
    const cell = assignedCell(itemNum, listNum);
    const row = lookup.get(`${itemNum}|${cell.predicate}|${cell.access}`);
    if (!row) throw new Error(`Missing stimulus for item ${itemNum}, ${cell.predicate} x ${cell.access}`);
    if (items.has(row.item_id)) throw new Error(`Repeated vignette in list ${listNum}: ${row.item_id}`);
    items.add(row.item_id);
    selected.push(row);
    perCell[cell.cell]++;
  }
  if (selected.length !== NUM_ITEMS || perCell.some(n => n !== 3))
    throw new Error(`List ${listNum} is not balanced: ${perCell.join(',')}`);
  return selected;
}

// Optional researcher-directed list replacement: ?id=SONACODE&list=0 ... &list=11.
// Invalid or duplicate list values must not silently select a different list.
function readListOverride(params) {
  const values = params.getAll('list');
  if (!values.length) return null;
  if (values.length !== 1 || !/^(?:[0-9]|10|11)$/.test(values[0]))
    throw new Error('Invalid list override: use exactly one &list= value from 0 to 11.');
  return Number(values[0]);
}

async function getAssignment() {
  const url = new URL(window.location.href);
  const override = readListOverride(url.searchParams);
  if (CONFIG.mode === 'datapipe') {
    if (!/^[A-Za-z0-9]{12}$/.test(CONFIG.datapipeExperimentId))
      throw new Error('Set a valid 12-character datapipeExperimentId in config.js.');
    if (override !== null) {
      // A targeted replacement uses the requested counterbalanced list and
      // does not consume a slot in DataPipe's automatic assignment sequence.
      return {list: override, allocation_slot: null, method: 'manual_url_list_override'};
    }
    // DataPipe issues 0..11 sequentially. Translate through a fixed permutation
    // of the 12 LIST IDs, not through a fixed predicate/access condition.
    const allocationNumber = Number(await jsPsychExtensionPipe.getCondition(CONFIG.datapipeExperimentId));
    if (!Number.isInteger(allocationNumber) || allocationNumber < 0 || allocationNumber >= NUM_LISTS)
      throw new Error(`Invalid DataPipe assignment: ${allocationNumber}`);
    return {list: ALLOCATION_LIST_ORDER[allocationNumber], allocation_slot: allocationNumber,
      method: 'datapipe_permuted_fixed_list_order'};
  }
  if (CONFIG.mode !== 'pilot') throw new Error('mode must be "pilot" or "datapipe".');
  return {...listFromNumber(override === null ? Math.floor(Math.random() * NUM_LISTS) : override),
    method: 'pilot'};
}

function baseData(row, position, assignment) {
  // Practice results have an explicit task label and are NEVER counted as
  // experimental item-condition observations or in the 12-list design.
  const practice = Boolean(row.is_practice);
  return {
    task: practice ? 'practice' : 'narrative',
    is_practice: practice,
    item_num: practice ? null : Number(row.item_num),
    item_id: row.item_id,
    item_position: practice ? null : position,
    practice_position: practice ? position : null,
    list_num: assignment.list,
    condition_num: practice ? null : assignedCell(Number(row.item_num), assignment.list).cell,
    predicate: practice ? null : row.predicate,
    access: practice ? null : normalizeAccess(row.access),
    visual: practice ? null : Number(row.visual),
    auditory: practice ? null : Number(row.auditory),
    adj: row.adj, modifier: row.modifier, valence: row.valence,
    access_type: row.access_type, access_setup: row.access_setup,
    visual_via: row.visual_via, audio_via: row.audio_via
  };
}

function itemLabel(row, position) {
  return row.is_practice ? 'Practice vignette' : `Vignette ${position} of ${NUM_ITEMS}`;
}

function validatePractice(stories, experimentalRows) {
  if (!Number.isInteger(NUM_PRACTICE) || NUM_PRACTICE < 0 || NUM_PRACTICE > 1)
    throw new Error('config.js practiceItems must be 0 or 1.');
  if (stories.length < NUM_PRACTICE)
    throw new Error(`Expected ${NUM_PRACTICE} practice vignettes, found ${stories.length}.`);
  const mainIds = new Set(experimentalRows.map(row => row.item_id));
  const ids = new Set();
  for (const {row, options} of stories.slice(0, NUM_PRACTICE)) {
    if (!row.is_practice || ids.has(row.item_id) || mainIds.has(row.item_id))
      throw new Error(`Practice vignette IDs must be unique and separate: ${row.item_id}`);
    ids.add(row.item_id);
    if (options.item_id !== row.item_id ||
        !Array.isArray(row.practice_sentences) || row.practice_sentences.length !== 5 ||
        row.practice_sentences.some(s => typeof s !== 'string' || !s.trim()) ||
        !row.practice_continuation || !words(row.practice_continuation).length)
      throw new Error(`Invalid independent practice vignette: ${row.item_id}`);
    if (!Array.isArray(options.questions) || options.questions.length !== 3 ||
        !options.rating_prompt || typeof options.rating_prompt !== 'string')
      throw new Error(`Practice must have three comprehension questions and one rating: ${row.item_id}`);
    const questionIds = new Set();
    for (const question of options.questions) {
      if (!question.id || questionIds.has(question.id) || !question.prompt ||
          !Array.isArray(question.choices) || question.choices.length < 2 ||
          new Set(question.choices).size !== question.choices.length ||
          !Number.isInteger(question.correct_index) ||
          question.correct_index < 1 || question.correct_index > question.choices.length)
        throw new Error(`Invalid practice question in ${row.item_id}`);
      questionIds.add(question.id);
    }
    if (options.sliders !== undefined) {
      const sl = options.sliders;
      if (!Number.isInteger(sl.position) || sl.position < 1 || sl.position > options.questions.length + 1 ||
          !Array.isArray(sl.prompts) || !sl.prompts.length ||
          sl.prompts.some(p => !p.id || !p.prompt || questionIds.has(p.id) || p.id === 'clarity'))
        throw new Error(`Invalid practice sliders in ${row.item_id}`);
      if (new Set(sl.prompts.map(p => p.id)).size !== sl.prompts.length)
        throw new Error(`Duplicate practice slider id in ${row.item_id}`);
    }
  }
}

// The updated source has five complete context sentences and a standalone
// sixth, critical sentence; access may be distributed across context sentences.

// Gate only whole-sentence Space presses during the main experiment.
// Fixed minimum: 1 second per sentence. Practice has no minimum,
// and critical word-by-word trials remain unchanged.
function minimumSentenceMs(text) {
  return 1000;
}

// Lock each vignette at its existing measured size, then remove the hidden
// sizing guide so only text actually revealed can scroll. The window keeps
// its original dimensions; no instruction or critical-word layout is changed.
function prepareNarrativeScroll(allowScrollToCurrent) {
  const panel = document.querySelector('.story-panel:not(.intro-panel)');
  const body = panel?.querySelector('.context-body');
  const guide = body?.querySelector('.context-size-guide');
  if (!panel || !body || !guide) return;

  // Measure with the full-vignette guide still in place. Preserve that exact
  // panel height when hiding the guide, so the outer window does not jump.
  const height = Math.ceil(panel.getBoundingClientRect().height);
  panel.style.height = `${height}px`;
  guide.style.display = 'none';
  panel.classList.add('narrative-ready');

  // Only the VISIBLE current sentence can determine scrolling. Starting
  // each trial at the top also prevents the first sentence being cut off.
  body.scrollTop = 0;
  const current = body.querySelector('.context-visible .context-current');
  if (current && allowScrollToCurrent) {
    const overflow = current.getBoundingClientRect().bottom -
      body.getBoundingClientRect().bottom;
    if (overflow > 0) body.scrollTop = Math.ceil(overflow + 12);
  }
}

function makeContextTrials(row, position, assignment, showInstructions = false) {
  // Preserve one timed reading event for EACH of the five context sentences.
  const segments = row.is_practice
    ? row.practice_sentences.map((sentence, i) => [`practice_sentence_${i + 1}`, sentence])
    : Array.from({length:5}, (_, i) => [`context_${i + 1}`, row[`context_${i + 1}`]]);

  // Reserve enough space for all five sentences on every context screen.
  // The guide is invisible; it keeps each vignette's box at one stable height.
  const fullContext = segments.map(([, sentence], n) =>
    `<p class="context-sentence${n === segments.length - 1 ? ' context-current' : ''}">${esc(sentence.trim())}</p>`
  ).join('');

  return segments.map(([sentenceName, sentence], i) => {
    const minDisplayMs = row.is_practice ? 0 : minimumSentenceMs(sentence);
    const visible = segments.slice(0, i + 1).map(([, sentence], n) =>
      `<p class="context-sentence${n === i ? ' context-current' : ''}">${esc(sentence.trim())}</p>`
    ).join('');

    const last = i === segments.length - 1;
    let spaceGate = null;

    // Display Space-key reminders only when requested (e.g., during practice).
    const instruction = showInstructions
      ? `<div class="reading-instructions">${
          last
            ? 'Press <kbd>Space</kbd> to begin word-by-word reading'
            : 'Press <kbd>Space</kbd> to reveal the next sentence'
        }</div>`
      : '';

    return {
      type: jsPsychHtmlKeyboardResponse,
      choices: [' '],
      // Advance on key PRESS (standard self-paced reading): the sentence is
      // replaced as soon as Space goes down. A key that is still held from the
      // previous screen is ignored (jsPsych allow_held_key: false).
      wait_for_key_release: false,

      stimulus:
        `<div class="reading-panel story-panel">` +
        `<div class="item-counter">${esc(itemLabel(row, position))}</div>` +
        `<div class="reading-text context-body">` +
        `<div class="context-size-guide" aria-hidden="true">${fullContext}</div>` +
        `<div class="context-visible">${visible}</div></div>` +
        instruction +
        `</div>`,

      // Keep the existing window size; ensure only visible sentences scroll.
      on_load: () => {
        prepareNarrativeScroll(i > 0);

        // Capture Space before jsPsych's keyboard listener can accept it.
        // Early or held-down presses are ignored; the participant must press
        // again after the minimum time. This does not affect word trials.
        if (minDisplayMs > 0) {
          const appearedAt = performance.now();
          spaceGate = event => {
            if ((event.code === 'Space' || event.key === ' ') &&
                (event.repeat || performance.now() - appearedAt < minDisplayMs)) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          };
          window.addEventListener('keydown', spaceGate, true);
        }
      },
      on_finish: () => {
        if (spaceGate) window.removeEventListener('keydown', spaceGate, true);
        spaceGate = null;
      },

      data: {
        ...baseData(row, position, assignment),
        phase: 'sentence',
        sentence: sentenceName,
        cumulative: true,
        visible_sentence_count: i + 1,
        min_sentence_display_ms: minDisplayMs
      }
    };
  });
}

function maskedWord() {
  // A constant placeholder for every hidden word, regardless of word length.
  return '---';
}

function movingWindowHTML(textWords, currentIndex, position, row) {
  // A proportional font (Arial) is used for BOTH context and critical
  // sentence. Every hidden word uses exactly three dashes. Each slot
  // contains BOTH its real word and the three-dash mask, stacked in one
  // CSS grid cell. Long words reserve their full width even while hidden,
  // so neither positions nor line wrapping change between word reveals.
  // Only the current real word is visible (non-cumulative moving window).
  const spans = textWords.map((word, i) => {
    const active = i === currentIndex;
    return `<span class="mw-slot ${active ? 'mw-current' : 'mw-masked'}">` +
      `<span class="mw-real" aria-hidden="${!active}">${esc(word)}</span>` +
      `<span class="mw-mask" aria-hidden="true">${maskedWord()}</span></span>`;
  });
  // During self-paced reading, show only the word and stationary dashes.
  // Instructions are provided beforehand, not repeated in this timed region.
  return `<div class="reading-panel word-panel"><div class="reading-text word-body">` +
    `<div class="moving-window" aria-label="Word-by-word reading">${spans.join('')}</div></div></div>`;
}

// Fit each critical continuation into one centered line. Measure the full line,
// including every reserved word/mask slot, so its position remains unchanged
// as participants press Space. Only shrink text when viewport width requires it.
function fitCriticalLine() {
  const line = document.querySelector('.word-panel .moving-window');
  const wordBody = document.querySelector('.word-panel .word-body');
  const parent = document.querySelector('.jspsych-content');
  if (!line || !wordBody || !parent) return;

  const availableWidth = Math.max(1, parent.clientWidth - 2);
  const baseSize = 28;
  const baseGap = 22;
  wordBody.style.fontSize = `${baseSize}px`;
  line.style.columnGap = `${baseGap}px`;

  // CSS gives the line its intrinsic (unwrapped) width. When it does not fit,
  // scale both type and gaps equally, retaining proportions and centering.
  const naturalWidth = line.getBoundingClientRect().width;
  if (naturalWidth > availableWidth) {
    let scale = (availableWidth - 1) / naturalWidth;
    wordBody.style.fontSize = `${baseSize * scale}px`;
    line.style.columnGap = `${baseGap * scale}px`;
    // Compensate for small font metrics/rounding differences across browsers.
    for (let attempt = 0; attempt < 3 &&
         line.getBoundingClientRect().width > availableWidth; attempt++) {
      scale *= 0.995;
      wordBody.style.fontSize = `${baseSize * scale}px`;
      line.style.columnGap = `${baseGap * scale}px`;
    }
  }
}

function makeWordTrials(row, position, assignment) {
  // Word-by-word presentation of the entire sixth, critical sentence.
  const continuation = words(row.is_practice ? row.practice_continuation : row.critical);
  let criticalStartedAt = null;
  let criticalRTSum = 0;
  let predicateAt = -1;
  if (!row.is_practice) {
    predicateAt = continuation.findIndex(w =>
      w.toLowerCase().replace(/[^\p{L}]/gu, '') === row.predicate);
    if (predicateAt < 0) throw new Error(`Cannot locate critical predicate for ${row.item_id}`);
    if (predicateAt === 0) throw new Error(`Critical sentence lacks a target before predicate: ${row.item_id}`);
  }
  return continuation.map((word, index) => {
    let region = row.is_practice ? 'practice_word' : 'target';
    if (!row.is_practice) {
      if (index === predicateAt) region = 'predicate';
      else if (index === predicateAt + 1) region = 'modifier';
      else if (index === predicateAt + 2) region = 'adjective';
      else if (index > predicateAt + 2) region = 'spillover';
    }
    return {
      type: jsPsychHtmlKeyboardResponse,
      // Advance on key PRESS: the next word appears as soon as Space goes down,
      // so each word is on screen exactly for its recorded rt. Holding Space
      // does not advance further words (jsPsych allow_held_key: false).
      choices: [' '], wait_for_key_release: false,
      stimulus: movingWindowHTML(continuation, index, position, row),
      on_load: () => {
        if (index === 0) { criticalStartedAt = performance.now(); criticalRTSum = 0; }
        fitCriticalLine();
      },
      on_finish: (data) => {
        criticalRTSum += Number(data.rt) || 0;
        if (index === continuation.length - 1) {
          data.critical_sentence_rt_ms = Math.round(performance.now() - criticalStartedAt);
          data.critical_word_rt_sum_ms = Math.round(criticalRTSum);
        }
      },
      data: {
        ...baseData(row, position, assignment),
        phase: 'word', region, sentence_index: 6,
        word, word_index: index + 1,
        critical_index: index + 1,
        n_words: continuation.length
      }
    };
  });
}

// Shuffle the order of answer choices independently for every question on each
// participant's run. Preserve the original (1-based) option index for scoring.
// Question order is deliberately NOT shuffled, nor is the ordered 1–6 scale.
function shuffleOptions(options) {
  const shuffled = options.map((text, index) => ({text, sourceIndex: index + 1}));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

// The practice questionnaire mirrors the experiment's five-step sequence:
// three factual recall questions, a pair of practice sliders (inserted at the
// position given in practice.js, as question 3), and a 1–6 clarity rating.
// The sliders use the same format as the experiment's question 3 so that
// participants try them once before the main vignettes.
function makePracticeQuestionTrials(row, q, position, assignment, jsPsych) {
  const orders = new Map();
  const nextButton = '<div style="display:flex;justify-content:flex-end;margin-top:18px">' +
    '<button type="button" class="jspsych-btn question-next" disabled>Next</button></div>';
  const steps = q.questions.map(question => ({kind: 'choice', question}));
  if (q.sliders) steps.splice(q.sliders.position - 1, 0, {kind: 'sliders', sliders: q.sliders.prompts});
  steps.push({kind: 'rating'});
  const total = steps.length;
  const required = step => step.kind === 'choice' ? [step.question.id]
    : step.kind === 'sliders' ? step.sliders.map(s => s.id) : ['clarity'];
  const stepOpen = index => `<section class="question-step${index === 0 ? ' is-active' : ''}" ` +
    `data-step="${index}" ${index === 0 ? '' : 'hidden'}>`;

  const scale = [1, 2, 3, 4, 5, 6].map(value => {
    const endpoint = value === 1
      ? '<span class="likert-endpoint">Strongly disagree</span>'
      : value === 6 ? '<span class="likert-endpoint">Strongly agree</span>' : '';
    return `<li><input type="radio" id="practice-rating-${value}" ` +
      `name="practice-rating" value="${value}">` +
      `<label for="practice-rating-${value}">` +
      `<span class="likert-number">${value}</span>${endpoint}</label></li>`;
  }).join('');

  const sections = steps.map((step, index) => {
    if (step.kind === 'choice') {
      const question = step.question;
      const shuffled = shuffleOptions(question.choices);
      orders.set(question.id, shuffled);
      const choicesHTML = shuffled.map(option =>
        `<label class="question-option"><input type="radio" name="practice-${esc(question.id)}" ` +
        `value="${option.sourceIndex}"><span>${esc(option.text)}</span></label>`
      ).join('');
      return stepOpen(index) +
        `<fieldset class="question-fieldset"><legend class="question-prompt">` +
        `<span class="question-number">${index + 1}.</span> ${esc(question.prompt)}</legend>` +
        `<div class="question-options">${choicesHTML}</div></fieldset>` + nextButton + `</section>`;
    }
    if (step.kind === 'sliders') {
      return stepOpen(index) +
        sliderPairHTML(step.sliders.map(s => [`practice-${s.id}`, s.prompt]), index + 1) +
        nextButton + `</section>`;
    }
    return stepOpen(index) +
      `<fieldset class="question-fieldset"><legend class="question-prompt">` +
      `<span class="question-number">${index + 1}.</span> ${esc(q.rating_prompt)}</legend>` +
      `<ul class="jspsych-survey-likert-opts">${scale}</ul></fieldset>` + nextButton + `</section>`;
  });

  return [{
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: `<div id="question-sequence" class="question-sequence">` +
      `<div class="question-heading">Practice vignette ` +
      `<span id="question-progress">Question 1 of ${total} · Select an answer, then click Next</span></div>` +
      `<div class="question-stage">${sections.join('')}</div></div>`,
    data: {
      ...baseData(row, position, assignment),
      phase: 'questions', question_set: 'independent_practice_questions'
    },
    on_load: () => {
      const container = document.getElementById('question-sequence');
      const progress = document.getElementById('question-progress');
      let current = 0;
      let startedAt = performance.now();
      let finished = false;
      const answers = {};
      const questionRTs = {};
      const complete = () => required(steps[current]).every(key => answers[key] !== undefined);
      const keyFor = name => name === 'practice-rating' ? 'clarity' : name.replace(/^practice-/, '');

      function handleAnswer(event) {
        const input = event.target;
        if (!input.matches('input[type="radio"]') || finished) return;
        const step = input.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        const key = keyFor(input.name);
        if (!required(steps[current]).includes(key)) return;
        answers[key] = Number(input.value);
        // Preserve the existing RT definition: onset until answer selection.
        questionRTs[key] = Math.round(performance.now() - startedAt);
        step.querySelector('.question-next').disabled = !complete();
      }
      function handleNext(event) {
        const button = event.target.closest('.question-next');
        if (!button || button.disabled || finished) return;
        const step = button.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        if (!complete()) return;
        if (current === total - 1) {
          finished = true;
          container.removeEventListener('change', handleAnswer);
          container.removeEventListener('click', handleNext);
          const recorded = {
            response: {},
            practice_clarity_rating: answers.clarity,
            practice_clarity_rt: questionRTs.clarity
          };
          for (const question of q.questions) {
            const displayed = orders.get(question.id);
            const sourceIndex = answers[question.id];
            const shownIndex = displayed.findIndex(option => option.sourceIndex === sourceIndex);
            recorded[`practice_${question.id}_answer`] = sourceIndex;
            recorded[`practice_${question.id}_shown_at`] = shownIndex + 1;
            recorded[`practice_${question.id}_order`] = displayed.map(o => o.sourceIndex).join('-');
            recorded[`practice_${question.id}_rt`] = questionRTs[question.id];
            recorded[`practice_${question.id}_correct`] = sourceIndex === question.correct_index;
            recorded.response[question.id] = displayed[shownIndex].text;
          }
          // Practice sliders: position 0 = Not at all, 50 = Partly, 100 = Clearly.
          for (const s of (q.sliders ? q.sliders.prompts : [])) {
            recorded[`practice_${s.id}_rating`] = answers[s.id];
            recorded[`practice_${s.id}_rt`] = questionRTs[s.id];
            recorded.response[s.id] = answers[s.id];
          }
          recorded.response.clarity = answers.clarity - 1;
          requestAnimationFrame(() => jsPsych.finishTrial(recorded));
          return;
        }
        step.hidden = true;
        step.classList.remove('is-active');
        current += 1;
        const next = container.querySelector(`.question-step[data-step="${current}"]`);
        next.hidden = false;
        next.classList.add('is-active');
        progress.textContent = `Question ${current + 1} of ${total} · Select an answer, then click Next`;
        startedAt = performance.now();
      }
      // Sliders: the first click, drag, or arrow key places the marker and counts
      // as an answer (pointerup also catches a click exactly at the midpoint).
      container.querySelectorAll('.access-range').forEach(slider => {
        const key = keyFor(slider.name);
        const touch = () => {
          const step = slider.closest('.question-step');
          if (finished || Number(step.dataset.step) !== current) return;
          slider.classList.remove('unset');
          answers[key] = Number(slider.value);
          slider.setAttribute('aria-valuetext', String(slider.value));
          questionRTs[key] = Math.round(performance.now() - startedAt);
          step.querySelector('.question-next').disabled = !complete();
        };
        ['input', 'change', 'pointerup'].forEach(type => slider.addEventListener(type, touch));
      });
      container.addEventListener('change', handleAnswer);
      container.addEventListener('click', handleNext);
    }
  }];
}

// Perceived-access ratings (question 3): two sliders from 0 to 100 with three
// labelled points (0 = Not at all, 50 = Partly, 100 = Clearly). The marker is
// hidden until the participant clicks or drags, so there is no default answer.
// There is no correct answer; compare with the assigned access
// (visual/auditory columns) in analysis.
const ACCESS_ANCHORS = [['Not at all', 0], ['Partly', 50], ['Clearly', 100]];
const ACCESS_SLIDER_STYLE = `<style>
  .access-slider {width:min(100%,640px);margin:6px 0 0 4px;}
  .access-hint {font:400 17px/1.4 Arial,Helvetica,sans-serif;color:#555;margin:-12px 0 14px;}
  .access-range {-webkit-appearance:none;appearance:none;display:block;width:100%;
    height:32px;margin:0;background:transparent;cursor:pointer;}
  .access-range::-webkit-slider-runnable-track {height:6px;background:#c9c9c9;border-radius:3px;}
  .access-range::-moz-range-track {height:6px;background:#c9c9c9;border-radius:3px;}
  .access-range::-webkit-slider-thumb {-webkit-appearance:none;appearance:none;width:22px;
    height:22px;margin-top:-8px;border:0;border-radius:50%;background:#222;}
  .access-range::-moz-range-thumb {width:22px;height:22px;border:0;border-radius:50%;background:#222;}
  .access-range.unset::-webkit-slider-thumb {opacity:0;}
  .access-range.unset::-moz-range-thumb {opacity:0;}
  .access-range:focus-visible {outline:3px solid #777;outline-offset:4px;}
  .access-ticks, .access-anchors {display:flex;justify-content:space-between;padding:0 10px;}
  .access-ticks {margin-top:-4px;}
  .access-ticks span {width:2px;height:12px;background:#777;}
  .access-anchors {margin-top:6px;font:400 22px/1.3 Arial,Helvetica,sans-serif;color:#111;}
  .access-anchors span {width:2px;display:flex;justify-content:center;white-space:nowrap;}
  .access-anchors span:first-child {justify-content:flex-start;}
  .access-anchors span:last-child {justify-content:flex-end;}
</style>`;

// Two (or more) sliders on one question screen, shared by the experiment's
// question 3 and the practice. pairs: [[inputName, prompt], ...]; the first
// slider carries the question number and the "Click or drag" hint.
function sliderPairHTML(pairs, number) {
  return ACCESS_SLIDER_STYLE + pairs.map(([name, prompt], i) =>
    `<fieldset class="question-fieldset"${i ? ' style="margin-top:34px"' : ''}><legend class="question-prompt">` +
    (i === 0 ? `<span class="question-number">${number}.</span> ` : '') + `${esc(prompt)}</legend>` +
    (i === 0 ? `<p class="access-hint">Click or drag on each line to give your answer.</p>` : '') +
    `<div class="access-slider">` +
    `<input type="range" class="access-range unset" name="${name}" min="0" max="100" step="1" ` +
    `value="50" aria-label="${esc(prompt)}" aria-valuetext="No answer yet">` +
    `<div class="access-ticks" aria-hidden="true">${ACCESS_ANCHORS.map(() => '<span></span>').join('')}</div>` +
    `<div class="access-anchors" aria-hidden="true">` +
    ACCESS_ANCHORS.map(([label]) => `<span>${esc(label)}</span>`).join('') +
    `</div></div></fieldset>`).join('');
}

function makeQuestionTrials(row, q, position, assignment, jsPsych) {
  if (row.is_practice)
    return makePracticeQuestionTrials(row, q, position, assignment, jsPsych);
  // One question at a time with a Next button; every answer is required.
  // Step order: 1 location, 2 impression source, 3 see/hear ratings,
  // 4 observer activity, 5 plausibility (1–6).
  const choiceSpecs = {
    location: [row.q_location, notEmpty([q.location_1, q.location_2, q.location_3, q.location_4])],
    impression: [row.q_impression, notEmpty([q.impression_1, q.impression_2, q.impression_3, q.impression_4])],
    activity: [row.q_activity, notEmpty([q.activity_1, q.activity_2, q.activity_3, q.activity_4])]
  };
  const STEPS = ['location', 'impression', 'access', 'activity', 'plausibility'];
  const nextButton = '<div style="display:flex;justify-content:flex-end;margin-top:18px">' +
    '<button type="button" class="jspsych-btn question-next" disabled>Next</button></div>';
  const orders = new Map();
  const stepOpen = index => `<section class="question-step${index === 0 ? ' is-active' : ''}" ` +
    `data-step="${index}" ${index === 0 ? '' : 'hidden'}>`;

  function choiceStep(name, index) {
    const [prompt, options] = choiceSpecs[name];
    if (new Set(options).size !== options.length)
      throw new Error(`Duplicate answer choice in ${row.item_id}, question ${name}`);
    const shuffled = shuffleOptions(options);
    orders.set(name, shuffled);
    const optionsHTML = shuffled.map(option =>
      `<label class="question-option"><input type="radio" name="answer-${name}" ` +
      `value="${option.sourceIndex}"><span>${esc(option.text)}</span></label>`
    ).join('');
    return stepOpen(index) +
      `<fieldset class="question-fieldset"><legend class="question-prompt">` +
      `<span class="question-number">${index + 1}.</span> ${esc(prompt)}</legend>` +
      `<div class="question-options">${optionsHTML}</div></fieldset>` + nextButton + `</section>`;
  }

  function accessStep(index) {
    return stepOpen(index) +
      sliderPairHTML([['answer-see', row.q_access_see], ['answer-hear', row.q_access_hear]], index + 1) +
      nextButton + `</section>`;
  }

  const scale = [1, 2, 3, 4, 5, 6].map(value => {
    const endpoint = value === 1
      ? '<span class="likert-endpoint">Strongly disagree</span>'
      : value === 6
        ? '<span class="likert-endpoint">Strongly agree</span>'
        : '';
    return `<li><input type="radio" id="question-rating-${value}" ` +
      `name="answer-plausibility" value="${value}">` +
      `<label for="question-rating-${value}">` +
      `<span class="likert-number">${value}</span>${endpoint}</label></li>`;
  }).join('');
  const plausibilityStep = index => stepOpen(index) +
    `<fieldset class="question-fieldset"><legend class="question-prompt">` +
    `<span class="question-number">${index + 1}.</span> ${esc(row.q_plausibility)}</legend>` +
    `<ul class="jspsych-survey-likert-opts">${scale}</ul></fieldset>` + nextButton + `</section>`;

  const steps = STEPS.map((name, index) =>
    name === 'access' ? accessStep(index)
      : name === 'plausibility' ? plausibilityStep(index)
        : choiceStep(name, index));
  // The answers each step requires before Next is enabled.
  const REQUIRED = {location: ['location'], impression: ['impression'],
    access: ['see', 'hear'], activity: ['activity'], plausibility: ['plausibility']};

  return [{
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: `<div id="question-sequence" class="question-sequence">` +
      `<div class="question-heading">${esc(itemLabel(row, position))} ` +
      `<span id="question-progress">Question 1 of 5 · Select an answer, then click Next</span></div>` +
      `<div class="question-stage">${steps.join('')}</div></div>`,
    data: {
      ...baseData(row, position, assignment),
      phase: 'questions', question_set: 'all_five_sequential',
      plaus_type: q.plaus_type
    },
    on_load: () => {
      const container = document.getElementById('question-sequence');
      const progress = document.getElementById('question-progress');
      let current = 0;
      let startedAt = performance.now();
      let finished = false;
      const answers = {};
      const questionRTs = {};
      const complete = () => REQUIRED[STEPS[current]].every(key => answers[key] !== undefined);

      function handleAnswer(event) {
        const input = event.target;
        if (!input.matches('input[type="radio"]') || finished) return;
        const step = input.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        const key = input.name.replace(/^answer-/, '');
        if (!REQUIRED[STEPS[current]].includes(key)) return;
        answers[key] = Number(input.value);
        // Keep response time measured at answer selection, not Next click.
        questionRTs[key] = Math.round(performance.now() - startedAt);
        step.querySelector('.question-next').disabled = !complete();
      }

      function handleNext(event) {
        const button = event.target.closest('.question-next');
        if (!button || button.disabled || finished) return;
        const step = button.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        if (!complete()) return;

        if (current === STEPS.length - 1) {
          finished = true;
          container.removeEventListener('change', handleAnswer);
          container.removeEventListener('click', handleNext);
          const recorded = {
            response: {},
            q_plausibility_rating: answers.plausibility,
            q_plausibility_index: answers.plausibility - 1,
            q_plausibility_rt: questionRTs.plausibility,
            q_impression_correct: null,
            // Perceived access, slider position: 0 = Not at all, 50 = Partly, 100 = Clearly.
            q_access_see_rating: answers.see,
            q_access_see_rt: questionRTs.see,
            q_access_hear_rating: answers.hear,
            q_access_hear_rt: questionRTs.hear,
            q1_rt_ms: questionRTs.location,
            q2_rt_ms: questionRTs.impression,
            q3_rt_ms: Math.max(questionRTs.see, questionRTs.hear),
            q4_rt_ms: questionRTs.activity,
            q5_rt_ms: questionRTs.plausibility
          };
          for (const key of Object.keys(choiceSpecs)) {
            const displayed = orders.get(key);
            const sourceIndex = answers[key];
            const displayedIndex = displayed.findIndex(x => x.sourceIndex === sourceIndex);
            recorded[`q_${key}_answer`] = sourceIndex;
            recorded[`q_${key}_shown_at`] = displayedIndex + 1;
            recorded[`q_${key}_order`] = displayed.map(x => x.sourceIndex).join('-');
            recorded[`q_${key}_rt`] = questionRTs[key];
            recorded.response[key] = displayed[displayedIndex].text;
          }
          recorded.response.see = answers.see;
          recorded.response.hear = answers.hear;
          recorded.response.plausibility = answers.plausibility - 1;
          recorded.q_location_correct = null; // subjective viewpoint, not scored
          recorded.q_activity_correct = answers.activity === parseKey(q.activity_key);
          requestAnimationFrame(() => jsPsych.finishTrial(recorded));
          return;
        }

        step.hidden = true;
        step.classList.remove('is-active');
        current += 1;
        const next = container.querySelector(`.question-step[data-step="${current}"]`);
        next.hidden = false;
        next.classList.add('is-active');
        progress.textContent = `Question ${current + 1} of 5 · Select an answer, then click Next`;
        startedAt = performance.now();
      }

      // Sliders: the first click, drag, or arrow key places the marker and counts
      // as an answer (pointerup also catches a click exactly at the midpoint).
      container.querySelectorAll('.access-range').forEach(slider => {
        const key = slider.name.replace(/^answer-/, '');
        const touch = () => {
          const step = slider.closest('.question-step');
          if (finished || Number(step.dataset.step) !== current) return;
          slider.classList.remove('unset');
          answers[key] = Number(slider.value);
          slider.setAttribute('aria-valuetext', String(slider.value));
          questionRTs[key] = Math.round(performance.now() - startedAt);
          step.querySelector('.question-next').disabled = !complete();
        };
        ['input', 'change', 'pointerup'].forEach(type => slider.addEventListener(type, touch));
      });
      container.addEventListener('change', handleAnswer);
      container.addEventListener('click', handleNext);
    }
  }];
}

// Keep the original fixed-size .intro-panel from style.css. Reserve every
// section from the beginning so revealing instructions never shifts other text.
// The brief word demo uses the SAME .mw-slot/.mw-current/.mw-masked CSS as the
// actual critical sentence. Only one word is visible at a time, with fixed
// three-dash placeholders for every other word.
function makeCumulativeInstructionTrial(jsPsych, title, sections, demoWords = []) {
  let keyHandler = null;
  const titleHTML = title
    ? `<h2 style="font-size:24px;line-height:1.3;margin:0 0 16px">${esc(title)}</h2>`
    : '';
  const reservedSections = sections.map((section, i) => {
    // The three reading bullets are separate reveal steps with small gaps.
    // Reserve all their space from the start so nothing moves on reveal.
    const html = typeof section === 'string' ? section : section.html;
    const gap = i === sections.length - 1 ? 0 :
      (typeof section === 'string' ? 18 : (section.gapAfter ?? 18));
    return `<section class="instruction-section" aria-hidden="true" ` +
      `style="visibility:hidden;margin:0 0 ${gap}px">${html}</section>`;
  }).join('');
  return {
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: `<style>` +
      `body:has(#instruction-body) .jspsych-content-wrapper{` +
      `height:auto!important;min-height:100dvh!important;` +
      `align-items:safe center!important;justify-content:center!important}` +
      `body:has(#instruction-body) .jspsych-content{margin:18px auto!important}` +
      `</style>` +
      `<div class="reading-panel story-panel intro-panel" ` +
      `style="height:auto;max-height:none;overflow:visible">` +
      `<div class="reading-text context-body" id="instruction-body" ` +
      `style="font-size:clamp(19px,2.1vw,21px);line-height:1.24;` +
      `overflow:visible;flex:0 0 auto;min-height:auto">` +
      titleHTML +
      `<div id="instruction-visible" aria-live="polite">${reservedSections}</div></div>` +
      `<div class="reading-instructions" id="instruction-progress" ` +
      `style="height:70px;min-height:70px">` +
      `<span id="instruction-status">Press <kbd>Space</kbd> to reveal the first section.</span>` +
      `<button type="button" id="instruction-start-practice" class="jspsych-btn" ` +
      `style="display:none;font-size:18px;margin:2px 0 !important">Start practice</button></div></div>`,
    record_data: false,
    on_load: () => {
      const visible = document.getElementById('instruction-visible');
      const progress = document.getElementById('instruction-status');
      const startPractice = document.getElementById('instruction-start-practice');
      const reserved = Array.from(visible.children);
      const demo = document.getElementById('instruction-demo');
      const demoSlots = demo ? Array.from(demo.querySelectorAll('.mw-slot')) : [];
      let shown = 0;
      let demoIndex = -1; // Start fully masked; the first Space reveals "Read".
      // Begin the demonstration after the separate "Final sentence" bullet.
      const demoSectionCount = sections.findIndex(section =>
        (typeof section === 'string' ? section : section.html)
          .includes('id="instruction-demo"')) + 1;

      function showDemoWord(index) {
        demoSlots.forEach((slot, i) => {
          slot.classList.toggle('mw-current', i === index);
          slot.classList.toggle('mw-masked', i !== index);
          slot.querySelector('.mw-real').setAttribute('aria-hidden', String(i !== index));
        });
      }
      function updateProgress() {
        if (shown === sections.length) {
          progress.style.display = 'none';
          startPractice.style.display = 'inline-block';
        } else if (demoSlots.length && shown === demoSectionCount && demoIndex < demoSlots.length - 1) {
          progress.innerHTML = `Word-by-word demonstration: press <kbd>Space</kbd> ` +
            `to reveal ${demoIndex < 0 ? "the first word" : "the next word"} ` +
            `(${demoIndex + 1} of ${demoSlots.length} revealed).`;
        } else if (demoSlots.length && shown === demoSectionCount) {
          progress.innerHTML = 'Demonstration complete. Press <kbd>Space</kbd> for the next section.';
        } else {
          progress.innerHTML = 'Press <kbd>Space</kbd> to reveal the next section.';
        }
      }

      keyHandler = event => {
        if ((event.code !== 'Space' && event.key !== ' ') || event.repeat) return;
        event.preventDefault();
        // The final step is an explicit button, not another Space press.
        if (shown === sections.length) return;
        // Follow the real moving-window rule: only the current word is shown.
        // Do not hide, move, or reflow any other part of the instructions.
        if (demoSlots.length && shown === demoSectionCount && demoIndex < demoSlots.length - 1) {
          demoIndex += 1;
          showDemoWord(demoIndex);
          updateProgress();
          return;
        }
        reserved[shown].style.visibility = 'visible';
        reserved[shown].removeAttribute('aria-hidden');
        shown += 1;
        updateProgress();
      };
      document.addEventListener('keydown', keyHandler);
      startPractice.addEventListener('click', () => {
        if (shown !== sections.length) return;
        document.removeEventListener('keydown', keyHandler);
        keyHandler = null;
        jsPsych.finishTrial();
      });
    },
    on_finish: () => {
      if (keyHandler) document.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
  };
}

function makeIntroTrial(jsPsych) {
  // Single cumulative instruction page. Each line has its own reserved space.
  // The demo follows the real word-by-word masking procedure; no word is
  // visible before its first Space press.
  const demonstration = words('Read one word at a time.');
  const maskedDemo = demonstration.map(word =>
    `<span class="mw-slot mw-masked">` +
    `<span class="mw-real" aria-hidden="true">${esc(word)}</span>` +
    `<span class="mw-mask" aria-hidden="true">---</span></span>`
  ).join('');
  const bulletStyle = 'margin:0;padding-left:1.2em;line-height:1.24';
  return makeCumulativeInstructionTrial(jsPsych, '', [
    // Intro, then one reading bullet per Space press.
    {html: `<p style="margin:0;line-height:1.24">` +
      `In this experiment, you will read <strong>36 vignettes</strong> ` +
      `(short stories about everyday situations) and answer some questions.</p>`,
      gapAfter: 5},
    {html: `<ul style="${bulletStyle}"><li style="margin:0">` +
      `Press <kbd>Space</kbd> to advance to the next sentence.</li></ul>`,
      gapAfter: 4},
    {html: `<ul style="${bulletStyle}"><li style="margin:0">` +
      `<strong>Read naturally and at a comfortable pace.</strong></li></ul>`,
      gapAfter: 4},
    {html: `<ul style="${bulletStyle}"><li style="margin:0">` +
      `We are interested in how you naturally understand and imagine each situation.</li></ul>`,
      gapAfter: 4},
    {html: `<ul style="${bulletStyle}">` +
      `<li style="margin:0"><strong>Final sentence:</strong>` +
        `<ul style="margin:5px 0 0;padding-left:1.2em;list-style-type:circle">` +
        `<li style="margin:0 0 5px">` +
          `<div id="instruction-demo" class="moving-window" ` +
          `aria-label="Word-by-word demonstration" ` +
          `style="display:inline-flex;justify-content:flex-start;` +
          `font-size:clamp(13px,2.1vw,20px);line-height:1.3;` +
          `column-gap:clamp(3px,1.2vw,7px);max-width:100%;vertical-align:middle">` +
          maskedDemo + `</div></li>` +
        `<li style="margin:0 0 3px">Hidden words appear as three dashes (---).</li>` +
        `<li style="margin:0">Press <kbd>Space</kbd> to advance.</li>` +
        `</ul></li></ul>`,
      gapAfter: 5},
    // These are top-level bullets following "Final sentence," not sub-bullets.
    {html: `<ul style="${bulletStyle}"><li style="margin:0">` +
      `No right or wrong answers for some questions.</li></ul>`,
      gapAfter: 5},
    {html: `<ul style="${bulletStyle}"><li style="margin:0;` +
      `color:#b91c1c;font-size:clamp(24px,2.65vw,27px);line-height:1.15;` +
      `font-weight:700">There is no need to overthink your responses.</li></ul>`,
      gapAfter: 10},
    `<p style="margin:0;line-height:1.24">Before we begin, ` +
      `you need to do at least <strong>1 practice vignette</strong>, ` +
      `which you can repeat if needed.</p>`
  ], demonstration);
}

// Final questionnaire: four button-driven pages after all 36 vignettes.
// Radio values, ordinal codes and answer times are included in the same
// jsPsych dataset as the reading trials; DataPipe submits it when the timeline ends.
const END_SURVEY_STYLES = `<style>
    body:has(#end-survey) .jspsych-content-wrapper {
      height:auto!important;min-height:100dvh!important;
      align-items:safe center!important;justify-content:center!important;
    }
    body:has(#end-survey) .jspsych-content {
      width:min(94vw,940px)!important;max-width:940px!important;
      margin:24px auto!important;
    }
    #end-survey {box-sizing:border-box;width:100%;background:#fff;
      border:1px solid #d8d8d8;border-radius:7px;text-align:left;
      padding:clamp(22px,3.3vw,36px);font-family:Arial,Helvetica,sans-serif;
      color:#111;}
    #end-survey .end-survey-progress {font-size:15px;color:#555;margin:0 0 12px;}
    #end-survey h2 {font-size:clamp(25px,3vw,32px);margin:0 0 28px;line-height:1.25;}
    #end-survey .end-survey-question {border:0;border-bottom:1px solid #eee;
      margin:0 0 24px;padding:0 0 24px;min-width:0;}
    #end-survey .end-survey-question legend {font-size:clamp(21px,2.3vw,25px);
      font-weight:600;line-height:1.4;margin-bottom:16px;width:100%;}
    #end-survey .end-survey-choices {display:grid;gap:9px;}
    #end-survey .end-survey-option {display:flex;gap:12px;align-items:flex-start;
      width:fit-content;max-width:100%;font-size:clamp(18px,2vw,21px);
      line-height:1.4;cursor:pointer;padding:4px 0;}
    #end-survey .end-survey-option input {flex:none;width:19px;height:19px;
      margin:4px 0 0;accent-color:#222;cursor:pointer;}
    #end-survey .end-survey-next {display:block;margin:16px 0 0 auto;
      font:bold 19px Arial,Helvetica,sans-serif;background:#253f65;color:#fff;
      border:0;border-radius:6px;padding:13px 24px;cursor:pointer;}
    #end-survey .end-survey-next:focus-visible {outline:3px solid #608fdd;outline-offset:3px;}
    @media(max-width:420px) {#end-survey h2 {margin-bottom:20px;}
      #end-survey .end-survey-question {margin-bottom:18px;padding-bottom:17px;}}
  </style>`;

function makePostExperimentQuestionnaireTrial(jsPsych, spec, pageNumber, totalPages) {
  const lastPage = pageNumber === totalPages;
  const fields = spec.questions.map((question) => {
    // Open-ended question: a required free-text box (whitespace alone is rejected).
    if (question.open) {
      return `<fieldset class="end-survey-question">` +
        `<legend><label for="${esc(question.key)}">${esc(question.prompt)}</label></legend>` +
        `<textarea id="${esc(question.key)}" name="${esc(question.key)}" rows="5" maxlength="2000" required ` +
        `style="width:100%;box-sizing:border-box;font:400 clamp(18px,2vw,21px)/1.45 Arial,Helvetica,sans-serif;` +
        `padding:10px 12px;border:1px solid #bbb;border-radius:5px;resize:vertical"></textarea></fieldset>`;
    }
    const options = question.answers.map((label, i) =>
      `<label class="end-survey-option"><input type="radio" ` +
      `name="${esc(question.key)}" value="${i + 1}" ` +
      `${i === 0 ? 'required' : ''}><span>${esc(label)}</span></label>`
    ).join('');
    return `<fieldset class="end-survey-question">` +
      `<legend>${esc(question.prompt)}</legend>` +
      `<div class="end-survey-choices">${options}</div></fieldset>`;
  }).join('');
  const style = END_SURVEY_STYLES;
  return {
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: style +
      `<main id="end-survey"><p class="end-survey-progress">Section ${pageNumber} of ${totalPages}</p>` +
      `<h2>${esc(spec.title)}</h2><form id="end-survey-form">${fields}` +
      `<button class="end-survey-next" type="submit">${lastPage ? 'Submit Response' : 'Next Section'}</button>` +
      `</form></main>`,
    data: {
      task: lastPage ? 'completion' : 'post_reading_questionnaire',
      phase: lastPage ? 'end' : spec.phase,
      questionnaire_section: spec.phase,
      questionnaire_page: pageNumber,
      ...(lastPage ? {completed: true} : {})
    },
    on_load: () => {
      const form = document.getElementById('end-survey-form');
      const started = performance.now();
      const answerTimes = Object.create(null);
      let submitted = false;
      // Time of the last change to each answer (typing counts for open questions).
      const noteTime = event => {
        const name = event.target?.name;
        if (event.target?.tagName === 'TEXTAREA') event.target.setCustomValidity('');
        if (name && spec.questions.some(q => q.key === name)) {
          answerTimes[name] = Math.round(performance.now() - started);
        }
      };
      form.addEventListener('change', noteTime);
      form.addEventListener('input', noteTime);
      form.addEventListener('submit', event => {
        event.preventDefault();
        for (const question of spec.questions.filter(q => q.open)) {
          const box = form.querySelector(`textarea[name="${question.key}"]`);
          box.setCustomValidity(box.value.trim() ? '' : 'Please answer this question.');
        }
        if (submitted || !form.reportValidity()) return;
        const data = {
          task: lastPage ? 'completion' : 'post_reading_questionnaire',
          phase: lastPage ? 'end' : spec.phase,
          questionnaire_section: spec.phase,
          questionnaire_page: pageNumber,
          ...(lastPage ? {completed: true} : {}),
          questionnaire_page_rt_ms: Math.round(performance.now() - started)
        };
        for (const question of spec.questions) {
          if (question.open) {
            const text = form.querySelector(`textarea[name="${question.key}"]`).value.trim();
            if (!text) return;
            data[question.key] = text;
            data[`${question.key}_rt_ms`] = answerTimes[question.key] ?? null;
            continue;
          }
          const selected = form.querySelector(`input[name="${question.key}"]:checked`);
          if (!selected) return;
          const rating = Number(selected.value);
          data[question.key] = question.answers[rating - 1];
          data[`${question.key}_code`] = rating;
          data[`${question.key}_rt_ms`] = answerTimes[question.key] ?? null;
        }
        submitted = true;
        form.querySelector('button[type="submit"]').disabled = true;
        jsPsych.finishTrial(data);
      });
    }
  };
}

// Section 3 uses two published Psi-Q item prompts, directly rated 0-10.
// They are selected items, not the complete standardized questionnaire.
// Both ratings appear together; no Ready button or waiting period.
function makePostExperimentImageryTrial(jsPsych, spec, pageNumber, totalPages) {
  const extraStyles = `<style>
    #end-survey .imagery-intro {font-size:clamp(18px,2vw,21px);
      line-height:1.5;color:#333;margin:0 0 24px;}
    #end-survey .imagery-anchors {display:flex;justify-content:space-between;
      flex-wrap:wrap;gap:7px 20px;margin:0 0 22px;
      font-size:clamp(15px,1.8vw,18px);color:#444;}
    #end-survey .imagery-scale {display:grid;grid-template-columns:repeat(11,minmax(0,1fr));
      gap:6px;width:100%;max-width:770px;}
    #end-survey .imagery-score {display:flex;flex-direction:column;
      align-items:center;justify-content:center;gap:7px;cursor:pointer;
      padding:8px 3px;font:500 19px/1.2 Arial,Helvetica,sans-serif;
      border:1px solid #e1e1e1;border-radius:5px;min-width:0;}
    #end-survey .imagery-score:has(input:checked) {background:#f0f4f9;border-color:#526f99;}
    #end-survey .imagery-score input {accent-color:#253f65;width:19px;height:19px;
      margin:0;cursor:pointer;}
    #end-survey .imagery-score:focus-within {outline:2px solid #608fdd;outline-offset:2px;}
    @media (max-width:540px) {
      #end-survey .imagery-scale {grid-template-columns:repeat(6,minmax(0,1fr));}
      #end-survey .imagery-score {font-size:17px;min-height:54px;padding:7px 1px;}
    }
  </style>`;
  const questionsHTML = spec.questions.map(q => {
    const scale = Array.from({length:11},(_,rating) =>
      `<label class="imagery-score"><input type="radio" name="${esc(q.key)}" ` +
      `value="${rating}" ${rating === 0 ? 'required' : ''} ` +
      `aria-label="${rating} out of 10"><span>${rating}</span></label>`).join('');
    return `<fieldset class="end-survey-question">` +
      `<legend>${esc(q.prompt)}</legend>` +
      `<div class="imagery-scale" role="group" aria-label="Imagery vividness rating, 0 to 10">` +
      `${scale}</div></fieldset>`;
  }).join('');
  return {
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: END_SURVEY_STYLES + extraStyles +
      `<main id="end-survey"><p class="end-survey-progress">Section ${pageNumber} of ${totalPages}</p>` +
      `<h2>${esc(spec.title)}</h2>` +
      `<p class="imagery-intro">Please try to form each mental image or sound below. ` +
      `Rate how clear and vivid it is in your mind.</p>` +
      `<div class="imagery-anchors"><span><strong>0</strong> — No image at all</span>` +
      `<span><strong>10</strong> — As clear and vivid as real life</span></div>` +
      `<form id="imagery-rating-form">${questionsHTML}` +
      `<button class="end-survey-next" type="submit">Next Section</button></form></main>`,
    data: {
      task: 'post_reading_questionnaire',
      phase: spec.phase,
      questionnaire_section: spec.phase,
      questionnaire_page: pageNumber
    },
    on_load: () => {
      const form = document.getElementById('imagery-rating-form');
      const started = performance.now();
      const answerTimes = Object.create(null);
      let submitted = false;
      form.addEventListener('change', event => {
        const key = event.target?.name;
        if (spec.questions.some(q => q.key === key)) {
          answerTimes[key] = Math.round(performance.now() - started);
        }
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (submitted || !form.reportValidity()) return;
        const data = {
          task: 'post_reading_questionnaire',
          phase: spec.phase,
          questionnaire_section: spec.phase,
          questionnaire_page: pageNumber,
          questionnaire_page_rt_ms: Math.round(performance.now() - started)
        };
        for (const q of spec.questions) {
          const input = form.querySelector(`input[name="${q.key}"]:checked`);
          if (!input) return;
          const score = Number(input.value);
          if (!Number.isInteger(score) || score < 0 || score > 10) return;
          data[q.key] = score;
          data[`${q.key}_code`] = score;
          data[`${q.key}_rt_ms`] = answerTimes[q.key] ?? null;
        }
        submitted = true;
        form.querySelector('button[type="submit"]').disabled = true;
        jsPsych.finishTrial(data);
      });
    }
  };
}

function makePostExperimentQuestionnaire(jsPsych) {
  const specifications = [
    {
      // Asked first, before the imagery items can suggest what the study was about.
      title: 'About This Study', phase: 'study_awareness',
      questions: [
        {key: 'study_purpose_guess', open: true,
          prompt: 'What do you think this study was about?'}
      ]
    },
    {
      title: 'Language Background', phase: 'language_background',
      questions: [
        {key: 'language_background', prompt: 'Which best describes your language background?', answers: [
          'English is my only first language.',
          'English is one of my first languages.',
          'I learned English after acquiring another language.',
          'Prefer not to answer.'
        ]},
        {key: 'english_reading_proficiency', prompt: 'How would you rate your English reading proficiency?', answers: [
          'Beginner', 'Fair', 'Good', 'Very good', 'Excellent', 'Prefer not to answer.'
        ]}
      ]
    },
    {
      title: 'Visual and Auditory Imagery', phase: 'visual_auditory_imagery',
      questions: [
        {key: 'visual_imagery_clarity',
          prompt: 'Imagine the appearance of a sunset.'},
        {key: 'auditory_imagery_clarity',
          prompt: 'Imagine the sound of a car horn.'}
      ]
    },
    {
      title: 'Attention and Reading Experience', phase: 'attention_reading',
      questions: [
        {key: 'mind_wandering',
          prompt: 'During the reading experiment, how often did your mind wander?',
          answers: ['Never', 'Rarely', 'Sometimes', 'Often', 'Very often']},
        {key: 'attention_difficulty',
          prompt: 'How difficult was it to maintain your attention throughout the experiment?',
          answers: [
            'Not at all difficult', 'Slightly difficult', 'Moderately difficult',
            'Very difficult', 'Extremely difficult'
          ]}
      ]
    }
  ];
  return specifications.map((spec, index) =>
    spec.phase === 'visual_auditory_imagery'
      ? makePostExperimentImageryTrial(jsPsych, spec, index + 1, specifications.length)
      : makePostExperimentQuestionnaireTrial(jsPsych, spec, index + 1, specifications.length));
}

function makeTextTrial(html) {
  return {type: jsPsychHtmlKeyboardResponse, choices:[' '], wait_for_key_release:true,
    stimulus:`<div class="reading-panel"><div class="reading-text">${html}</div>` +
      '<div class="reading-instructions">Press <kbd>Space</kbd> to continue</div></div>',
    record_data: false};
}

// Show the supplied consent form verbatim before any participant assignment.
// No jsPsych or DataPipe data is collected before the participant consents.
async function obtainConsent() {
  const response = await fetch('consent.html', {cache: 'no-store'});
  if (!response.ok) throw new Error(`Unable to load consent.html: HTTP ${response.status}`);
  document.body.innerHTML = `<main id="consent-gate">${await response.text()}</main>`;
  const checkbox = document.getElementById('consent_checkbox');
  const start = document.getElementById('start');
  if (!checkbox || !start) throw new Error('Consent form is missing its checkbox or Start button.');
  start.disabled = true;
  const decline = document.createElement('button');
  decline.type = 'button';
  decline.textContent = 'I do not agree';
  start.insertAdjacentElement('afterend', decline);
  const decision = await new Promise(resolve => {
    checkbox.addEventListener('change', () => { start.disabled = !checkbox.checked; });
    start.addEventListener('click', () => { if (checkbox.checked) resolve(true); });
    decline.addEventListener('click', () => resolve(false));
  });
  if (decision) {
    document.body.innerHTML = '<div id="boot-status" role="status">Starting the reading experiment…</div>';
  } else {
    document.body.innerHTML = '<main id="consent-gate"><h2>You chose not to participate.</h2><p>The experiment has not started. You may close this tab.</p></main>';
  }
  return decision;
}

// SONA replaces %SURVEY_CODE% in the Study URL with a unique code for each
// sign-up. The code is not necessarily the student's SONA account ID.
// Keep ?id= compatible with the existing SONA setup; also accept the common
// ?survey_code= and ?sona_id= variants without changing the experiment URL.
function readSonaIdentity(search) {
  const params = new URLSearchParams(search);
  const supplied = ['id', 'survey_code', 'sona_id']
    .map(name => ({name, value: (params.get(name) || '').trim()}))
    .filter(entry => entry.value !== '');
  if (supplied.some(entry => /%SURVEY_CODE%/i.test(entry.value))) {
    throw new Error('The SONA %SURVEY_CODE% placeholder was not replaced. Open the experiment through your SONA study link.');
  }
  if (new Set(supplied.map(entry => entry.value)).size > 1) {
    throw new Error('Conflicting SONA codes in the study URL. Please use the link provided by SONA.');
  }
  const selected = supplied[0];
  return {
    code: selected ? selected.value : '',
    source: selected ? `sona_url_${selected.name}` : 'generated_uuid'
  };
}

// Test runs: use participant IDs that start with TEST (e.g., ?id=TEST01). They
// are saved like real sessions but flagged (is_test_run) and skipped by
// tools/check_counts.py.
function isTestId(id) { return /^TEST/i.test(String(id || '')); }

// SONA's client-side completion URL with the participant's survey code filled
// in. SONA shows the URL ending in survey_code=XXXX; that placeholder is replaced.
function buildSonaCreditUrl(template, surveyCode) {
  let url;
  try { url = new URL(template); } catch (e) {
    throw new Error('config.js sonaCompletionUrl is not a valid web address');
  }
  if (!/webstudy_credit\.aspx$/i.test(url.pathname) ||
      !url.searchParams.get('experiment_id') || !url.searchParams.get('credit_token') ||
      !url.searchParams.has('survey_code'))
    throw new Error('config.js sonaCompletionUrl must be the client-side Completion URL copied ' +
      'from SONA (webstudy_credit.aspx with experiment_id, credit_token and survey_code)');
  if (!surveyCode) throw new Error('No SONA survey code is available for granting credit');
  url.searchParams.set('survey_code', surveyCode);
  return url.toString();
}

async function launch() {
  try {
    // Check the participant code BEFORE the consent form. The online study must
    // be opened from the SONA link, which adds the survey code (?id=...).
    // Pilot mode still runs without one, using a generated ID.
    const sonaIdentity = readSonaIdentity(window.location.search);
    if (CONFIG.mode === 'datapipe' && !sonaIdentity.code)
      throw new Error('this link is missing your SONA participant code. ' +
        'Please open the study from the link on the SONA website');
    const sonaCompletionUrl = String(CONFIG.sonaCompletionUrl || '').trim();
    if (CONFIG.mode === 'datapipe' && sonaCompletionUrl)
      buildSonaCreditUrl(sonaCompletionUrl, sonaIdentity.code); // configuration check only
    if (!await obtainConsent()) return;
    const [rows, questions] = await Promise.all([
      loadCSV('data/stimuli.csv'), loadCSV('data/questions.csv')
    ]);
    validateData(rows, questions);
    validatePractice(PRACTICE_STORIES, rows);
    const assignment = await getAssignment();
    const qMap = new Map(questions.map(q => [q.item_id, q]));
    // SONA sends a study-specific survey code in the URL; preserve it in each
    // data row. Only in pilot mode can the study run without one; it then
    // uses a generated ID.
    // Keep a separate session ID so returning students cannot overwrite a CSV.
    const sonaId = sonaIdentity.code;
    const sessionId = crypto.randomUUID();
    const participantId = sonaId || sessionId;
    const participantIdSource = sonaIdentity.source;
    // URL IDs are stored unchanged in the data; only the filename is sanitized.
    const safeFileId = participantId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'participant';
    const outputFilename = `${safeFileId}_${sessionId}.csv`;
    const useDataPipe = CONFIG.mode === 'datapipe';
    // Set by DataPipe's on_save, which runs BEFORE the on_finish below.
    let saveSucceeded = false;
    const jsPsych = initJsPsych({
      on_finish: function() {
        if (!useDataPipe) {
          jsPsych.data.get().localSave('csv', `pilot_${safeFileId}_${sessionId}_list${assignment.list}.csv`);
          document.body.innerHTML = '<div id="boot-status">Pilot complete. Your CSV should download now.</div>';
          return;
        }
        // Automatic SONA credit, only once DataPipe has confirmed the save.
        // If the save failed, the error message from on_save stays on screen.
        if (saveSucceeded && sonaCompletionUrl) {
          document.body.innerHTML = '<main id="boot-status" role="status">' +
            '<p>Thank you. Your responses have been saved.</p>' +
            '<p>Returning you to SONA to grant your credit…</p></main>';
          window.location.assign(buildSonaCreditUrl(sonaCompletionUrl, sonaId));
        }
      },
      extensions: useDataPipe ? [{
        type: jsPsychExtensionPipe,
        params: {
          experiment_id: CONFIG.datapipeExperimentId,
          filename: () => outputFilename,
          done_message: '<p>Thank you. Your responses have been saved. You may close this tab.</p>',
          on_save: result => {
            saveSucceeded = Boolean(result.ok);
            if (!result.ok) {
              console.error('DataPipe reported that the upload was not completed.', result);
              // An upload failure must never display the usual saved-data message.
              // Partial responses may still be recoverable through DataPipe.
              document.body.innerHTML =
                '<main id="boot-status" role="alert">' +
                '<h2>There was a problem saving your responses.</h2>' +
                '<p>We could not confirm that your final responses were uploaded. ' +
                'Some responses may already have been saved.</p>' +
                '<p>Please contact the researcher through SONA and provide the ' +
                'reference code below so your participation can be checked.</p>' +
                '<p><strong>Reference code: ' + esc(participantId) + '</strong></p>' +
                '<p>After noting this code, you may close this tab.</p>' +
                '</main>';
            }
          }
        }
      }] : []
    });
    jsPsych.data.addProperties({
      participant_id: participantId,
      subject_id: participantId,
      sona_id: sonaId, // retained for compatibility with earlier datasets
      sona_survey_code: sonaId,
      participant_id_source: participantIdSource,
      session_id: sessionId,
      list_num: assignment.list,
      assignment_method: assignment.method,
      allocation_slot: assignment.allocation_slot ?? null,
      is_test_run: isTestId(participantId),
      session_start_iso: new Date().toISOString()
    });
    const selected = selectList(rows, assignment.list);
    const ordered = jsPsych.randomization.shuffle(selected);
    const timeline = [];
    timeline.push(makeIntroTrial(jsPsych));
    if (NUM_PRACTICE > 0) {
      const practice = PRACTICE_STORIES[0];
      let practiceAttempt = 0;
      // Keep the practice trial and its four required questions identical on
      // every repetition. Tag EACH record with the corresponding attempt so
      // repeats can be recognized and excluded from experimental analyses.
      function annotatePracticeAttempt(trial) {
        const originalOnStart = trial.on_start;
        return {
          ...trial,
          on_start: function(currentTrial) {
            if (originalOnStart) originalOnStart(currentTrial);
            currentTrial.data = {...(currentTrial.data || {}), practice_attempt: practiceAttempt};
          }
        };
      }
      // Everyone completes one practice round. Only after finishing its four
      // required questions can they choose to repeat the same vignette ONCE.
      // The repeat uses exactly the same response procedure and is never
      // counted among the 36 experimental vignettes.
      function buildPracticeRound() {
        return [
          {
            type: jsPsychHtmlKeyboardResponse,
            stimulus: '<div style="font-size:46px">+</div>',
            choices: 'NO_KEYS', trial_duration: CONFIG.fixationMs,
            record_data: false,
            on_start: () => { practiceAttempt += 1; }
          },
          ...makeContextTrials(practice.row, 1, assignment, true).map(annotatePracticeAttempt),
          ...makeWordTrials(practice.row, 1, assignment).map(annotatePracticeAttempt),
          ...makeQuestionTrials(practice.row, practice.options, 1, assignment, jsPsych).map(annotatePracticeAttempt)
        ];
      }
      let repeatPractice = false;
      timeline.push(...buildPracticeRound());
      timeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: '<div class="practice-choice"><p>Practice complete.</p>' +
          '<p>You can repeat the practice vignette or start the experiment.</p></div>',
        choices: ['Repeat practice', 'Start experiment'],
        data: {task:'practice', is_practice:true, phase:'practice_decision', item_id:practice.row.item_id},
        on_start: function(currentTrial) {
          currentTrial.data = {...(currentTrial.data || {}), practice_attempt: practiceAttempt};
        },
        on_finish: function(data) {
          repeatPractice = data.response === 0;
        }
      });
      timeline.push({
        timeline: buildPracticeRound(),
        conditional_function: () => repeatPractice
      });
    }
    for (const [i, row] of ordered.entries()) {
      const position = i + 1;
      timeline.push({type:jsPsychHtmlKeyboardResponse, stimulus:'<div style="font-size:46px">+</div>',
        choices:'NO_KEYS', trial_duration:CONFIG.fixationMs, record_data:false});
      timeline.push(...makeContextTrials(row, position, assignment, false));
      timeline.push(...makeWordTrials(row, position, assignment));
      if (CONFIG.includeQuestions) timeline.push(...makeQuestionTrials(row, qMap.get(row.item_id), position, assignment, jsPsych));
      if (CONFIG.breakAfterItems.includes(position)) {
        timeline.push(makeTextTrial(`Break. You have completed ${position} of ${NUM_ITEMS} vignettes. ` +
          'You may take a break for as long as you need before continuing.'));
      }
    }
    // Four final pages: About This Study (open-ended), Language Background,
    // Imagery, and Attention.
    // Only the last button (Submit Response) finishes the experiment.
    timeline.push(...makePostExperimentQuestionnaire(jsPsych));
    document.getElementById('boot-status')?.remove();
    jsPsych.run(timeline);
  } catch (error) {
    console.error(error);
    const status = document.getElementById('boot-status') || document.body;
    status.textContent = `The study could not be started: ${error.message}. Please contact the researcher.`;
  }
}

// Expose selected pure helpers for automated tests, without any side effects.
window.NARRATIVE_UTILS = {parseCSV, validateData, cellFromNumber, listFromNumber,
  assignedCell, selectList, normalizeAccess, words, readSonaIdentity,
  buildSonaCreditUrl, isTestId};
launch();
