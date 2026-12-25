# Codex 可写子目录发现

Linux Codex CLI 0.180.0 在 A/src 可写沙箱中会看到宿主上不存在的只读 .git，Hook 能识别 Private 而命令返回 unmanaged。当前用 -C 指向注册根。

## 验收

- [ ] 对照根目录、子目录只读及可写三种入口，分别记录 Hook、probe、命令退出码和会话指针。
- [ ] 真实嵌套 Git、复制与冲突仍拒绝继承，不能仅凭空目录或 0555 权限跳过边界。

源自 [P11 验收记录](../archive/2026-12/12-25-heap-p11/verification.md)。实施前按实际范围补设计、计划与上下文清单。
