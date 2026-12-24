/** Ingredient names for menu text. Used instead of a model, which mixed up vegetables in Hindi and Telugu (ADR-101). */
export const GLOSSARY: Record<string, { hi: string; te: string }> = {
  paneer: { hi: 'पनीर', te: 'పనీర్' }, chicken: { hi: 'चिकन', te: 'చికెన్' }, mutton: { hi: 'मटन', te: 'మటన్' }, fish: { hi: 'मछली', te: 'చేప' }, prawns: { hi: 'झींगा', te: 'రొయ్యలు' }, eggs: { hi: 'अंडा', te: 'గుడ్డు' }, egg: { hi: 'अंडा', te: 'గుడ్డు' },
  'basmati rice': { hi: 'बासमती चावल', te: 'బాస్మతి బియ్యం' }, rice: { hi: 'चावल', te: 'బియ్యం' }, 'wheat flour': { hi: 'गेहूँ का आटा', te: 'గోధుమ పిండి' }, 'refined flour': { hi: 'मैदा', te: 'మైదా' }, 'dosa batter': { hi: 'डोसा बैटर', te: 'దోశ పిండి' }, semolina: { hi: 'सूजी', te: 'రవ్వ' },
  'toor dal': { hi: 'अरहर दाल', te: 'కందిపప్పు' }, 'black urad dal': { hi: 'काली उड़द दाल', te: 'మినపప్పు' }, chickpeas: { hi: 'छोले', te: 'శనగలు' }, tomatoes: { hi: 'टमाटर', te: 'టమాటా' }, tomato: { hi: 'टमाटर', te: 'టమాటా' }, onions: { hi: 'प्याज़', te: 'ఉల్లిపాయలు' }, onion: { hi: 'प्याज़', te: 'ఉల్లిపాయ' }, potatoes: { hi: 'आलू', te: 'బంగాళదుంపలు' }, potato: { hi: 'आलू', te: 'బంగాళదుంప' },
  'mixed vegetables': { hi: 'मिली-जुली सब्ज़ियाँ', te: 'కూరగాయలు' }, brinjal: { hi: 'बैंगन', te: 'వంకాయ' }, okra: { hi: 'भिंडी', te: 'బెండకాయ' }, spinach: { hi: 'पालक', te: 'పాలకూర' }, peas: { hi: 'मटर', te: 'బఠానీలు' }, cauliflower: { hi: 'फूलगोभी', te: 'కాలీఫ్లవర్' }, mushroom: { hi: 'मशरूम', te: 'పుట్టగొడుగులు' },
  peanuts: { hi: 'मूंगफली', te: 'వేరుశెనగ' }, cashew: { hi: 'काजू', te: 'జీడిపప్పు' }, coconut: { hi: 'नारियल', te: 'కొబ్బరి' }, tamarind: { hi: 'इमली', te: 'చింతపండు' }, garlic: { hi: 'लहसुन', te: 'వెల్లుల్లి' }, ginger: { hi: 'अदरक', te: 'అల్లం' }, mint: { hi: 'पुदीना', te: 'పుదీనా' }, lemon: { hi: 'नींबू', te: 'నిమ్మ' },
  'fresh cream': { hi: 'ताज़ी क्रीम', te: 'తాజా క్రీమ్' }, butter: { hi: 'मक्खन', te: 'వెన్న' }, ghee: { hi: 'घी', te: 'నెయ్యి' }, curd: { hi: 'दही', te: 'పెరుగు' }, milk: { hi: 'दूध', te: 'పాలు' }, cheese: { hi: 'चीज़', te: 'చీజ్' }, 'garam masala': { hi: 'गरम मसाला', te: 'గరం మసాలా' }, 'coffee powder': { hi: 'कॉफी', te: 'కాఫీ' }, sugar: { hi: 'चीनी', te: 'చక్కెర' }, saffron: { hi: 'केसर', te: 'కుంకుమపువ్వు' },
};
/** Names every ingredient, or nothing: a partly translated list would read as the full one. */
export function nameAll(ingredients: string[], lang: 'hi' | 'te'): string | null {
  const w = ingredients.map((i) => GLOSSARY[i.trim().toLowerCase()]?.[lang]);
  if (!w.length || w.some((x) => !x)) return null;
  return w.length === 1 ? w[0] : lang === 'hi' ? `${w.slice(0, -1).join(', ')} और ${w.at(-1)}` : `${w.slice(0, -1).join(', ')} మరియు ${w.at(-1)}`;
}
