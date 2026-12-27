import {it,expect,vi} from 'vitest'
import Database from 'better-sqlite3'
import {sandbox} from '../src/demo'
import {runMigrations} from '../src/db/migrate'
import {RescueAgent} from '../src/agent/agent'
import {MockLlmProvider} from '../src/agent/llmProvider'
import {buildClarificationReply} from '../src/agent/templates'

it.each([
  ['I do not want to cancel, leave the delivery as is','reattempt_scheduling'],
  ['Maybe tomorrow morning','reattempt_scheduling'],
  ['Tomorrow evening or the day after tomorrow morning','reattempt_scheduling'],
  ['Pay online or change delivery','cod_to_prepaid'],
  ['I am unsure about switching to prepaid','cod_to_prepaid'],
  ['शायद कल शाम','reattempt_scheduling'],
  ['Cancel mat karo, kal subah','reattempt_scheduling'],
  ['ஒருவேளை நாளை காலை','reattempt_scheduling'],
  ['Where is my parcel right now','reattempt_scheduling'],
  ['Where is my package now','cod_to_prepaid'],
  ['Where is my shipment now','delivery_refusal'],
] as const)('clears consent and asks neutrally for %s',async(text,intent)=>{
  const db=new Database(':memory:')
  try{
    runMigrations(db)
    const demo=sandbox(db),sid=demo.seed(1)
    db.prepare("UPDATE ndr_shipments SET reason_code='CUSTOMER_UNREACHABLE',payment_mode='COD'").run()
    const provider=new MockLlmProvider(()=>({intent,language:'en',confidence:1,reply:'synthetic',extracted:{dayOffset:1,slot:'morning'}}))
    const execute=vi.fn()
    const agent=new RescueAgent(demo.agent.store,{provider,writer:{execute}})
    const id=agent.start(sid).conversation_id
    expect((await agent.receive(id,'pay online')).workflow_state).toBe('awaiting_confirmation')
    const response=await agent.receive(id,text)
    if(text.startsWith('Where'))expect(provider.calls).toHaveLength(1)
    const s=agent.store.load(id)
    expect(response.messages[0]?.text).toBe(buildClarificationReply(s.data.language))
    expect(s.data.pendingConfirmation).toBeNull()
    await agent.receive(id,'yes')
    expect(execute).not.toHaveBeenCalled()
  }finally{db.close()}
})
it('ignores invented delivery slots and requires a locally verified date and approval',async()=>{
  const db=new Database(':memory:')
  try{
    runMigrations(db)
    const demo=sandbox(db)
    demo.clock(new Date('2026-01-05T05:00:00Z'))
    const sid=demo.seed(1)
    db.prepare("UPDATE ndr_shipments SET reason_code='CUSTOMER_UNREACHABLE'").run()
    const provider=new MockLlmProvider(()=>({intent:'reattempt_scheduling',language:'en',confidence:1,reply:'ok',extracted:{dayOffset:1,slot:'morning'}}))
    const execute=vi.fn().mockRejectedValue(Error())
    const agent=new RescueAgent(demo.agent.store,{provider,writer:{execute}})
    const id=agent.start(sid).conversation_id
    expect((await agent.receive(id,'Could the courier visit later')).workflow_state).toBe('collecting_details')
    expect(provider.calls).toHaveLength(1)
    expect((await agent.receive(id,'tomorrow evening')).workflow_state).toBe('awaiting_confirmation')
    expect(execute).not.toHaveBeenCalled()
    await agent.receive(id,'yes')
    expect(execute).toHaveBeenCalledTimes(1)
    expect(execute.mock.calls[0]?.[0].payload.slot).toBe('evening')
  }finally{db.close()}
})
