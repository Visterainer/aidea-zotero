## Windows PDF 翻译环境修复

- 修复了在 Windows 上安装或更新 r3 翻译环境时，依赖安装完成后最终验证失败的问题。插件现在直接启动验证进程，并保留路径和参数中的 Unicode 字符。
- 如果之前遇到此问题，请将 AIdea 更新到 v4.1.1，重启 Zotero，再到「翻译」标签页点击「安装/更新翻译环境」。
- 在 Zotero 的「工具 → 插件」中检查更新，或从本页下载 `AIdea-4.1.1.xpi`，选择「从文件安装插件」。

## Windows PDF translation environment fix

- Fixed a failure during the final validation step after installing the r3 translation dependencies on Windows. AIdea now launches the validation process directly and preserves Unicode characters in paths and arguments.
- If you encountered this issue, update AIdea to v4.1.1, restart Zotero, then open **Translate** and select **Install/Update Translation Environment**.
- Check for updates under **Tools → Plugins** in Zotero, or download `AIdea-4.1.1.xpi` from this release and choose **Install Plugin From File**.
