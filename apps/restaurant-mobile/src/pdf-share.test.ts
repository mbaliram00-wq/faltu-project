import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-print', () => ({
  printAsync: vi.fn(),
  printToFileAsync: vi.fn(),
}));

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
}));

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { sharePdf, shareTicket } from './ticket.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sharePdf', () => {
  it('creates and shares a PDF when the native share sheet is available', async () => {
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockResolvedValue({ uri: 'file:///statement.pdf' } as never);
    vi.mocked(Sharing.shareAsync).mockResolvedValue(undefined);

    await expect(sharePdf('<html>statement</html>', 'Partner statement')).resolves.toBe(true);

    expect(Print.printToFileAsync).toHaveBeenCalledWith({ html: '<html>statement</html>' });
    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///statement.pdf', {
      mimeType: 'application/pdf',
      dialogTitle: 'Partner statement',
    });
  });

  it('does not generate a PDF when sharing is unavailable', async () => {
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(false);

    await expect(sharePdf('<html></html>', 'Statement')).resolves.toBe(false);

    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('returns false when PDF generation fails', async () => {
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockRejectedValue(new Error('print service unavailable'));

    await expect(sharePdf('<html></html>', 'Statement')).resolves.toBe(false);
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('returns false when the native share sheet fails', async () => {
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockResolvedValue({ uri: 'file:///statement.pdf' } as never);
    vi.mocked(Sharing.shareAsync).mockRejectedValue(new Error('share failed'));

    await expect(sharePdf('<html></html>', 'Statement')).resolves.toBe(false);
  });

  it('preserves the kitchen ticket share title through the shared PDF helper', async () => {
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockResolvedValue({ uri: 'file:///ticket.pdf' } as never);
    vi.mocked(Sharing.shareAsync).mockResolvedValue(undefined);

    await expect(shareTicket('<html>ticket</html>')).resolves.toBe(true);

    expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///ticket.pdf', {
      mimeType: 'application/pdf',
      dialogTitle: 'Order ticket',
    });
  });
});

describe('sharePdf account ownership', () => {
  it('does not open a share sheet after the session changes during PDF generation', async () => {
    let current = true;
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockImplementation(async () => {
      current = false;
      return { uri: 'file:///statement.pdf' } as never;
    });
    await expect(sharePdf('<html>statement</html>', 'Statement', () => current)).resolves.toBe(false);
    expect(Print.printToFileAsync).toHaveBeenCalledOnce();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
  it('does not generate a statement after the session has already changed', async () => {
    await expect(sharePdf('<html>statement</html>', 'Statement', () => false)).resolves.toBe(false);
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
});

describe('shareTicket account ownership', () => {
  it('does not share an order ticket if the caller scope changes while generating its PDF', async () => {
    let current = true;
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync).mockImplementation(async () => {
      current = false;
      return { uri: 'file:///ticket.pdf' } as never;
    });
    await expect(shareTicket('<html>ticket</html>', () => current)).resolves.toBe(false);
    expect(Print.printToFileAsync).toHaveBeenCalledOnce();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
});

/** Explicit scheduling controls: no wall-clock sleeps or real native files. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

describe('PDF share deferred native boundaries', () => {
  it('does not generate a PDF when scope retires during availability check', async () => {
    const available = deferred<boolean>();
    let current = true;
    vi.mocked(Sharing.isAvailableAsync).mockReturnValueOnce(available.promise);
    const pending = sharePdf('<html>statement</html>', 'Statement', () => current);

    expect(Sharing.isAvailableAsync).toHaveBeenCalledOnce();
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    current = false;
    available.resolve(true);

    await expect(pending).resolves.toBe(false);
    expect(Print.printToFileAsync).not.toHaveBeenCalled();
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('a retired statement cannot open its share sheet after a newer ticket completes', async () => {
    type PrintResult = Awaited<ReturnType<typeof Print.printToFileAsync>>;
    const oldPrint = deferred<PrintResult>();
    const oldStarted = deferred<void>();
    let generation = 1;
    vi.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
    vi.mocked(Print.printToFileAsync)
      .mockImplementationOnce(() => {
        oldStarted.resolve(undefined);
        return oldPrint.promise;
      })
      .mockResolvedValueOnce({ uri: 'file:///new-ticket.pdf' } as PrintResult);
    vi.mocked(Sharing.shareAsync).mockResolvedValue(undefined);

    const old = sharePdf('<html>old statement</html>', 'Statement', () => generation === 1);
    await oldStarted.promise;
    generation = 2;
    await expect(shareTicket('<html>new ticket</html>', () => generation === 2)).resolves.toBe(true);
    oldPrint.resolve({ uri: 'file:///old-statement.pdf' } as PrintResult);
    await expect(old).resolves.toBe(false);

    expect(Print.printToFileAsync).toHaveBeenCalledTimes(2);
    expect(Sharing.shareAsync).toHaveBeenCalledExactlyOnceWith('file:///new-ticket.pdf', {
      mimeType: 'application/pdf',
      dialogTitle: 'Order ticket',
    });
  });
});
