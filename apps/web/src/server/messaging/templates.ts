import type { Lang } from '@/lib/i18n';

/** Default wording. Each outlet gets a copy it can edit (MSG-03). {name} style variables. */
export const TEMPLATES = {
  waiter_new_order: { en: 'Table {table}: new order ({items} items). Please go to the table and confirm.', hi: 'टेबल {table}: नया ऑर्डर ({items} आइटम)। कृपया टेबल पर जाकर कन्फर्म करें।', te: 'టేబుల్ {table}: కొత్త ఆర్డర్ ({items} ఐటమ్స్). దయచేసి టేబుల్ వద్దకు వెళ్లి కన్ఫర్మ్ చేయండి.' },
  waiter_alert: { en: '{text}', hi: '{text}', te: '{text}' },
  manager_alert: { en: '{text}', hi: '{text}', te: '{text}' },
  order_status: { en: '{restaurant}: your order for table {table} is confirmed and being prepared.', hi: '{restaurant}: टेबल {table} का आपका ऑर्डर कन्फर्म हो गया है और बन रहा है।', te: '{restaurant}: టేబుల్ {table} ఆర్డర్ కన్ఫర్మ్ అయింది, తయారవుతోంది.' },
  bill: { en: '{restaurant}: your bill {invoice} is {total}. View it here: {link}', hi: '{restaurant}: आपका बिल {invoice} {total} का है। यहाँ देखें: {link}', te: '{restaurant}: మీ బిల్లు {invoice} మొత్తం {total}. ఇక్కడ చూడండి: {link}' },
  feedback_request: { en: 'Thank you for visiting {restaurant}. How was your food? Rate the dishes you had: {link}', hi: '{restaurant} आने के लिए धन्यवाद। खाना कैसा लगा? अपनी डिश को रेटिंग दें: {link}', te: '{restaurant}కు వచ్చినందుకు ధన్యవాదాలు. భోజనం ఎలా ఉంది? మీరు తిన్న వంటకాలకు రేటింగ్ ఇవ్వండి: {link}' },
  compliance_reminder: { en: '{restaurant}: {title} {when}. Please renew it and upload the new copy.', hi: '{restaurant}: {title} {when}। कृपया नवीनीकरण करके नई कॉपी अपलोड करें।', te: '{restaurant}: {title} {when}. దయచేసి పునరుద్ధరించి కొత్త కాపీ అప్‌లోడ్ చేయండి.' },
  expiry_alert: { en: '{restaurant}: use first today: {items}', hi: '{restaurant}: आज पहले इस्तेमाल करें: {items}', te: '{restaurant}: ఈరోజు ముందుగా వాడండి: {items}' },
  payslip: { en: 'Hello {name}, your payslip for {month} is ready. Net pay {net}. {link}', hi: 'नमस्ते {name}, {month} की आपकी वेतन पर्ची तैयार है। कुल वेतन {net}. {link}', te: 'నమస్తే {name}, {month} జీతపు స్లిప్ సిద్ధంగా ఉంది. నికర జీతం {net}. {link}' },
  owner_digest: { en: '{text}', hi: '{text}', te: '{text}' },
  login_code: { en: 'Your HygieneIQ code is {code}. It works for 10 minutes.', hi: 'आपका HygieneIQ कोड {code} है। यह 10 मिनट तक चलेगा।', te: 'మీ HygieneIQ కోడ్ {code}. ఇది 10 నిమిషాలు పనిచేస్తుంది.' },
  marketing: { en: '{text}\nReply STOP to opt out.', hi: '{text}\nबंद करने के लिए STOP भेजें।', te: '{text}\nఆపడానికి STOP అని పంపండి.' },
} satisfies Record<string, Record<Lang, string>>;
export type MessageType = keyof typeof TEMPLATES;
export const fill = (s: string, v: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
