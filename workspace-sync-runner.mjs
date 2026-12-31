import {syncWorkspace} from './workspace-sync.mjs'

// Only the production server registers a runner. Preview and unit-test stores
// never acquire timers or external calls merely by serving a workspace route.
const runners=new WeakMap()
export function requestWorkspaceSync(store){runners.get(store)?.wake()}

export function startWorkspaceSync(store){
 if(runners.has(store))return runners.get(store).stop
 let timer=null,running=false,requested=false,stopped=false,failures=0,retryNotBefore=0
 function schedule(delay){
  if(stopped)return
  clearTimeout(timer)
  timer=setTimeout(run,delay)
  timer.unref?.()
 }
 async function run(){
  if(stopped||running)return
  running=true;requested=false
  let status='error'
  try{status=(await syncWorkspace(store)).status}catch{}
  running=false
  if(stopped)return
  failures=status==='error'?failures+1:0
  const delay=status==='error'?Math.min(900000,60000*2**Math.min(failures-1,4)):
   requested?0:status==='pending'?5000:60000
  retryNotBefore=status==='error'?Date.now()+delay:0
  schedule(delay)
 }
 function wake(){
  if(stopped)return
  if(running){requested=true;return}
  // Reads and new edits may wake the runner, but must not bypass an outstanding
  // failure backoff and flood the gateway with retries of an uncertain write.
  schedule(Math.max(0,retryNotBefore-Date.now()))
 }
 function stop(){stopped=true;clearTimeout(timer);runners.delete(store)}
 runners.set(store,{wake,stop})
 wake()
 return stop
}
