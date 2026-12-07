# openJiuwen Computer Use for DeepSeek Harness

在 DSH 对话中调用 `computer_use`，读取桌面窗口、查看截图、操作界面元素。每个对话独占一条 SDK 连接，可以连续复用应用、元素和变量。画中画显示当前操作的应用，支持拖动、四角缩放、放大、关闭和从对话标题区重新显示。

## 安装

1. 从 [Releases](https://github.com/doujzc/dsh-computer-use-openjiuwen/releases) 下载普通版 `.tgz`。
2. 在 DSH 插件管理器选择安装本地插件包，选择 `.tgz` 并启用 **openJiuwen Computer Use**。已经启用开发版时先停用开发版，两者都提供同名的对话工具。
3. 在新对话中说「读取我打开的文本编辑器窗口」。首次使用会下载 CPython 3.12 和锁定的桌面 SDK。macOS 14+ Apple Silicon 使用 DSH 的父进程权限，在「隐私与安全性」为 DeepSeek Harness 启用辅助功能和屏幕录制。Windows x64 使用当前登录桌面。

插件包内含 macOS 和 Windows 的 uv 启动器。SDK 与其他宿主复用同一份发行产物。开发调试和源码切换使用独立的开发版。[共享 SDK 与版本清单](https://github.com/doujzc/computer-use-plugins/releases/tag/runtime-06868a508b85-r1) · [DSH 开发版](https://github.com/doujzc/dsh-computer-use-openjiuwen-dev)

## 开发与打包

使用 Node.js 24+、npm 和 Python 3。执行 `npm ci`、`npm test`、`npm pack`。打包会从固定的[共享安装包](https://github.com/doujzc/computer-use-plugins/releases/tag/desktop-plugins-v0.1.0)提取当前版本的两个平台启动器和 SDK 入口，核对 SHA-256。MCP 工具说明来自同一固定版本的 `tools/list`。

发行包中的 uv 附带原项目的 MIT 许可。SDK 的许可及第三方声明随上游 wheel 与父进程驱动分发。画中画界面沿用 DSH 开发版的 MIT 许可。
