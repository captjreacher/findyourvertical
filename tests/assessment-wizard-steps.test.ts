import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  previousWizardStep,
  questionForWizardStep,
  visibleAssessmentQuestions,
  wizardStepLabels,
} from '../src/lib/assessment-wizard-steps.ts';
import type { CreatorAssessmentQuestion } from '../src/types/creator.ts';

function question(partial: Partial<CreatorAssessmentQuestion> & Pick<CreatorAssessmentQuestion, 'id' | 'question_key' | 'question_text'>): CreatorAssessmentQuestion {
  return {
    response_key: partial.question_key,
    help_text: null,
    section: 'About You',
    question_type: 'single_choice',
    scoring_dimension: null,
    parent_question_key: null,
    show_when_value: null,
    show_when_operator: 'equals',
    options: [],
    config: {},
    is_active: true,
    created_at: '',
    updated_at: '',
    template_id: 'template',
    is_included: true,
    sort_order: 0,
    ...partial,
  };
}

const questions = [
  question({ id: 'q1', question_key: 'situation', question_text: 'Situation' }),
  question({ id: 'q2', question_key: 'strengths', question_text: 'Strengths' }),
  question({ id: 'q3', question_key: 'satisfaction', question_text: 'Satisfaction' }),
  question({ id: 'q4', question_key: 'comfort', question_text: 'Comfort' }),
  question({ id: 'q5', question_key: 'hope', question_text: 'Hope' }),
  question({ id: 'q6', question_key: 'weaknesses', question_text: 'Weaknesses' }),
  question({
    id: 'q7',
    question_key: 'content_comfort',
    response_key: 'nudity_level',
    question_text: 'Nudity comfort',
    options: [
      { value: 'none', label: 'None' },
      { value: 'full_nude_but_not_explicit', label: 'Full nude but not explicit' },
    ],
  }),
  question({
    id: 'q8',
    question_key: 'full_nude_expansion',
    question_text: 'Sexual activity beyond full nudity',
    parent_question_key: 'content_comfort',
    show_when_operator: 'includes',
    show_when_value: 'Full Nude',
  }),
  question({ id: 'q9', question_key: 'image', question_text: 'Desired image' }),
  question({ id: 'q10', question_key: 'archetypes', question_text: 'Archetypes' }),
];

test('each wizard step shows a distinct question and the step count matches the visible questions', () => {
  const hiddenFollowUp = visibleAssessmentQuestions(questions, { nudity_level: 'none' });
  const hiddenLabels = wizardStepLabels(hiddenFollowUp);
  assert.equal(hiddenFollowUp.length, 9);
  assert.equal(hiddenLabels.length, 11);
  assert.equal(new Set(hiddenFollowUp.map(item => item.id)).size, hiddenFollowUp.length);
  assert.equal(questionForWizardStep(hiddenFollowUp, 7)?.question_text, 'Nudity comfort');
  assert.equal(questionForWizardStep(hiddenFollowUp, 8)?.question_text, 'Desired image');
  assert.equal(questionForWizardStep(hiddenFollowUp, 9)?.question_text, 'Archetypes');

  const shownFollowUp = visibleAssessmentQuestions(questions, { nudity_level: 'full_nude_but_not_explicit' });
  assert.equal(shownFollowUp.length, 10);
  assert.equal(questionForWizardStep(shownFollowUp, 8)?.question_text, 'Sexual activity beyond full nudity');
  assert.equal(questionForWizardStep(shownFollowUp, 9)?.question_text, 'Desired image');
  assert.notEqual(
    questionForWizardStep(shownFollowUp, 8)?.id,
    questionForWizardStep(shownFollowUp, 9)?.id,
  );
});

test('Back moves one step from every step, including step 10, and stops at step 1', () => {
  const visible = visibleAssessmentQuestions(questions, { nudity_level: 'none' });
  const stepCount = wizardStepLabels(visible).length;
  assert.equal(stepCount, 11);

  let step = 9; // UI step 10
  const seen: number[] = [];
  while (step > 0) {
    seen.push(step);
    const previous = previousWizardStep(step);
    assert.equal(previous, step - 1);
    step = previous;
  }
  assert.deepEqual(seen, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.equal(previousWizardStep(0), 0);
  assert.equal(questionForWizardStep(visible, 9)?.question_text, 'Archetypes');
  assert.equal(questionForWizardStep(visible, previousWizardStep(9))?.question_text, 'Desired image');
});

test('an unanswered parent does not reveal the conditional follow-up', () => {
  const visible = visibleAssessmentQuestions(questions, { nudity_level: '' });
  assert.equal(visible.some(item => item.question_key === 'full_nude_expansion'), false);
});
