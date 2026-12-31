import type {
  AssessmentResponses,
  CreatorAssessmentQuestion,
  CreatorAssessmentRuntimeTemplate,
  ReportData,
  ReportTier,
} from '../types/creator.ts';
import { scoreAssessment, generateReportSlug } from './scoring.ts';
import { createCreatorIntelligenceResult } from './creator-intelligence.ts';
import { normalizeAssessmentEvidence, ANSWER_INTERPRETATION_VERSION } from './assessment-evidence.ts';
import { deriveReportEvidence } from './report-evidence-template.ts';
import { buildCreatorReportGenerationContext } from './report-generation.ts';

export interface PublicSubmitInvite {
  id: string;
  invite_code: string;
  creator_name: string | null;
  creator_profile_id?: string | null;
  status?: string | null;
}

export interface ComputedPublicAssessment {
  scoringResponses: AssessmentResponses;
  respondent: Record<string, unknown>;
  assessmentSnapshot: Record<string, unknown> | null;
  scores: {
    creator_dna: number;
    brand_clarity: number;
    monetisation: number;
    consistency: number;
    agency_opportunity: number;
  };
  profile: Record<string, unknown>;
  dna: Record<string, unknown>;
  reportSlug: string;
  reportJson: ReportData;
  reportTier: ReportTier;
  completionPayload: Record<string, unknown>;
}

function text(value: unknown): string | null {
  const result = String(value ?? '').trim();
  return result || null;
}

function emailOf(value: unknown): string | null {
  return text(value)?.toLowerCase() ?? null;
}

function handleOf(value: unknown): string | null {
  const result = text(value);
  return result ? result.replace(/^@+/, '').trim().toLowerCase() : null;
}

