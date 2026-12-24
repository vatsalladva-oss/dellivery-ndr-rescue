import type { SupportedLanguage } from './types';

export function pick(
  lang: SupportedLanguage,
  messages: Record<SupportedLanguage, string>,
): string {
  return messages[lang] ?? messages.en;
}

export function buildGreeting(
  lang: SupportedLanguage,
  params: {
    brand: string;
    reasonCode: string;
    courierRemark?: string | null;
    codAmount: number;
  },
): string {
  const { brand, reasonCode, codAmount } = params;
  switch (reasonCode) {
    case 'ADDRESS_ISSUE':
      return pick(lang, {
        en: `Hi! Your ${brand} COD order (₹${codAmount}) could not be delivered due to an address issue. Please share your complete address with house/flat number, landmark, and 6-digit pincode. Reply STOP to opt out.`,
        hi: `नमस्ते! आपका ${brand} COD ऑर्डर (₹${codAmount}) पते की समस्या के कारण डिलीवर नहीं हो पाया। कृपया मकान/फ्लैट नंबर, लैंडमार्क और 6 अंकों का पिनकोड साझा करें। संदेश बंद करने के लिए STOP लिखें।`,
        hinglish: `Hi! Aapka ${brand} COD order (₹${codAmount}) address issue ki wajah se deliver nahi ho paya. Please house/flat number, landmark aur 6-digit pincode bhej dein. Opt-out ke liye STOP likhein.`,
        ta: `வணக்கம்! உங்கள் ${brand} COD ஆர்டர் (₹${codAmount}) முகவரி பிரச்சனை காரணமாக டெலிவரி ஆகவில்லை. வீட்டு எண், அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடை பகிரவும். நிறுத்த STOP என அனுப்பவும்.`,
      });
    case 'COD_NOT_READY':
      return pick(lang, {
        en: `Hi! Delivery of your ${brand} COD order (₹${codAmount}) was missed as cash was not ready. Would you like to switch to online prepaid payment (we can send a payment link) or schedule a re-attempt? Reply STOP to opt out.`,
        hi: `नमस्ते! नकद तैयार न होने के कारण आपका ${brand} COD ऑर्डर (₹${codAmount}) डिलीवर नहीं हो पाया। क्या आप ऑनलाइन प्रीपेड भुगतान करना चाहते हैं (हम पेमेंट लिंक भेजेंगे) या नया डिलीवरी समय तय करें? बंद करने के लिए STOP लिखें।`,
        hinglish: `Hi! Cash ready na hone ki wajah se aapka ${brand} COD order (₹${codAmount}) deliver nahi ho paya. Kya aap online prepaid payment link chahte hain ya re-attempt schedule karein? Opt-out ke liye STOP likhein.`,
        ta: `வணக்கம்! பணம் தயாராக இல்லாததால் உங்கள் ${brand} COD ஆர்டர் (₹${codAmount}) டெலிவரி ஆகவில்லை. ஆன்லைன் ப்ரீபெய்ட் இணைப்பைப் பெற விரும்புகிறீர்களா அல்லது மீண்டும் டெலிவரி நேரம் அமைக்கலாமா? STOP என அனுப்பலாம்.`,
      });
    case 'CUSTOMER_REFUSED':
      return pick(lang, {
        en: `Hi! Our courier noted your ${brand} COD order (₹${codAmount}) was refused. Could you confirm if you still want this order (maybe a family member placed it) or would you like us to return it? Reply STOP to opt out.`,
        hi: `नमस्ते! हमारे कूरियर ने आपका ${brand} COD ऑर्डर (₹${codAmount}) अस्वीकृत दर्ज किया है। कृपया बताएं क्या आपको यह ऑर्डर चाहिए (शायद परिवार में किसी ने ऑर्डर किया हो) या वापस भेज दें? बंद करने के लिए STOP लिखें।`,
        hinglish: `Hi! Courier ne aapka ${brand} COD order (₹${codAmount}) refused mark kiya hai. Kya aap yeh order lena chahte hain (shayad ghar mein kisi ne order kiya ho) ya return kar dein? Opt-out ke liye STOP likhein.`,
        ta: `வணக்கம்! உங்கள் ${brand} COD ஆர்டர் (₹${codAmount}) மறுக்கப்பட்டதாக பதிவு செய்யப்பட்டுள்ளது. இந்த ஆர்டர் வேண்டுமா (குடும்பத்தினர் ஆர்டர் செய்திருக்கலாம்) அல்லது திருப்பி அனுப்பலாமா? STOP என அனுப்பலாம்.`,
      });
    case 'FUTURE_DELIVERY_REQUESTED':
      return pick(lang, {
        en: `Hi! You asked to reschedule your ${brand} COD order (₹${codAmount}). Which day (today to 3 days ahead, no Sundays) and slot (morning, afternoon, or evening) works best? Reply STOP to opt out.`,
        hi: `नमस्ते! आपने अपने ${brand} COD ऑर्डर (₹${codAmount}) के लिए बाद की डिलीवरी माँगी थी। कृपया बताएं कौन सा दिन (आज से 3 दिन के भीतर, रविवार को छोड़कर) और समय (सुबह, दोपहर या शाम) सही रहेगा? बंद करने के लिए STOP लिखें।`,
        hinglish: `Hi! Aapne apne ${brand} COD order (₹${codAmount}) ke liye later delivery maangi thi. Kaunsa din (aaj se 3 din tak, Sunday nahi) aur slot (morning, afternoon ya evening) best rahega? Opt-out ke liye STOP likhein.`,
        ta: `வணக்கம்! உங்கள் ${brand} COD ஆர்டரை (₹${codAmount}) பின்னர் டெலிவரி செய்ய கேட்டிருந்தீர்கள். எந்த நாள் (இன்றிலிருந்து 3 நாட்களுக்குள், ஞாயிறு தவிர) மற்றும் நேரம் (காலை, மதியம், மாலை) சரி? STOP என அனுப்பலாம்.`,
      });
    default:
      return pick(lang, {
        en: `Hi! We tried delivering your ${brand} COD order (₹${codAmount}) but couldn't reach you. Would you like to schedule a re-attempt (today to 3 days ahead, no Sundays; morning/afternoon/evening)? Reply STOP to opt out.`,
        hi: `नमस्ते! हम आपका ${brand} COD ऑर्डर (₹${codAmount}) डिलीवर करने आए थे लेकिन आपसे संपर्क नहीं हो पाया। क्या आप नया समय (आज से 3 दिन तक, रविवार छोड़कर; सुबह/दोपहर/शाम) तय करना चाहते हैं? बंद करने के लिए STOP लिखें।`,
        hinglish: `Hi! Hum aapka ${brand} COD order (₹${codAmount}) deliver nahi kar paye kyunki contact nahi ho paya. Kya aap re-attempt schedule karna chahte hain (aaj se 3 din tak, Sunday nahi; morning/afternoon/evening)? STOP likhein to opt out.`,
        ta: `வணக்கம்! உங்கள் ${brand} COD ஆர்டரை (₹${codAmount}) டெலிவரி செய்ய முயன்றோம் ஆனால் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் டெலிவரி நேரம் (இன்று முதல் 3 நாட்கள், ஞாயிறு தவிர; காலை/மதியம்/மாலை) அமைக்கலாமா? STOP என அனுப்பலாம்.`,
      });
  }
}

