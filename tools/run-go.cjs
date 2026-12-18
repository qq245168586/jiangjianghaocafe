const { execFileSync }=require('node:child_process')
const fs=require('node:fs')
const {at}=require('./local.cjs')
const go=fs.existsSync(at('.tools/go/bin/go'))?at('.tools/go/bin/go'):'go'
const env={...process.env,GOCACHE:at('server/.local/build'),CAFE_STATE:'',CAFE_SNAPSHOT_KEY:''}
function runGo(args) {
 return execFileSync(go,args,{env,encoding:'utf8',cwd:at('server'),maxBuffer:8*1024*1024})
}
function verify(){
 runGo(['mod','verify'])
 runGo(['vet','./...'])
 const output=runGo(['test','-count=1','-race','-json','./...'])
 const names=[]
 for(const line of output.trim().split('\n')){
   const {Action,Test}=JSON.parse(line)
   if(Action==='skip' && Test)throw Error('Unexpected skip '+Test)
   if(Action==='pass' && Test)names.push(Test)
 }
 if(!names.includes('TestTLSConcurrentNotification'))throw Error('Missing callback tests')
 fs.mkdirSync(at('.local/tdd'),{recursive:true,mode:0o700})
 fs.writeFileSync(at('.local/tdd/go-results.json'),JSON.stringify(names.sort()))
 console.log('Go · vet, race and TLS checks passed')
}
if(require.main===module) {
 try{verify()}catch(e){
   if(e.stdout)for(const line of String(e.stdout).split('\n')){
     try{const event=JSON.parse(line);if(event.Action==='fail')console.error('FAIL',event.Package,event.Test||'')}catch{}
   }
   console.error('Go verification failed. Rerun the named package in isolation.')
   process.exitCode=1
 }
}
