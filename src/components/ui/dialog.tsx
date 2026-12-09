import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './button.tsx'

export function Dialog({title, children, close, wide = false}: {title: string; children: ReactNode; close: () => void; wide?: boolean}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={ref} className={wide ? 'dialog dialog-wide' : 'dialog'} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close() }}>
    <header className="dialog-head">
      <h2 id={titleId}>{title}</h2>
      <Button size="icon" variant="ghost" aria-label="Close dialog" onClick={close}><X size={22} /></Button>
    </header>
    {children}
  </dialog>
}
