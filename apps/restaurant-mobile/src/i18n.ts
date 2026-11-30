/**
 * Critical-path partner copy in English and Hindi. Flat keys, explicit
 * fallback to English, no runtime translation service. Bhojpuri/Maithili can
 * be added by extending Lang + one dictionary; untranslated surfaces stay
 * English until they get keys.
 */
import { statusLabel } from '@faltu/utils/ops';
import { bucketOf } from './labels';
import type { OrderLane } from './order-ops';

export type Lang = 'en' | 'hi';

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
];

const EN = {
  'tabs.orders': 'Orders',
  'tabs.business': 'Business',
  'tabs.menu': 'Menu',
  'tabs.ratings': 'Ratings',
  'tabs.more': 'More',

  'filter.all': 'All',
  'filter.action': 'Needs action',
  'filter.new': 'New',
  'filter.accepted': 'Accepted',
  'filter.preparing': 'Preparing',
  'filter.ready': 'Ready',
  'filter.picked': 'Picked up',
  'filter.cancelled': 'Cancelled',
  'filter.done': 'Done',
  'filter.delayed': 'Delayed',

  'cta.accept': 'Accept',
  'cta.startPreparing': 'Start preparing',
  'cta.markReady': 'Mark ready',
  'cta.decline': 'Decline',

  'status.new': 'New',
  'status.accepted': 'Accepted',
  'status.preparing': 'Preparing',
  'status.ready': 'Ready',
  'status.picked': 'Picked up',
  'status.completed': 'Completed',
  'status.cancelled': 'Cancelled',

  'card.prepaid': 'Prepaid',
  'card.cod': 'Cash on delivery',
  'card.codPartial': 'Cash partially collected',
  'card.codReconcile': 'COD needs reconciliation',
  'card.codFailed': 'COD collection failed',
  'card.codOutstanding': 'Outstanding {amount}',
  'card.cashCollected': 'Cash collected',
  'card.payment': 'Payment',
  'card.prepIn': 'Prep in {n}m',
  'card.prepLate': 'Prep late {n}m',
  'card.rider': 'Rider',
  'card.riderWaiting': 'Waiting for rider',
  'card.riderAssigned': 'Rider assigned',
  'card.riderPicked': 'Rider picked up',
  'card.onTheWay': 'On the way',
  'card.noRider': 'No rider assigned yet',
  'card.riderUnavailable': 'Rider info unavailable',
  'card.note': 'Note',
  'card.largeOrder': 'Large order',
  'card.items': 'items',
  'card.item': 'item',
  'card.modifiers': 'Modifiers',
  'card.timeline': 'Timeline',
  'card.noEvents': 'No events',
  'card.timelineFailed': 'Order history could not be loaded. Retry to confirm the timeline.',
  'card.print': 'Print / share ticket',
  'card.created': 'Created {time}',
  'card.tapToLoad': 'Tap to load',

  'bill.items': 'Items',
  'bill.delivery': 'Delivery fee',
  'bill.surge': 'Surge',
  'bill.tip': 'Tip',
  'bill.discount': 'Discount',
  'bill.total': 'Order Total',

  'time.now': 'just now',
  'time.minutes': '{n}m ago',
  'time.hours': '{n}h ago',
  'time.days': '{n}d ago',

  'cta.late': '{n}d late',

  'home.priority': 'Priority',
  'home.live': 'Live',
  'home.noLive': 'No live orders',
  'home.noLiveSub': 'New paid orders land here',

  'kpi.new': 'New',
  'kpi.preparing': 'Preparing',
  'kpi.ready': 'Ready',
  'kpi.delayed': 'Delayed',
  'kpi.86d': "86'd items",
  'kpi.todayOrders': 'Today orders',
  'kpi.todaySales': 'Today sales (completed): {amount}',
  'kpi.orders': 'orders',
  'kpi.order': 'order',
  'kpi.ordersCancelled': 'orders cancelled',
  'kpi.orderCancelled': 'order cancelled',

  'biz.sales': 'Sales',
  'biz.feedback': 'Feedback',
  'biz.customers': 'Customers',

  'range.today': 'Today',
  'range.7days': '7 days',
  'range.30days': '30 days',

  'action.pause': 'Pause',
  'action.resume': 'Resume',
  'action.activate': 'Activate',
  'hub.title.today': "Owner's Hub · today",
  'hub.reportUnavailable': 'Report unavailable. Retry to confirm this period.',
  'hub.title.last': "Owner's Hub · last {n} days",

  'tile.ratings': 'Customer\nRatings',
  'tile.growth': 'Business\nInsights',
  'tile.ads': 'Ads',
  'tile.payouts': 'Payouts &\nFinance',
  'tile.help': 'Help\nCentre',
  'tile.past': 'Past Orders',

  'hub.overview': 'Overview',
  'hub.sales': 'Sales',
  'hub.funnel': 'Funnel',
  'hub.dishes': 'Dishes',

  'orders.search': 'Search id or item…',
  'orders.noMatch': 'No orders match',
  'orders.noMatchSub': 'Try another filter',
  'orders.noOrders': "No orders yet",
  'orders.noOrdersSub': "New orders will appear here after they arrive.",
  'orders.clearFilters': "Clear search and filters",
  'orders.syncUnknown': "Order list could not be confirmed",
  'orders.syncUnknownSub': "Retry synchronization before treating the board as empty.",
  'orders.actionUnconfirmed': 'Order update not confirmed. Refresh and check the order before trying again.',
  'orders.searchLabel': "Search orders",
  'orders.reviewHint': "Clears search and shows orders needing action",
  'card.prepTime': "Preparation time (minutes)",
  'card.prepPreset': "{n} minute preparation time",
  'card.prepOptional': "1–180 (optional)",
  'card.prepClose': "Close preparation time prompt",
  'card.readyPickup': "Ready for pickup",
  'card.noCutlery': "Do not send cutlery",
  'card.cooking': "Cooking instructions",
  'menu.searchLabel': "Search menu items",
  'menu.noMatch': "No dishes match",
  'menu.noMatchSub': "Clear search and category filters to see your menu.",
  'menu.empty': "No dishes yet",
  'menu.emptySub': "Add the first dish to start your menu.",
  'menu.outletMissing': "No outlet selected",
  'menu.outletMissingSub': "Select an outlet in More.",
  'menu.syncUnknown': "Menu could not be confirmed",
  'menu.syncUnknownSub': "Retry synchronization before treating the menu as empty.",
  'menu.updateUnconfirmed': 'Menu update not confirmed. Refresh and check the items before trying again.',
  'menu.addonsEmpty': "No add-ons yet",
  'menu.dishAddonsFailed': 'Add-ons could not be loaded. Retry to confirm this dish’s add-ons.',
  'menu.addonsEmptySub': "Add-ons are set per dish in the editor.",
  'orders.review': '{n} new — review',

  'offline.title': 'Sync issue — showing last data',
  'offline.stale': 'Could not refresh. Data may be stale.',
  'offline.retry': 'Retry',
  'offline.updated': 'Updated {time}',

  'notif.title': 'Notifications',
  'notif.markAll': 'Mark all read',
  'notif.empty': 'No notifications',
  'notif.unread': '{n} unread',
  'notif.failed': 'Notifications unavailable',

  'mac.title': 'Buyer wants to cancel',
  'mac.body': 'Confirm only if the kitchen has not started this order.',
  'mac.confirm': 'Approve cancel',
  'mac.deny': 'Keep order',

  'support.escalate': 'Raise support case',
  'support.dispute': 'Dispute refund',
  'support.title': 'Help centre & support',
  'support.subtitle': 'Choose the closest topic so our team can understand your request.',
  'support.search': 'Search case, subject or message…',
  'support.all': 'All',
  'support.open': 'Open',
  'support.resolved': 'Resolved',
  'support.closed': 'Closed',
  'support.empty': 'No support cases yet. Choose a topic below to open one.',
  'support.noMatches': 'No cases match this search or status filter.',
  'support.topicTitle': 'What do you need help with?',
  'support.newCase': 'Open a support case',
  'support.subject': 'Brief subject',
  'support.subjectPlaceholder': 'e.g. Order cancelled unexpectedly',
  'support.message': 'Describe what happened',
  'support.messagePlaceholder': 'Add the relevant reference and steps you already tried…',
  'support.privacy': 'Never share passwords, OTPs, UPI PINs, bank details or access tokens.',
  'support.sendUnconfirmed': 'Submission not confirmed. Refresh and check existing cases or messages before sending again.',
  'support.reviewed': 'I checked the support inbox',
  'support.awaitConfirmation': "Refresh the support inbox before submitting.",
  'support.resolveAction': "Resolve",
  'support.replyAction': "Send",
  'support.replyLabel': "Reply to case {id}",
  'support.resolveLabel': "Resolve case {id}",
  'support.replyPlaceholder': "Add a message…",
  'support.replySent': "Reply sent",
  'support.caseOpened': "Case opened",
  'support.caseResolved': "Case resolved",
  'support.replyRequired': "Reply text required",
  'support.subjectRequired': "Subject and message required",
  'support.recentMessages': "Showing the latest {shown} of {total} messages.",
  'support.recentCases': "Showing the latest 12 matching cases.",
  'support.sending': "Submitting. Please wait for confirmation.",
  'support.checking': "Support inbox not yet confirmed",
  'menu.categoryUnknown': "Category settings could not be confirmed. Refresh before editing.",
  'menu.createCategory': "+ Create category",
  'menu.categoryName': "Category name",
  'menu.categoryRequired': "Category name is required",
  'menu.categoryExists': "Category already exists",
  'menu.categoryCreated': "Category created · {name}",
  'menu.categoryTimings': "Category timings",
  'menu.categoryEmpty': "No categories yet",
  'menu.timingSaved': "Timings saved · {name}",
  'menu.timingSaveLabel': "Save timings for {name}",
  'menu.timingFrom': "{name}: show from",
  'menu.timingTo': "{name}: show until",
  'menu.restoreDish': "Back on menu",
  'menu.restoreDishLabel': "Put {name} back on the menu",
  'menu.hideDish': "Sold out (86)",
  'menu.hideDishLabel': "Mark {name} sold out",
  'menu.restoreAll': "Restore all ({n})",
  'menu.restoreAllLabel': "Put all {n} hidden dishes back on the menu",
  'menu.restoreHint': "Sold-out dishes stay hidden until you restore them. Opening the restaurant does not restore them automatically.",
  'home.intakeUnknown': "Status unconfirmed",
  'home.intakeHint': "Pauses or resumes new orders. Live orders are not cancelled.",
  'home.pauseIntake': "Pause",
  'home.resumeIntake': "Resume",
  'support.noMessages': 'No messages on this case yet.',
  'support.retry': 'Support cases could not be refreshed. Tap Retry to refresh; showing the last confirmed cases.',
  'support.loadFailed': 'Support case history is unavailable. Retry before assuming there are no cases.',
  'support.updated': 'Updated {date}',

  'menu.veg': 'Veg',
  'menu.nonveg': 'Non-veg',
  'menu.vegUnset': 'Not set',
  'menu.photoPreview': 'Photo preview',
  'menu.photoInvalid': 'Use an http(s) or /images path',
  'menu.save': 'Save',

  'handover.generate': 'Generate pickup code',
  'handover.issued': 'Pickup code issued',
  'handover.instruction': 'Read this code to the rider. It expires in 10 minutes and can be used once.',

  'more.language': 'Language',
  'more.hours': 'Store hours',
  'more.hoursReadOnly': 'Set by Faltu city operations — contact support to change.',
  'staff.rosterOnly': 'This is an operational roster entry only. It does not create login access or send an invitation. An administrator must link a staff account.',
  'staff.defaultKitchenRole': 'Partners and managers can add kitchen staff only. Other roles require an administrator.',
  'staff.accountLinked': 'Account linked',
  'staff.accountUnlinked': 'Account not linked',
  'staff.reactivationAdminOnly': 'Paused · only an administrator can reactivate',
  'staff.removeTitle': 'Remove staff record?',
  'staff.removeBody': 'This permanently removes the roster record. It does not notify the person.',
  'staff.removeConfirm': 'Remove',

  'more.gross': 'Food gross',
  'more.deductions': 'Platform fee',
  'more.net': 'Net payable',
  'more.settlementNote':
    'Food gross excludes delivery fees. The deduction is the platform fee calculated on food gross; this view does not provide separate GST, TDS, refund or adjustment lines.',
  'more.ordersIncluded': '{n} orders included',
  'more.payout': 'Payout',
  'more.payoutPending': 'Pending',
  'more.payoutProcessing': 'Processing',
  'more.payoutPaid': 'Paid',
  'more.payoutFailed': 'Failed',
  'more.payoutReversed': 'Reversed',
  'more.payoutAmount': 'Payout amount',
  'more.payoutReference': 'Payout reference',
  'more.payoutProcessed': 'Processed',
  'more.payoutRecorded': 'Recorded',
  'more.noPayout': 'No payout record yet',
  'more.payoutDetailsUnavailable': 'Payout details are not available from this server version.',
  'more.settlementsLoading': 'Loading partner statements…',
  'more.settlementsRefreshing': 'Refreshing statements…',
  'more.settlementsLoadFailed': 'Could not load statements. Check your connection and retry.',
  'more.settlementsShowingCached': 'Showing previously loaded statements. Refresh failed.',
  'more.noSettlements': 'No settlements yet — partner payouts run weekly',
  'more.settlementCalculating': 'Calculating',
  'more.settlementReady': 'Ready',
  'more.settlementPayoutCreated': 'Payout created',
  'more.settlementFailed': 'Failed',
  'more.settlementUnknown': 'Status unavailable',
  'more.payoutUnknown': 'Status unavailable',
  'more.exportPdf': 'Export PDF ({n})',
  'more.statementPdfTitle': 'Partner statement',
  'more.statementExportSuccess': 'Statement PDF ready to share',
  'more.statementExportUnavailable': 'Could not create or share the PDF on this device. Try again.',

  'common.retry': 'Retry',
  'common.close': 'Close',
  'common.loading': 'Loading…',
} as const;

