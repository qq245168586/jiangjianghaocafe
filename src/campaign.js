// One scalable composition for the review page, printable SVG and PNG.
function brandArtwork() {
  const { name, company, slogan, caption, espresso, vermilion } = IDENTITY
  const [brave, right] = slogan.split('，')
  const paper = '#FFF3D7', amber = '#FFB23D', ink = '#37201A'
  const contents = svg => svg.slice(svg.indexOf('>')+1,svg.lastIndexOf('</svg>'))
  const spark = (x,y,s,c=ink) => `<path transform="translate(${x} ${y}) scale(${s})" fill="${c}" d="M0 -42Q4 -5 32 0Q4 3 0 42Q-4 5-32 0Q-4-3 0-42Z"/>`
  const bean = (x,y,angle,s=1) => `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})"><ellipse rx="25" ry="36" fill="${ink}"/><path d="M-5 -34 C16 -12 -15 2 4 35 C-23 9 7 -9 -5 -34" fill="${amber}"/><path d="M1 -28Q15 -24 16 -9Q11 -19 1 -28" fill="${paper}"/></g>`
  const letters = (value,x,y,size,color) => {
    const type=`font-size="${size}" letter-spacing="-9" stroke-linejoin="round" font-weight="900" font-family="Songti SC,STSong,Noto Serif CJK SC,serif"`
    return `<g transform="translate(${x} ${y})" ${type}>
      <text x="5" y="12" fill="${ink}" stroke="${ink}" stroke-width="23">${value}</text>
      <text fill="${paper}" stroke="${paper}" stroke-width="23">${value}</text>
      <text fill="${color}" stroke="${color}" stroke-width="7">${value}</text></g>`
  }
  const rays=Array.from({length:24},(_,i)=>`<path transform="rotate(${i*15})" d="M-25 -590L-5 -30 26 -590Z"/>`).join('')
  const smile = contents(MARK)
  const cup = `<g transform="translate(1335 625) rotate(10) scale(1.01)">
    <path d="M-136 -125H137L105 189Q105 215 0 215Q-105 215-105 189Z" fill="${vermilion}" stroke="${ink}" stroke-width="5"/>
    <path d="M-130 -84Q5 -50 130 -84L107 133Q0 166-108 133Z" fill="${paper}"/>
    <g transform="translate(-51 -47) scale(1.6)" fill="${vermilion}">${smile}</g>
    <text text-anchor="middle" y="86" font-size="26" fill="${espresso}" font-weight="900" letter-spacing="1">${name}</text>
    <text text-anchor="middle" y="108" font-family="Arial,sans-serif" font-size="11.5" fill="${espresso}" letter-spacing="2.7" font-weight="700">${caption}</text>
    <path d="M85 -123Q95 37 60 208L104 196L138 -129Z" fill="${ink}" opacity=".12"/>
    <path d="M-152 -144L-139 -151L-133 -183Q-131 -200 0 -200Q132 -200 133 -183L138 -151L151 -144L155 -116C126 -90-125 -90-155 -116Z" fill="${ink}"/>
    <path d="M-122 -181Q-14 -160 117 -181M-141 -141Q-16 -112 139 -141" stroke="#B7855F" stroke-width="3" fill="none" stroke-linecap="round"/>
    <path d="M-84 -153H-36M-108 -126L-68 -121" stroke="${paper}" stroke-width="5" stroke-linecap="round"/>
  </g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1600" height="940" viewBox="0 0 1600 940" role="img" aria-label="${name}　${slogan}" font-family="PingFang SC,Microsoft YaHei,sans-serif">
  <title>${name} · ${slogan}</title>
  <defs>
    <pattern id="screen-dots" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.6" fill="#7d2b10" opacity=".24"/></pattern>
    <clipPath id="red-sun"><circle cx="1292" cy="503" r="472"/></clipPath>
    <linearGradient id="paper-glow" x2="0.98" y2="0.28"><stop stop-color="#FFDA81"/><stop offset="1" stop-color="${amber}"/></linearGradient>
  </defs>
  <rect width="1600" height="940" fill="url(#paper-glow)"/>
  <g clip-path="url(#red-sun)">
   <rect width="1600" height="940" fill="#E25224"/>
   <g transform="translate(1292 503)" fill="#FF722B">${rays}</g>
   <rect width="1600" height="940" fill="url(#screen-dots)"/>
  </g>
  <path d="M0 788Q700 840 1600 687V940H0Z" fill="${ink}"/>
  <path d="M0 800Q700 852 1600 699" stroke="${amber}" stroke-width="3" fill="none"/>
  <g transform="translate(72 49)" fill="${ink}"><g transform="scale(1.27)">${smile}</g>
    <text x="98" y="42" font-size="39" font-weight="850" letter-spacing="2">${name}</text>
    <text x="99" y="70" font-family="Arial,sans-serif" font-size="15" letter-spacing="5.25" font-weight="700">${caption}</text>
  </g>
  <g transform="translate(130 426) rotate(-7) skewX(-13)">
    ${letters(brave,0,0,253,vermilion)}
    ${bean(519,0,29,1.1)}
    ${letters(right,-39,245,216,ink)}
    <path d="M-39 332Q225 291 557 322Q273 317 38 351Z" fill="${vermilion}"/>
    <path d="M572 -141L622 -205L637 -189ZM583 -110L650 -136L649 -114ZM548 -152L554 -224L532 -217Z" fill="${ink}"/>
  </g>
  ${spark(99,210,.78)}${spark(76,268,.34)}${spark(742,480,.68)}${spark(776,432,.4)}
  <g transform="translate(1650 39) scale(-1.24 1.24)">${contents(BRANCH)}</g>
  <ellipse cx="1190" cy="805" rx="368" ry="38" fill="#1F100F" opacity=".8"/>
  <g transform="translate(1070 456) rotate(-9) scale(3.08) translate(-85 -111)">${contents(bag(0))}</g>
  ${cup}
  ${bean(846,131,-60,.84)}${bean(809,690,36,.83)}${bean(768,738,-52,.55)}${bean(1514,801,61,.82)}
  ${spark(1519,460,.76,paper)}${spark(1478,414,.38,paper)}
  <g fill="${paper}"><text x="79" y="888" font-weight="600" letter-spacing="3" font-size="24">${company}</text>
    <text x="1530" y="888" text-anchor="end" font-size="17" font-weight="600" letter-spacing="4" font-family="Arial,sans-serif" fill="${amber}">SHENZHEN　 /　 SPECIALTY COFFEE</text></g>
  </svg>`
}
