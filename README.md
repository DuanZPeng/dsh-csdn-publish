# csdn-publish

CSDN 平台适配器：两段式发布/更新、封面（cover_images 数组）、草稿、定时发布、发布后校验。

## 安装（单独使用）

`ash
cp -r . ~/.dsh/skills/csdn-publish
`

或直接把本仓库克隆到 ~/.dsh/skills/csdn-publish：

`ash
git clone https://github.com/DuanZPeng/dsh-csdn-publish.git ~/.dsh/skills/csdn-publish
`

## 前置

需要 CSDN Cookie（`~/.dsh/csdn-cookie.txt`，含 UserToken）与 Node >= 18；传图/设封面需要 ego-browser 已登录 CSDN。
