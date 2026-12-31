import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('../supabase/migrations/20261231123219_fyv_public_assessment_server_ops.sql', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/lib/creators-api.ts', import.meta.url), 'utf8');
const wizard = readFileSync(new URL('../src/components/wizard/AssessmentWizard.tsx', import.meta.url), 'utf8');
const report = readFileSync(new URL('../src/components/report/ReportPage.tsx', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../worker/public-assessment.ts', import.meta.url), 'utf8');

test('migration is additive, service-role only, and does not change existing policies', () => {
  assert.match(sql, /create or replace function public\.fyv_submit_public_assessment/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = public, extensions, pg_temp/i);
  assert.match(sql, /grant execute on function public\.fyv_submit_public_assessment[\s\S]*to service_role/i);
  assert.match(sql, /revoke all on function public\.fyv_submit_public_assessment[\s\S]*from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /drop policy|revoke .* on table|alter table/i);
  assert.doesNotMatch(sql, /grant execute[\s\S]*to anon/i);
});

test('public frontend no longer reads or writes the restricted tables or RPCs as anon', () => {
  for (const source of [api, wizard, report]) {
    assert.doesNotMatch(source, /set_creator_assessment_invite_status/);
    assert.doesNotMatch(source, /fyv_emit_/);
    assert.doesNotMatch(source, /get_creator_assessment_invite_status/);
  }
  assert.match(api, /\/api\/public\/assessments\/submit/);
  assert.match(api, /\/api\/public\/invites\//);
  assert.match(api, /\/api\/public\/reports\//);
  assert.doesNotMatch(report, /trackCreatorEvent/);
  assert.match(report, /trackPublicReportEvent/);
  assert.match(worker, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(worker, /email_required: Boolean\(invite\.creator_email\)/);
  assert.doesNotMatch(worker, /creator_email: invite\.creator_email/);
});

test('PostgreSQL: service role can submit once and anon cannot execute the function', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table creator_assessment_templates (
        id uuid primary key default gen_random_uuid(), slug text, is_active boolean, is_public boolean
      );
      create table creator_assessment_links (
        id uuid primary key default gen_random_uuid(), template_id uuid, invite_code text unique,
        creator_name text, creator_email text, creator_profile_id uuid, status text, is_active boolean,
        expires_at timestamptz, status_updated_at timestamptz
      );
      create table creator_profiles (
        id uuid primary key default gen_random_uuid(), full_name text not null, first_name text, last_name text,
        email text, onlyfans_handle text, model_name text, city text, country text, status text default 'New',
        archetype text, creator_dna_score int, brand_clarity_score int, monetisation_score int, consistency_score int,
        agency_opportunity_score int, management_readiness text, audience_strategy text, recommended_pricing_model text,
        top_vertical_1 text, top_vertical_2 text, top_vertical_3 text, mailing_list_opt_out boolean default false,
        consent_to_contact boolean default true, consent_at timestamptz, latest_assessment_id uuid, latest_report_id uuid,
        updated_at timestamptz default now()
      );
      create table creator_assessments (
        id uuid primary key default gen_random_uuid(), creator_profile_id uuid not null, template_id uuid, template_slug text,
        invite_link_id uuid, invite_code text, creator_name text, responses jsonb not null, answers jsonb, respondent jsonb,
        assessment_snapshot jsonb, first_name text, last_name text, full_name text, email text, onlyfans_handle text,
        model_name text, city text, country text, consent boolean, mailing_list_opt_out boolean,
        creator_dna_score int, brand_clarity_score int, monetisation_score int, consistency_score int, agency_opportunity_score int
      );
      create table creator_dna_profiles (
        id uuid primary key default gen_random_uuid(), creator_profile_id uuid not null, assessment_id uuid not null,
        creator_dna_primary text not null, creator_dna_secondary text not null, confidence int not null,
        fantasy_archetype text not null, archetype_confidence int not null, authenticity_band text not null,
        authenticity_flags jsonb not null default '[]', growth_constraints jsonb not null default '[]',
        monetisation_readiness text not null, agency_opportunity_score int not null, agency_opportunity_band text not null,
        summary text not null
      );
      create table creator_reports (
        id uuid primary key default gen_random_uuid(), creator_profile_id uuid not null, report_slug text unique not null,
        report_json jsonb not null, report_tier text not null default 'free'
      );
      create table creator_status_events (
        id uuid primary key default gen_random_uuid(), creator_profile_id uuid not null, event_type text not null, details jsonb
      );
      create table events (
        id uuid primary key default gen_random_uuid(), event_type text not null, source_system text not null,
        entity_type text not null, entity_id uuid, payload jsonb not null default '{}'
      );
      create function fyv_emit_event(p_event_type text, p_entity_type text, p_entity_id uuid, p_payload jsonb, p_source_system text default 'findyourvertical')
      returns void language plpgsql as $$
      begin
        insert into events(event_type, source_system, entity_type, entity_id, payload)
        values (p_event_type, p_source_system, p_entity_type, p_entity_id, p_payload);
      end $$;
      insert into creator_assessment_templates(id, slug, is_active, is_public)
      values ('11111111-1111-4111-8111-111111111111', 'default', true, true);
      insert into creator_profiles(id, full_name, email, status)
      values ('22222222-2222-4222-8222-222222222222', 'Emma', 'emma@example.com', 'Invited');
      insert into creator_assessment_links(id, template_id, invite_code, creator_name, creator_email, creator_profile_id, status, is_active)
      values ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'abcd1234efgh5678', 'Emma', 'emma@example.com', '22222222-2222-4222-8222-222222222222', 'Started', true);
    `);
    await db.exec(sql);
    await db.exec('grant execute on function fyv_emit_event(text, text, uuid, jsonb, text) to service_role; grant usage on schema public to anon, service_role;');

    await db.exec('set role anon');
    await assert.rejects(
      () => db.query(`select fyv_submit_public_assessment('abcd1234efgh5678','default','{}','{}','{"email":"emma@example.com","full_name":"Emma West"}','{}',1,1,1,1,1,'{"full_name":"Emma West"}','{"creator_dna_primary":"A","creator_dna_secondary":"B","fantasy_archetype":"C","authenticity_band":"D","monetisation_readiness":"E","agency_opportunity_band":"F","summary":"G"}','emma-ab12','{"archetype":"Creative"}','free','{}')`),
      /permission denied/,
    );

    await db.exec('reset role; set role service_role');
    const saved = await db.query(`select fyv_submit_public_assessment(
      'abcd1234efgh5678','default',
      '{"comfort_level":7}','{"comfort_level":7}',
      '{"email":"emma@example.com","full_name":"Emma West","first_name":"Emma","last_name":"West","consent":true}',
      '{}', 70, 60, 55, 65, 40,
      '{"full_name":"Emma West","first_name":"Emma","last_name":"West","country":"NZ","consent_to_contact":true}',
      '{"creator_dna_primary":"Creative","creator_dna_secondary":"Lifestyle","confidence":70,"fantasy_archetype":"Muse","archetype_confidence":60,"authenticity_band":"Clear","authenticity_flags":[],"growth_constraints":[],"monetisation_readiness":"Developing","agency_opportunity_score":40,"agency_opportunity_band":"Moderate","summary":"Summary"}',
      'emma-ab12','{"archetype":"Creative"}','free','{"creator":{}}'
    ) as result`);
    const result = (saved.rows[0] as { result: { report_slug: string } }).result;
    assert.equal(result.report_slug, 'emma-ab12');

    await db.exec('reset role');
    const counts = await db.query(`select
      (select count(*) from creator_assessments) as assessments,
      (select count(*) from creator_dna_profiles) as dna,
      (select count(*) from creator_reports) as reports,
      (select status from creator_assessment_links) as status,
      (select count(*) from events) as events`);
    assert.deepEqual(counts.rows[0], { assessments: 1, dna: 1, reports: 1, status: 'Completed', events: 1 });

    await db.exec('set role service_role');
    await assert.rejects(
      () => db.query(`select fyv_submit_public_assessment(
        'abcd1234efgh5678','default','{"comfort_level":7}','{}','{"email":"emma@example.com","full_name":"Emma West"}','{}',
        1,1,1,1,1,'{"full_name":"Emma West"}',
        '{"creator_dna_primary":"A","creator_dna_secondary":"B","fantasy_archetype":"C","authenticity_band":"D","monetisation_readiness":"E","agency_opportunity_band":"F","summary":"G"}',
        'emma-cd34','{"archetype":"Creative"}','free','{}')`),
      /already completed/,
    );
  } finally {
    await db.close();
  }
});
