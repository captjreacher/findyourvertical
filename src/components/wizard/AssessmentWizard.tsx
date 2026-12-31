import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import brandLogo from '@/assets/fyv-brand-logo.png';
import {
  getAssessmentInviteLink,
  getAssessmentTemplateBySlug,
  getDefaultAssessmentTemplate,
  setAssessmentInviteStatus,
  submitAssessment,
  verifyPublicInviteEmail,
} from '@/lib/creators-api';
import type {
  AssessmentQuestionOption,
  AssessmentResponses,
  CreatorAssessmentQuestion,
  CreatorAssessmentInviteLink,
  CreatorAssessmentRuntimeTemplate,
} from '@/types/creator';
import { multiChoiceAnswerIsValid, optionRequiresText, readMultiChoiceAnswer } from '@/lib/multi-choice-answer';

const INITIAL: AssessmentResponses = {
  strengths: '',
  comfort_level: 5,
  passion_topic: '',
  persona_occupation: [],
  parasocial_comfort: false,
  fantasy_keywords: '',
  nudity_level: '',
  niche_interests: [],
  audience_target: null,
  first_name: '',
  last_name: '',
  onlyfans_handle: '',
  model_name: '',
  city: '',
  full_name: '',
  email: '',
  country: '',
  consent: true,
  mailing_list_opt_out: false,
  aspirational_creators: '',
  alternative_content_ideas: '',
  future_improvements: [],
  future_improvements_other: '',
};

const SECTION_ORDER = ['About You', 'Current Approach', 'Exploring Content Possibilities', 'Options for the Future'];
const LEGACY_SECTION_MAP: Record<string, string> = {
  Strengths: 'About You',
  Boundaries: 'Current Approach',
  Persona: 'Exploring Content Possibilities',
  Goals: 'Options for the Future',
};
const SECTION_DESCRIPTIONS: Record<string, string> = {
  'About You': 'Tell us a little about yourself, your creator identity, and what makes your content unique.',
  'Current Approach': 'Help us understand how you currently create, engage with fans, and approach content creation.',
  'Exploring Content Possibilities': "Let's explore the content styles, personas, and opportunities that may align with your strengths.",
  'Options for the Future': "Share where you'd like your creator journey to go and how success looks for you.",
};
const INVITE_ONLY_MODE = true;
const BUILD_MARKER = 'fyv-details-fix-20260624';
const INVALID_INVITE_MESSAGE = 'Invite not found';
const EMAIL_MISMATCH_MESSAGE = 'Email does not match invite';
const EXPIRED_INVITE_MESSAGE = 'Invite expired';
const INACTIVE_INVITE_MESSAGE = 'Invite inactive';
const DETAIL_FIELD_CLASS = 'w-full rounded-lg border border-white/10 bg-surface px-4 py-3 text-charcoal placeholder:text-charcoal-2 caret-accent shadow-sm focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30';
const QUESTION_TEXT_FIELD_CLASS = 'w-full max-w-lg rounded-lg border border-white/10 bg-surface px-4 py-3 text-charcoal placeholder:text-charcoal-2 caret-accent shadow-sm focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30';
const OPTION_BASE_CLASS = 'border transition-colors text-left shadow-lg shadow-black/10';
const OPTION_IDLE_CLASS = 'border-white/10 bg-black/35 text-charcoal hover:border-accent/70 hover:bg-black/45';
const OPTION_SELECTED_CLASS = 'border-accent bg-accent/20 text-white';
const OPTION_DISABLED_CLASS = 'border-white/10 bg-white/5 text-charcoal-2 cursor-not-allowed';

