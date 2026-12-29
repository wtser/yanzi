# mili-tts

本地中文语音合成，来自 [kevinzhow/mili-tts](https://github.com/kevinzhow/mili-tts)（Apache-2.0，见 `LICENSE` 与 `NOTICE`）。

- `bin/`：上游演示页 <https://kevinzhow.github.io/mili-tts/> 发布的构建产物，未修改。文件名里的十六进制串是内容 SHA-256 的前 10 位。
- `worker.js`：本项目自己的 Web Worker，负责按需下载、缓存和合成。

更新时：查看上游的 `files.json`，下载新文件到 `bin/`，再改 `worker.js` 顶部的文件名和大小。
