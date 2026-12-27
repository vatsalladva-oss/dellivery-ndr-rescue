import {expect,it,vi} from 'vitest'
import Database from 'better-sqlite3'
import {freeModels,geminiBase,geminiModel,gemini35,guardedGemini,reserve} from '../src/agent/freeGemini'
import {createConfiguredLlmProvider,OpenAiCompatibleLlmProvider} from '../src/agent/llmProvider'
import {observeGemini,safeFailure,type TransportSample} from '../src/agent/geminiTransport'
import {detectLanguage} from '../src/agent/language'
import {safeCustomerMessage} from '../src/agent/piiRedactor'
import {classifyFastPath} from '../src/agent/fastPath'
import {readFileSync} from 'node:fs'

const config={GEMINI_BILLING_DISABLED:'YES',GEMINI_FREE_ONLY:'YES',LLM_PROVIDER:'openai-compatible',LLM_API_KEY:'dummy',LLM_BASE_URL:geminiBase}
it.each(freeModels)('selects only the configured free model %s and validates multilingual JSON',async model=>{
  expect(createConfiguredLlmProvider({...config,LLM_MODEL:model})?.model).toBe(model)
  for(const language of ['en','hi','hinglish','ta']){
    const mock:typeof fetch=async(url,init)=>{
      const body=JSON.parse(String(init?.body))
      expect(url).toBe(geminiBase+'/chat/completions')
      expect(new Headers(init!.headers).get('authorization')).toBe('Bearer dummy')
      expect(init?.redirect).toBe('error')
      expect(body).toMatchObject({model,max_tokens:2048,response_format:{type:'json_object'}})
      if(model===gemini35){expect(body.temperature).toBeUndefined();expect(body.n).toBeUndefined()}
      else expect(body.temperature).toBe(0.1)
      const content=JSON.stringify({intent:'address_correction',language,confidence:.97,reply:'synthetic'})
      return Response.json({choices:[{message:{content}}],usage:{prompt_tokens:12,completion_tokens:5,total_tokens:17}})
    }
    const p=new OpenAiCompatibleLlmProvider({model,apiKey:'dummy',baseUrl:geminiBase,maxRetries:0,fetchImpl:guardedGemini(mock,':memory:')})
    expect((await p.generateDecision({systemPrompt:'test',userMessage:'test'})).decision.language).toBe(language)
  }
})
it('rejects lookalikes, unapproved models and other destinations',()=>{
  for(const LLM_MODEL of ['gemini-3.8-flash','gemini-3.5-flash-lite-preview','models/'+gemini35])
    expect(()=>createConfiguredLlmProvider({...config,LLM_MODEL})).toThrow()
  expect(()=>createConfiguredLlmProvider({...config,LLM_MODEL:gemini35,LLM_BASE_URL:geminiBase+'.invalid'})).toThrow()
})
it('keeps historical rows and limits the combined project across models',()=>{
  const db=new Database(':memory:')
  db.exec('CREATE TABLE calls(at INTEGER,tokens INTEGER,blocked INTEGER DEFAULT 0); INSERT INTO calls VALUES(-90000000,50,0)')
  for(let i=0;i<10;i++)reserve(db,0,5,freeModels[i%2]!)
  expect(db.prepare('SELECT model,count(*) n FROM calls GROUP BY model ORDER BY model').all()).toEqual([{model:geminiModel,n:6},{model:gemini35,n:5}])
  expect(()=>reserve(db,1,1,gemini35)).toThrow()
  reserve(db,60000,200000,gemini35)
  expect(()=>reserve(db,60001,1,geminiModel)).toThrow()
  db.prepare('UPDATE calls SET blocked=1 WHERE model=?').run(gemini35)
  expect(()=>reserve(db,90000000,1,geminiModel)).toThrow()
  db.close()
})
it('retains project daily limits when switching',()=>{
  const db=new Database(':memory:')
  for(let i=0;i<450;i++)reserve(db,i*60000,1,freeModels[i%2]!)
  expect(()=>reserve(db,450*60000,1,geminiModel)).toThrow()
  expect(()=>reserve(db,450*60000,1,gemini35)).toThrow()
  db.close()
})
it('captures only safe error labels with no retry or request data',async()=>{
  const samples:TransportSample[]=[]
  const send=vi.fn(async()=>{throw Object.assign(Error('private'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}})})
  const observed=observeGemini(send,s=>samples.push(s))
  await expect(observed(geminiBase+'/chat/completions',{body:'private',headers:{authorization:'private'}})).rejects.toThrow()
  expect(send).toHaveBeenCalledTimes(1)
  expect(samples[0]?.failure).toBe('UND_ERR_CONNECT_TIMEOUT')
  expect(JSON.stringify(samples)).not.toContain('private')
  expect(safeFailure({code:'private'})).toBe('transport_error')
  expect(safeFailure({},true)).toBe('deadline')
})
it('preserves HTTP errors and never retries if telemetry fails',async()=>{
  const send=vi.fn(async()=>new Response(null,{status:429}))
  const observed=observeGemini(send,()=>{throw Error()})
  expect((await observed(geminiBase+'/models')).status).toBe(429)
  expect(send).toHaveBeenCalledTimes(1)
})
it('switches from Hindi on English courier wording while respecting mixed language',()=>{
  expect(detectLanguage('The courier missed me at work','hi')).toBe('en')
  expect(detectLanguage('Could the next visit be later?','hi')).toBe('en')
  expect(detectLanguage('Mujhe parcel later chahiye','hi')).toBe('hinglish')
  expect(detectLanguage('yes','hi')).toBe('hi')
})
it('preserves Tamil location intent and masks the address',()=>{
  const text='என் பொருள் பழைய இடம் போகிறது, புதிய இடம் மாற்ற வேண்டும்.'
  const safe=safeCustomerMessage(text+' 12 மல்லிகை தெரு, 600001',{})
  expect(safe).toContain('புதிய இடம் மாற்ற')
  expect(safe).not.toMatch(/மல்லிகை|600001/)
  expect(classifyFastPath(text,{awaitingConfirmation:false,collectingAddress:false})).toMatchObject({intent:'address_correction',extracted:{line1:null}})
})
it('can prepare ten protected comparison inputs without fetching',()=>{
  const rows=readFileSync('evaluation/comparison971.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x))
  expect(rows).toHaveLength(10)
  for(const row of rows)expect(safeCustomerMessage(row.message,{})).toBeTruthy()
})
