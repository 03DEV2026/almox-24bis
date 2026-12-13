import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Coluna, Modulo, Vinculo } from '../modulos/tipos'
import { etapasDoModulo, moduloPorChave } from '../modulos/config'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { data as fmtData } from '../lib/formato'
import { etapasDo, useSessao, type Etapa } from '../lib/sessao'
import { Janela } from './Janela'
import { EtapaSelo, Situacao, Valor } from './Valor'
import { Formulario } from './Formulario'
import { MembrosTrem } from './MembrosTrem'
import { FaturasContrato, KpisContrato } from './ResumoContrato'

// Linha do tempo das etapas: as da sequência normal, com a atual destacada
function LinhaDoTempo({ etapas, atual }: { etapas: Etapa[]; atual: string }) {
  const seq = etapas.filter(e => !e.desvio)
  const ordemAtual = etapas.find(e => e.codigo === atual)?.ordem ?? 0
  const desvio = etapas.find(e => e.codigo === atual && e.desvio)
  return (
    <ol className="linha-tempo">
      {seq.map(e => (
        <li key={e.codigo} className={e.codigo === atual ? 'atual' : e.ordem < ordemAtual && !desvio ? 'feita' : ''}>{e.nome}</li>
      ))}
      {desvio && <li className="atual desvio">{desvio.nome}</li>}
    </ol>
  )
}

