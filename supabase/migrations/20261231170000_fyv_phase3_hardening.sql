-- Phase 3: FYV-only hardening. Checked against production jqfodlzcsgfocyuawzyx.
-- Does not touch contacts, archetype_variations, set_updated_at, or other shared objects.
-- Idempotent policy drops and revokes. Do not apply from this PR.

begin;

-- Character policies were TO public. Scope them to signed-in creators.
drop policy if exists creator_character_profiles_owner_select on public.creator_character_profiles;
drop policy if exists creator_character_profiles_owner_insert on public.creator_character_profiles;
drop policy if exists creator_character_profiles_owner_update on public.creator_character_profiles;
drop policy if exists creator_character_profiles_owner_delete on public.creator_character_profiles;
drop policy if exists creator_character_version_history_owner_select on public.creator_character_version_history;
drop policy if exists creator_character_version_history_service_insert on public.creator_character_version_history;

create policy creator_character_profiles_owner_select
  on public.creator_character_profiles
  for select
  to authenticated
  using (creator_profile_id = current_creator_profile_id());

create policy creator_character_profiles_owner_insert
  on public.creator_character_profiles
  for insert
  to authenticated
  with check (creator_profile_id = current_creator_profile_id());

create policy creator_character_profiles_owner_update
  on public.creator_character_profiles
  for update
  to authenticated
  using (creator_profile_id = current_creator_profile_id())
  with check (creator_profile_id = current_creator_profile_id());

create policy creator_character_profiles_owner_delete
  on public.creator_character_profiles
  for delete
  to authenticated
  using (
    creator_profile_id = current_creator_profile_id()
    and status = 'draft'
  );

create policy creator_character_version_history_owner_select
  on public.creator_character_version_history
  for select
  to authenticated
  using (
    character_profile_id in (
      select id from public.creator_character_profiles
      where creator_profile_id = current_creator_profile_id()
    )
  );

-- Version history is written only by SECURITY DEFINER character RPCs.
-- service_role bypasses RLS, so the open insert policy is not recreated.
revoke insert on table public.creator_character_version_history from anon, authenticated;

-- No remaining anon or public policy calls this helper.
revoke execute on function public.current_creator_profile_id() from public, anon;

-- Triggers do not need caller EXECUTE. FYV trigger functions only.
revoke execute on function public.fyv_character_profile_audit_trigger() from public, anon;
revoke execute on function public.fyv_character_version_audit_trigger() from public, anon;
revoke execute on function public.fyv_trigger_validation_recalc() from public, anon;
revoke execute on function public.fyv_guard_auth_user_id() from public, anon;
revoke execute on function public.creator_profiles_after_qualification_change() from public, anon;
revoke execute on function public.prevent_creator_intelligence_snapshot_mutation() from public, anon;
revoke execute on function public.set_creator_intelligence_opportunity_projections_updated_at() from public, anon;
revoke execute on function public.set_creator_playbook_proposals_updated_at() from public, anon;
revoke execute on function public.set_creator_invite_request_updated_at() from public, anon;

alter function public.creator_profile_qualification_event_type(text) set search_path = public, pg_temp;
alter function public.creator_profiles_after_qualification_change() set search_path = public, pg_temp;
alter function public.fyv_guard_auth_user_id() set search_path = public, pg_temp;
alter function public.fyv_recommendation_version() set search_path = public, pg_temp;
alter function public.is_valid_creator_service_qualification(jsonb) set search_path = public, pg_temp;
alter function public.prevent_creator_intelligence_snapshot_mutation() set search_path = public, pg_temp;
alter function public.set_creator_intelligence_opportunity_projections_updated_at() set search_path = public, pg_temp;
alter function public.set_creator_playbook_proposals_updated_at() set search_path = public, pg_temp;
alter function public.set_creator_invite_request_updated_at() set search_path = public, pg_temp;

