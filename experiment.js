'use strict';

// 3 predicates x 4 access conditions = 12 cells.
// Each participant reads THREE DIFFERENT narratives per cell (36 narratives total).
// Across 12 counterbalancing lists each narrative appears once in every cell.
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
// The participant's LIST is fixed, but the CONDITION varies across narratives.

function parseCSV(csv) {
  const text = csv.replace(/^\uFEFF/, '');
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
  if (itemIds.size !== NUM_ITEMS) throw new Error(`Expected 36 distinct narratives, found ${itemIds.size}.`);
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
    if (items.has(row.item_id)) throw new Error(`Repeated narrative in list ${listNum}: ${row.item_id}`);
    items.add(row.item_id);
    selected.push(row);
    perCell[cell.cell]++;
  }
  if (selected.length !== NUM_ITEMS || perCell.some(n => n !== 3))
    throw new Error(`List ${listNum} is not balanced: ${perCell.join(',')}`);
  return selected;
}

async function getAssignment() {
  const url = new URL(window.location.href);
  if (CONFIG.mode === 'datapipe') {
    if (!/^[A-Za-z0-9]{12}$/.test(CONFIG.datapipeExperimentId))
      throw new Error('Set a valid 12-character datapipeExperimentId in config.js.');
    // DataPipe issues 0..11 sequentially. Translate through a fixed permutation
    // of the 12 LIST IDs, not through a fixed predicate/access condition.
    const allocationNumber = Number(await jsPsychExtensionPipe.getCondition(CONFIG.datapipeExperimentId));
    if (!Number.isInteger(allocationNumber) || allocationNumber < 0 || allocationNumber >= NUM_LISTS)
      throw new Error(`Invalid DataPipe assignment: ${allocationNumber}`);
    return {list: ALLOCATION_LIST_ORDER[allocationNumber], allocation_slot: allocationNumber};
  }
  if (CONFIG.mode !== 'pilot') throw new Error('mode must be "pilot" or "datapipe".');
  // Pilot override: /?list=0 ... /?list=11 (NOT a predicate/access override).
  const override = url.searchParams.get('list');
  return listFromNumber(override === null ? Math.floor(Math.random() * NUM_LISTS) : Number(override));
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
  return row.is_practice ? 'Practice narrative' : `Narrative ${position} of ${NUM_ITEMS}`;
}

