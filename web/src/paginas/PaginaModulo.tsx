import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { moduloPorChave } from '../modulos/config'
import { Lista } from '../componentes/Lista'
import { Ficha } from '../componentes/Ficha'
import { Formulario } from '../componentes/Formulario'

export function PaginaModulo() {
  const { modulo: chave, id } = useParams()
  const nav = useNavigate()
  const modulo = moduloPorChave(chave ?? '')
  const [versao, setVersao] = useState(0)
  const [novo, setNovo] = useState(false)

  if (!modulo) return <p>Módulo não encontrado.</p>
  const voltar = () => nav(`/${modulo.chave}${window.location.search}`)

  return (
    <>
      <Lista modulo={modulo} versao={versao} onNovo={() => setNovo(true)} />
      {id && <Ficha key={`${modulo.chave}-${id}`} modulo={modulo} id={Number(id)} onFechar={voltar} onAlterado={() => setVersao(v => v + 1)} />}
      {novo && (
        <Formulario modulo={modulo} onFechar={() => setNovo(false)}
          onSalvo={novoId => { setNovo(false); setVersao(v => v + 1); nav(`/${modulo.chave}/${novoId}`) }} />
      )}
    </>
  )
}
