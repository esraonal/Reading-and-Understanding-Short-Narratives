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

function makeContextTrials(row, position, assignment, showInstructions = false) {
  // Preserve one timed reading event for EACH of the five context sentences.
  const segments = row.is_practice
    ? row.practice_sentences.map((sentence, i) => [`practice_sentence_${i + 1}`, sentence])
    : Array.from({length:5}, (_, i) => [`context_${i + 1}`, row[`context_${i + 1}`]]);

  // Reserve enough space for all five sentences on every context screen.
  // The guide is invisible; it keeps each narrative's box at one stable height.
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
      wait_for_key_release: true,

      stimulus:
        `<div class="reading-panel story-panel">` +
        `<div class="item-counter">${esc(itemLabel(row, position))}</div>` +
        `<div class="reading-text context-body">` +
        `<div class="context-size-guide" aria-hidden="true">${fullContext}</div>` +
        `<div class="context-visible">${visible}</div></div>` +
        instruction +
        `</div>`,

      // If a particularly long story exceeds the fixed reading window,
      // scroll only the text area to make the new sentence visible.
      // Never move the panel.
      on_load: () => {
        const body = document.querySelector('.context-body');
        const current = body?.querySelector('.context-current');

        if (body && current) {
          const overflow = current.getBoundingClientRect().bottom -
            body.getBoundingClientRect().bottom;
          if (overflow > 0) body.scrollTop += overflow + 12;
        }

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
    stimulus: `<div class="reading-panel story-panel intro-panel">` +
      `<div class="reading-text context-body" id="instruction-body" ` +
      `style="font-size:18px;line-height:1.3;scrollbar-gutter:stable">` +
      titleHTML +
      `<div id="instruction-visible" aria-live="polite">${reservedSections}</div></div>` +
      `<div class="reading-instructions" id="instruction-progress" ` +
      `style="height:63px;min-height:63px">` +
      `Press <kbd>Space</kbd> to reveal the first section.</div></div>`,
    record_data: false,
    on_load: () => {
      const visible = document.getElementById('instruction-visible');
      const progress = document.getElementById('instruction-progress');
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
          progress.innerHTML = 'All instructions are visible. Press <kbd>Space</kbd> to begin practice.';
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
        if (shown === sections.length) {
          document.removeEventListener('keydown', keyHandler);
          keyHandler = null;
          jsPsych.finishTrial();
          return;
        }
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
    },
    on_finish: () => {
      if (keyHandler) document.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    }
  };
}

function makeIntroTrial(jsPsych) {
  // One cumulative, fixed-size instruction page with a real six-word demo.
  // Use the actual critical-sentence word classes and fixed mask slots.
  const demonstration = words('Read one word at a time.');
  const maskedDemo = demonstration.map((word, i) =>
    `<span class="mw-slot mw-masked">` +
    `<span class="mw-real" aria-hidden="true">${esc(word)}</span>` +
    `<span class="mw-mask" aria-hidden="true">---</span></span>`
  ).join('');
  return makeCumulativeInstructionTrial(jsPsych, '', [
    `<p style="margin:0;font-size:19px;line-height:1.32">` +
      `In this experiment, you will read <strong>36 vignettes</strong> ` +
      `(short stories about everyday situations).</p>`,
    // Reveal each of the following three bullet points separately.
    {html: `<ul style="margin:0;padding-left:1.25em;font-size:18px;line-height:1.3">` +
      `<li style="margin:0">Press <kbd>Space</kbd> to advance to the next sentence.</li></ul>`,
      gapAfter: 5},
    {html: `<ul style="margin:0;padding-left:1.25em;font-size:18px;line-height:1.3">` +
      `<li style="margin:0"><strong>Read naturally and at a comfortable pace.</strong> ` +
        `Try to understand the situation as it unfolds.</li></ul>`,
      gapAfter: 5},
    {html: `<ul style="margin:0;padding-left:1.25em;font-size:18px;line-height:1.3">` +
      `<li style="margin:0"><strong>Final sentence:</strong>` +
        `<ul style="margin:4px 0 0;padding-left:1.2em;list-style-type:circle">` +
        `<li style="margin:0 0 5px">` +
          `<div id="instruction-demo" class="moving-window" ` +
          `aria-label="Word-by-word demonstration" ` +
          `style="display:inline-flex;justify-content:flex-start;` +
          `font-size:clamp(12px,3.8vw,18px);line-height:1.35;` +
          `column-gap:clamp(3px,1.4vw,8px);max-width:100%;vertical-align:middle">` +
          maskedDemo + `</div></li>` +
        `<li style="margin:0 0 3px">Hidden words appear as three dashes (---).</li>` +
        `<li style="margin:0">Press <kbd>Space</kbd> to advance.</li>` +
        `</ul></li></ul>`,
      gapAfter: 32}, // Extra breathing room before the interpretation guidance.
    // Reveal each question-related sentence separately; reserve its place from the start.
    {html: `<p style="margin:0;font-size:18px;line-height:1.3">` +
      `We are interested in how you naturally understand and imagine each situation.</p>`,
      gapAfter: 8},
    {html: `<ul style="margin:0;padding-left:1.25em;font-size:18px;line-height:1.3">` +
      `<li style="margin:0">No right or wrong answers for some questions.</li></ul>`,
      gapAfter: 8},
    {html: `<ul style="margin:0;padding-left:1.25em;line-height:1.3">` +
      `<li style="margin:0;color:#b91c1c;font-size:25px;line-height:1.18;` +
      `font-weight:700">There is no need to overthink your responses.</li></ul>`,
      gapAfter: 32}, // Extra breathing room before the practice instructions.
    `<p style="margin:0;font-size:18px;line-height:1.3">Before we begin, ` +
      `you need to do at least <strong>1 practice vignette</strong>, ` +
      `which you can repeat if needed.</p>`
  ], demonstration);
}

