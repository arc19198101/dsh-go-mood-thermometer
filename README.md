# dsh-go-mood-thermometer

dsh-go 手机原生「心情温度计」：一个安静的自我观察者。每天记一次心情（0–100 的温度），
状态条看连续打卡，面板里看趋势曲线、分布、喝水记录和记账，还能切换时间段查看
输入 / 缓存命中 / 输出的 Token 用量与占比。

## 安装

```sh
dsh plugin --profile web add github:arc19198101/dsh-go-mood-thermometer
```

安装后打开 App；如果没出现，到「引擎」页重启一次引擎。

## 在哪看

- 输入框上方的「心情」胶囊 → 记录今日心情。
- 输入框上方的状态条 → 连续打卡与今日温度。
- 对话详情 / 「全部功能」里：心情记录、Token 用量、今日喝水、记账。

## 数据

- `data/moods.json`：每天的心情分数与备注。
- `data/tokens.json`：自己按天记录的 token 账本。
- `data/book.json`：记账流水。
- `data/` 是个人数据，已在 `.gitignore` 里排除，不会进入仓库。

## License

MIT
