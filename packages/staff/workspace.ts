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
    window.addEventListener('pagehide', reset)
    return () => window.removeEventListener('pagehide', reset)
  }, [store])
  const state = useSyncExternalStore(store.subscribe, store.getState)
  return useMemo(() => ({ ...state, ...select(state), ...store.actions } as const), [state, store])
}

export type Workspace = ReturnType<typeof useWorkspace>
