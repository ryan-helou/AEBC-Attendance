import { useState, useRef, useCallback, useEffect, type KeyboardEvent } from 'react';
import type { SearchResult } from '../hooks/usePeople';
import type { Person } from '../types';
import SuggestionList from './SuggestionList';
import './AttendanceInput.css';

interface AttendanceInputProps {
  searchPeople: (query: string, markedIds: Set<string>) => SearchResult[];
  markedPersonIds: Set<string>;
  onMark: (person: Person) => Promise<boolean>;
  onAddNew: (name: string) => void;
  onQueryChange?: (query: string) => void;
}

interface CrossItem {
  id: number;
  left: number;
  size: number;
  delay: number;
  duration: number;
  wobble: number;
}

export default function AttendanceInput({
  searchPeople,
  markedPersonIds,
  onMark,
  onAddNew,
  onQueryChange,
}: AttendanceInputProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [showDropdown, setShowDropdown] = useState(false);
  const [flash, setFlash] = useState(false);
  const [crosses, setCrosses] = useState<CrossItem[]>([]);
  const [lebrons, setLebrons] = useState<CrossItem[]>([]);
  const [sixtySevenItems, setSixtySevenItems] = useState<CrossItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const crossTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lebronTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sixtySevenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Redirect keystrokes to the input even when it's not focused
  useEffect(() => {
    function handleGlobalKeyDown(e: globalThis.KeyboardEvent) {
      if (inputRef.current && document.activeElement !== inputRef.current) {
        // Don't steal focus from other inputs, textareas, or contenteditable elements
        const tag = (document.activeElement as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement as HTMLElement)?.isContentEditable) return;
        // Ignore modifier-only keys and shortcuts
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          inputRef.current.focus();
        }
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  function triggerCrossShower() {
    if (crossTimerRef.current) clearTimeout(crossTimerRef.current);
    const newCrosses: CrossItem[] = Array.from({ length: 80 }, (_, i) => ({
      id: i,
      left: 5 + Math.random() * 90,
      size: 1.4 + Math.random() * 2.8,
      delay: Math.random() * 2,
      duration: 3.5 + Math.random() * 2,
      wobble: (Math.random() - 0.5) * 60,
    }));
    setCrosses(newCrosses);
    crossTimerRef.current = setTimeout(() => setCrosses([]), 7000);
  }

  const updateResults = useCallback(
    (q: string) => {
      const r = searchPeople(q, markedPersonIds);
      setResults(r);
      setHighlightedIndex(0);
      setShowDropdown(q.trim().length > 0);
    },
    [searchPeople, markedPersonIds]
  );

  function triggerLebronShower() {
    if (lebronTimerRef.current) clearTimeout(lebronTimerRef.current);
    const items: CrossItem[] = Array.from({ length: 60 }, (_, i) => ({
      id: i,
      left: 5 + Math.random() * 90,
      size: 5 + Math.random() * 8,
      delay: Math.random() * 2,
      duration: 3 + Math.random() * 2.5,
      wobble: (Math.random() - 0.5) * 60,
    }));
    setLebrons(items);
    lebronTimerRef.current = setTimeout(() => setLebrons([]), 7000);
  }

  function triggerSixtySevenShower() {
    if (sixtySevenTimerRef.current) clearTimeout(sixtySevenTimerRef.current);
    const items: CrossItem[] = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      left: 5 + Math.random() * 90,
      size: 2 + Math.random() * 3,
      delay: Math.random() * 2,
      duration: 3.5 + Math.random() * 2,
      wobble: (Math.random() - 0.5) * 70,
    }));
    setSixtySevenItems(items);
    sixtySevenTimerRef.current = setTimeout(() => setSixtySevenItems([]), 7000);
  }

  function handleChange(value: string) {
    if (value.toLowerCase() === 'amen') {
      triggerCrossShower();
      setQuery('');
      setResults([]);
      setShowDropdown(false);
      return;
    }
    if (value.toLowerCase() === 'lebron') {
      triggerLebronShower();
      setQuery('');
      setResults([]);
      setShowDropdown(false);
      return;
    }
    if (value === '67') {
      triggerSixtySevenShower();
      setQuery('');
      setResults([]);
      setShowDropdown(false);
      return;
    }
    setQuery(value);
    updateResults(value);
    onQueryChange?.(value);
  }

  async function selectPerson(result: SearchResult) {
    if (result.alreadyMarked) return;

    const success = await onMark(result.person);
    setQuery('');
    setResults([]);
    setShowDropdown(false);
    onQueryChange?.('');
    inputRef.current?.focus();

    if (success) {
      setFlash(true);
      setTimeout(() => setFlash(false), 600);
    }
  }

  function handleAddNew() {
    onAddNew(query.trim());
    setQuery('');
    setResults([]);
    setShowDropdown(false);
    onQueryChange?.('');
  }

  function handleKeyDown(e: KeyboardEvent) {
    const totalItems = results.length + (query.trim().length > 0 ? 1 : 0);

    if (e.key === 'Tab' && showDropdown && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const nextIndex = highlightedIndex + (e.shiftKey ? -1 : 1);
      // At either end, let Tab move focus out of the search field.
      if (nextIndex >= 0 && nextIndex < results.length) {
        e.preventDefault();
        setHighlightedIndex(nextIndex);
      }
      return;
    }

    if (!showDropdown || totalItems === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev + 1) % totalItems);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev - 1 + totalItems) % totalItems);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex < results.length) {
        const result = results[highlightedIndex];
        if (!result.alreadyMarked) {
          selectPerson(result);
        }
      } else {
        handleAddNew();
      }
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    }
  }

  return (
    <>
      {crosses.length > 0 && (
        <div className="cross-shower-overlay" aria-hidden="true">
          {crosses.map(c => (
            <span
              key={c.id}
              className="cross-item"
              style={{
                left: `${c.left}%`,
                fontSize: `${c.size}rem`,
                animationDelay: `${c.delay}s`,
                animationDuration: `${c.duration}s`,
                '--wobble': `${c.wobble}px`,
              } as React.CSSProperties}
            >
              ✝
            </span>
          ))}
        </div>
      )}
      {lebrons.length > 0 && (
        <div className="cross-shower-overlay" aria-hidden="true">
          {lebrons.map(l => (
            <img
              key={l.id}
              className="lebron-item"
              src="/lebron.png"
              alt=""
              style={{
                left: `${l.left}%`,
                width: `${l.size}rem`,
                animationDelay: `${l.delay}s`,
                animationDuration: `${l.duration}s`,
                '--wobble': `${l.wobble}px`,
              } as React.CSSProperties}
            />
          ))}
        </div>
      )}
      {sixtySevenItems.length > 0 && (
        <div className="cross-shower-overlay" aria-hidden="true">
          {sixtySevenItems.map(item => (
            <span
              key={item.id}
              className="sixty-seven-item"
              style={{
                left: `${item.left}%`,
                fontSize: `${item.size}rem`,
                animationDelay: `${item.delay}s`,
                animationDuration: `${item.duration}s`,
                '--wobble': `${item.wobble}px`,
              } as React.CSSProperties}
            >
              67
            </span>
          ))}
        </div>
      )}
      <form
        className={'attendance-input-wrapper' + (flash ? ' flash' : '')}
        role="search"
        aria-label="Check-in"
        autoComplete="off"
        onSubmit={e => e.preventDefault()}
      >
        <input
          ref={inputRef}
          type="search"
          className="attendance-input"
          aria-label="Search attendance directory"
          placeholder="Type a name..."
          value={query}
          onChange={e => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (query.trim()) updateResults(query);
          }}
          onBlur={() => setShowDropdown(false)}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        {showDropdown && (
          <SuggestionList
            results={results}
            highlightedIndex={highlightedIndex}
            onSelect={selectPerson}
            query={query}
            onAddNew={handleAddNew}
          />
        )}
      </form>
    </>
  );
}
