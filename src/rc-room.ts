// =====================================================================
//  RC OVERDRIVE: HYPER ARENA 用の「中継部屋」(Cloudflare Durable Object)
//  GAYBLADE X と同じサーバー(同じ Worker)に同居する。入口は /rc/<部屋名>。
//
//  RC OVERDRIVE はホスト権威型: 物理・描画・音はすべてホスト(大画面のPC)が計算する。
//  この部屋は計算をせず、メッセージを中継するだけ。
//    スマホ(ゲスト) → 部屋 → ホスト : 操作の入力・カスタマイズ
//    ホスト → 部屋 → スマホ          : ロビーの状態・振動の合図・残機/ダメージ表示
//  だれがホストかは、各接続の「荷札」(attachment)に書いておく。
//  部屋が休止して起きても、荷札から元に戻せるので、保存(storage)は使わない。
// =====================================================================
import { DurableObject } from 'cloudflare:workers';

type Msg = Record<string, any>;
type Tag = { id?: string; role?: 'host' | 'guest'; name?: string };

const MAX_MSG = 16_000;   // 受け取る1通の上限(操作の入力は数十バイト)
const MAX_GUESTS = 8;     // 1部屋に入れるスマホの数

export class RcRoom extends DurableObject {
	constructor(ctx: DurableObjectState, env: unknown) {
		super(ctx, env as any);
		// 「生きてるよ」の合図には、部屋を起こさずに自動で返事をする
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	async fetch(req: Request): Promise<Response> {
		if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket で接続してください', { status: 426 });
		const pair = new WebSocketPair();
		const [client, server] = Object.values(pair);
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({ id: 'g' + crypto.randomUUID().replace(/-/g, '').slice(0, 10) } as Tag);
		return new Response(null, { status: 101, webSocket: client });
	}

	tag(ws: WebSocket): Tag { return (ws.deserializeAttachment() || {}) as Tag; }
	send(ws: WebSocket, m: Msg) { try { ws.send(JSON.stringify(m)); } catch (e) {} }
	host(): WebSocket | null { return this.ctx.getWebSockets().find(w => this.tag(w).role === 'host') || null; }
	guests(): WebSocket[] { return this.ctx.getWebSockets().filter(w => this.tag(w).role === 'guest'); }
	reject(ws: WebSocket, reason: string, code = '') { this.send(ws, { t: 'reject', reason, code }); try { ws.close(1000, 'reject'); } catch (e) {} }

	async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
		if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
		let d: Msg;
		try { d = JSON.parse(raw); } catch (e) { return; }
		if (!d || typeof d.t !== 'string') return;
		const me = this.tag(ws);

		// ---------- 入室 ----------
		if (d.t === 'hello') {
			if (me.role) return;
			if (d.role === 'host') {
				if (this.host()) return this.reject(ws, 'この部屋名はすでに使われています。別の部屋名にしてください。', 'taken');
				me.role = 'host';
				ws.serializeAttachment(me);
				this.send(ws, { t: 'welcome', id: me.id, role: 'host', rc: 1 });
				return;
			}
			const h = this.host();
			if (!h) return this.reject(ws, 'その部屋はまだありません。先に大画面で「部屋を作る」を押してください。', 'noroom');
			if (this.guests().length >= MAX_GUESTS) return this.reject(ws, '満員です(最大' + MAX_GUESTS + '人)。', 'full');
			me.role = 'guest';
			me.name = String(d.name || 'PLAYER').slice(0, 12);
			ws.serializeAttachment(me);
			this.send(ws, { t: 'welcome', id: me.id, role: 'guest', rc: 1 });
			this.send(h, { t: 'join', from: me.id, name: me.name });
			return;
		}
		if (!me.role) return; // hello の前は受け付けない

		// ---------- 中継 ----------
		if (me.role === 'guest') {
			if (d.t === 'x') { const h = this.host(); if (h) this.send(h, { t: 'x', from: me.id, d: d.d }); }
			return;
		}
		// ホストから
		if (d.t === 'x') {
			const m = JSON.stringify({ t: 'x', d: d.d });
			const to: string[] | null = d.to == null ? null : Array.isArray(d.to) ? d.to : [d.to];
			for (const g of this.guests()) {
				if (to && !to.includes(this.tag(g).id!)) continue;
				try { g.send(m); } catch (e) {}
			}
			return;
		}
		if (d.t === 'kick') {
			for (const g of this.guests()) if (this.tag(g).id === d.id) this.reject(g, 'ホストに外されました。', 'kick');
		}
	}

	async webSocketClose(ws: WebSocket, code: number) {
		try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) {}
		this.leave(ws);
	}
	async webSocketError(ws: WebSocket) { this.leave(ws); }

	leave(ws: WebSocket) {
		const me = this.tag(ws);
		if (!me.role) return;
		ws.serializeAttachment({ id: me.id } as Tag); // 二重に知らせないように
		if (me.role === 'guest') {
			const h = this.host();
			if (h) this.send(h, { t: 'leave', from: me.id });
			return;
		}
		// ホストが抜けた → スマホ全員に知らせて切る
		for (const g of this.guests()) this.reject(g, '大画面(ホスト)との接続が切れました。', 'hostgone');
	}
}
