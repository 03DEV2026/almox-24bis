import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, ArrowUpDown, X } from 'lucide-react'
import type { Coluna, Modulo } from '../modulos/tipos'
import { etapasDoModulo } from '../modulos/config'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { baixar, paraCSV, SITUACOES } from '../lib/formato'
import { etapasDo, useSessao } from '../lib/sessao'
import { Valor } from './Valor'

const POR_PAGINA = 60

// ---------- colunas ----------
export function colunasDaLista(modulo: Modulo): Coluna[] {
  const colunas = modulo.colunas.filter(c => !c.soFicha)
  if (modulo.colunasCompletas) return colunas
  const comEtapa = Boolean(etapasDoModulo(modulo))
  return [
    ...(modulo.semCodigo ? [] : [{ campo: 'codigo', titulo: 'Código' }]),
    ...colunas,
    ...(comEtapa
      ? [
          { campo: 'etapa_nome', titulo: 'Etapa', tipo: 'etapa' as const },
          { campo: 'situacao', titulo: 'Situação', tipo: 'situacao' as const },
          { campo: 'prazo', titulo: 'Prazo', tipo: 'data' as const },
          { campo: 'dias_na_etapa', titulo: 'Dias na etapa', tipo: 'numero' as const },
        ]
      : []),
  ]
}

// parâmetro da URL e coluna do banco usados pelo filtro de cada coluna
function campoFiltro(c: Coluna) {
  if (c.tipo === 'etapa') return 'etapa'
  if (c.tipo === 'situacao') return 'situacao'
  return c.campo
}
function chaveUrl(c: Coluna) {
  const f = campoFiltro(c)
  return f === 'etapa' || f === 'situacao' ? f : `f.${f}`
}
function larguraPadrao(c: Coluna) {
  if (c.largura) return c.largura
  switch (c.tipo) {
    case 'data': case 'mes': return 100
    case 'moeda': return 120
    case 'numero': case 'dias': return 72
    case 'etapa': return 128
    case 'situacao': return 104
    case 'sim_nao': return 80
    default: return c.campo === 'codigo' ? 128 : 170
  }
}
// a coluna de texto mais larga ocupa o espaço que sobra na tela (até alguém redimensioná-la)
function colunaFlexivel(cols: Coluna[]) {
  let melhor: Coluna | undefined
  for (const c of cols) if ((!c.tipo || c.tipo === 'texto') && (!melhor || larguraPadrao(c) > larguraPadrao(melhor))) melhor = c
  return melhor?.campo
}

// "1.234,50" → 1234.5
function numeroBr(t: string) {
  const s = t.trim().replace(/\s/g, '')
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
}

type Filtros = {
  busca: string
  rapido: number
  cancelados: boolean
  colunas: Record<string, string> // campo do banco → valor do filtro
  ordem: string // "campo" ou "-campo"; vazio = ordem padrão do módulo
}