// The transition from practice to the main task uses the same cumulative
// presentation as the introductory instructions and narrative context screens.
function makeMainStartTrial() {
  const paragraphs = [
    'The main experiment will now begin.',
    'You will read 36 new narratives in the same format.',
    'Please read each narrative naturally and at a comfortable pace.',
    'Pay attention to what you read, as you will answer questions afterward.'
  ];
  // Size this transition panel to the complete four-sentence text from the start.
  // The invisible guide avoids resizing as sentences are revealed.
  const sizeGuide = paragraphs.map((text, i) =>
    `<p class="context-sentence${i === paragraphs.length - 1 ? ' context-current' : ''}">${text}</p>`
  ).join('');
  let keyHandler = null;
  return {
    type: jsPsychHtmlButtonResponse,
    stimulus: `<div class="reading-panel story-panel intro-panel main-start-panel">` +
      `<div class="reading-text context-body" id="main-start-body">` +
      `<div class="context-size-guide" aria-hidden="true">${sizeGuide}</div>` +
      `<div class="context-visible" id="main-start-visible">` +
      `<p class="context-sentence context-current">${paragraphs[0]}</p></div></div>` +
      `<div class="reading-instructions" id="main-start-progress">` +
      `Press <kbd>Space</kbd> to reveal the next paragraph (1 of ${paragraphs.length})</div></div>`,
    choices: ['Start experiment'],
    record_data: false,
    on_load: () => {
      const body = document.getElementById('main-start-body');
      const visible = document.getElementById('main-start-visible');
      const progress = document.getElementById('main-start-progress');
      const buttonGroup = document.getElementById('jspsych-html-button-response-btngroup');
      let index = 0;
      if (buttonGroup) buttonGroup.style.setProperty('display', 'none', 'important');
      keyHandler = event => {
        if (event.code !== 'Space' || event.repeat || index >= paragraphs.length - 1) return;
        event.preventDefault();
        index += 1;
        visible.querySelector('.context-current')?.classList.remove('context-current');
        visible.insertAdjacentHTML('beforeend',
          `<p class="context-sentence context-current">${paragraphs[index]}</p>`);
        const current = visible.querySelector('.context-current');
        const overflow = current.getBoundingClientRect().bottom -
          body.getBoundingClientRect().bottom;
        if (overflow > 0) body.scrollTop += overflow + 12;
        if (index === paragraphs.length - 1) {
          progress.textContent = 'Select Start experiment to continue.';
          if (buttonGroup) buttonGroup.style.removeProperty('display');
          document.removeEventListener('keydown', keyHandler);
          keyHandler = null;
        } else {
          progress.innerHTML = `Press <kbd>Space</kbd> to reveal the next paragraph (${index + 1} of ${paragraphs.length})`;
        }
      };
      document.addEventListener('keydown', keyHandler);
    },
    on_finish: () => {
      if (keyHandler) document.removeEventListener('keydown', keyHandler);
    }
  };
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
    const assignment = await getAssignment();
    const qMap = new Map(questions.map(q => [q.item_id, q]));
    const pid = crypto.randomUUID();
    const prolificPid = new URLSearchParams(window.location.search).get('PROLIFIC_PID') || '';
    const useDataPipe = CONFIG.mode === 'datapipe';
    const jsPsych = initJsPsych({
      on_finish: function() {
        if (!useDataPipe) {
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
            if (!result.ok) console.error('DataPipe reported that the upload was not completed.', result);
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
      timeline.push(...buildPracticeRound());
      timeline.push({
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
      timeline.push({
        timeline: buildPracticeRound(),
        conditional_function: () => repeatPractice
      });
      timeline.push(makeMainStartTrial());
    }
    for (const [i, row] of ordered.entries()) {
      const position = i + 1;
      timeline.push({type:jsPsychHtmlKeyboardResponse, stimulus:'<div style="font-size:46px">+</div>',
        choices:'NO_KEYS', trial_duration:CONFIG.fixationMs, record_data:false});
      timeline.push(...makeContextTrials(row, position, assignment, false));
      timeline.push(...makeWordTrials(row, position, assignment));
      if (CONFIG.includeQuestions) timeline.push(...makeQuestionTrials(row, qMap.get(row.item_id), position, assignment, jsPsych));
      if ([9, 18, 27].includes(position)) {
        timeline.push(makeTextTrial(`Break ${position / 9} of 3. ` +
          `You have completed ${position} of ${NUM_ITEMS} narratives. ` +
          'You may take a break for as long as you need before continuing.'));
      }
    }
    timeline.push({
      type:jsPsychHtmlKeyboardResponse,
      stimulus:'<div class="reading-panel"><div class="reading-text">You have finished the reading task. Thank you.</div>' +
        '<div class="reading-instructions">Press <kbd>Space</kbd> to submit your responses.</div></div>',
      choices:[' '], wait_for_key_release:true,
      data:{task:'completion', phase:'end', completed:true}
    });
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
