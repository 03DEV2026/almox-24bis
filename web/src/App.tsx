import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { configurado, supabase } from './lib/supabase'
import { ProvedorSessao, useSessao } from './lib/sessao'
import { Leiaute } from './componentes/Leiaute'
import { Login, NovaSenha } from './paginas/Login'
import { Hoje } from './paginas/Hoje'
import { PaginaModulo } from './paginas/PaginaModulo'
import { Usuarios } from './paginas/Usuarios'
import { ImportarSiafi } from './paginas/ImportarSiafi'

function Rotas() {
  const { carregando, sessao, usuario, ehAdmin } = useSessao()
  const [criandoSenha, setCriandoSenha] = useState(false)

  // link de convite ou de recuperação de senha → pedir nova senha
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange(ev => {
      if (ev === 'PASSWORD_RECOVERY') setCriandoSenha(true)
    })
    if (/type=(invite|recovery)/.test(window.location.hash)) setCriandoSenha(true)
    return () => data.subscription.unsubscribe()
  }, [])

  if (carregando) return <p className="carregando">Carregando…</p>
  if (!sessao) return <Login />
  if (criandoSenha) return <NovaSenha onPronto={() => setCriandoSenha(false)} />
  if (!usuario?.ativo) {
    return (
      <div className="login">
        <div className="cartao">
          <h1>Acesso não liberado</h1>
          <p>Seu login existe, mas o administrador ainda não liberou o acesso.</p>
          <button className="botao" onClick={() => supabase.auth.signOut()}>Sair</button>
        </div>
      </div>
    )
  }

  return (
    <Leiaute>
      <Routes>
        <Route path="/" element={<Hoje />} />
        {ehAdmin && <Route path="/usuarios" element={<Usuarios />} />}
        {ehAdmin && <Route path="/importar-siafi" element={<ImportarSiafi />} />}
        <Route path="/:modulo" element={<PaginaModulo />} />
        <Route path="/:modulo/:id" element={<PaginaModulo />} />
      </Routes>
    </Leiaute>
  )
}

export default function App() {
  if (!configurado) {
    return (
      <div className="login">
        <div className="cartao">
          <h1>Configuração pendente</h1>
          <p>Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (veja web/.env.example e o README).</p>
        </div>
      </div>
    )
  }
  return (
    <BrowserRouter>
      <ProvedorSessao>
        <Rotas />
      </ProvedorSessao>
    </BrowserRouter>
  )
}
