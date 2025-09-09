import { Component, OnDestroy, OnInit, ViewChild, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChartConfiguration, ChartOptions, ScriptableContext } from 'chart.js';
import { BaseChartDirective } from 'ng2-charts';
import { WsService, Tick } from '../ws.service';
import { Subscription } from 'rxjs';
import 'chartjs-adapter-date-fns';

@Component({
  selector: 'app-stocks',
  standalone: true,
  imports: [CommonModule, FormsModule, BaseChartDirective],
  templateUrl: './stocks.component.html',
  styleUrls: ['./stocks.component.css'],
})
export class StocksComponent implements OnInit, OnDestroy {
  @ViewChild(BaseChartDirective) chart?: BaseChartDirective;
  title = signal('Stocks');
  symbols: string[] = ['GOOGL', 'NVDA'];
  symbol = 'GOOGL';
  connected = false;

  latest?: Tick;
  private sub?: Subscription;
  priceTrend: 'up' | 'down' | 'flat' = 'flat';
  private prevPrice?: number;
  delta = 0;
  deltaPct = 0;

  latestBySymbol: Record<string, { price: number; prev?: number; trend: 'up' | 'down' | 'flat'; ohlc?: { open?: number; high?: number; low?: number; close?: number }; ts: number }>
    = {};
  private tableSocket?: WebSocket;

  private readonly WINDOW_SIZE = 15;

  public lineChartData: ChartConfiguration<'line'>['data'] = {
    labels: [],
    datasets: [
      {
        data: [],
        label: 'Price',
        fill: 'origin',
        borderColor: '#3f51b5',
        borderWidth: 2,
        backgroundColor: (ctx: ScriptableContext<'line'>) => {
          const chart = ctx.chart as any;
          const { ctx: c, chartArea } = chart;
          if (!chartArea) {
            return 'rgba(63,81,181,0.15)';
          }
          const grd = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          grd.addColorStop(0, 'rgba(63,81,181,0.25)');
          grd.addColorStop(1, 'rgba(63,81,181,0.0)');
          return grd;
        },
        tension: 0.1,
        pointRadius: 0,
      },
      {
        data: [],
        label: 'Open',
        fill: false,
        borderColor: '#10b981',
        tension: 0,
        pointRadius: 0,
        stepped: true,
        spanGaps: true,
      },
      {
        data: [],
        label: 'High (line)',
        fill: false,
        borderColor: '#16a34a',
        borderDash: [6, 4],
        pointRadius: 0,
        tension: 0,
        stepped: true,
        spanGaps: true,
      },
      {
        data: [],
        label: 'Low (line)',
        fill: false,
        borderColor: '#dc2626',
        borderDash: [6, 4],
        pointRadius: 0,
        tension: 0,
        stepped: true,
        spanGaps: true,
      },
    ],
  };

