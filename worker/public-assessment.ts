// Public FindYourVertical assessment boundary.
// Browser pages call these routes; the Worker uses the service role.
// The submit RPC is granted to service_role only.

export interface PublicEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export interface PublicDeps {
  fetch: typeof fetch;
  compute?: (input: unknown) => Promise<ComputedSubmit> | ComputedSubmit;
  now?: () => number;
}

interface ComputedSubmit {
  scoringResponses: unknown;
  respondent: Record<string, unknown>;
  assessmentSnapshot: unknown;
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
  reportJson: unknown;
  reportTier: string;
  completionPayload: Record<string, unknown>;
}

const INVITE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SLUG_RE = /^[a-z0-9-]{1,80}$/;
const EMAIL_RE = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;
const STATUS_VALUES = new Set(['Opened', 'Email Verified', 'Started']);
const REPORT_EVENTS = new Set(['report_viewed', 'report.return_visit', 'report.pdf_downloaded', 'report.shared']);
const SUBMIT_LIMIT = 65_536;
const SMALL_LIMIT = 2_048;

const buckets = new Map<string, { count: number; reset: number }>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function serviceHeaders(env: PublicEnv): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'content-type': 'application/json',
  };
}

function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown';
}

function rateLimit(key: string, limit: number, windowMs: number, now: number): boolean {
  const current = buckets.get(key);
  if (!current || current.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

async function readBody(request: Request, limit: number): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > limit) return { ok: false, response: json({ error: 'payload_too_large' }, 413) };
  const raw = await request.text();
  if (raw.length > limit) return { ok: false, response: json({ error: 'payload_too_large' }, 413) };
  if (!raw) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, response: json({ error: 'invalid_body' }, 400) };
  }
}

// Workers' fetch throws Illegal invocation when called as a method (`deps.fetch(...)`).
// Call it as a bare function so `this` is not the deps object.
function send(deps: PublicDeps, input: string, init?: RequestInit): Promise<Response> {
  const fetchImpl = deps.fetch;
  return fetchImpl(input, init);
}

function logFailure(scope: string, err: unknown): void {
  console.error(scope, err);
}

