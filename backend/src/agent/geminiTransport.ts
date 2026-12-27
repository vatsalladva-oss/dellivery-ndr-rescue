import {channel} from 'node:diagnostics_channel'
import {AsyncLocalStorage} from 'node:async_hooks'
import {geminiBase} from './freeGemini'

const seen=new WeakSet<object>()
const scope=new AsyncLocalStorage<object>()
export function safeFailure(error:unknown,aborted=false){
  if(aborted)return 'deadline'
  const e=error as {cause?:{code?:string},code?:string}
  const code=e?.cause?.code??e?.code
  return code&&['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT',
    'ENOTFOUND','EAI_AGAIN','ENETUNREACH','ETIMEDOUT','ECONNRESET','ECONNREFUSED','EHOSTUNREACH',
    'CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','ERR_TLS_CERT_ALTNAME_INVALID'].includes(code)
    ?code:'transport_error'
}

export interface TransportSample {
  dispatchMs?:number; headersMs?:number; elapsedMs:number
  family?:'IPv4'|'IPv6'; tlsVerified?:boolean; reused?:boolean; status?:number; failure?:string
}

// One sample per call, never serialize socket, headers, URL, prompt, errors or response content.
export function observeGemini(send:typeof fetch,record:(sample:TransportSample)=>void):typeof fetch {
  return async(url,init)=>{
    if(!String(url).startsWith(geminiBase+'/'))throw Error('Unexpected transport destination')
    const sample:TransportSample={elapsedMs:0}
    const start=performance.now(),marker={}
    const elapsed=()=>Math.round(performance.now()-start)
    const sent=channel('undici:client:sendHeaders')
    const created=channel('undici:request:create')
    let target:unknown
    const capture=(event:unknown)=>{
      if(scope.getStore()===marker)target=(event as {request:unknown}).request
    }
    const onSend=(event:unknown)=>{
      const {socket,request}=event as {socket:{remoteFamily?:string,authorized?:boolean},request:unknown}
      if(!target||target!==request||!socket)return
      sample.dispatchMs=elapsed()
      if(socket.remoteFamily==='IPv4'||socket.remoteFamily==='IPv6')sample.family=socket.remoteFamily
      sample.tlsVerified=socket.authorized===true
      sample.reused=seen.has(socket)
      seen.add(socket)
    }
    created.subscribe(capture)
    sent.subscribe(onSend)
    try{
      const response=await scope.run(marker,()=>send(url,{...init,redirect:'error'}))
      sample.status=response.status
      sample.headersMs=elapsed()
      return response
    }catch(error){
      sample.failure=safeFailure(error,init?.signal?.aborted)
      throw error
    }finally{
      created.unsubscribe(capture)
      sent.unsubscribe(onSend)
      sample.elapsedMs=elapsed()
      try{record({...sample})}catch{ /* Diagnostics cannot invalidate a provider response. */ }
    }
  }
}
