p9-git、p9-offline、p9-private。父任务 research/git.md 对比基线。Python 专项 7 项覆盖无仓、无 Git、空仓、游离、脏树、私有、linked、覆盖、只读、本地默认分支。MA 用 bwrap 只读挂载新临时项目 .git，Private 返回 1 和 EROFS、未保护规则及手工恢复建议，原 prd.md 保留且无新 .heap。GIT_COMMON_DIR 覆盖同样提前拒绝。未变更真实仓库权限。限制覆盖时保留文件操作，不代用户选择另一个仓库。

产品提交 0e89ef4d。