const FALLBACK_TEMPLATE: CreatorAssessmentRuntimeTemplate = {
  id: 'legacy-fallback',
  slug: 'default',
  name: 'Default Creator Assessment',
  description: 'Legacy fallback used before assessment template tables are available.',
  is_public: true,
  is_default: true,
  is_active: true,
  created_at: '',
  updated_at: '',
  questions: [
    {
      id: 'fallback-strengths',
      question_key: 'strengths',
      response_key: 'strengths',
      question_text: 'Briefly describe the three top reasons why you will be successful as a creator on OnlyFans.',
      help_text: 'Tell us the three strongest reasons you believe you can succeed. For example: confidence on camera, strong fan connection, consistency, unique look, storytelling, niche expertise.',
      section: 'Strengths',
      question_type: 'long_text',
      scoring_dimension: 'creator_dna',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: { required: true, rows: 4 },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 10,
    },
    {
      id: 'fallback-comfort',
      question_key: 'comfort_level',
      response_key: 'comfort_level',
      question_text: 'Rate your comfort level in front of the camera (1-10)',
      help_text: null,
      section: 'Strengths',
      question_type: 'scale',
      scoring_dimension: 'creator_dna',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: { min: 1, max: 10, required: true },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 20,
    },
    {
      id: 'fallback-passion',
      question_key: 'passion_topic',
      response_key: 'passion_topic',
      question_text: 'What is one topic you could talk about for 30 minutes without preparation?',
      help_text: null,
      section: 'Strengths',
      question_type: 'long_text',
      scoring_dimension: 'consistency',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: { placeholder: 'E.g., astrology, vintage fashion, conspiracy theories...' },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 30,
    },
    {
      id: 'fallback-persona',
      question_key: 'persona_occupation',
      response_key: 'persona_occupation',
      question_text: 'Select any creator archetypes that resonate with you.',
      help_text: 'What role, fantasy, identity or character best represents your content?',
      section: 'Persona',
      question_type: 'multi_choice',
      scoring_dimension: 'brand_identity',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: ['Girl Next Door', 'Hot Teacher', 'Naughty Librarian', 'Nurse', 'Doctor', 'Corporate Rebel', 'Fitness Goddess', 'Dominatrix', 'Brat', 'Submissive', 'Trophy Wife', 'Rich Girl', 'Luxury Muse', 'Alternative / Tattooed', 'Gamer Girl', 'Cosplayer', 'Spiritual Goddess', 'MILF', 'Single Mom', 'College Girl', 'Party Girl', 'Boss Babe', 'Country Girl', 'Bimbo', 'Soft Girlfriend Experience', 'High-Class Escort Fantasy', 'Seductress', 'Artist / Creative Muse', 'Other'],
      config: { required: true },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 40,
    },
    {
      id: 'fallback-parasocial',
      question_key: 'parasocial_comfort',
      response_key: 'parasocial_comfort',
      question_text: 'Comfortable sharing personal/dating stories to build parasocial bonds?',
      help_text: null,
      section: 'Persona',
      question_type: 'boolean',
      scoring_dimension: 'monetisation',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: { trueLabel: 'Yes', falseLabel: 'No' },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 50,
    },
    {
      id: 'fallback-fantasy',
      question_key: 'fantasy_keywords',
      response_key: 'fantasy_keywords',
      question_text: 'Describe your hottest fantasy in three keywords',
      help_text: null,
      section: 'Persona',
      question_type: 'short_text',
      scoring_dimension: 'brand_identity',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: { placeholder: 'E.g., power, submission, luxury' },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 60,
    },
    {
      id: 'fallback-nudity',
      question_key: 'content_comfort',
      response_key: 'nudity_level',
      question_text: 'Nudity comfort level',
      help_text: null,
      section: 'Boundaries',
      question_type: 'single_choice',
      scoring_dimension: 'boundaries',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [
        { value: 'sfw_only', label: 'SFW only' },
        { value: 'teasing_only', label: 'Teasing only' },
        { value: 'topless', label: 'Topless' },
        { value: 'full_nude', label: 'Full nude' },
        { value: 'fetish', label: 'Fetish-specific' },
      ],
      config: { required: true },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 70,
    },
    {
      id: 'fallback-niches',
      question_key: 'niche_interests',
      response_key: 'niche_interests',
      question_text: 'Natural niche interests',
      help_text: 'Select any that resonate',
      section: 'Boundaries',
      question_type: 'multi_choice',
      scoring_dimension: 'content_strategy',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: ['Armpits', 'Feet', 'Fitness/Muscle', 'Roleplay', 'Daddy dynamic', 'High-Fashion'],
      config: {},
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 80,
    },
    {
      id: 'fallback-audience',
      question_key: 'audience_target',
      response_key: 'audience_target',
      question_text: 'Define your audience',
      help_text: 'This shapes your entire monetisation strategy',
      section: 'Goals',
      question_type: 'single_choice',
      scoring_dimension: 'monetisation',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [
        { value: 'whales', label: 'Whales', description: 'High-spending executives seeking luxury & exclusivity. Low volume, high revenue per sub.' },
        { value: 'masses', label: 'The Masses', description: 'High-volume casual subscribers. Quantity over ticket size. Free trial + upsell model.' },
      ],
      config: { required: true, variant: 'audience_cards' },
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 90,
    },
    {
      id: 'fallback-aspirational-creators',
      question_key: 'aspirational_creators',
      response_key: 'aspirational_creators',
      question_text: 'Are there any OnlyFans creators that you aspire to?',
      help_text: 'Add their OnlyFans handles below.',
      section: 'Goals',
      question_type: 'long_text',
      scoring_dimension: 'agency_signal',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: {},
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 100,
    },
    {
      id: 'fallback-alternative-content-ideas',
      question_key: 'alternative_content_ideas',
      response_key: 'alternative_content_ideas',
      question_text: 'Have you had any ideas for a different approach to your content?',
      help_text: 'If so, describe it below.',
      section: 'Goals',
      question_type: 'long_text',
      scoring_dimension: 'agency_signal',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: [],
      config: {},
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 110,
    },
    {
      id: 'fallback-future-improvements',
      question_key: 'future_improvements',
      response_key: 'future_improvements',
      question_text: 'What would you most like to improve in the future?',
      help_text: 'Select as many as apply.',
      section: 'Goals',
      question_type: 'multi_choice',
      scoring_dimension: 'agency_signal',
      parent_question_key: null,
      show_when_value: null,
      show_when_operator: 'equals',
      options: ['Financial Resources (more income)', 'Lifestyle (better balance, fewer hours)', 'Personal Fulfilment (better alignment with goals and values)', 'Channel Expansion (additional platforms and revenue streams)', 'Content Direction (changes to content style or positioning)', 'Moderation & Compliance (classification, restrictions, platform concerns)', 'Skills Match (better use of strengths and abilities)', 'Long-Term Goals', 'Audience Growth', 'Subscriber Retention', 'Other'],
      config: {},
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 120,
    },
    {
      id: 'fallback-future-improvements-other',
      question_key: 'future_improvements_other',
      response_key: 'future_improvements_other',
      question_text: 'Please describe.',
      help_text: null,
      section: 'Goals',
      question_type: 'long_text',
      scoring_dimension: 'agency_signal',
      parent_question_key: 'future_improvements',
      show_when_value: 'Other',
      show_when_operator: 'includes',
      options: [],
      config: {},
      is_active: true,
      created_at: '',
      updated_at: '',
      template_id: 'legacy-fallback',
      is_included: true,
      sort_order: 130,
    },
  ],
};

function optionValue(option: AssessmentQuestionOption): string {
  return typeof option === 'string' ? option : option.value;
}

function optionLabel(option: AssessmentQuestionOption): string {
  return typeof option === 'string' ? option : option.label;
}

