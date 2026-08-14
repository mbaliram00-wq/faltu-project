/**
 * S2.10 — Voice-first navigation: TTS turn phrases from nav instructions.
 * Pure text; the consumer plays via native TTS.
 */

export interface NavInstruction {
  turn: 'left' | 'right' | 'straight';
  distanceText: string;
}

export function turnInstruction(raw: string): NavInstruction {
  const lower = raw.toLowerCase();
  const turn = lower.includes('left') ? 'left' : lower.includes('right') ? 'right' : 'straight';
  const distanceMatch = raw.match(/(\d+(?:\.\d+)?)\s*(meters|m|km|kilometers)/i);
  const distanceText = distanceMatch ? `${distanceMatch[1]} ${distanceMatch[2]!.toLowerCase()}` : 'ahead';
  return { turn, distanceText };
}

export function ttsTurnPhrase(raw: string): string {
  const { turn, distanceText } = turnInstruction(raw);
  const action = turn === 'straight' ? 'continue straight' : `turn ${turn}`;
  return distanceText === 'ahead' ? `Ahead, ${action}.` : `In ${distanceText}, ${action}.`;
}
