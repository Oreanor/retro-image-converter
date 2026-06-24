import type { ReactNode } from 'react'

interface Props {
  active: boolean
  title: string
  onClick: () => void
  children: ReactNode
}

export function ToolButton({ active, title, onClick, children }: Props) {
  return (
    <button className={'tool-btn' + (active ? ' active' : '')} onClick={onClick} title={title}>
      {children}
    </button>
  )
}
