# Python 解码 Sidecar

供 Node BFF 通过 stdio 调用的播放模型解码服务。源码来自 `jackotom/hongguo-drama` v8.5（GPL-3.0-only），本项目同为 GPL-3.0-only，归属见根 `NOTICE`。

## 准备

需要 Python 3.11+（建议 3.11，依赖在此版本实测通过）：

```powershell
# Windows
./services/python-decoder/setup.ps1
```

```bash
# macOS / Linux
bash services/python-decoder/setup.sh
```

脚本会在本目录创建 `.venv` 并安装 `requirements.txt`。BFF 默认使用 `python`；如需指定解释器，设置环境变量 `PYTHON_BIN` 指向 Python 可执行文件（或 `.venv/Scripts/python.exe`）。

## 协议

启动后每行一个 JSON 请求，回复一行 JSON：

```json
{"id":1,"cmd":"decode","video":"7711182090640837694","contentType":"1004"}
{"id":1,"ok":true,"model":{...},"userAgent":"com.phoenix.read/..."}
```

也支持 `ping` 和 `quit`。服务不监听端口，不打印模型、密钥或身份信息。设备材料缓存在系统临时目录，可用 `PYTHON_DECODER_CACHE_DIR` 覆盖。

## 安全与边界

- 只使用匿名设备与官方公开接口，不登录、不绕过付费/DRM
- 请求体、响应体与并发均有上限；进程由 BFF 管理，BFF 退出时自动停止
- 任何失败都返回 `{"ok":false,...}`，BFF 会降级到公开片源
