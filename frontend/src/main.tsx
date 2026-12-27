import {lazy,Suspense,useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,NavLink,Navigate,useLocation} from 'react-router'
import {PanelLeft,LogOut,LayoutDashboard,Package,MessagesSquare,Smartphone,ListChecks,Settings2,Boxes,RefreshCw,ArrowRight,FlaskConical,ShieldCheck,ChevronRight} from 'lucide-react'
import {api,setSession,useData,type Session} from './api'
import {Context,State} from './ui'
const Dashboard=lazy(()=>import('./Dashboard'))
import {Shipments,Workspace,AuditPage,Brands} from './Workspace'
import './style.css'

const pages=[
  ['dashboard','Dashboard',LayoutDashboard,<Suspense fallback={<State/>}><Dashboard/></Suspense>],
  ['shipments','NDR shipments',Package,<Shipments/>],
  ['inbox','Conversation inbox',MessagesSquare,<Workspace key="inbox"/>],
  ['simulator','Chat simulator',Smartphone,<Workspace key="simulator" simulator/>],
  ['audit','Write-back audit',ListChecks,<AuditPage/>],
  ['brands','Brand settings',Settings2,<Brands/>],
] as const
function Logo(){return <div className="logo"><span><Boxes/></span><div>Dellivery<small>NDR Rescue</small></div></div>}
function Login({enter}:{enter:(s:Session)=>void}){
  const mode=useData<{demo:boolean;reviewerAvailable?:boolean;passwordRequired?:boolean}>('ops/mode')
  const [error,set]=useState(''),[busy,wait]=useState(false)
  async function login(password:string,reviewer=false){
    wait(true)
    try{enter({...await api<Session>(reviewer?'review/ops/login':'ops/login',{password}),reviewer})}catch(e){set((e as Error).message)}finally{wait(false)}
  }
  useEffect(()=>{if(mode.data?.demo&&!mode.data.passwordRequired)void login('')},[mode.data])
  return <main className="login"><form className="card" onSubmit={e=>{e.preventDefault();void login(String(new FormData(e.currentTarget).get('password')||''))}}>
    <Logo/><h1>Operations sign in</h1>
    {mode.data?.reviewerAvailable&&<><button type="button" className="primary" disabled={busy} onClick={()=>void login('',true)}>Try reviewer demo</button><p>Private 15-minute sandbox · Synthetic data only</p></>}
    {mode.data?<>{mode.data.demo&&!mode.data.passwordRequired?<p>Mock demo · No live writes</p>:<label>Operations password<input name="password" type="password" required autoComplete="current-password"/></label>}
    <button className="primary" disabled={busy}>{mode.data.demo&&!mode.data.passwordRequired?'Open demo':'Sign in'}<ArrowRight/></button></>:<State error={mode.error}/>}
    {error&&<p role="alert">{error}</p>}</form></main>
}
function App(){
  const [user,set]=useState<Session>(),[mini,collapse]=useState(false),[mobile,show]=useState(false)
  const [version,bump]=useState(0),[toast,notify]=useState('')
  const location=useLocation()
  function enter(s?:Session){setSession(s);set(s);show(false)}
  useEffect(()=>{const expire=()=>enter();window.addEventListener('expired',expire);return()=>window.removeEventListener('expired',expire)},[])
  useEffect(()=>{const timer=setTimeout(()=>notify(''),3800);return()=>clearTimeout(timer)},[toast])
  if(!user)return <Login enter={enter}/>
  const refresh=()=>bump(n=>n+1)
  const current=pages.find(p=>location.pathname==='/'+p[0])
  return <Context.Provider value={{demo:user.demo,version,refresh,notify}}>
    <div className={'shell '+(mini?'mini ':'')+(mobile?'show':'')}>
    {mobile&&<div className="veil" onClick={()=>show(false)}/>}
    <aside><Logo/><nav>{pages.map(([slug,label,Icon],i)=><div key={slug}>
      {(i===0||i===4)&&<small>{i===0?'Workspace':'Management'}</small>}
      <NavLink onClick={()=>show(false)} title={label} to={'/'+slug}><Icon/><span>{label}</span></NavLink></div>)}</nav>
      <div className="operator"><b>OP</b><span>Operations desk<small>Operator</small></span>
      {(!user.demo||user.passwordRequired||user.reviewer)&&<button title="Sign out" onClick={()=>void api('ops/logout',{}).finally(()=>enter())}><LogOut/></button>}</div>
    </aside>
    <section className="body"><header><button aria-label="Toggle navigation" onClick={()=>innerWidth<=850?show(!mobile):collapse(!mini)}><PanelLeft/></button>
    <span className="crumb">Workspace <ChevronRight size={14}/></span><strong>{current?.[1]}</strong>
    <div className={'mode '+(user.demo?'demo':'live')}>{user.demo?<FlaskConical/>:<ShieldCheck/>}{user.reviewer?'Reviewer demo':user.demo?'Mock demo':'Live TMS'}</div>
    <button title="Refresh data" onClick={refresh}><RefreshCw/></button></header>
    <main><Routes>{pages.map(([slug,,,component])=><Route key={slug} path={'/'+slug} element={component}/>)}<Route path="*" element={<Navigate replace to="/dashboard"/>}/></Routes></main></section>
    {toast&&<div className="toast" role="status" onClick={()=>notify('')}>{toast}</div>}
    </div>
  </Context.Provider>
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>)
