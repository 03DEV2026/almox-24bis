import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, type Linha } from '../lib/supabase'
import { MODULOS } from '../modulos/config'
import { Situacao, Valor } from '../componentes/Valor'
import { useSessao } from '../lib/sessao'

// Módulos do painel, na ordem do fluxo
const CARTOES = ['requisicoes', 'empenhos', 'epc', 'entregas', 'trem', 'carga', 'pedidos', 'liquidacao', 'faturas']

function Pendencias({ chave, titulo }: { chave: string; titulo: string }) {
  const m = MODULOS.find(x => x.chave === chave)!
  const nav = useNavigate()
  const [linhas, setLinhas] = useState<Linha[]>([])
  useEffect(() => {
    supabase.from(m.visao).select('*').eq('cancelado', false).in('situacao', ['atrasado', 'atencao'])
      .order('prazo', { ascending: true }).limit(8)
      .then(({ data }) => setLinhas(data ?? []))
  }, [m])
  if (linhas.length === 0) return null
  return (
    <div className="bloco">
      <div className="bloco-topo">
        <h3>{titulo}</h3>
        <Link to={`/${chave}?situacao=atrasado`} className="discreto">ver todos</Link>
      </div>
      <table className="tabela compacta">
        <tbody>
          {linhas.map(l => (
            <tr key={l.id} onClick={() => nav(`/${chave}/${l.id}`)}>
              <td><strong>{l.codigo}</strong></td>
              <td>{l[m.colunas[0].campo]}</td>
              <td>{l.etapa_nome}</td>
              <td><Valor tipo="data" v={l.prazo} /></td>
              <td><Situacao valor={l.situacao} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Hoje() {
  const { usuario } = useSessao()
  const [contagem, setContagem] = useState<Record<string, Linha>>({})
  useEffect(() => {
    supabase.from('v_hoje').select('*').then(({ data }) => {
      const mapa: Record<string, Linha> = {}
      for (const r of data ?? []) mapa[r.modulo] = r
      setContagem(mapa)
    })
  }, [])

  return (
    <section>
      <h1>Hoje</h1>
      <p className="discreto">Bom serviço, {usuario?.posto_grad ? `${usuario.posto_grad} ` : ''}{usuario?.nome}. O que está aberto, atrasado ou vencendo em cada módulo:</p>
      <div className="cartoes">
        {CARTOES.map(chave => {
          const m = MODULOS.find(x => x.chave === chave)!
          const c = contagem[m.etapas ?? m.tabela] ?? {}
          return (
            <Link key={chave} to={`/${chave}`} className="cartao-num">
              <span className="rotulo">{m.titulo}</span>
              <strong>{c.abertos ?? 0}</strong>
              <span className="discreto">abertos</span>
              <span className="cartao-alertas">
                {c.atrasados > 0 && <span className="selo vermelho">{c.atrasados} atrasados</span>}
                {c.atencao > 0 && <span className="selo amarelo">{c.atencao} vencendo</span>}
              </span>
            </Link>
          )
        })}
      </div>
      <div className="duas-colunas">
        <Pendencias chave="empenhos" titulo="Empenhos atrasados ou vencendo" />
        <Pendencias chave="entregas" titulo="Entregas paradas" />
        <Pendencias chave="trem" titulo="TREMs no prazo final ou atrasados" />
        <Pendencias chave="liquidacao" titulo="Liquidações paradas" />
        <Pendencias chave="requisicoes" titulo="Requisições paradas" />
        <Pendencias chave="faturas" titulo="Faturas a vencer" />
      </div>
    </section>
  )
}
