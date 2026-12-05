declare module "ws" {
  import type http from "http";
  import type { EventEmitter } from "events";

  export class WebSocket extends EventEmitter {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly readyState: number;
    send(data: string | Buffer): void;
    close(): void;
  }

  export class WebSocketServer extends EventEmitter {
    constructor(options: { server?: http.Server; port?: number });
    on(event: "connection", listener: (ws: WebSocket, req: http.IncomingMessage) => void): this;
    close(cb?: () => void): void;
  }
}

declare module "qrcode" {
  export function toDataURL(
    text: string,
    options?: {
      margin?: number;
      width?: number;
      color?: { dark?: string; light?: string };
    }
  ): Promise<string>;
}