function validatePractice(stories, experimentalRows) {
  if (!Number.isInteger(NUM_PRACTICE) || NUM_PRACTICE < 0 || NUM_PRACTICE > 1)
    throw new Error('config.js practiceItems must be 0 or 1.');
  if (stories.length < NUM_PRACTICE)
    throw new Error(`Expected ${NUM_PRACTICE} practice stories, found ${stories.length}.`);
  const mainIds = new Set(experimentalRows.map(row => row.item_id));
  const ids = new Set();
  for (const {row, options} of stories.slice(0, NUM_PRACTICE)) {
    if (!row.is_practice || ids.has(row.item_id) || mainIds.has(row.item_id))
      throw new Error(`Practice narrative IDs must be unique and separate: ${row.item_id}`);
    ids.add(row.item_id);
    if (options.item_id !== row.item_id ||
        !Array.isArray(row.practice_sentences) || row.practice_sentences.length !== 5 ||
        row.practice_sentences.some(s => typeof s !== 'string' || !s.trim()) ||
        !row.practice_continuation || !words(row.practice_continuation).length)
      throw new Error(`Invalid independent practice story: ${row.item_id}`);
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

// Size each vignette to its full five-sentence text, capped at the original
// 560px window. The guide is then hidden: invisible future sentences must NOT
// activate the scrollbar on the first sentence. As visible text builds, a
// scrollbar appears only when the actual displayed sentences need one.
function sizeNarrativeWindow() {
  const panel = document.querySelector('.story-panel:not(.intro-panel)');
  const body = panel?.querySelector('.context-body');
  const guide = body?.querySelector('.context-size-guide');
  if (!panel || !body || !guide) return;

  // Measure the same fixed height at each of the five reading stages, even
  // on resize; never change the reading font to squeeze in extra sentences.
  panel.classList.remove('narrative-ready');
  panel.style.height = '';
  guide.style.display = '';
  const measuredHeight = Math.ceil(panel.getBoundingClientRect().height);
  panel.style.height = `${measuredHeight}px`;
  guide.style.display = 'none';
  panel.classList.add('narrative-ready');

  // When later sentences no longer fit, bring the newest sentence into view
  // within the reading window; do not move or resize the outer panel.
  body.scrollTop = 0;
  const current = body.querySelector('.context-visible .context-current');
  if (current) {
    const overflow = current.getBoundingClientRect().bottom -
      body.getBoundingClientRect().bottom;
    if (overflow > 0) body.scrollTop = Math.ceil(overflow + 8);
  }
}

function makeContextTrials(row, position, assignment, showInstructions = false) {
  // Preserve one timed reading event for EACH of the five context sentences.
  const segments = row.is_practice
    ? row.practice_sentences.map((sentence, i) => [`practice_sentence_${i + 1}`, sentence])
    : Array.from({length:5}, (_, i) => [`context_${i + 1}`, row[`context_${i + 1}`]]);

  // Reserve enough space for all five sentences on every context screen.
  // The guide is invisible; it keeps each narrative's box at one stable height.
  // Measure a conservative full-length layout: every sentence bold. This
  // ensures that the text fits regardless of which sentence is currently bold.
  // The guide remains invisible; participants see the original one-bold rule.
  const fullContext = segments.map(([, sentence]) =>
    `<p class="context-sentence context-current">${esc(sentence.trim())}</p>`
  ).join('');

  return segments.map(([sentenceName, sentence], i) => {
    const minDisplayMs = row.is_practice ? 0 : minimumSentenceMs(sentence);
    const visible = segments.slice(0, i + 1).map(([, sentence], n) =>
      `<p class="context-sentence${n === i ? ' context-current' : ''}">${esc(sentence.trim())}</p>`
    ).join('');

    const last = i === segments.length - 1;
    let spaceGate = null;
    let resizeHandler = null;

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
      wait_for_key_release: true,

      stimulus:
        `<div class="reading-panel story-panel">` +
        `<div class="item-counter">${esc(itemLabel(row, position))}</div>` +
        `<div class="reading-text context-body">` +
        `<div class="context-size-guide" aria-hidden="true">${fullContext}</div>` +
        `<div class="context-visible">${visible}</div></div>` +
        instruction +
        `</div>`,

      // Keep the original compact window fixed. Only visible text can scroll,
      // and the first sentence never inherits overflow from hidden sentences.
      on_load: () => {
        sizeNarrativeWindow();
        resizeHandler = () => sizeNarrativeWindow();
        window.addEventListener('resize', resizeHandler);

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
        if (resizeHandler) window.removeEventListener('resize', resizeHandler);
        spaceGate = null;
        resizeHandler = null;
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
      choices: [' '], wait_for_key_release: true,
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

// A separate practice questionnaire: three factual recall questions and one
// general clarity rating. It shares the sequential-answer interface.
function makePracticeQuestionTrials(row, q, position, assignment, jsPsych) {
  const orders = new Map();
  const sections = q.questions.map((question, index) => {
    const shuffled = shuffleOptions(question.choices);
    orders.set(question.id, shuffled);
    const choicesHTML = shuffled.map(option =>
      `<label class="question-option"><input type="radio" name="practice-${esc(question.id)}" ` +
      `value="${option.sourceIndex}"><span>${esc(option.text)}</span></label>`
    ).join('');
    return `<section class="question-step${index === 0 ? ' is-active' : ''}" ` +
      `data-step="${index}" ${index === 0 ? '' : 'hidden'}>` +
      `<fieldset class="question-fieldset"><legend class="question-prompt">` +
      `<span class="question-number">${index + 1}.</span> ${esc(question.prompt)}</legend>` +
      `<div class="question-options">${choicesHTML}</div></fieldset></section>`;
  });
  const scale = [1, 2, 3, 4, 5, 6].map(value => {
    const endpoint = value === 1
      ? '<span class="likert-endpoint">Strongly disagree</span>'
      : value === 6 ? '<span class="likert-endpoint">Strongly agree</span>' : '';
    return `<li><input type="radio" id="practice-rating-${value}" ` +
      `name="practice-rating" value="${value}">` +
      `<label for="practice-rating-${value}">` +
      `<span class="likert-number">${value}</span>${endpoint}</label></li>`;
  }).join('');
  sections.push(
    `<section class="question-step" data-step="3" hidden>` +
    `<fieldset class="question-fieldset"><legend class="question-prompt">` +
    `<span class="question-number">4.</span> ${esc(q.rating_prompt)}</legend>` +
    `<ul class="jspsych-survey-likert-opts">${scale}</ul></fieldset></section>`
  );

  return [{
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: `<div id="question-sequence" class="question-sequence">` +
      `<div class="question-heading">Practice narrative ` +
      `<span id="question-progress">Question 1 of 4 · Select an answer to continue</span></div>` +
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

      function handleAnswer(event) {
        const input = event.target;
        if (!input.matches('input[type="radio"]') || finished) return;
        const step = input.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        const key = current < 3 ? q.questions[current].id : 'clarity';
        answers[key] = Number(input.value);
        questionRTs[key] = Math.round(performance.now() - startedAt);

        if (current === 3) {
          finished = true;
          container.removeEventListener('change', handleAnswer);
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
        progress.textContent = `Question ${current + 1} of 4 · Select an answer to continue`;
        startedAt = performance.now();
      }
      container.addEventListener('change', handleAnswer);
    }
  }];
}

function makeQuestionTrials(row, q, position, assignment, jsPsych) {
  if (row.is_practice)
    return makePracticeQuestionTrials(row, q, position, assignment, jsPsych);
  // One continuous question screen: show one question at a time and advance
  // immediately after an answer is selected. No extra Continue buttons.
  const specs = [
    ['location', row.q_location, notEmpty([q.location_1, q.location_2, q.location_3, q.location_4])],
    ['impression', row.q_impression, notEmpty([q.impression_1, q.impression_2, q.impression_3, q.impression_4])],
    ['activity', row.q_activity, notEmpty([q.activity_1, q.activity_2, q.activity_3, q.activity_4])] 
  ];
  // Retain the original CSV positions for correct answer-key scoring.
  const orders = new Map();
  const steps = specs.map(([name, prompt, options], index) => {
    if (new Set(options).size !== options.length)
      throw new Error(`Duplicate answer choice in ${row.item_id}, question ${name}`);
    const shuffled = shuffleOptions(options);
    orders.set(name, shuffled);
    const optionsHTML = shuffled.map((option, n) =>
      `<label class="question-option"><input type="radio" name="answer-${name}" ` +
      `value="${option.sourceIndex}"><span>${esc(option.text)}</span></label>`
    ).join('');
    return `<section class="question-step${index === 0 ? ' is-active' : ''}" ` +
      `data-step="${index}" ${index === 0 ? '' : 'hidden'}>` +
      `<fieldset class="question-fieldset"><legend class="question-prompt">` +
      `<span class="question-number">${index + 1}.</span> ${esc(prompt)}</legend>` +
      `<div class="question-options">${optionsHTML}</div></fieldset></section>`;
  });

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

  steps.push(
    `<section class="question-step" data-step="3" hidden>` +
    `<fieldset class="question-fieldset"><legend class="question-prompt">` +
    `<span class="question-number">4.</span> ${esc(row.q_plausibility)}</legend>` +
    `<ul class="jspsych-survey-likert-opts">${scale}</ul></fieldset></section>`
  );

  return [{
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: `<div id="question-sequence" class="question-sequence">` +
      `<div class="question-heading">${esc(itemLabel(row, position))} ` +
      `<span id="question-progress">Question 1 of 4 · Select an answer to continue</span></div>` +
      `<div class="question-stage">${steps.join('')}</div></div>`,
    data: {
      ...baseData(row, position, assignment),
      phase: 'questions', question_set: 'all_four_sequential',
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

      function handleAnswer(event) {
        const input = event.target;
        if (!input.matches('input[type="radio"]') || finished) return;
        const step = input.closest('.question-step');
        if (!step || Number(step.dataset.step) !== current) return;
        const name = current < 3 ? specs[current][0] : 'plausibility';
        answers[name] = Number(input.value);
        questionRTs[name] = Math.round(performance.now() - startedAt);

        if (current === 3) {
          finished = true;
          container.removeEventListener('change', handleAnswer);
          const recorded = {
            // Responses are now stored together in one question record.
            response: {},
            q_plausibility_rating: answers.plausibility,
            q_plausibility_index: answers.plausibility - 1,
            q_plausibility_rt: questionRTs.plausibility,
            q_impression_correct: null,
            q1_rt_ms: questionRTs.location,
            q2_rt_ms: questionRTs.impression,
            q3_rt_ms: questionRTs.activity,
            q4_rt_ms: questionRTs.plausibility
          };
          for (const [key] of specs) {
            const displayed = orders.get(key);
            const sourceIndex = answers[key];
            const displayedIndex = displayed.findIndex(x => x.sourceIndex === sourceIndex);
            recorded[`q_${key}_answer`] = sourceIndex;
            recorded[`q_${key}_shown_at`] = displayedIndex + 1;
            recorded[`q_${key}_order`] = displayed.map(x => x.sourceIndex).join('-');
            recorded[`q_${key}_rt`] = questionRTs[key];
            recorded.response[key] = displayed[displayedIndex].text;
          }
          recorded.response.plausibility = answers.plausibility - 1;
          recorded.q_location_correct = null; // subjective imagined viewpoint, not scored
          recorded.q_activity_correct = answers.activity === parseKey(q.activity_key);
          // Let the final selection be visible before leaving the page.
          requestAnimationFrame(() => jsPsych.finishTrial(recorded));
          return;
        }

        step.hidden = true;
        step.classList.remove('is-active');
        current += 1;
        const next = container.querySelector(`.question-step[data-step="${current}"]`);
        next.hidden = false;
        next.classList.add('is-active');
        progress.textContent = `Question ${current + 1} of 4 · Select an answer to continue`;
        startedAt = performance.now();
      }
      container.addEventListener('change', handleAnswer);
    }
  }];
}

// Keep the original fixed-size .intro-panel from style.css. Reserve every
// section from the beginning so revealing instructions never shifts other text.
// The brief word demo uses the SAME .mw-slot/.mw-current/.mw-masked CSS as the
// actual critical sentence. Only one word is visible at a time, with fixed
// three-dash placeholders for every other word.
function makeCumulativeInstructionTrial(jsPsych, title, sections, demoWords = [], onSkipToQuestionnaire = null) {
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
      `style="height:${onSkipToQuestionnaire ? 90 : 70}px;min-height:${onSkipToQuestionnaire ? 90 : 70}px">` +
      `<span id="instruction-status">Press <kbd>Space</kbd> to reveal the first section.</span>` +
      `<button type="button" id="instruction-start-practice" class="jspsych-btn" ` +
      `style="display:none;font-size:18px;margin:2px 0 !important">Start practice</button>` +
      (onSkipToQuestionnaire ? `<button type="button" id="instruction-skip-questionnaire" class="jspsych-btn" ` +
        `style="display:none;font-size:17px;margin:2px 0 2px 12px !important">` +
        `Skip to final questions (preview)</button>` : ``) + `</div></div>`,
    record_data: false,
    on_load: () => {
      const visible = document.getElementById('instruction-visible');
      const progress = document.getElementById('instruction-status');
      const startPractice = document.getElementById('instruction-start-practice');
      const skipQuestionnaire = document.getElementById('instruction-skip-questionnaire');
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
          if (skipQuestionnaire) skipQuestionnaire.style.display = 'inline-block';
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
      // Researcher-only preview, enabled by ?preview_questions=1. Not shown
      // to participants or included in their normal experiment timeline.
      if (skipQuestionnaire) skipQuestionnaire.addEventListener('click', () => {
        if (shown !== sections.length) return;
        onSkipToQuestionnaire();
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

function makeIntroTrial(jsPsych, onSkipToQuestionnaire = null) {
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
  ], demonstration, onSkipToQuestionnaire);
}

// Final questionnaire: three button-driven pages after all 36 vignettes.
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

function makePostExperimentQuestionnaireTrial(jsPsych, spec, pageNumber) {
  const lastPage = pageNumber === 3;
  const fields = spec.questions.map((question) => {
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
      `<main id="end-survey"><p class="end-survey-progress">Section ${pageNumber} of 3</p>` +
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
      form.addEventListener('change', event => {
        const name = event.target?.name;
        if (name && spec.questions.some(q => q.key === name)) {
          answerTimes[name] = Math.round(performance.now() - started);
        }
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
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

// Section 2 is still one questionnaire page, but its two imagery tasks
// appear in sequence. Each has a Ready button followed by a full 5-second
// imagination interval BEFORE its rating question and answers are displayed.
// Buttons (not Space) control every transition. The ratings are submitted in
// one trial, retaining the original field names for DataPipe CSV analyses.
function makePostExperimentImageryTrial(jsPsych, spec, pageNumber) {
  const IMAGINE_MS = 5000;
  const extraStyles = `<style>
    #end-survey .imagery-prompt {font-size:clamp(21px,2.3vw,25px);
      font-weight:600;line-height:1.4;margin:0 0 22px;}
    #end-survey .imagery-helper {font-size:clamp(17px,1.9vw,20px);
      line-height:1.5;margin:0 0 26px;color:#444;}
    #end-survey .imagery-step {font-size:16px;color:#555;margin:0 0 20px;}
    #end-survey .imagery-activity {font-size:clamp(20px,2.2vw,24px);
      line-height:1.4;font-weight:600;margin:0 0 20px;}
    #end-survey .end-survey-question {padding-top:4px;}
    #end-survey .end-survey-next:disabled {opacity:.6;cursor:default;}
  </style>`;
  return {
    type: jsPsychHtmlKeyboardResponse,
    choices: 'NO_KEYS',
    stimulus: END_SURVEY_STYLES + extraStyles +
      `<main id="end-survey"><p class="end-survey-progress">Section ${pageNumber} of 3</p>` +
      `<h2>${esc(spec.title)}</h2><div id="imagery-step" aria-live="polite"></div></main>`,
    data: {
      task: 'post_reading_questionnaire',
      phase: spec.phase,
      questionnaire_section: spec.phase,
      questionnaire_page: pageNumber
    },
    on_load: () => {
      const host = document.getElementById('imagery-step');
      const started = performance.now();
      const answers = Object.create(null);
      let questionIndex = 0;
      let pendingTimer = null;
      let state = 'ready';
      let promptShownAt = started;
      let readyAt = null;
      let ratingShownAt = null;
      let selectedAt = null;
      let actualImaginingMs = null;

      const stepLabel = () => `<p class="imagery-step">${questionIndex + 1} of 2 imagery tasks</p>`;
      const button = (label) => `<button class="end-survey-next" type="button" id="imagery-action">${label}</button>`;
      const prompt = () => `<p class="imagery-prompt">${esc(spec.questions[questionIndex].prompt)}</p>`;
      const currentKey = () => spec.questions[questionIndex].key;

      function showReady() {
        state = 'ready';
        promptShownAt = performance.now();
        host.innerHTML = stepLabel() + prompt() +
          `<p class="imagery-helper">When you're ready, select Ready. ` +
          `You will then have 5 seconds to imagine it before answering.</p>` + button('Ready');
        document.getElementById('imagery-action').addEventListener('click', startImagining);
      }

      function startImagining() {
        if (state !== 'ready') return;
        state = 'imagining';
        readyAt = performance.now();
        answers[`${currentKey()}_ready_rt_ms`] = Math.round(readyAt - promptShownAt);
        // The rating and all response options remain absent during this period.
        host.innerHTML = stepLabel() + prompt() +
          `<p class="imagery-activity" role="status">Imagine it now.</p>`;
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          if (state !== 'imagining') return;
          actualImaginingMs = Math.round(performance.now() - readyAt);
          showRating();
        }, IMAGINE_MS);
      }

      function showRating() {
        state = 'rating';
        ratingShownAt = performance.now();
        selectedAt = null;
        const q = spec.questions[questionIndex];
        const choices = q.answers.map((answer,i) =>
          `<label class="end-survey-option"><input type="radio" name="${esc(q.key)}" ` +
          `value="${i + 1}" ${i === 0 ? 'required' : ''}>` +
          `<span>${esc(answer)}</span></label>`).join('');
        host.innerHTML = stepLabel() + prompt() +
          `<form id="imagery-rating-form"><fieldset class="end-survey-question">` +
          `<legend>${esc(q.ratingPrompt)}</legend>` +
          `<div class="end-survey-choices">${choices}</div></fieldset>` +
          `<button class="end-survey-next" type="submit">` +
          `${questionIndex === 0 ? 'Next Imagery Prompt' : 'Next Section'}</button></form>`;
        const form = document.getElementById('imagery-rating-form');
        form.addEventListener('change', event => {
          if (event.target?.name === q.key) selectedAt = performance.now();
        });
        form.addEventListener('submit', event => {
          event.preventDefault();
          if (state !== 'rating' || !form.reportValidity()) return;
          const input = form.querySelector(`input[name="${q.key}"]:checked`);
          if (!input) return;
          const code = Number(input.value);
          if (!Number.isInteger(code) || code < 1 || code > q.answers.length) return;
          answers[q.key] = q.answers[code - 1];
          answers[`${q.key}_code`] = code;
          answers[`${q.key}_rt_ms`] = Math.round((selectedAt ?? performance.now()) - ratingShownAt);
          answers[`${q.key}_imagination_ms`] = actualImaginingMs;
          state = 'transition';
          form.querySelector('button[type="submit"]').disabled = true;
          if (questionIndex === spec.questions.length - 1) {
            if (pendingTimer !== null) clearTimeout(pendingTimer);
            jsPsych.finishTrial({
              task: 'post_reading_questionnaire',
              phase: spec.phase,
              questionnaire_section: spec.phase,
              questionnaire_page: pageNumber,
              questionnaire_page_rt_ms: Math.round(performance.now() - started),
              ...answers
            });
          } else {
            questionIndex += 1;
            showReady();
          }
        });
      }
      showReady();
    }
  };
}

function makePostExperimentQuestionnaire(jsPsych) {
  const specifications = [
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
          prompt: 'Think of your bedroom. Try to imagine what it looks like in as much detail as possible.',
          ratingPrompt: 'How clearly can you see your bedroom in your mind?',
          answers: [
            'No visual image at all; I only know what my bedroom looks like.',
            'Very faint or vague.',
            'Moderately clear.',
            'Clear and vivid.',
            'As vivid as actually seeing it.'
          ]},
        {key: 'auditory_imagery_clarity',
          prompt: 'Think of your favorite song. Try to imagine what it sounds like in as much detail as possible.',
          ratingPrompt: 'How clearly can you hear the song in your mind?',
          answers: [
            'No auditory image at all.',
            'Very faint or vague.',
            'Moderately clear.',
            'Clear and vivid.',
            'As vivid as actually hearing it.'
          ]}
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
      ? makePostExperimentImageryTrial(jsPsych, spec, index + 1)
      : makePostExperimentQuestionnaireTrial(jsPsych, spec, index + 1));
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

async function launch() {
  try {
    if (!await obtainConsent()) return;
    const [rows, questions] = await Promise.all([
      loadCSV('data/stimuli.csv'), loadCSV('data/questions.csv')
    ]);
    validateData(rows, questions);
    validatePractice(PRACTICE_STORIES, rows);
    // A URL-gated researcher preview must not consume a DataPipe allocation.
    const previewQuestionnaire = new URLSearchParams(window.location.search).get('preview_questions') === '1';
    const assignment = previewQuestionnaire ? {list:0, allocation_slot:null} : await getAssignment();
    const qMap = new Map(questions.map(q => [q.item_id, q]));
    const pid = crypto.randomUUID();
    const prolificPid = new URLSearchParams(window.location.search).get('PROLIFIC_PID') || '';
    const useDataPipe = CONFIG.mode === 'datapipe' && !previewQuestionnaire;
    const jsPsych = initJsPsych({
      on_finish: function() {
        if (previewQuestionnaire) {
          document.body.innerHTML = '<div id="boot-status">Questionnaire preview complete. No data was uploaded or downloaded.</div>';
        } else if (!useDataPipe) {
          jsPsych.data.get().localSave('csv', `pilot_${pid}_list${assignment.list}.csv`);
          document.body.innerHTML = '<div id="boot-status">Pilot complete. Your CSV should download now.</div>';
        } else if (CONFIG.prolificCompletionUrl) {
          // The DataPipe extension also handles final submission. Do not add a second save trial.
          window.location.href = CONFIG.prolificCompletionUrl;
        }
      },
      extensions: useDataPipe ? [{
        type: jsPsychExtensionPipe,
        params: {
          experiment_id: CONFIG.datapipeExperimentId,
          filename: () => `${pid}.csv`,
          done_message: '<p>Thank you. Your responses have been saved. You may close this tab.</p>',
          on_save: result => {
            if (!result.ok) {
              console.error('DataPipe reported that the upload was not completed.', result);
              document.body.innerHTML = '<main role="alert" style="max-width:700px;margin:12vh auto;padding:24px;font:21px/1.5 Arial,sans-serif">' +
                '<strong>We could not confirm that your responses were saved.</strong> ' +
                'Please contact the researcher before closing this page.</main>';
            }
          }
        }
      }] : []
    });
    jsPsych.data.addProperties({
      participant_id: pid,
      prolific_pid: prolificPid,
      list_num: assignment.list,
      assignment_method: useDataPipe ? 'datapipe_permuted_fixed_list_order' : 'pilot',
      allocation_slot: assignment.allocation_slot ?? null,
      completed: false
    });
    const selected = selectList(rows, assignment.list);
    const ordered = jsPsych.randomization.shuffle(selected);
    const timeline = [];
    let skipToQuestionnaire = false;
    timeline.push(makeIntroTrial(jsPsych, previewQuestionnaire
      ? () => { skipToQuestionnaire = true; } : null));
    const readingTimeline = [];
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
      // required questions can they choose to repeat the same story ONCE.
      // The repeat uses exactly the same response procedure and is never
      // counted among the 36 experimental narratives.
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
      readingTimeline.push(...buildPracticeRound());
      readingTimeline.push({
        type: jsPsychHtmlButtonResponse,
        stimulus: '<div class="practice-choice"><p>Practice complete.</p>' +
          '<p>You can repeat the practice narrative or start the experiment.</p></div>',
        choices: ['Repeat practice', 'Start experiment'],
        data: {task:'practice', is_practice:true, phase:'practice_decision', item_id:practice.row.item_id},
        on_start: function(currentTrial) {
          currentTrial.data = {...(currentTrial.data || {}), practice_attempt: practiceAttempt};
        },
        on_finish: function(data) {
          repeatPractice = data.response === 0;
        }
      });
      readingTimeline.push({
        timeline: buildPracticeRound(),
        conditional_function: () => repeatPractice
      });
    }
    for (const [i, row] of ordered.entries()) {
      const position = i + 1;
      readingTimeline.push({type:jsPsychHtmlKeyboardResponse, stimulus:'<div style="font-size:46px">+</div>',
        choices:'NO_KEYS', trial_duration:CONFIG.fixationMs, record_data:false});
      readingTimeline.push(...makeContextTrials(row, position, assignment, false));
      readingTimeline.push(...makeWordTrials(row, position, assignment));
      if (CONFIG.includeQuestions) readingTimeline.push(...makeQuestionTrials(row, qMap.get(row.item_id), position, assignment, jsPsych));
      if ([9, 18, 27].includes(position)) {
        readingTimeline.push(makeTextTrial(`Break ${position / 9} of 3. ` +
          `You have completed ${position} of ${NUM_ITEMS} narratives. ` +
          'You may take a break for as long as you need before continuing.'));
      }
    }
    // Each post-experiment section is a single page with two questions.
    // The final Submit Response button ends the experiment and triggers the
    // existing DataPipe extension's automatic complete-dataset submission.
    // Keep the regular participant timeline completely unchanged. Only the
    // researcher preview can skip the practice and 36-vignette block.
    if (previewQuestionnaire) {
      timeline.push({timeline: readingTimeline, conditional_function: () => !skipToQuestionnaire});
    } else {
      timeline.push(...readingTimeline);
    }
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
  assignedCell, selectList, normalizeAccess, words};
launch();
