import {useState} from 'react'
import {Area,AreaChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis,Pie,PieChart,Cell} from 'recharts'
import {PackageOpen,Send,MessageCircleMore,CircleCheckBig,CalendarDays,ArrowUpRight,Target} from 'lucide-react'
import {Link} from 'react-router'
import {useData,type Stats,type Series} from './api'
import {State,Title,useOps} from './ui'
import {num,pretty} from './format'

const colors=['#2863ed','#11ad89','#f1ad38','#8566eb','#ef6471','#12a5c5','#a2b2c8','#5f79a2','#cd7d37']
function Bars({data,title}:{data:Series;title:string}){
  const max=Math.max(...data.map(r=>r.total||r.value),1)
  return <article className="card bars"><h2>{title}</h2>{!data.length?<State empty="No records yet"/>:data.map(({name,value,total},i)=>
    <div key={name}><div className="row"><span>{pretty(name)}</span><b>{num(value)}{total?' / '+total:''}</b></div>
    <div className="track"><i style={{width:100*value/(total||max)+'%',background:colors[i%colors.length]}}/></div></div>)}</article>
}
function day(value:string){return new Date(value+'T00:00:00Z').toLocaleString('en-GB',{day:'numeric',month:'short'})}
export default function Dashboard(){
  const {demo,version}=useOps()
  const [query,filter]=useState('')
  const {data:d,error}=useData<Stats>('ops/dashboard'+query,version)
  const poll=useData<{enabled:boolean;running:boolean;last:string;page:number;finished:string|null;queue:{queued:number;simulated:number;late:number;failed:number}}>('ops/polling',version,15000)
  const p=poll.data
  if(!d)return <State error={error}/>
  const cards=[
    ['NDR events',num(d.total),PackageOpen,'blue','shipments'],
    ['Local outreach',num(d.contacted),Send,'violet','inbox'],
    ['Response rate',num(d.response,'%'),MessageCircleMore,'cyan','inbox'],
    ['Resolved conversations',num(d.resolved),CircleCheckBig,'green','inbox?status=resolved']
  ] as const
  const sum=d.outcomes.reduce((a,b)=>a+b.value,0)
  const targets=[['RTO rate','< 24%',d.total?num(d.rto*100/d.total,'%'):null],
    ['Reattempt delivery success','> 70%',null],['Median resolution','< 2h',num(d.median,' min')],
    ['LLM cost / confirmed change','≤ ₹10',d.cost===null?null:'₹'+d.cost.toFixed(2)]]
  return <><Title title="Operations overview" sub={demo?'Synthetic shipments · No live TMS writes':'Delivery exceptions and conversation outcomes'}>
    <span className="period"><CalendarDays/>{query?'Filtered':'All time'} · IST</span></Title>
    <form className="card reportFilters" onSubmit={e=>{
      e.preventDefault()
      const params=new URLSearchParams()
      new FormData(e.currentTarget).forEach((v,k)=>{if(String(v).trim())params.set(k,String(v).trim())})
      filter(params.size?'?'+params:'')
    }} onReset={()=>filter('')}>
      {['brand','from','to','tms','state'].map((k,i)=><label key={k}>{['Brand','From','To','Shipment status','Conversation state'][i]}
        <input type={i===1||i===2?'date':'text'} name={k}/></label>)}
      <button type="submit">Apply</button><button type="reset">Clear</button>
    </form>
    <section className="card polling" aria-label="Polling health">
      {p?<><div><strong>NDR polling · {p.running?'Running':p.enabled?'Enabled':'Disabled'}</strong>
        <p>Last run {pretty(p.last)} · Page {p.page}{p.finished?' · '+new Date(p.finished).toLocaleString():''}</p></div>
        <div><strong>Simulated WhatsApp · No external delivery</strong>
        <p>{p.queue.queued} queued · {p.queue.simulated} simulated sends · {p.queue.late} late · {p.queue.failed} failed</p></div></>:
        <p>{poll.error?'Polling health unavailable':'Checking polling health…'}</p>}
    </section>
    <div className="kpis">{cards.map(([label,value,Icon,tone,to])=><Link to={'/'+to+(query?(to.includes('?')?'&'+query.slice(1):query):'')} key={label} className="card kpi">
      <div className={'tile '+tone}><Icon/></div><ArrowUpRight className="corner" size={16}/><p>{label}</p><strong>{value}</strong>
    </Link>)}</div>
    <p>Responding customers {d.replies}. Delivery outcomes and cost per successful rescue are unavailable.</p>
    <div className="graphs">
      <article className="card"><div className="row"><h2>Resolution trend</h2><span className="key"><i/>Resolved</span></div>
      <p>Conversations resolved by day</p>
      <div className="plot">{!d.trend.length?<State empty="No resolutions yet"/>:
      <ResponsiveContainer width="100%" height="100%"><AreaChart data={d.trend} margin={{left:-26,top:12,right:18}}>
      <defs><linearGradient id="blue" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#2563eb" stopOpacity=".2"/><stop offset="1" stopColor="#2563eb" stopOpacity=".015"/></linearGradient></defs>
      <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#e5ebf4"/>
      <XAxis dataKey="name" tickFormatter={day} axisLine={false} tickLine={false} tickMargin={10} minTickGap={18}/>
      <YAxis allowDecimals={false} axisLine={false} tickLine={false}/>
      <Tooltip labelFormatter={v=>day(String(v))}/><Area dataKey="value" name="Resolved" type="monotone" strokeWidth={2.6} stroke={colors[0]} fill="url(#blue)" dot={{r:3,fill:'white',strokeWidth:2}} isAnimationActive={false}/>
      </AreaChart></ResponsiveContainer>}</div></article>
      <article className="card"><h2>Conversation outcomes</h2><p>Current status or final outcome</p>
      {sum?<div className="donut"><div><ResponsiveContainer width="100%" height={192}><PieChart>
        <Pie innerRadius="69%" outerRadius="97%" dataKey="value" data={d.outcomes} paddingAngle={2} isAnimationActive={false}>
          {d.outcomes.map((o,i)=><Cell key={o.name} fill={colors[i%colors.length]}/>)}</Pie></PieChart></ResponsiveContainer>
        <div><strong>{num(sum)}</strong>Chats</div></div>
        <section>{d.outcomes.map((o,i)=><div className="row" key={o.name}><i style={{background:colors[i%colors.length]}}/>{pretty(o.name)}<b>{o.value}</b></div>)}</section></div>:<State empty="No chats yet"/>}</article>
    </div>
    <article className="card actions"><div className="row"><h2>Shipment actions</h2><Link to="/audit">View audit <ArrowUpRight/></Link></div>
    <div>{[['Scheduled reattempts',d.scheduled],['Addresses corrected',d.addresses],['Prepaid requests',d.prepaid],['RTO confirmed',d.rto],['Escalations',d.escalated],['Opt-outs',d.optouts]].map(([k,v])=><div key={k}><p>{k}</p><b>{v}</b></div>)}</div>
    <p>Scheduled reattempts are provisional. Delivery outcomes are unavailable.</p></article>
    <div className="splits"><Bars data={d.reasons} title="NDR reasons"/><Bars data={d.languages} title="Languages"/><Bars data={d.brands} title="Resolved by brand"/></div>
    <article className="card targets"><h2><Target/> Pilot targets</h2>{targets.map(([k,t,v])=><div className="row" key={k}><span>{k}</span><b>{v??'Unavailable'}</b><span>Target {t}</span></div>)}</article>
  </>
}