function optionDescription(option: AssessmentQuestionOption): string | undefined {
  return typeof option === 'string' ? undefined : option.description;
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

function conditionMatches(question: CreatorAssessmentQuestion, parent: CreatorAssessmentQuestion, data: AssessmentResponses): boolean {
  if (!question.parent_question_key || !question.show_when_value) return true;

  const parentValue = data[parent.response_key];
  const target = normalizedConditionValue(question.show_when_value);
  const targets = normalizedConditionTargets(question.show_when_value);
  const candidates = selectedLabels(parent, parentValue).map(normalizedConditionValue);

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

function isVisible(
  question: CreatorAssessmentQuestion,
  data: AssessmentResponses,
  questions: CreatorAssessmentQuestion[]
): boolean {
  if (!question.parent_question_key) return true;
  const parent = questions.find(item => item.question_key === question.parent_question_key);
  if (!parent) return false;
  return conditionMatches(question, parent, data);
}

function defaultValue(question: CreatorAssessmentQuestion): unknown {
  if (question.question_type === 'multi_choice' || question.question_type === 'scenario_ranking') return [];
  if (question.question_type === 'boolean') return false;
  if (question.question_type === 'scale') return Number(question.config.min ?? 1);
  return '';
}

function textValue(value: unknown): string {
  return String(value ?? '').trim();
}

function maxSelections(question: CreatorAssessmentQuestion): number | null {
  const value = question.config.maxSelections;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function displaySectionName(section: string): string {
  return LEGACY_SECTION_MAP[section] ?? section;
}

function normalizeRuntimeTemplate(template: CreatorAssessmentRuntimeTemplate): CreatorAssessmentRuntimeTemplate {
  return {
    ...template,
    questions: template.questions.map(question => {
      if (question.question_key !== 'strengths') return question;

      return {
        ...question,
        question_text: 'Briefly describe the three top reasons why you will be successful as a creator on OnlyFans.',
        help_text: 'Tell us the three strongest reasons you believe you can succeed. For example: confidence on camera, strong fan connection, consistency, unique look, storytelling, niche expertise.',
        question_type: 'long_text',
        options: [],
        config: { ...question.config, required: true, rows: 4 },
      };
    }),
  };
}

function refFromLocation(routerSearch: string): string {
  const routerRef = new URLSearchParams(routerSearch).get('ref');
  if (routerRef) return routerRef;

  const pageRef = new URLSearchParams(window.location.search).get('ref');
  if (pageRef) return pageRef;

  const [, hashSearch = ''] = window.location.hash.split('?');
  return new URLSearchParams(hashSearch).get('ref') ?? '';
}

function emailFromLocation(routerSearch: string): string {
  const routerEmail = new URLSearchParams(routerSearch).get('email');
  if (routerEmail) return routerEmail;

  const pageEmail = new URLSearchParams(window.location.search).get('email');
  if (pageEmail) return pageEmail;

  const [, hashSearch = ''] = window.location.hash.split('?');
  return new URLSearchParams(hashSearch).get('email') ?? '';
}

function normalizeEmailInput(value: string): string {
  return value.trim().toLowerCase();
}

function inviteIsExpired(invite: CreatorAssessmentInviteLink): boolean {
  return Boolean(invite.expires_at && new Date(invite.expires_at).getTime() < Date.now());
}

function inviteUnavailableMessage(invite: CreatorAssessmentInviteLink | null): string {
  if (!invite) return INVALID_INVITE_MESSAGE;
  if (!invite.is_active || invite.status === 'Revoked') return INACTIVE_INVITE_MESSAGE;
  if (inviteIsExpired(invite) || invite.status === 'Expired') return EXPIRED_INVITE_MESSAGE;
  return '';
}

function AssessmentNotFound() {
  return (
    <div className="fyv-public-shell min-h-[100dvh] w-full px-4 py-10">
      <div className="mx-auto flex min-h-[70dvh] max-w-lg flex-col items-center justify-center text-center">
        <h1 className="font-display text-3xl font-bold text-charcoal">Assessment not found</h1>
        <p className="mt-3 text-sm leading-6 text-charcoal-2">
          This assessment link may have changed or is no longer active. Please check the URL or request a fresh link.
        </p>
      </div>
    </div>
  );
}

function AssessmentAccessMessage({ message }: { message: string }) {
  return (
    <div className="fyv-public-shell min-h-[100dvh] w-full px-4 py-10">
      <div className="mx-auto flex min-h-[70dvh] max-w-lg flex-col items-center justify-center text-center">
        <div className="rounded-lg border border-white/10 bg-surface p-6 shadow-sm">
          <h1 className="font-display text-2xl font-bold text-charcoal">Assessment unavailable</h1>
          <p className="mt-3 text-sm leading-6 text-charcoal-2">{message}</p>
        </div>
      </div>
    </div>
  );
}

function PublicBrandHeader({ eyebrow }: { eyebrow?: string }) {
  return (
    <div className="text-center">
      <img
        src={brandLogo}
        alt="Find My Vertical"
        className="fyv-logo-mark mx-auto h-36 w-80 max-w-full object-contain"
      />
      {eyebrow && <p className="mt-5 text-xs font-semibold uppercase tracking-[0.18em] text-accent">{eyebrow}</p>}
      <h1 className="mt-3 font-display text-3xl font-bold text-charcoal">Find My Vertical</h1>
      <p className="mt-1 text-sm font-semibold text-charcoal-2">Find the Creator in You</p>
    </div>
  );
}

export function AssessmentWizard({ templateSlug }: { templateSlug?: string }) {
  const params = useParams<{ templateSlug?: string }>();
  const location = useLocation();
  const resolvedTemplateSlug = templateSlug ?? params.templateSlug;
  const inviteRef = refFromLocation(location.search);
  const inviteEmailParam = emailFromLocation(location.search);
  const progressKey = `fyv:assessment-progress:${inviteRef || resolvedTemplateSlug || 'default'}`;
  const restoredProgress = useMemo(() => {
    try { return JSON.parse(sessionStorage.getItem(progressKey) ?? 'null') as { step?: number; data?: AssessmentResponses } | null; }
    catch { return null; }
  }, [progressKey]);
  const [step, setStep] = useState(restoredProgress?.step ?? 0);
  const [data, setData] = useState<AssessmentResponses>({ ...INITIAL, ...(restoredProgress?.data ?? {}) });
  const [template, setTemplate] = useState<CreatorAssessmentRuntimeTemplate | null>(null);
  const [inviteLink, setInviteLink] = useState<CreatorAssessmentInviteLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [inviteAccessError, setInviteAccessError] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedReportSlug, setSubmittedReportSlug] = useState('');
  const [redirectCountdown, setRedirectCountdown] = useState(3);
  const [error, setError] = useState('');
  const detailsPrefillKeyRef = useRef<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    sessionStorage.setItem(progressKey, JSON.stringify({ step, data }));
  }, [progressKey, step, data]);

  useEffect(() => {
    let mounted = true;

    setLoading(true);
    setNotFound(false);
    setInviteAccessError('');
    setInviteLink(null);
    setVerifiedEmail('');
    setVerificationEmail(normalizeEmailInput(inviteEmailParam));
    setVerificationError('');
    setVerificationStatus('');

    const load = async () => {
      if (INVITE_ONLY_MODE && !inviteRef) {
        setInviteAccessError(INVALID_INVITE_MESSAGE);
        return;
      }

      const runtimeTemplate = resolvedTemplateSlug
        ? await getAssessmentTemplateBySlug(resolvedTemplateSlug)
        : await getDefaultAssessmentTemplate();

        if (!mounted) return;
        if (!runtimeTemplate && resolvedTemplateSlug) {
          setTemplate(null);
          setNotFound(true);
          return;
        }

        const nextTemplate = normalizeRuntimeTemplate(runtimeTemplate ?? FALLBACK_TEMPLATE);
        setTemplate(nextTemplate);

        if (!inviteRef) {
          setInviteLink(null);
          return;
        }

        try {
          const invite = await getAssessmentInviteLink(inviteRef);
          if (!mounted) return;
          const unavailableMessage = inviteUnavailableMessage(invite);
          if (unavailableMessage) {
            setInviteLink(null);
            setInviteAccessError(unavailableMessage);
          } else if (invite?.template_id === nextTemplate.id) {
            setInviteLink(invite);
            void setAssessmentInviteStatus(invite.invite_code, 'Opened').catch(() => undefined);
          } else {
            setInviteLink(null);
            setInviteAccessError(INVALID_INVITE_MESSAGE);
          }
        } catch {
          if (mounted) {
            setInviteLink(null);
            setInviteAccessError(INVALID_INVITE_MESSAGE);
          }
        }

        const detailsPrefillKey = `${resolvedTemplateSlug ?? ''}|${inviteRef}|${inviteEmailParam}`;
        const shouldPrefillEmail = Boolean(inviteEmailParam && detailsPrefillKeyRef.current !== detailsPrefillKey);
        if (shouldPrefillEmail) detailsPrefillKeyRef.current = detailsPrefillKey;

        setData(current => {
          const next: AssessmentResponses = {
            ...current,
            ...(shouldPrefillEmail ? { email: normalizeEmailInput(inviteEmailParam) } : {}),
          };
          for (const question of nextTemplate.questions) {
            if (next[question.response_key] === undefined) {
              next[question.response_key] = defaultValue(question);
            }
            const notesKey = question.config.notesKey as string | undefined;
            if (notesKey && next[notesKey] === undefined) next[notesKey] = '';
          }
          return next;
        });
    };

    load()
      .catch(() => {
        if (!mounted) return;
        if (resolvedTemplateSlug) {
          setTemplate(null);
          setNotFound(true);
          return;
        }
        setTemplate(FALLBACK_TEMPLATE);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [resolvedTemplateSlug, inviteRef, inviteEmailParam]);

  useEffect(() => {
    if (!submittedReportSlug) return;

    setRedirectCountdown(3);
    const reportUrl = `${window.location.origin}/#/report/${submittedReportSlug}`;
    const countdownTimer = window.setInterval(() => {
      setRedirectCountdown(current => Math.max(current - 1, 0));
    }, 1000);
    const redirectTimer = window.setTimeout(() => {
      window.location.replace(reportUrl);
    }, 3000);

    return () => {
      window.clearInterval(countdownTimer);
      window.clearTimeout(redirectTimer);
    };
  }, [submittedReportSlug]);

  const goToSubmittedReport = () => {
    if (!submittedReportSlug) return;
    window.location.assign(`${window.location.origin}/#/report/${submittedReportSlug}`);
  };

  const verifyInviteEmail = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setVerificationStatus('Checking invite...');
    if (!inviteLink) {
      setVerificationError(INVALID_INVITE_MESSAGE);
      setVerificationStatus('');
      return;
    }

    const enteredEmail = normalizeEmailInput(verificationEmail);
    if (!enteredEmail) {
      setVerificationError('Enter your email address to continue.');
      setVerificationStatus('');
      return;
    }

    void verifyPublicInviteEmail(inviteLink.invite_code, enteredEmail)
      .then(() => {
        setVerificationError('');
        setVerificationStatus('Invite verified. Loading assessment...');
        setVerifiedEmail(enteredEmail);
        setData(current => ({ ...current, email: enteredEmail }));
        void setAssessmentInviteStatus(inviteLink.invite_code, 'Email Verified').catch(() => undefined);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : '';
        setVerificationError(message.includes('match') ? EMAIL_MISMATCH_MESSAGE : (message || INVALID_INVITE_MESSAGE));
        setVerificationStatus('');
      });
  };

  const sections = useMemo(() => {
    const includedItems = (template?.items ?? []).filter(item => item.is_included);
    if (includedItems.length > 0) {
      const itemSections: { id: string; section: string; description?: string | null; questions: CreatorAssessmentQuestion[] }[] = [];
      let currentSection: { id: string; section: string; description?: string | null; questions: CreatorAssessmentQuestion[] } | null = null;

      for (const item of includedItems.sort((a, b) => a.sort_order - b.sort_order)) {
        if (item.item_type === 'section_heading') {
          currentSection = {
            id: item.id,
            section: item.title?.trim() || 'Unsectioned Questions',
            description: item.description,
            questions: [],
          };
          itemSections.push(currentSection);
          continue;
        }

        if (item.item_type !== 'question' || !item.question?.is_active) continue;
        const question = {
          ...item.question,
          template_id: item.template_id,
          is_included: item.is_included,
          sort_order: item.sort_order,
        };

        if (!currentSection) {
          currentSection = {
            id: `section-${item.template_id}-unsectioned`,
            section: 'Unsectioned Questions',
            description: null,
            questions: [],
          };
          itemSections.push(currentSection);
        }

        currentSection.questions.push(question);
      }

      return itemSections.filter(section => section.questions.length > 0);
    }

    const includedQuestions = (template?.questions ?? []).filter(q => q.is_included && q.is_active);
    const grouped = new Map<string, CreatorAssessmentQuestion[]>();

    for (const question of includedQuestions) {
      const section = displaySectionName(question.section?.trim() || 'Other');
      grouped.set(section, [...(grouped.get(section) ?? []), { ...question, section }]);
    }

    return Array.from(grouped.entries())
      .sort(([a], [b]) => {
        const ai = SECTION_ORDER.indexOf(a);
        const bi = SECTION_ORDER.indexOf(b);
        return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
      })
      .map(([section, questions]) => ({
        id: `section-${section}`,
        section,
        description: SECTION_DESCRIPTIONS[section] ?? null,
        questions: questions.sort((a, b) => a.sort_order - b.sort_order),
      }));
  }, [template]);

  const templateQuestions = useMemo(
    () => sections.flatMap(section => section.questions),
    [sections]
  );
  const steps = ['Details', ...templateQuestions.map(question => question.question_text), 'Submit'];
  const isDetailsStep = step === 0;
  const activeQuestion = templateQuestions[step - 1] ?? null;
  const activeSection = activeQuestion
    ? sections.find(section => section.questions.some(question => question.id === activeQuestion.id)) ?? null
    : null;
  const isSubmitStep = step === steps.length - 1;

  const update = (key: string, value: unknown) => {
    setData(d => ({ ...d, [key]: value }));
  };

  const toggleArray = (question: CreatorAssessmentQuestion, value: string) => {
    setData(d => {
      const current = readMultiChoiceAnswer(d[question.response_key]);
      const existing = question.question_type === 'multi_choice'
        ? current.selectedOptionIds
        : Array.isArray(d[question.response_key]) ? d[question.response_key] as string[] : [];
      const limit = maxSelections(question);
      if (!existing.includes(value) && limit !== null && existing.length >= limit) return d;

      if (question.question_type !== 'multi_choice') {
        return { ...d, [question.response_key]: existing.includes(value) ? existing.filter(x => x !== value) : [...existing, value] };
      }

      return {
        ...d,
        [question.response_key]: {
          selectedOptionIds: existing.includes(value) ? existing.filter(x => x !== value) : [...existing, value],
          optionText: existing.includes(value)
            ? Object.fromEntries(Object.entries(current.optionText).filter(([key]) => key !== value))
            : current.optionText,
        },
      };
    });
  };

  const updateOptionText = (question: CreatorAssessmentQuestion, optionId: string, text: string) => {
    setData(current => {
      const answer = readMultiChoiceAnswer(current[question.response_key]);
      return { ...current, [question.response_key]: { ...answer, optionText: { ...answer.optionText, [optionId]: text } } };
    });
  };

  const branchRuleForQuestion = (question: CreatorAssessmentQuestion) => {
    const selectedValue = data[question.response_key];
    const selectedValues = question.question_type === 'multi_choice'
      ? readMultiChoiceAnswer(selectedValue).selectedOptionIds
      : Array.isArray(selectedValue) ? selectedValue.map(String) : [String(selectedValue ?? '')];
    const optionOrder = activeOptions(question).map(option => optionValue(option));

    for (const option of optionOrder) {
      if (!selectedValues.includes(option)) continue;
      const rule = (template?.branch_rules ?? []).find(item => (
        item.source_question_id === question.id
        && item.option_value === option
        && item.action !== 'continue'
      ));
      if (rule) return rule;
    }

    return null;
  };

  const stepForQuestionId = (questionId: string | null | undefined): number | null => {
    if (!questionId) return null;
    const index = templateQuestions.findIndex(question => question.id === questionId && isVisible(question, data, templateQuestions));
    return index >= 0 ? index + 1 : null;
  };

  const stepForSectionId = (sectionId: string | null | undefined): number | null => {
    if (!sectionId) return null;
    const section = sections.find(item => item.id === sectionId);
    const firstVisibleQuestion = section?.questions.find(question => isVisible(question, data, templateQuestions));
    return stepForQuestionId(firstVisibleQuestion?.id);
  };

  const continueFromCurrentStep = () => {
    if (isDetailsStep) {
      void setAssessmentInviteStatus(inviteLink?.invite_code, 'Started').catch(() => undefined);
      setStep(1);
      return;
    }

    if (!activeQuestion) {
      setStep(current => Math.min(current + 1, steps.length - 1));
      return;
    }

    const rule = branchRuleForQuestion(activeQuestion);
    if (rule?.action === 'end') {
      setStep(steps.length - 1);
      return;
    }

    const targetStep = rule?.action === 'jump_question'
      ? stepForQuestionId(rule.target_question_id)
      : rule?.action === 'jump_section'
        ? stepForSectionId(rule.target_section_item_id)
        : null;

    setStep(targetStep ?? Math.min(step + 1, steps.length - 1));
  };

  const canNext = (): boolean => {
    if (isDetailsStep) {
      return Boolean(
        textValue(data.first_name)
        && textValue(data.last_name)
        && textValue(data.onlyfans_handle)
        && textValue(data.city)
        && textValue(data.country)
        && textValue(data.email)
      );
    }

    if (isSubmitStep) {
      return canNextDetails();
    }

    if (!activeQuestion || !isVisible(activeQuestion, data, templateQuestions)) return true;
    if (!activeQuestion.config.required) return true;
    const value = data[activeQuestion.response_key];
    if (activeQuestion.question_type === 'multi_choice') return multiChoiceAnswerIsValid(value, activeQuestion.options, true);
    if (Array.isArray(value)) return value.length > 0;
    return value !== '' && value !== null && value !== undefined;
  };

  const canNextDetails = (): boolean => Boolean(
    textValue(data.first_name)
    && textValue(data.last_name)
    && textValue(data.onlyfans_handle)
    && textValue(data.city)
    && textValue(data.country)
    && textValue(data.email)
  );

  useEffect(() => {
    if (isDetailsStep || isSubmitStep || !activeQuestion) return;
    if (isVisible(activeQuestion, data, templateQuestions)) return;
    setStep(current => Math.min(current + 1, steps.length - 1));
  }, [activeQuestion, data, isDetailsStep, isSubmitStep, steps.length, templateQuestions]);

  const handleSubmit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const visibleQuestions = templateQuestions.filter(question => isVisible(question, data, templateQuestions));
      const visibleResponseKeys = new Set(visibleQuestions.map(question => question.response_key));
      const firstName = textValue(data.first_name);
      const lastName = textValue(data.last_name);
      const sanitizedData: AssessmentResponses = {
        ...data,
        first_name: firstName,
        last_name: lastName,
        full_name: [firstName, lastName].filter(Boolean).join(' '),
        onlyfans_handle: textValue(data.onlyfans_handle),
        model_name: textValue(data.model_name),
        city: textValue(data.city),
        country: textValue(data.country),
        email: normalizeEmailInput(textValue(data.email)),
        consent: !data.mailing_list_opt_out,
      };
      if (!sanitizedData.audience_target) sanitizedData.audience_target = 'masses';

      for (const question of templateQuestions) {
        if (!question.parent_question_key || visibleResponseKeys.has(question.response_key)) continue;
        delete sanitizedData[question.response_key];
        const notesKey = question.config.notesKey as string | undefined;
        if (notesKey) delete sanitizedData[notesKey];
      }

      const visibleTemplate = template
        ? {
            ...template,
            questions: template.questions
              .filter(question => !question.is_included || visibleResponseKeys.has(question.response_key))
              .map(question => ({ ...question, options: activeOptions(question) })),
          }
        : template;
      const result = await submitAssessment(sanitizedData, visibleTemplate, inviteLink, {
        reportTier: inviteLink?.report_tier ?? 'free',
      });
      void setAssessmentInviteStatus(inviteLink?.invite_code, 'Completed').catch(() => undefined);
      setSubmittedReportSlug(result.report.report_slug);
      sessionStorage.removeItem(progressKey);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  const renderDetailsStep = () => (
    <div className="mx-auto max-w-2xl space-y-6 animate-in">
      <div className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Find My Vertical - Find the Creator in You</h2>
        <p className="text-sm leading-6 text-charcoal-2">
          Find My Vertical is designed to identify your strongest creator positioning, content opportunities, monetisation potential, and long-term growth paths.
        </p>
        <p className="text-sm leading-6 text-charcoal-2">
          Your responses generate your Personal Report and inform your guided self-service Personal Vertical Plan.
        </p>
        <p className="text-sm leading-6 text-charcoal-2">
          Your information is treated confidentially and used only for assessment, account access and self-service planning.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <input
          type="text"
          name="given-name"
          autoComplete="given-name"
          value={String(data.first_name ?? '')}
          onChange={e => update('first_name', e.target.value)}
          placeholder="First Name"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="text"
          name="family-name"
          autoComplete="family-name"
          value={String(data.last_name ?? '')}
          onChange={e => update('last_name', e.target.value)}
          placeholder="Last Name"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="text"
          name="onlyfans-handle"
          autoComplete="off"
          spellCheck={false}
          value={String(data.onlyfans_handle ?? '')}
          onChange={e => update('onlyfans_handle', e.target.value)}
          placeholder="OnlyFans handle"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="text"
          name="model-name"
          autoComplete="off"
          value={String(data.model_name ?? '')}
          onChange={e => update('model_name', e.target.value)}
          placeholder="Model name / stage name (optional)"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="text"
          name="address-level2"
          autoComplete="address-level2"
          value={String(data.city ?? '')}
          onChange={e => update('city', e.target.value)}
          placeholder="City"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="text"
          name="country-name"
          autoComplete="country-name"
          value={String(data.country ?? '')}
          onChange={e => update('country', e.target.value)}
          placeholder="Country"
          className={DETAIL_FIELD_CLASS}
        />
        <input
          type="email"
          name="email"
          autoComplete="email"
          spellCheck={false}
          value={String(data.email ?? '')}
          onChange={e => update('email', e.target.value)}
          placeholder="Email"
          className={`${DETAIL_FIELD_CLASS} sm:col-span-2`}
        />
      </div>

      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          checked={data.mailing_list_opt_out}
          onChange={e => update('mailing_list_opt_out', e.target.checked)}
          className="mt-1 accent-accent"
        />
        <span className="text-sm text-charcoal-2">Opt out of mailing list updates</span>
      </label>
    </div>
  );

  const renderEmailVerification = () => (
    <div data-build={BUILD_MARKER} className="min-h-[100dvh] w-full px-4 py-10 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-lg items-center">
        <div className="w-full rounded-lg border border-white/10 bg-surface p-6 shadow-sm sm:p-8">
          <PublicBrandHeader eyebrow="Invite verification" />
          <p className="mt-3 text-sm leading-6 text-charcoal-2">
            Enter the email address this invite was sent to before starting your assessment.
          </p>
          <form onSubmit={verifyInviteEmail} className="mt-6 space-y-4">
            <input
              type="email"
              name="invite-email"
              autoComplete="email"
              spellCheck={false}
              value={verificationEmail}
              onFocus={() => setVerificationStatus('Email field focused')}
              onChange={event => {
                setVerificationEmail(event.target.value);
                setVerificationError('');
                setVerificationStatus('Typing detected');
              }}
              placeholder="you@example.com"
              required
              className="w-full rounded-lg border border-white/10 bg-surface px-4 py-3 text-charcoal placeholder:text-charcoal-2 caret-accent shadow-sm focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
            />
            {verificationStatus && (
          <div className="rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn" role="status">
                {verificationStatus}
              </div>
            )}
            {verificationError && (
              <div className="rounded-lg border border-pink/30 bg-pink/10 px-4 py-3 text-sm text-pink">
                {verificationError}
              </div>
            )}
            <button
              type="submit"
              className="w-full rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-2"
            >
              Continue to assessment
            </button>
          </form>
          <p className="mt-4 text-center text-[10px] text-charcoal-2">Build {BUILD_MARKER}</p>
        </div>
      </div>
    </div>
  );

  const renderQuestion = (question: CreatorAssessmentQuestion) => {
    if (!isVisible(question, data, templateQuestions)) return null;

    const value = data[question.response_key];
    return (
      <div key={question.id}>
        <label className="mb-3 block max-w-3xl text-lg font-semibold leading-snug text-charcoal sm:text-xl">
          {question.question_text}
        </label>
        {question.help_text && <p className="mb-4 max-w-2xl text-sm leading-6 text-charcoal-2">{question.help_text}</p>}

        {(question.question_type === 'multi_choice' || question.question_type === 'scenario_ranking') && (
          <div className={question.section === 'Current Approach' || question.section === 'Options for the Future' ? 'grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-2' : 'flex max-w-lg flex-wrap gap-2'}>
            {activeOptions(question).map(option => {
              const optionKey = optionValue(option);
              const multiAnswer = readMultiChoiceAnswer(value);
              const selectedValues = question.question_type === 'multi_choice' ? multiAnswer.selectedOptionIds : Array.isArray(value) ? value : [];
              const selected = selectedValues.includes(optionKey);
              const rank = question.question_type === 'scenario_ranking' && Array.isArray(value)
                ? value.indexOf(optionKey) + 1
                : 0;
              const limit = maxSelections(question);
              const atLimit = !selected && limit !== null && selectedValues.length >= limit;
              return (
                <div key={optionKey} className="min-w-0">
                  <button
                    type="button"
                    disabled={atLimit}
                    onClick={() => toggleArray(question, optionKey)}
                    aria-pressed={selected}
                    className={`${question.section === 'Current Approach' || question.section === 'Options for the Future' ? 'w-full rounded-xl px-4 py-3' : 'max-w-full rounded-full px-4 py-2'} ${OPTION_BASE_CLASS} text-sm font-semibold ${selected ? OPTION_SELECTED_CLASS : atLimit ? OPTION_DISABLED_CLASS : OPTION_IDLE_CLASS}`}
                  >
                    {rank > 0 ? `${rank}. ${optionLabel(option)}` : optionLabel(option)}
                  </button>
                  {question.question_type === 'multi_choice' && selected && optionRequiresText(option) && (
                    <label className="mt-2 grid gap-1 text-sm text-charcoal">
                      <span>{typeof option === 'string' ? 'Please specify' : option.textPrompt || 'Please specify'}</span>
                      <input value={multiAnswer.optionText[optionKey] ?? ''} onChange={event => updateOptionText(question, optionKey, event.target.value)} required className="field-control" />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {question.question_type === 'single_choice' && question.config.variant === 'audience_cards' && (
          <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
            {activeOptions(question).map(option => {
              const optionKey = optionValue(option);
              return (
                <button
                  key={optionKey}
                  onClick={() => update(question.response_key, optionKey)}
                  className={`rounded-xl p-5 ${OPTION_BASE_CLASS} ${
                    value === optionKey
                      ? OPTION_SELECTED_CLASS
                      : OPTION_IDLE_CLASS
                  }`}
                >
                  <div className="text-lg font-semibold text-charcoal">{optionLabel(option)}</div>
                  {optionDescription(option) && (
                    <p className="mt-2 text-sm leading-6 text-charcoal-2">{optionDescription(option)}</p>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {question.question_type === 'single_choice' && question.config.variant !== 'audience_cards' && (
          <div className="grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-2">
            {activeOptions(question).map(option => {
              const optionKey = optionValue(option);
              return (
                <button
                  key={optionKey}
                  onClick={() => update(question.response_key, optionKey)}
                  className={`rounded-xl px-4 py-3 ${OPTION_BASE_CLASS} text-sm font-semibold ${
                    value === optionKey
                      ? question.section === 'Current Approach'
                        ? 'border-pink bg-pink/20 text-white'
                        : OPTION_SELECTED_CLASS
                      : OPTION_IDLE_CLASS
                  }`}
                >
                  {optionLabel(option)}
                </button>
              );
            })}
          </div>
        )}

        {question.question_type === 'boolean' && (
          <div className="flex max-w-sm gap-2">
            {[
              { label: String(question.config.trueLabel ?? 'Yes'), value: true },
              { label: String(question.config.falseLabel ?? 'No'), value: false },
            ].map(option => (
              <button
                key={option.label}
                onClick={() => update(question.response_key, option.value)}
                className={`rounded-full px-6 py-2 ${OPTION_BASE_CLASS} text-sm font-semibold ${
                  value === option.value
                    ? 'border-pink bg-pink/20 text-white'
                    : OPTION_IDLE_CLASS
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        {question.question_type === 'scale' && (
          <div className="flex w-full max-w-2xl min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-surface/80 px-4 py-4 shadow-lg shadow-black/10">
            <span className="text-sm font-semibold text-charcoal-2">{String(question.config.min ?? 1)}</span>
            <input
              type="range"
              min={Number(question.config.min ?? 1)}
              max={Number(question.config.max ?? 10)}
              value={Number(value ?? question.config.min ?? 1)}
              onChange={e => update(question.response_key, parseInt(e.target.value))}
              className="min-w-0 flex-1 accent-accent"
            />
            <span className="text-sm font-semibold text-charcoal-2">{String(question.config.max ?? 10)}</span>
            <span className="font-display text-xl text-accent ml-2 w-6 text-center">{String(value)}</span>
          </div>
        )}

        {question.question_type === 'short_text' && (
          <input
            type="text"
            value={String(value ?? '')}
            onChange={e => update(question.response_key, e.target.value)}
            placeholder={String(question.config.placeholder ?? '')}
            className={QUESTION_TEXT_FIELD_CLASS}
          />
        )}

        {(question.question_type === 'long_text' || question.question_type === 'textarea') && (
          <textarea
            value={String(value ?? '')}
            onChange={e => update(question.response_key, e.target.value)}
            placeholder={String(question.config.placeholder ?? '')}
            rows={Number(question.config.rows ?? 3)}
            className={`${QUESTION_TEXT_FIELD_CLASS} resize-none`}
          />
        )}

        {Boolean(question.config.notesKey) && (
          <div className="mt-3">
            <label className="mb-2 block text-sm font-semibold text-charcoal">
              {String(question.config.notesLabel ?? 'Notes')}
            </label>
            <textarea
              value={String(data[String(question.config.notesKey)] ?? '')}
              onChange={e => update(String(question.config.notesKey), e.target.value)}
              rows={3}
              className={`${QUESTION_TEXT_FIELD_CLASS} resize-none`}
            />
          </div>
        )}
      </div>
    );
  };

  const renderSubmissionSuccess = () => (
    <div className="min-h-[100dvh] w-full px-4 py-10 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-3xl items-center">
        <div className="w-full rounded-2xl border border-white/10 bg-surface p-6 shadow-2xl shadow-black/25 sm:p-10">
          <div className="space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Assessment saved</p>
              <h1 className="font-display text-3xl font-bold text-charcoal sm:text-4xl">Assessment Complete</h1>
              <div className="space-y-3 text-sm leading-6 text-charcoal sm:text-base">
                <p>Thanks for completing your Find My Vertical assessment.</p>
                <p>We've analysed your responses and generated your personalised creator profile.</p>
              </div>
            </div>

            <div className="rounded-xl border border-accent/40 bg-accent/10 p-5">
              <h2 className="font-display text-lg font-semibold text-charcoal">What happens next?</h2>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-charcoal">
                <li className="flex gap-3"><span className="font-bold text-accent">OK</span><span>Your assessment has been saved.</span></li>
                <li className="flex gap-3"><span className="font-bold text-accent">OK</span><span>Your Creator DNA, Brand Clarity, Monetisation, and Consistency scores have been calculated.</span></li>
                <li className="flex gap-3"><span className="font-bold text-accent">OK</span><span>Your personalised report is ready to view.</span></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-charcoal">In your report you'll discover:</h2>
              <ul className="grid gap-2 text-sm leading-6 text-charcoal sm:grid-cols-2">
                <li>Your strongest creator opportunities</li>
                <li>The audience you're best suited to attract</li>
                <li>Recommended content angles and positioning</li>
                <li>Monetisation opportunities you may be overlooking</li>
                <li className="sm:col-span-2">Practical next steps to grow your creator business</li>
              </ul>
            </div>

            <div className="flex flex-col gap-3 border-t border-white/15 pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-charcoal-2">
                Preparing your report... Redirecting in {redirectCountdown} {redirectCountdown === 1 ? 'second' : 'seconds'}.
              </p>
              <button
                type="button"
                onClick={goToSubmittedReport}
                className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-2"
              >
                View My Report -&gt;
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="fyv-public-shell min-h-screen flex items-center justify-center p-4">
        <p className="text-charcoal-2 text-sm">Loading Assessment...</p>
      </div>
    );
  }

  if (inviteAccessError) return <AssessmentAccessMessage message={inviteAccessError} />;

  if (notFound) return <AssessmentNotFound />;

  if (INVITE_ONLY_MODE && inviteLink && !verifiedEmail) return renderEmailVerification();

  if (submittedReportSlug) return renderSubmissionSuccess();

  return (
    <div data-build={BUILD_MARKER} className="fyv-public-shell min-h-[100dvh] w-full overflow-x-hidden px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <div className="text-center mb-6 sm:mb-10">
          <PublicBrandHeader />
          {inviteLink && (
            <p className="mt-2 text-xs text-accent">Invite: {inviteLink.creator_name}</p>
          )}
        </div>

        <div className="mx-auto mb-6 flex max-w-xl gap-2 overflow-x-auto pb-1 sm:mb-10">
          {steps.map((label, i) => (
            <div key={`${label}-${i}`} className="min-w-20 flex-1">
              <div className={`h-1 rounded-full transition-colors ${i <= step ? 'bg-accent' : 'bg-surface-3'}`} />
              <span className={`text-xs mt-1 block ${i <= step ? 'text-accent' : 'text-charcoal-2'}`}>
                {i === 0 || i === steps.length - 1 ? label : `Q${i}`}
              </span>
            </div>
          ))}
        </div>

        {error && (
          <div className="bg-pink/10 border border-pink/30 text-pink rounded-lg px-4 py-3 mb-6 text-sm">
            {error}
          </div>
        )}

        {isDetailsStep && renderDetailsStep()}

        {!isDetailsStep && !isSubmitStep && activeQuestion && activeSection && (
          <div className="mx-auto max-w-2xl space-y-6 animate-in">
            <div>
              <h2 className="font-display text-xl font-semibold">{activeSection.section}</h2>
              {activeSection.description && (
                <p className="mt-2 text-base leading-7 text-charcoal-2">{activeSection.description}</p>
              )}
            </div>
            {renderQuestion(activeQuestion)}
          </div>
        )}

        {isSubmitStep && (
          <div className="mx-auto max-w-lg space-y-6 animate-in">
            <h2 className="font-display text-xl font-semibold">Ready to generate your report?</h2>
            <p className="text-sm leading-6 text-charcoal-2">
              We will create your creator profile and assessment report from the details and answers you provided.
            </p>
          </div>
        )}

        <div className="mx-auto mt-10 flex max-w-lg gap-3">
          {step > 0 && (
            <button
              onClick={() => setStep(s => s - 1)}
              className="px-6 py-2.5 rounded-lg border border-white/10 text-charcoal-2 hover:text-charcoal hover:border-white/20 transition-colors text-sm font-medium"
            >
              Back
            </button>
          )}
          {!isSubmitStep ? (
            <button
              onClick={continueFromCurrentStep}
              disabled={!canNext()}
              className="ml-auto px-6 py-2.5 rounded-lg bg-accent hover:bg-accent-2 text-white font-semibold text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Continue
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!canNext() || submitting}
              className="ml-auto px-6 py-2.5 rounded-lg bg-accent hover:bg-accent-2 text-white font-semibold text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? 'Generating Report...' : 'Get My Vertical Report'}
            </button>
          )}
        </div>
        <p className="text-xs text-charcoal-2 text-center mt-4">
          Step {step + 1} of {steps.length}
        </p>
      </div>
    </div>
  );
}





