import { useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { GRUPOS, MODULOS } from '../modulos/config'
import { useSessao } from '../lib/sessao'

export function Leiaute({ children }: { children: ReactNode }) {
  const { usuario, ehAdmin, sair } = useSessao()
  const [menuAberto, setMenuAberto] = useState(false)
  const local = useLocation()

  return (
    <div className="leiaute">
      <header className="topo">
        <button className="botao-icone so-celular" onClick={() => setMenuAberto(a => !a)} aria-label="Menu">☰</button>
        <strong>ALMOX 24 BIS</strong>
        <span className="espaco" />
        <span className="discreto">{usuario?.posto_grad} {usuario?.nome} · {usuario?.papel}</span>
        <button className="botao pequeno" onClick={sair}>Sair</button>
      </header>
      <nav className={`menu ${menuAberto ? 'aberto' : ''}`} onClick={() => setMenuAberto(false)}>
        <NavLink to="/" end className="menu-item">Hoje</NavLink>
        {GRUPOS.map(g => (
          <div key={g} className="menu-grupo">
            <span className="menu-titulo">{g}</span>
            {MODULOS.filter(m => m.grupo === g).map(m => (
              <NavLink key={m.chave} to={`/${m.chave}`}
                className={() => `menu-item ${local.pathname.split('/')[1] === m.chave ? 'active' : ''}`}>{m.titulo}</NavLink>
            ))}
          </div>
        ))}
        {ehAdmin && (
          <div className="menu-grupo">
            <span className="menu-titulo">Sistema</span>
            <NavLink to="/usuarios" className="menu-item">Usuários</NavLink>
          </div>
        )}
      </nav>
      <main className="conteudo">{children}</main>
    </div>
  )
}
