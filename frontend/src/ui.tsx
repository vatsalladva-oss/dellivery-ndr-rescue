import {createContext,useContext,type ReactNode} from 'react'
import {ChevronLeft,ChevronRight,LoaderCircle,Inbox,Search} from 'lucide-react'
import {pretty} from './format'
export const Context=createContext({demo:false,version:0,refresh:()=>{},notify:(_msg:string)=>{}})
export const useOps=()=>useContext(Context)
export function State({error,empty}:{error?:string;empty?:string}){
  return <div role="status" className="state">{error||empty?<Inbox/>:<LoaderCircle className="animate-spin"/>}{error||empty||'Loading…'}</div>
}
export function Title({title,sub,children}:{title:string;sub:string;children?:ReactNode}){
  return <div className="title"><div><h1>{title}</h1><p>{sub}</p></div>{children}</div>
}
export function Badge({value}:{value:string}){return <span className={'badge '+value}>{pretty(value)}</span>}
export function SearchBox({value,onChange}:{value:string;onChange:(s:string)=>void}){
  return <label className="search"><Search size={16}/><input aria-label="Search" placeholder="Search AWB or brand" value={value} onChange={e=>onChange(e.target.value)}/></label>
}
export function Pages({page,next,set}:{page:number;next:boolean;set:(n:number)=>void}){
  return <div className="flex items-center gap-2"><button aria-label="Previous" disabled={page===1} onClick={()=>set(page-1)}><ChevronLeft/></button>Page {page}<button aria-label="Next" disabled={!next} onClick={()=>set(page+1)}><ChevronRight/></button></div>
}