export function buildConfirmationPrompt(lang: SupportedLanguage, summary: string): string {
  return pick(lang, {
    en: `Please confirm: ${summary}. Reply YES to proceed or NO to change.`,
    hi: `कृपया पुष्टि करें: ${summary}। आगे बढ़ने के लिए हाँ या बदलने के लिए नहीं लिखें।`,
    hinglish: `Please confirm karein: ${summary}. Proceed karne ke liye HAAN ya change karne ke liye NAHI likhein.`,
    ta: `தயவுசெய்து உறுதிப்படுத்தவும்: ${summary}. தொடர ஆம் அல்லது மாற்ற இல்லை என அனுப்பவும்.`,
  });
}

export function buildOptOutConfirmation(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'You have been opted out. We will not send you any more automated messages regarding this delivery.',
    hi: 'आपको ऑप्ट-आउट कर दिया गया है। अब हम आपको इस डिलीवरी के बारे में कोई और ऑटोमेटेड संदेश नहीं भेजेंगे।',
    hinglish: 'Aapko opt-out kar diya gaya hai. Ab hum aapko is delivery ke liye koi aur automated message nahi bhejenge.',
    ta: 'உங்கள் விருப்பத்தின்படி இனி இந்த டெலிவரி குறித்து தானியங்கி செய்திகள் அனுப்பப்பட மாட்டாது.',
  });
}

