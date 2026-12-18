<div align="center">
  <h1>Hoyo Files v3</h1>
  <div>
    在线访问
    <a href="https://hoyo-files.amarea.cn/">
      EdgeOne
    </a>
    |
    <a href="https://files.hk4e.com/">
      Vercel
    </a>
  </div>
  <p></p>
</div>

<img src="docs/screenshot.png" alt="游戏背景"/>

## 项目说明

米哈游相关游戏资源包与文件列表查看工具

安装 HeaderEditor 拓展并导入规则后，支持通过 Chunk 下载文件，从 ZIP 包中提取文件，播放原神和星穹铁道（仅部分）的视频。

## 支持游戏

- 原神 CN
  - 完整支持
  - 支持播放/导出 USM 视频
- 崩坏：星穹铁道 CN
  - 文件列表不支持加载语音包
  - 部分支持 USM 视频播放和 MKV 导出。H.264 和 VP9 需下载完整文件后在支持 MKV 的浏览器中播放，MPEG-1 仅支持导出。
- 绝区零 CN
  - 完整支持
- 崩坏3 CN
  - 历史数据缺失
  - 文件列表不全
- 星布谷地 CN
  - 完整支持

## 功能列表

- 文件列表
  - 列出游戏包列表
  - 列出更新包列表
  - 列出游戏文件列表
  - 列出语音包文件列表 
  - 查看 Chunk 信息
  - 导出 JSON 格式的 Manifest
  - 通过直链下载文件
  - 通过 Chunk 下载文件
  - 从 ZIP 包中提取文件
- 版本对比
  - 选择版本对比文件差异
- USM 文件历史
  - 查看全部版本的 USM 文件历史记录
  - 按照版本查看 USM 文件变更记录
  - 下载 USM 文件的指定版本
  - 在线播放 USM（原神、星穹铁道）
  - 导出 USM 为 MKV（原神、星穹铁道），保留原始视频码流，音频可选 FLAC 或 PCM
- 亮色 / 暗色 主题切换
- 移动端适配

## Credits

- 星穹铁道密钥快照和解密格式参考 [Furina1027/hoyo-usm](https://github.com/Furina1027/hoyo-usm/tree/d760c39f47a2e07ef769627630d494224b2c1050/keys)（[MIT 许可](https://github.com/Furina1027/hoyo-usm/blob/d760c39f47a2e07ef769627630d494224b2c1050/LICENSE)）。部分历史 CRI 密钥来自 [Furina1027/hoyo-files](https://github.com/Furina1027/hoyo-files/blob/c24fbe2a8b2c911831b3a37164a90d67b4cb36b0/pkg_version/usm/hkrpg_keys.json)。更新时请保留 `src/assets/usm/hkrpg_keys_versions.json` 中已验证的历史密钥。

- 原神 USM 密钥来自 [ToaHartor/GI-cutscenes](https://github.com/ToaHartor/GI-cutscenes) 仓库
- 原神 AES 加密 USM 格式参考 [The-Steambird/charlotte](https://github.com/The-Steambird/charlotte) 仓库
