# v4.1.1 - Windows PDF Translation Environment Fix | Windows PDF 翻译环境修复

## ✨ What's Changed

- 🐛 **Fixed PDF translation setup on Windows.** In v4.1.0, the r3 translation environment could finish installing its dependencies, then fail the final check with `Failed to launch C:\Windows\System32\cmd.exe`. AIdea now runs the check directly and preserves Chinese characters and spaces in file paths. Thanks to @Naooo520 for reporting the issue and confirming that v4.1.1 installs and validates successfully. [Issue #113](https://github.com/Visterainer/aidea-zotero/issues/113) · [PR #114 by @Visterainer](https://github.com/Visterainer/aidea-zotero/pull/114)
- 🔄 **If your installation failed,** update AIdea to v4.1.1, restart Zotero, then open **Translate → Install/Update Translation Environment**. AIdea activates r3 after validation. If r3 is already healthy, AIdea verifies and reuses it. To update manually, download `AIdea-4.1.1.xpi` from this release and choose **Tools → Plugins → Install Plugin From File**.

## 📝 更新内容

- 🐛 **修复 Windows 上 PDF 翻译环境安装后无法启用的问题。** 在 v4.1.0 中，r3 翻译环境可能已经装好全部依赖，却在最后校验时提示 `Failed to launch C:\Windows\System32\cmd.exe`。新版会直接运行校验程序，并能正确处理含中文和空格的路径。感谢 @Naooo520 报告问题，并在更新到 v4.1.1 后确认安装和校验均已成功。[问题 #113](https://github.com/Visterainer/aidea-zotero/issues/113) · [修复 PR #114，@Visterainer](https://github.com/Visterainer/aidea-zotero/pull/114)
- 🔄 **如果此前安装失败，** 请将 AIdea 更新到 v4.1.1，重启 Zotero，再打开 **翻译 → 安装/更新翻译环境**。校验通过后，插件会自动启用 r3。已有的 r3 环境如果正常，会直接复用。手动更新可下载本页的 `AIdea-4.1.1.xpi`，在 **工具 → 插件 → 从文件安装插件** 中选择该文件。
