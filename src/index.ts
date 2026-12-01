// =====================================================================
//  RC OVERDRIVE: HYPER ARENA 専用サーバー(Cloudflare Workers + Durable Objects)
//  入口: wss://<サーバー>/rc/<部屋名> を、その部屋の中継部屋(RcRoom)へつなぐ
//  物理などの計算は大画面(ホスト)がするので、このサーバーは中継だけをする
// =====================================================================
import { RcRoom } from './rc-room';
export { RcRoom };

export interface Env {
	RC: DurableObjectNamespace<RcRoom>;
}

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		const url = new URL(req.url);
		if (url.pathname === '/' || url.pathname === '/health') return new Response('RC OVERDRIVE server: OK', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
		const m = url.pathname.match(/^\/rc\/([A-Za-z0-9_-]{1,80})$/);
		if (!m) return new Response('Not found', { status: 404 });
		if (req.headers.get('Upgrade') !== 'websocket') return new Response('RC OVERDRIVE relay: OK', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
		return env.RC.get(env.RC.idFromName(m[1])).fetch(req);
	},
} satisfies ExportedHandler<Env>;
