/** Platform maps URL. No map SDK — OS app opens the pin. */
export function riderMapsUrl(lat: number, lng: number, platform: string): string {
  const coords = `${lat},${lng}`;
  if (platform === 'ios') return `maps://?daddr=${coords}`;
  if (platform === 'android') return `geo:${coords}?q=${coords}`;
  return `https://www.google.com/maps/search/?api=1&query=${coords}`;
}
