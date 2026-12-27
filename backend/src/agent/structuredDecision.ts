import { z } from 'zod'
import { channel } from 'node:diagnostics_channel'
import { extractedDetailsSchema, llmAgentDecisionSchema } from './types'

// Classification only. The agent obtains action arguments from local evidence.
const decision = llmAgentDecisionSchema.extend({ extracted: extractedDetailsSchema.strict() }).strict()
const schema = z.toJSONSchema(decision, {target:'draft-7', override({jsonSchema}) {
  // String constraints are checked locally, outside Gemini's portable subset.
  for (const key of ['pattern','minLength','maxLength','$schema']) delete jsonSchema[key]
}})
delete schema.$schema
export const decisionFormat = {type:'json_schema',json_schema:{name:'ndr_decision',strict:true,schema}}
type Category = 'invalid_envelope'|'missing_choices'|'empty_content'|'invalid_json'|'truncated'|
  'missing_field'|'wrong_type'|'unsupported_enum'|'semantic_failure'|'refusal'|'unexpected_finish'|'valid'
export type ValidationSample = {category:Category,field?:string,envelope:boolean,json:boolean,schema:boolean,valid:boolean}
const events = channel('ndr.gemini.validation')
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v)
const count = z.number().int().nonnegative().optional()
const usageSchema = z.object({prompt_tokens:count,completion_tokens:count,total_tokens:count}).optional()

export function validateResponse(raw:string, observe?:(sample:ValidationSample)=>void) {
  let envelope=false,json=false,shape=false
  function record(category:Category,field?:string){
    const sample={category,field,envelope,json,schema:shape,valid:category==='valid'}
    events.publish(sample)
    observe?.(sample)
  }
  function fail(category:Category,field?:string):never {
    record(category,field)
    throw Error('Gemini validation: '+category)
  }
  let body:unknown
  try { body=JSON.parse(raw) } catch { return fail('invalid_envelope') }
  if(!object(body)||'error' in body) return fail('invalid_envelope')
  if(object(body.promptFeedback)&&body.promptFeedback.blockReason) return fail('refusal')
  if(body.choices==null||Array.isArray(body.choices)&&!body.choices.length) return fail('missing_choices')
  const usage=usageSchema.safeParse(body.usage)
  if(!usage.success||!Array.isArray(body.choices)||body.choices.length!==1||!object(body.choices[0])) return fail('invalid_envelope')
  const {message,finish_reason:reason}=body.choices[0]
  if(['content_filter','safety','SAFETY','RECITATION','BLOCKLIST','PROHIBITED_CONTENT','SPII'].includes(typeof reason==='string'?reason:'')||
      object(message)&&message.refusal) return fail('refusal')
  if(reason==='length'||reason==='MAX_TOKENS') return fail('truncated')
  if(reason!=='stop'||object(message)&&(message.tool_calls||message.function_call)) return fail('unexpected_finish')
  if(message==null) return fail('empty_content')
  if(!object(message)||message.role!==undefined&&message.role!=='assistant') return fail('invalid_envelope')
  if(message.content==null) return fail('empty_content')
  if(typeof message.content!=='string') return fail('invalid_envelope')
  if(!message.content.trim()) return fail('empty_content')
  envelope=true
  let value:unknown
  try { value=JSON.parse(message.content) } catch { return fail('invalid_json') }
  json=true
  const parsed=decision.safeParse(value)
  if(!parsed.success){
    const issue=parsed.error.issues[0]!
    const [key,sub]=issue.path
    const field=typeof key==='string'&&Object.hasOwn(decision.shape,key)
      ? key==='extracted'&&typeof sub==='string'&&Object.hasOwn(extractedDetailsSchema.shape,sub)?'extracted.'+sub:key
      :undefined
    const missing=field&&object(value)&&!Object.hasOwn(value,field)
    const actual=field==='extracted.slot'&&object(value)&&object(value.extracted)?value.extracted.slot:
      field&&object(value)?value[field]:value
    if(missing&&field!=='extracted.slot') return fail('missing_field',field)
    if(issue.code==='invalid_value') return fail(typeof actual==='string'?'unsupported_enum':'wrong_type',field)
    return fail(issue.code==='invalid_type'?'wrong_type':'semantic_failure',field)
  }
  shape=true
  const d=parsed.data
  if(Object.values(d.extracted).some(x=>x!=null)) return fail('semantic_failure','extracted')
  if(!d.reply.trim()||/@|https?:|\d{6}|ignore .*instructions/i.test(d.reply)) return fail('semantic_failure','reply')
  if(['confirmation','rejection','opt_out','abusive'].includes(d.intent)) return fail('semantic_failure','intent')
  record('valid')
  return {decision:d,usage:usage.data}
}
