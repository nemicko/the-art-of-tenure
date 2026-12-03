// The connection of the browser to the game server for online rounds (shared/protocol.js).

import { stateDecoder } from '/shared/protocol.js';

export class Net {
  constructor() {
    this.ws = null;
    this.handlers = new Map(); // message type -> [fn]
  }

  /** Opens the connection and logs in with the Alias and its key. Rejects with a message when that fails. */
  connect({ alias, key }) {
    return new Promise((resolve, reject) => {
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${protocol}://${location.host}/ws`);
      this.ws = ws;
      let welcomed = false;
      const decode = stateDecoder(); // a new connection starts with the full state
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', alias, key }));
      ws.onmessage = (event) => {
        let msg = JSON.parse(event.data);
        if (msg.t === 'state') msg = decode(msg);
        if (!welcomed) {
          if (msg.t === 'welcome') {
            welcomed = true;
            resolve(msg);
          } else if (msg.t === 'error') reject(new Error(msg.message));
          return;
        }
        for (const fn of this.handlers.get(msg.t) ?? []) fn(msg);
        for (const fn of this.handlers.get('*') ?? []) fn(msg);
      };
      ws.onerror = () => reject(new Error('No connection to the game server.'));
      ws.onclose = () => {
        for (const fn of this.handlers.get('closed') ?? []) fn();
        if (!welcomed) reject(new Error('The connection was closed.'));
      };
    });
  }

  on(type, fn) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }

  send(message) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  get open() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  close() {
    this.ws?.close();
    this.ws = null;
    this.handlers.clear();
  }
}