export function computePublicAssessment(input: {
  responses: AssessmentResponses;
  template: CreatorAssessmentRuntimeTemplate;
  invite: PublicSubmitInvite;
  reportTier?: ReportTier;
}): ComputedPublicAssessment {
  const responses = input.responses;
  if (responses.audience_target === null) responses.audience_target = 'masses';
  const scoringResponses = normalizeAssessmentEvidence(responses);
  const baselineResult = scoreAssessment(scoringResponses);
  const includedQuestions = (input.template.questions ?? []).filter(question => question.is_included);
  const placeholderProfileId = '00000000-0000-4000-8000-000000000001';
  const placeholderAssessmentId = '00000000-0000-4000-8000-000000000002';
  const intelligence = createCreatorIntelligenceResult({
    creatorProfileId: placeholderProfileId,
    assessmentId: placeholderAssessmentId,
    responses: scoringResponses,
    questions: includedQuestions,
    reportTier: input.reportTier ?? 'free',
  });
  const dna = intelligence.creator_dna;
  const reportData: ReportData = intelligence.report;
  const completedAt = new Date().toISOString();
  const consentToContact = !responses.mailing_list_opt_out && responses.consent;
  const profilePreview = {
    id: placeholderProfileId,
    full_name: responses.full_name,
    email: emailOf(responses.email),
    country: text(responses.country),
    status: 'Completed' as const,
    consent_to_contact: consentToContact,
    agency_opportunity_score: baselineResult.scores.agency_opportunity,
  };
  const assessmentPreview = {
    id: placeholderAssessmentId,
    created_at: completedAt,
    template_id: input.template.id,
    template_slug: input.template.slug,
    invite_code: input.invite.invite_code,
    invite_link_id: input.invite.id,
    creator_name: input.invite.creator_name,
    answers: responses,
    responses: scoringResponses,
    agency_opportunity_score: baselineResult.scores.agency_opportunity,
  };
  const identityComplete = Boolean(responses.full_name && responses.email && responses.country);
  const conflict = Boolean(
    reportData.creator_dna_profile?.authenticity_band === 'Potential Conflict'
    || (reportData.internal_agency_scores.brand_risk ?? 0) >= 70
  );
  const agencyScore = reportData.scores.agency_opportunity ?? baselineResult.scores.agency_opportunity;
  const recommendedNextAction = !consentToContact || !identityComplete || conflict
    ? 'manual_review'
    : agencyScore >= 80
      ? (reportData.agency_recommendation.agency_priority === 'high' ? 'onboard_to_creator_cockpit' : 'qualify_opportunity')
      : agencyScore >= 55
        ? 'qualify_opportunity'
        : 'book_strategy_call';
  const creatorNextAction = !consentToContact || !identityComplete ? 'book_strategy_call' : 'explore_creator_services';
  const reportDataWithRouting: ReportData = {
    ...reportData,
    completion_routing: {
      recommended_next_action: recommendedNextAction,
      creator_next_action: creatorNextAction,
      completed_at: completedAt,
      agency_interest: reportData.agency_recommendation.agency_priority === 'high',
      consent: consentToContact,
      identity_complete: Boolean(responses.full_name && responses.email && responses.country),
      conflict,
    },
  };
  const generationContext = buildCreatorReportGenerationContext({
    profile: { id: placeholderProfileId, full_name: responses.full_name, country: text(responses.country) },
    assessment: assessmentPreview,
    assessmentTemplate: input.template,
    questions: includedQuestions,
    responses: scoringResponses,
    baselineResult,
    intelligence,
    reportData: reportDataWithRouting,
  });
  const capturedKeys = new Set(includedQuestions.flatMap(question => [question.question_key, question.response_key]));
  const evidenceDerivation = deriveReportEvidence({
    ...generationContext,
    answers: Object.fromEntries(Object.entries(generationContext.answers).filter(([key]) => capturedKeys.has(key))),
  });
  reportDataWithRouting.evidence_guidance = evidenceDerivation.renderedSections.flatMap(section =>
    section.blocks.map(block => ({ heading: block.heading ?? section.title, content: block.content })));

  const reportSlug = generateReportSlug(responses.full_name || 'creator');
  const completionPayload = {
    creator: {
      full_name: responses.full_name,
      email: emailOf(responses.email),
      onlyfans_handle: handleOf(responses.onlyfans_handle),
      country: text(responses.country),
      status: 'Completed',
      consent_to_contact: consentToContact,
    },
    invite: {
      id: input.invite.id,
      invite_code: input.invite.invite_code,
      status: 'Completed',
      creator_name: input.invite.creator_name,
    },
    assessment: {
      template_id: input.template.id,
      template_slug: input.template.slug,
      invite_code: input.invite.invite_code,
      invite_link_id: input.invite.id,
      creator_name: input.invite.creator_name,
      agency_opportunity_score: baselineResult.scores.agency_opportunity,
    },
    report: {
      report_slug: reportSlug,
      report_tier: input.reportTier ?? reportDataWithRouting.report_tier ?? 'free',
    },
    agency_score: agencyScore,
    completed_at: completedAt,
    recommended_next_action: recommendedNextAction,
    creator_next_action: creatorNextAction,
  };

  return {
    scoringResponses,
    respondent: {
      first_name: text(responses.first_name),
      last_name: text(responses.last_name),
      full_name: text(responses.full_name),
      email: emailOf(responses.email),
      onlyfans_handle: handleOf(responses.onlyfans_handle),
      model_name: text(responses.model_name),
      city: text(responses.city),
      country: text(responses.country),
      consent: Boolean(responses.consent),
      mailing_list_opt_out: Boolean(responses.mailing_list_opt_out),
    },
    assessmentSnapshot: {
      template_id: input.template.id,
      template_slug: input.template.slug,
      template_name: input.template.name,
      template_description: input.template.description,
      invite_link_id: input.invite.id,
      invite_code: input.invite.invite_code,
      creator_name: input.invite.creator_name,
      captured_at: completedAt,
      question_snapshot: includedQuestions,
      answer_interpretation_version: ANSWER_INTERPRETATION_VERSION,
    },
    scores: baselineResult.scores,
    profile: {
      full_name: text(responses.full_name),
      first_name: text(responses.first_name),
      last_name: text(responses.last_name),
      email: emailOf(responses.email),
      onlyfans_handle: handleOf(responses.onlyfans_handle),
      model_name: text(responses.model_name),
      city: text(responses.city),
      country: text(responses.country),
      archetype: reportDataWithRouting.archetype,
      management_readiness: reportDataWithRouting.management_readiness,
      audience_strategy: responses.audience_target,
      recommended_pricing_model: reportDataWithRouting.pricing_strategy,
      top_vertical_1: reportDataWithRouting.top_verticals[0]?.name ?? null,
      top_vertical_2: reportDataWithRouting.top_verticals[1]?.name ?? null,
      top_vertical_3: reportDataWithRouting.top_verticals[2]?.name ?? null,
      mailing_list_opt_out: Boolean(responses.mailing_list_opt_out),
      consent_to_contact: consentToContact,
    },
    dna: {
      creator_dna_primary: dna.creator_dna_primary,
      creator_dna_secondary: dna.creator_dna_secondary,
      confidence: dna.confidence,
      fantasy_archetype: dna.fantasy_archetype,
      archetype_confidence: dna.archetype_confidence,
      authenticity_band: dna.authenticity_band,
      authenticity_flags: dna.authenticity_flags,
      growth_constraints: dna.growth_constraints,
      monetisation_readiness: dna.monetisation_readiness,
      agency_opportunity_score: dna.agency_opportunity_score,
      agency_opportunity_band: dna.agency_opportunity_band,
      summary: dna.summary,
    },
    reportSlug,
    reportJson: reportDataWithRouting,
    reportTier: input.reportTier ?? reportDataWithRouting.report_tier ?? 'free',
    completionPayload,
  };
}

export type { CreatorAssessmentQuestion };
