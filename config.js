/* Edit this file before launching your experiment. */
window.EXPERIMENT_CONFIG = {
  // "pilot" = test locally and download one CSV at the end.
  // "datapipe" = assign one of 12 counterbalancing lists + online storage.
  mode: 'datapipe',
  datapipeExperimentId: 'V8XQC9UrSz5m', // 12-character ID from https://pipe.jspsych.org; set 12 lists in dashboard

  // Five context sentences accumulate one at a time; the sixth (critical)
  // sentence is then read word by word, and every word is timed individually.
  // Duration of the fixation cross shown before each vignette:
  fixationMs: 350,

  // One required practice vignette before the 36 experimental vignettes.
  // After the first round, participants may repeat it once (optional).
  practiceItems: 1,
  breakAfterItems: [18], // Exactly one break, after vignette 18 of 36

  // After each vignette: four required multiple-choice questions and one
  // required 1–6 agreement rating (practice: three multiple-choice + one 1–6 rating).
  // You may change this later after piloting burden/quality.
  includeQuestions: true,

  // SONA automatic credit (online study). In SONA, set the Study URL to
  //   https://<your-github-username>.github.io/<repository>/?id=%SURVEY_CODE%
  // then copy the "client-side" Completion URL from the study's information page
  // and paste it below, exactly as SONA shows it, e.g.
  //   'https://yourschool.sona-systems.com/webstudy_credit.aspx?experiment_id=123&credit_token=abc123&survey_code=XXXX'
  // After the data are saved successfully, participants are sent to this URL
  // with XXXX replaced by their own survey code, which grants credit in SONA.
  // Leave it empty ('') to grant credit manually instead.
  sonaCompletionUrl: 'https://iub-pbs-credit.sona-systems.com/webstudy_credit.aspx?experiment_id=642&credit_token=bf133253f450413098e341127ae0bf0c&survey_code=XXXX',

  // Optional: insert a complete Prolific return URL after data collection is configured.
  // (Not used: this study recruits through SONA.)
  prolificCompletionUrl: ''
};
