import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configurado = Boolean(url && chave)

// A chave anon é pública: quem protege os dados são as regras do banco (RLS).
export const supabase = createClient(url ?? 'http://localhost', chave ?? 'sem-chave', {
  auth: { persistSession: true, autoRefreshToken: true },
})

export type Linha = Record<string, any>

// Mensagens de erro do banco em português simples
export function mensagemErro(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e)
  if (/row-level security/i.test(msg)) return 'Seu usuário não tem permissão para esta ação.'
  if (/duplicate key/i.test(msg)) return 'Já existe um registro com este código.'
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.'
  if (/JWT expired/i.test(msg)) return 'Sua sessão expirou. Entre de novo.'
  return msg
}
