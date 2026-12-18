/**
 * Propósito: Desenha gráficos de entradas e despesas com escalas D3.
 * Fluxo: No painel, transforma os agrupamentos filtrados da API em barras e valores legíveis.
 */

import { max, scaleBand, scaleLinear } from 'd3';
import type { Period, PeriodSummary } from '../../shared/contracts.js';
import { formatBucket, formatMoney } from './format.js';

const chartWidth = 400;
const baseline = 112;
const chartHeight = 132;
const series = [
  { key: 'incomeCents', kind: 'income', label: 'Entradas' },
  { key: 'expenseCents', kind: 'expense', label: 'Despesas' },
] as const;

/**
 * Distribui as entradas e despesas em duas séries de barras.
 * @param props Período ativo e agrupamentos filtrados, com totais em strings de centavos.
 * @returns Gráfico e tabela com os valores exatos de cada faixa.
 */
function MovementChart({ period, buckets }: { period: Period; buckets: PeriodSummary['byPeriod'] }) {
  const x = scaleBand(buckets.map(({ startDate }) => startDate), [0, chartWidth]).padding(0.3);
  const seriesX = scaleBand(series.map(({ key }) => key), [0, Math.min(x.bandwidth(), 64)]).padding(0.12);
  // As escalas recebem números. A tabela usa as strings exatas devolvidas pela API.
  const maximum = max(buckets, (bucket) => Math.max(Number(bucket.incomeCents), Number(bucket.expenseCents))) ?? 0;
  const y = scaleLinear([0, Math.max(1, maximum)], [baseline, 8]);

  return (
    <section className="panel chart-panel" aria-labelledby="movements-heading">
      <h2 id="movements-heading">Movimentação do período</h2>
      <ul className="chart-legend">
        {series.map(({ kind, label }) => <li key={kind}><span className={kind} aria-hidden="true" />{label}</li>)}
      </ul>
      <svg className="days-chart" viewBox={`0 0 ${chartWidth} ${chartHeight}`} aria-hidden="true">
        {[0, 0.5, 1].map((step) => (
          <line key={step} className="chart-grid" x1={0} x2={chartWidth}
            y1={y(Math.max(1, maximum) * step)} y2={y(Math.max(1, maximum) * step)} />
        ))}
        {buckets.map((bucket) => {
          const center = (x(bucket.startDate) ?? 0) + x.bandwidth() / 2;
          return (
            <g key={bucket.startDate}>
              {series.map(({ key, kind }) => (
                bucket[key] !== '0' && (
                  <rect key={key} className={`movement-bar ${kind}`}
                    x={center - Math.min(x.bandwidth(), 64) / 2 + (seriesX(key) ?? 0)} y={y(Number(bucket[key]))}
                    width={seriesX.bandwidth()} height={baseline - y(Number(bucket[key]))} rx="2" />
                )
              ))}
              <text className="bucket-label" x={center} y={baseline + 14} textAnchor="middle">{formatBucket(period, bucket)}</text>
            </g>
          );
        })}
      </svg>
      <table className="chart-values" aria-label="Valores por período">
        <thead><tr><th scope="col">Faixa</th><th scope="col">Entradas</th><th scope="col">Despesas</th></tr></thead>
        <tbody>
          {buckets.map((bucket) => (
            <tr key={bucket.startDate}>
              <th scope="row">{formatBucket(period, bucket)}</th>
              <td>{formatMoney(bucket.incomeCents)}</td>
              <td>{formatMoney(bucket.expenseCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * Mostra a participação de cada categoria no conjunto exibido.
 * @param props Subtotais por categoria em strings de centavos.
 * @returns Barras proporcionais com rótulo, tipo e valor.
 */
function CategoryChart({ categories }: { categories: PeriodSummary['byCategory'] }) {
  const total = categories.reduce((sum, { totalCents }) => sum + Number(totalCents), 0);
  const width = scaleLinear([0, Math.max(1, total)], [0, 100]);
  return (
    <section className="panel chart-panel" aria-labelledby="category-heading">
      <h2 id="category-heading">Lançamentos por categoria</h2>
      <p className="muted">Participação no total exibido</p>
      <ul className="category-bars">
        {categories.map(({ id, name, kind, totalCents }) => (
          <li key={id}>
            <div className="category-bar-label">
              <span>{name} <small className="muted">· {kind === 'income' ? 'Entrada' : 'Despesa'}</small></span>
              <strong>{formatMoney(totalCents)}</strong>
            </div>
            <div className="category-track" aria-hidden="true">
              <div className={`category-fill ${kind}`} style={{ width: `${width(Number(totalCents))}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Reúne as visualizações dos agrupamentos de data e categoria.
 * @param props Resumo com os agrupamentos filtrados da API.
 * @returns Seção responsiva com os dois gráficos.
 */
export function DashboardCharts({ dashboard }: { dashboard: PeriodSummary }) {
  return (
    <div className="chart-layout">
      <MovementChart period={dashboard.period} buckets={dashboard.byPeriod} />
      <CategoryChart categories={dashboard.byCategory} />
    </div>
  );
}
