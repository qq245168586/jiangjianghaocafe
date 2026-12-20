import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { StaffClient } from '@client'
import { select } from './model'
import { createWorkspaceStore } from './store'

export { Tab, Panel, shortTime, statuses, kinds } from './model'

/** Keep the client instance stable for the lifetime of each shell. */
export function useWorkspace(client: StaffClient, apiAvailable = true) {
  const store = useMemo(() => createWorkspaceStore(client, apiAvailable), [client, apiAvailable])
  useEffect(() => {
    const reset = store.resetSession
    let live = true
    // The first development StrictMode mount is disposed synchronously.
    // Consume the rotating cookie only on the surviving mount.
    queueMicrotask(() => { if (live) void store.restoreSession() })
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void store.restoreSession()
    }
    window.addEventListener('pagehide', reset)
    window.addEventListener('pageshow', resume)
    return () => {
      live = false
      window.removeEventListener('pagehide', reset)
      window.removeEventListener('pageshow', resume)
    }
  }, [store])
  const state = useSyncExternalStore(store.subscribe, store.getState)
  return useMemo(() => ({ ...state, ...select(state), ...store.actions } as const), [state, store])
}

export type Workspace = ReturnType<typeof useWorkspace>