export type MessageKey = keyof typeof EN;

const HI: Record<MessageKey, string> = {
  'tabs.orders': 'ऑर्डर',
  'tabs.business': 'व्यापार',
  'tabs.menu': 'मेन्यू',
  'tabs.ratings': 'रेटिंग',
  'tabs.more': 'और',

  'filter.all': 'सभी',
  'filter.action': 'कार्रवाई ज़रूरी',
  'filter.new': 'नए',
  'filter.accepted': 'स्वीकृत',
  'filter.preparing': 'तैयार हो रहा',
  'filter.ready': 'तैयार',
  'filter.picked': 'राइडर के पास',
  'filter.cancelled': 'रद्द',
  'filter.done': 'पूरे',
  'filter.delayed': 'देर से',

  'cta.accept': 'स्वीकारें',
  'cta.startPreparing': 'तैयारी शुरू करें',
  'cta.markReady': 'तैयार करें',
  'cta.decline': 'अस्वीकार',

  'status.new': 'नया',
  'status.accepted': 'स्वीकृत',
  'status.preparing': 'तैयार हो रहा',
  'status.ready': 'तैयार',
  'status.picked': 'राइडर के पास',
  'status.completed': 'पूरा',
  'status.cancelled': 'रद्द',

  'card.prepaid': 'ऑनलाइन भुगतान',
  'card.cod': 'कैश ऑन डिलीवरी',
  'card.codPartial': 'आंशिक कैश मिला',
  'card.codReconcile': 'COD समाधान ज़रूरी',
  'card.codFailed': 'COD वसूली विफल',
  'card.codOutstanding': 'बकाया {amount}',
  'card.cashCollected': 'कैश मिला',
  'card.payment': 'भुगतान',
  'card.prepIn': 'तैयारी {n} मिनट में',
  'card.prepLate': 'तैयारी {n} मिनट देर',
  'card.rider': 'राइडर',
  'card.riderWaiting': 'राइडर का इंतज़ार',
  'card.riderAssigned': 'राइडर नियुक्त',
  'card.riderPicked': 'राइडर ने उठाया',
  'card.onTheWay': 'रास्ते में',
  'card.noRider': 'अभी कोई राइडर नहीं',
  'card.riderUnavailable': 'राइडर जानकारी उपलब्ध नहीं',
  'card.note': 'नोट',
  'card.largeOrder': 'बड़ा ऑर्डर',
  'card.items': 'आइटम',
  'card.item': 'आइटम',
  'card.modifiers': 'बदलाव',
  'card.timeline': 'टाइमलाइन',
  'card.noEvents': 'कोई इवेंट नहीं',
  'card.timelineFailed': 'ऑर्डर का इतिहास लोड नहीं हो सका। टाइमलाइन की पुष्टि के लिए फिर कोशिश करें।',
  'card.print': 'टिकट प्रिंट / शेयर करें',
  'card.created': 'बनाया गया {time}',
  'card.tapToLoad': 'देखने के लिए टैप करें',

  'bill.items': 'आइटम',
  'bill.delivery': 'डिलीवरी शुल्क',
  'bill.surge': 'सर्ज शुल्क',
  'bill.tip': 'टिप',
  'bill.discount': 'छूट',
  'bill.total': 'कुल राशि',

  'time.now': 'अभी',
  'time.minutes': '{n} मिनट पहले',
  'time.hours': '{n} घंटे पहले',
  'time.days': '{n} दिन पहले',

  'cta.late': '{n} दिन देरी',

  'home.priority': 'प्राथमिकता',
  'home.live': 'लाइव',
  'home.noLive': 'कोई लाइव ऑर्डर नहीं',
  'home.noLiveSub': 'नए भुगतान किए ऑर्डर यहाँ आएँगे',

  'kpi.new': 'नए',
  'kpi.preparing': 'तैयार हो रहा',
  'kpi.ready': 'तैयार',
  'kpi.delayed': 'देर से',
  'kpi.86d': "86'd items",
  'kpi.todayOrders': 'आज के ऑर्डर',
  'kpi.todaySales': 'आज की बिक्री (पूरे): {amount}',
  'kpi.orders': 'ऑर्डर',
  'kpi.order': 'ऑर्डर',
  'kpi.ordersCancelled': 'ऑर्डर रद्द',
  'kpi.orderCancelled': 'ऑर्डर रद्द',

  'biz.sales': 'सेल्स',
  'biz.feedback': 'फीडबैक',
  'biz.customers': 'ग्राहक',

  'range.today': 'आज',
  'range.7days': '7 दिन',
  'range.30days': '30 दिन',

  'action.pause': 'पॉज़',
  'action.resume': 'रिज़्यूम',
  'action.activate': 'एक्टिवेट',
  'hub.title.today': "Owner's Hub · आज",
  'hub.reportUnavailable': 'रिपोर्ट उपलब्ध नहीं है। इस अवधि की पुष्टि के लिए फिर कोशिश करें।',
  'hub.title.last': "Owner's Hub · आखिरी {n} दिन",

  'tile.ratings': 'कस्टमर\nरेटिंग',
  'tile.growth': 'कारोबार\nकी जानकारी',
  'tile.ads': 'विज्ञापन',
  'tile.payouts': 'पेआउट और\nफाइनेंस',
  'tile.help': 'मदद\nकेंद्र',
  'tile.past': 'पिछले\nऑर्डर',

  'hub.overview': 'ओवरव्यू',
  'hub.sales': 'बिक्री',
  'hub.funnel': 'फ़नल',
  'hub.dishes': 'व्यंजन',

  'orders.search': 'आईडी या आइटम खोजें…',
  'orders.noMatch': 'कोई ऑर्डर नहीं मिला',
  'orders.noMatchSub': 'दूसरा फ़िल्टर आज़माएँ',
  'orders.noOrders': "अभी कोई ऑर्डर नहीं",
  'orders.noOrdersSub': "नए ऑर्डर आने पर यहाँ दिखेंगे।",
  'orders.clearFilters': "खोज और फ़िल्टर हटाएँ",
  'orders.syncUnknown': "ऑर्डर सूची की पुष्टि नहीं हो सकी",
  'orders.syncUnknownSub': "बोर्ड खाली मानने से पहले फिर सिंक करें।",
  'orders.actionUnconfirmed': 'ऑर्डर अपडेट की पुष्टि नहीं हुई। दोबारा कोशिश से पहले रिफ्रेश करके ऑर्डर जाँचें।',
  'orders.searchLabel': "ऑर्डर खोजें",
  'orders.reviewHint': "खोज हटाकर कार्रवाई वाले ऑर्डर दिखाता है",
  'card.prepTime': "तैयारी का समय (मिनट)",
  'card.prepPreset': "{n} मिनट तैयारी का समय",
  'card.prepOptional': "1–180 (वैकल्पिक)",
  'card.prepClose': "तैयारी समय का विकल्प बंद करें",
  'card.readyPickup': "पिकअप के लिए तैयार",
  'card.noCutlery': "कटलरी न भेजें",
  'card.cooking': "खाना बनाने के निर्देश",
  'menu.searchLabel': "मेन्यू के व्यंजन खोजें",
  'menu.noMatch': "कोई व्यंजन नहीं मिला",
  'menu.noMatchSub': "मेन्यू देखने के लिए खोज और श्रेणी फ़िल्टर हटाएँ।",
  'menu.empty': "अभी कोई व्यंजन नहीं",
  'menu.emptySub': "मेन्यू शुरू करने के लिए पहला व्यंजन जोड़ें।",
  'menu.outletMissing': "कोई आउटलेट नहीं चुना",
  'menu.outletMissingSub': "अधिक विकल्पों में आउटलेट चुनें।",
  'menu.syncUnknown': "मेन्यू की पुष्टि नहीं हो सकी",
  'menu.syncUnknownSub': "मेन्यू खाली मानने से पहले फिर सिंक करें।",
  'menu.updateUnconfirmed': 'मेन्यू अपडेट की पुष्टि नहीं हुई। फिर कोशिश करने से पहले रिफ्रेश करके आइटम जाँचें।',
  'menu.addonsEmpty': "अभी कोई ऐड-ऑन नहीं",
  'menu.dishAddonsFailed': 'ऐड-ऑन लोड नहीं हो सके। इस व्यंजन के ऐड-ऑन की पुष्टि के लिए फिर कोशिश करें।',
  'menu.addonsEmptySub': "हर व्यंजन के संपादन में ऐड-ऑन सेट करें।",
  'orders.review': '{n} नए — देखें',

  'offline.title': 'सिंक समस्या — पुराना डेटा दिख रहा है',
  'offline.stale': 'रिफ़्रेश नहीं हुआ। डेटा पुराना हो सकता है।',
  'offline.retry': 'फिर कोशिश करें',
  'offline.updated': 'अपडेट {time}',

  'notif.title': 'सूचनाएँ',
  'notif.markAll': 'सभी पढ़ी हुई करें',
  'notif.empty': 'कोई सूचना नहीं',
  'notif.unread': '{n} अपठित',
  'notif.failed': 'सूचनाएँ उपलब्ध नहीं',

  'mac.title': 'ग्राहक रद्द करना चाहता है',
  'mac.body': 'तभी पुष्टि करें जब रसोई ने शुरू न किया हो।',
  'mac.confirm': 'रद्द करें',
  'mac.deny': 'ऑर्डर रखें',

  'support.escalate': 'सहायता केस बनाएँ',
  'support.dispute': 'रिफ़ंड पर सवाल',
  'support.title': 'सहायता केंद्र',
  'support.subtitle': 'अपनी समस्या समझाने के लिए सबसे मिलता-जुलता विषय चुनें।',
  'support.search': 'केस, विषय या संदेश खोजें…',
  'support.all': 'सभी',
  'support.open': 'खुले',
  'support.resolved': 'हल किए गए',
  'support.closed': 'बंद',
  'support.empty': 'अभी कोई सहायता केस नहीं है। नया केस खोलने के लिए नीचे विषय चुनें।',
  'support.noMatches': 'इस खोज या स्थिति से कोई केस नहीं मिला।',
  'support.topicTitle': 'आपको किस विषय में मदद चाहिए?',
  'support.newCase': 'सहायता केस खोलें',
  'support.subject': 'संक्षिप्त विषय',
  'support.subjectPlaceholder': 'जैसे: ऑर्डर अपने आप रद्द हुआ',
  'support.message': 'समस्या का विवरण दें',
  'support.messagePlaceholder': 'संबंधित रेफरेंस और आपके आज़माए गए चरण लिखें…',
  'support.privacy': 'पासवर्ड, OTP, UPI PIN, बैंक विवरण या एक्सेस टोकन साझा न करें।',
  'support.sendUnconfirmed': 'भेजने की पुष्टि नहीं हुई। दोबारा भेजने से पहले रिफ्रेश करें और मौजूदा केस या संदेश जाँचें।',
  'support.reviewed': 'मैंने सहायता इनबॉक्स जाँच लिया है',
  'support.awaitConfirmation': "भेजने से पहले सहायता इनबॉक्स रिफ्रेश करें।",
  'support.resolveAction': "हल करें",
  'support.replyAction': "भेजें",
  'support.replyLabel': "केस {id} का जवाब",
  'support.resolveLabel': "केस {id} हल करें",
  'support.replyPlaceholder': "संदेश लिखें…",
  'support.replySent': "जवाब भेज दिया",
  'support.caseOpened': "सहायता केस बन गया",
  'support.caseResolved': "केस हल हो गया",
  'support.replyRequired': "जवाब लिखें",
  'support.subjectRequired': "विषय और संदेश लिखें",
  'support.recentMessages': "{total} में से पिछले {shown} संदेश दिख रहे हैं।",
  'support.recentCases': "मेल खाने वाले पिछले 12 केस दिख रहे हैं।",
  'support.sending': "भेजा जा रहा है। पुष्टि का इंतज़ार करें।",
  'support.checking': "सहायता इनबॉक्स की पुष्टि अभी नहीं हुई",
  'menu.categoryUnknown': "श्रेणी की सेटिंग की पुष्टि नहीं हुई। बदलाव से पहले रिफ्रेश करें।",
  'menu.createCategory': "+ श्रेणी बनाएँ",
  'menu.categoryName': "श्रेणी का नाम",
  'menu.categoryRequired': "श्रेणी का नाम लिखें",
  'menu.categoryExists': "यह श्रेणी पहले से है",
  'menu.categoryCreated': "श्रेणी बन गई · {name}",
  'menu.categoryTimings': "श्रेणी का समय",
  'menu.categoryEmpty': "अभी कोई श्रेणी नहीं",
  'menu.timingSaved': "समय सेव हुआ · {name}",
  'menu.timingSaveLabel': "{name} का समय सेव करें",
  'menu.timingFrom': "{name}: दिखाने का शुरुआती समय",
  'menu.timingTo': "{name}: दिखाने का अंतिम समय",
  'menu.restoreDish': "मेन्यू में वापस",
  'menu.restoreDishLabel': "{name} को मेन्यू में वापस लाएँ",
  'menu.hideDish': "उपलब्ध नहीं (86)",
  'menu.hideDishLabel': "{name} को अनुपलब्ध करें",
  'menu.restoreAll': "सभी वापस लाएँ ({n})",
  'menu.restoreAllLabel': "सभी {n} छिपे व्यंजन मेन्यू में वापस लाएँ",
  'menu.restoreHint': "अनुपलब्ध व्यंजन वापस लाने तक छिपे रहते हैं। रेस्टोरेंट खोलने पर अपने आप वापस नहीं आते।",
  'home.intakeUnknown': "स्थिति अपुष्ट",
  'home.intakeHint': "नए ऑर्डर रोकें या फिर शुरू करें। चल रहे ऑर्डर रद्द नहीं होते।",
  'home.pauseIntake': "रोकें",
  'home.resumeIntake': "फिर शुरू करें",
  'support.noMessages': 'इस केस में अभी कोई संदेश नहीं है।',
  'support.retry': 'सहायता केस रिफ्रेश नहीं हो पाए। फिर कोशिश करने के लिए Retry दबाएँ; पिछली पुष्टि की गई जानकारी दिखाई जा रही है।',
  'support.loadFailed': 'सहायता केस की जानकारी उपलब्ध नहीं है। केस न होने का निष्कर्ष निकालने से पहले फिर कोशिश करें।',
  'support.updated': 'अपडेट {date}',

  'menu.veg': 'वेज',
  'menu.nonveg': 'नॉन-वेज',
  'menu.vegUnset': 'तय नहीं',
  'menu.photoPreview': 'फ़ोटो प्रीव्यू',
  'menu.photoInvalid': 'http(s) या /images पथ दें',
  'menu.save': 'सेव',

  'handover.generate': 'पिकअप कोड बनाएँ',
  'handover.issued': 'पिकअप कोड जारी',
  'handover.instruction': 'यह कोड राइडर को बताएँ। 10 मिनट में एक्सपायर होगा और एक बार इस्तेमाल होगा।',

  'more.language': 'भाषा',
  'more.hours': 'स्टोर समय',
  'more.hoursReadOnly': 'फाल्टू सिटी ऑप्स तय करता है — बदलने के लिए सहायता से संपर्क करें।',
  'staff.rosterOnly': 'यह केवल स्टाफ रोस्टर की एंट्री है। इससे लॉगिन नहीं बनेगा और न ही निमंत्रण भेजा जाएगा। स्टाफ अकाउंट एडमिन को लिंक करना होगा।',
  'staff.defaultKitchenRole': 'पार्टनर और मैनेजर केवल किचन स्टाफ जोड़ सकते हैं। अन्य भूमिकाओं के लिए एडमिन ज़रूरी है।',
  'staff.accountLinked': 'अकाउंट लिंक है',
  'staff.accountUnlinked': 'अकाउंट लिंक नहीं है',
  'staff.reactivationAdminOnly': 'रोका गया · केवल एडमिन फिर सक्रिय कर सकता है',
  'staff.removeTitle': 'स्टाफ रिकॉर्ड हटाएँ?',
  'staff.removeBody': 'इससे रोस्टर रिकॉर्ड स्थायी रूप से हटेगा। व्यक्ति को कोई सूचना नहीं भेजी जाएगी।',
  'staff.removeConfirm': 'हटाएँ',

  'more.gross': 'खाने की सकल बिक्री',
  'more.deductions': 'प्लेटफ़ॉर्म शुल्क',
  'more.net': 'देय शुद्ध राशि',
  'more.settlementNote':
    'खाने की सकल बिक्री में डिलीवरी शुल्क शामिल नहीं है। कटौती खाने की सकल बिक्री पर गणना किया गया प्लेटफ़ॉर्म शुल्क है। इस विवरण में GST, TDS, रिफंड या अन्य समायोजन की अलग-अलग पंक्तियाँ उपलब्ध नहीं हैं।',
  'more.ordersIncluded': '{n} ऑर्डर शामिल',
  'more.payout': 'भुगतान',
  'more.payoutPending': 'लंबित',
  'more.payoutProcessing': 'प्रोसेस हो रहा है',
  'more.payoutPaid': 'भुगतान हो गया',
  'more.payoutFailed': 'असफल',
  'more.payoutReversed': 'वापस किया गया',
  'more.payoutAmount': 'भुगतान राशि',
  'more.payoutReference': 'भुगतान संदर्भ',
  'more.payoutProcessed': 'प्रोसेस हुआ',
  'more.payoutRecorded': 'रिकॉर्ड हुआ',
  'more.noPayout': 'अभी भुगतान रिकॉर्ड नहीं है',
  'more.payoutDetailsUnavailable': 'इस सर्वर संस्करण में भुगतान का विवरण उपलब्ध नहीं है।',
  'more.settlementsLoading': 'पार्टनर स्टेटमेंट लोड हो रहे हैं…',
  'more.settlementsRefreshing': 'स्टेटमेंट रीफ्रेश हो रहे हैं…',
  'more.settlementsLoadFailed': 'स्टेटमेंट लोड नहीं हो सके। इंटरनेट जाँचकर फिर कोशिश करें।',
  'more.settlementsShowingCached': 'पहले लोड किए गए स्टेटमेंट दिख रहे हैं। रीफ्रेश नहीं हो सका।',
  'more.noSettlements': 'अभी कोई सेटलमेंट नहीं है — पार्टनर भुगतान साप्ताहिक होते हैं',
  'more.settlementCalculating': 'गणना हो रही है',
  'more.settlementReady': 'तैयार',
  'more.settlementPayoutCreated': 'भुगतान बनाया गया',
  'more.settlementFailed': 'असफल',
  'more.settlementUnknown': 'स्थिति उपलब्ध नहीं',
  'more.payoutUnknown': 'स्थिति उपलब्ध नहीं',
  'more.exportPdf': 'PDF साझा करें ({n})',
  'more.statementPdfTitle': 'पार्टनर स्टेटमेंट',
  'more.statementExportSuccess': 'स्टेटमेंट PDF शेयर करने के लिए तैयार है',
  'more.statementExportUnavailable': 'इस डिवाइस पर PDF नहीं बन सकी या शेयर नहीं हो सकी। फिर कोशिश करें।',

  'common.retry': 'फिर कोशिश करें',
  'common.close': 'बंद करें',
  'common.loading': 'लोड हो रहा है…',
};

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'hi';
}

