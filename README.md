# 红白匣

给自己的 FC（红白机）游戏收藏做的 Windows 客户端。游戏放在电脑或家里的 NAS 上，在哪台电脑都能接着玩。

![首页](docs/home.png)

![游戏库](docs/library.png)

**不包含任何游戏文件，也不提供下载。** 请只放你有权使用的游戏。

## 功能

- 自动找到电脑上的游戏文件夹，按游戏归类，同一款的不同版本放在一起
- 通过 HTTPS WebDAV 连接 NAS，在外面可以走 Tailscale 连回家
- 存档在几台电脑之间同步，两边都改过时两份都留着，由你来选
- 玩过的游戏存到本机，断网也能玩，也可以把整个游戏库存下来
- 支持键盘和 USB、蓝牙手柄
- 直接读取 zip，不用解压，也不会改动你的游戏文件

## 下载

在 [Releases](../../releases) 里下载，需要 64 位 Windows 10 或 11：

- `portable`：双击就能用，不用安装
- `setup`：安装版，打开更快

程序没有代码签名，第一次打开时 Windows 可能会提示“未知发布者”。

## 使用

文件名写成 `编号 - 游戏名 (简) [汉化组].zip`，编号、语言和汉化组就能正确显示，例如 `0001 - 月光城堡 (简) [某某汉化组].zip`。写成别的名字也能玩。

NAS、外地访问、按键和存档的说明见 [使用说明.md](使用说明.md)。

## 从源码运行

需要 Node.js 22 或更新的版本。

```powershell
npm install
npm start
```

测试用 `npm test`，生成 exe 用 `npm run build`，结果在 `dist` 文件夹里。

想用游戏自己的标题画面当封面，可以用 `tools/titles.js` 从你自己的游戏里截图，放到 `src/renderer/titles`。文件名的规则见 `src/main/cover.js`。这个文件夹不会提交到仓库。

## 第三方组件

游戏由 [FCEUmm](https://github.com/libretro/libretro-fceumm) 和 [Nestopia UE](https://github.com/libretro/nestopia) 模拟，界面基于 Electron。全部组件和许可见 [第三方许可.txt](第三方许可.txt) 和 [licenses](licenses)。

游戏名称和商标归各自的权利人所有，本项目和它们没有关系。
