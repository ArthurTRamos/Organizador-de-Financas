/**
 * Propósito: Desenha os gráficos de despesas mensais com escalas D3.
 * Fluxo: No painel, transforma os totais do resumo da API em barras e rótulos legíveis.
 */

import { scaleBand, scaleLinear } from 'd3';
import type { Dashboard } from '../../shared/contracts.js';
import { formatMoney } from './format.js';

const chartWidth = 400;
const chartHeight = 124;

/**
 * Distribui as despesas mensais nas faixas de dias do painel.
 * @param props Faixas com limites em dias e totais em strings de centavos.
 * @returns Gráfico de barras com valores também disponíveis em texto.
 */
function DayChart({ ranges }: { ranges: Dashboard['byDayRange'] }) {
  const labels = ranges.map(({ fromDay, toDay }) => `${fromDay}–${toDay}`);
  // A escala usa aproximações numéricas, enquanto os rótulos usam os centavos exatos.
  const values = ranges.map(({ totalCents }) => Number(totalCents));
  const x = scaleBand(labels, [0, chartWidth]).padding(0.59);
  const maximum = Math.max(1, ...values);
  const y = scaleLinear([0, maximum], [chartHeight - 2, 8]);

  return (
    <section className="panel chart-panel" aria-labelledby="days-heading">
      <h2 id="days-heading">Movimentação do mês</h2>
      <p className="muted">Despesas por faixa de dias</p>
      <svg className="days-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} aria-hidden="true">
        {[0, 0.5, 1].map((step) => <line key={step} className="chart-grid" x1="0" x2={chartWidth} y1={y(maximum * step)} y2={y(maximum * step)} />)}
        {values.map((value, index) => value > 0 && (
          <rect
            className="day-bar" key={labels[index]} x={x(labels[index])} y={y(value)}
            width={x.bandwidth()} height={y(0) - y(value)} rx="4"
          />
        ))}
      </svg>
      <ul className="day-labels">
        {ranges.map(({ totalCents }, index) => (
          <li key={labels[index]}>
            <span>{labels[index]}</span>
            <strong>{formatMoney(totalCents)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Mostra a participação de cada categoria no total mensal.
 * @param props Subtotais por categoria e total do mês em strings de centavos.
 * @returns Barras proporcionais ao total de despesas e os respectivos valores.
 */
function CategoryChart({ categories, total }: { categories: Dashboard['byCategory']; total: string }) {
  const width = scaleLinear([0, Number(total)], [0, 100]);
  return (
    <section className="panel chart-panel" aria-labelledby="category-heading">
      <h2 id="category-heading">Despesas por categoria</h2>
      <p className="muted">Participação no total do mês</p>
      <ul className="category-bars">
        {categories.map(({ id, name, totalCents }) => (
          <li key={id}>
            <div className="category-bar-label"><span>{name}</span><strong>{formatMoney(totalCents)}</strong></div>
            <div className="category-track" aria-hidden="true">
              <div className="category-fill" style={{ width: `${width(Number(totalCents))}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Reúne as visualizações mensais por faixa de dias e categoria.
 * @param props Resumo mensal com os totais e agrupamentos da API.
 * @returns Seção responsiva com os dois gráficos.
 */
export function ExpenseCharts({ dashboard }: { dashboard: Dashboard }) {
  return (
    <div className="chart-layout">
      <DayChart ranges={dashboard.byDayRange} />
      <CategoryChart categories={dashboard.byCategory} total={dashboard.totalCents} />
    </div>
  );
}
