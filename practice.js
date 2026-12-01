'use strict';

// Practice is deliberately unrelated to the research vignettes:
// no observer-perspective setup, sensory-access condition, or
// looks/sounds/seems critical predicate. Only the reading and answering
// interface matches the main experiment.
window.PRACTICE_STORIES = [{
  row: {
    is_practice: true,
    item_id: 'practice_bookmark_contest',
    title: 'Bookmark contest',
    // Five context sentences and a self-paced sixth sentence, as in the experiment.
    practice_sentences: [
      'The school library is holding a bookmark-design contest.',
      'Nina chooses green paper and draws a yellow star on it.',
      'She places her finished bookmark in a blue envelope for the judges.',
      'The judges collect the entries and examine their designs.',
      'Late in the afternoon, the judges announce the results.'
    ],
    practice_continuation: 'Nina receives a ribbon for her colorful design.'
  },
  options: {
    item_id: 'practice_bookmark_contest',
    // Questions deliberately do not ask about observer location,
    // perceptual attribution, sensory access, or observer activity.
    questions: [
      {
        id: 'contest',
        prompt: 'What were people making for the contest?',
        choices: ['Bookmarks', 'Paper airplanes', 'Posters', 'Greeting cards'],
        correct_index: 1
      },
      {
        id: 'paper_color',
        prompt: 'What color paper did Nina choose?',
        choices: ['Yellow', 'Green', 'Red', 'Purple'],
        correct_index: 2
      },
      {
        id: 'drawing',
        prompt: 'What did Nina draw on her paper?',
        choices: ['A blue heart', 'A green leaf', 'A yellow star', 'A red flower'],
        correct_index: 3
      },

    ],
    // Two practice sliders, shown as question 3 in the same format as the
    // experiment's see/hear sliders, so participants try the slider once.
    // The content is neutral (picturing), not about seeing or hearing.
    sliders: {
      position: 3,
      prompts: [
        {id: 'picture_bookmark', prompt: 'How well could you picture Nina’s bookmark?'},
        {id: 'picture_library', prompt: 'How well could you picture the school library?'}
      ]
    },
    rating_prompt: 'The sequence of events in the vignette was easy to follow.'
  }
}];
