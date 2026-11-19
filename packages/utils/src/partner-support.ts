export const PARTNER_SUPPORT_TOPICS = [
  {
    id: 'orders',
    label: 'Orders & delivery',
    labelHi: 'ऑर्डर और डिलीवरी',
    subjectPrefix: 'Orders & delivery',
    subjectPrefixHi: 'ऑर्डर और डिलीवरी',
    guidance: 'Include the Faltu order ID and what happened. Do not share a customer phone number.',
    guidanceHi: 'Faltu ऑर्डर ID और समस्या बताएं। ग्राहक का फोन नंबर साझा न करें।',
  },
  {
    id: 'menu',
    label: 'Menu & item visibility',
    labelHi: 'मेन्यू और आइटम की उपलब्धता',
    subjectPrefix: 'Menu & item visibility',
    subjectPrefixHi: 'मेन्यू और आइटम उपलब्धता',
    guidance: 'Include the item or category name and what is missing or incorrect.',
    guidanceHi: 'आइटम या कैटेगरी का नाम और क्या गलत है या दिखाई नहीं दे रहा, बताएं।',
  },
  {
    id: 'payout',
    label: 'Payouts & settlements',
    labelHi: 'पेआउट और सेटलमेंट',
    subjectPrefix: 'Payouts & settlements',
    subjectPrefixHi: 'पेआउट और सेटलमेंट',
    guidance: 'Include the payout week or settlement reference. Never share bank details, UPI PIN or OTP.',
    guidanceHi: 'पेआउट सप्ताह या सेटलमेंट रेफरेंस दें। बैंक विवरण, UPI PIN या OTP कभी साझा न करें।',
  },
  {
    id: 'outlet',
    label: 'Outlet & account access',
    labelHi: 'आउटलेट और अकाउंट एक्सेस',
    subjectPrefix: 'Outlet & account access',
    subjectPrefixHi: 'आउटलेट और अकाउंट एक्सेस',
    guidance: 'Include the outlet name and affected staff role. Never share passwords or OTPs.',
    guidanceHi: 'आउटलेट का नाम और प्रभावित स्टाफ की भूमिका बताएं। पासवर्ड या OTP साझा न करें।',
  },
  {
    id: 'app',
    label: 'App or technical issue',
    labelHi: 'ऐप या तकनीकी समस्या',
    subjectPrefix: 'App or technical issue',
    subjectPrefixHi: 'ऐप या तकनीकी समस्या',
    guidance: 'Include your device model, screen and steps to reproduce. Never share tokens or passwords.',
    guidanceHi: 'डिवाइस मॉडल, स्क्रीन और समस्या दोहराने के चरण बताएं। टोकन या पासवर्ड साझा न करें।',
  },
] as const;

export type PartnerSupportTopicId = (typeof PARTNER_SUPPORT_TOPICS)[number]['id'];
export type PartnerSupportLanguage = 'en' | 'hi';

export function getPartnerSupportTopic(id: string) {
  return PARTNER_SUPPORT_TOPICS.find((topic) => topic.id === id) ?? null;
}

export function formatPartnerSupportSubject(
  topicId: string,
  subject: string,
  language: PartnerSupportLanguage = 'en',
): string {
  const topic = getPartnerSupportTopic(topicId);
  const trimmed = subject.trim();
  if (!topic || !trimmed) return '';
  const prefix = language === 'hi' ? topic.subjectPrefixHi : topic.subjectPrefix;
  return `${prefix}: ${trimmed}`.slice(0, 120);
}

export function formatPartnerSupportMessage(
  topicId: string,
  message: string,
  language: PartnerSupportLanguage = 'en',
): string {
  const topic = getPartnerSupportTopic(topicId);
  const trimmed = message.trim();
  if (!topic || !trimmed) return '';
  const label = language === 'hi' ? topic.labelHi : topic.label;
  const heading = language === 'hi' ? 'विषय' : 'Topic';
  return `${heading}: ${label}\\n\\n${trimmed}`;
}
