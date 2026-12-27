import {useState,useEffect,useRef} from 'react'
import {useSearchParams,Link} from 'react-router'
import {X,RotateCcw,ArrowRight,Send,Headset,Workflow,Truck,CheckCheck,Save,Plus} from 'lucide-react'
import {api,useData,type Detail,type Message,type List,type Audit,type Policy,type Stats} from './api'
import {State,Title,Badge,SearchBox,Pages,useOps} from './ui'
import {inboxSelection} from './inboxSelection'
import {num,pretty,time,pageCount} from './format'
const languages=['en','hi','hinglish','ta']
const statuses=['open','awaiting_customer','collecting_details','awaiting_confirmation','resolved','escalated','human_takeover','closed','opted_out','executing_action']
function Select({value,set,options,label}:{value:string;set:(v:string)=>void;options:string[];label:string}){
  return <select aria-label={label} value={value} onChange={e=>set(e.target.value)}><option value="">{label}</option>
  {options.map(v=><option value={v} key={v}>{pretty(v)}</option>)}</select>
}
function Facts({s}:{s:Detail}){
  return <div className="facts"><h2><Truck/>Shipment details</h2>
    {Object.entries({'AWB':s.awb,Brand:s.brand,Customer:s.customer,Reason:pretty(s.reason),Language:pretty(s.language),
      'COD amount':'₹'+num(s.amount),Attempt:s.attempt,'TMS status':pretty(s.tms),'Pending action':pretty(s.pending),
      Confirmation:s.pending?'Requested':'None pending'}).map(([k,v])=><div className="row" key={k}><p>{k}</p><b>{v}</b></div>)}
    <h2><Workflow/>Write-back</h2>{!s.audit.length&&<p>No actions recorded</p>}
    {s.audit.map(a=><div className="row" key={a.id}>{pretty(a.action)}<Badge value={a.status}/></div>)}
    <h2>Timeline</h2>{s.timeline.map((t,i)=><div className="event" key={i}>{pretty(t.event)}<small>{time(t.time)}</small></div>)}
  </div>
}
function Thread({cid,sim=false}:{cid:string;sim?:boolean}){
  const {version}=useOps()
  const {data,error}=useData<Message[]>('ops/conversations/'+cid+'/messages',version,5000)
  const end=useRef<HTMLDivElement>(null)
  useEffect(()=>{const el=end.current?.parentElement;if(el)el.scrollTop=el.scrollHeight},[cid,data?.length])
  if(!data)return <State error={error}/>
  return <div className={'thread '+(sim?'wa':'')}>{data.map(m=><div key={m.id} className={'bubble '+m.role}>
    <small>{m.role==='customer'?'Customer':m.role==='agent'?'Rescue AI':'Operator'}</small>{m.text}
    <footer>{time(m.time)}{sim&&m.role==='customer'&&<CheckCheck size={14}/>}</footer></div>)}<div ref={end}/></div>
}
function Drawer({id,close}:{id:number;close:()=>void}){
  const {data:s,error}=useData<Detail>('ops/shipments/'+id)
  return <><div className="veil" onClick={close}/><div className="drawer"><div className="row"><h2>Shipment overview</h2><button aria-label="Close" onClick={close}><X/></button></div>
  {!s?<State error={error}/>:<><Facts s={s}/><h2>Conversation history</h2>
  {s.conversation?<Thread cid={s.conversation}/>:<p>No conversation yet</p>}
  <Link className="primary button" to={(s.conversation?'/inbox':'/simulator')+'?q='+encodeURIComponent(s.awb)}>Open {s.conversation?'inbox':'simulator'}<ArrowRight/></Link></>}</div></>
}
export function Shipments(){
  const [params,set]=useSearchParams()
  const {version}=useOps(),[selected,select]=useState(0)
  const page=Number(params.get('page')||1)
  const {data:d,error}=useData<List>('ops/shipments?'+params,version)
  const {data:stats}=useData<Stats>('ops/dashboard',version)
  function field(k:string,v:string){const p=new URLSearchParams(params);p.delete('page');if(v)p.set(k,v);else p.delete(k);set(p,{replace:true})}
  return <><Title title="NDR shipments" sub="Search delivery exceptions and inspect shipment activity."/>
    <div className="card tableCard"><div className="filters"><SearchBox value={params.get('q')||''} onChange={v=>field('q',v)}/>
      {Object.entries({brand:stats?.brands.map(r=>r.name)||[],reason:stats?.reasons.map(r=>r.name)||[],language:languages,status:statuses}).map(([k,options])=>
        <Select key={k} value={params.get(k)||''} set={v=>field(k,v)} options={options} label={'All '+k+'s'}/>)}
      {['from','to'].map(k=><label key={k}>{pretty(k)} <input type="date" value={params.get(k)||''} onChange={e=>field(k,e.target.value)}/></label>)}
      <button onClick={()=>set({})}>Clear</button></div>
      {!d||!d.items.length?<State error={error} empty={d?'No matching shipments':undefined}/>:<div className="scroll"><table><thead><tr>
        {['AWB','Brand','NDR reason','Language','Attempt','COD','Conversation','TMS','Last activity'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{d.items.map(s=><tr key={s.id} onClick={()=>select(s.id)}><td><button className="link">{s.awb}</button></td><td>{s.brand}</td><td>{pretty(s.reason)}</td><td>{pretty(s.language)}</td><td>{s.attempt}</td><td>₹{num(s.amount)}</td><td><Badge value={s.status}/></td><td>{pretty(s.tms)}</td><td>{time(s.activity)}</td></tr>)}</tbody></table></div>}
      <div className="row foot">{d?.total??0} shipments<Pages page={page} set={n=>field('page',String(n))} next={page<pageCount(d?.total??0)}/></div>
    </div>{selected>0&&<Drawer id={selected} close={()=>select(0)}/>}</>
}
function Conversation({id,sim}:{id:number;sim:boolean}){
  const {version,demo,refresh,notify}=useOps()
  const {data:s,error}=useData<Detail>('ops/shipments/'+id,version,5000)
  const [value,input]=useState(''),[busy,wait]=useState(false)
  if(!s)return <State error={error}/>
  const cid=s.conversation,human=s.status==='human_takeover'
  const locked=['resolved','closed','opted_out','executing_action'].includes(s.status)
  async function act(action:string){
    if(busy)return
    if(action==='messages'&&!demo&&!confirm('Live TMS: this turn may change shipment or opt-out records. Authorize this turn?'))return
    if(action==='reset'&&!confirm('Clear pending choices and restart the greeting? History is retained.'))return
    wait(true)
    try{
      const url=action==='start'?'chat/conversations':(sim?'chat':'ops')+'/conversations/'+cid+'/'+action
      await api(url,action==='start'?{shipmentId:id}:action==='messages'?{text:value,authorize:true}:action==='reply'?{text:value}:{})
      input('');refresh()
      if(!['messages','reply'].includes(action))notify(pretty(action)+' complete')
    }catch(e){notify((e as Error).message)}finally{wait(false)}
  }
  return <><article className={'chat '+(sim?'sim':'')}>
    <div className="chatHead"><div><strong>{sim?'Dellivery Rescue':s.awb}</strong><small>{sim?s.awb:s.brand} · {pretty(s.language)}</small></div>
    {cid&&<Badge value={s.status}/>}
    {cid&&(!locked||(!sim&&s.status==='executing_action'))&&(sim?<button disabled={busy||human||!!s.audit.length} onClick={()=>act('reset')} title="Reset choices"><RotateCcw/>Reset</button>:
      <button className="primary" disabled={busy} onClick={()=>act(human?'release':'takeover')}><Headset/>{human?'Release to AI':'Take over'}</button>)}</div>
    {sim&&<div className="notice">{demo?'Mock demo · No external writes':'Live TMS · Sending requires approval'} · English / हिन्दी / Hinglish / தமிழ்</div>}
    {cid?<Thread cid={cid} sim={sim}/>:<div className="state"><Truck/>Start a conversation for {s.awb}
      <button className="primary" disabled={busy||locked} onClick={()=>act('start')}>Start chat <ArrowRight/></button></div>}
    {busy&&<p className="notice">Processing…</p>}
    {cid&&<form className="composer" onSubmit={e=>{e.preventDefault();if(value.trim())void act(sim?'messages':'reply')}}>
      <input value={value} onChange={e=>input(e.target.value)} disabled={busy||locked||(!human&&!sim)} maxLength={2000}
      placeholder={locked?'Conversation ended':sim?'Type a customer message':human?'Reply as operator':'Take over to reply'}/>
      <button aria-label="Send" className="primary" disabled={busy||locked||!value.trim()||(!human&&!sim)}><Send/></button></form>}
  </article><div className="right"><Facts s={s}/></div></>
}
export function Workspace({simulator:sim=false}:{simulator?:boolean}){
  const [params]=useSearchParams()
  const [q,search]=useState(params.get('q')||''),[status,filter]=useState(params.get('status')||''),[page,move]=useState(1),[selected,select]=useState(0)
  const {version}=useOps()
  const {data:d,error}=useData<List>('ops/'+(sim?'shipments':'conversations')+'?'+new URLSearchParams({q,status,page:String(page)}),version,10000)
  const activeId=sim
    ? (d?.items.find(s=>s.id===selected)??d?.items[0])?.id
    : inboxSelection(selected,d?.items)
  // Keep the initially displayed shipment open across polling and status changes.
  useEffect(()=>{
    if(!sim && !selected && activeId)select(activeId)
  },[sim,selected,activeId])
  return <><Title title={sim?'Chat simulator':'Conversation inbox'} sub={sim?'Choose a shipment and chat as the customer.':'Review AI replies or take over a conversation.'}/>
  <div className="workspace card"><section className="left">
    <SearchBox value={q} onChange={s=>{search(s);move(1);select(0)}}/>
    <Select value={status} set={s=>{filter(s);move(1);select(0)}} options={statuses} label="All statuses"/>
    <div className="queue">{d?.items.map(s=><button className={s.id===activeId?'selected':''} key={s.id} onClick={()=>select(s.id)}>
      <div className="row"><strong>{s.awb}</strong><small>{pretty(s.language)}</small></div>
      <p>{s.brand} · {pretty(s.reason)}</p><Badge value={s.status}/></button>)}</div>
    <Pages page={page} set={n=>{move(n);select(0)}} next={page<pageCount(d?.total??0)}/>
  </section>{activeId?<Conversation key={activeId} id={activeId} sim={sim}/>:<State error={error} empty={d?'No matches':undefined}/>}</div></>
}
export function AuditPage(){
  const [page,set]=useState(1),[busy,wait]=useState(false)
  const {version,notify,refresh,demo}=useOps()
  const {data,error}=useData<Audit[]>('ops/audit?page='+page,version)
  async function retry(a:Audit){
    if(!confirm((demo?'Mock demo':'LIVE TMS write')+' · Reviewed '+a.awb+'? Retry '+pretty(a.action)+' using the original key?'))return
    wait(true);try{await api('ops/audit/'+a.id+'/retry',{authorize:true});notify('Verified by TMS')}catch(e){notify((e as Error).message)}finally{wait(false);refresh()}
  }
  return <><Title title="Write-back audit" sub="Verify shipment changes and review uncertain outcomes."/>
  <div className="card tableCard"><div className="scroll"><table><thead><tr>{['AWB','Action','Updated','Status','Attempts','Outcome','Review'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{data?.map(a=><tr key={a.id}><td>{a.awb}</td><td>{pretty(a.action)}</td><td>{time(a.time)}</td><td><Badge value={a.status}/></td><td>{a.attempts}</td>
    <td>{a.failure||(a.status==='succeeded'?'Verified':'Pending')}</td><td>{a.failure?<button disabled={busy} onClick={()=>retry(a)}>Review & retry</button>:'—'}</td></tr>)}</tbody></table></div>
    {!data?.length&&<State error={error} empty={data?'No more records':undefined}/>}<div className="foot"><Pages page={page} set={set} next={data?.length===20}/></div></div></>
}
const defaults:Policy={brand:'',languages:languages.join(','),reattempt:1,address:1,prepaid:1,reminder:1,sla:30,cost:10}
function Editor({policy:p}:{policy:Policy}){
  const {notify,refresh}=useOps()
  const [busy,wait]=useState(false)
  return <form className="card editor" onSubmit={async e=>{
    e.preventDefault();const f=new FormData(e.currentTarget)
    wait(true)
    try{await api('ops/brands',{brand:f.get('brand'),languages:f.getAll('language'),reattempt:f.has('reattempt'),address:f.has('address'),prepaid:f.has('prepaid'),reminder:f.has('reminder'),sla:Number(f.get('sla')),cost:Number(f.get('cost'))},'PUT');notify('Policy saved');refresh()}catch(e){notify((e as Error).message)}finally{wait(false)}
  }}>
    <h2>Brand policy</h2><label>Brand name<input name="brand" readOnly={!!p.brand} required maxLength={100} defaultValue={p.brand}/></label>
    <h3>Supported languages</h3><div className="flex flex-wrap gap-5">{languages.map(l=><label key={l}><input name="language" value={l} type="checkbox" defaultChecked={p.languages.split(',').includes(l)}/>{pretty(l)}</label>)}</div>
    <h3>Allowed automation</h3>{(['reattempt','address','prepaid','reminder'] as const).map((k,i)=><label key={k}><input type="checkbox" name={k} defaultChecked={!!p[k]}/>{['Schedule reattempt','Correct delivery address','Generate prepaid link','Send one reminder'][i]}</label>)}
    <label>Outreach SLA (minutes)<input type="number" name="sla" required min={1} max={30} defaultValue={p.sla}/></label>
    <label>Cost alert threshold (₹)<input type="number" name="cost" min={0.01} max={10000} step="0.01" required defaultValue={p.cost}/></label>
    <p>Confirmation, opt-out and safety rules always apply.</p><button disabled={busy} className="primary"><Save/>Save policy</button>
  </form>
}
export function Brands(){
  const {version}=useOps()
  const {data,error}=useData<Policy[]>('ops/brands',version)
  const [brand,select]=useState<string>()
  if(!data)return <State error={error}/>
  const p=data.find(v=>v.brand===(brand??data[0]?.brand))??defaults
  return <><Title title="Brand settings" sub="Manage delivery policies for each brand."/><div className="brands"><div className="card">
    {data.map(v=><button key={v.brand} className={p.brand===v.brand?'selected':''} onClick={()=>select(v.brand)}>{v.brand}</button>)}
    <button onClick={()=>select('')}><Plus/>New brand</button></div><Editor policy={p} key={p.brand+version}/></div></>
}
