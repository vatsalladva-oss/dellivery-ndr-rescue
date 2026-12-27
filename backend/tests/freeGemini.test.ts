import {expect,it,vi} from 'vitest'
import Database from 'better-sqlite3'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {reserve,guardedGemini,geminiBase,geminiModel} from '../src/agent/freeGemini'

it('limits rolling minutes and days including failures',()=>{
  const db=new Database(':memory:')
  for(let i=0;i<450;i++)reserve(db,Math.floor(i/10)*60000,1)
  expect(()=>reserve(db,45*60000,1)).toThrow()
  reserve(db,86400000,200000)
  expect(()=>reserve(db,86400001,1)).toThrow()
  db.close()
})

it('rejects an eleventh request even with tokens remaining',()=>{
  const db=new Database(':memory:')
  for(let i=0;i<10;i++)reserve(db,0,1)
  expect(()=>reserve(db,59999,1)).toThrow()
  reserve(db,60000,1)
  db.close()
})

it('persists reservations and billing stops across connections without retries',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'gemini-test-'))
  try{
    const file=join(dir,'test.sqlite')
    const send=vi.fn(async()=>new Response('billing disabled',{status:429}))
    const url=geminiBase+'/chat/completions'
    const options={method:'POST',body:JSON.stringify({model:geminiModel})}
    await expect(guardedGemini(send,file)(url+'x',options)).rejects.toThrow()
    await expect(guardedGemini(send,file)(url,{...options,body:'{}'})).rejects.toThrow()
    await guardedGemini(send,file)(url,options)
    await expect(guardedGemini(send,file)(url,options)).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(url,expect.objectContaining({redirect:'error'}))
  }finally{rmSync(dir,{recursive:true})}
})
