import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp } from 'lucide-react'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { emLotes, lerRelatorio, type Relatorio } from '../lib/siafi'
import { moeda } from '../lib/formato'

const ROTULOS_SALDOS: Record<string, string> = {
  linhas: 'Linhas lidas', nes: 'Empenhos no planilhão', atualizados: 'Empenhos atualizados',
  nao_encontrados: 'Empenhos que não estão no sistema (não importados)',
  almox_com_saldo: 'Almox: com saldo a liquidar (em acompanhamento)', almox_a_pagar: 'Almox: liquidados aguardando pagamento',
  almox_pagos: 'Almox: totalmente pagos (finalizados)', pendencias: 'Pendências para conferir',
}

const ROTULOS_ITENS: Record<string, string> = {
  linhas: 'Itens lidos (já somadas inclusões, reforços e anulações)', empenhos: 'Empenhos abertos que receberam itens',
  itens_novos: 'Itens incluídos', itens_atualizados: 'Itens atualizados',
  ignorados_pagos_ou_anulados: 'Ignorados: empenho pago, anulado ou zerado', ignorados_servico: 'Ignorados: serviço (não é material)',
  ignorados_alimentacao: 'Ignorados: consumo de alimentação', ignorados_saude: 'Ignorados: consumo de saúde',
  ignorados_item_anulado: 'Ignorados: item totalmente anulado', ignorados_sem_ne: 'Ignorados: NE que não está no sistema',
}

const ROTULOS: Record<string, string> = {
  linhas: 'Linhas lidas', atualizados: 'Empenhos atualizados', novos: 'Empenhos novos (fora do controle do almox)',
  ug_definida: 'Empenhos das planilhas que ganharam a UG', anuladas_agora: 'Passaram a anuladas (canceladas no SIAFI)',
  fornecedores_novos: 'Fornecedores novos', pendencias: 'Pendências para conferir',
}