  public lineChartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    normalized: true,
    scales: {
      x: {
        display: true,
        type: 'time',
        time: { tooltipFormat: 'HH:mm:ss' },
        ticks: { maxTicksLimit: 15 },
      },
      y: {
        display: true,
        position: 'right',
        ticks: { maxTicksLimit: 6 },
        grid: { color: 'rgba(148,163,184,0.15)' },
      },
    },
    plugins: {
      legend: { display: true, labels: { usePointStyle: true } },
      tooltip: {
        mode: 'index',
        intersect: false,
        callbacks: {
          title: (items) => {
            const ts = items[0]?.label;
            return typeof ts === 'string' ? ts : new Date(Number(ts)).toLocaleTimeString();
          },
        },
      },
    },
  };

  constructor(private ws: WsService) {}

  ngOnInit(): void {
    this.ws.connect(`${this.backendBaseWs}/${this.symbol}`);
    this.connected = true;
    this.openGlobalStreamForTable();
    this.sub = this.ws.ticks$.subscribe((t) => {
      if (this.prevPrice !== undefined) {
        if (t.price > this.prevPrice) this.priceTrend = 'up';
        else if (t.price < this.prevPrice) this.priceTrend = 'down';
        else this.priceTrend = 'flat';
        this.delta = t.price - this.prevPrice;
        this.deltaPct = this.prevPrice ? (this.delta / this.prevPrice) * 100 : 0;
      }
      this.latest = t;
      this.prevPrice = t.price;
      const ts = Date.now();

      const labels = this.lineChartData.labels as (string | number | Date)[];
      labels.push(ts);

      const priceDs = this.lineChartData.datasets[0].data as number[];
      const openDs = this.lineChartData.datasets[1].data as number[];
      const highLine = this.lineChartData.datasets[2].data as number[];
      const lowLine = this.lineChartData.datasets[3].data as number[];

      priceDs.push(t.price);
      let currH = t.price;
      let currL = t.price;
      if (t.ohlc) {
        const currO = t.ohlc.open ?? t.price;
        currH = t.ohlc.high ?? t.price;
        currL = t.ohlc.low ?? t.price;
        const winLenO = labels.length;
        while (openDs.length < winLenO) openDs.push(currO);
        while (openDs.length > winLenO) openDs.shift();
        for (let i = 0; i < winLenO; i++) openDs[i] = currO;
      } else {
        const currO = t.price;
        const winLenO = labels.length;
        while (openDs.length < winLenO) openDs.push(currO);
        while (openDs.length > winLenO) openDs.shift();
        for (let i = 0; i < winLenO; i++) openDs[i] = currO;
      }
      const winLen = labels.length;
      while (highLine.length < winLen) highLine.push(currH);
      while (lowLine.length < winLen) lowLine.push(currL);
      while (highLine.length > winLen) highLine.shift();
      while (lowLine.length > winLen) lowLine.shift();
      for (let i = 0; i < winLen; i++) {
        highLine[i] = currH;
        lowLine[i] = currL;
      }
      while (priceDs.length > this.WINDOW_SIZE) {
        priceDs.shift();
        openDs.shift();
        highLine.shift();
        lowLine.shift();
        labels.shift();
      }
      this.chart?.update('none');
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.ws.disconnect();
    try { this.tableSocket?.close(); } catch {}
  }

  get backendBaseWs(): string {
    const host = location.hostname || 'localhost';
    const port = 8000;
    return `ws://${host}:${port}/ws`;
  }

  onSymbolChange(newSymbol: string) {
    this.symbol = newSymbol;
    if (this.connected) {
      this.ws.disconnect();
      this.ws.connect(`${this.backendBaseWs}/${this.symbol}`);
    }
  }

  onConnect() {
    if (this.connected) return;
    this.ws.connect(`${this.backendBaseWs}/${this.symbol}`);
    this.connected = true;
  }

  onDisconnect() {
    if (!this.connected) return;
    this.ws.disconnect();
    this.connected = false;
  }

  private openGlobalStreamForTable() {
    const url = `${this.backendBaseWs}`;
    try { this.tableSocket?.close(); } catch {}
    this.tableSocket = new WebSocket(url.replace('http', 'ws'));
    this.tableSocket.onmessage = (ev) => {
      try {
        const t = JSON.parse(ev.data);
        const symbol: string = t.symbol;
        const ohlc = t.ohlc ?? { open: undefined, high: undefined, low: undefined, close: undefined };
        const prev = this.latestBySymbol[symbol]?.price;
        let trend: 'up' | 'down' | 'flat' = 'flat';
        if (prev !== undefined) {
          if (t.price > prev) trend = 'up';
          else if (t.price < prev) trend = 'down';
        }
        this.latestBySymbol[symbol] = { price: t.price, prev, trend, ohlc, ts: Date.now() };
      } catch {}
    };
    this.tableSocket.onclose = () => {};
  }

  get symbolEntries(): Array<[
    string,
    { price: number; prev?: number; trend: 'up' | 'down' | 'flat'; ohlc?: any; ts: number }
  ]> {
    return Object.entries(this.latestBySymbol).sort((a, b) => a[0].localeCompare(b[0]));
  }

  get leftEntries() {
    const arr = this.symbolEntries;
    return arr.filter((_, i) => i % 2 === 0);
  }

  get rightEntries() {
    const arr = this.symbolEntries;
    return arr.filter((_, i) => i % 2 === 1);
  }
}

