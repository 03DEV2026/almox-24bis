import { useCallback, useEffect, useState } from 'react'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'

// Comissão do TREM: presidente (oficial) e membros (sargentos), com sugestão pelo rodízio
export function MembrosTrem({ tremId, podeEscrever, onAlterado }: { tremId: number; podeEscrever: boolean; onAlterado: () => void }) {
  const [membros, setMembros] = useState<Linha[]>([])
  const [militares, setMilitares] = useState<Linha[]>([])
  const [escolhido, setEscolhido] = useState('')

  const carregar = useCallback(async () => {
    const [m, t] = await Promise.all([
      supabase.from('trem_membro').select('militar_id, funcao').eq('trem_id', tremId),
      supabase.from('v_rodizio_trem').select('*').order('trens').order('nome'),
    ])
    const lista = t.data ?? []
    setMilitares(lista)
    setMembros((m.data ?? []).map((x: Linha) => ({ ...x, militar: lista.find((k: Linha) => k.id === x.militar_id) })))
  }, [tremId])
  useEffect(() => { carregar() }, [carregar])

  async function incluir(militarId: number) {
    const mil = militares.find(m => m.id === militarId)
    const funcao = mil?.categoria === 'oficial' ? 'presidente' : 'membro'
    const { error } = await supabase.from('trem_membro').insert({ trem_id: tremId, militar_id: militarId, funcao })
    if (error) return alert(mensagemErro(error))
    await carregar()
    onAlterado()
  }

  async function remover(militarId: number) {
    const { error } = await supabase.from('trem_membro').delete().eq('trem_id', tremId).eq('militar_id', militarId)
    if (error) return alert(mensagemErro(error))
    await carregar()
    onAlterado()
  }

  async function sugerir() {
    const { data, error } = await supabase.rpc('sugerir_comissao')
    if (error) return alert(mensagemErro(error))
    const ja = new Set(membros.map(m => m.militar_id))
    for (const s of (data ?? []) as Linha[]) {
      if (!ja.has(s.militar_id)) {
        await supabase.from('trem_membro').insert({ trem_id: tremId, militar_id: s.militar_id, funcao: s.categoria === 'oficial' ? 'presidente' : 'membro' })
      }
    }
    await carregar()
    onAlterado()
  }

  const disponiveis = militares.filter(m => m.disponivel && !membros.some(x => x.militar_id === m.id))

  return (
    <div className="bloco">
      <div className="bloco-topo">
        <h3>Comissão</h3>
        {podeEscrever && membros.length < 3 && <button className="botao pequeno" onClick={sugerir}>Sugerir pelo rodízio</button>}
      </div>
      <ul className="membros">
        {membros.map(m => (
          <li key={m.militar_id}>
            <span>{m.funcao === 'presidente' ? 'Presidente' : 'Membro'}: <strong>{m.militar?.nome ?? m.militar_id}</strong>
              <span className="discreto"> · {m.militar?.trens ?? 0} TREMs no total</span></span>
            {podeEscrever && <button className="botao-icone" title="Retirar" onClick={() => remover(m.militar_id)}>✕</button>}
          </li>
        ))}
        {membros.length === 0 && <li className="discreto">Comissão ainda não nomeada.</li>}
      </ul>
      {podeEscrever && (
        <div className="linha-form">
          <select value={escolhido} onChange={e => setEscolhido(e.target.value)}>
            <option value="">Incluir militar…</option>
            {disponiveis.map(m => <option key={m.id} value={m.id}>{m.nome} ({m.categoria}, {m.trens} TREMs)</option>)}
          </select>
          <button className="botao pequeno" disabled={!escolhido} onClick={() => { incluir(Number(escolhido)); setEscolhido('') }}>Incluir</button>
        </div>
      )}
    </div>
  )
}
