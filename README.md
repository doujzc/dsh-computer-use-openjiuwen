# openJiuwen Computer Use for DeepSeek Harness

在 DeepSeek Harness 对话里用 `computer_use` 读取窗口、操作界面，并用画中画查看 Agent 正在操作的应用。本插件由独立开发者维护。macOS 和 Windows 使用同一个插件安装包。

## 安装

1. 从 [插件发布页](https://github.com/doujzc/dsh-computer-use-openjiuwen/releases/latest) 下载 `.tgz`。在 DeepSeek Harness 桌面版打开 **插件 → 添加插件**，选择安装包并启用 **openJiuwen Computer Use**。
2. 在对话中输入「用 computer_use 读取一个已打开的窗口并给我看截图」。首次调用会联网下载并校验适合当前平台的 SDK，用 DSH 自带的 Python 3.12 安装运行依赖，然后继续执行这次调用。后续调用复用已安装的版本。
3. macOS 请在「系统设置 → 隐私与安全性」中为启动 DSH 的应用开启**辅助功能**与**屏幕录制**。Windows 请从已登录且解锁的交互桌面启动 DSH。

默认 SDK 锁定公共 `develop` 的提交 `49d06e277d0c`。插件发布包提供 macOS 14+（Apple Silicon）与 Windows x64 原生驱动。每个 DSH 对话有独立的 Python 命名空间，同一对话中可以继续使用已有的 `app` 和元素变量。[固定版本源码](https://gitcode.com/openJiuwen/computer-use/tree/49d06e277d0cd0a2dfad8be67909285e927238d0)

也可使用桌面版随附的 DSH CLI 安装。首次打开桌面版以初始化配置，退出桌面版后运行以下命令，再重新打开。

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-openjiuwen-computer-use-0.5.1.tgz
```

## 对话画中画

调用工具时，对话右侧显示正在操作的应用。拖动画面可移动，拖四角等比缩放，双击可切换大图。移入画面可关闭预览，通过会话右上角的「画中画」可重新显示。支持实时预览的 SDK 在操作期间推送画面，使用旧版 SDK 时可显示工具返回的最近截图。

## Debug

在插件设置里展开 **Debug**。设置中的 SDK 选择统一作用于这个 DSH 安装的所有对话。

| 功能 | 使用方式 |
| --- | --- |
| 操作监控台 | 点击 **打开操作监控台** 查看当前会话的 `computer_use` 操作。新会话在首次调用前显示等待。会话选择器默认 **自动**，会跟随最新调用；手动选择会话可固定查看。可筛选主 Agent 或 Decisions，点选操作可查看代码、目标、选择和回执。 |
| 从 Git 安装 | 默认使用 GitHub 公共仓 `openjiuwen-ai/computer-use` 的 `develop` 分支，也可填写其他仓库和分支。**检查更新** 比较分支提交，**同步并更新** 构建并验证后切换。 |
| 从本地安装 | 输入 SDK 源码目录。安装使用当前文件内容，包括 Git 工作树中已修改和新增的源码。可再次检查和安装本地改动。 |
| 查看与还原 | 源码区域下方显示生效来源、提交或本地内容指纹、实际驱动和构建进度。**还原内置版本** 使所有对话重新使用该插件锁定的发行版。切换后会话会从新的 Python 命名空间开始。现有开发版插件升级后可从此处还原。 |
| 权限和自检 | 检查 macOS 权限或 Windows 桌面可用性。运行自检可分别查看 MCP、无障碍、真实截图和实时预览结果。 |
| 重置 SDK | SDK 卡住或崩溃时，点击 **重置 SDK** 结束本插件的 SDK 会话并清理其残留进程。保留当前 SDK、模型配置和已编译方法，下一次调用重新启动。 |
| Decisions | 安装提供 Decisions 的 SDK 后可配置模型、接口和密钥并启用。 |
| Compile | 安装提供 Compile 的 SDK 后可启用任务编译，查看并管理已编译的包和方法。 |

监控台关闭期间仍记录操作。记录保存在本机 `DSH_HOME/openjiuwen-computer-use/monitor/`，包括调用代码和文字结果。升级前的会话从 DSH 历史恢复工具调用及已有结果。逐步操作和 Decisions 归属从安装此版本后开始记录。

源码构建需要 Git、uv、Rust 和相应的原生工具链。Mac 需要支持该 SDK 的 Swift/Xcode 工具链，Windows 需要 Visual Studio C++ 工具链和 Windows SDK。构建记录位于 `DSH_HOME/openjiuwen-computer-use/sync.log`，`DSH_HOME` 默认是 `~/.dsh`。[上游源码构建说明](https://gitcode.com/openJiuwen/computer-use/blob/49d06e277d0cd0a2dfad8be67909285e927238d0/docs/build-from-source.md)

## 插件开发

```sh
npm ci
npm test
npm pack
dsh plugin --profile desktop add "link:$PWD"
```

插件集成代码使用 [MIT 许可证](LICENSE)。SDK、工具说明及运行依赖参见[第三方声明](THIRD_PARTY_NOTICES.md)。