// Monta a consulta com os filtros da tela (usada pela lista e pela exportação)
function consulta(m: Modulo, cols: Coluna[], f: Filtros, contar: boolean) {
  let q = supabase.from(m.visao).select('*', contar ? { count: 'exact' } : undefined)
  if (m.filtroFixo) q = q.match(m.filtroFixo)
  const rap = f.rapido >= 0 ? m.filtrosRapidos?.[f.rapido] : undefined
  if (rap) {
    for (const [k, v] of Object.entries(rap.aplicar)) q = v === null ? q.is(k, null) : q.eq(k, v as never)
    if (rap.situacoes?.length) q = q.in('situacao', rap.situacoes)
  }
  const temEtapa = Boolean(etapasDoModulo(m))
  if (temEtapa && !f.cancelados && f.colunas.situacao !== 'cancelado') q = q.eq('cancelado', false)

  for (const c of cols) {
    const campo = campoFiltro(c)
    const v = f.colunas[campo]
    if (!v) continue
    if (c.tipo === 'data' || c.tipo === 'mes') {
      // mês (AAAA-MM): do dia 1 até o dia 1 do mês seguinte
      const [a, mm] = v.split('-').map(Number)
      if (!a || !mm) continue
      const fim = mm === 12 ? `${a + 1}-01-01` : `${a}-${String(mm + 1).padStart(2, '0')}-01`
      q = q.gte(campo, `${v}-01`).lt(campo, fim)
    } else if (c.tipo === 'moeda' || c.tipo === 'numero' || c.tipo === 'dias') {
      const m2 = v.trim().match(/^(>=|<=|>|<|=)?\s*(-?[\d.,]+)$/)
      if (!m2) continue
      const n = numeroBr(m2[2])
      if (Number.isNaN(n)) continue
      const op = m2[1] ?? '='
      q = op === '>=' ? q.gte(campo, n) : op === '<=' ? q.lte(campo, n) : op === '>' ? q.gt(campo, n) : op === '<' ? q.lt(campo, n) : q.eq(campo, n)
    } else if (c.tipo === 'sim_nao') {
      q = q.eq(campo, v === 'sim')
    } else if (c.tipo === 'etapa' || c.tipo === 'situacao' || c.filtro === 'lista') {
      q = v === '∅' ? q.is(campo, null) : q.eq(campo, v)
    } else {
      const t = v.trim().replace(/[,()%*"\\]/g, ' ').trim()
      if (t) q = q.ilike(campo, `%${t}%`)
    }
  }

  const b = f.busca.trim().replace(/[,()%*"\\]/g, ' ').trim()
  if (b) q = q.or(m.buscaEm.map(c => `${c}.ilike."*${b}*"`).join(','))

  if (f.ordem) {
    const desc = f.ordem.startsWith('-')
    const campo = f.ordem.replace(/^-/, '')
    const col = cols.find(c => c.campo === campo)
    q = q.order(col?.ordenarPor ?? campo, { ascending: !desc, nullsFirst: false })
  } else {
    const ordem = m.ordem ?? (m.semCodigo ? { campo: m.colunas[0].campo, asc: true } : { campo: 'id', asc: false })
    q = q.order(ordem.campo, { ascending: ordem.asc ?? false, nullsFirst: false })
  }
  return q.order('id', { ascending: false })
}

// ---------- larguras guardadas por módulo ----------
const chaveLarguras = (m: string) => `almox24.larguras.${m}`
function lerLarguras(m: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(chaveLarguras(m)) ?? '{}')
  } catch {
    return {}
  }
}
function gravarLarguras(m: string, l: Record<string, number>) {
  try {
    localStorage.setItem(chaveLarguras(m), JSON.stringify(l))
  } catch {
    /* navegador sem armazenamento: só não lembra */
  }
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
  const [rascunho, setRascunho] = useState<Record<string, string>>({}) // texto digitado nos filtros de coluna
  const [opcoes, setOpcoes] = useState<Record<string, string[]>>({})
  const [larguras, setLarguras] = useState<Record<string, number>>(() => lerLarguras(modulo.chave))
  const rolagem = useRef<HTMLDivElement>(null)

  const colunas = useMemo(() => colunasDaLista(modulo), [modulo])
  const modEtapa = etapasDoModulo(modulo)
  const listaEtapas = useMemo(() => (modEtapa ? etapasDo(etapas, modEtapa) : []), [etapas, modEtapa])

  const filtros: Filtros = {
    busca: buscaAtiva,
    rapido: Number(params.get('rapido') ?? modulo.rapidoPadrao ?? -1),
    cancelados: params.get('cancelados') === '1',
    colunas: Object.fromEntries(colunas.map(c => [campoFiltro(c), params.get(chaveUrl(c)) ?? '']).filter(([, v]) => v)),
    ordem: params.get('ordem') ?? '',
  }
  const chaveFiltros = JSON.stringify(filtros)
  const temFiltroColuna = Object.keys(filtros.colunas).length > 0

  // a busca e os filtros digitados esperam a pessoa parar de digitar
  useEffect(() => {
    const t = setTimeout(() => setBuscaAtiva(busca), 350)
    return () => clearTimeout(t)
  }, [busca])

  useEffect(() => {
    setPagina(1)
    setBusca('')
    setBuscaAtiva('')
    setRascunho({})
    setLarguras(lerLarguras(modulo.chave))
  }, [modulo.chave])

  // valores existentes para as colunas com filtro de lista (UG, ND, setor…)
  useEffect(() => {
    let ativo = true
    const campos = colunas.filter(c => c.filtro === 'lista').map(c => c.campo)
    if (!campos.length) return setOpcoes({})
    let q = supabase.from(modulo.visao).select(campos.join(','))
    if (modulo.filtroFixo) q = q.match(modulo.filtroFixo)
    q.limit(10000).then(({ data }) => {
      if (!ativo) return
      const o: Record<string, string[]> = {}
      for (const c of campos) {
        const vals = new Set<string>()
        let vazio = false
        for (const r of (data ?? []) as unknown as Linha[]) {
          const v = r[c]
          if (v === null || v === undefined || v === '') vazio = true
          else vals.add(String(v))
        }
        o[c] = [...[...vals].sort((a, b) => a.localeCompare(b, 'pt-BR')), ...(vazio ? ['∅'] : [])]
      }
      setOpcoes(o)
    })
    return () => {
      ativo = false
    }
  }, [modulo, colunas, versao])

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    consulta(modulo, colunas, JSON.parse(chaveFiltros), true)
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
  }, [modulo, colunas, chaveFiltros, pagina, versao])

  const setParam = useCallback((mudancas: Record<string, string>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(mudancas)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
    setPagina(1)
    rolagem.current?.scrollTo({ top: 0 })
  }, [params, setParams])

  // filtros digitados (texto e números) aplicam depois de uma pausa
  useEffect(() => {
    const t = setTimeout(() => {
      const mud: Record<string, string> = {}
      for (const [k, v] of Object.entries(rascunho)) if ((params.get(k) ?? '') !== v) mud[k] = v
      if (Object.keys(mud).length) setParam(mud)
    }, 400)
    return () => clearTimeout(t)
  }, [rascunho]) // eslint-disable-line react-hooks/exhaustive-deps

  function ordenar(c: Coluna) {
    const atual = filtros.ordem
    const prox = atual === c.campo ? `-${c.campo}` : atual === `-${c.campo}` ? '' : c.campo
    setParam({ ordem: prox })
  }

  function limparFiltros() {
    const mud: Record<string, string> = { ordem: '' }
    for (const c of colunas) mud[chaveUrl(c)] = ''
    setRascunho({})
    setParam(mud)
  }

  // ---------- redimensionar colunas ----------
  function iniciarRedim(e: React.PointerEvent, c: Coluna) {
    e.preventDefault()
    e.stopPropagation()
    const th = (e.currentTarget as HTMLElement).parentElement!
    const inicioX = e.clientX
    const inicioL = th.getBoundingClientRect().width
    let ultima = inicioL
    const mover = (ev: PointerEvent) => {
      ultima = Math.max(60, Math.round(inicioL + ev.clientX - inicioX))
      setLarguras(l => ({ ...l, [c.campo]: ultima }))
    }
    const soltar = () => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
      document.body.classList.remove('redimensionando')
      setLarguras(l => {
        const n = { ...l, [c.campo]: ultima }
        gravarLarguras(modulo.chave, n)
        return n
      })
    }
    document.body.classList.add('redimensionando')
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
  }
  function larguraOriginal(c: Coluna) {
    setLarguras(l => {
      const n = { ...l }
      delete n[c.campo]
      gravarLarguras(modulo.chave, n)
      return n
    })
  }
  const largura = (c: Coluna) => larguras[c.campo] ?? larguraPadrao(c)
  const flex = colunaFlexivel(colunas)
  const ehFlex = (c: Coluna) => c.campo === flex && larguras[c.campo] === undefined
  const larguraMinima = colunas.reduce((s, c) => s + (ehFlex(c) ? 180 : largura(c)), 0)

  // carrega mais ao chegar perto do fim da rolagem
  function aoRolar() {
    const el = rolagem.current
    if (!el || carregando || linhas.length >= total) return
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 240) setPagina(p => p + 1)
  }

  async function exportar() {
    const { data, error } = await consulta(modulo, colunas, filtros, false).range(0, 4999)
    if (error) return setErro(mensagemErro(error))
    const cols = colunas.map(c => ({ campo: c.campo, titulo: c.titulo }))
    baixar(`${modulo.chave}-${new Date().toISOString().slice(0, 10)}.csv`, paraCSV(data ?? [], cols))
    supabase.rpc('registrar_evento', { p_tabela: modulo.tabela, p_id: null, p_acao: 'exportacao', p_observacao: `${data?.length ?? 0} linhas` })
  }

  // ---------- filtro no cabeçalho ----------
  function filtroDaColuna(c: Coluna) {
    if (c.filtro === 'nenhum') return null
    const k = chaveUrl(c)
    const v = params.get(k) ?? ''
    const ativo = v ? 'ativo' : ''
    const titulo = `Filtrar ${c.titulo}`
    if (c.tipo === 'etapa') {
      return (
        <select className={ativo} aria-label={titulo} value={v} onChange={e => setParam({ [k]: e.target.value })}>
          <option value="">Todas</option>
          {listaEtapas.map(e => <option key={e.codigo} value={e.codigo}>{e.nome}</option>)}
        </select>
      )
    }
    if (c.tipo === 'situacao') {
      return (
        <select className={ativo} aria-label={titulo} value={v} onChange={e => setParam({ [k]: e.target.value })}>
          <option value="">Todas</option>
          {Object.entries(SITUACOES).map(([s, i]) => <option key={s} value={s}>{i.nome}</option>)}
        </select>
      )
    }
    if (c.tipo === 'sim_nao') {
      return (
        <select className={ativo} aria-label={titulo} value={v} onChange={e => setParam({ [k]: e.target.value })}>
          <option value="">Todos</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      )
    }
    if (c.filtro === 'lista') {
      return (
        <select className={ativo} aria-label={titulo} value={v} onChange={e => setParam({ [k]: e.target.value })}>
          <option value="">Todos</option>
          {(opcoes[c.campo] ?? []).map(o => <option key={o} value={o}>{o === '∅' ? '(em branco)' : o}</option>)}
        </select>
      )
    }
    if (c.tipo === 'data' || c.tipo === 'mes') {
      return <input type="month" className={ativo} aria-label={titulo} title="Filtrar pelo mês" value={v} onChange={e => setParam({ [k]: e.target.value })} />
    }
    const numerico = c.tipo === 'moeda' || c.tipo === 'numero' || c.tipo === 'dias'
    return (
      <input
        className={ativo}
        aria-label={titulo}
        placeholder={numerico ? '>, <, =' : 'Filtrar…'}
        title={numerico ? 'Ex.: <0 (atrasados), >=1000, =30' : `Contém…`}
        value={rascunho[k] ?? v}
        onChange={e => setRascunho(r => ({ ...r, [k]: e.target.value }))}
      />
    )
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
        <input className="busca" placeholder="Buscar em tudo…" value={busca} onChange={e => setBusca(e.target.value)} />
        {modEtapa && (
          <label className="caixa">
            <input type="checkbox" checked={filtros.cancelados} onChange={e => setParam({ cancelados: e.target.checked ? '1' : '' })} />
            cancelados
          </label>
        )}
        {(temFiltroColuna || filtros.ordem) && (
          <button className="botao" onClick={limparFiltros}>
            <X size={14} /> Limpar filtros e ordem
          </button>
        )}
      </div>
      {modulo.filtrosRapidos && (
        <div className="rapidos">
          {modulo.filtrosRapidos.map((f, i) => (
            <button key={f.rotulo} className={`chip ${filtros.rapido === i ? 'ativo' : ''}`}
              onClick={() => setParam({ rapido: filtros.rapido === i ? '-1' : String(i) })}>{f.rotulo}</button>
          ))}
        </div>
      )}

      {erro && <p className="erro">{erro}</p>}
      <div className="tabela-rolagem fixa" ref={rolagem} onScroll={aoRolar}>
        <table className="tabela grade" style={{ width: '100%', minWidth: larguraMinima }}>
          <colgroup>
            {colunas.map(c => <col key={c.campo} style={ehFlex(c) ? undefined : { width: largura(c) }} />)}
          </colgroup>
          <thead>
            <tr className="titulos">
              {colunas.map(c => {
                const ord = filtros.ordem === c.campo ? 'asc' : filtros.ordem === `-${c.campo}` ? 'desc' : ''
                return (
                  <th key={c.campo} aria-sort={ord === 'asc' ? 'ascending' : ord === 'desc' ? 'descending' : 'none'}>
                    <button className={`ordenar ${ord}`} onClick={() => ordenar(c)} title={`Ordenar por ${c.titulo}`}>
                      <span>{c.titulo}</span>
                      {ord === 'asc' ? <ArrowUp size={13} /> : ord === 'desc' ? <ArrowDown size={13} /> : <ArrowUpDown size={13} className="apagado" />}
                    </button>
                    <span className="redim" title="Arraste para mudar a largura (duplo clique volta ao padrão)"
                      onPointerDown={e => iniciarRedim(e, c)} onDoubleClick={() => larguraOriginal(c)} onClick={e => e.stopPropagation()} />
                  </th>
                )
              })}
            </tr>
            <tr className="filtros-coluna">
              {colunas.map(c => <th key={c.campo}>{filtroDaColuna(c)}</th>)}
            </tr>
          </thead>
          <tbody>
            {linhas.map(l => (
              <tr key={l.id} className={[l.cancelado ? 'cancelada' : '', l.situacao ? `sit-${l.situacao}` : '', modulo.linhaClasse?.classes[l[modulo.linhaClasse.campo]] ?? ''].join(' ').trim()} onClick={() => nav(`/${modulo.chave}/${l.id}${window.location.search}`)}>
                {colunas.map(c => {
                  const v = c.vazioQuando && c.vazioQuando.valores.includes(l[c.vazioQuando.campo]) ? null : l[c.campo]
                  const texto = !c.tipo || c.tipo === 'texto'
                  return (
                    <td key={c.campo} className={`col-${c.campo}`} data-v={typeof v === 'string' ? v : undefined} title={c.dica && l[c.dica] ? `Próximo passo: ${l[c.dica]}` : texto && v ? String(v) : undefined}>
                      <div className="celula">{c.corPor && l[c.corPor] && v
                        ? <span className={`pilula cor-${l[c.corPor]}`}>{String(v)}</span>
                        : <Valor tipo={c.tipo} v={v} />}</div>
                    </td>
                  )
                })}
              </tr>
            ))}
            {!carregando && linhas.length === 0 && (
              <tr><td colSpan={colunas.length} className="vazio">Nada encontrado com estes filtros.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="lista-rodape discreto">
        <span>{carregando ? 'Carregando…' : `${linhas.length} de ${total}`}</span>
        {modEtapa && (
          <span className="legenda" aria-label="Legenda das cores das linhas">
            <i className="atrasado" /> Atrasado <i className="atencao" /> Atenção <i className="no_prazo" /> No prazo <i className="concluido" /> Concluído
          </span>
        )}
        {linhas.length < total && <button className="botao" onClick={() => setPagina(p => p + 1)}>Mostrar mais</button>}
      </div>
    </section>
  )
}
