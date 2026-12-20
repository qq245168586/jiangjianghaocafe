import { baseKeymap, setBlockType, toggleMark } from 'prosemirror-commands'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node as DocNode } from 'prosemirror-model'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { isInTable, goToNextCell, selectedRect, tableEditing } from 'prosemirror-tables'
import { schema, safeHref } from './article-model'

const {nodes,marks}=schema
export function startState(doc:DocNode,openLink:()=>void) {
  return EditorState.create({
    doc,plugins:[
      history(),keymap({
        'Mod-z':undo,'Mod-Shift-z':redo,'Mod-y':redo,
        'Mod-b':toggleMark(marks.bold),'Mod-i':toggleMark(marks.italic),'Mod-u':toggleMark(marks.underline),
        'Mod-k':()=>{openLink();return true},
        Tab:goToNextCell(1),'Shift-Tab':goToNextCell(-1),
        'Shift-Enter':(state,dispatch)=>{dispatch?.(state.tr.insertText('\n'));return true},
      }),keymap(baseKeymap),tableEditing(),
    ],
  })
}

export function marksAt(state:EditorState) {
  return state.storedMarks ?? state.selection.$from.marks()
}
export function status(state:EditorState) {
  const {empty,from,to,$from,$to}=state.selection
  const marked=(mark:typeof marks.bold)=>empty ? Boolean(mark.isInSet(marksAt(state))) : state.doc.rangeHasMark(from,to,mark)
  const table=isInTable(state) ? selectedRect(state) : undefined
  return {
    bold:marked(marks.bold),italic:marked(marks.italic),underline:marked(marks.underline),
    heading:$from.parent.type===nodes.heading, isText:$from.parent.isTextblock && $from.sameParent($to),
    undo:undo(state),redo:redo(state),table,
  }
}
export const toggleHeading:Command=(state,dispatch,view)=>{
  const heading=state.selection.$from.parent.type===nodes.heading
  return setBlockType(heading?nodes.paragraph:nodes.heading)(state,dispatch,view)
}

export const insertBlock=(block:DocNode):Command=>(state,dispatch)=>{
  if (isInTable(state)) return false
  // A block inserted next to a formatted run must not inherit its inline mark.
  const tr=state.tr.replaceSelectionWith(block,false)
  let pos:number|undefined
  tr.doc.forEach((node,start)=>{ if (node===block) pos=start })
  if (pos===undefined) return false
  const end=pos+block.nodeSize
  if (end===tr.doc.content.size) tr.insert(end,nodes.paragraph.create())
  const target=block.type===nodes.table ? pos+1 : end
  tr.setSelection(TextSelection.near(tr.doc.resolve(target),1))
  dispatch?.(tr.scrollIntoView())
  return true
}
export const isolated=(command:Command):Command=>(state,dispatch,view)=>
  command(state,dispatch ? transaction=>dispatch(closeHistory(transaction)) : undefined,view)

export interface LinkDraft {
  from:number
  to:number
  text:string
  href:string
  existing:boolean
}

export function linkDraft(state:EditorState):LinkDraft | undefined {
  const {empty,$from,$to}=state.selection
  if (!$from.parent.isTextblock || !$from.sameParent($to)) return
  let {from,to}=state.selection
  const link=marks.link.isInSet(marksAt(state))
  // A single link can span bold, italic and plain runs. Edit its entire range.
  if (empty && link) {
    $from.parent.forEach((child,offset)=>{
      if (!link.isInSet(child.marks)) return
      const start=$from.start()+offset, end=start+child.nodeSize
      if (start<=from && end>=from) from=start
      if (start<=to && end>=to) to=end
    })
    while (from>$from.start() && link.isInSet(state.doc.resolve(from).nodeBefore?.marks ?? [])) {
      from-=state.doc.resolve(from).nodeBefore!.nodeSize
    }
  }
  return {from,to,text:state.doc.textBetween(from,to),href:link?.attrs.href ?? '',existing:Boolean(link)}
}

export function updateLink(draft:LinkDraft,remove=false):Command {
  return (state,dispatch)=>{
    const {from,to}=draft
    const href=safeHref(draft.href)
    if (!remove && !href) return false
    const tr=state.tr.removeMark(from,to,marks.link)
    if(!remove) {
      const title=draft.text.trim()?draft.text:href
      const target=marks.link.create({href})
      if(state.doc.textBetween(from,to)===title) tr.addMark(from,to,target)
      else tr.replaceWith(from,to,schema.text(title,target.addToSet(marksAt(state))))
      tr.setSelection(TextSelection.create(tr.doc,from+title.length))
      tr.removeStoredMark(marks.link)
    }
    dispatch?.(tr.scrollIntoView())
    return true
  }
}
