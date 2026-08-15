/**
 * A.4 — Voice commerce (Surface 1, in-app mic). On-device STT feeds the AI
 * Gateway intent classifier; this module parses the item list from the
 * transcript, maps intents to service endpoints, and builds the spoken
 * confirmation. Latency targets from ai-integration-plan.md.
 */

export interface ParsedItem {
  name: string;
  quantity: number;
  unit: 'g' | 'ml' | 'L' | 'count';
}

const UNIT_RE = /^(?:(\d+(?:\.\d+)?)\s*(kg|litres|liters|litre|ml|dozen|packs|bottles|pack|bottle|g|l)\s*)?(?:of\s+|the\s+|a\s+|an\s+|some\s+)?(.*)$/i;

/** Lead intent words are stripped so "add 500g onions" parses like "500g onions". */
const INTENT_LEAD = /^(?:add|i want|i need|get me|make it|remove|delete|take out|please|a |some )/i;

export function parseItemList(utterance: string): ParsedItem[] {
  const cleaned = utterance.replace(INTENT_LEAD, '').trim();
  const parts = cleaned
    .split(/,|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error('voice items must not be empty');
  return parts.map((p) => {
    const dozen = p.match(/^(?:half\s+a|half\s+an|a|an|one|half)?\s*(dozen)\s+(?:of\s+|the\s+)?(.*)$/i);
    if (dozen && dozen[2]?.trim()) {
      const half = /half/i.test(dozen[0] ?? '') && !/a\s+dozen|an\s+dozen|one\s+dozen/i.test(dozen[0] ?? '');
      return { name: dozen[2].trim(), quantity: half ? 6 : 12, unit: 'count' };
    }
    const m = p.match(UNIT_RE);
    const name = (m?.[3] ?? p).trim();
    if (!name) throw new Error(`no item name in "${p}"`);
    let quantity = 1;
    let unit: ParsedItem['unit'] = 'count';
    if (m?.[1]) {
      const raw = parseFloat(m[1]);
      const u = (m[2] ?? '').toLowerCase();
      if (u === 'kg') {
        quantity = raw * 1000;
        unit = 'g';
      } else if (u === 'litre' || u === 'liters' || u === 'l') {
        quantity = raw;
        unit = 'L';
      } else if (u === 'dozen') {
        quantity = raw * 12;
        unit = 'count';
      } else if (u === 'g' || u === 'ml') {
        quantity = raw;
        unit = u;
      } else {
        quantity = raw;
        unit = 'count';
      }
    }
    return { name, quantity, unit };
  });
}

export type VoiceIntent =
  | 'reorder'
  | 'add'
  | 'remove'
  | 'modify_qty'
  | 'search'
  | 'navigate'
  | 'checkout'
  | 'fallback';

/** Plan table: intent → service endpoint mapping. */
export function resolveVoiceAction(intent: VoiceIntent): {
  target: string;
  endpoint?: string;
} {
  switch (intent) {
    case 'reorder':
      return { target: 'order', endpoint: 'reorder' };
    case 'add':
      return { target: 'cart', endpoint: 'batch-add' };
    case 'remove':
      return { target: 'cart', endpoint: 'remove' };
    case 'modify_qty':
      return { target: 'cart', endpoint: 'modify-qty' };
    case 'search':
      return { target: 'search', endpoint: 'rrf' };
    case 'navigate':
      return { target: 'deep-link' };
    case 'checkout':
      return { target: 'order', endpoint: 'checkout' };
    case 'fallback':
      return { target: 'human' };
  }
}

/** Latency targets (ms) from the plan table. */
export const VOICE_LATENCY_TARGETS: Record<'reorder' | 'add' | 'remove' | 'modify_qty' | 'search' | 'navigate' | 'checkout', number> = {
  reorder: 2000,
  add: 2000,
  remove: 1000,
  modify_qty: 1000,
  search: 3000,
  navigate: 1000,
  checkout: 5000,
};

export function voiceConfirmation(intent: VoiceIntent, items: ParsedItem[]): string {
  switch (intent) {
    case 'reorder':
      return 'Reordering your last order now.';
    case 'add':
      return `Adding ${items.map((i) => `${i.quantity}${i.unit === 'count' ? '' : i.unit} ${i.name}`).join(', ')} to your cart.`;
    case 'remove':
      return items.length ? `Removing ${items[0]!.name} from your cart.` : 'What should I remove?';
    case 'checkout':
      return 'Taking you to checkout.';
    case 'navigate':
      return items.length ? `Taking you to ${items[0]!.name}.` : 'Where do you want to go?';
    default:
      return 'Sorry, I did not catch that. Let me connect you to a person.';
  }
}
