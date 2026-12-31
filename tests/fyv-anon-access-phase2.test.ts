import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261231160000_fyv_anon_access_phase2.sql', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/lib/creators-api.ts', import.meta.url), 'utf8');
const wizard = readFileSync(new URL('../src/components/wizard/AssessmentWizard.tsx', import.meta.url), 'utf8');
const start = readFileSync(new URL('../src/components/public/PublicAssessmentStart.tsx', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../worker/creator-relationship.ts', import.meta.url), 'utf8');

test('phase 2 migration is idempotent and does not touch contacts or authenticated table grants', () => {
  assert.match(sql, /drop policy if exists/i);
  const executable = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(executable, /contacts/i);
  assert.doesNotMatch(sql, /revoke .* on table .* from authenticated/i);
  assert.match(sql, /grant select on table public\.creator_assessment_templates to anon/i);
  assert.match(sql, /revoke execute on function public\.create_creator_retake_invite\(\) from public, anon/i);
  assert.match(sql, /revoke execute on function public\.validate_creator_access_invitation\(text\) from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /revoke execute on function public\.create_public_assessment_invite/i);
  assert.doesNotMatch(sql, /drop policy if exists "Public can read active public assessment templates"/i);
});

test('remaining anon callers are the homepage invite RPC and public template reads', () => {
  assert.match(api, /publicSupabase[\s\S]*create_public_assessment_invite/);
  assert.match(api, /publicSupabase[\s\S]*creator_assessment_templates/);
  assert.match(start, /createPublicAssessmentInvite/);
  assert.match(wizard, /getAssessmentTemplateBySlug/);
  assert.doesNotMatch(api, /publicSupabase[\s\S]{0,80}creator_profiles/);
  assert.doesNotMatch(api, /publicSupabase[\s\S]{0,80}creator_reports/);
  assert.match(worker, /rpcAsService\(env, 'validate_creator_access_invitation'/);
});
