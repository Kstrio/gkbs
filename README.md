# 陕西高考背记站（GKBS）

**2.3.0** · 面向高中生的语文、英语、化学、生物背记与检测工具。

- 先读背、再检测、回看错因、间隔复习
- 英语单词卡可收藏到个人生词库并单独测试
- 化学式和常用 LaTeX 在浏览器离线排版
- 题库静态文件在 `app/data/bank.js`；没有账号系统、云端数据库或遥测

## 浏览器直接使用（GitHub Pages）

仓库启用 GitHub Pages 的 Actions 部署后，访问：

```text
https://<GitHub用户名>.github.io/<仓库名>/
```

当前仓库包含 `.github/workflows/pages.yml`，会发布 `app/` 目录。网页模式的答题进度、生词库和设置保存于**当前浏览器的 localStorage**；不会写入 GitHub，也不会自动同步到其他设备。更换浏览器、清理浏览器数据或更换 Pages 域名前，请在页面“数据与设置”中下载进度 JSON 备份。

GitHub Pages 不能运行项目的 C# 本地服务，因此网页模式不提供 D 盘 `progress.json`、服务器自动备份或打开本机数据文件夹等功能。

## Windows 本地版

1. 下载 GitHub Releases 中的 Windows 压缩包，或克隆本仓库。
2. 若压缩包不含 `gkbs-server.exe`，在 Windows 上运行 `tools\build_server.bat`（使用系统 .NET Framework C# 编译器）。
3. 双击 `启动高考背记站.bat`，在 Edge 应用窗口中使用。

本地版把进度保存在运行目录下的 `data\progress.json`，备份保存在 `data\backups\`。请不要把这些文件提交到 GitHub。

## 题库与复习说明

- 语文收录 85 篇：60 篇按课标分组形成的优先背记组、其余课标选修和教材拓展；60 篇不是陕西官方单独发布的排他目录。
- 英语收录 3,744 个去重词条、5 个专项和 69 张四科记忆卡中的英语卡；另有 NGSL 1.2 一般英语词频分组。NGSL 分组不是中国或陕西高考考频。
- 英语词卡目前有 3,718/3,744 个词条匹配到 IPA；未匹配的词会明确显示“音标暂缺”，并保留浏览器语音合成发音。
- 复习间隔 1/2/4/7/15/30 天是应用设置，不代表本地考生最佳间隔。

## 从源码构建题库

需要 Python 3.9 或更高版本（题库生成和校验使用标准库）。默认使用仓库根目录，也可设置 `GKBS_ROOT`：

```powershell
$env:GKBS_ROOT = (Get-Location).Path
```

构建：

```powershell
python tools\build_data.py
python tools\validate_cloze.py
```

构建脚本以项目根目录为默认路径，也可通过 `GKBS_ROOT` 指定根目录。它会生成 `app/data/bank.js` 和 `data/content/bank.json`；后者是构建产物，不含个人进度。

## 数据隐私与Git忽略

本仓库的 `.gitignore` 排除用户进度、自动备份、导出文件、服务日志、服务器信息、快捷方式和本机调试Profile。请勿使用 `git add -f` 强行加入这些文件。

## 第三方来源与许可

- 逐项来源、署名和许可边界：[`docs/THIRD_PARTY_NOTICES.md`](docs/THIRD_PARTY_NOTICES.md)
- 陕西范围与考试文件：[`docs/SHAANXI.md`](docs/SHAANXI.md)
- 资料来源与整理方法：[`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md)

**许可证边界：**原创 GKBS 代码、样式、构建脚本和原创项目材料采用 [MIT License](LICENSE)。第三方词库、IPA、NGSL、课程资料和其他上游数据仍按 `docs/THIRD_PARTY_NOTICES.md` 及 `app/licenses/THIRD_PARTY_NOTICES.md` 中的各自许可执行；MIT 不会替代或扩展这些第三方许可。仓库不是任何出版社、考试机构或教育平台的官方产品。

## 目录

```text
app/                 静态网页、前端题库和许可文件（Pages 发布目录）
source-data/         题库生成输入及频率/音标映射源数据
tools/               构建、校验和Windows服务源码
.github/workflows/   GitHub Pages部署
```