-- Live publish still resolves the FMF shadow creator through of_creators.
-- A self-serve creator with no matching of_creators row is expected, so the
-- miss returns resolved:false and no longer writes handoff_unresolved.
create or replace function public.fyv_publish_intelligence_snapshot(
  p_creator_profile_id uuid,
  p_content jsonb,
  p_reference_date text,
  p_intelligence_version text default '1.0.0'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_handle        text;
  v_of            public.of_creators;
  v_slug          text;
  v_pkg_ref       text;
  v_asmt_ref      text;
  v_version       text := coalesce(nullif(p_intelligence_version, ''), '1.0.0');
  v_payload       jsonb;
  v_snapshot      public.creator_intelligence_snapshots;
  v_reused        boolean := false;
  v_event_emitted boolean := false;
  v_opp           jsonb;
begin
  if p_creator_profile_id is null then
    raise exception 'creator_profile_id is required' using errcode = '22023';
  end if;
  if p_reference_date is null or p_reference_date = '' then
    raise exception 'reference_date is required' using errcode = '22023';
  end if;

  select onlyfans_handle into v_handle from public.creator_profiles where id = p_creator_profile_id;
  if v_handle is null or v_handle = '' then
    return jsonb_build_object('resolved', false, 'reason', 'no_onlyfans_handle');
  end if;

  select * into v_of from public.of_creators where lower(username) = lower(v_handle) limit 1;
  if not found then
    return jsonb_build_object('resolved', false, 'reason', 'no_of_creator', 'onlyfans_handle', v_handle);
  end if;

  v_slug := trim(both '-' from regexp_replace(lower(coalesce(nullif(v_of.display_name, ''), v_of.username)), '[^a-z0-9]+', '-', 'g'));
  v_pkg_ref  := 'fyv/' || v_slug || '/intelligence-package/' || p_reference_date;
  v_asmt_ref := 'fyv/' || v_slug || '/assessment/' || p_reference_date;

  v_payload := coalesce(p_content, '{}'::jsonb) || jsonb_build_object(
    'package_state', 'published',
    'source_product', 'FYV',
    'contract_version', 'creator-intelligence-package-v1',
    'intelligence_version', v_version,
    'source_package_reference', v_pkg_ref,
    'source_assessment_reference', v_asmt_ref
  );

  insert into public.creator_intelligence_snapshots (
    creator_id, source_product, contract_version, intelligence_version,
    source_package_reference, source_assessment_reference, package_payload
  ) values (
    v_of.id, 'FYV', 'creator-intelligence-package-v1', v_version,
    v_pkg_ref, v_asmt_ref, v_payload
  )
  on conflict (creator_id, source_package_reference) do nothing
  returning * into v_snapshot;

  if v_snapshot.id is null then
    select * into v_snapshot
    from public.creator_intelligence_snapshots
    where creator_id = v_of.id and source_package_reference = v_pkg_ref;
    v_reused := true;
  end if;

  for v_opp in
    select value from jsonb_array_elements(coalesce(p_content -> 'available_opportunities', '[]'::jsonb))
  loop
    insert into public.creator_intelligence_opportunity_projections (
      creator_id, intelligence_snapshot_id, source_opportunity_reference, source_scenario_reference,
      journey_type, opportunity_type, title, rationale, confidence, priority, projection_state
    ) values (
      v_of.id, v_snapshot.id,
      v_opp ->> 'source_opportunity_reference', v_opp ->> 'source_scenario_reference',
      coalesce(v_opp ->> 'journey_type', 'general'), coalesce(v_opp ->> 'opportunity_type', 'growth'),
      coalesce(v_opp ->> 'title', 'Opportunity'), coalesce(v_opp ->> 'rationale', ''),
      greatest(0, least(100, coalesce((v_opp ->> 'confidence')::int, 0))),
      greatest(0, least(100, coalesce((v_opp ->> 'priority')::int, 0))),
      'available'
    )
    on conflict (intelligence_snapshot_id, source_opportunity_reference) do nothing;
  end loop;

  begin
    insert into public.events (
      source_system, event_type, entity_type, entity_id, entity_ref, status, payload, correlation_id
    )
    select
      'findyourvertical', 'creator.intelligence_package.published', 'creator_intelligence_snapshot',
      v_snapshot.id, 'of_creator:' || v_of.id::text, 'pending',
      jsonb_build_object(
        'event_type', 'creator.intelligence_package.published',
        'source_product', 'FYV',
        'creator_reference', 'fyv:' || p_creator_profile_id::text,
        'external_identity', jsonb_build_object(
          'platform_provider', v_of.platform_provider,
          'platform_account_id', v_of.betterfans_account_id,
          'reference', v_of.platform_provider || ':' || v_of.betterfans_account_id
        ),
        'package_reference', v_pkg_ref,
        'package_id', v_snapshot.id::text,
        'package_state', 'published',
        'contract_version', 'creator-intelligence-package-v1',
        'intelligence_version', v_version
      ),
      v_pkg_ref
    where not exists (
      select 1 from public.events
      where event_type = 'creator.intelligence_package.published' and correlation_id = v_pkg_ref
    );
    v_event_emitted := found;
  exception when unique_violation then
    v_event_emitted := false;
  end;

  return jsonb_build_object(
    'resolved', true,
    'reused', v_reused,
    'snapshot_id', v_snapshot.id,
    'package_reference', v_pkg_ref,
    'of_creator_id', v_of.id,
    'event_emitted', v_event_emitted
  );
end;
$$;

revoke all on function public.fyv_publish_intelligence_snapshot(uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.fyv_publish_intelligence_snapshot(uuid, jsonb, text, text) to service_role;

commit;
