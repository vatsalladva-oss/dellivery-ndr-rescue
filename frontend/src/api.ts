import {useEffect,useState} from 'react'
export type Shipment={id:number;awb:string;brand:string;reason:string;attempt:number;amount:number;tms:string|null;language:string;status:string;conversation:string|null;activity:string;attempted:string}
export type Audit={id:number;awb:string;action:string;time:string;status:string;attempts:number;failure:string|null}
export type Detail=Shipment&{customer:string;pending:string|null;timeline:{time:string;event:string}[];audit:Audit[]}
export type Message={id:number;role:string;text:string;time:string}
export type List={items:Shipment[];total:number}
export type Series={name:string;value:number;total?:number}[]
export type Stats={total:number;replies:number;contacted:number;response:number|null;resolved:number;scheduled:number;addresses:number;prepaid:number;rto:number;escalated:number;optouts:number;median:number|null;cost:number|null;outcomes:Series;reasons:Series;languages:Series;brands:Series;trend:Series}
export type Policy={brand:string;languages:string;reattempt:number;address:number;prepaid:number;reminder:number;sla:number;cost:number}
export type Session={token:string;demo:boolean;reviewer?:boolean;passwordRequired?:boolean}
export let session:Session|undefined
export function setSession(value?:Session){session=value}
export async function api<T>(path:string,data?:unknown,method=data===undefined?'GET':'POST'):Promise<T>{
  const r=await fetch((session?.reviewer?'/api/review/':'/api/')+path,{method,headers:{'Content-Type':'application/json',...(session?{'X-Ops-Session':session.token}:{})},body:JSON.stringify(data)})
  const result=await r.json().catch(()=>null)
  if(r.status===401&&session)window.dispatchEvent(new Event('expired'))
  if(!r.ok||!result)throw new Error(result?.error?.message||'Unable to reach the operations API')
  return result as T
}
export function useData<T>(path:string,version=0,interval=0){
  const [state,set]=useState<{path:string;data?:T;error?:string}>({path})
  useEffect(()=>{
    let live=true,request=0
    function run(){
      const n=++request
      api<T>(path).then(data=>{if(live&&n===request)set({path,data})})
        .catch(e=>{if(live&&n===request)set({path,error:e.message})})
    }
    if(path)run()
    const timer=interval&&path?setInterval(run,interval):undefined
    return ()=>{live=false;clearInterval(timer)}
  },[path,version,interval])
  return state.path===path?state:{path,data:undefined,error:undefined}
}
