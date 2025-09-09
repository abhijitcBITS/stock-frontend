import { Injectable, inject } from '@angular/core';
import { Subject } from 'rxjs';

export interface Tick {
  symbol: string;
  price: number;
  ohlc?: { open?: number; high?: number; low?: number; close?: number };
}

@Injectable({ providedIn: 'root' })
export class WsService {
  private ws?: WebSocket;
  private subject = new Subject<Tick>();
  public readonly ticks$ = this.subject.asObservable();

  connect(url: string) {
    this.disconnect();
    this.ws = new WebSocket(url);
    this.ws.onopen = () => console.log('WS open', url);
    this.ws.onclose = () => console.log('WS closed');
    this.ws.onerror = (e) => console.warn('WS error', e);
    this.ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const t: Tick = {
          symbol: String(data.symbol || '').toUpperCase(),
          price: Number(data.price),
          ohlc: data.ohlc || undefined,
        };
        this.subject.next(t);
      } catch (e) {
        console.warn('Bad WS payload', e);
      }
    };
  }

  disconnect() {
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = undefined;
    }
  }
}
