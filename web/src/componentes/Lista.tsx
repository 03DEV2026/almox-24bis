import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Coluna, Modulo } from '../modulos/tipos'
import { etapasDoModulo } from '../modulos/config'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { baixar, paraCSV, SITUACOES } from '../lib/formato'
import { etapasDo, useSessao } from '../lib/sessao'
import { Valor } from './Valor'

const POR_PAGINA = 60

// Monta a consulta com os filtros da tela (usada pela lista e pela exportação)
function consulta(m: Modulo, f: { busca: string; rapido: number; situacao: string; etapa: string; cancelados: boolean }, contar: boolean) {
  let q = supabase.from(m.visao).select('*', contar ? { count: 'exact' } : undefined)
  if (m.filtroFixo) q = q.match(m.filtroFixo)
  const rap = f.rapido >= 0 ? m.filtrosRapidos?.[f.rapido] : undefined
  if (rap) {
    for (const [k, v] of Object.entries(rap.aplicar)) q = v === null ? q.is(k, null) : q.eq(k, v as never)
    if (rap.situacoes?.length) q = q.in('situacao', rap.situacoes)
  }
  if (f.situacao) q = q.eq('situacao', f.situacao)
  if (f.etapa) q = q.eq('etapa', f.etapa)
  const temEtapa = Boolean(etapasDoModulo(m))
  if (temEtapa && !f.cancelados && f.situacao !== 'cancelado') q = q.eq('cancelado', false)
  const b = f.busca.trim().replace(/[,()%*"\\]/g, ' ').trim()
  if (b) q = q.or(m.buscaEm.map(c => `${c}.ilike."*${b}*"`).join(','))
  const ordem = m.ordem ?? (m.semCodigo ? { campo: m.colunas[0].campo, asc: true } : { campo: 'id', asc: false })
  return q.order(ordem.campo, { ascending: ordem.asc ?? false, nullsFirst: false }).order('id', { ascending: false })
}

export function Lista({ modulo, versao, onNovo }: { modulo: Modulo; versao: number; onNovo: () => void }) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const { etapas, podeEscrever } = useSessao()
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(1)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [buscaAtiva, setBuscaAtiva] = useState('')

  const filtros = {
    busca: buscaAtiva,
    rapido: Number(params.get('rapido') ?? modulo.rapidoPadrao ?? -1),
    situacao: params.get('situacao') ?? '',
    etapa: params.get('etapa') ?? '',
    cancelados: params.get('cancelados') === '1',
  }
  const chaveFiltros = JSON.stringify(filtros)
  const modEtapa = etapasDoModulo(modulo)
  const listaEtapas = useMemo(() => (modEtapa ? etapasDo(etapas, modEtapa) : []), [etapas, modEtapa])

  // a busca espera a pessoa parar de digitar
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca), 350)
    return () => clearTimeout(t)
  }, [busca])

  useEffect(() => {
    setPagina(1)
    setBusca('')
    setBuscaAtiva('')
  }, [modulo.chave])

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    consulta(modulo, JSON.parse(chaveFiltros), true)
      .range(0, pagina * POR_PAGINA - 1)
      .then(({ data, error, count }) => {
        if (!ativo) return
        setCarregando(false)
        if (error) return setErro(mensagemErro(error))
        setErro('')
        setLinhas(data ?? [])
        setTotal(count ?? 0)
      })
    return () => {
      ativo = false
    }
  }, [modulo, chaveFiltros, pagina, versao])

  const setFiltro = useCallback((k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
    setPagina(1)
  }, [params, setParams])

  const colunas: Coluna[] = [
    ...(modulo.semCodigo ? [] : [{ campo: 'codigo', titulo: 'Código' }]),
    ...modulo.colunas,
    ...(modEtapa
      ? [
          { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' as const },
          { campo: 'situacao', titulo: 'Situação', tipo: 'situacao' as const },
          { campo: 'prazo', titulo: 'Prazo', tipo: 'data' as const },
          { campo: 'dias_na_etapa', titulo: 'Dias na etapa', tipo: 'numero' as const },
        ]
      : []),
  ]

  async function exportar() {
    const { data, error } = await consulta(modulo, filtros, false).range(0, 4999)
    if (error) return setErro(mensagemErro(error))
    const cols = colunas.map(c => ({ campo: c.campo, titulo: c.titulo }))
    baixar(`${modulo.chave}-${new Date().toISOString().slice(0, 10)}.csv`, paraCSV(data ?? [], cols))
    supabase.rpc('registrar_evento', { p_tabela: modulo.tabela, p_id: null, p_acao: 'exportacao', p_observacao: `${data?.length ?? 0} linhas` })
  }

  return (
    <section className="lista">
      <div className="lista-topo">
        <div>
          <h1>{modulo.titulo}</h1>
          {modulo.descricao && <p className="discreto">{modulo.descricao}</p>}
        </div>
        <div className="acoes">
          <button className="botao" onClick={exportar} title="Exportar a lista filtrada (CSV, abre no Excel)">Exportar</button>
          {podeEscrever && !modulo.somenteLeitura && <button className="botao primario" onClick={onNovo}>+ Novo</button>}
        </div>
      </div>

      <div className="filtros">
        <input className="busca" placeholder="Buscar…" value={busca} onChange={e => setBusca(e.target.value)} />
        {modEtapa && (
          <>
            <select value={filtros.etapa} onChange={e => setFiltro('etapa', e.target.value)}>
              <option value="">Todas as etapas</option>
              {listaEtapas.map(e => <option key={e.codigo} value={e.codigo}>{e.nome}</option>)}
            </select>
            <select value={filtros.situacao} onChange={e => setFiltro('situacao', e.target.value)}>
              <option value="">Todas as situações</option>
              {Object.entries(SITUACOES).map(([k, s]) => <option key={k} value={k}>{s.nome}</option>)}
            </select>
            <label className="caixa">
              <input type="checkbox" checked={filtros.cancelados} onChange={e => setFiltro('cancelados', e.target.checked ? '1' : '')} />
              cancelados
            </label>
          </>
        )}
      </div>
      {modulo.filtrosRapidos && (
        <div className="rapidos">
          {modulo.filtrosRapidos.map((f, i) => (
            <button key={f.rotulo} className={`chip ${filtros.rapido === i ? 'ativo' : ''}`}
              onClick={() => setFiltro('rapido', filtros.rapido === i ? '-1' : String(i))}>{f.rotulo}</button>
          ))}
        </div>
      )}

      {erro && <p className="erro">{erro}</p>}
      <div className="tabela-rolagem">
        <table className="tabela">
          <thead>
            <tr>{colunas.map(c => <th key={c.campo} className={c.tipo === 'moeda' || c.tipo === 'numero' ? 'num' : ''}>{c.titulo}</th>)}</tr>
          </thead>
          <tbody>
            {linhas.map(l => (
              <tr key={l.id} className={l.cancelado ? 'cancelada' : ''} onClick={() => nav(`/${modulo.chave}/${l.id}${window.location.search}`)}>
                {colunas.map(c => <td key={c.campo} className={c.tipo === 'moeda' || c.tipo === 'numero' ? 'num' : ''}><Valor tipo={c.tipo} v={l[c.campo]} /></td>)}
              </tr>
            ))}
            {!carregando && linhas.length === 0 && (
              <tr><td colSpan={colunas.length} className="vazio">Nada encontrado com estes filtros.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="lista-rodape discreto">
        {carregando ? 'Carregando…' : `${linhas.length} de ${total}`}
        {linhas.length < total && <button className="botao" onClick={() => setPagina(p => p + 1)}>Mostrar mais</button>}
      </div>
    </section>
  )
}
