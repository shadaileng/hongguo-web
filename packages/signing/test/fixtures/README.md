# V5 签名合成向量

来源：`N3urda/hongguoTV`（GPL-3.0-only）固定提交
`18c37c2afd0567520135abcae312352542f09083` 的公开合成测试数据，经
`jackotom/hongguo-drama` 的 `src/native/fixtures/playback-v5-vectors/` 转载。

- `signing-v5-f13.json`：32 组时间戳轮换向量
- `signing-v5-carrier.json`：4 组 carrier 分组密码向量

向量不含用户身份、会话、真实媒体 URL 或账号凭据，仅用于离线验证签名移植正确性。
移植代码与本项目一致，以 GPL-3.0-only 发布。
