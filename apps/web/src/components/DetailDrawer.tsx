import { View, type ViewProps } from '../views'
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { zh } from '@staff/zh'
import type { ReactElement } from 'react'

export function DetailDrawer({ vm, children }: ViewProps<typeof View.DetailDrawer> & { children: ReactElement }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [vm.panel])
  if (vm.panel === undefined) return null
  return (
    <dialog ref={ref} aria-labelledby="drawer-title"
            onCancel={e => { e.preventDefault(); vm.close() }}
            onClick={e => { if (e.target === e.currentTarget) vm.close() }}>
      <section className="drawer">
        <div className="row">
          <h2 id="drawer-title">{vm.title}</h2>
          <button aria-label={zh.close} disabled={vm.busy} onClick={vm.close}><X /></button>
        </div>
        {children}
        {(vm.error || vm.offline) && <p role="alert">{vm.error || zh.stale}</p>}
      </section>
    </dialog>
  )
}
