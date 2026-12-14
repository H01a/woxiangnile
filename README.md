# woxiangnile

两个人共用的 iPhone 网页应用。桌面名称为「情侣小家」。OwnTracks 负责后台定位，主屏幕 PWA 展示地图、轨迹和消息。使用 Cloudflare Workers 与 D1 部署后，Mac 可以关机。

**已经有服务地址？** 直接看 [第二台 iPhone 配置指南](docs/iphone-b.md)。文档使用示例域名，请替换成自己的 HTTPS 地址。手机 A 和 B 各用独立配对码，OwnTracks 的用户名也要对应。

## 可以做什么

| 页面 | 功能 |
| --- | --- |
| 位置 | 双方头像、最近位置、精度、距离和上报时间，可关闭底图 |
| 轨迹 | 按人和日期查看，调速回放，导出 CSV |
| 想你 | 文字聊天、到达和离开记录、一键想你。对方在聊天页确认收到文字后免推送，想你仍推送给已订阅的对方 |
| 我的 | 修改昵称和头像，配置常用地点、停留共享、对方动态和本机离线提醒 |

「一键分手」会以对方名义写入一条预设的粗口回复，外观与手动消息相同，不触发推送。使用前请让双方了解这一行为。

## 本地开发

使用 Node.js 22.20 和 npm。浏览器测试依赖本机安装的 Google Chrome。

```sh
npm ci
npm start
```

打开 http://127.0.0.1:3817 。首次运行会创建 private/config.json 和 private/home.sqlite。分别在两个浏览器配置文件中输入配置里的 A、B 值即可模拟双端。可用 HOME_DATA 指定其他数据目录，PORT 更改端口。本地服务只监听回环地址，手机实测请使用 HTTPS 部署。

```sh
npm test
npm run build
```

测试覆盖模拟定位、移动端界面、聊天通知、到离判定和离线提醒。测试使用临时数据库和模拟推送，不向手机发送真实消息。构建脚本将运行所需的静态文件复制到 dist。请保持该目录仅包含发布资源。

## 部署到自己的 Cloudflare 账号

1. 在空目录克隆项目后执行 npm ci。运行 npx wrangler login 登录。复制示例配置，设置唯一的 Worker 名称，将 APP_ORIGIN 改为实际的 HTTPS 源地址（不带尾部斜线）。保留 DB 绑定和每分钟一次的定时任务。
2. 新建 D1 数据库。把返回的 database_id 填回 wrangler.jsonc。若更改库名，请同步修改以下命令。

```sh
cp wrangler.example.jsonc wrangler.jsonc
npm run build
npx wrangler d1 create woxiangnile
```

3. 核对账号与库名后，按顺序建表。profiles.sql 会引用 visits 和 chat_profiles。

```sh
for file in schema alerts visits chat profiles offline; do
  npx wrangler d1 execute woxiangnile --remote --file="$file.sql" || break
done
```

4. 为新部署生成独立的配对码和 VAPID 密钥。下列命令在本机保留一份私有文件，若文件已存在会停止生成。请加密备份，避免在更新时更换密钥。不要把它放入 public 或 dist。

```sh
node --input-type=module <<'JS'
import fs from 'node:fs'
import {randomBytes} from 'node:crypto'
import {generateVAPIDKeys} from 'web-push'
const code = () => randomBytes(18).toString('base64url')
fs.mkdirSync('private', {recursive:true, mode:0o700})
fs.writeFileSync('private/production.json',
  JSON.stringify({A:code(), B:code(), vapid:generateVAPIDKeys()}),
  {flag:'wx', mode:0o600})
JS
npx wrangler deploy
npx wrangler secret put HOME_CONFIG < private/production.json
```

首次发布到设置 HOME_CONFIG 之前，数据接口会返回 503。以后更新代码只需执行 npm run build 和 npx wrangler deploy。仓库不包含生产配置、配对码、数据库或线上备份。推送到 GitHub 不会自动更新线上应用。

## 隐私与维护

- 双方都能读取彼此的位置历史。仅在双方知情同意时使用。配对码也用于 OwnTracks 的 HTTP Basic 密码，必须通过 HTTPS 传输。切勿在 URL、截图、Issue 或日志中记录配对码。
- 位置和聊天内容保存在 D1，未做端到端加密。停止采集需要撤销 OwnTracks 定位权限。断开网页配对不会停止上报。删除轨迹会同时清除该用户的到离记录和相关设置。
- 地图由 Leaflet 展示，底图请求会把可见区域发送给 [OpenStreetMap](https://www.openstreetmap.org/copyright)。启用陌生地点查询后会将舍入后的坐标发送给 Photon。通知预览可能显示在锁屏。
- 主屏幕应用重新安装后请核对三类提醒。测试推送仅验证当前设备能收到测试消息。Move 模式耗电较高，强制退出 OwnTracks 会影响更新。
- 入口代码为 worker.mjs 和 server.mjs。定位提醒见 alerts.mjs 和 offline.mjs，聊天和头像见 chat.mjs 和 profiles.mjs。前端及 Service Worker 在 public 下。

## 素材

图标和导航插画由 AI 生成，角色参考水豚噜噜。横幅来自[哲风壁纸](https://haowallpaper.com/homeViewLook/19021181238399872)。本仓库用于私人项目，未确认角色和横幅的公开再分发授权，公开发布前请替换或取得授权。
