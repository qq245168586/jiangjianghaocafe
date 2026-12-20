import { Check } from 'lucide-react'
import type { CategoryAttributeOptions } from '@client'
import { changeOption, optionSelected, type AttributeFilters, type OptionDraft } from '@staff/catalog'
import { zh } from '@staff/zh'

interface ChoiceProps {
  group?:CategoryAttributeOptions
  value:string
  change:(value:string)=>void
}

export function AttributeChoices({group,value,change}:ChoiceProps) {
  if (!group?.values.length) return null
  return <div className="tags attribute-choices">
    {group.values.map(option=>{
      const selected=optionSelected(value,option,group)
      const next=changeOption(value,option,group)
      return <button type="button" key={option} aria-pressed={selected} disabled={next===undefined}
        title={next===undefined ? zh.valueTooLong : undefined} onClick={()=>next!==undefined && change(next)}>
        {selected && <Check/>}{option}
      </button>
    })}
  </div>
}

interface SettingProps {
  name:string
  draft:OptionDraft
  change:(draft:OptionDraft)=>void
}

export function ChoiceSetting({name,draft,change}:SettingProps) {
  return <div className="choice-setting">
    <div className="row">
      <b>{name}</b>
      <label>
        <input type="checkbox" aria-label={name+zh.multipleChoices} checked={draft.multiple}
          onChange={e=>change({...draft,multiple:e.target.checked})}/>
        {zh.multipleChoices}
      </label>
    </div>
    <textarea aria-label={name+zh.choiceSettings} placeholder={zh.choiceHint} rows={2} value={draft.text}
      onChange={e=>change({...draft,text:e.target.value})}/>
  </div>
}

interface FilterProps {
  groups:CategoryAttributeOptions[]
  selected:AttributeFilters
  toggle:(name:string,value:string)=>void
  clear:()=>void
}

export function AttributeFilterPanel({groups,selected,toggle,clear}:FilterProps) {
  if (!groups.length) return null
  return <section className="card attribute-filters">
    <div className="row">
      <h3>{zh.attributeFilters}</h3>
      <button className="link" onClick={clear}>{zh.clearFilters}</button>
    </div>
    {groups.map(({name,values})=><div className="filter-options" key={name}>
      <b>{name}</b>
      <div className="tags">
        {values.map(value=>{
          const checked=selected.get(name)?.includes(value) ?? false
          return <button key={value} aria-pressed={checked} onClick={()=>toggle(name,value)}>
            {checked && <Check/>}{value}
          </button>
        })}
      </div>
    </div>)}
  </section>
}
