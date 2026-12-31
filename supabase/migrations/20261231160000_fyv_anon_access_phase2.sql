-- Phase 2: remove anonymous access the live public flows no longer need.
-- Checked against production catalog jqfodlzcsgfocyuawzyx on 2026-12-31.
-- Idempotent: drop policy if exists, and revokes that are safe to re-run.
-- Does not change authenticated grants, except validate_creator_access_invitation.
-- Does not touch contacts or other non-FYV tables.

begin;

-- Public assessment tables the browser no longer reads or writes as anon.
drop policy if exists "Public can read creator profiles" on public.creator_profiles;
drop policy if exists "Public can insert creator profiles" on public.creator_profiles;
drop policy if exists "Public can update creator profiles for assessment" on public.creator_profiles;
drop policy if exists "Public can read active creator assessment links" on public.creator_assessment_links;
drop policy if exists "Public can read reports" on public.creator_reports;
drop policy if exists "Public can insert reports" on public.creator_reports;
drop policy if exists "Public can read creator dna profiles" on public.creator_dna_profiles;
drop policy if exists "Public can insert creator dna profiles" on public.creator_dna_profiles;
drop policy if exists "Public can read status events" on public.creator_status_events;
drop policy if exists "Public can insert status events" on public.creator_status_events;
drop policy if exists "Anon can insert creator assessments" on public.creator_assessments;
drop policy if exists "Public can create creator invite requests" on public.creator_invite_requests;

revoke all on table public.creator_profiles from anon;
revoke all on table public.creator_assessment_links from anon;
revoke all on table public.creator_reports from anon;
revoke all on table public.creator_dna_profiles from anon;
revoke all on table public.creator_status_events from anon;
revoke all on table public.creator_assessments from anon;
revoke all on table public.creator_invite_requests from anon;
revoke all on table public.creator_notes from anon;
revoke all on table public.creator_character_profiles from anon;
revoke all on table public.creator_character_version_history from anon;
revoke all on table public.creator_intelligence_opportunity_projections from anon;
revoke all on table public.creator_playbook_proposals from anon;
revoke all on table public.creator_profile_links from anon;

-- The public wizard still loads templates as anon. Keep SELECT only.
revoke all on table public.creator_assessment_templates from anon;
revoke all on table public.creator_assessment_template_questions from anon;
revoke all on table public.creator_assessment_template_items from anon;
revoke all on table public.creator_question_bank from anon;
revoke all on table public.creator_assessment_branch_rules from anon;
grant select on table public.creator_assessment_templates to anon;
grant select on table public.creator_assessment_template_questions to anon;
grant select on table public.creator_assessment_template_items to anon;
grant select on table public.creator_question_bank to anon;
grant select on table public.creator_assessment_branch_rules to anon;

-- Security-definer RPCs that no public anon path still calls.
revoke execute on function public.fyv_emit_event(text, text, uuid, jsonb, text) from public, anon;
revoke execute on function public.fyv_emit_event(text, text, uuid, jsonb, text, text, text, text) from public, anon;
revoke execute on function public.fyv_emit_creator_relationship_event(text, uuid, uuid, uuid, text) from public, anon;
revoke execute on function public.fyv_emit_intelligence_unresolved(uuid, text, text) from public, anon;
revoke execute on function public.fyv_emit_onboarding_event(text, uuid, uuid, jsonb) from public, anon;
revoke execute on function public.fyv_emit_persona_event(text, uuid, uuid, text, jsonb) from public, anon;
revoke execute on function public.fyv_emit_validation_change(uuid, text, integer, integer, boolean) from public, anon;
revoke execute on function public.fyv_publish_intelligence_snapshot(uuid, jsonb, text, text) from public, anon;
revoke execute on function public.create_creator_retake_invite() from public, anon;
revoke execute on function public.set_creator_assessment_invite_status(text, text) from public, anon;
revoke execute on function public.get_creator_assessment_invite_status(text) from public, anon;
revoke execute on function public.submit_creator_assessment(uuid, uuid, text, uuid, text, text, jsonb, jsonb, jsonb, jsonb, integer, integer, integer, integer, integer) from public, anon;
revoke execute on function public.claim_creator_profile() from public, anon;
revoke execute on function public.get_my_onboarding_case() from public, anon;
revoke execute on function public.start_my_onboarding() from public, anon;
revoke execute on function public.save_my_onboarding_progress(uuid, jsonb) from public, anon;
revoke execute on function public.submit_my_onboarding(uuid) from public, anon;
revoke execute on function public.fyv_delete_character_profile(uuid) from public, anon;
revoke execute on function public.fyv_ensure_character_profile(uuid, uuid, text, text, text, text, text, text[], text, text[], text[], text[], text, text, text, text, text, text, text[]) from public, anon;
revoke execute on function public.fyv_transition_character_status(uuid, text) from public, anon;
revoke execute on function public.fyv_update_character_profile(uuid, jsonb) from public, anon;
revoke execute on function public.fyv_submit_experiment_feedback(uuid, smallint, smallint, smallint, smallint, smallint, text) from public, anon;
revoke execute on function public.fyv_recalculate_creator_validated_fit(uuid) from public, anon;
revoke execute on function public.fyv_record_event_emit_failure(text, text, text, uuid, text, text, text, text, jsonb, text, text, text, text, text) from public, anon;
revoke execute on function public.is_agency() from public, anon;

-- Invite validation is performed by the Worker with the service role.
revoke execute on function public.validate_creator_access_invitation(text) from public, anon, authenticated;

commit;
