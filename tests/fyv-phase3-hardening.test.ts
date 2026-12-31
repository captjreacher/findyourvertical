import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261231170000_fyv_phase3_hardening.sql', import.meta.url), 'utf8');
const exec = sql.replace(/--.*$/gm, '');

test('phase 3 migration scopes character policies and stays off shared tables', () => {
  assert.match(sql, /to authenticated/);
  assert.match(sql, /drop policy if exists creator_character_version_history_service_insert/);
  assert.doesNotMatch(exec, /contacts|archetype_variations|set_updated_at/);
  assert.match(sql, /revoke execute on function public\.current_creator_profile_id\(\) from public, anon/);
  assert.match(sql, /set search_path = public, pg_temp/);
  assert.match(sql, /return jsonb_build_object\('resolved', false, 'reason', 'no_of_creator'/);
  assert.doesNotMatch(exec, /fyv_emit_intelligence_unresolved/);
});
