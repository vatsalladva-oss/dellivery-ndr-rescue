// Emit fixed labels only, after masking and identity exclusion. Never echo matches.
const groups:Record<string,string>={
  parcel:'பார்சல் பார்சலை பார்சலுக்கு பொதியை பொட்டலத்தை பொருளை பொருள் பொருட்களை டெலிவரி',
  delivery:'கொண்டு வரும் வருகை வருகையை வரணும் வரவும் கொண்டுவர அனுப்ப அனுப்பவும் அனுப்புங்கள் அனுப்புங்க கொடுங்கள் கொடுங்க சேர்க்கவும் கிடைக்கணும் anuppunga anupanum varanum kudunga',
  time:'நேரம் நேரத்தை நேரத்தில் நேரத்துக்கு நேரத்துல நேரத்திற்கு வேளையில் தேதி தேதியை நாளை நாளுக்கு neram nerathula nerathukku naalai naalaiku',
  later:'பின்னர் பிறகு தாமதமாக தாமதமா தள்ளி கொஞ்சம் அப்புறம் appuram konjam',
  change:'மாற்ற மாற்றி மாற்றவும் மாற்றுங்கள் மாற்றுங்க மாத்துங்க மாத்தணும் மாற்றணும் வேறு வைக்க வையுங்கள் மீண்டும் மறுபடியும் maathunga maathanum mathunga marubadi vera',
  available:'இருப்பேன் இருப்போம் கிடைக்கும் முடியும் iruppen',
  unavailable:'இல்லை இருக்கமாட்டேன் முடியாது இயலாது முடியல mudiyala illai illa',
  home:'வீடு வீட்டுக்கு வீட்டிற்கு வீட்டில் வீட்டுல வீட்டை வீட்டுக்குப் veedu veetukku veetla',
  instead:'பதிலாக பதில் பதிலா badhila',
  work:'வேலை வேலைக்கு பணிபுரியும் பணியிடம் பணியிடத்திற்கு பணியிடத்துக்கு பணியிடத்தில் அலுவலகம் அலுவலகத்துக்கு அலுவலகத்திற்கு அலுவலகத்தில் ஆபீஸ் ஆபீசுக்கு officeku officekku velaikku',
  destination:'இடம் இடத்துக்கு இடத்திற்கு இடத்தில் இடத்தை முகவரி முகவரியை முகவரிக்கு mugavari idathukku',
  money:'பணம் பணத்தை காசு காசை தொகையை panam kaasu',
  payment:'செலுத்த செலுத்தணும் கட்டணும் கட்ட முன்பே முன்கூட்டியே முன்பணம் kattanum seluthanum munnaadi',
  return:'திரும்ப திருப்பி திருப்பித் திருப்புங்கள் திருப்புங்க திருப்பவும் thiruppi thirumba',
  cancel:'ரத்து ரத்துசெய்ய கேன்சல்',
  not:'வேண்டாம் வேண்டாங்க வேணாம் செய்யாதீர்கள் செய்யாதீங்க பண்ணாதீங்க அனுப்பாதீங்க அல்ல vendaam vendam venam pannatheenga',
  undecided:'முடிவு முடிவெடுக்கவில்லை தெரியவில்லை தெரியல புரியல எடுக்கவில்லை குழப்பமாக குழப்பம் இன்னும் puriyala theriyala',
  question:'என்ன எப்படி எப்போது எப்போ முடியுமா முடியுங்களா செய்யலாம் செய்வது eppo mudiyuma',
  request:'விரும்புகிறேன் வேண்டும் வேணும் தயவு செய்து தயவுசெய்து செய்யவும் செய்யுங்கள் பண்ணுங்க வேண்டும் venum pannunga seyyavum',
  context:'நான் எனக்கு என் இந்த அதை சற்று விஷயத்தில் என்று செய்யும் செய்து enakku ennaku'
}
const labels=new Map<string,string>()
for(const [label,terms] of Object.entries(groups)){
  for(const term of terms.split(' '))labels.set(term,'[ta:'+label+']')
}
export function tamilContext(word:string){return labels.get(word)}
