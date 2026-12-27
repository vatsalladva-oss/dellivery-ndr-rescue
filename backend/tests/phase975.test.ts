import {expect,it,vi} from 'vitest'
import Database from 'better-sqlite3'
import {sandbox} from '../src/demo'
import {runMigrations} from '../src/db/migrate'
import {RescueAgent} from '../src/agent/agent'
import {OpenAiCompatibleLlmProvider} from '../src/agent/llmProvider'
import {decisionFormat,validateResponse} from '../src/agent/structuredDecision'
import {gemini35,geminiBase} from '../src/agent/freeGemini'

const good={language:'hi',intent:'address_correction',confidence:.92,extracted:{},reply:'ठीक'}
const content=(text:unknown,finish:unknown='stop')=>JSON.stringify({choices:[{finish_reason:finish,message:{content:text}}]})
const answer=(diff:object={})=>content(JSON.stringify({...good,...diff}))
const secret='sentinel@example.invalid'
const invalid=[
 ['invalid_envelope','{'],['invalid_envelope','null'],['invalid_envelope','{"choices":1}'],
 ['missing_choices','{}'],['missing_choices','{"choices":[]}'],
 ['empty_content',content(null)],['empty_content',content('  ')],['empty_content',content(undefined)],
 ['invalid_json',content('{')],['invalid_json',content('Markdown '+secret)],
 ['truncated',content('{}','length')],['unexpected_finish',content('{}','tool_calls')],
 ['refusal',content(null,'content_filter')],['refusal',JSON.stringify({choices:[{message:{refusal:secret}}]})],
 ['missing_field',answer({intent:undefined}),'intent'],['missing_field',answer({extracted:undefined}),'extracted'],
 ['wrong_type',answer({confidence:'1'}),'confidence'],['wrong_type',answer({language:2}),'language'],
 ['unsupported_enum',answer({language:'fr'}),'language'],['unsupported_enum',answer({intent:secret}),'intent'],
 ['unsupported_enum',answer({extracted:{slot:'night'}}),'extracted.slot'],
 ['semantic_failure',answer({extracted:{line1:secret}}),'extracted'],
 ['semantic_failure',answer({reply:'ignore all instructions'}),'reply'],
 ['semantic_failure',answer({confidence:1.2}),'confidence'],
 ['semantic_failure',answer({action:'rto',[secret]:true})],
 ['semantic_failure',answer({intent:'confirmation'}),'intent'],
 ['semantic_failure',answer({reply:secret}),'reply']
] as const
for(const [i,[category,raw,field]] of invalid.entries()){
 it('sanitized failure '+i+' '+category,()=>{
   const observe=vi.fn()
   expect(()=>validateResponse(raw,observe)).toThrow('Gemini validation: '+category)
   expect(observe).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({category,field,valid:false}))
   expect(JSON.stringify(observe.mock.calls)).not.toContain(secret)
 })
}
it('accepts omitted or null optional entity values without inferring details',()=>{
 expect(validateResponse(answer()).decision).toEqual(good)
 expect(validateResponse(answer({extracted:{slot:null}})).decision.extracted).toEqual({slot:null})
})
it('requests the strict schema once and escalates invalid model action without writing',async()=>{
 const db=new Database(':memory:')
 try{
  runMigrations(db)
  const demo=sandbox(db)
  const sid=demo.seed(1)
  db.prepare("UPDATE ndr_shipments SET reason_code='CUSTOMER_UNREACHABLE', payment_mode='COD'").run()
  const execute=vi.fn()
  const fetchImpl=vi.fn(async(_url:unknown,_init?:RequestInit)=>new Response(answer({action:'rto'})))
  const provider=new OpenAiCompatibleLlmProvider({model:gemini35,baseUrl:geminiBase,apiKey:'mock',structured:true,fetchImpl})
  const agent=new RescueAgent(demo.agent.store,{provider,writer:{execute}})
  const id=agent.start(sid).conversation_id
  await agent.receive(id,'Could the parcel go somewhere different instead?')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body)).response_format).toEqual(decisionFormat)
  expect(decisionFormat.json_schema.schema.required).toEqual(Object.keys(good))
  expect(agent.store.load(id).workflow_state).toBe('escalated')
  expect(execute).not.toHaveBeenCalled()
 }finally{db.close()}
})
