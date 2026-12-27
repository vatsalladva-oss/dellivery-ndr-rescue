export const sandboxOrigin='https://d2fx6o52qv8n2b.cloudfront.net'
export function validateOrigin(base:string,transport?:typeof fetch){
  const mock=transport && transport!==globalThis.fetch && ['https://example.invalid','https://tms.example.test'].includes(base)
  if(mock)return base
  if((base!==sandboxOrigin&&base!==sandboxOrigin+'/')||process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')
    throw Error('Unapproved TMS origin or TLS configuration')
  return sandboxOrigin
}
