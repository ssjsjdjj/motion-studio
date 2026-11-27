# 映动 Motion Studio

商品展示与模特动作的图生视频网页工具。支持上传图片、比例裁切、商品/模特动作模板、幅度控制、镜头预演、真实异步生成、任务恢复和 MP4 下载。

## 运行

需要 Node.js 22 或更新版本，无第三方依赖。

```powershell
node scripts/build.mjs
node --test tests/worker.test.mjs
node scripts/dev.mjs
```

打开 http://127.0.0.1:4317 。本机密钥用进程环境变量 `FAL_KEY` 注入，不要写进源代码或浏览器。生产环境通过 Sites 的机密环境变量配置 `FAL_KEY`，随后重新部署。

## 接入与限制

当前模型为 fal.ai 的 `wan/v2.6/image-to-video`。支持 5/10/15 秒及 720p/1080p。前端将图片居中裁切并转换为白底 JPEG，最长边不超过 1600 像素，裁切区域短边至少 360 像素。模型根据输入图比例输出，没有传入不受支持的 aspect_ratio 参数。

`GET /api/config` 返回是否配置密钥，不泄露密钥。`POST /api/generate` 提交真实任务；`GET /api/task?ticket=…` 查询；`GET /api/download?ticket=…` 下载成片。模型返回的状态/结果 URL 原样写入 HMAC 签名任务凭证，避免误拼子模型请求 URL，凭证有效期 7 天。站点保持私人访问；若日后开放多人，需增加独立账户计费、配额、并发限制和任务归属存储。

镜头预演只展示原图的平移与缩放，不伪装成 AI 视频。没有密钥时拒绝真实生成，不产生模拟成片。配置密钥只代表已配置，余额、权限和真实生成质量需开通服务后实测。

任务记录、动作草稿与缩略图保存在当前浏览器，最多 30 条；不会同步到其他设备。调用服务商后，其服务端会接收图片和动作描述。生成前有用量确认。用户移除本地记录不会取消服务商任务。提交超时不自动重试，避免重复计费。

接口依据：
- https://fal.ai/models/wan/v2.6/image-to-video/api
- https://fal.ai/docs/documentation/model-apis/inference/queue

## 回归测试

运行 `node --test tests/*.test.mjs` 检查接口和前端状态恢复。前端测试使用独立 DOM 测试桩覆盖草稿、上传验证、过期请求隔离、图片处理缓存、元数据与记录撤销；不控制真实浏览器或打开文件选择框。

`node tests/fixture-server.mjs` 启动仅本机可访问的 4320 端口，用于浏览器流程验证。通过 `?scenario=success`、`transient`、`failure`、`submit-error`、`unconfigured` 选择模拟服务状态。该服务不会调用模型或产生费用，测试页有明确标识；示例视频仅为接口文档中的公开样片。此模拟服务没有接入生产 Worker。

生产 Worker 的唯一入口源文件为 `worker/api.js`，静态资源来自 `web/`，构建后全部封装进 `dist/server/index.js`。
