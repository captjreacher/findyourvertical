-- Phase 1 public assessment server operations.
-- Adds a service-role-only submit function. Does not drop or alter existing
-- RLS policies, table grants, or anon EXECUTE on current functions.
-- Safe to apply before the Worker deploy: the new function is unused until
-- the Worker starts calling it. Do not revoke anon access in this migration.

begin;

create or replace function public.fyv_submit_public_assessment(
  p_invite_code text,
  p_template_slug text,
  p_responses jsonb,
  p_answers jsonb,
  p_respondent jsonb,
  p_assessment_snapshot jsonb,
  p_creator_dna_score integer,
  p_brand_clarity_score integer,
  p_monetisation_score integer,
  p_consistency_score integer,
  p_agency_opportunity_score integer,
  p_profile jsonb,
  p_dna jsonb,
  p_report_slug text,
  p_report_json jsonb,
  p_report_tier text,
  p_completion_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_code text := nullif(btrim(p_invite_code), '');
  v_slug text := nullif(btrim(p_template_slug), '');
  v_report_slug text := nullif(btrim(p_report_slug), '');
  v_tier text := coalesce(nullif(btrim(p_report_tier), ''), 'free');
  v_email text := lower(nullif(btrim(p_respondent->>'email'), ''));
  v_invite public.creator_assessment_links%rowtype;
  v_template public.creator_assessment_templates%rowtype;
  v_profile public.creator_profiles%rowtype;
  v_assessment public.creator_assessments%rowtype;
  v_dna_id uuid;
  v_report public.creator_reports%rowtype;
  v_payload jsonb;
  v_now timestamptz := now();
begin
  if v_code is null or length(v_code) > 64 or v_code !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invite code is invalid' using errcode = '22023';
  end if;
  if v_slug is null or length(v_slug) > 80 then
    raise exception 'Template slug is invalid' using errcode = '22023';
  end if;
  if v_report_slug is null or length(v_report_slug) > 80 or v_report_slug !~ '^[a-z0-9-]+$' then
    raise exception 'Report slug is invalid' using errcode = '22023';
  end if;
  if v_tier not in ('free', 'premium', 'agency') then
    raise exception 'Report tier is invalid' using errcode = '22023';
  end if;
  if p_responses is null or jsonb_typeof(p_responses) <> 'object' or octet_length(p_responses::text) > 65536 then
    raise exception 'Assessment responses are invalid' using errcode = '22023';
  end if;
  if p_report_json is null or jsonb_typeof(p_report_json) <> 'object' or octet_length(p_report_json::text) > 262144 then
    raise exception 'Report payload is invalid' using errcode = '22023';
  end if;
  if p_dna is null or jsonb_typeof(p_dna) <> 'object' then
    raise exception 'DNA payload is invalid' using errcode = '22023';
  end if;
  if v_email is null or length(v_email) > 320 then
    raise exception 'A valid email is required' using errcode = '22023';
  end if;
  if nullif(btrim(p_profile->>'full_name'), '') is null or length(p_profile->>'full_name') > 200 then
    raise exception 'Name is required' using errcode = '22023';
  end if;

  select * into v_template
  from public.creator_assessment_templates
  where slug = v_slug and is_active = true and is_public = true
  limit 1;
  if not found then
    raise exception 'Assessment template is not available' using errcode = 'P0001';
  end if;

  select * into v_invite
  from public.creator_assessment_links
  where invite_code = v_code
  limit 1;
  if not found then
    raise exception 'Invite not found' using errcode = 'P0002';
  end if;
  if v_invite.template_id <> v_template.id then
    raise exception 'Invite not found' using errcode = 'P0002';
  end if;
  if v_invite.is_active is not true or v_invite.status in ('Revoked', 'Expired') then
    raise exception 'Invite inactive' using errcode = 'P0001';
  end if;
  if v_invite.expires_at is not null and v_invite.expires_at <= v_now then
    raise exception 'Invite expired' using errcode = 'P0001';
  end if;
  if v_invite.status = 'Completed' then
    raise exception 'Invite already completed' using errcode = 'P0001';
  end if;
  if v_invite.creator_email is not null and lower(v_invite.creator_email) <> v_email then
    raise exception 'Email does not match invite' using errcode = '22023';
  end if;

  if v_invite.creator_profile_id is not null then
    select * into v_profile from public.creator_profiles where id = v_invite.creator_profile_id;
  end if;
  if v_profile.id is null then
    select * into v_profile
    from public.creator_profiles
    where email is not null and lower(email) = v_email
    order by updated_at desc
    limit 1;
  end if;

  if v_profile.id is null then
    insert into public.creator_profiles (
      full_name, first_name, last_name, email, onlyfans_handle, model_name, city, country,
      status, archetype, creator_dna_score, brand_clarity_score, monetisation_score,
      consistency_score, agency_opportunity_score, management_readiness, audience_strategy,
      recommended_pricing_model, top_vertical_1, top_vertical_2, top_vertical_3,
      mailing_list_opt_out, consent_to_contact, consent_at
    ) values (
      btrim(p_profile->>'full_name'),
      nullif(btrim(p_profile->>'first_name'), ''),
      nullif(btrim(p_profile->>'last_name'), ''),
      v_email,
      nullif(btrim(p_profile->>'onlyfans_handle'), ''),
      nullif(btrim(p_profile->>'model_name'), ''),
      nullif(btrim(p_profile->>'city'), ''),
      nullif(btrim(p_profile->>'country'), ''),
      'Completed',
      nullif(btrim(p_profile->>'archetype'), ''),
      p_creator_dna_score, p_brand_clarity_score, p_monetisation_score,
      p_consistency_score, p_agency_opportunity_score,
      nullif(btrim(p_profile->>'management_readiness'), ''),
      nullif(btrim(p_profile->>'audience_strategy'), ''),
      nullif(btrim(p_profile->>'recommended_pricing_model'), ''),
      nullif(btrim(p_profile->>'top_vertical_1'), ''),
      nullif(btrim(p_profile->>'top_vertical_2'), ''),
      nullif(btrim(p_profile->>'top_vertical_3'), ''),
      coalesce((p_profile->>'mailing_list_opt_out')::boolean, false),
      coalesce((p_profile->>'consent_to_contact')::boolean, false),
      case when coalesce((p_profile->>'consent_to_contact')::boolean, false) then v_now else null end
    )
    returning * into v_profile;
  else
    update public.creator_profiles set
      full_name = btrim(p_profile->>'full_name'),
      first_name = nullif(btrim(p_profile->>'first_name'), ''),
      last_name = nullif(btrim(p_profile->>'last_name'), ''),
      email = coalesce(email, v_email),
      onlyfans_handle = coalesce(nullif(btrim(p_profile->>'onlyfans_handle'), ''), onlyfans_handle),
      model_name = nullif(btrim(p_profile->>'model_name'), ''),
      city = nullif(btrim(p_profile->>'city'), ''),
      country = nullif(btrim(p_profile->>'country'), ''),
      archetype = nullif(btrim(p_profile->>'archetype'), ''),
      creator_dna_score = p_creator_dna_score,
      brand_clarity_score = p_brand_clarity_score,
      monetisation_score = p_monetisation_score,
      consistency_score = p_consistency_score,
      agency_opportunity_score = p_agency_opportunity_score,
      management_readiness = nullif(btrim(p_profile->>'management_readiness'), ''),
      audience_strategy = nullif(btrim(p_profile->>'audience_strategy'), ''),
      recommended_pricing_model = nullif(btrim(p_profile->>'recommended_pricing_model'), ''),
      top_vertical_1 = nullif(btrim(p_profile->>'top_vertical_1'), ''),
      top_vertical_2 = nullif(btrim(p_profile->>'top_vertical_2'), ''),
      top_vertical_3 = nullif(btrim(p_profile->>'top_vertical_3'), ''),
      mailing_list_opt_out = coalesce((p_profile->>'mailing_list_opt_out')::boolean, mailing_list_opt_out),
      consent_to_contact = coalesce((p_profile->>'consent_to_contact')::boolean, consent_to_contact),
      consent_at = case
        when coalesce((p_profile->>'consent_to_contact')::boolean, false) then coalesce(consent_at, v_now)
        else consent_at
      end,
      updated_at = v_now
    where id = v_profile.id
    returning * into v_profile;
  end if;

  insert into public.creator_assessments (
    creator_profile_id, template_id, template_slug, invite_link_id, invite_code, creator_name,
    responses, answers, respondent, assessment_snapshot,
    first_name, last_name, full_name, email, onlyfans_handle, model_name, city, country,
    consent, mailing_list_opt_out,
    creator_dna_score, brand_clarity_score, monetisation_score, consistency_score, agency_opportunity_score
  ) values (
    v_profile.id, v_template.id, v_template.slug, v_invite.id, v_invite.invite_code, v_invite.creator_name,
    p_responses, coalesce(p_answers, p_responses), p_respondent, p_assessment_snapshot,
    p_respondent->>'first_name', p_respondent->>'last_name', p_respondent->>'full_name', v_email,
    nullif(p_respondent->>'onlyfans_handle', ''), nullif(p_respondent->>'model_name', ''),
    nullif(p_respondent->>'city', ''), nullif(p_respondent->>'country', ''),
    coalesce((p_respondent->>'consent')::boolean, false),
    coalesce((p_respondent->>'mailing_list_opt_out')::boolean, false),
    p_creator_dna_score, p_brand_clarity_score, p_monetisation_score, p_consistency_score, p_agency_opportunity_score
  )
  returning * into v_assessment;

  insert into public.creator_dna_profiles (
    creator_profile_id, assessment_id, creator_dna_primary, creator_dna_secondary, confidence,
    fantasy_archetype, archetype_confidence, authenticity_band, authenticity_flags,
    growth_constraints, monetisation_readiness, agency_opportunity_score, agency_opportunity_band, summary
  ) values (
    v_profile.id, v_assessment.id,
    p_dna->>'creator_dna_primary', p_dna->>'creator_dna_secondary', coalesce((p_dna->>'confidence')::integer, 0),
    p_dna->>'fantasy_archetype', coalesce((p_dna->>'archetype_confidence')::integer, 0),
    p_dna->>'authenticity_band', coalesce(p_dna->'authenticity_flags', '[]'::jsonb),
    coalesce(p_dna->'growth_constraints', '[]'::jsonb), p_dna->>'monetisation_readiness',
    coalesce((p_dna->>'agency_opportunity_score')::integer, 0), p_dna->>'agency_opportunity_band',
    coalesce(p_dna->>'summary', '')
  )
  returning id into v_dna_id;

  insert into public.creator_reports (
    creator_profile_id, report_slug, report_json, report_tier
  ) values (
    v_profile.id, v_report_slug, p_report_json, v_tier
  )
  returning * into v_report;

  update public.creator_profiles set
    latest_assessment_id = v_assessment.id,
    latest_report_id = v_report.id,
    archetype = coalesce(p_report_json->>'archetype', archetype),
    updated_at = v_now
  where id = v_profile.id;

  update public.creator_assessment_links set
    status = 'Completed',
    status_updated_at = v_now,
    creator_profile_id = coalesce(creator_profile_id, v_profile.id)
  where id = v_invite.id
    and status not in ('Completed', 'Revoked', 'Expired');

  insert into public.creator_status_events (creator_profile_id, event_type, details) values
    (v_profile.id, 'assessment.completed', jsonb_build_object(
      'assessment_id', v_assessment.id, 'dna_profile_id', v_dna_id, 'report_id', v_report.id,
      'report_slug', v_report.report_slug, 'template_slug', v_template.slug, 'invite_code', v_invite.invite_code
    )),
    (v_profile.id, 'report.generated', jsonb_build_object(
      'assessment_id', v_assessment.id, 'dna_profile_id', v_dna_id, 'report_id', v_report.id,
      'report_slug', v_report.report_slug, 'template_slug', v_template.slug, 'invite_code', v_invite.invite_code
    ));

  v_payload := coalesce(p_completion_payload, '{}'::jsonb)
    || jsonb_build_object(
      'completed_at', to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'creator', coalesce(p_completion_payload->'creator', '{}'::jsonb) || jsonb_build_object('id', v_profile.id),
      'assessment', coalesce(p_completion_payload->'assessment', '{}'::jsonb) || jsonb_build_object('id', v_assessment.id),
      'report', coalesce(p_completion_payload->'report', '{}'::jsonb) || jsonb_build_object(
        'id', v_report.id, 'report_slug', v_report.report_slug
      )
    );

  perform public.fyv_emit_event(
    'creator.assessment.completed',
    'creator_profile',
    v_profile.id,
    v_payload,
    'findyourvertical'
  );

  return jsonb_build_object(
    'report_slug', v_report.report_slug,
    'report_id', v_report.id,
    'assessment_id', v_assessment.id,
    'creator_profile_id', v_profile.id
  );
end;
$$;

revoke all on function public.fyv_submit_public_assessment(
  text, text, jsonb, jsonb, jsonb, jsonb, integer, integer, integer, integer, integer,
  jsonb, jsonb, text, jsonb, text, jsonb
) from public, anon, authenticated;

grant execute on function public.fyv_submit_public_assessment(
  text, text, jsonb, jsonb, jsonb, jsonb, integer, integer, integer, integer, integer,
  jsonb, jsonb, text, jsonb, text, jsonb
) to service_role;

commit;
