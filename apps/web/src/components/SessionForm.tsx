import { View, type ViewProps } from '../views'
import { ArrowRight, LockKeyhole, UserRound } from 'lucide-react'
import { zh } from '@staff/zh'
import { Brand } from './Brand'

export function SessionForm({ vm }: ViewProps<typeof View.SessionForm>) {
  return (
    <main className="login">
      <div className="vista">
        <Brand />
        <strong>{zh.slogan}</strong>
      </div>
      <form onSubmit={event => { event.preventDefault(); void vm.login() }}>
        <div><span className="service">{zh.tagline}</span><h1>{zh.welcome}</h1></div>
        <label>
          {zh.account}
          <span className="input-row">
            <UserRound />
            <input value={vm.account} onChange={e => vm.updateAccount(e.target.value)}
                   autoComplete="username" placeholder={zh.accountHint} required disabled={vm.busy} />
          </span>
        </label>
        <label>
          {zh.password}
          <span className="input-row">
            <LockKeyhole />
            <input type="password" value={vm.password} onChange={e => vm.updatePassword(e.target.value)}
                   autoComplete="current-password" placeholder={zh.passwordHint} required disabled={vm.busy} />
          </span>
        </label>
        {vm.error && <p role="alert">{vm.error}</p>}
        <button className="primary" disabled={vm.busy}>{vm.busy ? zh.loading : zh.login}<ArrowRight /></button>
      </form>
      <footer>{zh.company}</footer>
    </main>
  )
}
