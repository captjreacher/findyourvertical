import { readMultiChoiceAnswer } from './multi-choice-answer.ts';
import type { AssessmentQuestionOption, AssessmentResponses, CreatorAssessmentQuestion } from '../types/creator.ts';

function optionValue(option: AssessmentQuestionOption): string {
  return typeof option === 'string' ? option : option.value;
}

function optionLabel(option: AssessmentQuestionOption): string {
  return typeof option === 'string' ? option : option.label;
}

function optionIsActive(option: AssessmentQuestionOption): boolean {
  return typeof option === 'string' ? true : option.is_active ?? true;
}

function activeOptions(question: CreatorAssessmentQuestion): AssessmentQuestionOption[] {
  return question.options.filter(optionIsActive);
}

function normalizedConditionValue(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function normalizedConditionTargets(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(normalizedConditionValue).filter(Boolean);
  return String(value ?? '')
    .split(/[,\n|]+/)
    .map(normalizedConditionValue)
    .filter(Boolean);
}

function selectedLabels(question: CreatorAssessmentQuestion, selectedValue: unknown): string[] {
  const selected = question.question_type === 'multi_choice'
    ? readMultiChoiceAnswer(selectedValue).selectedOptionIds
    : Array.isArray(selectedValue) ? selectedValue : [selectedValue];

  return selected.flatMap(value => {
    const valueText = String(value ?? '');
    const option = activeOptions(question).find(item => optionValue(item) === valueText || optionLabel(item) === valueText);
    return option ? [valueText, optionLabel(option), optionValue(option)] : [valueText];
  });
}

function conditionMatches(
  question: CreatorAssessmentQuestion,
  parent: CreatorAssessmentQuestion,
  data: AssessmentResponses,
): boolean {
  if (!question.parent_question_key || !question.show_when_value) return true;

  const parentValue = data[parent.response_key];
  const target = normalizedConditionValue(question.show_when_value);
  const targets = normalizedConditionTargets(question.show_when_value);
  const candidates = selectedLabels(parent, parentValue)
    .map(normalizedConditionValue)
    .filter(Boolean);

  // An unanswered parent must not match. `target.includes('')` is true for every target.
  if (candidates.length === 0) return false;

  if (question.show_when_operator === 'includes') {
    return candidates.some(candidate => candidate.includes(target) || target.includes(candidate));
  }

  if (question.show_when_operator === 'includes_any') {
    return candidates.some(candidate => targets.some(item => candidate.includes(item) || item.includes(candidate)));
  }

  if (question.show_when_operator === 'not_equals') {
    return candidates.every(candidate => !targets.includes(candidate));
  }

  return candidates.some(candidate => candidate === target);
}

export function isAssessmentQuestionVisible(
  question: CreatorAssessmentQuestion,
  data: AssessmentResponses,
  questions: CreatorAssessmentQuestion[],
): boolean {
  if (!question.parent_question_key) return true;
  const parent = questions.find(item => item.question_key === question.parent_question_key);
  if (!parent) return false;
  return conditionMatches(question, parent, data);
}

export function visibleAssessmentQuestions(
  questions: CreatorAssessmentQuestion[],
  data: AssessmentResponses,
): CreatorAssessmentQuestion[] {
  return questions.filter(question => isAssessmentQuestionVisible(question, data, questions));
}

export function wizardStepLabels(questions: CreatorAssessmentQuestion[]): string[] {
  return ['Details', ...questions.map(question => question.question_text), 'Submit'];
}

export function questionForWizardStep(
  questions: CreatorAssessmentQuestion[],
  step: number,
): CreatorAssessmentQuestion | null {
  if (step <= 0 || step > questions.length) return null;
  return questions[step - 1] ?? null;
}

export function previousWizardStep(step: number): number {
  return Math.max(0, step - 1);
}

export function nextWizardStep(step: number, stepCount: number): number {
  return Math.min(step + 1, Math.max(0, stepCount - 1));
}

export function stepForVisibleQuestionId(
  questions: CreatorAssessmentQuestion[],
  questionId: string | null | undefined,
): number | null {
  if (!questionId) return null;
  const index = questions.findIndex(question => question.id === questionId);
  return index >= 0 ? index + 1 : null;
}
