// Real Bluetooth, through Chrome's Web Bluetooth. Gives the same kind of link
// as the made-up audible, so everything after it is the same.
// The numbers are from "The service" in docs/bluetooth.md of DeltaKL/audible.

import { LinkError } from './client.js';

export const SERVICE = '3f78b39d-64f3-46f8-8298-b1907cd3ec5f';
export const COMMAND = 'ba3e7e7a-3829-4093-91df-b0a7eec9b9e5';
export const ANSWER = '23b68dcc-396d-4574-8821-69d692f710a3';

const CONNECT_MS = 30000; // after 10 minutes the audible is only heard once per second
const PAIR_MS = 150000; // the audible lets someone pair for 2 minutes

export const PAIR_HELP =
  'The phone and the audible are not paired, or the pairing did not work. Choose Pair in the menu of the audible, connect again, and type the code from its screen. ' +
  'If that does not help, forget "Audible" in the Bluetooth settings of your phone first.';

const inTime = (work, ms, message) => {
  let timer;
  const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new LinkError(message)), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

export class Radio {
  #device = null;
  #attempt = 0;

  constructor(bluetooth, { connectMs = CONNECT_MS, pairMs = PAIR_MS } = {}) {
    this.bluetooth = bluetooth;
    this.connectMs = connectMs;
    this.pairMs = pairMs;
  }

  /** The next connect() shows the list of Chrome again. */
  forget() {
    this.#device?.gatt.disconnect();
    this.#device = null;
  }

  /**
   * Connects, and pairs if needed. Call it straight from a tap: Chrome shows its
   * list only then. onStatus gets what is happening, in words.
   */
  async connect(onStatus = () => {}) {
    if (!this.bluetooth) throw new Error('This browser has no Bluetooth for web pages. Use Chrome on Android.');
    onStatus('Looking for your audible…');
    const device = this.#device ?? (await this.#choose());
    onStatus('Connecting…');
    try {
      const { gatt } = device;
      const attempt = ++this.#attempt;
      let late = false;
      const connecting = gatt.connect();
      // Chrome goes on trying after we gave up. Let go if it still works out.
      connecting.then(() => late && attempt === this.#attempt && gatt.disconnect(), () => {});
      const server = await inTime(connecting, this.connectMs, 'The audible was not found. Is it switched on and close by?').catch((e) => {
        late = true;
        throw e instanceof LinkError ? e : new LinkError('Connecting did not work. Hold the phone close to the audible and try again.');
      });
      const [command, answer] = await inTime(this.#service(server), this.connectMs, 'The audible does not answer.');
      this.#device = device;
      const link = makeLink(device, command, answer);
      onStatus('Connecting… If your phone asks for a code, type the one on the audible.');
      try {
        // The audible refuses this without pairing, and then the phone asks for the code.
        await inTime(answer.startNotifications(), this.pairMs, PAIR_HELP);
      } catch (e) {
        link.close();
        throw e instanceof LinkError ? e : new LinkError(PAIR_HELP);
      }
      return link;
    } catch (e) {
      device.gatt.disconnect(); // it has room for one phone, so never keep it busy
      throw e;
    }
  }

  async #choose() {
    try {
      return await this.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    } catch (e) {
      if (e.name === 'NotFoundError') throw new Error('No audible was chosen. Is it switched on, and is Bluetooth on?');
      throw new Error('Chrome may not use Bluetooth now. Check that Bluetooth is on, and that Chrome may find devices nearby.');
    }
  }

  async #service(server) {
    try {
      const service = await server.getPrimaryService(SERVICE);
      // One after the other: Chrome cannot do two Bluetooth things at once.
      return [await service.getCharacteristic(COMMAND), await service.getCharacteristic(ANSWER)];
    } catch {
      throw new LinkError('The connection was lost.');
    }
  }
}

function makeLink(device, command, answer) {
  let open = true;
  let last = Promise.resolve();
  const link = { onMessage: () => {}, onClose: () => {} };

  const arrived = () => {
    const { buffer, byteOffset, byteLength } = answer.value;
    link.onMessage(new Uint8Array(buffer.slice(byteOffset, byteOffset + byteLength))); // a copy: the next one overwrites it
  };
  const ended = () => {
    if (!open) return;
    open = false;
    answer.removeEventListener('characteristicvaluechanged', arrived);
    device.removeEventListener('gattserverdisconnected', ended);
    link.onClose();
  };
  answer.addEventListener('characteristicvaluechanged', arrived);
  device.addEventListener('gattserverdisconnected', ended);

  /** An answer can arrive before Chrome says that the write is done. So wait for that one first. */
  link.send = (bytes) => {
    const write = last.then(() => {
      if (!open) throw new LinkError('The connection was lost.');
      return command.writeValueWithResponse(bytes);
    });
    last = write.catch(() => {});
    return write.catch((e) => {
      throw e instanceof LinkError ? e : new LinkError(open ? 'The message did not reach the audible.' : 'The connection was lost.');
    });
  };
  link.close = () => {
    device.gatt.disconnect();
    ended(); // Chrome reports it later, or not at all
  };
  return link;
}
