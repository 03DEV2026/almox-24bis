import { useEffect, type ReactNode } from 'react'

// Pop-up padrão: fecha pelo X, pela tecla Esc ou clicando fora
export function Janela({ titulo, children, onFechar, larga }: {
  titulo: ReactNode
  children: ReactNode
  onFechar: () => void
  larga?: boolean
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onFechar()
    document.addEventListener('keydown', tecla)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', tecla)
      document.body.style.overflow = ''
    }
  }, [onFechar])

  return (
    <div className="fundo" onMouseDown={e => e.target === e.currentTarget && onFechar()}>
      <div className={`janela ${larga ? 'larga' : ''}`} role="dialog" aria-modal="true">
        <header className="janela-topo">
          <div className="janela-titulo">{titulo}</div>
          <button className="botao-icone" onClick={onFechar} aria-label="Fechar">✕</button>
        </header>
        <div className="janela-corpo">{children}</div>
      </div>
    </div>
  )
}
