import { useEffect, useState, type FormEvent } from 'react'
import type { Campo, Modulo } from '../modulos/tipos'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { Janela } from './Janela'

// Converte "1.234,56" ou "1234.56" em número
function paraNumero(s: string): number | null {
  const t = s.trim()
  if (!t) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) ? n : NaN
}

function paraTexto(v: unknown, tipo: Campo['tipo']): string {
  if (v === null || v === undefined) return ''
  if (tipo === 'moeda') return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
  if (tipo === 'data') return String(v).slice(0, 10)
  if (tipo === 'sim_nao') return v ? 'true' : 'false'
  return String(v)
}

export function Formulario({ modulo, id, inicial, onFechar, onSalvo }: {
  modulo: Modulo
  id?: number
  inicial?: Linha
  onFechar: () => void
  onSalvo: (id: number) => void
}) {
  const [valores, setValores] = useState<Record<string, string>>({})
  const [opcoesRef, setOpcoesRef] = useState<Record<string, { id: number; rotulo: string }[]>>({})
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [pronto, setPronto] = useState(false)

  useEffect(() => {
    let ativo = true
    async function carregar() {
      let base: Linha = { ...(inicial ?? {}) }
      if (id) {
        const { data, error } = await supabase.from(modulo.tabela).select('*').eq('id', id).single()
        if (error) return setErro(mensagemErro(error))
        base = data
      } else {
        for (const c of modulo.campos) if (c.tipo === 'sim_nao' && base[c.campo] === undefined) base[c.campo] = c.campo === 'ativo' || c.campo === 'disponivel'
      }
      const v: Record<string, string> = {}
      for (const c of modulo.campos) v[c.campo] = paraTexto(base[c.campo], c.tipo)
      const refs: Record<string, { id: number; rotulo: string }[]> = {}
      await Promise.all(modulo.campos.filter(c => c.tipo === 'ref' && c.ref).map(async c => {
        const { rotulo, extra } = c.ref!
        let q = supabase.from(c.ref!.tabela).select(`id, ${rotulo}${extra ? `, ${extra}` : ''}`).order(rotulo).limit(5000)
        if (c.ref!.filtro) q = q.match(c.ref!.filtro)
        const { data } = await q
        refs[c.campo] = (data ?? []).map((r: Linha) => ({
          id: r.id, rotulo: [r[rotulo] ?? r.id, extra ? r[extra] : null].filter(Boolean).join(' · '),
        }))
        // garante que o valor atual aparece mesmo fora do filtro
        const atual = base[c.campo]
        if (atual && !refs[c.campo].some(o => o.id === atual)) {
          const { data: r } = await supabase.from(c.ref!.tabela).select(`id, ${rotulo}${extra ? `, ${extra}` : ''}`).eq('id', atual).maybeSingle()
          const l = r as Linha | null
          refs[c.campo].unshift({ id: atual, rotulo: l ? [l[rotulo] ?? atual, extra ? l[extra] : null].filter(Boolean).join(' · ') : `#${atual}` })
        }
      }))
      if (!ativo) return
      setValores(v)
      setOpcoesRef(refs)
      setPronto(true)
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [modulo, id, inicial])

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const dados: Linha = {}
    for (const c of modulo.campos) {
      const s = valores[c.campo] ?? ''
      if (c.obrigatorio && !s.trim()) return setErro(`Preencha: ${c.titulo}`)
      if (c.tipo === 'moeda' || c.tipo === 'numero') {
        const n = paraNumero(s)
        if (Number.isNaN(n)) return setErro(`Número inválido em: ${c.titulo}`)
        dados[c.campo] = n
      } else if (c.tipo === 'ref') {
        dados[c.campo] = s ? Number(s) : null
      } else if (c.tipo === 'sim_nao') {
        dados[c.campo] = s === 'true'
      } else {
        dados[c.campo] = s.trim() === '' ? null : s.trim()
      }
    }
    // campos de vínculo que não estão no formulário (ex.: empenho_id vindo da ficha)
    if (!id && inicial) for (const [k, v] of Object.entries(inicial)) if (!(k in dados)) dados[k] = v

    setSalvando(true)
    const r = id
      ? await supabase.from(modulo.tabela).update(dados).eq('id', id).select('id').single()
      : await supabase.from(modulo.tabela).insert(dados).select('id').single()
    setSalvando(false)
    if (r.error) return setErro(mensagemErro(r.error))
    onSalvo(r.data.id)
  }

  const muda = (campo: string, v: string) => setValores(x => ({ ...x, [campo]: v }))

  return (
    <Janela titulo={id ? `Editar ${modulo.singular.toLowerCase()}` : `Novo: ${modulo.singular.toLowerCase()}`} onFechar={onFechar}>
      {!pronto && !erro && <p className="discreto">Carregando…</p>}
      {pronto && (
        <form className="formulario" onSubmit={salvar}>
          {modulo.campos.map(c => (
            <label key={c.campo} className={c.tipo === 'textarea' ? 'largo' : ''}>
              <span>{c.titulo}{c.obrigatorio && ' *'}</span>
              {c.tipo === 'textarea' ? (
                <textarea rows={3} value={valores[c.campo] ?? ''} onChange={e => muda(c.campo, e.target.value)} />
              ) : c.tipo === 'opcoes' ? (
                <select value={valores[c.campo] ?? ''} onChange={e => muda(c.campo, e.target.value)}>
                  <option value="">—</option>
                  {c.opcoes?.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                </select>
              ) : c.tipo === 'ref' ? (
                <select value={valores[c.campo] ?? ''} onChange={e => muda(c.campo, e.target.value)}>
                  <option value="">—</option>
                  {(opcoesRef[c.campo] ?? []).map(o => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
                </select>
              ) : c.tipo === 'sim_nao' ? (
                <select value={valores[c.campo] ?? 'false'} onChange={e => muda(c.campo, e.target.value)}>
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              ) : (
                <input
                  type={c.tipo === 'data' ? 'date' : 'text'}
                  inputMode={c.tipo === 'moeda' || c.tipo === 'numero' ? 'decimal' : undefined}
                  value={valores[c.campo] ?? ''}
                  onChange={e => muda(c.campo, e.target.value)}
                />
              )}
              {c.ajuda && <small className="discreto">{c.ajuda}</small>}
            </label>
          ))}
          {erro && <p className="erro largo">{erro}</p>}
          <div className="acoes largo">
            <button type="button" className="botao" onClick={onFechar}>Cancelar</button>
            <button type="submit" className="botao primario" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </form>
      )}
      {!pronto && erro && <p className="erro">{erro}</p>}
    </Janela>
  )
}
