export function startPendingExpiry(operations){
  let running=false,stopped=false;
  async function sweep(){
    if(running||stopped)return;
    running=true;
    try{await operations.expireUnpaid();}catch{console.error('Pending booking expiry failed.');}
    finally{running=false;}
  }
  const timer=setInterval(sweep,60000);timer.unref();void sweep();
  return ()=>{stopped=true;clearInterval(timer);};
}
