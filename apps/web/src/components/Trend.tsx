import { useState } from 'react'
import { money, type Order } from '@client'
import { zh } from '@staff/zh'
import { paidTimeline } from '@staff/summary'
import { FEN_PER_YUAN, PERIOD } from '@staff/config'

const terms = [PERIOD.week, PERIOD.fortnight, PERIOD.month]
const labels = [zh.week, zh.fortnight, zh.month]
const grid = [0, 1, 2, 3, 4]
const plotWidth = 100
const plotHeight = 100
const formatAxis = new Intl.NumberFormat(zh.locale, { maximumFractionDigits: 2 })
export function Trend({orders}: {orders: Order[]}) {
  const [days, setDays] = useState<number>(PERIOD.week)
  const [active, setActive] = useState<number>()
  const timeline = paidTimeline(orders, days)
  const max = Math.max(...timeline.map(day => day.amount), 1)
  const base = Math.pow(10, Math.floor(Math.log10(max / (grid.length - 1))))
  const step = Math.ceil(max / (grid.length - 1) / base) * base
  const ceiling = step * (grid.length - 1)
  const points = timeline.map(({amount}, i) => ({
    x: plotWidth * i / (days-1),
    y: plotHeight * (1 - amount / ceiling),
  }))
  const path = 'M'+points.map(p => p.x + ' ' + p.y).join(' L')
  const skip = Math.ceil((days - 1) / (PERIOD.week - 1))
  return (
    <section className="card trend">
      <div className="row">
        <h2>{zh.salesTrend}</h2>
        <div className="segments">
          {terms.map((n,i) => <button key={n} aria-pressed={days===n} onClick={() => {
            setActive(undefined)
            setDays(n)
          }}>{labels[i]}</button>)}
        </div>
      </div>
      <p>{zh.placementDate}{zh.separator}{zh.trendUnit}</p>
      <div className="plot">
        {grid.map(index => <div key={index} className="axis" style={{bottom:index * plotHeight / (grid.length - 1) + '%'}}>
          <span>{formatAxis.format(index * step / FEN_PER_YUAN)}</span>
        </div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs><linearGradient x1="0" y1="0" x2="0" y2="1" id="amber">
            <stop stopColor="var(--ginger)" stopOpacity=".44"/>
            <stop offset="1" stopColor="var(--ginger)" stopOpacity=".02"/>
          </linearGradient></defs>
          <path fill="url(#amber)" d={path+' L100 100 L0 100 Z'}/>
          <path stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" fill="none" d={path}/>
        </svg>
        {timeline.map((item,i) => {
          const {x,y}=points[i]
          const visible = i===days-1 || (i % skip === 0 && days-1-i>=skip)
          return <div key={item.date} style={{left:x+'%'}} className="chart-day">
            <button style={{top:y+'%'}} className="chart-dot"
              aria-label={[item.date,money(item.amount),item.count + zh.chartFeedback].join(zh.separator)}
              onFocus={()=>setActive(i)} onBlur={()=>setActive(undefined)} onMouseEnter={()=>setActive(i)}
              onMouseLeave={()=>setActive(undefined)} onClick={()=>setActive(i)} />
            {visible && <span>{item.date.slice(5).replace('-','/')}</span>}
            {active===i && <output className="plot-tip" style={{top:y+'%',transform:
              x>75 ? 'translate(-90%,-105%)' : x<25 ? 'translate(-10%,-105%)' : 'translate(-50%,-105%)'}}>
              {item.date}<b>{money(item.amount)}</b>{item.count} {zh.chartFeedback}
            </output>}
          </div>
        })}
      </div>
    </section>
  )
}
