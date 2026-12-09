import { useState, type FormEvent } from 'react'
import { mensagemErro, supabase } from '../lib/supabase'

export function Login() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [entrando, setEntrando] = useState(false)

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setEntrando(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
    setEntrando(false)
    if (error) setErro(mensagemErro(error))
  }

  async function esqueci() {
    if (!email.trim()) return setErro('Digite o e-mail primeiro.')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (error) return setErro(mensagemErro(error))
    setAviso('Se o e-mail estiver cadastrado, chegará um link para criar nova senha.')
  }

  return (
    <div className="login">
      <form className="cartao" onSubmit={entrar}>
        <h1>ALMOX 24 BIS</h1>
        <p className="discreto">Controle de empenhos, recebimento e material</p>
        <label><span>E-mail</span><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label><span>Senha</span><input type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} required /></label>
        {erro && <p className="erro">{erro}</p>}
        {aviso && <p className="aviso">{aviso}</p>}
        <button className="botao primario" disabled={entrando}>{entrando ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="link" onClick={esqueci}>Esqueci a senha</button>
        <p className="discreto pequeno">Acesso somente por convite do administrador.</p>
      </form>
    </div>
  )
}

// Tela para criar a senha depois de clicar no link do convite ou da recuperação
export function NovaSenha({ onPronto }: { onPronto: () => void }) {
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (senha.length < 10) return setErro('Use pelo menos 10 caracteres.')
    const { error } = await supabase.auth.updateUser({ password: senha })
    if (error) return setErro(mensagemErro(error))
    onPronto()
  }
  return (
    <div className="login">
      <form className="cartao" onSubmit={salvar}>
        <h1>Criar senha</h1>
        <label><span>Nova senha (mín. 10 caracteres)</span><input type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} /></label>
        {erro && <p className="erro">{erro}</p>}
        <button className="botao primario">Salvar senha</button>
      </form>
    </div>
  )
}
