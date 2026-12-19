# mockit-server

宁夏腾云科技有限公司开源的 **OpenAPI 3.x 零配置 Mock HTTP 服务 CLI**，让前后端真正实现并行开发。

## 核心特性

- **零配置启动**：支持本地 `.yaml` / `.yml` / `.json` 文件或远程 OpenAPI URL。
- **智能数据生成**：自动解析 `$ref`、`allOf`、`oneOf`、`enum` 与 `format`（`uuid`、`email`、`date-time`、`uri`），结合字段名启发式生成真实感数据。
- **状态码与延迟模拟**：支持通过请求头 `x-mock-status`（或 `?_status=404`）和 `x-mock-delay` 调试异常与弱网场景。
- **热重载**：默认监听本地 `openapi.yaml` 变更自动刷新路由，无需重启服务。

## 快速开始

```bash
npx mockit-server --spec ./examples/openapi.yaml --port 3000
```

查看已加载的路由列表：

```bash
curl http://127.0.0.1:3000/__mockit/routes
```

模拟 404 或延迟响应：

```bash
curl -H "x-mock-status: 404" -H "x-mock-delay: 200" http://127.0.0.1:3000/api/users/1
```

## 开源协议

本项目基于 [MIT License](LICENSE) 协议开源。
