import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../state/store';
import { correctTypo } from '../../lib/search';

interface SearchAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSearch: (query: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

const RECENT_KEY = 'faltu:recent-searches';
const MAX_RECENT = 8;
const GROUP_LABEL: Record<string, string> = {
  typo: 'Did you mean',
  recent: 'Recent',
  category: 'Categories',
  store: 'Restaurants',
  product: 'Products',
};

function getRecentSearches(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveRecentSearch(query: string) {
  const recent = getRecentSearches().filter((r) => r !== query);
  recent.unshift(query);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
  } catch { /* noop */ }
}

function speechSupported(): boolean {
  return typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window);
}

export function SearchAutocomplete({ value, onChange, onSearch, placeholder, autoFocus }: SearchAutocompleteProps) {
  const [focused, setFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const [listening, setListening] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const products = useStore((s) => s.products ?? []);
  const stores = useStore((s) => s.stores ?? []);
  const categories = useStore((s) => s.categories ?? []);
  const mode = useStore((s) => s.serviceMode ?? 'grocery');

  useEffect(() => { setRecentSearches(getRecentSearches()); }, []);
  useEffect(() => { if (autoFocus) inputRef.current?.focus(); }, [autoFocus]);

  const typo = value.trim() ? correctTypo(value) : null;
  const q = value.trim().toLowerCase();

  const groups = useMemo(() => {
    if (!q) {
      return { recent: recentSearches, categories: categories.slice(0, 6), stores: [] as typeof stores, products: [] as typeof products };
    }
    return {
      recent: [] as string[],
      categories: categories.filter((c) => c.value.toLowerCase().includes(q)).slice(0, 4),
      stores: mode === 'restaurants'
        ? stores.filter((s) => String(s.name ?? '').toLowerCase().includes(q)).slice(0, 4)
        : [],
      products: products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6),
    };
  }, [q, recentSearches, categories, stores, products, mode]);

  const submit = useCallback((query: string) => {
    if (!query.trim()) return;
    saveRecentSearch(query.trim());
    setRecentSearches(getRecentSearches());
    onSearch(query.trim());
    setFocused(false);
    inputRef.current?.blur();
  }, [onSearch]);

  const flat = useMemo(() => {
    const items: { kind: string; label: string; action: () => void }[] = [];
    if (typo) items.push({ kind: 'typo', label: `Search “${typo}”`, action: () => submit(typo) });
    groups.recent.forEach((r) => items.push({ kind: 'recent', label: r, action: () => submit(r) }));
    groups.categories.forEach((c) => items.push({ kind: 'category', label: c.value, action: () => submit(c.value) }));
    groups.stores.forEach((s) => items.push({ kind: 'store', label: String(s.name), action: () => navigate(`/store/${s.id}`) }));
    groups.products.forEach((p) => items.push({ kind: 'product', label: p.name, action: () => submit(p.name) }));
    return items;
  }, [groups, typo, submit, navigate]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, flat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlight >= 0 && flat[highlight]) flat[highlight].action();
      else submit(value);
    } else if (e.key === 'Escape') {
      setFocused(false);
      inputRef.current?.blur();
    }
  };

  const startVoice = () => {
    const Ctor = (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition }).webkitSpeechRecognition
      ?? (window as unknown as { SpeechRecognition?: new () => SpeechRecognition }).SpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (ev: SpeechRecognitionEvent) => {
      const text = ev.results[0]?.[0]?.transcript ?? '';
      if (text) {
        onChange(text);
        submit(text);
      }
    };
    rec.start();
  };

  const showDropdown = focused && (flat.length > 0 || (!q && recentSearches.length === 0));

  return (
    <div style={{ position: 'relative', flex: 1 }} onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false);
    }}>
      <div className="search-field">
        <input
          ref={inputRef}
          id="search-autocomplete"
          name="search"
          className="search-field__input"
          type="search"
          value={value}
          onChange={(e) => { onChange(e.target.value); setHighlight(-1); }}
          onFocus={() => setFocused(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder ?? 'Search…'}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls="search-suggest"
          role="combobox"
        />
        {speechSupported() && (
          <button
            type="button"
            className="search-field__mic ghost"
            aria-label={listening ? 'Listening…' : 'Voice search'}
            aria-pressed={listening}
            onClick={startVoice}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </button>
        )}
        <button type="button" className="search-field__submit primary" onClick={() => submit(value)}>Search</button>
      </div>

      {showDropdown && (
        <div
          id="search-suggest"
          ref={listRef}
          role="listbox"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            marginTop: '.25rem',
            boxShadow: 'var(--shadow-md)',
            zIndex: 100,
            overflow: 'hidden',
            maxHeight: 360,
            overflowY: 'auto',
          }}
        >
          {flat.length === 0 && (
            <div className="search-suggest__empty">
              Type to search {mode === 'restaurants' ? 'restaurants or dishes' : 'products'}
            </div>
          )}
          {flat.map((item, i) => {
            const prev = flat[i - 1];
            const showHead = !prev || prev.kind !== item.kind;
            return (
              <div key={`${item.kind}-${item.label}-${i}`}>
                {showHead && (
                  <div className="search-suggest__head">
                    {GROUP_LABEL[item.kind] ?? item.kind}
                    {item.kind === 'recent' && (
                      <button
                        type="button"
                        className="ghost"
                        style={{ fontSize: '.7rem', marginLeft: 'auto' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          try { localStorage.removeItem(RECENT_KEY); } catch { /* noop */ }
                          setRecentSearches([]);
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className="search-suggest__item"
                  role="option"
                  aria-selected={i === highlight}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={item.action}
                >
                  {item.label}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface SpeechRecognition {
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEvent) => void) | null;
  start: () => void;
}
interface SpeechRecognitionEvent {
  results: { [i: number]: { [j: number]: { transcript: string } } };
}
