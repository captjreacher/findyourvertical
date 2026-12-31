import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handlePublicAssessmentSubmit,
  handlePublicInviteLookup,
  handlePublicInviteVerify,
  handlePublicReportLookup,
  routePublicAssessment,
  type PublicEnv,
} from '../worker/public-assessment.ts';

const env: PublicEnv = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-secret',
};

const invite = {
  id: 'link-1',
  template_id: 'tmpl-1',
  invite_code: 'abcd1234efgh5678',
  creator_name: 'Emma',
  creator_email: 'emma@example.com',
  creator_profile_id: 'prof-1',
  status: 'Started',
  is_active: true,
  expires_at: '2099-01-01T00:00:00Z',
};

function harness(options: { invite?: unknown; report?: unknown; submit?: { ok: boolean; data: unknown } } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${(init?.method || 'GET').toUpperCase()} ${url}`);
    const json = (data: unknown, ok = true) => new Response(JSON.stringify(data), { status: ok ? 200 : 400 });
    if (url.includes('/creator_assessment_links?')) return json(options.invite === undefined ? [invite] : options.invite);
    if (url.includes('/creator_assessment_templates?')) {
      return json([{ id: 'tmpl-1', slug: 'default', name: 'Default', description: null, is_public: true, is_default: true, is_active: true, created_at: '', updated_at: '' }]);
    }
    if (url.includes('/creator_assessment_template_questions?')) return json([]);
    if (url.includes('/creator_reports?')) {
      return json(options.report === undefined
        ? [{ report_slug: 'emma-ab12', report_json: { archetype: 'Creative' }, report_tier: 'free', created_at: '', version: '1.0', premium_report_available: false, premium_report_generated: false, creator_profile_id: 'prof-1' }]
        : options.report);
    }
    if (url.includes('/rpc/fyv_submit_public_assessment')) {
      const result = options.submit ?? { ok: true, data: { report_slug: 'emma-ab12', creator_profile_id: 'prof-1' } };
      return json(result.data, result.ok);
    }
    if (url.includes('/rpc/fyv_publish_intelligence_snapshot')) return json({ resolved: false });
    if (url.includes('/rpc/set_creator_assessment_invite_status')) return json(null);
    if (url.includes('/creator_status_events')) return new Response(null, { status: 201 });
    return json({ error: url }, false);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const computed = {
  scoringResponses: { email: 'emma@example.com' },
  respondent: { email: 'emma@example.com', full_name: 'Emma West' },
  assessmentSnapshot: {},
  scores: { creator_dna: 1, brand_clarity: 1, monetisation: 1, consistency: 1, agency_opportunity: 1 },
  profile: { full_name: 'Emma West' },
  dna: { creator_dna_primary: 'Creative' },
  reportSlug: 'emma-ab12',
  reportJson: { archetype: 'Creative', top_verticals: [] },
  reportTier: 'free',
  completionPayload: {},
};

test('invite lookup returns public fields and never creator_email', async () => {
  const h = harness();
  const res = await handlePublicInviteLookup(new Request('https://app/api/public/invites/abcd1234efgh5678'), env, 'abcd1234efgh5678', { fetch: h.fetchImpl });
  assert.equal(res.status, 200);
  const body = await res.json() as { invite: Record<string, unknown> };
  assert.equal(body.invite.invite_code, invite.invite_code);
  assert.equal(body.invite.email_required, true);
  assert.equal('creator_email' in body.invite, false);
  assert.equal('creator_profile_id' in body.invite, false);
  assert.match(h.calls[0], /service-secret|creator_assessment_links/);
  assert.equal(h.calls.some(call => call.includes('invite_code=eq.abcd1234efgh5678')), true);
});

test('invite lookup rejects listing-style or short codes', async () => {
  const h = harness();
  const res = await handlePublicInviteLookup(new Request('https://app/api/public/invites/all'), env, 'all', { fetch: h.fetchImpl });
  assert.equal(res.status, 404);
  assert.equal(h.calls.length, 0);
});

test('email verify compares on the server and does not echo the invite email', async () => {
  const h = harness();
  const bad = await handlePublicInviteVerify(
    new Request('https://app/api/public/invites/abcd1234efgh5678/verify', { method: 'POST', body: JSON.stringify({ email: 'other@example.com' }) }),
    env, 'abcd1234efgh5678', { fetch: h.fetchImpl },
  );
  assert.equal(bad.status, 403);
  assert.doesNotMatch(await bad.text(), /emma@example.com/);

  const good = await handlePublicInviteVerify(
    new Request('https://app/api/public/invites/abcd1234efgh5678/verify', { method: 'POST', body: JSON.stringify({ email: 'Emma@Example.com' }) }),
    env, 'abcd1234efgh5678', { fetch: h.fetchImpl },
  );
  assert.equal(good.status, 200);
});

test('report lookup returns only rendered fields', async () => {
  const h = harness();
  const res = await handlePublicReportLookup(new Request('https://app/api/public/reports/emma-ab12'), env, 'emma-ab12', { fetch: h.fetchImpl });
  assert.equal(res.status, 200);
  const body = await res.json() as { report: Record<string, unknown> };
  assert.equal(body.report.report_slug, 'emma-ab12');
  assert.equal(body.report.report_json != null, true);
  assert.equal(h.calls.some(call => call.includes('select=report_slug,report_json,report_tier,created_at,version,premium_report_available,premium_report_generated')), true);
});

test('submit validates invite email and persists through the service-role RPC', async () => {
  const h = harness();
  const res = await handlePublicAssessmentSubmit(
    new Request('https://app/api/public/assessments/submit', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      body: JSON.stringify({
        inviteCode: invite.invite_code,
        templateSlug: 'default',
        responses: { full_name: 'Emma West', email: 'emma@example.com', audience_target: 'masses' },
      }),
    }),
    env,
    { fetch: h.fetchImpl, compute: () => computed },
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { report_slug: 'emma-ab12' });
  assert.equal(h.calls.some(call => call.includes('/rpc/fyv_submit_public_assessment')), true);
  assert.equal(h.calls.some(call => call.includes('service-secret')), false);
});

test('submit rejects oversized bodies and mismatched invite email before writing', async () => {
  const h = harness();
  const huge = await handlePublicAssessmentSubmit(
    new Request('https://app/api/public/assessments/submit', {
      method: 'POST',
      headers: { 'content-length': '70000', 'cf-connecting-ip': '203.0.113.11' },
      body: JSON.stringify({ inviteCode: invite.invite_code, templateSlug: 'default', responses: { full_name: 'Emma', email: 'emma@example.com' } }),
    }),
    env,
    { fetch: h.fetchImpl, compute: () => computed },
  );
  assert.equal(huge.status, 413);

  const mismatch = await handlePublicAssessmentSubmit(
    new Request('https://app/api/public/assessments/submit', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.12' },
      body: JSON.stringify({
        inviteCode: invite.invite_code,
        templateSlug: 'default',
        responses: { full_name: 'Emma West', email: 'other@example.com' },
      }),
    }),
    env,
    { fetch: h.fetchImpl, compute: () => computed },
  );
  assert.equal(mismatch.status, 403);
  assert.equal(h.calls.some(call => call.includes('fyv_submit_public_assessment')), false);
});

test('submit rate limit trips after the hourly budget', async () => {
  const h = harness();
  const deps = { fetch: h.fetchImpl, compute: () => computed, now: () => 1_000 };
  let last = 0;
  for (let i = 0; i < 9; i += 1) {
    const res = await handlePublicAssessmentSubmit(
      new Request('https://app/api/public/assessments/submit', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.99' },
        body: JSON.stringify({
          inviteCode: invite.invite_code,
          templateSlug: 'default',
          responses: { full_name: 'Emma West', email: 'emma@example.com' },
        }),
      }),
      env,
      deps,
    );
    last = res.status;
  }
  assert.equal(last, 429);
});

test('router ignores unrelated API paths', async () => {
  const res = await routePublicAssessment(new Request('https://app/api/personas/generate'), env, { fetch: harness().fetchImpl });
  assert.equal(res, null);
});

test('missing invite returns 404 when PostgREST returns an empty list', async () => {
  const h = harness({ invite: [] });
  const res = await handlePublicInviteLookup(
    new Request('https://app/api/public/invites/doesnotexist12'),
    env,
    'doesnotexist12',
    { fetch: h.fetchImpl },
  );
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});

test('Workers fetch is not called as a method of the deps object', async () => {
  const h = harness({ invite: [] });
  const deps = {
    fetch: function (this: unknown, input: string | URL | Request, init?: RequestInit) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError('Illegal invocation: function called with incorrect `this` reference.');
      }
      return h.fetchImpl(input, init);
    } as typeof fetch,
  };
  const missing = await routePublicAssessment(
    new Request('https://app/api/public/invites/doesnotexist12'),
    env,
    deps,
  );
  assert.equal(missing?.status, 404);

  const found = await routePublicAssessment(
    new Request(`https://app/api/public/invites/${invite.invite_code}`),
    env,
    {
      fetch: function (this: unknown, input: string | URL | Request, init?: RequestInit) {
        if (this !== undefined && this !== globalThis) {
          throw new TypeError('Illegal invocation: function called with incorrect `this` reference.');
        }
        return harness().fetchImpl(input, init);
      } as typeof fetch,
    },
  );
  assert.equal(found?.status, 200);
  const body = await found!.json() as { invite: { status: string } };
  assert.equal(body.invite.status, 'Started');
});

test('lookup failures are logged and the client still sees only lookup_failed', async () => {
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { errors.push(args); };
  try {
    const res = await handlePublicInviteLookup(
      new Request('https://app/api/public/invites/abcd1234efgh5678'),
      env,
      'abcd1234efgh5678',
      { fetch: (async () => { throw new TypeError('Illegal invocation'); }) as typeof fetch },
    );
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'lookup_failed' });
    assert.equal(errors.length, 1);
    assert.match(String(errors[0]), /public invite lookup failed/);
  } finally {
    console.error = original;
  }
});
