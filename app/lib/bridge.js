// Local link to the Chrome extension. Listens on this computer only and accepts
// connections from the Airkingdom extension alone, because passport data travels over it.
const { WebSocketServer } = require('ws');
const { EventEmitter } = require('events');

const PORT = 38917;
const EXTENSION_ORIGIN = 'chrome-extension://emhnbngofffhbafifhmckkfchijpofml';

class Bridge extends EventEmitter {
  constructor() {
    super();
    this.socket = null;
    this.extVersion = null;
    this.error = null;
  }

  start() {
    this.server = new WebSocketServer({
      host: '127.0.0.1',
      port: PORT,
      maxPayload: 4 * 1024 * 1024,
      verifyClient: ({ origin }) => origin === EXTENSION_ORIGIN,
    });
    this.server.on('error', (e) => {
      this.error = e.code === 'EADDRINUSE' ? 'Another copy of the app is already running.' : e.message;
      this.emit('change');
    });
    this.server.on('connection', (socket) => {
      if (this.socket) { try { this.socket.close(); } catch { /* gone */ } }
      this.socket = socket;
      socket.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(String(data)); } catch { return; }
        if (msg.type === 'hello') {
          this.extVersion = String(msg.version || '');
          this.emit('hello', this.extVersion);
          this.emit('change');
        } else if (msg.type === 'jobUpdate') {
          this.emit('job', msg);
        }
      });
      socket.on('close', () => {
        if (this.socket === socket) { this.socket = null; this.extVersion = null; this.emit('change'); }
      });
      socket.on('error', () => {});
    });
  }

  get connected() { return !!this.socket && this.extVersion !== null; }

  send(msg) {
    if (!this.socket || this.socket.readyState !== 1) return false;
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  stop() { try { this.server.close(); } catch { /* not started */ } }
}

module.exports = { Bridge, PORT };
