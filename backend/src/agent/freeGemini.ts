import Database from 'better-sqlite3'
import {mkdirSync} from 'node:fs'
import path from 'node:path'

export const geminiBase='https://generativelanguage.googleapis.com/v1beta/openai'
export const geminiModel='gemini-3.1-flash-lite'
export const gemini35='gemini-3.5-flash-lite'
export const freeModels=Object.freeze([geminiModel,gemini35] as const)
export type FreeModel=typeof freeModels[number]
export function isFreeModel(model:unknown):model is FreeModel {
  return freeModels.some(id=>id===model)
}
const ledger=path.resolve(__dirname,'../../data/gemini-free.sqlite')
const minute=60_000
const day=1440*minute

// Reserve before dispatch, including failed calls. Never persist prompts or responses.
export function reserve(db:Database.Database, now:number, tokens:number,model:FreeModel=geminiModel){
  if(!isFreeModel(model)||!Number.isSafeInteger(tokens)||tokens<=0)throw Error('Invalid reservation')
  return db.transaction(()=>{
    // The legacy guard admitted only 3.1. Keep rowids, reservations and permanent stops.
    db.exec('CREATE TABLE IF NOT EXISTS calls(at INTEGER, tokens INTEGER, blocked INTEGER DEFAULT 0)')
    if(!db.prepare("SELECT 1 FROM pragma_table_info('calls') WHERE name='model'").get())
      db.exec("ALTER TABLE calls ADD COLUMN model TEXT NOT NULL DEFAULT 'gemini-3.1-flash-lite'")
    if(db.prepare('SELECT 1 FROM calls WHERE blocked=1 LIMIT 1').get())throw Error('Free Gemini unavailable')
    const usage=db.prepare(`SELECT count(*) daily,
      count(*) FILTER (WHERE at>?) rpm, sum(tokens) FILTER (WHERE at>?) tpm
      FROM calls WHERE at>? AND (? IS NULL OR model=?)`)
    // Enforce the original conservative project ceiling even across model changes.
    for(const scope of [model,null]){
      const counts=usage.get(now-minute,now-minute,now-day,scope,scope) as {daily:number,rpm:number,tpm:number|null}
      if(counts.daily>=450 || counts.rpm>=10 || (counts.tpm??0)+tokens>200_000)
        throw Error('Free Gemini unavailable')
    }
    return db.prepare('INSERT INTO calls(at,tokens,model) VALUES (?,?,?)').run(now,tokens,model).lastInsertRowid
  }).immediate()
}

export function guardedGemini(send:typeof fetch, file=ledger):typeof fetch {
  return async (url,init)=>{
    if(url!==geminiBase+'/chat/completions'||init?.method!=='POST'||typeof init.body!=='string')
      throw Error('Gemini endpoint required')
    const payload=JSON.parse(init.body)
    if(!isFreeModel(payload.model))throw Error('Gemini model required')
    if(payload.model===gemini35){
      for(const key of ['temperature','top_k','top_p','candidate_count','n'])delete payload[key]
    }
    // Text-only input byte bound plus framing allowance and bounded completion.
    const body=JSON.stringify({...payload,max_tokens:2048,...(payload.model===geminiModel?{n:1}:{})})
    const budget=Buffer.byteLength(body)+4096
    if(budget>200_000)throw Error('Prompt too large')
    mkdirSync(path.dirname(file),{recursive:true})
    const db=new Database(file)
    try{
      const id=reserve(db,Date.now(),budget,payload.model)
      const response=await send(url,{...init,body,redirect:'error'})
      if(!response.ok){
        if([401,402,403].includes(response.status) ||
           /bill(ing|able)|payment|paid tier|credit balance/i.test(await response.clone().text())){
          db.prepare('UPDATE calls SET blocked=1 WHERE rowid=?').run(id)
        }
      }else{
        // Keep the full reservation on malformed JSON. Let the provider classify it.
        const total=(await response.clone().json().catch(()=>undefined))?.usage?.total_tokens
        if(Number.isSafeInteger(total)&&total>0)
          db.prepare('UPDATE calls SET tokens=? WHERE rowid=?').run(total,id)
      }
      return response
    }finally{db.close()}
  }
}
