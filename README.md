# Vignettes: 12-list counterbalanced jsPsych experiment

This study uses **36 vignettes** and **12 predicate × access combinations** (looks / sounds / seems × both / visual-only / auditory-only / neither). Every participant sees **each vignette once**. The 36 trials are distributed so each participant encounters **exactly three vignettes in each of the 12 combinations**. There are **no fillers**. The study starts with **one required practice vignette, which participants may repeat once if they choose**, before the 36 experimental vignettes.

**The counterbalancing list is assigned between participants; predicate and access vary within a participant across vignettes.** Thus the experimental factors are within-participant, while each vignette is presented in only one of its 12 forms per participant. This should be modeled accordingly in analysis, with participant and item variability considered.

The final stimulus and question text comes from `narratives_36_final_version_revised.docx` (see `source_text_import_notes.json`).

## Folder layout

```
index.html  config.js  practice.js  experiment.js  style.css  consent.html
README.md   source_text_import_notes.json
data/     stimuli.csv, questions.csv
design/   counterbalance_lists.csv, critical_word_spacing_audit.csv, critical_word_slot_audit.csv
tools/    test_design.mjs, check_counts.py
```

## 1. Counterbalancing logic

There are **12 fixed lists numbered 0–11**. Each list contains exactly 36 items and exactly 3 observations in each condition. Item-to-condition assignments change between lists: each vignette appears **once per condition across the full set of 12 lists**. This is a rotated Latin-square-style list design, not 12! independent arbitrary permutations.

`design/counterbalance_lists.csv` lists the complete assignments. `experiment.js` generates each list using a fixed, item-balanced base permutation plus a list-dependent rotation. The code **shuffles the order of the 36 vignettes independently for every participant**, but not their within-list condition assignments. Do not re-randomize the 12 condition assignments independently for each participant: that would undermine balanced per-item exposure.

For example, with one *valid completed* participant per list (12 participants total), **every item will have been observed once in each of its 12 conditions**. With 10 valid completed participants per list (120 total), every item-condition combination has 10 observations. These are allocation examples, not sample-size or power recommendations.

**Important:** Randomly assigning 12 list labels client-side does *not* guarantee balance over recruited participants. Production assignment requires a shared, server-backed list allocator. The included DataPipe option uses a *fixed shuffled ordering* of the 12 list labels with its sequential condition counter, ensuring balanced **allocations** after each group of 12 (subject to service behavior), but the shuffle order repeats rather than being regenerated for each block. Dropouts still cause imbalanced **completed** counts; monitor valid completes and recruit additional participants in underfilled lists if needed. Truly fresh randomized blocks with completion quotas require a dedicated server-side allocator.

## 2. Local pilot

From the project folder, run:

```bash
python3 -m http.server 8000
```

Set `mode: 'pilot'` in `config.js`, then open **http://localhost:8000/?list=0** in a browser. Change `list=0` through `list=11` to inspect other lists. In pilot mode a random list is selected if you omit the parameter, and a local participant CSV is downloaded at the end. An internet connection is required for the pinned jsPsych JavaScript libraries.

Run the design tests:

```bash
node tools/test_design.mjs
```

The tests verify all 12 lists: 36 unique experimental vignettes per list (plus one repeatable practice vignette), 3 items per condition, complete 12-cell coverage for every item across lists, 5 context sentences per vignette, the word-by-word critical sentence, and the five-question screen (12 shuffled answer options, the see/hear ratings, and the 1–6 rating) with the correct *looked/sounded/seemed* wording.

## 3. Participant experience

