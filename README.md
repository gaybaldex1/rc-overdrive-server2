# RC OVERDRIVE 専用サーバー

RC OVERDRIVE: HYPER ARENA の部屋をつなぐサーバーです。Cloudflare Workers + Durable Objects で動きます(GAYBLADE X のサーバーと同じ仕組みですが、別のサーバーです)。

- 部屋名ごとに1つの「中継部屋」(`RcRoom`)ができ、大画面とスマホが WebSocket でつながります。
- 物理・描画・音は大画面(ホスト)が計算するので、このサーバーはメッセージを受け渡すだけです。
- 部屋の状態は保存しません。だれがホストかは各接続の荷札に書いてあるので、部屋が休止して起きてもそのまま続きます。
- `https://<サーバー>/rc/test` をブラウザで開いて「RC OVERDRIVE relay: OK」と出れば動いています。

## ファイル

| ファイル | 中身 |
|---|---|
| `src/index.ts` | 入口(`/rc/<部屋名>` を中継部屋へつなぐ) |
| `src/rc-room.ts` | 中継部屋(`RcRoom`) |
| `wrangler.json` | Cloudflare の設定(Worker 名 `rc-overdrive-server2`、Durable Object `RcRoom`) |

## 手元で動かす

```bash
npm install
npm run dev            # http://127.0.0.1:8787
```

ゲーム本体を `index.html?server=ws://127.0.0.1:8787` で開くと、手元のサーバーにつながります。

## 通信(参考)

- ホスト → 部屋: `hello`(role: host) / `x`(to: 宛先ID・省略で全員, d: 中身) / `kick`
- スマホ → 部屋: `hello`(role: guest, name) / `x`(d)
- 部屋 → ホスト: `welcome` / `join` / `leave` / `x`(from)
- 部屋 → スマホ: `welcome` / `reject`(code: taken・noroom・full・kick・hostgone) / `x`
- `ping` には、部屋を起こさずに `pong` を自動で返します。
