export function phoneKey(phone: string) {
  const digits = phone.replace(/\D/g,'');
  return /^(?:91|0)?[6-9]\d{9}$/.test(digits) ? digits.slice(-10) : phone;
}
