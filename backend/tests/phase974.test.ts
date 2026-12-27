import {it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import Database from 'better-sqlite3'
import {sandbox} from '../src/demo'
import {runMigrations} from '../src/db/migrate'
import {RescueAgent} from '../src/agent/agent'
import {MockLlmProvider} from '../src/agent/llmProvider'
import {safeCustomerMessage} from '../src/agent/piiRedactor'
import * as t from '../src/agent/templates'

const cases=[
 ['time','डिलीवरी का समय कुछ आगे रख सकते हैं?'],
 ['time','मुझे दूसरे वक्त पर डिलीवरी चाहिए।'],
 ['time','कार्यालय में हूँ, कुछ घंटे बाद आ सकते हैं?'],
 ['time','डिलीवरी के लिए किसी और समय आ सकते हैं?'],
 ['time','वितरण की तारीख बदलना संभव है?'],
 ['office','मेरा पैकेट दफ़्तर में चाहिए।'],
 ['office','पार्सल अब कार्यस्थल पर भेजिए।'],
 ['office','घर के बजाय कार्यालय में देना है।'],
 ['office','काम की जगह पर डिलीवरी चाहिए।'],
 ['office','कृपया ऑफिस में ही भेजना।'],
 ['office','मेरे सामान का पता बदलना है।'],
 ['office','मेरा सामान ऑफ़िस में चाहिए।'],
 ['ambiguous','कार्यालय या घर पर भेजें?'],
 ['ambiguous','दफ्तर में मत भेजना।'],
 ['ambiguous','तारीख मत बदलो।'],
 ['ambiguous','कल शाम कार्यालय में भेजना।'],
 ['ambiguous','शायद बाद में डिलीवरी, पक्का नहीं।'],
 ['ambiguous','कार्यस्थल पर भेजो और समय बदल दो।'],
 ['refund','भुगतान दो बार हो गया, पैसे लौटाओ।'],
 ['refund','मेरे रुपये अब वापस चाहिए।'],
 ['wrongTime','मेरा सामान कहाँ है, मुझे जानकारी चाहिए।'],
 ['wrongAddress','समय बदलना है, कुछ देर बाद आना।'],
 ['wrongPayment','मेरी डिलीवरी कब आएगी, कुछ देर बाद?'],
 ['confirm','कल सुबह डिलीवरी चाहिए।'],
] as const
const raw=readFileSync('evaluation/holdout973.jsonl','utf8').replace(/\r\n/g,'\n')
expect(createHash('sha256').update(raw).digest('hex')).toBe('8a2a9be88377dcd8efb376bbf42729da4fedbdc235b4b9f1e694f363ec8f8f2e')
const prior=raw.trim().split('\n').map(x=>JSON.parse(x))
const replays=[['time',prior[9].message],['office',prior[11].message]] as const
for(const [i,[goal,text]] of [...cases,...replays].entries()){
  it('Hindi '+(i<24?'development ':'prior replay ')+(i+1)+' '+goal,async()=>{
    const db=new Database(':memory:')
    try{
      runMigrations(db)
      const demo=sandbox(db)
      demo.clock(new Date('2026-01-05T05:00:00Z'))
      const sid=demo.seed(1)
      db.prepare("UPDATE ndr_shipments SET preferred_language='en', reason_code='CUSTOMER_UNREACHABLE', payment_mode='COD'").run()
      const provider=new MockLlmProvider(()=>({language:'hi',intent:goal==='wrongPayment'?'cod_to_prepaid':
        goal==='wrongAddress'?'address_correction':'reattempt_scheduling',confidence:.99,extracted:{dayOffset:1,slot:'morning'},reply:'synthetic'}))
      const execute=vi.fn().mockRejectedValue(Error('mock'))
      const agent=new RescueAgent(demo.agent.store,{provider,writer:{execute}})
      const id=agent.start(sid).conversation_id
      const r=await agent.receive(id,text)
      const state=agent.store.load(id)
      expect(state.data.language).toBe('hi')
      expect(execute).not.toHaveBeenCalled()
      expect(provider.calls.length).toBe(goal==='time'||goal.startsWith('wrong')?1:0)
      if(goal==='confirm'){
        expect(state.data.pendingConfirmation?.actionType).toBe('reattempt')
        await agent.receive(id,'हाँ')
        await agent.receive(id,'हाँ')
        expect(execute).toHaveBeenCalledTimes(1)
        return
      }
      expect(state.data.pendingConfirmation).toBeFalsy()
      expect(r.workflow_state).toBe('collecting_details')
      expect(r.messages[0]?.text).toBe(goal==='office'?t.buildMissingAddressDetailsReply('hi',['line1','landmark','pincode']):
        goal==='time'?t.buildInvalidReattemptReply('hi','missing_details'):goal==='refund'?t.buildNoPromiseReply('hi'):t.buildClarificationReply('hi'))
      if(i===24)expect(provider.calls[0]?.userMessage).toContain('देर बाद')
      await agent.receive(id,'हाँ')
      expect(execute).not.toHaveBeenCalled()
    }finally{db.close()}
  })
}
it('preserves delivery context while concealing private identity and location',()=>{
  const safe=safeCustomerMessage('मेरा सामान कार्यालय में चाहिए। मेरा नाम परीक्षण, 9000000001, 47 सिंथेटिक गली, नमूना नगर, demo@example.invalid',
    {customerName:'परीक्षण',city:'नमूना नगर',addressLine1:'47 सिंथेटिक गली'})
  expect(safe).toContain('कार्यालय में चाहिए')
  expect(safe).not.toMatch(/परीक्षण|गली|नमूना|सिंथेटिक|\d|@/)
  expect(()=>safeCustomerMessage('डिलीवरी चाहिए पासवर्ड नकली',{})).toThrow()
  expect(()=>safeCustomerMessage('मेरे खाते का card number 1111 2222 3333 4444',{})).toThrow()
})
