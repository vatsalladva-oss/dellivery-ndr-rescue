import {setTimeout as delay} from 'node:timers/promises'

export function restrictedError(text:string) {
  return /quota|resource[_ ]exhausted|rate.?limit|billing|billable|payment|credit|paid tier|auth|permission|api.?key|forbidden|too many requests|429/i.test(text)
}

export async function eligible503(response:Response){
  if(response.status!==503)return false
  const text=await response.clone().text()
  if(restrictedError(text))return false
  try{
    const {error}=JSON.parse(text)
    return error?.status==='UNAVAILABLE' && (error.code===undefined||error.code===503)
  }catch{return false}
}

// One instance per evaluation. Each dispatch re-enters guardedGemini.
export class Availability {
  private failures=0
  private until=0
  private probing=false
  private remaining:number
  constructor(budget=0){
    if(!Number.isInteger(budget)||budget<0||budget>4)throw Error('Invalid retry budget')
    this.remaining=budget
  }
  get open(){return Date.now()<this.until||this.probing}
  async send(dispatch:()=>Promise<Response>,signal:AbortSignal,deadline:number,current:()=>boolean){
    for(let attempt=0;;attempt++){
      if(this.open||signal.aborted||Date.now()>=deadline||!current())throw Error('Classification unavailable')
      this.probing=this.until!==0
      let response:Response
      try{
        response=await dispatch()
        if(response.ok){this.failures=0;this.until=0}
        else if(response.status>=500)this.failed()
      }catch(error){this.failed();throw error}
      finally{this.probing=false}
      if(attempt||!this.remaining||this.open||!await eligible503(response))return response
      const header=response.headers.get('retry-after')
      const after=header===null?0:/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now()
      const ms=Math.max(after,350+Math.floor(Math.random()*250))
      if(!Number.isFinite(ms)||Date.now()+ms>=deadline)return response
      await delay(ms,undefined,{signal})
      if(!this.remaining||!current()||this.open||Date.now()>=deadline)return response
      this.remaining--
    }
  }
  private failed(){
    if(++this.failures>=3)this.until=Date.now()+30000
  }
}