// Importação dos relatórios do SIAFI ("Nota de Empenho" e planilhão de saldos). O arquivo é lido
// no navegador; só as linhas vão para o banco, que reconhece, atualiza e inclui os empenhos.
export function ImportarSiafi() {
  const [rel, setRel] = useState<Relatorio | null>(null)
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState('')
  const [progresso, setProgresso] = useState<string>('')
  const [resultado, setResultado] = useState<Record<string, number> | null>(null)
  const [foraSiafi, setForaSiafi] = useState<Linha[]>([])

  async function escolher(arquivo?: File) {
    setErro(''); setResultado(null); setRel(null); setForaSiafi([])
    if (!arquivo) return
    setNome(arquivo.name)
    try {
      setRel(await lerRelatorio(arquivo))
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function importar() {
    if (!rel) return
    const lotes: unknown[][] = rel.tipo === 'ne' ? emLotes(rel.linhas) : rel.tipo === 'saldos' ? emLotes(rel.linhas) : emLotes(rel.linhas)
    const funcao = { ne: 'importar_siafi_ne', saldos: 'importar_siafi_saldos', itens: 'importar_siafi_itens' }[rel.tipo]
    const total: Record<string, number> = {}
    for (let i = 0; i < lotes.length; i++) {
      setProgresso(`Enviando lote ${i + 1} de ${lotes.length}…`)
      const { data, error } = await supabase.rpc(funcao, rel.tipo === 'itens' ? { p_itens: lotes[i] } : { p_linhas: lotes[i] })
      if (error) {
        setProgresso('')
        return setErro(`Lote ${i + 1}: ${mensagemErro(error)}. Os lotes anteriores já foram gravados; pode importar de novo, sem duplicar.`)
      }
      for (const [k, v] of Object.entries(data as Record<string, number>)) total[k] = (total[k] ?? 0) + v
    }
    setProgresso('')
    setResultado(total)
    if (rel.tipo === 'ne') {
      const { data } = await supabase.from('v_empenho_fora_siafi').select('*').order('codigo')
      setForaSiafi(data ?? [])
    }
  }

  const linhas = rel?.linhas ?? null
  const ignoradas = rel?.ignoradas ?? 0
  const ugs = linhas ? [...new Set(linhas.map(l => l.ug))].sort() : []
  const canceladas = rel?.tipo === 'ne' ? rel.linhas.filter(l => /CANCEL/i.test(l.situacao ?? '')).length : 0
  const nes = linhas ? new Set(linhas.map(l => `${l.ug}/${l.codigo}`)).size : 0
  const soma = (k: 'a_liquidar' | 'em_liquidacao' | 'liquidado' | 'pago') =>
    rel?.tipo === 'saldos' ? rel.linhas.reduce((s, l) => s + l[k], 0) : 0
  const rotulos = rel?.tipo === 'saldos' ? ROTULOS_SALDOS : rel?.tipo === 'itens' ? ROTULOS_ITENS : ROTULOS

  return (
    <section className="importar">
      <h1>Importar SIAFI</h1>
      <p className="discreto">
        Aceita dois relatórios do SIAFI (.xlsx), reconhecidos pelo cabeçalho. Pode importar o mesmo arquivo mais de uma vez: nada é duplicado.
      </p>
      <ul className="discreto">
        <li><strong>Nota de Empenho</strong>: o SIAFI manda em valor, emissão, favorecido, ND e situação. Empenhos novos entram como
          fora do controle do almox e sem prazo; marque os que forem do almox na ficha.</li>
        <li><strong>Planilhão de saldos</strong> (A_LIQUIDAR, EM_LIQUIDACAO, LIQUIDADO, PAGO): atualiza a liquidação dos empenhos que já
          existem. Fica em acompanhamento só quem tem saldo a liquidar; o totalmente pago vira <strong>Paga</strong> (finalizado).</li>
        <li><strong>Itens das NEs</strong> (NR ITEM, OPERACAO, QUANTIDADE…; o .xls do SIAFI também serve): inclui os itens nos empenhos
          abertos. Permanente: todos. Consumo: fora alimentação e saúde. Pagos, anulados e serviços ficam sem itens.</li>
      </ul>

      <label className="arquivo">
        <FileUp size={20} />
        <span>{nome || 'Escolher arquivo do SIAFI…'}</span>
        <input type="file" accept=".xlsx,.xls,.html,.htm" onChange={e => escolher(e.target.files?.[0])} />
      </label>

      {erro && <p className="erro">{erro}</p>}

      {rel && linhas && !resultado && (
        <div className="bloco">
          <p className="discreto">{{ ne: 'Relatório Nota de Empenho', saldos: 'Planilhão de saldos de liquidação', itens: 'Itens das notas de empenho' }[rel.tipo]}</p>
          {rel.tipo === 'itens' ? (
            <>
              <p>
                <strong>{rel.operacoes}</strong> operações · <strong>{linhas.length}</strong> itens · <strong>{nes}</strong> empenhos · UGs {ugs.join(', ')}
                {ignoradas > 0 && <span className="discreto"> · {ignoradas} linhas sem NE/item ignoradas</span>}
              </p>
              <p className="discreto">O sistema aplica a regra e grava só os itens de empenhos abertos.</p>
            </>
          ) : rel.tipo === 'ne' ? (
            <>
              <p>
                <strong>{linhas.length}</strong> empenhos lidos · UGs {ugs.join(', ')} · {canceladas} cancelados no SIAFI
                {ignoradas > 0 && <span className="discreto"> · {ignoradas} linhas sem número de NE ignoradas</span>}
              </p>
              <p className="discreto">Valor total ativo: {moeda(rel.linhas.filter(l => !/CANCEL/i.test(l.situacao ?? '')).reduce((s, l) => s + l.valor, 0))}</p>
            </>
          ) : (
            <>
              <p>
                <strong>{linhas.length}</strong> linhas · <strong>{nes}</strong> empenhos · UGs {ugs.join(', ')}
                {ignoradas > 0 && <span className="discreto"> · {ignoradas} linhas sem número de NE ignoradas</span>}
              </p>
              <p className="discreto">
                A liquidar {moeda(soma('a_liquidar'))} · Em liquidação {moeda(soma('em_liquidacao'))} · Liquidado a pagar {moeda(soma('liquidado'))} · Pago {moeda(soma('pago'))}
              </p>
            </>
          )}
          <button className="botao primario" disabled={Boolean(progresso)} onClick={importar}>
            {progresso || (rel.tipo === 'ne' ? `Importar ${linhas.length} empenhos` : rel.tipo === 'saldos' ? `Atualizar saldos de ${nes} empenhos` : `Incluir itens nos empenhos abertos`)}
          </button>
        </div>
      )}

      {resultado && (
        <div className="bloco">
          <h3>Importação concluída</h3>
          <table className="tabela compacta resumo">
            <tbody>
              {Object.entries(rotulos).map(([k, r]) => (
                <tr key={k}><td>{r}</td><td className="num">{resultado[k] ?? 0}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="discreto">
            As pendências aparecem nos comentários de cada empenho.{' '}
            {rel?.tipo !== 'ne'
              ? <Link to="/empenhos">Ver empenhos em acompanhamento</Link>
              : <Link to="/empenhos?rapido=1">Ver empenhos de outras seções</Link>}.
          </p>
          {foraSiafi.length > 0 && (
            <>
              <h3>Empenhos do almox que não estão no relatório ({foraSiafi.length})</h3>
              <p className="discreto">Número digitado errado na planilha antiga, NE de outro ano, ou registro que representa várias NEs. Abra e corrija.</p>
              <table className="tabela compacta">
                <thead><tr><th>NE</th><th>Fornecedor</th><th className="num">Valor</th><th>Etapa</th></tr></thead>
                <tbody>
                  {foraSiafi.map(f => (
                    <tr key={f.id} onClick={() => window.location.assign(`/empenhos/${f.id}`)}>
                      <td>{f.codigo}</td><td>{f.fornecedor}</td><td className="num">{moeda(f.valor)}</td><td>{f.etapa_nome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </section>
  )
}
