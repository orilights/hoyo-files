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

安装 HeaderEditor 拓展并导入规则后，支持通过 Chunk 下载文件，从 ZIP 包中提取文件，播放与导出原神和崩坏：星穹铁道的 USM 视频

## 支持游戏

- 原神 CN
  - 完整支持
  - 支持播放/导出 USM 视频
- 崩坏：星穹铁道 CN
  - 文件列表不支持加载语音包
  - 支持播放/导出 USM 视频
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
  - 在线播放 USM（原神、崩坏：星穹铁道）
  - 导出 USM 为 MKV（原神、崩坏：星穹铁道）
- 亮色 / 暗色 主题切换
- 移动端适配

## Credits

- 星穹铁道视频支持基于 [SMYQH 的 PR #15](https://github.com/orilights/hoyo-files/pull/15)
- MPEG-1 视频解码基于 [PL_MPEG](https://github.com/phoboslab/pl_mpeg)，FLAC 编码使用 [flacenc](https://github.com/yotarok/flacenc-rs)
- 原神 USM 密钥来自 [ToaHartor/GI-cutscenes](https://github.com/ToaHartor/GI-cutscenes) 仓库
- 原神 AES 加密 USM 格式参考 [The-Steambird/charlotte](https://github.com/The-Steambird/charlotte) 仓库