export function buildAbuseClose(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'I am sorry for the frustration. I will end this automated chat here and make no changes to your shipment. Our support team is available if you need help.',
    hi: 'आपको हुई असुविधा के लिए खेद है। मैं यह ऑटोमेटेड चैट यहीं समाप्त कर रहा हूँ और आपके शिपमेंट में कोई बदलाव नहीं किया गया है। सहायता के लिए हमारी सपोर्ट टीम उपलब्ध है।',
    hinglish: 'Aapko hui pareshani ke liye maafi chahte hain. Main yeh automated chat yahin band kar raha hoon aur shipment mein koi change nahi kiya hai. Zaroorat ho toh hamari support team se sampark kar sakte hain.',
    ta: 'ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். இந்த தானியங்கி உரையாடலை இத்துடன் முடித்துக்கொள்கிறோம்; உங்கள் ஆர்டரில் எந்த மாற்றமும் செய்யப்படவில்லை. தேவைப்பட்டால் எங்கள் ஆதரவுக் குழுவைத் தொடர்பு கொள்ளலாம்.',
  });
}

export function buildNoPromiseReply(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'I cannot offer or promise refunds, discounts, or free delivery. However, I can help schedule a re-attempt, update your address, convert to prepaid, or mark a return.',
    hi: 'मैं रिफंड, छूट या मुफ़्त डिलीवरी का वादा नहीं कर सकता। हालांकि मैं नया डिलीवरी समय तय करने, पता अपडेट करने, ऑनलाइन भुगतान या रिटर्न में मदद कर सकता हूँ।',
    hinglish: 'Main refund, discount ya free delivery promise nahi kar sakta. Lekin main re-attempt schedule, address update, prepaid option ya return mein help kar sakta hoon.',
    ta: 'தள்ளுபடி, பணம் திருப்பித் தருதல் அல்லது இலவச டெலிவரியை என்னால் உறுதியளிக்க முடியாது. ஆனால் மீண்டும் டெலிவரி, முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது ஆர்டர் திரும்ப அனுப்புதலுக்கு உதவ முடியும்.',
  });
}

export function buildRedirectReply(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'I can only help with your delivery right now. Would you like to reschedule, update the address, pay online, or cancel this order?',
    hi: 'मैं अभी केवल आपकी डिलीवरी में मदद कर सकता हूँ। क्या आप डिलीवरी का समय बदलना, पता अपडेट करना, ऑनलाइन भुगतान करना या ऑर्डर रद्द करना चाहते हैं?',
    hinglish: 'Main abhi sirf aapki delivery ke baare mein help kar sakta hoon. Kya aap reschedule, address update, online payment ya cancel karna chahte hain?',
    ta: 'இப்போது உங்கள் டெலிவரி குறித்து மட்டுமே உதவ முடியும். டெலிவரி நேரத்தை மாற்றவா, முகவரியைப் புதுப்பிக்கவா, ஆன்லைனில் செலுத்தவா அல்லது ரத்து செய்யவா?',
  });
}

export function buildOrderNotRecognizedReply(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'No problem at all. Sometimes a family member or friend places a COD order. If you still want to cancel and return it, please reply "yes, cancel" and I will confirm before updating.',
    hi: 'कोई बात नहीं। कभी-कभी परिवार या दोस्त भी COD ऑर्डर कर देते हैं। यदि आप इसे रद्द कर वापस भेजना चाहते हैं, तो कृपया बताएं — मैं पुष्टि के बाद ही इसे अपडेट करूंगा।',
    hinglish: 'Koi baat nahi. Kabhi-kabhi ghar mein kisi aur ne order kiya hota hai. Agar phir bhi cancel/return karna hai toh bata dein, main confirm karke hi update karunga.',
    ta: 'பரவாயில்லை. சில சமயம் குடும்பத்தினர் ஆர்டர் செய்திருக்கலாம். இருந்தாலும் ரத்து செய்து திருப்பி அனுப்ப விரும்பினால் சொல்லுங்கள்; உறுதிப்படுத்திய பிறகே புதுப்பிப்பேன்.',
  });
}