export function t(
  lang: Lang,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const template = (lang === 'hi' ? HI[key] : EN[key]) ?? EN[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] === undefined ? `{${name}}` : String(vars[name]),
  );
}

/** Primary CTA text; mirrors `primaryCta` without changing its contract. */
export function ctaText(lang: Lang, status: string): string | null {
  switch (bucketOf(status)) {
    case 'NEW':
      return t(lang, 'cta.accept');
    case 'ACCEPTED':
      return t(lang, 'cta.startPreparing');
    case 'PREPARING':
      return t(lang, 'cta.markReady');
    default:
      return null;
  }
}

/**
 * Bucket-level Hindi; English keeps the exact server status wording. Unknown
 * statuses fall back to the English humanised label — `bucketOf` defaults to
 * HANDED_OFF, so a new server status must never be shown as "picked up".
 */
export function orderStatusText(lang: Lang, status: string): string {
  if (lang === 'en') return statusLabel(status);
  const s = String(status);
  switch (s) {
    case 'PAYMENT_CONFIRMED':
      return t(lang, 'status.new');
    case 'STORE_ACCEPTED':
      return t(lang, 'status.accepted');
    case 'PICKING':
    case 'PACKING':
      return t(lang, 'status.preparing');
    case 'PACKED':
      return t(lang, 'status.ready');
    case 'ASSIGNED':
      return t(lang, 'card.riderAssigned');
    case 'PICKED_UP':
      return t(lang, 'card.riderPicked');
    case 'IN_TRANSIT':
      return t(lang, 'card.onTheWay');
    case 'DELIVERED':
    case 'SETTLED':
    case 'COMPLETED':
      return t(lang, 'status.completed');
    case 'CANCELLED':
    case 'REFUNDED':
    case 'FAILED_DELIVERY':
    case 'RETURNED':
    case 'REJECTED':
      return t(lang, 'status.cancelled');
    default:
      return statusLabel(s);
  }
}

