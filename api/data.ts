export const config = { runtime: 'edge' };

/**
 * Read-only export of the attendance database, for another site to consume.
 *
 * Three things this deliberately does NOT do:
 *   - it never writes (GET only);
 *   - it never serves `app_config`, which holds the site's two passwords;
 *   - it refuses to serve anything at all unless AEBC_API_TOKEN is set, so a
 *     missing environment variable fails closed rather than publishing the
 *     congregation's details to anyone who finds the URL.
 *
 * Everything else the app collects is here, including the follow-up notes,
 * which name people and describe pastoral care. The token is what keeps that
 * between the people it is meant for — treat it like a password.
 */

/** Every table the app writes, with a column that gives each a stable order. */
const TABLES: Record<string, string> = {
  meetings: 'display_order',
  people: 'full_name',
  attendance_records: 'date',
  guest_attendance: 'date',
  meeting_notes: 'date',
  musician_roles: 'date',
  meeting_cancellations: 'date',
  followup_members: 'id',
  followup_status: 'person_id',
  followup_notes: 'created_at',
  followup_ideas: 'id',
};

const PAGE = 1000;

function cors(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, OPTIONS',
    ...extra,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: cors({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
  });
}

/**
 * PostgREST caps a response at 1000 rows and says nothing about it, so page
 * until a short page comes back. Same reason src/lib/supabase.ts does.
 */
async function fetchTable(base: string, key: string, table: string, order: string) {
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const url = `${base}/rest/v1/${table}?select=*&order=${encodeURIComponent(order)}.asc`;
    const res = await fetch(url, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        range: `${from}-${from + PAGE - 1}`,
      },
    });
    if (!res.ok) throw new Error(`${table}: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as unknown[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);

  const token = process.env.AEBC_API_TOKEN;
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  // Name the missing ones: otherwise setting this up means guessing which of
  // the three it is. Checked individually so the types narrow for the rest of
  // the handler.
  const missing: string[] = [];
  if (!token) missing.push('AEBC_API_TOKEN');
  if (!base) missing.push('VITE_SUPABASE_URL');
  if (!key) missing.push('VITE_SUPABASE_ANON_KEY');
  if (!token || !base || !key) {
    return json({ error: `Not configured. Missing environment variable(s): ${missing.join(', ')}.` }, 503);
  }

  const url = new URL(request.url);
  const supplied =
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? url.searchParams.get('key') ?? '';
  // Trim both sides. `vercel env add` fed by `echo` stores a trailing newline,
  // which is invisible in the dashboard and rejects an otherwise correct token.
  if (supplied.trim() !== token.trim()) {
    return json({ error: 'Unauthorized. Pass the token as ?key=… or an Authorization: Bearer header.' }, 401);
  }

  const only = url.searchParams.get('table');
  if (only && !(only in TABLES)) {
    return json({ error: `Unknown table "${only}".`, available: Object.keys(TABLES) }, 400);
  }
  const wanted = only ? [only] : Object.keys(TABLES);

  try {
    const entries = await Promise.all(
      wanted.map(async t => [t, await fetchTable(base, key, t, TABLES[t])] as const)
    );
    const tables = Object.fromEntries(entries);
    return json({
      generated_at: new Date().toISOString(),
      about:
        'AEBC attendance database, read-only. Times in marked_at are UTC instants; ' +
        'the church reads them in America/New_York. A record with no marked_at was ' +
        'entered after the fact and has no real arrival time. Dates are the service date.',
      hint: 'Add ?table=<name> to fetch one table instead of all of them.',
      counts: Object.fromEntries(entries.map(([t, rows]) => [t, rows.length])),
      tables,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
}
