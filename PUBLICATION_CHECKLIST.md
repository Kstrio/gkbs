# 发布前检查（维护者）

当前目录是从本机安装目录整理出的干净暂存副本，不包含 `data/progress.json`、备份、服务日志、服务器状态文件、桌面快捷方式、编译的服务器程序或浏览器测试Profile。它**尚未初始化Git、添加remote或推送到GitHub**。

## 必须由项目维护者确认

1. **原创代码许可已选MIT。** 根目录 `LICENSE` 仅覆盖原创GKBS代码、样式、构建脚本和原创项目材料。`docs/THIRD_PARTY_NOTICES.md` 中的第三方许可继续独立适用，不能由MIT替代。
2. **复核可公开的数据权利。** 主要词库、NGSL频率与IPA映射、语文源数据及教辅参考分别有不同许可/署名要求；不要用单一顶层许可证覆盖它们。核对 `docs/THIRD_PARTY_NOTICES.md`。
3. **确认Git忽略规则有效。** `data/progress.json`、`data/backups/`、`data/exports/`、`data/server.log`、`data/server-info.json`、`.edge-*`、快捷方式和本地编译exe必须保持未跟踪。
4. **在一个全新克隆中试跑**：运行 `python tools/build_data.py`、`python tools/validate_cloze.py`，并在Windows上运行 `tools\build_server.bat` 后启动本地版。
5. **启用GitHub Pages**：仓库 Settings → Pages → Build and deployment 选择 **GitHub Actions**。`app/` 将作为静态网站发布。

## 网页模式边界

GitHub Pages用户的答题、生词库和偏好保存在浏览器 `localStorage`，每个访问者各自存储；不会上传到GitHub，也不会自动跨浏览器/设备同步。清理浏览器数据会丢进度，请使用“下载备份 JSON”。这与Windows版的本机 `data/progress.json` 和自动备份不同。
