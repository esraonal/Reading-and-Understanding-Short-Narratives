/* Edit this file before launching your experiment. */
window.EXPERIMENT_CONFIG = {
  // "pilot" = test locally and download one CSV at the end.
  // "datapipe" = assign one of 12 counterbalancing lists + online storage.
  mode: 'datapipe',
  datapipeExperimentId: 'V8XQC9UrSz5m', // 12-character ID from https://pipe.jspsych.org; set 12 lists in dashboard

  // The five context sentences accumulate; the sixth is word-by-word.
  // All six critical-sentence words are timed individually; other slots show dashes.
  fixationMs: 350,

  // One required practice narrative before the 36 experimental narratives.
  // After the first round, participants may repeat it once (optional).
  practiceItems: 1,
  breakAfterItems: [18], // Exactly one break, after narrative 18 of 36

  // Present three required multiple-choice questions and one required 1–6 rating.
  // You may change this later after piloting burden/quality.
  includeQuestions: true,

  // Optional: insert a complete Prolific return URL after data collection is configured.
  prolificCompletionUrl: ''
};
