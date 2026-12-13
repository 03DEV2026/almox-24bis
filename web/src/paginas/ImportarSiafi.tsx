import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FileUp } from 'lucide-react'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { emLotes, lerRelatorio, type LinhaSiafi } from '../lib/siafi'
import { moeda } from '../lib/formato'

const ROTULOS: Record<string, string> = {
  linhas: 'Linhas lidas', atualizados: 'Empenhos atualizados', novos: 'Empenhos novos (fora do controle do almox)',
  ug_definida: 'Empenhos das planilhas que ganharam a UG', anuladas_agora: 'Passaram a anuladas (canceladas no SIAFI)',
  fornecedores_novos: 'Fornecedores novos', pendencias: 'Pendências para conferir',
}

// Importação do relatório "Nota de Empenho" do SIAFI. O arquivo é lido no navegador;
// só as linhas vão para o banco, que reconhece, atualiza e inclui os empenhos.
export function ImportarSiafi() {
  const [linhas, setLinhas] = useState<LinhaSiafi[] | null>(null)
  const [ignoradas, setIgnoradas] = useState(0)
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState('')
  const [progresso, setProgresso] = useState<string>('')
  const [resultado, setResultado] = useState<Record<string, number> | null>(null)
  const [foraSiafi, setForaSiafi] = useState<Linha[]>([])

  async function escolher(arquivo?: File) {
    setErro(''); setResultado(null); setLinhas(null); setForaSiafi([])
    if (!arquivo) return
    setNome(arquivo.name)
    try {
      const r = await lerRelatorio(arquivo)
      setLinhas(r.linhas)
      setIgnoradas(r.ignoradas)
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function importar() {
    if (!linhas) return
    const lotes = emLotes(linhas)
    const total: Record<string, number> = {}
    for (let i = 0; i < lotes.length; i++) {
      setProgresso(`Enviando lote ${i + 1} de ${lotes.length}…`)
      const { data, error } = await supabase.rpc('importar_siafi_ne', { p_linhas: lotes[i] })
      if (error) {
        setProgresso('')
        return setErro(`Lote ${i + 1}: ${mensagemErro(error)}. Os lotes anteriores já foram gravados; pode importar de novo, sem duplicar.`)
      }
      for (const [k, v] of Object.entries(data as Record<string, number>)) total[k] = (total[k] ?? 0) + v
    }
    setProgresso('')
    setResultado(total)
    const { data } = await supabase.from('v_empenho_fora_siafi').select('*').order('codigo')
    setForaSiafi(data ?? [])
  }

  const ugs = linhas ? [...new Set(linhas.map(l => l.ug))].sort() : []
  const canceladas = linhas?.filter(l => /CANCEL/i.test(l.situacao ?? '')).length ?? 0

  return (
    <section className="importar">
      <h1>Importar SIAFI</h1>
      <p className="discreto">
        Relatório "Nota de Empenho" exportado do SIAFI (.xlsx). O SIAFI manda em valor, emissão, favorecido, ND e situação.
        Empenhos que ainda não estão no sistema entram como <strong>fora do controle do almox</strong> e sem prazo; marque os que
        forem do almox na ficha. Pode importar o mesmo relatório mais de uma vez: nada é duplicado.
      </p>

      <label className="arquivo">
        <FileUp size={20} />
        <span>{nome || 'Escolher arquivo do SIAFI…'}</span>
        <input type="file" accept=".xlsx" onChange={e => escolher(e.target.files?.[0])} />
      </label>

      {erro && <p className="erro">{erro}</p>}

      {linhas && !resultado && (
        <div className="bloco">
          <p>
            <strong>{linhas.length}</strong> empenhos lidos · UGs {ugs.join(', ')} · {canceladas} cancelados no SIAFI
            {ignoradas > 0 && <span className="discreto"> · {ignoradas} linhas sem número de NE ignoradas</span>}
          </p>
          <p className="discreto">Valor total ativo: {moeda(linhas.filter(l => !/CANCEL/i.test(l.situacao ?? '')).reduce((s, l) => s + l.valor, 0))}</p>
          <button className="botao primario" disabled={Boolean(progresso)} onClick={importar}>
            {progresso || `Importar ${linhas.length} empenhos`}
          </button>
        </div>
      )}

      {resultado && (
        <div className="bloco">
          <h3>Importação concluída</h3>
          <table className="tabela compacta resumo">
            <tbody>
              {Object.entries(ROTULOS).map(([k, r]) => (
                <tr key={k}><td>{r}</td><td className="num">{resultado[k] ?? 0}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="discreto">
            As pendências aparecem nos comentários de cada empenho. <Link to="/empenhos?rapido=1">Ver empenhos de outras seções</Link>.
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