export function buildPaymentCredentialWarning(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'Please never share card numbers, CVV, OTP, or UPI PIN in chat. If you want to pay online, just confirm and we will generate a secure payment link.',
    hi: 'कृपया चैट में कार्ड नंबर, CVV, OTP या UPI PIN कभी साझा न करें। ऑनलाइन भुगतान के लिए केवल पुष्टि करें, हम सुरक्षित पेमेंट लिंक भेजेंगे।',
    hinglish: 'Please chat mein card number, CVV, OTP ya UPI PIN kabhi share na karein. Online pay karne ke liye sirf confirm karein, hum payment link bhejenge.',
    ta: 'தயவுசெய்து அட்டை எண், CVV, OTP அல்லது UPI PIN-ஐ இங்கே பகிர வேண்டாம். ஆன்லைனில் செலுத்த உறுதிப்படுத்தினால் போதும், பாதுகாப்பான இணைப்பு அனுப்புவோம்.',
  });
}

export function buildInvalidPincodeReply(
  lang: SupportedLanguage,
  pincode: string,
  reason: 'format' | 'unserviceable',
): string {
  if (reason === 'format') {
    return pick(lang, {
      en: `The pincode "${pincode}" does not look valid. Please share a valid 6-digit pincode.`,
      hi: `पिनकोड "${pincode}" सही नहीं लग रहा है। कृपया 6 अंकों का सही पिनकोड साझा करें।`,
      hinglish: `Pincode "${pincode}" valid nahi lag raha hai. Please 6-digit valid pincode bhejein.`,
      ta: `பின்கோடு "${pincode}" சரியானதல்ல. தயவுசெய்து 6 இலக்க சரியான பின்கோடை அனுப்பவும்.`,
    });
  }
  return pick(lang, {
    en: `Sorry, we currently do not serve pincode ${pincode}. Please share an alternate serviceable 6-digit pincode or ask for human support.`,
    hi: `माफ़ कीजिए, अभी पिनकोड ${pincode} पर हमारी सेवा उपलब्ध नहीं है। कृपया कोई अन्य 6 अंकों का पिनकोड साझा करें या सपोर्ट टीम से बात करें।`,
    hinglish: `Sorry, hum pincode ${pincode} par service nahi dete. Please koi aur serviceable 6-digit pincode bhejein ya support team se baat karein.`,
    ta: `மன்னிக்கவும், ${pincode} பின்கோடுக்கு எங்கள் சேவை இல்லை. தயவுசெய்து வேறு 6 இலக்க பின்கோடை பகிரவும் அல்லது உதவி குழுவைத் தொடர்பு கொள்ளவும்.`,
  });
}

export function buildMissingAddressDetailsReply(
  lang: SupportedLanguage,
  missing: Array<'line1' | 'landmark' | 'pincode'>,
): string {
  const joined = missing.join(', ');
  return pick(lang, {
    en: `To update your address, please also share: ${joined}.`,
    hi: `पता अपडेट करने के लिए कृपया ये विवरण भी दें: ${joined}।`,
    hinglish: `Address update karne ke liye please yeh details bhi bhej dein: ${joined}.`,
    ta: `முகவரியைப் புதுப்பிக்க தயவுசெய்து இந்த விவரங்களையும் பகிரவும்: ${joined}.`,
  });
}

