# 知伴 · Zhiban

A research prototype for reviewing lab trends in systemic juvenile idiopathic arthritis (sJIA) and exploring published macrophage activation syndrome (MAS) criteria. It connects observations, units and dates to the evidence used in a comparison.

**Educational prototype.** The output has no clinical validation. Do not use it for diagnosis, treatment decisions or emergency triage. Use synthetic examples only.

## Verify without patient data

Use Node.js 24 with built-in SQLite support. The automated checks run on synthetic observations and temporary databases.

```sh
cd standalone
npm ci
npm run check
npm test
npm run build
```

The [tests](standalone/tests/monitoring.test.mjs) cover boundary values, inconsistent dates, conflicting observations and unit handling.

## Explore locally

在 `standalone/` 中将 [环境变量模板](standalone/.env.example) 复制到本地 `.env`，根据实际使用的功能配置服务，再运行 `npm run dev`。默认地址为 [127.0.0.1:4318](http://127.0.0.1:4318/)。文档读取工具还需要 [Python 依赖](standalone/requirements.txt)。外部模型可能接收提交的内容，请勿上传真实病历、检验单或身份信息。

| Path | Purpose |
| --- | --- |
| [standalone](standalone/) | React interface, local Node server and trend monitoring |
| [Criteria](standalone/server/mas-criteria.mjs) | Comparison logic and exclusions |
| [Knowledge manifest](standalone/knowledge/manifest.json) | Reference documents used by the prototype |
| [Streamlit prototype](streamlit-prototype/) | Earlier Python exploration, separate from the main application |