async function restGet<T>(env: PublicEnv, path: string, deps: PublicDeps): Promise<T> {
  const res = await send(deps, `${env.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(env) });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`read_failed_${res.status}${detail ? ` ${detail.slice(0, 300)}` : ''}`);
  }
  return (await res.json()) as T;
}

async function rpc(env: PublicEnv, fn: string, args: Record<string, unknown>, deps: PublicDeps) {
  const res = await send(deps, `${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: serviceHeaders(env),
    body: JSON.stringify(args),
  });
  let data: unknown = null;
  try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

interface InviteRow {
  id: string;
  template_id: string;
  invite_code: string;
  creator_name: string | null;
  creator_email: string | null;
  creator_profile_id: string | null;
  status: string | null;
  is_active: boolean;
  expires_at: string | null;
}

interface TemplateRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  is_public: boolean;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function inviteState(invite: InviteRow | undefined, now: number): string | null {
  if (!invite) return 'Invite not found';
  if (!invite.is_active || invite.status === 'Revoked') return 'Invite inactive';
  if (invite.status === 'Expired' || (invite.expires_at && new Date(invite.expires_at).getTime() < now)) return 'Invite expired';
  return null;
}

async function loadInvite(env: PublicEnv, code: string, deps: PublicDeps): Promise<InviteRow | undefined> {
  const rows = await restGet<InviteRow[]>(
    env,
    `creator_assessment_links?invite_code=eq.${encodeURIComponent(code)}&select=id,template_id,invite_code,creator_name,creator_email,creator_profile_id,status,is_active,expires_at&limit=1`,
    deps,
  );
  return rows[0];
}

function publicInvite(invite: InviteRow) {
  return {
    id: invite.id,
    template_id: invite.template_id,
    invite_code: invite.invite_code,
    creator_name: invite.creator_name,
    status: invite.status,
    is_active: invite.is_active,
    expires_at: invite.expires_at,
    email_required: Boolean(invite.creator_email),
  };
}

async function loadTemplate(env: PublicEnv, slug: string, deps: PublicDeps) {
  const templates = await restGet<TemplateRow[]>(
    env,
    `creator_assessment_templates?slug=eq.${encodeURIComponent(slug)}&is_active=eq.true&is_public=eq.true&select=id,slug,name,description,is_public,is_default,is_active,created_at,updated_at&limit=1`,
    deps,
  );
  const template = templates[0];
  if (!template) return null;
  const joins = await restGet<Array<{ question_id: string; is_included: boolean; sort_order: number }>>(
    env,
    `creator_assessment_template_questions?template_id=eq.${template.id}&is_included=eq.true&select=question_id,is_included,sort_order`,
    deps,
  );
  const ids = [...new Set(joins.map(row => row.question_id))];
  const questions = ids.length
    ? await restGet<Array<Record<string, unknown>>>(
      env,
      `creator_question_bank?id=in.(${ids.join(',')})&select=*`,
      deps,
    )
    : [];
  const byId = new Map(questions.map(question => [String(question.id), question]));
  return {
    ...template,
    questions: joins
      .map(join => {
        const question = byId.get(join.question_id);
        return question ? { ...question, template_id: template.id, is_included: join.is_included, sort_order: join.sort_order } : null;
      })
      .filter(Boolean),
    items: [],
    branch_rules: [],
  };
}

async function defaultCompute(input: unknown): Promise<ComputedSubmit> {
  const mod = await import('../src/lib/public-assessment-submit.ts');
  return mod.computePublicAssessment(input as Parameters<typeof mod.computePublicAssessment>[0]);
}

export async function handlePublicInviteLookup(request: Request, env: PublicEnv, code: string, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  if (!INVITE_RE.test(code)) return json({ error: 'not_found' }, 404);
  if (!rateLimit(`invite:${clientIp(request)}`, 60, 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  try {
    const invite = await loadInvite(env, code, deps);
    const unavailable = inviteState(invite, deps.now?.() ?? Date.now());
    if (!invite || unavailable === 'Invite not found') return json({ error: 'not_found' }, 404);
    return json({ invite: publicInvite(invite), unavailable });
  } catch (err) {
    logFailure('public invite lookup failed', err);
    return json({ error: 'lookup_failed' }, 502);
  }
}

export async function handlePublicInviteVerify(request: Request, env: PublicEnv, code: string, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!INVITE_RE.test(code)) return json({ error: 'not_found' }, 404);
  if (!rateLimit(`verify:${clientIp(request)}`, 20, 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(request, SMALL_LIMIT);
  if (!body.ok) return body.response;
  const email = typeof (body.value as { email?: unknown }).email === 'string'
    ? (body.value as { email: string }).email.trim().toLowerCase()
    : '';
  if (!EMAIL_RE.test(email) || email.length > 320) return json({ error: 'invalid_email' }, 400);
  try {
    const invite = await loadInvite(env, code, deps);
    const unavailable = inviteState(invite, deps.now?.() ?? Date.now());
    if (!invite || unavailable) return json({ ok: false, error: unavailable ?? 'Invite not found' }, invite ? 409 : 404);
    if (invite.creator_email && invite.creator_email.trim().toLowerCase() !== email) {
      return json({ ok: false, error: 'Email does not match invite' }, 403);
    }
    return json({ ok: true });
  } catch (err) {
    logFailure('public invite verify failed', err);
    return json({ error: 'verify_failed' }, 502);
  }
}

export async function handlePublicInviteStatus(request: Request, env: PublicEnv, code: string, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!INVITE_RE.test(code)) return json({ error: 'not_found' }, 404);
  if (!rateLimit(`status:${clientIp(request)}`, 40, 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(request, SMALL_LIMIT);
  if (!body.ok) return body.response;
  const status = typeof (body.value as { status?: unknown }).status === 'string' ? (body.value as { status: string }).status : '';
  if (!STATUS_VALUES.has(status)) return json({ error: 'invalid_status' }, 400);
  try {
    const invite = await loadInvite(env, code, deps);
    const unavailable = inviteState(invite, deps.now?.() ?? Date.now());
    if (!invite || unavailable) return json({ error: unavailable ?? 'not_found' }, invite ? 409 : 404);
    const updated = await rpc(env, 'set_creator_assessment_invite_status', { p_invite_code: code, p_status: status }, deps);
    if (!updated.ok) {
      logFailure('public invite status update failed', updated.data);
      return json({ error: 'status_failed' }, 502);
    }
    if (invite.creator_profile_id) {
      const eventType = status === 'Opened' ? 'invite.opened' : status === 'Started' ? 'assessment.started' : null;
      if (eventType) {
        await send(deps, `${env.SUPABASE_URL}/rest/v1/creator_status_events`, {
          method: 'POST',
          headers: { ...serviceHeaders(env), prefer: 'return=minimal' },
          body: JSON.stringify({
            creator_profile_id: invite.creator_profile_id,
            event_type: eventType,
            details: { invite_code: code, invite_link_id: invite.id, invite_status: status },
          }),
        }).catch((err: unknown) => logFailure('public invite status event failed', err));
      }
    }
    return json({ ok: true });
  } catch (err) {
    logFailure('public invite status failed', err);
    return json({ error: 'status_failed' }, 502);
  }
}

export async function handlePublicReportLookup(request: Request, env: PublicEnv, slug: string, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  if (!SLUG_RE.test(slug)) return json({ error: 'not_found' }, 404);
  if (!rateLimit(`report:${clientIp(request)}`, 60, 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  try {
    const rows = await restGet<Array<Record<string, unknown>>>(
      env,
      `creator_reports?report_slug=eq.${encodeURIComponent(slug)}&select=report_slug,report_json,report_tier,created_at,version,premium_report_available,premium_report_generated&limit=1`,
      deps,
    );
    const report = rows[0];
    if (!report) return json({ error: 'not_found' }, 404);
    return json({ report });
  } catch (err) {
    logFailure('public report lookup failed', err);
    return json({ error: 'lookup_failed' }, 502);
  }
}

export async function handlePublicReportEvent(request: Request, env: PublicEnv, slug: string, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!SLUG_RE.test(slug)) return json({ error: 'not_found' }, 404);
  if (!rateLimit(`report-event:${clientIp(request)}`, 40, 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(request, SMALL_LIMIT);
  if (!body.ok) return body.response;
  const eventType = typeof (body.value as { eventType?: unknown }).eventType === 'string'
    ? (body.value as { eventType: string }).eventType
    : '';
  if (!REPORT_EVENTS.has(eventType)) return json({ error: 'invalid_event' }, 400);
  const details = (body.value as { details?: unknown }).details;
  if (details !== undefined && (typeof details !== 'object' || details === null || Array.isArray(details))) {
    return json({ error: 'invalid_details' }, 400);
  }
  try {
    const rows = await restGet<Array<{ creator_profile_id: string; report_slug: string }>>(
      env,
      `creator_reports?report_slug=eq.${encodeURIComponent(slug)}&select=creator_profile_id,report_slug&limit=1`,
      deps,
    );
    const report = rows[0];
    if (!report) return json({ error: 'not_found' }, 404);
    const inserted = await send(deps, `${env.SUPABASE_URL}/rest/v1/creator_status_events`, {
      method: 'POST',
      headers: { ...serviceHeaders(env), prefer: 'return=minimal' },
      body: JSON.stringify({
        creator_profile_id: report.creator_profile_id,
        event_type: eventType,
        details: { ...(details as Record<string, unknown> | undefined), report_slug: slug },
      }),
    });
    if (!inserted.ok) {
      logFailure('public report event insert failed', inserted.status);
      return json({ error: 'event_failed' }, 502);
    }
    return json({ ok: true });
  } catch (err) {
    logFailure('public report event failed', err);
    return json({ error: 'event_failed' }, 502);
  }
}

function validResponses(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const responses = value as Record<string, unknown>;
  const email = typeof responses.email === 'string' ? responses.email.trim().toLowerCase() : '';
  const fullName = typeof responses.full_name === 'string' ? responses.full_name.trim() : '';
  return EMAIL_RE.test(email) && email.length <= 320 && fullName.length > 0 && fullName.length <= 200;
}

export async function handlePublicAssessmentSubmit(request: Request, env: PublicEnv, deps: PublicDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!rateLimit(`submit:${clientIp(request)}`, 8, 60 * 60_000, deps.now?.() ?? Date.now())) return json({ error: 'rate_limited' }, 429);
  const body = await readBody(request, SUBMIT_LIMIT);
  if (!body.ok) return body.response;
  const input = body.value as { inviteCode?: unknown; templateSlug?: unknown; responses?: unknown; reportTier?: unknown };
  const inviteCode = typeof input.inviteCode === 'string' ? input.inviteCode.trim() : '';
  const templateSlug = typeof input.templateSlug === 'string' ? input.templateSlug.trim().toLowerCase() : '';
  if (!INVITE_RE.test(inviteCode) || !SLUG_RE.test(templateSlug) || !validResponses(input.responses)) {
    return json({ error: 'invalid_input' }, 400);
  }
  const reportTier = input.reportTier === 'premium' || input.reportTier === 'agency' ? input.reportTier : 'free';

  try {
    const invite = await loadInvite(env, inviteCode, deps);
    const unavailable = inviteState(invite, deps.now?.() ?? Date.now());
    if (!invite || unavailable) return json({ error: unavailable ?? 'Invite not found' }, invite ? 409 : 404);
    if (invite.status === 'Completed') return json({ error: 'Invite already completed' }, 409);
    const email = String((input.responses as Record<string, unknown>).email).trim().toLowerCase();
    if (invite.creator_email && invite.creator_email.trim().toLowerCase() !== email) {
      return json({ error: 'Email does not match invite' }, 403);
    }
    const template = await loadTemplate(env, templateSlug, deps);
    if (!template || template.id !== invite.template_id) return json({ error: 'Invite not found' }, 404);

    const compute = deps.compute ?? defaultCompute;
    const computed = await compute({ responses: input.responses, template, invite, reportTier });
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reportSlug = attempt === 0 ? computed.reportSlug : `${computed.reportSlug}-${attempt}`;
      const saved = await rpc(env, 'fyv_submit_public_assessment', {
        p_invite_code: inviteCode,
        p_template_slug: templateSlug,
        p_responses: computed.scoringResponses,
        p_answers: input.responses,
        p_respondent: computed.respondent,
        p_assessment_snapshot: computed.assessmentSnapshot,
        p_creator_dna_score: computed.scores.creator_dna,
        p_brand_clarity_score: computed.scores.brand_clarity,
        p_monetisation_score: computed.scores.monetisation,
        p_consistency_score: computed.scores.consistency,
        p_agency_opportunity_score: computed.scores.agency_opportunity,
        p_profile: computed.profile,
        p_dna: computed.dna,
        p_report_slug: reportSlug,
        p_report_json: computed.reportJson,
        p_report_tier: computed.reportTier || reportTier,
        p_completion_payload: computed.completionPayload,
      }, deps);
      if (saved.ok) {
        const result = saved.data as { report_slug?: string; creator_profile_id?: string; assessment_id?: string; report_id?: string };
        if (result?.creator_profile_id && computed.reportJson) {
          await publishIntelligence(env, deps, result.creator_profile_id, computed.reportJson).catch(() => undefined);
        }
        return json({ report_slug: result.report_slug ?? reportSlug });
      }
      lastError = saved.data;
      const message = JSON.stringify(saved.data ?? '');
      if (!/report_slug|duplicate|unique/i.test(message)) break;
    }
    const message = typeof lastError === 'object' && lastError && 'message' in lastError
      ? String((lastError as { message: unknown }).message)
      : 'submit_failed';
    const status = /not found/i.test(message) ? 404 : /expired|inactive|completed/i.test(message) ? 409 : /match invite|invalid|required/i.test(message) ? 400 : 502;
    if (status === 502) logFailure('public assessment submit failed', lastError);
    return json({ error: status === 502 ? 'submit_failed' : message }, status);
  } catch (err) {
    logFailure('public assessment submit failed', err);
    return json({ error: 'submit_failed' }, 502);
  }
}

async function publishIntelligence(env: PublicEnv, deps: PublicDeps, creatorProfileId: string, reportJson: unknown) {
  const mod = await import('../src/lib/intelligence-snapshot.ts');
  const content = mod.buildIntelligencePackageContent(reportJson as never);
  await rpc(env, 'fyv_publish_intelligence_snapshot', {
    p_creator_profile_id: creatorProfileId,
    p_content: content,
    p_reference_date: new Date().toISOString().slice(0, 10),
    p_intelligence_version: mod.CREATOR_INTELLIGENCE_VERSION,
  }, deps);
}

export async function routePublicAssessment(request: Request, env: PublicEnv, deps: PublicDeps = { fetch: globalThis.fetch }): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/api/public/assessments/submit') return handlePublicAssessmentSubmit(request, env, deps);

  const invite = path.match(/^\/api\/public\/invites\/([^/]+)$/);
  if (invite) return handlePublicInviteLookup(request, env, decodeURIComponent(invite[1]), deps);

  const verify = path.match(/^\/api\/public\/invites\/([^/]+)\/verify$/);
  if (verify) return handlePublicInviteVerify(request, env, decodeURIComponent(verify[1]), deps);

  const status = path.match(/^\/api\/public\/invites\/([^/]+)\/status$/);
  if (status) return handlePublicInviteStatus(request, env, decodeURIComponent(status[1]), deps);

  const reportEvent = path.match(/^\/api\/public\/reports\/([^/]+)\/events$/);
  if (reportEvent) return handlePublicReportEvent(request, env, decodeURIComponent(reportEvent[1]), deps);

  const report = path.match(/^\/api\/public\/reports\/([^/]+)$/);
  if (report) return handlePublicReportLookup(request, env, decodeURIComponent(report[1]), deps);

  return null;
}
