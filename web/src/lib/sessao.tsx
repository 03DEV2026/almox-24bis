import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Linha } from './supabase'

export type Etapa = { modulo: string; codigo: string; nome: string; ordem: number; final: boolean; desvio: boolean }

type Sessao = {
  carregando: boolean
  sessao: Session | null
  usuario: Linha | null
  podeEscrever: boolean
  ehAdmin: boolean
  etapas: Etapa[]
  usuarios: Record<string, string> // id → nome, para o histórico
  sair: () => Promise<void>
}

const Ctx = createContext<Sessao | null>(null)

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true)
  const [sessao, setSessao] = useState<Session | null>(null)
  const [usuario, setUsuario] = useState<Linha | null>(null)
  const [etapas, setEtapas] = useState<Etapa[]>([])
  const [usuarios, setUsuarios] = useState<Record<string, string>>({})

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSessao(data.session))
    const { data } = supabase.auth.onAuthStateChange((_ev, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    let ativo = true
    async function carregar() {
      if (!sessao) {
        setUsuario(null)
        setCarregando(false)
        return
      }
      setCarregando(true)
      const [u, et, us] = await Promise.all([
        supabase.from('usuario').select('*').eq('id', sessao.user.id).maybeSingle(),
        supabase.from('etapa').select('*').order('modulo').order('ordem'),
        supabase.from('usuario').select('id, nome, posto_grad'),
      ])
      if (!ativo) return
      setUsuario(u.data ?? null)
      setEtapas((et.data as Etapa[]) ?? [])
      const mapa: Record<string, string> = {}
      for (const x of us.data ?? []) mapa[x.id] = [x.posto_grad, x.nome].filter(Boolean).join(' ')
      setUsuarios(mapa)
      setCarregando(false)
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [sessao])

  const papel = usuario?.ativo ? usuario.papel : null
  const valor: Sessao = {
    carregando,
    sessao,
    usuario,
    podeEscrever: papel === 'admin' || papel === 'almox',
    ehAdmin: papel === 'admin',
    etapas,
    usuarios,
    sair: async () => {
      await supabase.auth.signOut()
    },
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useSessao() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useSessao fora do ProvedorSessao')
  return c
}

export function etapasDo(etapas: Etapa[], modulo: string) {
  return etapas.filter(e => e.modulo === modulo).sort((a, b) => a.ordem - b.ordem)
}
