import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase, fetchAllRows } from '../lib/supabase';
import { formatTimestampDayET, minutesSinceMidnightET } from '../lib/dateUtils';
import { buildPeopleSearchHistory, rankPeople, type SearchAttendance } from '../lib/peopleSearch';
import type { Person, Gender } from '../types';

export type { SearchResult } from '../lib/peopleSearch';

export function usePeople(meetingId?: string, serviceDate?: string) {
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const peopleRef = useRef<Person[]>([]);
  const [attendanceHistory, setAttendanceHistory] = useState<SearchAttendance[]>([]);
  const searchHistory = useMemo(
    () => buildPeopleSearchHistory(attendanceHistory, serviceDate ?? formatTimestampDayET(new Date().toISOString()), meetingId),
    [attendanceHistory, meetingId, serviceDate],
  );

  useEffect(() => {
    async function load() {
      const [peopleRows, attendanceRows, cancellations] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase.from('people').select('*')
            .order('full_name').order('id').range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('attendance_records').select('person_id, meeting_id, date, marked_at')
            .order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('meeting_cancellations').select('meeting_id, date')
            .order('id').range(from, to)
        ),
      ]);

      const peopleData = peopleRows as unknown as Person[];
      setPeople(peopleData);
      peopleRef.current = peopleData;

      const cancelled = new Set(cancellations.map(row => `${row.meeting_id}:${row.date}`));
      setAttendanceHistory((attendanceRows as unknown as SearchAttendance[])
        .filter(row => !cancelled.has(`${row.meeting_id}:${row.date}`)));
      setLoading(false);
    }

    load();
  }, []);

  const searchPeople = useCallback(
    (query: string, markedIds: Set<string>) => {
      const now = new Date().toISOString();
      const arrivalMinutes = meetingId && serviceDate === formatTimestampDayET(now)
        ? minutesSinceMidnightET(now)
        : null;
      return rankPeople(peopleRef.current, query, markedIds, searchHistory, arrivalMinutes);
    },
    [meetingId, serviceDate, searchHistory],
  );

  const isDuplicate = useCallback((name: string, notes?: string): boolean => {
    const normalized = name.trim().toLowerCase();
    const normalizedNotes = notes?.trim().toLowerCase() || '';
    return peopleRef.current.some(
      p => p.full_name.toLowerCase() === normalized &&
           (p.notes?.toLowerCase() || '') === normalizedNotes
    );
  }, []);

  const addPerson = useCallback(
    async (fullName: string, notes?: string, gender?: Gender | null): Promise<Person | null> => {
      if (isDuplicate(fullName, notes)) return null;

      const { data, error } = await supabase
        .from('people')
        .insert({
          full_name: fullName.trim(),
          notes: notes?.trim() || null,
          gender: gender ?? null,
        })
        .select()
        .single();

      if (error || !data) return null;

      setPeople(prev => {
        const updated = [...prev, data].sort((a, b) =>
          a.full_name.localeCompare(b.full_name)
        );
        peopleRef.current = updated;
        return updated;
      });

      return data;
    },
    [isDuplicate]
  );

  return { people, loading, searchPeople, addPerson, isDuplicate };
}
