import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import type { Person, Gender } from '../types';
import { DataSkeleton } from '../components/Skeleton';
import SegmentedControl from '../components/SegmentedControl';
import ConfirmDialog from '../components/ConfirmDialog';
import { useEscapeBack } from '../hooks/useEscapeBack';
import { useScrolledDown } from '../hooks/useScrolledDown';
import '../components/AddPersonModal.css';
import './DataPage.css';

export default function DataPage() {
  const navigate = useNavigate();
  useEscapeBack();
  const scrolled = useScrolledDown();
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<{ full_name: string; notes: string; gender: Gender | null }>({ full_name: '', notes: '', gender: null });
  const [saving, setSaving] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [missingGenderOnly, setMissingGenderOnly] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [mergeSelected, setMergeSelected] = useState<string[]>([]);
  const [mergeKeepId, setMergeKeepId] = useState<string | null>(null);
  const [mergeSearch, setMergeSearch] = useState('');
  const [merging, setMerging] = useState(false);

  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('people')
        .select('*')
        .order('full_name');

      if (data) setPeople(data);
      setLoading(false);
    }
    load();
  }, []);

  function startEdit(person: Person) {
    setEditingId(person.id);
    setEditValues({
      full_name: person.full_name,
      notes: person.notes || '',
      gender: person.gender ?? null,
    });
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function saveEdit(id: string) {
    const person = people.find(p => p.id === id);
    const fullName = editValues.full_name.trim();
    const notes = editValues.notes.trim() || null;
    if (!person || !fullName) return;

    const nameChanged = person.full_name.trim() !== fullName;
    const notesChanged = (person.notes?.trim() || null) !== notes;
    const identityChanged =
      person.full_name.trim().toLowerCase() !== fullName.toLowerCase() ||
      (person.notes?.trim().toLowerCase() || '') !== (notes?.toLowerCase() || '');
    const nameExists = identityChanged && people.some(
      p => p.id !== id &&
           p.full_name.trim().toLowerCase() === fullName.toLowerCase() &&
           (p.notes?.trim().toLowerCase() || '') === (notes?.toLowerCase() || '')
    );
    if (nameExists) {
      alert('A person with this name and notes already exists.');
      return;
    }
    const changes: Partial<Pick<Person, 'full_name' | 'notes' | 'gender'>> = {};
    if (nameChanged) changes.full_name = fullName;
    if (notesChanged) changes.notes = notes;
    if ((person.gender ?? null) !== editValues.gender) changes.gender = editValues.gender;
    if (Object.keys(changes).length === 0) {
      setEditingId(null);
      return;
    }

    setSaving(true);
    const { error } = await supabase
      .from('people')
      .update(changes)
      .eq('id', id);

    if (!error) {
      setPeople(prev =>
        prev
          .map(p =>
            p.id === id ? { ...p, ...changes } : p
          )
          .sort((a, b) => a.full_name.localeCompare(b.full_name))
      );
      setEditingId(null);
    }

    setSaving(false);
  }

  async function confirmDelete() {
    if (!deleteId) return;
    const { error } = await supabase.from('people').delete().eq('id', deleteId);
    if (!error) {
      setPeople(prev => prev.filter(p => p.id !== deleteId));
    }
    setDeleteId(null);
  }

  function closeMerge() {
    setShowMerge(false);
    setMergeSelected([]);
    setMergeKeepId(null);
    setMergeSearch('');
  }

  function toggleMergeSelect(id: string) {
    setMergeSelected(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= 2) return prev;
      return [...prev, id];
    });
    setMergeKeepId(null);
  }

  async function executeMerge() {
    if (mergeSelected.length !== 2 || !mergeKeepId) return;
    const loserId = mergeSelected.find(id => id !== mergeKeepId)!;
    const keeperId = mergeKeepId;
    setMerging(true);

    const { data: keeperRecords } = await supabase
      .from('attendance_records').select('meeting_id, date').eq('person_id', keeperId);
    const keeperSet = new Set(
      (keeperRecords ?? []).map((r: Record<string, string>) => `${r.meeting_id}|${r.date}`)
    );

    const { data: loserRecords } = await supabase
      .from('attendance_records').select('id, meeting_id, date').eq('person_id', loserId);
    const conflictIds = (loserRecords ?? [])
      .filter((r: Record<string, string>) => keeperSet.has(`${r.meeting_id}|${r.date}`))
      .map((r: Record<string, string>) => r.id);

    if (conflictIds.length > 0) {
      await supabase.from('attendance_records').delete().in('id', conflictIds);
    }
    await supabase.from('attendance_records').update({ person_id: keeperId }).eq('person_id', loserId);
    await supabase.from('people').delete().eq('id', loserId);

    setPeople(prev => prev.filter(p => p.id !== loserId));
    closeMerge();
    setMerging(false);
  }

  async function handleImport() {
    const names = importText
      .split(',')
      .map(n => n.trim())
      .filter(n => n.length > 0);

    if (names.length === 0) return;
    setImporting(true);
    setImportStatus('');

    const existingNames = new Set(people.map(p => p.full_name.toLowerCase()));
    const unique = [...new Set(names)].filter(n => !existingNames.has(n.toLowerCase()));

    if (unique.length === 0) {
      setImportStatus('All names already exist.');
      setImporting(false);
      return;
    }

    const rows = unique.map(name => ({ full_name: name }));
    const { data, error } = await supabase
      .from('people')
      .insert(rows)
      .select();

    if (!error && data) {
      setPeople(prev =>
        [...prev, ...data].sort((a, b) => a.full_name.localeCompare(b.full_name))
      );
      const skipped = names.length - unique.length;
      setImportStatus(
        `Added ${data.length} people${skipped > 0 ? `, skipped ${skipped} duplicate${skipped > 1 ? 's' : ''}` : ''}.`
      );
      setImportText('');
    }

    setImporting(false);
  }

  const missingGenderCount = people.filter(p => p.gender == null).length;

  const filtered = people.filter(p => {
    if (missingGenderOnly && p.gender != null) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.full_name.toLowerCase().includes(q) ||
        (p.notes ?? '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (loading) return <DataSkeleton />;

  return (
    <div className="data-page">
      <div className={`data-header${scrolled ? ' header-compact' : ''}`}>
        <button className="back-btn" onClick={() => navigate('/')}>
          &larr;
        </button>
        <h1>All People ({people.length})</h1>
        <div className="header-btn-group">
          <button className="import-toggle-btn" onClick={() => setShowMerge(true)}>
            Merge
          </button>
          <button className="import-toggle-btn" onClick={() => setShowImport(v => !v)}>
            {showImport ? 'Cancel' : 'Import'}
          </button>
        </div>
      </div>

      <div className="data-body">
      <div className="data-search-wrapper">
        <input
          className="data-search"
          type="text"
          placeholder="Search by name..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {search && (
          <button className="data-search-clear" onClick={() => setSearch('')}>
            &times;
          </button>
        )}
      </div>

      {missingGenderCount > 0 && (
        <button
          className={`gender-banner${missingGenderOnly ? ' gender-banner-active' : ''}`}
          onClick={() => setMissingGenderOnly(v => !v)}
        >
          <span className="gender-banner-text">
            <strong>{missingGenderCount}</strong> {missingGenderCount === 1 ? 'person needs' : 'people need'} their gender set
          </span>
          <span className="gender-banner-action">
            {missingGenderOnly ? 'Show all' : 'Show only these'}
          </span>
        </button>
      )}

      {showImport && (
        <div className="import-section">
          <textarea
            className="import-textarea"
            value={importText}
            onChange={e => setImportText(e.target.value)}
            placeholder="Enter names separated by commas, e.g. John Smith, Jane Doe, Mark Wilson"
            rows={3}
          />
          <button
            className="import-submit-btn"
            onClick={handleImport}
            disabled={importing || !importText.trim()}
          >
            {importing ? 'Adding...' : 'Add All'}
          </button>
          {importStatus && <p className="import-status">{importStatus}</p>}
        </div>
      )}

      <div className="data-table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Name</th>
              <th>Notes</th>
              <th>Gender</th>
              <th className="col-action"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((person, i) => (
              <tr key={person.id} className={person.gender == null ? 'row-missing-gender' : ''}>
                <td className="col-num">{i + 1}</td>

                {editingId === person.id ? (
                  <>
                    <td>
                      <input
                        className="data-edit-input"
                        value={editValues.full_name}
                        onChange={e => setEditValues(v => ({ ...v, full_name: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') saveEdit(person.id); else if (e.key === 'Escape') cancelEdit(); }}
                        autoFocus
                      />
                    </td>
                    <td>
                      <input
                        className="data-edit-input"
                        value={editValues.notes}
                        onChange={e => setEditValues(v => ({ ...v, notes: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') saveEdit(person.id); else if (e.key === 'Escape') cancelEdit(); }}
                        placeholder="Notes"
                      />
                    </td>
                    <td>
                      <SegmentedControl
                        ariaLabel="Gender"
                        value={editValues.gender ?? ''}
                        options={[
                          { value: '', label: '—' },
                          { value: 'male', label: 'Male' },
                          { value: 'female', label: 'Female' },
                        ]}
                        onChange={v => setEditValues(values => ({ ...values, gender: (v || null) as Gender | null }))}
                      />
                    </td>
                    <td className="col-action">
                      <button
                        className="data-save-btn"
                        onClick={() => saveEdit(person.id)}
                        disabled={saving}
                      >
                        Save
                      </button>
                      <button className="data-cancel-btn" onClick={cancelEdit}>
                        Cancel
                      </button>
                    </td>
                  </>
                ) : (
                  <>
                    <td>
                      <span className="person-link" onClick={() => navigate(`/person/${person.id}`)}>
                        {person.full_name}
                      </span>
                    </td>
                    <td className="data-secondary">{person.notes || '—'}</td>
                    <td className="data-secondary">
                      {person.gender === 'male' ? 'Male'
                        : person.gender === 'female' ? 'Female'
                        : <span className="gender-missing-pill">Not set</span>}
                    </td>
                    <td className="col-action">
                      <button className="data-edit-btn" onClick={() => startEdit(person)}>
                        Edit
                      </button>
                      <button className="data-delete-btn" onClick={() => setDeleteId(person.id)}>
                        Delete
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {deleteId && (
        <ConfirmDialog
          message="Are you sure you want to delete this person?"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteId(null)}
        />
      )}

      {showMerge && (() => {
        const filtered = people.filter(p =>
          p.full_name.toLowerCase().includes(mergeSearch.toLowerCase())
        );
        const twoSelected = mergeSelected.length === 2;
        return (
          <div className="modal-overlay" onMouseDown={closeMerge}>
            <div className="modal-card merge-modal" onMouseDown={e => e.stopPropagation()}>
              <h2>Merge People</h2>
              <p className="merge-subtitle">Select 2 people to merge{twoSelected ? ' — keep which name?' : ''}.</p>
              {!twoSelected && (
                <input
                  className="merge-search-input"
                  type="text"
                  placeholder="Search…"
                  value={mergeSearch}
                  onChange={e => setMergeSearch(e.target.value)}
                  autoFocus
                />
              )}
              {!twoSelected ? (
                <ul className="merge-list">
                  {filtered.map(p => (
                    <li
                      key={p.id}
                      className={`merge-list-item${mergeSelected.includes(p.id) ? ' merge-list-item-selected' : ''}`}
                      onClick={() => toggleMergeSelect(p.id)}
                    >
                      <span className="merge-check">{mergeSelected.includes(p.id) ? '✓' : ''}</span>
                      {p.full_name}
                    </li>
                  ))}
                  {filtered.length === 0 && <li className="merge-list-empty">No results</li>}
                </ul>
              ) : (
                <div className="merge-options">
                  {mergeSelected.map(id => {
                    const p = people.find(pp => pp.id === id)!;
                    return (
                      <button
                        key={id}
                        className={`merge-option${mergeKeepId === id ? ' merge-option-active' : ''}`}
                        onClick={() => setMergeKeepId(id)}
                      >
                        {p.full_name}
                      </button>
                    );
                  })}
                </div>
              )}
              {twoSelected && (
                <p className="merge-warning">All attendance records will be combined. The other person will be removed.</p>
              )}
              <div className="modal-actions">
                <button className="modal-cancel" onClick={twoSelected ? () => { setMergeSelected([]); setMergeKeepId(null); } : closeMerge}>
                  {twoSelected ? 'Back' : 'Cancel'}
                </button>
                {twoSelected && (
                  <button className="modal-save" onClick={executeMerge} disabled={merging || !mergeKeepId}>
                    {merging ? 'Merging…' : 'Merge'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      </div>
    </div>
  );
}
