// Direct WebUSB printing helper for cab EOS1 (USB Vendor ID: 0x0985)
// Sends pure raw ASCII JScript bytes without RawBT / ESC/POS wrapper bytes.

interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternateLike {
  interfaceClass: number;
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternate: UsbAlternateLike;
  alternates?: UsbAlternateLike[];
}

interface UsbConfigurationLike {
  configurationValue: number;
  interfaces: UsbInterfaceLike[];
}

interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  vendorId: number;
  productId: number;
  opened: boolean;
  configuration: UsbConfigurationLike | null;
  configurations: UsbConfigurationLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  transferOut(
    endpointNumber: number,
    data: BufferSource
  ): Promise<{ status: string; bytesWritten: number }>;
}

interface NavigatorUsbLike {
  requestDevice(options: {
    filters: Array<{ vendorId?: number; classCode?: number }>;
  }): Promise<UsbDeviceLike>;
  getDevices?: () => Promise<UsbDeviceLike[]>;
}

export type UsbAvailability =
  | 'supported'
  | 'blocked_by_policy'
  | 'unsupported';

const CAB_VENDOR_ID = 0x0985;
const USB_PRINTER_CLASS = 7;

let cachedUsbDevice: UsbDeviceLike | null = null;
let cachedEndpointNumber: number | null = null;
let cachedInterfaceNumber: number | null = null;

function getNavigatorUsb(): NavigatorUsbLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { usb?: NavigatorUsbLike };
  return nav.usb ?? null;
}

export function getWebUsbAvailability(): UsbAvailability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unsupported';
  }
  const usb = getNavigatorUsb();
  if (!usb) return 'unsupported';

  try {
    const doc = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
      featurePolicy?: { allowsFeature?: (name: string) => boolean };
    };
    const policy = doc.permissionsPolicy || doc.featurePolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      if (!policy.allowsFeature('usb')) {
        return 'blocked_by_policy';
      }
    }
  } catch {
    // ignore policy check errors
  }

  return 'supported';
}

export function isUsbPolicyBlockedError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('permissions policy') ||
    msg.includes('feature policy') ||
    (msg.includes('usb') && msg.includes('disallowed'))
  );
}

export function getConnectedUsbPrinterName(): string | null {
  if (!cachedUsbDevice || !cachedUsbDevice.opened) return null;
  return (
    cachedUsbDevice.productName ||
    cachedUsbDevice.manufacturerName ||
    `USB ${cachedUsbDevice.vendorId.toString(16).toUpperCase()}:${cachedUsbDevice.productId.toString(16).toUpperCase()}`
  );
}

export async function disconnectUsbPrinter(): Promise<void> {
  const dev = cachedUsbDevice;
  const iface = cachedInterfaceNumber;
  cachedUsbDevice = null;
  cachedEndpointNumber = null;
  cachedInterfaceNumber = null;
  if (!dev) return;
  try {
    if (dev.opened && iface !== null) {
      await dev.releaseInterface(iface);
    }
    if (dev.opened) {
      await dev.close();
    }
  } catch {
    // ignore cleanup errors
  }
}

function findBulkOutTarget(
  device: UsbDeviceLike
): { interfaceNumber: number; endpointNumber: number } | null {
  const config = device.configuration || device.configurations[0];
  if (!config) return null;

  // Prefer USB Printer Class (7) bulk OUT endpoint first
  const sorted = [...config.interfaces].sort((a, b) => {
    const aIsPrinter = a.alternate.interfaceClass === USB_PRINTER_CLASS ? 0 : 1;
    const bIsPrinter = b.alternate.interfaceClass === USB_PRINTER_CLASS ? 0 : 1;
    return aIsPrinter - bIsPrinter;
  });

  for (const iface of sorted) {
    const bulkOut = iface.alternate.endpoints.find(
      (ep) => ep.direction === 'out' && ep.type === 'bulk'
    );
    if (bulkOut) {
      return {
        interfaceNumber: iface.interfaceNumber,
        endpointNumber: bulkOut.endpointNumber,
      };
    }
  }
  return null;
}

async function ensureUsbConnection(forceNewDevice: boolean): Promise<{
  device: UsbDeviceLike;
  interfaceNumber: number;
  endpointNumber: number;
}> {
  const usb = getNavigatorUsb();
  if (!usb) {
    throw new Error('WebUSB non supportato da questo browser.');
  }

  if (
    !forceNewDevice &&
    cachedUsbDevice &&
    cachedUsbDevice.opened &&
    cachedInterfaceNumber !== null &&
    cachedEndpointNumber !== null
  ) {
    return {
      device: cachedUsbDevice,
      interfaceNumber: cachedInterfaceNumber,
      endpointNumber: cachedEndpointNumber,
    };
  }

  if (forceNewDevice && cachedUsbDevice) {
    await disconnectUsbPrinter();
  }

  const device = await usb.requestDevice({
    filters: [
      { vendorId: CAB_VENDOR_ID },
      { classCode: USB_PRINTER_CLASS },
    ],
  });

  if (!device.opened) {
    await device.open();
  }

  if (!device.configuration && device.configurations.length > 0) {
    await device.selectConfiguration(device.configurations[0].configurationValue);
  }

  const target = findBulkOutTarget(device);
  if (!target) {
    throw new Error(
      'Nessun canale USB di stampa (bulk OUT) trovato su questo dispositivo.'
    );
  }

  try {
    await device.claimInterface(target.interfaceNumber);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('unable to claim')) {
      throw new Error(
        'Porta USB occupata da un’altra app (es. RawBT). Chiudi completamente RawBT e riprova.'
      );
    }
    throw err;
  }

  cachedUsbDevice = device;
  cachedInterfaceNumber = target.interfaceNumber;
  cachedEndpointNumber = target.endpointNumber;

  return {
    device,
    interfaceNumber: target.interfaceNumber,
    endpointNumber: target.endpointNumber,
  };
}

export async function printRawUsb(
  bytes: Uint8Array,
  options?: { forceNewDevice?: boolean }
): Promise<{ printerName: string; bytesWritten: number }> {
  const { device, endpointNumber } = await ensureUsbConnection(
    Boolean(options?.forceNewDevice)
  );

  const chunkSize = 256;
  let totalWritten = 0;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.slice(offset, offset + chunkSize);
    const res = await device.transferOut(endpointNumber, slice);
    if (res.status !== 'ok') {
      throw new Error(`Errore scrittura USB (stato: ${res.status}).`);
    }
    totalWritten += res.bytesWritten;
    if (offset + chunkSize < bytes.length) {
      await new Promise((r) => window.setTimeout(r, 15));
    }
  }

  return {
    printerName: getConnectedUsbPrinterName() || 'cab EOS1 USB',
    bytesWritten: totalWritten,
  };
}
