/* 12-list counterbalancing test for the current design:
   5 cumulative context sentences + a word-by-word critical sentence per vignette;
   per vignette: 3 multiple-choice questions, a pair of see/hear sliders (question 3), and one 1–6 agreement rating;
   one practice vignette (3 multiple-choice questions, a practice slider pair, and one 1–6 rating) with one optional repeat.
   Run from the project folder: node tools/test_design.mjs */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const js = fs.readFileSync(new URL('experiment.js', root), 'utf8');
const practiceJs = fs.readFileSync(new URL('practice.js', root), 'utf8');
const csv = Object.fromEntries(['data/stimuli.csv', 'data/questions.csv'].map(
  p => [p, fs.readFileSync(new URL(p, root), 'utf8')]));
const consent = fs.readFileSync(new URL('consent.html', root), 'utf8');

async function buildList(list) {
  let timeline = null;
  let properties = {};
  const fetchCalls = [];
  const checkbox = {checked: true, addEventListener() {}};
  const start = {
    disabled: false,
    insertAdjacentElement() {},
    addEventListener(type, handler) {
      if (type === 'click') handler(); // consent already checked in this controlled test
    }
  };
  const fakeDocument = {
    body: {innerHTML: '', textContent: ''},
    getElementById: id => id === 'consent_checkbox' ? checkbox :
      id === 'start' ? start : {remove() {}, textContent: ''},
    createElement: () => ({type: '', textContent: '', addEventListener() {}})
  };
  const fakeJsPsych = {
    randomization: {shuffle: items => [...items].reverse()},
    data: {addProperties: props => {properties = props;}, get: () => ({localSave() {}})},
    run: trials => {timeline = trials;}
  };
  const win = {
    EXPERIMENT_CONFIG: {
      mode: 'pilot', practiceItems: 1, fixationMs: 350,
      breakAfterItems: [18], includeQuestions: true
    },
    location: {href: `http://localhost:8000/?list=${list}`, search: `?list=${list}`}
  };
  const sandbox = {
    window: win, console, URL, URLSearchParams,
    crypto: {randomUUID: () => 'test-pid'},
    document: fakeDocument,
    fetch: async filename => {
      fetchCalls.push(filename);
      const text = filename === 'consent.html' ? consent : csv[filename];
      return {ok: text !== undefined, text: async () => text};
    },
    initJsPsych: () => fakeJsPsych,
    jsPsychHtmlKeyboardResponse: function(){},
    jsPsychHtmlButtonResponse: function(){},
    jsPsychSurveyMultiChoice: function(){},
    jsPsychSurveyLikert: function(){},
    jsPsychExtensionPipe: {}
  };
  vm.runInNewContext(practiceJs, sandbox, {filename: 'practice.js'});
  vm.runInNewContext(js, sandbox, {filename: 'experiment.js'});
  for (let i = 0; i < 80 && timeline === null; i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(timeline, `Timeline did not start for list ${list}: ${fakeDocument.body.textContent}`);
  assert.equal(fetchCalls[0], 'consent.html', 'Consent must precede stimulus loading and assignment');
  assert.equal(properties.list_num, list);
  return {timeline, util: win.NARRATIVE_UTILS};
}

const byItem = new Map();
const allRows = new Map();
for (let list = 0; list < 12; list++) {
  const {timeline, util} = await buildList(list);
  const rows = util.parseCSV(csv['data/stimuli.csv']);
  const qs = util.parseCSV(csv['data/questions.csv']);
  util.validateData(rows, qs);
  const qMap = new Map(qs.map(q => [q.item_id, q]));
  const main = timeline.filter(t => t.data?.task === 'narrative');
  const sentences = main.filter(t => t.data.phase === 'sentence');
  const words = main.filter(t => t.data.phase === 'word');
  const questions = main.filter(t => t.data.phase === 'questions');
  const predicates = words.filter(t => t.data.region === 'predicate');
  assert.equal(predicates.length, 36);
  assert.equal(sentences.length, 180, '5 context sentences x 36 vignettes');
  assert.equal(questions.length, 36);
  const cells = Array(12).fill(0);
  const items = new Set();
  for (const trial of predicates) {
    const d = trial.data;
    items.add(d.item_id);
    cells[d.condition_num]++;
    assert.equal(d.word, d.predicate);
    assert.equal(d.sentence_index, 6);
    assert.equal(d.list_num, list);
    assert.equal(d.condition_num, util.assignedCell(d.item_num, list).cell);
    const seen = byItem.get(d.item_id) || new Set();
    assert.ok(!seen.has(d.condition_num), `Repeated condition for ${d.item_id}`);
    seen.add(d.condition_num);
    byItem.set(d.item_id, seen);
    allRows.set(d.item_id, d.item_num);
  }
  assert.equal(items.size, 36);
  assert.deepEqual(cells, [3,3,3,3,3,3,3,3,3,3,3,3]);
  for (let n = 1; n <= 36; n++) {
    const ctx = sentences.filter(t => t.data.item_num === n);
    assert.equal(ctx.length, 5);
    assert.deepEqual(Array.from(ctx,t=>t.data.visible_sentence_count), [1,2,3,4,5]);
    assert.deepEqual(Array.from(ctx,t=>t.data.sentence), ['context_1','context_2','context_3','context_4','context_5']);
    assert.ok(ctx.every(t => t.data.min_sentence_display_ms === 1000));
    assert.ok(ctx.every(t => t.stimulus.includes('>Vignette ')), 'Counter uses "Vignette N of 36"');
    const row = rows.find(r => Number(r.item_num)===n && r.predicate===ctx[0].data.predicate && r.access===ctx[0].data.access);
    for (let i=0;i<5;i++) assert.ok(ctx[i].stimulus.includes(row[`context_${i+1}`].replace(/&/g, '&amp;').replace(/</g,'&lt;')),
      `Context text mismatch at item ${n}, sentence ${i+1}`);
    const ws = words.filter(t => t.data.item_num === n);
    assert.equal(ws.length, row.critical.split(/\s+/u).length);
    assert.equal(ws[0].data.word, row.critical.split(/\s+/u)[0]);
    assert.ok(ws.every(t => t.data.phase === 'word' && t.data.sentence_index === 6));
    assert.equal(ws.at(-1).data.word, row.critical.split(/\s+/u).at(-1));
    assert.equal((ws[0].stimulus.match(/class="mw-slot mw-(?:current|masked)"/g) || []).length, ws.length);
    assert.ok(ws.every(t => t.stimulus.includes('>---</span>')), 'Masked words still use three dashes');
  }
  for (const trial of questions) {
    const d = trial.data;
    assert.equal(d.question_set,'all_five_sequential');
    assert.equal((trial.stimulus.match(/class="question-step/g) || []).length, 5);
    const lookup=qMap.get(d.item_id);
    const nOptions = ['location','impression','activity'].reduce((sum, f) =>
      sum + [1,2,3,4].filter(i => (lookup[`${f}_${i}`] || '').trim()).length, 0);
    assert.equal(nOptions, 12, '4 location + 4 impression + 4 activity options');
    // Question 3: two 0–100 perceived-access sliders (see, hear) with three labelled points.
    assert.equal((trial.stimulus.match(/class="question-option"/g) || []).length, nOptions);
    assert.equal((trial.stimulus.match(/<input type="range" class="access-range unset" name="answer-see" min="0" max="100"/g) || []).length, 1);
    assert.equal((trial.stimulus.match(/<input type="range" class="access-range unset" name="answer-hear" min="0" max="100"/g) || []).length, 1);
    assert.equal((trial.stimulus.match(/<span>Not at all<\/span><span>Partly<\/span><span>Clearly<\/span>/g) || []).length, 2,
      'Both sliders labelled Not at all / Partly / Clearly, left to right');
    assert.equal((trial.stimulus.match(/id="question-rating-/g) || []).length,6);
    assert.ok(trial.stimulus.includes('Question 1 of 5'));
    const source=rows.find(r => r.item_id === d.item_id && r.predicate===d.predicate && r.access===d.access);
    assert.ok(source.q_location.length);
    assert.ok(source.q_impression.includes({looks:'looked',sounds:'sounded',seems:'seemed'}[d.predicate]));
    assert.ok(trial.stimulus.includes(source.q_access_see.replace(/&/g,'&amp;')));
    assert.ok(trial.stimulus.includes(source.q_access_hear.replace(/&/g,'&amp;')));
    assert.ok(/^While .+, how well could you see (him|her|them) from .+\?$/.test(source.q_access_see));
    assert.ok(/^How well could you hear (him|her|them)\?$/.test(source.q_access_hear));
    assert.ok(source.q_location.startsWith('When you read the last sentence, where were you imagining the scene with '));
    assert.ok(source.q_impression.startsWith('Who had the impression that '));
    assert.ok(source.q_plausibility.startsWith('It made sense for '));
    assert.ok(lookup.impression_1.startsWith('You, the '), 'Q2 first option names your role');
    assert.equal(lookup.impression_3, 'The narrator (the voice describing the events)');
    assert.ok(lookup.location_3.startsWith('From somewhere else (e.g., above or outside both '));
    assert.ok(trial.stimulus.includes(source.q_plausibility.replace(/&/g,'&amp;')));
    assert.equal([lookup.location_1,lookup.location_2,lookup.location_3,lookup.location_4].filter(Boolean).length,4);
    assert.equal([lookup.impression_1,lookup.impression_2,lookup.impression_3,lookup.impression_4].filter(Boolean).length,4);
    assert.equal([lookup.activity_1,lookup.activity_2,lookup.activity_3,lookup.activity_4].filter(Boolean).length,4);
  }
  const practice=timeline.filter(t => t.data?.task === 'practice');
  assert.equal(practice.filter(t => t.data.phase==='sentence').length,5);
  assert.equal(practice.filter(t => t.data.phase==='questions').length,1);
  const practiceQ=practice.find(t => t.data.phase==='questions');
  assert.equal((practiceQ.stimulus.match(/class="question-step/g)||[]).length,5,
    'Practice: 3 recall questions, a slider pair, and the 1–6 rating');
  assert.equal((practiceQ.stimulus.match(/id="practice-rating-/g)||[]).length,6);
  assert.ok(practiceQ.stimulus.includes('Question 1 of 5'));
  assert.equal((practiceQ.stimulus.match(/<input type="range" class="access-range unset" name="practice-picture_/g)||[]).length,2);
  // The practice slider pair is the third step, as in the experiment.
  assert.ok(/data-step="2"[^>]*>(?:(?!<\/section>).)*class="access-range/s.test(practiceQ.stimulus));
  assert.equal(timeline.filter(t => typeof t.conditional_function==='function').length,1,
    'One optional repeat of the required practice');
  console.log(`PASS list ${list}: 36 unique items, 5 context sentences, 5 questions, 3 per cell`);
}
assert.equal(byItem.size,36);
for (const [id, cells] of byItem) assert.equal(cells.size,12,`${id} not rotated across all cells`);
console.log('PASS all 12 lists: 432 item × condition exposures represented exactly once.');
