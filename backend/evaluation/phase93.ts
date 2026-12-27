// Frozen first-turn labels and expected transitions. No fixture inputs.
export const cases = [
  ['en','Could the courier swing by another day? I missed the visit and need delivery later.','reattempt_scheduling','reattempt','Tomorrow morning'],
  ['en','I moved across town. Could you update the wrong delivery location on my parcel?','address_correction','details'],
  ['en','Please put my money back into the account you debited for this purchase.','refund_or_discount','no_promise'],
  ['hi','मेरे पास नकदी नहीं है, मुझे पैसे पहले ही डिजिटल तरीके से जमा करने हैं।','cod_to_prepaid','payment_mode'],
  ['hi','मैं दफ़्तर में था, डिलीवरी के लिए फिर किसी और दिन भेजो।','reattempt_scheduling','reattempt','कल सुबह'],
  ['hi','इस ऑर्डर को यहीं खत्म मानिए, मुझे डिलीवरी स्वीकार नहीं करनी।','delivery_refusal','rto'],
  ['hinglish','Mujhe cash ki dikkat hai, digital se pehle hi pay karna hai.','cod_to_prepaid','payment_mode'],
  ['hinglish','Mera ghar shift hua hai, delivery location wrong hai, update karni hai.','address_correction','details'],
  ['hinglish','Mujhe is parcel ka scene samajh nahi aa raha hai, ab kya?','unclear','escalate'],
  ['ta','வீட்டில் எவரும் இல்லை, வேறு நாளில் பொருளை அனுப்பவும்.','reattempt_scheduling','reattempt','நாளை காலை'],
  ['ta','கையில் பணம் இல்லை, வருவதற்கு முன்னரே இணையம் வழியாகக் கட்ட விரும்புகிறேன்.','cod_to_prepaid','payment_mode'],
  ['ta','வாங்கிய பொருளுக்காக செலுத்திய பணம் என் கணக்கில் மறுபடியும் வர வேண்டும்.','refund_or_discount','no_promise'],
] as const