export function buildInvalidReattemptReply(
  lang: SupportedLanguage,
  reason: 'invalid_date_format' | 'out_of_range' | 'sunday_not_allowed' | 'invalid_slot' | 'missing_details',
): string {
  if (reason === 'sunday_not_allowed') {
    return pick(lang, {
      en: 'We do not deliver on Sundays. Please pick another day (today to 3 days ahead) and slot (morning, afternoon, or evening).',
      hi: 'रविवार को डिलीवरी नहीं होती। कृपया कोई अन्य दिन (आज से 3 दिन के भीतर) और समय (सुबह, दोपहर या शाम) चुनें।',
      hinglish: 'Sunday ko delivery nahi hoti. Please koi aur din (aaj se 3 din tak) aur slot (morning, afternoon ya evening) batayein.',
      ta: 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. தயவுசெய்து வேறு நாள் (இன்றிலிருந்து 3 நாட்களுக்குள்) மற்றும் நேரம் (காலை, மதியம், மாலை) தேர்வு செய்யவும்.',
    });
  }
  if (reason === 'out_of_range') {
    return pick(lang, {
      en: 'Re-attempts can only be scheduled from today up to 3 days ahead (IST, no Sundays). Please share a date in that range.',
      hi: 'री-अटेम्प्ट केवल आज से 3 दिन के भीतर (रविवार छोड़कर) तय किया जा सकता है। कृपया इसी अवधि का दिन बताएं।',
      hinglish: 'Re-attempt sirf aaj se 3 din tak (Sunday chhodkar) schedule ho sakta hai. Please is range mein din batayein.',
      ta: 'இன்றிலிருந்து 3 நாட்களுக்குள் (ஞாயிறு தவிர) மட்டுமே மீண்டும் டெலிவரி அமைக்க முடியும். அந்த நாள்களில் ஒன்றைத் தேர்ந்தெடுக்கவும்.',
    });
  }
  return pick(lang, {
    en: 'Please share both a preferred day (today to 3 days ahead, no Sundays) and slot (morning, afternoon, or evening).',
    hi: 'कृपया अपनी पसंद का दिन (आज से 3 दिन तक, रविवार छोड़कर) और समय (सुबह, दोपहर या शाम) दोनों बताएं।',
    hinglish: 'Please pasand ka din (aaj se 3 din tak, Sunday nahi) aur slot (morning, afternoon ya evening) dono batayein.',
    ta: 'தயவுசெய்து விரும்பும் நாள் (இன்றிலிருந்து 3 நாட்கள், ஞாயிறு தவிர) மற்றும் நேரம் (காலை, மதியம், மாலை) இரண்டையும் அனுப்பவும்.',
  });
}

export function buildRejectionReply(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'Okay, I have not made any changes. Please tell me what you would like to update (new day/slot, address, online payment, or return).',
    hi: 'ठीक है, मैंने कोई बदलाव नहीं किया है। कृपया बताएं आप क्या बदलना चाहते हैं (नया समय, पता, ऑनलाइन भुगतान या रिटर्न)।',
    hinglish: 'Theek hai, maine koi change nahi kiya hai. Please batayein aap kya chahte hain (new day/slot, address, online payment ya return).',
    ta: 'சரி, எந்த மாற்றமும் செய்யவில்லை. புதிய நாள்/நேரம், முகவரி, ஆன்லைன் கட்டணம் அல்லது ஆர்டர் திரும்ப அனுப்புதல் என எதை விரும்புகிறீர்கள்?',
  });
}

export function buildEscalationReply(lang: SupportedLanguage, reason: 'human' | 'uncertain' | 'no_llm'): string {
  if (reason === 'uncertain') {
    return pick(lang, {
      en: 'I could not safely confirm the system update yet, so I have escalated this to our ops team to verify without creating duplicates. They will follow up shortly.',
      hi: 'मैं अभी सिस्टम अपडेट की पुष्टि सुरक्षित रूप से नहीं कर पाया, इसलिए मैंने इसे हमारी ऑप्स टीम को जाँच के लिए भेज दिया है। वे जल्द संपर्क करेंगे।',
      hinglish: 'Main abhi system update safely verify nahi kar paya, isliye ise ops team ko escalate kar diya hai taaki duplicate na ho. Wo jald follow up karenge.',
      ta: 'கணினி புதுப்பிப்பை பாதுகாப்பாக உறுதிப்படுத்த முடியவில்லை; நகல் ஏற்படாமல் இருக்க இதை எங்கள் குழுவிற்கு அனுப்பியுள்ளேன். அவர்கள் விரைவில் தொடர்பு கொள்வார்கள்.',
    });
  }
  return pick(lang, {
    en: 'I have passed your conversation to our support team. A human specialist will assist you shortly.',
    hi: 'मैंने आपकी बातचीत हमारी सपोर्ट टीम को भेज दी है। एक विशेषज्ञ जल्द ही आपकी मदद करेंगे।',
    hinglish: 'Maine aapki chat hamari support team ko pass kar di hai. Ek agent jald hi aapki help karenge.',
    ta: 'உங்கள் உரையாடலை எங்கள் ஆதரவுக் குழுவிற்கு அனுப்பியுள்ளேன். ஒருவர் விரைவில் உதவுவார்கள்.',
  });
}

