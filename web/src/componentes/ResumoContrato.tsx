import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, type Linha } from '../lib/supabase'
import { data, mes, moeda, moedaCurta } from '../lib/formato'

// Ficha do contrato: números do SIAFI em destaque e as faturas num quadro mês × unidade consumidora,
// como na planilha do fiscal de contrato. Cor da célula = andamento da fatura.

const corFatura = (f: Linha) => {
  if (f.etapa === 'paga') return 'ok'
  if (f.etapa === 'a_cargo_ht') return 'outro'
  if (f.vencimento && String(f.vencimento) < new Date().toISOString().slice(0, 10)) return 'falta'
  return 'exame'
}

export function FaturasContrato({ contrato, versao, onNovaFatura }: {
  contrato: Linha; versao: number; onNovaFatura?: () => void
}) {
  const nav = useNavigate()
  const [faturas, setFaturas] = useState<Linha[]>([])
  useEffect(() => {
    supabase.from('v_fatura').select('*').eq('contrato_id', contrato.id).eq('cancelado', false)
      .order('competencia', { ascending: true }).limit(1000)
      .then(({ data: d }) => setFaturas(d ?? []))
  }, [contrato.id, versao])

  const quadro = useMemo(() => {
    const ucs = [...new Set(faturas.map(f => String(f.unidade_consumidora ?? 'Sem UC')))].sort()
    const meses = [...new Set(faturas.filter(f => f.competencia).map(f => String(f.competencia).slice(0, 7)))].sort()
    const celula = (m: string, uc: string) =>
      faturas.filter(f => String(f.competencia ?? '').slice(0, 7) === m && String(f.unidade_consumidora ?? 'Sem UC') === uc)
    const totalUc = (uc: string) => faturas.filter(f => String(f.unidade_consumidora ?? 'Sem UC') === uc)
      .reduce((s, f) => s + Number(f.valor ?? 0), 0)
    return { ucs, meses, celula, totalUc }
  }, [faturas])

  const totalGeral = faturas.reduce((s, f) => s + Number(f.valor ?? 0), 0)

  return (
    <div className="bloco">
        <div className="bloco-topo">
          <h3>Faturas por mês <span className="discreto">({faturas.length})</span></h3>
          <div className="legenda-faturas">
            <span className="pilula cor-ok">Paga</span><span className="pilula cor-exame">Em andamento</span><span className="pilula cor-falta">Vencida</span><span className="pilula cor-outro">A cargo do HT</span>
            {onNovaFatura && <button className="botao pequeno" onClick={onNovaFatura}>+ Nova fatura</button>}
          </div>
        </div>
        {faturas.length === 0 ? <p className="discreto">Nenhuma fatura lançada.</p> : (
          <div className="quadro-rolagem">
            <table className="quadro-faturas">
              <thead>
                <tr><th>Mês</th>{quadro.ucs.map(uc => <th key={uc}>{uc}</th>)}</tr>
              </thead>
              <tbody>
                {quadro.meses.map(m => (
                  <tr key={m}>
                    <th>{mes(m + '-01')}</th>
                    {quadro.ucs.map(uc => {
                      const fs = quadro.celula(m, uc)
                      if (!fs.length) return <td key={uc} className="vazia">—</td>
                      return (
                        <td key={uc}>
                          {fs.map(f => (
                            <button key={f.id} className={`fatura cor-${corFatura(f)}`} onClick={() => nav(`/faturas/${f.id}`)}
                              title={`${f.codigo} · Nº ${f.numero ?? '—'} · ${moeda(f.valor)} · vence ${data(f.vencimento) || '—'} · ${f.etapa_nome} · NE ${f.ne ?? 'não informada'}`}>
                              {moedaCurta(f.valor)}
                            </button>
                          ))}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th>Total</th>{quadro.ucs.map(uc => <td key={uc}>{moeda(quadro.totalUc(uc))}</td>)}</tr>
                <tr className="geral"><th>Total geral</th><td colSpan={quadro.ucs.length}>{moeda(totalGeral)}</td></tr>
              </tfoot>
            </table>
          </div>
        )}
    </div>
  )
}

export function KpisContrato({ contrato }: { contrato: Linha }) {
  const empenhado = Number(contrato.empenhado ?? 0)
  const pago = Number(contrato.pago ?? 0)
  const pct = empenhado > 0 ? Math.min(100, Math.round((pago / empenhado) * 100)) : 0

  return (
    <div className="kpis">
      <div className="kpi"><span>Empenhado</span><strong>{moeda(empenhado)}</strong><small>{contrato.nes ?? 0} NE(s)</small></div>
      <div className="kpi ok"><span>Pago</span><strong>{moeda(pago)}</strong>
        <div className="barra" title={`${pct}% do empenhado`}><i style={{ width: `${pct}%` }} /></div><small>{pct}% do empenhado</small></div>
      <div className="kpi destaque"><span>A liquidar</span><strong>{moeda(contrato.a_liquidar)}</strong><small>saldo no SIAFI</small></div>
      <div className="kpi"><span>Faturado</span><strong>{moeda(contrato.faturado)}</strong>
        <small>{Number(contrato.faturas_abertas ?? 0) > 0 ? `${contrato.faturas_abertas} fatura(s) em aberto` : 'tudo pago'}</small></div>
    </div>
  )
}
