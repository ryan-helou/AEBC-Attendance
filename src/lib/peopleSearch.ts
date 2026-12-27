import { formatTimestampDayET, minutesSinceMidnightET, shiftDate } from './dateUtils';
import type { AttendanceRecord, Person } from '../types';

export interface SearchResult {
  person: Person;
  alreadyMarked: boolean;
  notesMatch: boolean;
}

const RECENT_WINDOW_DAYS = 60;

// Search aliases: maps keywords to person names they should match
const SEARCH_ALIASES: Record<string, string[]> = {
  'phil wickham': ['jona safadi'],
  'phil': ['jona safadi'],
  'wickham': ['jona safadi'],
};

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

function fuzzyScore(name: string, query: string): number {
  const words = name.split(/\s+/);
  let best = Infinity;
  for (const word of words) {
    // Compare against word prefix of same length as query
    const prefix = word.substring(0, query.length);
    best = Math.min(best, levenshtein(prefix, query));
    // Also check full word if query is longer
    if (query.length >= word.length) {
      best = Math.min(best, levenshtein(word, query));
    }
  }
  // Allow 1 typo for queries 3-5 chars, 2 typos for 6+
  const maxDist = query.length >= 6 ? 2 : query.length >= 3 ? 1 : 0;
  if (best <= maxDist && best > 0) return 40 - best * 5;
  return 0;
}

function aliasScore(person: Person, query: string): number {
  const q = query;
  const name = person.full_name.toLowerCase();

  for (const [keyword, targets] of Object.entries(SEARCH_ALIASES)) {
    if (keyword.startsWith(q) || q.startsWith(keyword)) {
      if (targets.some(t => name.includes(t))) return 85;
    }
  }
  return 0;
}

function scorePerson(person: Person, query: string): number {
  const name = person.full_name.toLowerCase();
  const q = query;

  if (name === q) return 100;
  const notes = person.notes?.trim().toLowerCase();
  if (notes === q) return 95;
  if (name.startsWith(q)) return 90;

  const alias = aliasScore(person, q);
  if (alias > 0) return alias;

  const words = name.split(/\s+/);
  for (const word of words) {
    if (word.startsWith(q)) return 80;
  }

  if (name.includes(q)) return 70;

  if (notes?.includes(q)) return 50;

  const fuzzy = fuzzyScore(name, q);
  if (fuzzy > 0) return fuzzy;

  return 0;
}

export type SearchAttendance = Pick<AttendanceRecord, 'person_id' | 'meeting_id' | 'date' | 'marked_at'>;

interface PersonSearchHistory {
  recent: number;
  total: number;
  ministryWeight: number;
  arrivals: number[];
}

/** Build priors from past services only, including when editing historical attendance. */
export function buildPeopleSearchHistory(rows: SearchAttendance[], serviceDate: string, meetingId?: string) {
  const since = shiftDate(serviceDate, -RECENT_WINDOW_DAYS);
  const serviceDates = [...new Set(rows
    .filter(row => row.meeting_id === meetingId && row.date < serviceDate)
    .map(row => row.date))].sort().slice(-8);
  const serviceWeights = new Map(serviceDates.map((date, index) => [date, 1 + index / 7]));
  const history = new Map<string, PersonSearchHistory>();

  for (const row of rows) {
    if (row.date >= serviceDate) continue;
    let person = history.get(row.person_id);
    if (!person) {
      person = { recent: 0, total: 0, ministryWeight: 0, arrivals: [] };
      history.set(row.person_id, person);
    }
    person.total++;
    if (row.date >= since) person.recent++;

    const weight = row.meeting_id === meetingId ? serviceWeights.get(row.date) : undefined;
    if (weight === undefined) continue;
    person.ministryWeight += weight;

    // Backfilled check-ins can carry a timestamp from the day they were entered.
    const arrival = minutesSinceMidnightET(row.marked_at);
    if (arrival !== null && row.marked_at && formatTimestampDayET(row.marked_at) === row.date) {
      person.arrivals.push(arrival);
    }
  }
  return history;
}

function arrivalAffinity(arrivals: number[], now: number | null): number {
  if (now === null || arrivals.length < 3) return 0;
  const nearby = arrivals.reduce((sum, arrival) => sum + Math.max(0, 1 - Math.abs(arrival - now) / 45), 0);
  return nearby / arrivals.length;
}

export function rankPeople(
  people: Person[],
  query: string,
  markedIds: Set<string>,
  history: Map<string, PersonSearchHistory>,
  arrivalMinutes: number | null,
): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results = people.flatMap(person => {
    const score = scorePerson(person, q);
    if (!score) return [];
    const past = history.get(person.id);
    return [{
      person,
      score,
      alreadyMarked: markedIds.has(person.id),
      notesMatch: score === 50 || score === 95,
      // Arrival time can contribute at most the weight of one older visit.
      expected: past ? past.ministryWeight + arrivalAffinity(past.arrivals, arrivalMinutes) : 0,
      recent: past?.recent ?? 0,
      total: past?.total ?? 0,
    }];
  });

  results.sort((a, b) =>
    // Exact names and aliases are useful even if the person is already present.
    Number(b.score >= 95) - Number(a.score >= 95) ||
    Number(b.score >= 50) - Number(a.score >= 50) ||
    Number(a.alreadyMarked) - Number(b.alreadyMarked) ||
    b.score - a.score ||
    b.expected - a.expected ||
    b.recent - a.recent ||
    b.total - a.total ||
    a.person.full_name.localeCompare(b.person.full_name)
  );

  return results.slice(0, 20).map(({ person, alreadyMarked, notesMatch }) => ({ person, alreadyMarked, notesMatch }));
}
