import './PointContext.css';
import type { ReactNode } from 'react';
import type { PointContext } from '../types';

const attackIcon = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 19L19 5M11 5h8v8" /></svg>;
const defenseIcon = <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" /></svg>;

/** "CONTESTO · facoltativo · prima dell'esito": two large chips, one at a time, removed by touching it again. The chip
 *  is chosen BEFORE the outcome, because touching the outcome saves the point with the chosen context. */
export function ContextChips({ value, onChange, disabled = false, variant }: {
  value: PointContext | null;
  onChange: (next: PointContext | null) => void;
  disabled?: boolean;
  /** sheet: inside the gesture outcome sheet; panel: on the classic screen. */
  variant: 'sheet' | 'panel';
}) {
  const chip = (context: PointContext, label: string, icon: ReactNode) => {
    const on = value === context;
    return <button type="button" className={`pc-chip${on ? ' on' : ''}`} aria-pressed={on} disabled={disabled}
      onClick={() => onChange(on ? null : context)}>
      {icon}{label}
    </button>;
  };
  return <div className={`pc-context ${variant}`}>
    <div className="pc-head"><span className="pc-label">CONTESTO</span><span className="pc-note">facoltativo · prima dell’esito</span></div>
    <div className="pc-chips" role="group" aria-label="Contesto del punto">
      {chip('attack', 'In attacco', attackIcon)}
      {chip('defense', 'In difesa', defenseIcon)}
    </div>
  </div>;
}