export function laneText(lang: Lang, lane: OrderLane): string {
  switch (lane) {
    case 'new':
      return t(lang, 'filter.new');
    case 'accepted':
      return t(lang, 'filter.accepted');
    case 'preparing':
      return t(lang, 'filter.preparing');
    case 'ready':
      return t(lang, 'filter.ready');
    case 'picked':
      return t(lang, 'filter.picked');
    case 'cancelled':
      return t(lang, 'filter.cancelled');
  }
}

/** Bill rows keep their English label internally; only the display is localized. */
const BILL_KEYS: Record<string, MessageKey> = {
  Items: 'bill.items',
  'Delivery fee': 'bill.delivery',
  Surge: 'bill.surge',
  Tip: 'bill.tip',
  Discount: 'bill.discount',
  'Order Total': 'bill.total',
};

export function billLabelText(lang: Lang, label: string): string {
  const key = BILL_KEYS[label];
  return key ? t(lang, key) : label;
}

/** Same buckets as `@faltu/utils/time` relativeTime, with Hindi copy. */
export function relativeTimeText(lang: Lang, iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '';
  const sec = Math.max(0, Math.floor((now - at) / 1000));
  if (sec < 45) return t(lang, 'time.now');
  const min = Math.floor(sec / 60);
  if (min < 60) return t(lang, 'time.minutes', { n: Math.max(1, min) });
  const hr = Math.floor(min / 60);
  if (hr < 24) return t(lang, 'time.hours', { n: hr });
  return t(lang, 'time.days', { n: Math.floor(hr / 24) });
}

/** `ctaTimer` emits `Nd late`; localize it before it reaches the user. */
export function ctaLateText(lang: Lang, timer: string): string {
  const m = /^(\d+)d late$/.exec(timer);
  if (!m) return timer;
  return t(lang, 'cta.late', { n: Number(m[1]) });
}

/** Localized feature-tile label; falls back to the English constant. */
export function tileLabel(lang: Lang, id: string): string {
  const key = `tile.${id}` as MessageKey;
  return t(lang, key);
}

/** Localized Owner's Hub tab label. */
export function hubTabLabel(lang: Lang, id: string): string {
  const key = `hub.${id}` as MessageKey;
  return t(lang, key);
}
