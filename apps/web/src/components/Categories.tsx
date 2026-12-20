import { useState } from 'react'
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { type CategoryInput, type ProductCategory } from '@client'
import { CATALOG } from '@staff/config'
import { categoryOptions, optionDrafts, parseList, validList } from '@staff/catalog'
import { zh } from '@staff/zh'
import { useAction, useOperations } from '../operations'
import { Sheet } from './Common'
import { ChoiceSetting } from './AttributeChoices'

interface Props {
  categories: ProductCategory[]
  used: Set<string>
  close: () => void
  onSave: () => void
}

export function CategoryManager({categories,used,close,onSave}: Props) {
  const {api}=useOperations()
  const task=useAction()
  const [editing,setEditing]=useState(false)
  const [selected,setSelected]=useState<ProductCategory>()
  const [pendingDelete,setPendingDelete]=useState<ProductCategory>()
  const [name,setName]=useState('')
  const [description,setDescription]=useState('')
  const [attributes,setAttributes]=useState('')
  const names=parseList(attributes)
  const [choices,setChoices]=useState(()=>optionDrafts())
  const [tags,setTags]=useState('')
  const [notice,setNotice]=useState('')
  const reset = () => {
    setSelected(undefined)
    setPendingDelete(undefined)
    setEditing(false)
    task.setError('')
  }
  const edit = (category?:ProductCategory) => {
    reset()
    setNotice('')
    setSelected(category)
    setName(category?.name ?? '')
    setDescription(category?.description ?? '')
    setAttributes((category?.attributeNames ?? []).join(zh.fieldDivider))
    setChoices(optionDrafts(category))
    setTags((category?.tags ?? []).join(zh.fieldDivider))
    setEditing(true)
  }
  const done = (label:string) => {
    reset()
    setNotice(label)
    onSave()
  }
  const save = () => {
    const attributeOptions=categoryOptions(names,choices)
    if (!attributeOptions) return task.setError(zh.invalidChoices)
    const input: CategoryInput = {
      name:name.trim(),description:description.trim(),attributeNames:names,attributeOptions,tags:parseList(tags),
      ...(selected ? {version:selected.version} : {}),
    }
    if (!input.name) return task.setError(zh.requiredName)
    if (categories.some(c=>c.id!==selected?.id && c.name.toLowerCase()===input.name.toLowerCase()))
      return task.setError(zh.categoryDuplicate)
    if (!validList(input.attributeNames) || !validList(input.tags)) return task.setError(zh.invalidList)
    void task.run(()=>selected ? api.updateCategory(selected.id,input) : api.createCategory(input),
      ()=>done(zh.categorySaved))
  }
  return <Sheet title={zh.manageCategories} close={close} busy={task.busy}>
    {editing ? <form className="category-editor" onSubmit={e=>{e.preventDefault();save()}}>
      <button type="button" className="link" onClick={reset} disabled={task.busy}><ChevronLeft/>{zh.allCategories}</button>
      <h3>{selected?zh.editCategory:zh.newCategory}</h3>
      <label>{zh.categoryName}
        <input required autoComplete="off" maxLength={CATALOG.nameLimit} placeholder={zh.categoryHint}
          value={name} onChange={e=>setName(e.target.value)}/>
      </label>
      <label>{zh.categoryDescription}
        <textarea rows={3} maxLength={CATALOG.descriptionLimit} value={description} onChange={e=>setDescription(e.target.value)}/>
      </label>
      <label>{zh.categoryTemplate}
        <input value={attributes} placeholder={zh.categoryTemplateTip} onChange={e=>setAttributes(e.target.value)}/>
      </label>
      {!!names.length && <section className="choice-settings">
        <h3>{zh.choiceSettings}</h3>
        <p>{zh.choiceLimitHint}</p>
        {names.slice(0,CATALOG.fieldLimit).map(field=>{
          const key=field.toLowerCase()
          return <ChoiceSetting key={key} name={field} draft={choices.get(key) ?? {text:'',multiple:false}}
            change={draft=>setChoices(previous=>new Map(previous).set(key,draft))}/>
        })}
      </section>}
      <label>{zh.categoryTags}
        <input value={tags} placeholder={zh.categoryTagsTip} onChange={e=>setTags(e.target.value)}/>
      </label>
      <p>{zh.templateHelp}</p>
      {task.error && <p role="alert">{task.error}</p>}
      <button className="primary" disabled={task.disabled}>{zh.save}</button>
    </form> : <>
      <button className="primary" onClick={()=>edit()} disabled={task.disabled}><Plus/>{zh.newCategory}</button>
      {notice && <div role="status" className="notice">{notice}</div>}
      {task.error && <p role="alert">{task.error}</p>}
      {categories.map(entry=><article className="category-row" key={entry.id}>
        <div className="row">
          <b>{entry.name}</b>
          <div className="actions">
            <button className="link" disabled={task.disabled} onClick={()=>edit(entry)}><Pencil/>{zh.edit}</button>
            {entry.id!==CATALOG.coffee && <button disabled={task.disabled} aria-label={zh.categoryDelete}
              onClick={()=>{setNotice('');task.setError('');setPendingDelete(entry)}}><Trash2/></button>}
          </div>
        </div>
        {entry.description && <p>{entry.description}</p>}
        {!!entry.attributeNames?.length && <p>{entry.attributeNames.join(zh.separator)}</p>}
        {!!entry.tags?.length && <div className="tags">{entry.tags.map(tag=><span key={tag}>{tag}</span>)}</div>}
        {pendingDelete?.id===entry.id && <div className="category-confirm">
          <p>{used.has(entry.id)?zh.categoryInUse:zh.confirmRemoveCategory}</p>
          <button disabled={task.busy} onClick={()=>setPendingDelete(undefined)}>{zh.cancelEdit}</button>
          {!used.has(entry.id) && <button className="primary" disabled={task.disabled}
            onClick={()=>void task.run(()=>api.deleteCategory(entry.id),()=>done(zh.categoryDeleted))}>{zh.categoryDelete}</button>}
        </div>}
      </article>)}
    </>}
  </Sheet>
}
