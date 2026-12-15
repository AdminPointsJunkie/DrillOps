import {navigatorLock,NavigatorLockAcquireTimeoutError} from '@supabase/supabase-js';

export const sessionBusyMessage='FieldMaps is still waiting for another tab to finish checking your sign-in. Try again shortly.';

// A busy tab can take longer than auth-js's 10s to release the session lock.
// Retry only acquisition. Once the callback starts, never replay its work.
export async function sessionLock(name,timeout,work,acquire=navigatorLock){
 for(let attempt=0;;attempt++){
  let entered=false;
  try{
   return await acquire(name,timeout,()=>{
    entered=true;
    return work();
   });
  }catch(error){
   // Preserve non-blocking refreshes and unbounded calls from auth-js.
   if(entered||timeout<=0||error?.name!=='AbortError')throw error;
   if(attempt)throw new NavigatorLockAcquireTimeoutError(sessionBusyMessage);
  }
 }
}