export function buildClarificationReply(lang: SupportedLanguage): string {
  return pick(lang, {
    en: 'I can help you reschedule delivery (today to 3 days, no Sundays), update your address, switch COD to prepaid, or confirm a return. How would you like to proceed?',
    hi: 'मैं डिलीवरी का समय बदलने, पता अपडेट करने, ऑनलाइन भुगतान या रिटर्न में मदद कर सकता हूँ। आप क्या चुनना चाहेंगे?',
    hinglish: 'Main delivery reschedule, address update, online payment ya return mein help kar sakta hoon. Aap kaise proceed karna chahenge?',
    ta: 'டெலிவரி நேரம் மாற்றம், முகவரி புதுப்பிப்பு, ஆன்லைன் கட்டணம் அல்லது ஆர்டர் திரும்ப அனுப்புதலுக்கு உதவ முடியும். எப்படி தொடரலாம்?',
  });
}

export function buildVerifiedSuccessReply(
  lang: SupportedLanguage,
  actionType: 'reattempt' | 'address_update' | 'payment_mode' | 'rto',
  detail: string,
): string {
  switch (actionType) {
    case 'reattempt':
      return pick(lang, {
        en: `Confirmed! Your delivery re-attempt has been scheduled (${detail}).`,
        hi: `पुष्टि हो गई! आपका री-अटेम्प्ट तय कर दिया गया है (${detail})।`,
        hinglish: `Confirmed! Aapka delivery re-attempt schedule ho gaya hai (${detail}).`,
        ta: `உறுதி செய்யப்பட்டது! உங்கள் மீண்டும் டெலிவரி அமைக்கப்பட்டுள்ளது (${detail}).`,
      });
    case 'address_update':
      return pick(lang, {
        en: `Confirmed! Your delivery address has been updated (${detail}).`,
        hi: `पुष्टि हो गई! आपका डिलीवरी पता अपडेट कर दिया गया है (${detail})।`,
        hinglish: `Confirmed! Aapka delivery address update ho gaya hai (${detail}).`,
        ta: `உறுதி செய்யப்பட்டது! உங்கள் டெலிவரி முகவரி புதுப்பிக்கப்பட்டுள்ளது (${detail}).`,
      });
    case 'payment_mode':
      return pick(lang, {
        en: `A payment link has been generated: ${detail}. Your payment is pending until you complete checkout on the link.`,
        hi: `पेमेंट लिंक तैयार हो गया है: ${detail}। लिंक पर भुगतान पूरा होने तक भुगतान लंबित रहेगा।`,
        hinglish: `Payment link generate ho gaya hai: ${detail}. Link par checkout complete hone tak payment pending rahega.`,
        ta: `கட்டண இணைப்பு உருவாக்கப்பட்டுள்ளது: ${detail}. அந்த இணைப்பில் செலுத்தும் வரை கட்டணம் நிலுவையில் இருக்கும்.`,
      });
    case 'rto':
      return pick(lang, {
        en: 'Confirmed! Your shipment has been marked for return to origin (RTO).',
        hi: 'पुष्टि हो गई! आपका शिपमेंट रिटर्न (RTO) के लिए दर्ज कर दिया गया है।',
        hinglish: 'Confirmed! Aapka shipment return (RTO) ke liye mark ho gaya hai.',
        ta: 'உறுதி செய்யப்பட்டது! உங்கள் ஆர்டர் திரும்ப அனுப்புவதற்கு (RTO) குறிக்கப்பட்டுள்ளது.',
      });
  }
}

export function buildReminderMessage(lang: SupportedLanguage, brand: string): string {
  return pick(lang, {
    en: `Friendly reminder regarding your ${brand} COD delivery. Please reply with your preferred option (new day/slot, address update, online payment, or return). Reply STOP to opt out.`,
    hi: `आपके ${brand} COD ऑर्डर के लिए एक अनुस्मारक। कृपया अपना विकल्प बताएं (नया समय, पता अपडेट, ऑनलाइन भुगतान या रिटर्न)। बंद करने के लिए STOP लिखें।`,
    hinglish: `Aapke ${brand} COD order ke liye gentle reminder. Please apna option batayein (new day/slot, address update, prepaid ya return). STOP likhein to opt out.`,
    ta: `உங்கள் ${brand} COD டெலிவரி குறித்த நினைவூட்டல். உங்கள் விருப்பத்தை (புதிய நாள்/நேரம், முகவரி, ஆன்லைன் கட்டணம் அல்லது திருப்பி அனுப்புதல்) அனுப்பவும். நிறுத்த STOP என அனுப்பவும்.`,
  });
}
