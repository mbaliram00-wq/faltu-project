/**
 * Print/share wrapper (P3) — expo-print opens the OS print dialog (Android
 * print service / iOS AirPrint incl. Save-as-PDF); expo-sharing is the
 * fallback when no print service exists. No direct Bluetooth/Wi-Fi printer
 * SDK in v1: device discovery stays with the OS print stack. Both paths are
 * independent of order state.
 */
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

/** OS print dialog. false = no print stack on this device (fall back to share). */
export async function printTicket(html: string): Promise<boolean> {
  try {
    await Print.printAsync({ html });
    return true;
  } catch {
    return false;
  }
}

/** Render an HTML document to PDF and open the native share sheet. */
export async function sharePdf(html: string, dialogTitle: string, isCurrent: () => boolean = () => true): Promise<boolean> {
  try {
    if (!isCurrent() || !(await Sharing.isAvailableAsync()) || !isCurrent()) return false;
    const { uri } = await Print.printToFileAsync({ html });
    if (!isCurrent()) return false;
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle });
    return true;
  } catch {
    return false;
  }
}

/** Render the kitchen ticket to PDF and open the share sheet. */
export async function shareTicket(html: string, isCurrent: () => boolean = () => true): Promise<boolean> {
  return sharePdf(html, 'Order ticket', isCurrent);
}