function ListaVinculo({ v, id, onNovo, podeEscrever, onAlterado }: {
  v: Vinculo; id: number; onNovo?: () => void; podeEscrever?: boolean; onAlterado?: () => void
}) {
  const nav = useNavigate()
  const [linhas, setLinhas] = useState<Linha[]>([])
  const carregar = useCallback(() => {
    supabase.from(v.visao).select('*').eq(v.campoFk, id)
      .order(v.ordem?.campo ?? 'id', { ascending: v.ordem ? v.ordem.asc ?? true : false }).limit(500)
      .then(({ data }) => setLinhas(data ?? []))
  }, [v, id])
  useEffect(carregar, [carregar])
  const edita = (c: Coluna) => Boolean(c.editavel && v.tabelaEdicao && podeEscrever)
  async function gravar(l: Linha, c: Coluna, texto: string) {
    const novo = texto.trim() === '' ? null : Number(texto.replace(',', '.'))
    if (novo !== null && (Number.isNaN(novo) || novo < 0)) return alert('Informe um número (ou deixe vazio).')
    if ((l[c.campo] ?? null) === novo || Number(l[c.campo]) === novo) return
    const { error } = await supabase.from(v.tabelaEdicao!).update({ [c.campo]: novo }).eq('id', l.id)
    if (error) return alert(mensagemErro(error))
    carregar()
    onAlterado?.()
  }
  return (
    <div className="bloco">
      <div className="bloco-topo">
        <h3>{v.titulo} <span className="discreto">({linhas.length})</span></h3>
        {onNovo && <button className="botao pequeno" onClick={onNovo}>+ Novo</button>}
      </div>
      {linhas.length > 0 && (
        <table className="tabela compacta">
          <thead><tr>{v.colunas.map(c => <th key={c.campo} className={c.tipo === 'moeda' || c.tipo === 'numero' ? 'num' : ''}>{c.titulo}</th>)}</tr></thead>
          <tbody>
            {linhas.map(l => (
              <tr key={l.id} className={v.semFicha ? 'sem-clique' : ''} onClick={v.semFicha ? undefined : () => nav(`/${v.modulo}/${l.id}`)}>
                {v.colunas.map(c => (
                  <td key={c.campo} className={c.tipo === 'moeda' || c.tipo === 'numero' ? 'num' : ''}>
                    {edita(c)
                      ? <input className="celula-edicao" inputMode="decimal" defaultValue={l[c.campo] ?? ''} title="Quantidade recebida (vazio = não informado)"
                          onClick={e => e.stopPropagation()}
                          onBlur={e => gravar(l, c, e.currentTarget.value)}
                          onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
                      : <Valor tipo={c.tipo} v={l[c.campo]} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {v.colunas.some(edita) && <p className="discreto">Recebido: informe só se a entrega veio incompleta. Vazio em todos os itens = NE recebida inteira.</p>}
    </div>
  )
}

function Comentarios({ tabela, id, podeEscrever, usuarios }: { tabela: string; id: number; podeEscrever: boolean; usuarios: Record<string, string> }) {
  const [itens, setItens] = useState<Linha[]>([])
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState('observacao')
  const carregar = useCallback(() => {
    supabase.from('comentario').select('*').eq('tabela', tabela).eq('registro_id', id).order('criado_em', { ascending: false })
      .then(({ data }) => setItens(data ?? []))
  }, [tabela, id])
  useEffect(carregar, [carregar])
  async function incluir() {
    if (!texto.trim()) return
    const { error } = await supabase.from('comentario').insert({ tabela, registro_id: id, tipo, texto: texto.trim() })
    if (error) return alert(mensagemErro(error))
    setTexto('')
    carregar()
  }
  async function resolver(c: Linha) {
    await supabase.from('comentario').update({ resolvido: true }).eq('id', c.id)
    carregar()
  }
  return (
    <div className="bloco">
      <h3>Comentários e cobranças</h3>
      {podeEscrever && (
        <div className="linha-form">
          <select value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="observacao">Observação</option>
            <option value="cobranca">Cobrança ao fornecedor</option>
            <option value="pendencia">Pendência</option>
          </select>
          <input placeholder="Escreva…" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => e.key === 'Enter' && incluir()} />
          <button className="botao pequeno" onClick={incluir}>Incluir</button>
        </div>
      )}
      <ul className="comentarios">
        {itens.map(c => (
          <li key={c.id} className={c.tipo === 'pendencia' && !c.resolvido ? 'pendente' : ''}>
            <div className="discreto">{fmtData(c.criado_em)} · {usuarios[c.criado_por] ?? 'importado'} · {c.tipo === 'cobranca' ? 'cobrança' : c.tipo}{c.resolvido && ' (resolvida)'}</div>
            <div>{c.texto}</div>
            {c.tipo === 'pendencia' && !c.resolvido && podeEscrever && <button className="botao pequeno" onClick={() => resolver(c)}>Marcar resolvida</button>}
          </li>
        ))}
        {itens.length === 0 && <li className="discreto">Nenhum comentário.</li>}
      </ul>
    </div>
  )
}

function Documentos({ tabela, id, podeEscrever }: { tabela: string; id: number; podeEscrever: boolean }) {
  const [itens, setItens] = useState<Linha[]>([])
  const [nome, setNome] = useState('')
  const [url, setUrl] = useState('')
  const [tipo, setTipo] = useState('NF')
  const carregar = useCallback(() => {
    supabase.from('documento').select('*').eq('tabela', tabela).eq('registro_id', id).eq('retirado', false).order('criado_em', { ascending: false })
      .then(({ data }) => setItens(data ?? []))
  }, [tabela, id])
  useEffect(carregar, [carregar])
  async function incluir() {
    if (!nome.trim() || !/^https:\/\//.test(url.trim())) return alert('Informe o nome e um link https:// (ex.: link do PDF no Drive).')
    const { error } = await supabase.from('documento').insert({ tabela, registro_id: id, tipo, nome: nome.trim(), url: url.trim() })
    if (error) return alert(mensagemErro(error))
    setNome('')
    setUrl('')
    carregar()
  }
  async function abrir(d: Linha) {
    supabase.rpc('registrar_evento', { p_tabela: tabela, p_id: id, p_acao: 'arquivo', p_observacao: d.nome })
    window.open(d.url, '_blank', 'noopener')
  }
  async function retirar(d: Linha) {
    if (!confirm(`Retirar "${d.nome}" da ficha? (fica no histórico)`)) return
    await supabase.from('documento').update({ retirado: true }).eq('id', d.id)
    carregar()
  }
  return (
    <div className="bloco">
      <h3>Documentos</h3>
      {podeEscrever && (
        <div className="linha-form">
          <select value={tipo} onChange={e => setTipo(e.target.value)}>
            {['NE', 'NF', 'TREM', 'DIEx', 'Guia', 'Fatura', 'Contrato', 'Outro'].map(t => <option key={t}>{t}</option>)}
          </select>
          <input placeholder="Nome" value={nome} onChange={e => setNome(e.target.value)} />
          <input placeholder="Link do PDF (Drive)" value={url} onChange={e => setUrl(e.target.value)} />
          <button className="botao pequeno" onClick={incluir}>Incluir</button>
        </div>
      )}
      <ul className="documentos">
        {itens.map(d => (
          <li key={d.id}>
            <button className="link" onClick={() => abrir(d)}>📄 {d.tipo} · {d.nome}</button>
            {podeEscrever && <button className="botao-icone" title="Retirar" onClick={() => retirar(d)}>✕</button>}
          </li>
        ))}
        {itens.length === 0 && <li className="discreto">Nenhum documento.</li>}
      </ul>
    </div>
  )
}

function Historico({ tabela, id, usuarios, etapas, versao }: { tabela: string; id: number; usuarios: Record<string, string>; etapas: Etapa[]; versao: number }) {
  const [itens, setItens] = useState<Linha[]>([])
  useEffect(() => {
    supabase.from('evento').select('*').eq('tabela', tabela).eq('registro_id', id).order('em', { ascending: false }).limit(100)
      .then(({ data }) => setItens(data ?? []))
  }, [tabela, id, versao])
  const nomeEtapa = (c?: string) => etapas.find(e => e.codigo === c)?.nome ?? c ?? ''
  const descrever = (ev: Linha) => {
    if (ev.acao === 'insert') return 'Criado'
    if (ev.acao === 'etapa') return `Etapa: ${nomeEtapa(ev.etapa_de)} → ${nomeEtapa(ev.etapa_para)}`
    if (ev.acao === 'update') return `Alterado: ${Object.keys(ev.depois ?? {}).join(', ')}`
    if (ev.acao === 'arquivo') return 'Documento aberto'
    if (ev.acao === 'exportacao') return 'Exportação'
    return ev.acao
  }
  return (
    <div className="bloco">
      <h3>Histórico</h3>
      <ul className="historico">
        {itens.map(ev => (
          <li key={ev.id}>
            <span className="discreto">{fmtData(ev.em)} · {usuarios[ev.usuario_id] ?? 'sistema'}</span>
            <span>{descrever(ev)}{ev.observacao ? ` — ${ev.observacao}` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Ficha({ modulo, id, onFechar, onAlterado }: { modulo: Modulo; id: number; onFechar: () => void; onAlterado: () => void }) {
  const { etapas, podeEscrever, usuarios } = useSessao()
  const [linha, setLinha] = useState<Linha | null>(null)
  const [erro, setErro] = useState('')
  const [versao, setVersao] = useState(0)
  const [editando, setEditando] = useState(false)
  const [novoVinculo, setNovoVinculo] = useState<{ modulo: Modulo; inicial: Linha } | null>(null)
  const [mudando, setMudando] = useState(false)
  const [etapaNova, setEtapaNova] = useState('')
  const [observacao, setObservacao] = useState('')

  const modEtapa = etapasDoModulo(modulo)
  const lista = useMemo(() => (modEtapa ? etapasDo(etapas, modEtapa) : []), [etapas, modEtapa])
  const etapaAutomatica = modulo.tabela === 'empenho'

  useEffect(() => {
    supabase.from(modulo.visao).select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (error) setErro(mensagemErro(error))
      else if (!data) setErro('Registro não encontrado.')
      else setLinha(data)
    })
  }, [modulo, id, versao])

  const atualizar = () => {
    setVersao(v => v + 1)
    onAlterado()
  }

  const atual = lista.find(e => e.codigo === linha?.etapa)
  // de uma etapa fora da sequência (em correção, devolvida…) volta-se pelo "Mudar etapa"
  const proxima = atual && !atual.desvio ? lista.find(e => !e.desvio && e.ordem > atual.ordem) : undefined
  const podeMover = podeEscrever && !modulo.somenteLeitura && modEtapa && linha && !linha.cancelado && !atual?.final

  async function mudarEtapa(etapa: string, obs: string) {
    const { error } = await supabase.rpc('mudar_etapa', { p_tabela: modulo.tabela, p_id: id, p_etapa: etapa, p_observacao: obs || null })
    if (error) return alert(mensagemErro(error))
    setMudando(false)
    setObservacao('')
    atualizar()
  }

  async function marcarEnviada() {
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Fortaleza' })
    const { error } = await supabase.from('empenho').update({ enviado_em: hoje }).eq('id', id)
    if (error) return alert(mensagemErro(error))
    atualizar()
  }

  async function cancelar() {
    const motivo = prompt(`Motivo do cancelamento de ${linha?.codigo ?? 'este registro'}:`)
    if (!motivo?.trim()) return
    const { error } = await supabase.rpc('cancelar', { p_tabela: modulo.tabela, p_id: id, p_motivo: motivo.trim() })
    if (error) return alert(mensagemErro(error))
    atualizar()
  }

  const titulo = (
    <div className="ficha-cabeca">
      <strong>{modulo.semCodigo ? linha?.[modulo.colunas[0].campo] ?? modulo.singular : linha?.codigo ?? modulo.singular}</strong>
      {linha?.etapa_nome && <EtapaSelo nome={linha.etapa_nome} />}
      {linha?.situacao && <Situacao valor={linha.cancelado ? 'cancelado' : linha.situacao} />}
    </div>
  )

  return (
    <>
      <Janela titulo={titulo} onFechar={onFechar} larga>
        {erro && <p className="erro">{erro}</p>}
        {linha && (
          <div className="ficha">
            <div className="ficha-acoes">
              {podeEscrever && !modulo.somenteLeitura && modulo.campos.length > 0 && <button className="botao" onClick={() => setEditando(true)}>Editar</button>}
              {podeMover && !etapaAutomatica && proxima && (
                <button className="botao primario" onClick={() => mudarEtapa(proxima.codigo, '')}>Avançar: {proxima.nome}</button>
              )}
              {podeMover && etapaAutomatica && linha.etapa === 'emitida' && (
                <button className="botao primario" onClick={marcarEnviada}>Marcar como enviada ao fornecedor</button>
              )}
              {podeMover && <button className="botao" onClick={() => { setEtapaNova(''); setMudando(m => !m) }}>Mudar etapa…</button>}
              {podeEscrever && modEtapa && !linha.cancelado && <button className="botao perigo" onClick={cancelar}>Cancelar</button>}
            </div>

            {mudando && (
              <div className="bloco destaque">
                <div className="linha-form">
                  <select value={etapaNova} onChange={e => setEtapaNova(e.target.value)}>
                    <option value="">Escolha a etapa…</option>
                    {lista.filter(e => !etapaAutomatica || ['emitida', 'enviada', 'anulada'].includes(e.codigo))
                      .map(e => <option key={e.codigo} value={e.codigo}>{e.nome}{e.desvio ? ' (fora da sequência)' : ''}</option>)}
                  </select>
                  <input placeholder="Observação (vai para o histórico)" value={observacao} onChange={e => setObservacao(e.target.value)} />
                  <button className="botao primario pequeno" disabled={!etapaNova} onClick={() => mudarEtapa(etapaNova, observacao)}>Confirmar</button>
                </div>
                {etapaAutomatica && <p className="discreto">No empenho, as demais etapas são calculadas pelas NFs, liquidações e SIAFI.</p>}
              </div>
            )}

            {modEtapa && linha.etapa && <LinhaDoTempo etapas={lista} atual={linha.etapa} />}
            {linha.cancelado && <p className="erro">Cancelado: {linha.motivo_cancelamento}</p>}

            {modulo.tabela === 'contrato' && <KpisContrato contrato={linha} />}
            <div className="dados">
              {modulo.colunas.filter(c => !c.soLista).map(c => (
                <div key={c.campo}><span className="rotulo">{c.titulo}</span><Valor tipo={c.tipo} v={linha[c.campo]} /></div>
              ))}
              {linha.aguardando && <div className="largo"><span className="rotulo">Próximo passo</span><strong>{String(linha.aguardando)}</strong>{linha.prazo_atual ? <> até <Valor tipo="data" v={linha.prazo_atual} /></> : null}</div>}
              {modEtapa && <div><span className="rotulo">Prazo da etapa</span><Valor tipo="data" v={linha.prazo} /></div>}
              {modEtapa && <div><span className="rotulo">Dias na etapa</span><Valor tipo="numero" v={linha.dias_na_etapa} /></div>}
              {modulo.campos.filter(c => !modulo.colunas.some(k => k.campo === c.campo) && c.tipo !== 'ref' && c.campo !== 'codigo' && linha[c.campo] !== null && linha[c.campo] !== undefined && linha[c.campo] !== '')
                .map(c => (
                  <div key={c.campo} className={c.tipo === 'textarea' ? 'largo' : ''}>
                    <span className="rotulo">{c.titulo}</span>
                    <Valor tipo={c.tipo === 'moeda' ? 'moeda' : c.tipo === 'data' ? 'data' : c.tipo === 'numero' ? 'numero' : c.tipo === 'sim_nao' ? 'sim_nao' : 'texto'} v={linha[c.campo]} />
                  </div>
                ))}
            </div>

            {modulo.tabela === 'contrato' && <FaturasContrato contrato={linha} versao={versao}
              onNovaFatura={podeEscrever && moduloPorChave('faturas') ? () => setNovoVinculo({ modulo: moduloPorChave('faturas')!, inicial: { contrato_id: id } }) : undefined} />}
            {modulo.tabela === 'trem' && <MembrosTrem tremId={id} podeEscrever={podeEscrever} onAlterado={atualizar} />}

            {modulo.vinculos?.map(v => {
              const destino = moduloPorChave(v.modulo)
              return (
                <ListaVinculo key={v.titulo + versao} v={v} id={id} podeEscrever={podeEscrever} onAlterado={atualizar}
                  onNovo={v.novo && destino && podeEscrever ? () => setNovoVinculo({ modulo: destino, inicial: { [v.novo!.campoFk]: id } }) : undefined} />
              )
            })}

            {!modulo.semCodigo && <Documentos tabela={modulo.tabela} id={id} podeEscrever={podeEscrever} />}
            {!modulo.semCodigo && <Comentarios tabela={modulo.tabela} id={id} podeEscrever={podeEscrever} usuarios={usuarios} />}
            <Historico tabela={modulo.tabela} id={id} usuarios={usuarios} etapas={lista} versao={versao} />
          </div>
        )}
      </Janela>

      {editando && (
        <Formulario modulo={modulo} id={id} onFechar={() => setEditando(false)} onSalvo={() => { setEditando(false); atualizar() }} />
      )}
      {novoVinculo && (
        <Formulario modulo={novoVinculo.modulo} inicial={novoVinculo.inicial}
          onFechar={() => setNovoVinculo(null)} onSalvo={() => { setNovoVinculo(null); atualizar() }} />
      )}
    </>
  )
}
