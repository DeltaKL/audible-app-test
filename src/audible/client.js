// Sends one command at a time over a link and waits for its last answer.
//
// A link is anything with: send(bytes) -> promise, onMessage, onClose, close().
// The made-up audible has one, and so has bluetooth.js.

import { OP, STATUS, command, commandData, readAnswer, readHello, readNotice } from './messages.js';

const REASONS = {
  [STATUS.unknownCommand]: 'The audible does not know this command.',
  [STATUS.wrongValue]: 'The audible refused the message: wrong length or value.',
  [STATUS.notNow]: 'The audible cannot do this now.',
  [STATUS.notFound]: 'The audible does not have this.',
  [STATUS.linkTooSmall]: 'The Bluetooth packets are too small.',
  [STATUS.internalError]: 'The audible had an internal error. Nothing changed.',
};

/** The audible answered, with an error. */
export class RefusedError extends Error {
  constructor(status) {
    super(REASONS[status] ?? `The audible answered with unknown status ${status}.`);
    this.status = status;
  }
}

/** The connection is gone, or the audible stopped answering. */
export class LinkError extends Error {}

export class Client {
  #link;
  #seq = 0;
  #waiting = null;
  #queue = Promise.resolve();
  #closed = false;

  /** answerMs: the 5 seconds of docs/bluetooth.md, counted from the last answer. */
  constructor(link, { answerMs = 5000, onNotice = () => {}, onClose = () => {} } = {}) {
    this.#link = link;
    this.answerMs = answerMs;
    link.onMessage = (bytes) => {
      const a = readAnswer(bytes);
      if (a.seq === 0) {
        if (a.op === OP.notice) onNotice(readNotice(a.data));
        return;
      }
      // A late answer to an earlier command has another seq and is ignored.
      if (this.#waiting && a.seq === this.#waiting.seq && a.op === this.#waiting.op) this.#waiting.take(a);
    };
    link.onClose = () => {
      this.#closed = true;
      this.#waiting?.fail(new LinkError('The connection was lost.'));
      onClose();
    };
  }

  close() {
    this.#link.close();
    this.#closed = true;
    this.#waiting?.fail(new LinkError('The connection was ended.'));
  }

  /**
   * Sends a command. onPiece gets the data of every "more follows" answer and
   * may return a longer time in ms to wait for the next one. Resolves with the
   * data of the last answer.
   */
  ask(op, data, onPiece = () => {}) {
    const run = this.#queue.then(() => this.#askNow(op, data, onPiece));
    this.#queue = run.catch(() => {});
    return run;
  }

  #askNow(op, data, onPiece) {
    if (this.#closed) return Promise.reject(new LinkError('There is no connection.'));
    this.#seq = (this.#seq % 255) + 1; // 1 to 255, because 0 is for the audible's own messages
    const seq = this.#seq;

    return new Promise((resolve, reject) => {
      let timer;
      const stop = (done, value) => {
        clearTimeout(timer);
        this.#waiting = null;
        done(value);
      };
      const wait = (ms) => {
        clearTimeout(timer);
        timer = setTimeout(() => stop(reject, new LinkError('The audible does not answer.')), ms);
      };
      this.#waiting = {
        seq,
        op,
        fail: (e) => stop(reject, e),
        take: ({ status, data: piece }) => {
          if (status === STATUS.done) return stop(resolve, piece);
          if (status !== STATUS.more) return stop(reject, new RefusedError(status));
          try {
            const ms = onPiece(piece) ?? this.answerMs;
            if (this.#waiting?.seq === seq) wait(ms); // not if onPiece closed the connection
          } catch (e) {
            stop(reject, e);
          }
        },
      };
      wait(this.answerMs);
      this.#link.send(command(op, seq, data)).catch((e) => this.#waiting?.seq === seq && stop(reject, new LinkError(e.message)));
    });
  }

  async hello() {
    return readHello(await this.ask(OP.hello, commandData.hello()));
  }

  setTime(date = new Date()) {
    // JavaScript counts the offset the other way round.
    return this.ask(OP.setTime, commandData.setTime(Math.floor(date.getTime() / 1000), -date.getTimezoneOffset()));
  }

  /**
   * Asks for up to `most` summaries from jump id `firstId`. onRecord gets the
   * bytes of each one as it arrives, so that they count even if the connection
   * breaks before the last.
   */
  async summaries(firstId, most, onRecord) {
    await this.ask(OP.getSummaries, commandData.getSummaries(firstId, most), (piece) => void onRecord(piece));
  }

  /**
   * Curve bytes from byte `start`. onBytes gets every piece as it arrives, so
   * that nothing is lost if the connection breaks. Resolves with the total
   * length and the CRC-32 of the whole curve.
   */
  async curve(id, start, onBytes) {
    let at = start;
    const end = await this.ask(OP.getCurve, commandData.getCurve(id, start), (piece) => {
      const position = new DataView(piece.buffer, piece.byteOffset).getUint32(0, true);
      if (position !== at) throw new Error('A piece of the curve is missing');
      const bytes = piece.slice(4);
      at += bytes.length;
      onBytes(bytes);
    });
    if (end.length !== 8) throw new Error('The end of the curve has a wrong length');
    const v = new DataView(end.buffer, end.byteOffset);
    return { length: v.getUint32(0, true), crc: v.getUint32(4, true) };
  }

  settingsPart(part) {
    return this.ask(OP.getSettings, commandData.getSettings(part));
  }
}

