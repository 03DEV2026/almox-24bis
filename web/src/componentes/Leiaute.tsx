import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, FileUp, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, UserCog, X, type LucideIcon } from 'lucide-react'
import { GRUPOS, MODULOS } from '../modulos/config'
import { useSessao } from '../lib/sessao'

// Preferências do menu guardadas no navegador (podem faltar: tudo com try/catch)
const CHAVE = 'almox24.menu'
type Preferencias = { recolhido: boolean; fechados: string[] }
function lerPreferencias(): Preferencias {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) ?? '{}')
    return { recolhido: Boolean(p.recolhido), fechados: Array.isArray(p.fechados) ? p.fechados : [] }
  } catch {
    return { recolhido: false, fechados: [] }
  }
}
function gravarPreferencias(p: Preferencias) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(p))
  } catch {
    /* sem armazenamento: o menu só não lembra a escolha */
  }
}

function ItemMenu({ para, rotulo, Icone, ativo, recolhido, fim, sigla }: {
  para: string; rotulo: string; Icone: LucideIcon; ativo?: boolean; recolhido: boolean; fim?: boolean; sigla?: string
}) {
  return (
    <NavLink to={para} end={fim} title={recolhido ? rotulo : undefined}
      className={({ isActive }) => `menu-item ${ativo ?? isActive ? 'ativo' : ''}`}>
      <Icone className="menu-icone" size={18} strokeWidth={1.75} aria-hidden />
      <span className="menu-rotulo">{rotulo}</span>
      {sigla && <span className="menu-sigla">{sigla}</span>}
    </NavLink>
  )
}

export function Leiaute({ children }: { children: ReactNode }) {
  const { usuario, ehAdmin, sair } = useSessao()
  const local = useLocation()
  const [pref, setPref] = useState<Preferencias>(lerPreferencias)
  const [gaveta, setGaveta] = useState(false) // menu aberto no celular

  const atual = local.pathname.split('/')[1]
  const grupoAtual = MODULOS.find(m => m.chave === atual)?.grupo

  const mudar = useCallback((f: (p: Preferencias) => Preferencias) => {
    setPref(p => {
      const n = f(p)
      gravarPreferencias(n)
      return n
    })
  }, [])
  const alternarMenu = () => mudar(p => ({ ...p, recolhido: !p.recolhido }))
  const alternarGrupo = (g: string) =>
    mudar(p => ({ ...p, fechados: p.fechados.includes(g) ? p.fechados.filter(x => x !== g) : [...p.fechados, g] }))

  // Ctrl+B (ou ⌘B) recolhe e expande
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        mudar(p => ({ ...p, recolhido: !p.recolhido }))
      }
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [mudar])

  // fecha a gaveta do celular ao trocar de página
  useEffect(() => setGaveta(false), [local.pathname])

  // no celular a gaveta sempre aparece expandida
  const recolhido = pref.recolhido && !gaveta

  return (
    <div className={`leiaute ${pref.recolhido ? 'recolhido' : ''}`}>
      <aside className={`lateral ${gaveta ? 'aberta' : ''}`} aria-label="Menu principal">
        <div className="lateral-topo">
          <span className="marca" title="ALMOX 24 BIS">
            <span className="marca-sigla">A24</span>
            <span className="marca-nome">ALMOX 24 BIS</span>
          </span>
          <button className="botao-icone so-celular" onClick={() => setGaveta(false)} aria-label="Fechar menu"><X size={18} /></button>
        </div>

        <nav className="menu">
          <ItemMenu para="/" rotulo="Hoje" Icone={LayoutDashboard} recolhido={recolhido} fim />
          {GRUPOS.map(g => {
            const fechado = !recolhido && pref.fechados.includes(g) && g !== grupoAtual
            return (
              <div key={g} className={`menu-grupo ${fechado ? 'fechado' : ''}`}>
                <button className="menu-titulo" onClick={() => alternarGrupo(g)} aria-expanded={!fechado} tabIndex={recolhido ? -1 : 0}>
                  <span>{g}</span>
                  <ChevronDown size={14} className="menu-seta" aria-hidden />
                </button>
                <div className="menu-itens">
                  {MODULOS.filter(m => m.grupo === g).map(m => (
                    <ItemMenu key={m.chave} para={`/${m.chave}`} rotulo={m.titulo} Icone={m.icone}
                      ativo={atual === m.chave} recolhido={recolhido} sigla={m.sigla} />
                  ))}
                </div>
              </div>
            )
          })}
          {ehAdmin && (
            <div className="menu-grupo">
              <span className="menu-titulo estatico"><span>Sistema</span></span>
              <div className="menu-itens">
                <ItemMenu para="/importar-siafi" rotulo="Importar SIAFI" Icone={FileUp} recolhido={recolhido} />
                <ItemMenu para="/usuarios" rotulo="Usuários" Icone={UserCog} recolhido={recolhido} />
              </div>
            </div>
          )}
        </nav>

        <div className="lateral-rodape">
          <button className="menu-item alternar so-tela" onClick={alternarMenu}
            title={pref.recolhido ? 'Expandir menu (Ctrl+B)' : 'Recolher menu (Ctrl+B)'} aria-label={pref.recolhido ? 'Expandir menu' : 'Recolher menu'}>
            {pref.recolhido ? <PanelLeftOpen className="menu-icone" size={18} strokeWidth={1.75} /> : <PanelLeftClose className="menu-icone" size={18} strokeWidth={1.75} />}
            <span className="menu-rotulo">Recolher menu</span>
          </button>
        </div>
      </aside>
      {gaveta && <div className="lateral-fundo" onClick={() => setGaveta(false)} />}

      <div className="principal">
        <header className="topo">
          <button className="botao-icone so-celular" onClick={() => setGaveta(true)} aria-label="Abrir menu"><Menu size={20} /></button>
          <span className="so-celular topo-marca">ALMOX 24 BIS</span>
          <span className="espaco" />
          <span className="topo-usuario">
            <span className="avatar" aria-hidden>{(usuario?.nome ?? '?').slice(0, 1)}</span>
            <span className="topo-nome">{usuario?.posto_grad} {usuario?.nome}<small>{usuario?.papel}</small></span>
          </span>
          <button className="botao-icone" onClick={sair} title="Sair" aria-label="Sair"><LogOut size={18} /></button>
        </header>
        <main className="conteudo">{children}</main>
      </div>
    </div>
  )
}
