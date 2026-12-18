// Pack the Lucide outline paths as typed resources for all Compose hosts.
const icons = require('lucide')
const fs = require('node:fs')
const path = require('node:path')
const names=['LayoutGrid','ClipboardList','Store','Bean','Bell','ChevronRight','Search','UserRoundPlus','Truck','RefreshCw','LogOut','Users','ArrowUpRight','X','Check','Package','ChevronLeft','Eye','EyeOff','ArrowRight','ChartNoAxesCombined','UserRound','LockKeyhole','CircleCheck','SlidersHorizontal']
const render = {
  path: a=>a.d,
  rect: a=>{
    const x=+a.x,y=+a.y,w=+a.width,h=+a.height,r=+a.rx||0
    return `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} -${r} ${r}h-${w-2*r}q-${r} 0 -${r} -${r}v-${h-2*r}q0 -${r} ${r} -${r}Z`
  },
  circle: ({cx,cy,r})=>`M${cx-r} ${cy}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 -${2*r} 0Z`,
  polyline: a=>'M'+a.points,
  line: a=>`M${a.x1} ${a.y1}L${a.x2} ${a.y2}`
}
// Each SVG element starts at the origin, including relative moveto and its implicit lineto pairs.
const shapes = names.map(id=> '    '+id+'("'+icons[id].map(([type,v])=>'M0 0 '+render[type](v)).join(' ')+'")')
fs.writeFileSync(path.resolve(__dirname,'../composeApp/src/commonMain/kotlin/cafe/Glyph.kt'),
  '// Generated from Lucide via scripts/icons.cjs. See resources/LUCIDE-LICENSE.\npackage cafe\n\ninternal enum class Glyph(val vector: String) {\n'+shapes.join(',\n')+'\n}\n')
