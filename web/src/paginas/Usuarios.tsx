import { useCallback, useEffect, useState } from 'react'
import { mensagemErro, supabase, type Linha } from '../lib/supabase'
import { data } from '../lib/formato'

// Administração de usuários. O convite (criação do login) é feito no painel do Supabase;
// aqui o admin define nome, posto, papel e se a pessoa está ativa.
export function Usuarios() {
  const [usuarios, setUsuarios] = useState<Linha[]>([])
  const [erro, setErro] = useState('')
  const carregar = useCallback(() => {
    supabase.from('usuario').select('*').order('nome').then(({ data, error }) => {
      if (error) setErro(mensagemErro(error))
      setUsuarios(data ?? [])
    })
  }, [])
  useEffect(carregar, [carregar])

  async function alterar(id: string, campos: Linha) {
    const { error } = await supabase.from('usuario').update(campos).eq('id', id)
    if (error) return setErro(mensagemErro(error))
    carregar()
  }

  return (
    <section>
      <h1>Usuários</h1>
      <p className="discreto">
        Para incluir alguém: no Supabase, Authentication → Users → Invite user (o cadastro aberto fica desligado).
        A pessoa aparece aqui como "consulta"; ajuste o papel. Papéis: admin (tudo), almox (lança e move etapas), consulta (só lê).
      </p>
      {erro && <p className="erro">{erro}</p>}
      <div className="tabela-rolagem">
        <table className="tabela">
          <thead><tr><th>Posto/grad.</th><th>Nome</th><th>E-mail</th><th>Papel</th><th>Ativo</th><th>Desde</th></tr></thead>
          <tbody>
            {usuarios.map(u => (
              <tr key={u.id}>
                <td><input defaultValue={u.posto_grad ?? ''} onBlur={e => e.target.value !== (u.posto_grad ?? '') && alterar(u.id, { posto_grad: e.target.value || null })} /></td>
                <td><input defaultValue={u.nome} onBlur={e => e.target.value && e.target.value !== u.nome && alterar(u.id, { nome: e.target.value })} /></td>
                <td>{u.email}</td>
                <td>
                  <select value={u.papel} onChange={e => alterar(u.id, { papel: e.target.value })}>
                    <option value="admin">admin</option>
                    <option value="almox">almox</option>
                    <option value="consulta">consulta</option>
                  </select>
                </td>
                <td><input type="checkbox" checked={u.ativo} onChange={e => alterar(u.id, { ativo: e.target.checked })} /></td>
                <td>{data(u.criado_em)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
