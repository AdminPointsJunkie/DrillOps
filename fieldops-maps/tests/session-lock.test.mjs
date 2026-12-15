import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionLock,sessionBusyMessage} from '../src/session-lock.js';

const abort=()=>new DOMException('signal is aborted without reason','AbortError');

test('session contention retries acquisition once and runs the callback once',async()=>{
 let locks=0,writes=0;
 const acquire=async(name,timeout,fn)=>{
  assert.equal(name,'lock:test');
  assert.equal(timeout,10000);
  if(++locks===1)throw abort();
  return fn();
 };
 assert.equal(await sessionLock('lock:test',10000,async()=>++writes,acquire),1);
 assert.equal(locks,2);
 assert.equal(writes,1);
});

test('a persistent block stops without sending a write',async()=>{
 let locks=0;
 await assert.rejects(sessionLock('lock:test',10000,assert.fail,async()=>{locks++;throw abort();}),
  {message:sessionBusyMessage,isAcquireTimeout:true});
 assert.equal(locks,2);
});

test('a callback that has started is never replayed, even for an abort',async()=>{
 let writes=0;
 const cancellation=abort();
 await assert.rejects(sessionLock('lock:test',10000,async()=>{writes++;throw cancellation;},async(n,t,fn)=>fn()),e=>e===cancellation);
 assert.equal(writes,1);
});

test('preserve immediate and unbounded locks and unrelated errors',async()=>{
 for(const [timeout,error] of [[0,abort()],[-1,abort()],[10000,Error('no permission')]]){
  let calls=0;
  await assert.rejects(sessionLock('lock:test',timeout,assert.fail,async()=>{calls++;throw error;}),e=>e===error);
  assert.equal(calls,1);
 }
});
