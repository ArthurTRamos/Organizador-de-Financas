import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { PERIODS } from '../../shared/contracts.js';
import type { Period } from '../../shared/contracts.js';
import { adjacentPeriod, periodBounds } from '../../shared/periods.js';
import { formatPeriod, periodSelectionDate } from './format.js';

const periodLabels: Record<Period, string> = { day: 'Dia', week: 'Semana', month: 'Mês', year: 'Ano' };
const monthNames = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });
const monthOptions = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, '0'),
  name: monthNames.format(new Date(Date.UTC(2000, index, 1))),
}));
/**
 * Oferece troca de granularidade e navegação direta ou por intervalos adjacentes.
 * @param props Período, data de referência e callbacks de navegação.
 * @returns Controles do período e rótulo de seu intervalo civil.
 */
export function PeriodSelector({ period, date, onPeriodChange, onDateChange }: PeriodSelection) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectionError, setSelectionError] = useState(false);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const bounds = periodBounds(period, date);
  const previous = adjacentPeriod(bounds, -1);
  const next = adjacentPeriod(bounds, 1);
  const usesDate = period === 'day' || period === 'week';

  /**
   * Aplica a data do seletor e devolve o foco ao controle do período.
   * @param event Envio do formulário de seleção direta.
   */
  function selectDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const selected = periodSelectionDate(period, {
      date: String(fields.get('date') ?? ''),
      year: String(fields.get('year') ?? ''),
      month: String(fields.get('month') ?? ''),
    });
    if (!selected) {
      setSelectionError(true);
      return;
    }
    onDateChange(selected);
    setPickerOpen(false);
    pickerButton.current?.focus();
  }

  return (
    <>
      <div className="period-options" role="group" aria-label="Agrupamento">
        {PERIODS.map((option) => (
          <button key={option} type="button" aria-pressed={option === period}
            onClick={() => { setSelectionError(false); onPeriodChange(option); }}>{periodLabels[option]}</button>
        ))}
      </div>
      <div className="period-navigation" role="group" aria-label="Período do resumo">
        <button type="button" aria-label="Período anterior" disabled={!previous}
          onClick={() => previous && onDateChange(previous)}><span aria-hidden="true">‹</span></button>
        <button ref={pickerButton} type="button" className="period-label" aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? 'direct-period-picker' : undefined}
          aria-label={`Escolher período: ${formatPeriod(period, bounds)}`} onClick={() => {
            setSelectionError(false);
            setPickerOpen((open) => !open);
          }}><span>{formatPeriod(period, bounds)}</span> <span aria-hidden="true">▾</span></button>
        <button type="button" aria-label="Próximo período" disabled={!next}
          onClick={() => next && onDateChange(next)}><span aria-hidden="true">›</span></button>
      </div>
      {pickerOpen && (
        <form key={`${period}:${date}`} id="direct-period-picker" className="panel period-picker" aria-label="Escolher período"
          onSubmit={selectDate} onChange={() => setSelectionError(false)}>
          {usesDate ? (
            <label className="field">{period === 'week' ? 'Data na semana' : 'Data'}
              <input name="date" type="date" defaultValue={date} min="0001-01-01" max="9999-12-31" required />
            </label>
          ) : (
            <>
              {period === 'month' && (
                <div className="field">
                  <label htmlFor="picker-month">Mês</label>
                  <select id="picker-month" name="month" defaultValue={date.slice(5, 7)}>
                    {monthOptions.map(({ value, name }) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </div>
              )}
              <label className="field">Ano
                <input name="year" type="number" min="1" max="9999" step="1" defaultValue={Number(date.slice(0, 4))} required />
              </label>
            </>
          )}
          <button type="submit" className="button primary">Aplicar período</button>
          {selectionError && <p className="field-error" role="alert">Selecione um período válido.</p>}
        </form>
      )}
    </>
  );
}

export interface PeriodSelection {
  period: Period;
  date: string;
  onPeriodChange: (period: Period) => void;
  onDateChange: (date: string) => void;
}
