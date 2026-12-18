import { useMemo } from 'react'
import { bindActions, project, View } from './views'
import { CustomerDetail } from './components/CustomerDetail'
import { CustomerForm } from './components/CustomerForm'
import { OrderDetail } from './components/OrderDetail'
import { Input } from '@staff/fields'
import {
  LayoutDashboard, ClipboardList, Building2, Bell, LogOut, RefreshCw, Plus,
} from 'lucide-react'
import { zh } from '@staff/zh'
import { Panel, Tab, useWorkspace } from '@staff/workspace'
import { API_BASE_URL } from './config'
import { makeStaffClient } from './api'
import { Brand } from './components/Brand'
import { SessionForm } from './components/SessionForm'
import { Dashboard } from './components/Dashboard'
import { Directory, Inbox } from './components/Directories'
import { DetailDrawer } from './components/DetailDrawer'
import { SalesPicker } from './components/SalesPicker'

type Model = ReturnType<typeof bindActions>
const panels = {
  [Panel.Order]: (vm: Model) => <OrderDetail {...project(vm, View.OrderDetail)} />,
  [Panel.Customer]: (vm: Model) => <CustomerDetail {...project(vm, View.CustomerDetail)} />,
  [Panel.Create]: (vm: Model) => <CustomerForm {...project(vm, View.CustomerForm)} />,
}
const directory = (vm: Model) => <Directory {...project(vm, View.Directory)} />
const destinations = {
  [Tab.Home]: { content: (vm: Model) => <Dashboard {...project(vm, View.Dashboard)} />, icon: LayoutDashboard },
  [Tab.Orders]: { content: directory, icon: ClipboardList },
  [Tab.Customers]: { content: directory, icon: Building2 },
  [Tab.Messages]: { content: (vm: Model) => <Inbox {...project(vm, View.Inbox)} />, icon: Bell },
}

export function App() {
  const client = useMemo(makeStaffClient, [])
  const vm = bindActions(useWorkspace(client, Boolean(API_BASE_URL)))
  if (!vm.user) return <SessionForm {...project(vm, View.SessionForm)} />
  const content = destinations[vm.tab].content
  const showPicker = vm.admin && vm.tab !== Tab.Messages && !vm.linked
  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav>
          {Object.values(Tab).map(tab => {
            const Icon = destinations[tab].icon
            return (
              <button key={tab} className={vm.tab === tab ? 'current' : ''}
                      aria-current={vm.tab === tab ? 'page' : undefined} onClick={() => vm.navigate(tab)}>
                <Icon />{vm.tabs[tab]}
              </button>
            )
          })}
        </nav>
        <section className="row profile">
          <div><b>{vm.user.name}</b><small>{zh.role[vm.user.role]}</small></div>
          <button title={zh.logout} aria-label={zh.logout} disabled={vm.busy} onClick={vm.logout}><LogOut /></button>
        </section>
      </aside>
      <main>
        <header className="row">
          <span>{zh.company}</span>
          <div className="actions">
            <button title={zh.refresh} aria-label={zh.refresh} disabled={vm.busy} onClick={vm.refresh}><RefreshCw /></button>
            <button onClick={() => vm.navigate(Tab.Messages)}><Bell />{zh.messages}</button>
          </div>
        </header>
        <section className="content" aria-busy={vm.busy}>
          <div className="row heading">
            <h1>{vm.tabs[vm.tab]}</h1>
            <div className="actions">
              {showPicker && (
                <SalesPicker sales={vm.sales} currentUserId={vm.user.id} value={vm.filter}
                             onPick={id => vm.setField(Input.Filter, id)} />
              )}
              {vm.tab === Tab.Customers && (
                <button className="primary" onClick={() => vm.openCustomer()}><Plus />{zh.addCustomer}</button>
              )}
            </div>
          </div>
          {vm.panel === undefined && (vm.offline || vm.error) && (
            <div className="row notice" role="alert">
              {vm.error || zh.stale}
              <button disabled={vm.busy} onClick={vm.refresh}>{zh.retry}</button>
            </div>
          )}
          {vm.notice && <div className="notice" role="status">{vm.notice}</div>}
          {content(vm)}
        </section>
      </main>
      {vm.panel !== undefined && <DetailDrawer {...project(vm, View.DetailDrawer)}>{panels[vm.panel](vm)}</DetailDrawer>}
    </div>
  )
}
