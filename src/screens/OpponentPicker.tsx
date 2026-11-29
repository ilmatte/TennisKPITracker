import { useId, useState, type KeyboardEvent } from 'react';
import { capitalizeWords, opponentInitials, opponentNameKey } from '../features/opponents/opponents';
import { opponentDetails, type OpponentDraft, type ResolvedOpponent } from '../features/opponents/opponentDraft';
import { searchOpponents, type OpponentRow } from '../features/opponents/useOpponentRows';
import { fitpRankingCode } from '../features/players/fitpRankings';
import { fitpRankingValue } from '../features/players/useFitpRankings';
import type { FitpRanking } from '../types';
import { FitpRankingOptions } from './FitpRankingOptions';
import { PlusIcon, SelectBox } from './CreationScreen';

const SearchIcon = ({ size = 22, color = '#0B2A5B' }: { size?: number; color?: string }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>;

/** "Avversario" field of the wizard's step 2 (mockups in src/screens/anagrafica-avversari/mockup). Controlled by the
 *  wizard through `draft`; nothing is written until the match is saved. */
export function OpponentPicker({ resolved, rows, rankings, onChange }: {
  resolved: ResolvedOpponent;
  rows: readonly OpponentRow[] | undefined;
  rankings: readonly FitpRanking[];
  onChange: (draft: OpponentDraft) => void;
}) {
  const { draft } = resolved;
  const idPrefix = useId();
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rankingEditor, setRankingEditor] = useState<{ value: number | null } | null>(null);
  const active = (rows ?? []).filter(row => !row.opponent.deleted);
  const code = (rankingId: number | null) => fitpRankingCode(rankingId, rankings);

  function select(row: OpponentRow) {
    setRankingEditor(null);
    onChange({ ...draft, mode: 'selected', selectedId: row.opponent.id, rankingOverride: undefined });
  }

  if (resolved.draft.mode === 'selected' && resolved.row) {
    const { row, baseRankingId, rankingId } = resolved;
    const updated = draft.rankingOverride !== undefined && draft.rankingOverride !== baseRankingId;
    return <div className="cw-field">
      <div className="cw-field-heading">
        <span className="cw-label" id={`${idPrefix}-label`}>Avversario</span>
        <button type="button" className="cw-link op-link" onClick={() => {
          setRankingEditor(null);
          setActiveIndex(-1);
          onChange({ ...draft, mode: 'search', query: '', selectedId: null, rankingOverride: undefined });
        }}>Cambia avversario</button>
      </div>
      <div className="op-chosen" role="group" aria-labelledby={`${idPrefix}-label`}>
        <div className="op-chosen-head">
          <span className="op-avatar op-avatar-dark" aria-hidden="true">{opponentInitials(row.opponent.name)}</span>
          <span className="op-text"><strong>{row.opponent.name}</strong><small>{opponentDetails(row)}</small></span>
          <svg className="op-check" width="26" height="26" viewBox="0 0 24 24" aria-label="Avversario scelto" role="img"><circle cx="12" cy="12" r="11" fill="#1FA64A" /><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
        {rankingEditor
          ? <div className="op-ranking-editor">
            <label htmlFor="classifica-avversario">Nuova classifica (attuale {code(baseRankingId) || 'non indicata'})</label>
            <div className="op-ranking-editor-row">
              <SelectBox id="classifica-avversario" value={rankingEditor.value ?? ''} onChange={value => setRankingEditor({ value: fitpRankingValue(value) })}>
                <FitpRankingOptions rankings={rankings} value={rankingEditor.value} />
              </SelectBox>
              <button type="button" className="op-button op-button-light" onClick={() => setRankingEditor(null)}>Annulla</button>
              <button type="button" className="op-button op-button-dark" onClick={() => {
                onChange({ ...draft, rankingOverride: rankingEditor.value === baseRankingId ? undefined : rankingEditor.value });
                setRankingEditor(null);
              }}>Salva</button>
            </div>
            <p className="op-note">Aggiorna la scheda dell'avversario e vale per questa partita. Le partite già giocate mantengono la classifica di allora.</p>
          </div>
          : <div className="op-ranking">
            <div className="op-ranking-value">
              <span className="cw-label">Classifica</span>
              <span className="op-ranking-chips">
                <span className="op-chip">{code(rankingId) || 'Non indicata'}</span>
                {updated && <span className="op-updated">Aggiornata da {code(baseRankingId) || 'non indicata'}</span>}
              </span>
            </div>
            <button type="button" className="op-button op-button-outline" onClick={() => setRankingEditor({ value: rankingId })}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#17488F" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
              Modifica
            </button>
          </div>}
      </div>
    </div>;
  }

  if (resolved.draft.mode === 'new') {
    const key = opponentNameKey(draft.newName);
    const duplicate = key ? active.find(row => opponentNameKey(row.opponent.name) === key) : undefined;
    return <div className="cw-field">
      <div className="cw-field-heading">
        <span className="cw-label">Avversario</span>
        <button type="button" className="cw-link op-link" onClick={() => {
          setActiveIndex(-1);
          onChange({ ...draft, mode: 'search', query: draft.newName.trim() });
        }}><SearchIcon size={18} color="#17488F" />Cerca tra i salvati</button>
      </div>
      <div className="op-new" role="group" aria-labelledby={`${idPrefix}-new`}>
        <strong id={`${idPrefix}-new`}>Nuovo avversario</strong>
        <div className="cw-field">
          <label htmlFor="avversario-nome">Nome e cognome</label>
          <input id="avversario-nome" className="cw-input" type="text" autoComplete="off" value={draft.newName}
            onChange={event => onChange({ ...draft, newName: event.target.value })} />
        </div>
        {duplicate && <div className="op-duplicate" role="status">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8A5A00" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5L2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.3" /></svg>
          <span>{duplicate.opponent.name}{code(duplicate.opponent.ranking_id) ? ` (${code(duplicate.opponent.ranking_id)})` : ''} è già tra i tuoi avversari.</span>
          <button type="button" className="op-button op-button-dark" onClick={() => select(duplicate)}>Usa questo</button>
        </div>}
        <div className="cw-row">
          <div className="cw-field">
            <label htmlFor="avversario-club">Club (facolt.)</label>
            <input id="avversario-club" className="cw-input op-input-light" type="text" placeholder="Es. TC Brera" value={draft.newClub}
              onChange={event => onChange({ ...draft, newClub: event.target.value })} />
          </div>
          <div className="cw-field op-field-ranking">
            <label htmlFor="classifica-avversario">Classifica</label>
            <SelectBox id="classifica-avversario" value={draft.newRankingId ?? ''} onChange={value => onChange({ ...draft, newRankingId: fitpRankingValue(value) })}>
              <FitpRankingOptions rankings={rankings} value={draft.newRankingId} />
            </SelectBox>
          </div>
        </div>
        <p className="op-new-note">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4D6B12" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></svg>
          <span>Quando salvi la partita viene aggiunto all'anagrafica avversari: la prossima volta lo trovi cercandolo.</span>
        </p>
      </div>
    </div>;
  }

  // Search.
  const query = draft.query.trim();
  const results = query ? searchOpponents(active, query) : active.slice(0, 3);
  const createLabel = query ? `Crea «${query}» come nuovo avversario` : 'Nuovo avversario';
  const optionCount = results.length + 1;
  const listId = `${idPrefix}-list`;
  const optionId = (index: number) => `${idPrefix}-option-${index}`;
  const current = activeIndex >= 0 && activeIndex < optionCount ? activeIndex : -1;
  const createNew = () => {
    setActiveIndex(-1);
    onChange({ ...draft, mode: 'new', newName: capitalizeWords(query), newClub: '', newRankingId: null });
  };
  const choose = (index: number) => index < results.length ? select(results[index]) : createNew();

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current + step + optionCount) % optionCount);
    } else if (event.key === 'Enter' && current >= 0) {
      event.preventDefault();
      choose(current);
    } else if (event.key === 'Escape' && draft.query) {
      event.preventDefault();
      onChange({ ...draft, query: '' });
    }
  }

  return <div className="cw-field">
    <label htmlFor="avversario">Avversario</label>
    <div className="op-search">
      <div className="op-search-field">
        <SearchIcon />
        <input id="avversario" className="op-search-input" type="text" role="combobox" autoComplete="off"
          aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          placeholder="Cerca per nome o club" value={draft.query} onKeyDown={onKeyDown}
          onChange={event => { setActiveIndex(-1); onChange({ ...draft, query: event.target.value }); }} />
        {draft.query && <button type="button" className="op-clear" aria-label="Cancella la ricerca"
          onClick={() => { setActiveIndex(-1); onChange({ ...draft, query: '' }); }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0B2A5B" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>}
      </div>
      {(query || active.length > 0) && <div className="op-list-label" id={`${listId}-label`}>
        {query ? `Risultati · ${results.length}` : `Recenti · ${active.length} ${active.length === 1 ? 'salvato' : 'salvati'}`}
      </div>}
      {query && !results.length && <p className="op-empty">Nessun avversario salvato corrisponde a «{query}»</p>}
      <div className="op-options" role="listbox" id={listId} aria-label="Avversari salvati">
        {results.map((row, index) => <div key={row.opponent.id} id={optionId(index)} role="option" aria-selected={current === index}
          className={`op-option${current === index ? ' active' : ''}`} onMouseDown={event => event.preventDefault()} onClick={() => select(row)}>
          <span className="op-avatar" aria-hidden="true">{opponentInitials(row.opponent.name)}</span>
          <span className="op-text"><strong>{row.opponent.name}</strong><small>{opponentDetails(row)}</small></span>
          {code(row.opponent.ranking_id) && <span className="op-badge">{code(row.opponent.ranking_id)}</span>}
        </div>)}
        <div id={optionId(results.length)} role="option" aria-selected={current === results.length}
          className={`op-option op-create${current === results.length ? ' active' : ''}`}
          onMouseDown={event => event.preventDefault()} onClick={createNew}>
          <span className="op-avatar op-avatar-dashed" aria-hidden="true"><PlusIcon size={22} color="#0B2A5B" /></span>
          <span className="op-create-label">{createLabel}</span>
        </div>
      </div>
    </div>
    <p className="op-hint">Gli avversari che aggiungi restano nella tua anagrafica e sono condivisi con i Collaboratori.</p>
  </div>;
}