1. The consent form (`consent.html`) is shown first; nothing is assigned or recorded until the participant agrees.
2. A cumulative instruction screen (revealed with Space, including a short word-by-word demonstration), then **one practice vignette** (bookmark contest). It uses the same five cumulative context sentences and word-by-word final sentence as the experiment, followed by five required questions in the same order and format as the experiment: two multiple-choice recall questions, a pair of practice sliders as question 3 (*How well could you picture Nina’s bookmark?* / *…the school library?*, Not at all / Partly / Clearly; neutral content, so the practice says nothing about seeing or hearing), a third recall question, and a required 1–6 agreement statement. The practice slider positions are saved as `practice_picture_bookmark_rating` and `practice_picture_library_rating` (0–100). After completing the five questions, participants choose **Repeat practice** or **Start experiment**. If they repeat it, the vignette and questions appear exactly one more time, and the main experiment then begins. The repeat is optional, but the first practice round is mandatory. Practice is **not** part of the 36 items or the 12-list counterbalancing.
3. A fixation cross (350 ms) before each vignette.
4. Five context sentences appear **cumulatively from top to bottom in one fixed window**. The newest sentence is **bold**, and earlier sentences remain visible in regular type. In the main experiment, Space presses within the first 1 s of each sentence are ignored.
5. After another Space press, the context disappears and the sixth, critical sentence (e.g., *David looks somewhat agitated by the detective's questioning.*) is read **word by word** (self-paced, non-cumulative moving window) in Arial 28 px, centered, with no box border, counter, or on-screen prompt. Every hidden word shows exactly **three dashes (`---`)**, and every slot reserves the width of its real word, so nothing shifts as words are revealed. Word-level RTs are recorded for every word, labeled by region: target, predicate, modifier, adjective, and spillover.
6. Four numbered, **required** multiple-choice questions follow, one at a time with a **Next** button:
   1. Location/perspective: *When you read the last sentence, where were you imagining the scene with David from?* (options include *From somewhere else (e.g., above or outside both rooms/locations)*).
   2. Impression source: *Who had the impression that David looked agitated?* (options: *You, the [role]*, another character, *The narrator (the voice describing the events)*, *No one in particular*). This question always uses the item's assigned predicate (*looked/sounded/seemed*).
   3. Perceived access, two sliders on one screen: *While David was being interviewed, how well could you see him from the observation room?* and *How well could you hear him?* Each slider runs from 0 to 100 with three labelled points, **Not at all** (left), **Partly** (middle) and **Clearly** (right). The marker is hidden until the participant clicks or drags, so there is no default position, and both sliders must be answered before **Next** is enabled. There is no correct answer: these record what the participant thought they could see and hear, to compare with the assigned access condition.
   4. Observer activity (scored against `activity_key`).

    Multiple-choice answer choices (questions 1, 2 and 4) are **not numbered** and are **independently shuffled for each participant and question**; stored answer keys still point to the original option indices.
7. The fifth, **required** question is the emotional plausibility agreement statement (e.g., *It made sense for David to feel calm.*), rated on a **1–6** scale from **1 Strongly disagree** to **6 Strongly agree** (no midpoint). The rating points are **not shuffled**. 18 items use a matching emotion and 18 an opposite emotion (`plaus_type`).
8. One break appears after vignette 18 (`breakAfterItems: [18]` in `config.js`); all 36 vignettes are presented, in randomized order.
9. Four short final pages: an open-ended question, *What do you think this study was about?* (required; stored as `study_purpose_guess`), asked first so the later pages cannot suggest an answer; then language background, visual/auditory imagery (two items rated 0–10), and attention/reading experience. **Submit Response** ends the experiment.

## 4. Running online through SONA

Students take part on their own computers through a SONA online (external) study. Data go to DataPipe, which forwards them to your approved Google Drive folder, and SONA grants credit automatically when the data have been saved.

**SONA setup**
1. **Study URL:** `https://<your-github-username>.github.io/<repository>/?id=%SURVEY_CODE%`. SONA replaces `%SURVEY_CODE%` with each sign-up's survey code. (`?survey_code=` and `?sona_id=` also work.)
2. **Automatic credit:** once the Study URL contains `%SURVEY_CODE%`, the study's information page in SONA shows the Completion URLs. Copy the **client-side** one (it ends in `survey_code=XXXX`) into `sonaCompletionUrl` in `config.js`, unchanged. After a **successful** save, participants are sent to that URL with `XXXX` replaced by their survey code, which grants credit. If the save fails, there is no redirect: participants see an error message with their code, and you grant credit manually. Leave `sonaCompletionUrl` empty to grant all credit manually.
3. **Duration and credit:** the consent form promises 0.5 credits per 30 minutes. Set the SONA duration and credit from the piloted length (e.g., 60 minutes = 1 credit).

**Participant IDs**
- In DataPipe mode the study **will not start without a survey code**: a link with no code shows an error before the consent form, asking the student to use the SONA link. The code is checked before any list slot is used.
- The code is stored unchanged as `participant_id` (also `sona_survey_code`); SONA links it to the student, so the data file contains no names. Each run also gets a random `session_id` and a `session_start_iso` timestamp, and the file is named `<code>_<session_id>.csv`, so a second run never overwrites the first.
- A mistyped `sonaCompletionUrl` is also caught at startup with an error message, so check the link yourself after editing `config.js`.

**Test runs:** use IDs that start with `TEST` (e.g., `?id=TEST01`). They are saved and use a list slot like real sessions, but are flagged `is_test_run=true` and skipped by `tools/check_counts.py`. With `sonaCompletionUrl` set, a test run also ends at SONA's credit page, which will report the test code as unknown; that is expected. Before real data collection, delete test files from the Drive folder and reset DataPipe's condition counter. For quick local checks without DataPipe, set `mode: 'pilot'`.

**Reloads and repeat attempts:** reloading the page starts a new session (new list slot, new file, same `participant_id`). `tools/check_counts.py` keeps only the first complete session per participant and marks the others. Abandoned sessions are recovered by DataPipe as `.partial.json` files and listed but not analysed.

Practice rows are tagged `task=practice` and `is_practice=true`, with ID `practice_bookmark_contest` (`practice_attempt` is intended to mark attempt 1 or 2 but is currently not saved: known issue). All experimental vignette trials are tagged `task=narrative` (an internal data code kept for compatibility). Exclude `task=practice` from the primary analyses; `tools/check_counts.py` already does. Set `practiceItems: 0` in `config.js` to disable practice entirely (default: `1`).

## 5. DataPipe setup: list assignment and saving

The current `config.js` mode is **datapipe**. Do not begin data collection until the GitHub Pages link, Google Drive saving, and the SONA credit redirect have been tested end-to-end.

1. Confirm your DataPipe experiment saves to an approved Google Drive folder, has data collection enabled, and has **12 conditions** for condition assignment (these are the counterbalancing lists, not fixed predicate × access assignments).
2. Verify `config.js` has `mode: 'datapipe'` and the correct 12-character `datapipeExperimentId`, and host the project over HTTPS (GitHub Pages).
3. DataPipe's sequential 0–11 condition counter is mapped through a fixed shuffled order `[7,2,11,4,9,0,5,1,10,6,3,8]` to the 12 lists. **This balances allocations in blocks of 12 with a fixed order, not freshly reshuffled blocks.** Dropouts and reloads use slots too, so equal *completed* numbers require tracking list-specific completions (`list_counts.csv`). A specific list can be forced with `&list=0`–`&list=11` in the URL; this does not use a DataPipe slot.
4. Data are staged after every trial and submitted in full at the end. If the final upload fails, the participant sees a reference code to report.

## 6. Data and checking coverage

Each jsPsych output CSV has one row per event, including labeled practice events and experimental events. Key fields are `participant_id`, `session_id`, `list_num`, `allocation_slot`, `item_num`, `item_id`, `item_position`, `condition_num`, `predicate`, `access`, `visual`, `auditory`, `phase`, `sentence`, `region`, `word`, `word_index`, and `rt`. `list_num` is fixed across the participant; **`condition_num`, `predicate`, and `access` vary across their 36 vignettes**. The last word of each critical sentence also has `critical_sentence_rt_ms` and `critical_word_rt_sum_ms`.

On the question row (`phase=questions`), the plausibility score is `q_plausibility_rating` (1–6). Multiple-choice `q_*_answer` columns retain the **original 1-based option index** for scoring even after shuffling; `q_*_shown_at` records the displayed position, and `q_*_order` records the randomized display order. Question 3 is stored as `q_access_see_rating` and `q_access_hear_rating` (slider position, 0 = Not at all, 50 = Partly, 100 = Clearly), with the time of the last slider change in `q_access_see_rt` / `q_access_hear_rt`; compare these with the assigned `visual` and `auditory` columns. Only `q_activity_correct` is scored; location, impression source, and perceived access have no correct answer. (`access_key` in `data/stimuli.csv` is kept as a code for the assigned access condition: 1 = visual-only, 2 = auditory-only, 3 = both, 4 = neither.) The final event has `phase=end` and `completed=true`.

Download the participant CSVs from the Drive folder into a `results/` directory and run:

```bash
python3 tools/check_counts.py results
```

Put DataPipe's `.partial.json` files in the same folder if you have them. The script writes `sessions.csv` (one row per file with its status: kept, duplicate, incomplete, test run, abandoned, or needs review; use it to reconcile with SONA credit), `list_counts.csv` (sessions started and completed, and participants kept, by list), `condition_counts.csv` (item trials by condition, kept sessions only), and `item_cell_counts.csv` (the 432 item × condition combinations, kept sessions only). Test runs are skipped, and only the first complete session per participant ID is counted.

## 7. Editing stimuli

The two source CSV files live at `data/stimuli.csv` and `data/questions.csv`. The stimuli CSV has all 432 possible item versions (36 vignettes × 3 predicates × 4 access conditions); each participant gets just 36. Each row has five context sentences (`context_1`–`context_5`) and the `critical` sentence, which must contain the predicate (*looks/sounds/seems*) after the target and end with a period. The access manipulation occupies the context sentences given by `access_start_sentence`–`access_end_sentence`. If you edit source CSVs, keep all 12 variants of every item and match question 2 to *looked/sounded/seemed* for each predicate. The experiment checks that the stimulus tables have all required entries before starting.

Region labels assume a one-word modifier: the word after the predicate is labeled `modifier` and the next `adjective`. Items 29, 31 and 33 use the two-word modifier *a little*, so for those items "a" is labeled `modifier`, "little" `adjective`, and the actual adjective `spillover`. Correct this in analysis using the stored `word`, `modifier`, and `adj` columns.

## 8. Display-width audit for the critical sentence

The 36 vignettes × 3 predicate versions plus the practice sentence give **109 distinct critical sentences** (access variants share the same wording). The critical sentences range from **7 to 15 words**. `design/critical_word_spacing_audit.csv` (one line per sentence) and `design/critical_word_slot_audit.csv` (one line per word) give the reserved slot widths at the 28 px display size with 22 px gaps: the widest word slot is about **185 px** and the widest full sentence about **1144 px**. When a sentence is wider than the browser window, the code scales the font and gaps down proportionally so the sentence stays on one line; positions remain fixed as words are revealed. Use lab displays at least about 1200 CSS px wide (check OS display scaling) to show every sentence at full size. The three dashes are placeholders, **not** an estimate of actual word length.

## 9. Visual layout

The study uses a white background and black Arial text, without shadows or decorative cards. Context sentences and the critical sentence use **Arial 28 px**; only the latest context sentence is bold. Question prompts use regular Arial 28 px and options 25 px, without numbering on the options; question pages are top-anchored and scroll when necessary. The 1–6 scale spans the full question width, with **Strongly disagree** under 1 and **Strongly agree** under 6. Buttons use white text on a near-black background.

## 10. References

Pinned CDN packages in `index.html`: jsPsych 8.3.0, html-keyboard-response 2.2.0, html-button-response 2.1.0, survey-multi-choice 2.2.1, survey-likert 2.2.0, DataPipe extension (`@jspsych/extension-pipe`) 0.2.0. The survey-multi-choice and survey-likert plugins are loaded but not currently used (questions are built with html-keyboard-response).

- https://www.jspsych.org/v8/plugins/html-keyboard-response/
- https://www.jspsych.org/v8/plugins/html-button-response/
- https://www.jspsych.org/latest/extensions/pipe
- https://pipe.jspsych.org/docs/experiments/conditions
