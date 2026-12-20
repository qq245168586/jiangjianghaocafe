import { lazy, Suspense, useMemo, useState } from 'react'
import { bindActions, project, View } from './views'
import { CustomerDetail } from './components/CustomerDetail'
import { CustomerForm } from './components/CustomerForm'
import { OrderDetail } from './components/OrderDetail'
import { Dispatch, DispatchDetail } from './components/Dispatch'
import { Tool } from '@staff/model'
import { OperationsContext, toolsFor } from './operations'
import { Catalogue } from './components/Catalogue'
import { Reports, Team } from './components/Management'
import { Input } from '@staff/fields'
import {
  BookOpenText, ChartNoAxesCombined, Coffee, Users, CalendarDays, LayoutDashboard, ClipboardList, Building2, Bell, LogOut, RefreshCw, Plus,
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

const Knowledge = lazy(() => import('./components/Knowledge').then(m => ({default:m.Knowledge})))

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
  [Tab.Messages]: { content: (vm: Model) => <Inbox {...project({...vm,openOrder:vm.openMessage}, View.Inbox)} />, icon: Bell },
}

const tools = {
  [Tool.Catalog]: { icon: Coffee, owner:false, content: (vm:Model) => <Catalogue admin={vm.admin} /> },
  [Tool.Knowledge]: { icon: BookOpenText, owner:false, content: (vm:Model) => <Suspense fallback={<p role="status">{zh.loading}</p>}><Knowledge admin={vm.admin} /></Suspense> },
  [Tool.Reports]: { icon: ChartNoAxesCombined, owner:false, content: (vm:Model) => <Reports admin={vm.admin} /> },
  [Tool.Team]: { icon: Users, owner:true, content: (vm:Model) => <Team customers={vm.customers} sales={vm.sales} onOwner={vm.selectOwner} /> },
}
const dateLabel = new Intl.DateTimeFormat(zh.locale, { year:'numeric', month:'long', day:'numeric', weekday:'short', timeZone:zh.calendarZone })
export function App() {
  const client = useMemo(makeStaffClient, [])
  const vm = bindActions(useWorkspace(client, Boolean(API_BASE_URL)))
  const api = useMemo(() => toolsFor(client), [client])
  const [refreshId, refresh] = useState(0)
  if (!vm.user) return <SessionForm {...project(vm, View.SessionForm)} />
  const profile = (
        <section className="row profile">
          <i className="avatar">{vm.user.name[0]}</i><div><b>{vm.user.name}</b><small>{zh.role[vm.user.role]}</small></div>
          <button title={zh.logout} aria-label={zh.logout} disabled={vm.busy} onClick={vm.logout}><LogOut /></button>
        </section>
  )
  if (vm.dispatch) return <div className="dispatch">
    <header><div className="row dispatch-inner"><Brand/>{profile}</div></header>
    <Dispatch {...project(vm,View.Dispatch)}/>
    {vm.panel===Panel.Order && <DetailDrawer {...project(vm,View.DetailDrawer)}>
      <DispatchDetail {...project(vm,View.DispatchDetail)}/>
    </DetailDrawer>}
  </div>
  const tool = vm.tool && (vm.admin || !tools[vm.tool].owner) ? vm.tool : undefined
  const content = tool ? tools[tool].content : destinations[vm.tab].content
  const unread = vm.messages.filter(m => !m.read).length
  const reload = () => { refresh(id => id + 1); void vm.refresh() }
  const showPicker = !tool && vm.admin && vm.tab !== Tab.Messages && !vm.linked
  return (
    <OperationsContext.Provider value={{api, offline:vm.offline,refreshId,expire:vm.logout}}>
    <div className="shell">
      <aside>
        <Brand />
        <nav>
          <small>{zh.operations}</small>
          {Object.values(Tab).map(tab => {
            const Icon = destinations[tab].icon
            return (
              <button key={tab} className={!tool && vm.tab === tab ? 'current' : ''}
                      aria-current={!tool && vm.tab === tab ? 'page' : undefined} onClick={() => vm.navigate(tab)}>
                <Icon />{vm.tabs[tab]}
              </button>
            )
          })}
          <small>{zh.business}</small>
          {Object.values(Tool).filter(id=>vm.admin || !tools[id].owner).map(id=>{
            const Icon=tools[id].icon
            return <button key={id} className={tool===id?'current':''} aria-current={tool===id?'page':undefined}
              onClick={()=>vm.openTool(id)}><Icon/>{zh[id]}</button>
          })}
        </nav>
        {profile}
      </aside>
      <main>
        <header className="row">
          <span>{zh.company}</span>
          <div className="actions">
            <span className="calendar"><CalendarDays/>{dateLabel.format(new Date())}</span>
            <button title={zh.refresh} aria-label={zh.refresh} disabled={vm.busy} onClick={reload}><RefreshCw /></button>
            <button onClick={() => vm.navigate(Tab.Messages)}><Bell />{zh.messages}{unread>0 && <b className="count">{unread}</b>}</button>
          </div>
        </header>
        <section className="content" aria-busy={vm.busy}>
          <div className="row heading">
            <h1>{tool ? zh[tool] : vm.tabs[vm.tab]}</h1>
            <div className="actions">
              {showPicker && (
                <SalesPicker sales={vm.sales} currentUserId={vm.user.id} value={vm.filter}
                             onPick={id => vm.setField(Input.Filter, id)} />
              )}
              {!tool && vm.tab === Tab.Customers && (
                <button className="primary" onClick={() => vm.openCustomer()}><Plus />{zh.addCustomer}</button>
              )}
            </div>
          </div>
          {vm.panel === undefined && (vm.offline || vm.error) && (
            <div className="row notice" role="alert">
              {vm.error || zh.stale}
              <button disabled={vm.busy} onClick={reload}>{zh.retry}</button>
            </div>
          )}
          {vm.notice && <div className="notice" role="status">{vm.notice}</div>}
          {content(vm)}
        </section>
      </main>
      {vm.panel !== undefined && <DetailDrawer {...project(vm, View.DetailDrawer)}>{panels[vm.panel](vm)}</DetailDrawer>}
    </div>
    </OperationsContext.Provider>
  )
}
