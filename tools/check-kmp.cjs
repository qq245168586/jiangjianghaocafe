const {execFileSync}=require('node:child_process')
const {start,stop,at}=require('./local.cjs')
async function run(){
  const {base,config}=await start(true)
  execFileSync('./gradlew',[':composeApp:jvmTest','--console=plain','--rerun-tasks'],{
    cwd:at('apps/staff'),stdio:'inherit',env:{...process.env,...config,CAFE_TEST_API:base}
  })
}
run().catch(e=>{console.error(e.message);process.exitCode=1}).finally(stop)
