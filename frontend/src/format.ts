export const pretty=(v:string|null)=>v?({hi:'Hindi',en:'English',ta:'Tamil',hinglish:'Hinglish',rto:'RTO',
  ndr_ingested:'NDR ingested',writeback_reattempt:'Reattempt scheduled',writeback_rto:'Return confirmed',cod_not_ready:'COD not ready',payment_mode:'Prepaid link',customer_unreachable:'Unreachable customer',
  awaiting_customer:'Awaiting customer',human_takeover:'Human takeover'} as Record<string,string>)[v.toLowerCase()]||
  v.replaceAll('_',' ').toLowerCase().replace(/^./,s=>s.toUpperCase()):'—'
export const num=(n:number|null,unit='')=>n===null?'—':n.toLocaleString('en-IN',{maximumFractionDigits:1})+unit
export const time=(t:string)=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})
export const pageCount=(n:number)=>Math.max(1,Math.ceil(n/20))
