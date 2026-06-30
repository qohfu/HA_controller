# HA MCP Lights

这是一个基于 **TypeScript + MCP + Home Assistant** 的灯光控制服务。

它会把 Home Assistant 的灯光能力封装成 3 个 MCP 工具，供支持 MCP 的客户端调用，同时提供一个网页管理台用于日志管理和临时测试。

---

## 项目现状

当前项目已经实现了：

- MCP 服务（Streamable HTTP）
- Home Assistant API 接入
- 3 个灯光工具
- 运行日志记录
- 网页管理台
- 日志管理
- 临时测试
- 模拟 LLM 接入 MCP 的调用流程
- 灯光白名单控制
- Docker 部署

---

## 已暴露的 MCP 工具

项目对外只暴露这 3 个工具：

- `list_lights`
- `get_light_state`
- `control_light`

### `list_lights`

列出当前允许控制的灯光实体。

返回内容包含常见的灯光状态信息，例如：

- `entity_id`
- `friendly_name`
- `state`
- `area_id`
- `device_id`
- `brightness`
- `brightness_pct`
- `color_mode`
- `supported_color_modes`
- `hs_color`
- `rgb_color`
- `color_temp_kelvin`
- `effect`
- `effect_list`

### `get_light_state`

获取某个灯光实体的当前状态。

输入参数：

- `entity_id`

### `control_light`

控制灯光或灯带。

支持动作：

- `on`
- `off`
- `toggle`
- `set`

支持参数：

- `brightness_pct`
- `rgb_color`
- `hs_color`
- `color_temp_kelvin`
- `effect`
- `transition`
- `flash`

---

## 当前控制范围

为了避免误操作，项目现在只允许控制白名单中的灯光。

默认白名单如下：

### 按实体 ID 白名单

- `light.smart_dimmable_light_a2`
- `light.smart_dimmable_light_a2_2`
- `light.xiaomi_smart_wall_switch_2_gang`
- `light.xiaomi_smart_wall_switch_2_gang_2`

### 按显示名称白名单

- `Smart Dimmable Light A2`
- `Smart Dimmable Light A2 2`
- `Xiaomi Smart Wall Switch (2 Gang)`
- `Xiaomi Smart Wall Switch (2 Gang)2`

如果你的 Home Assistant 中名称或实体 ID 不一样，请以实际值为准，并修改 `.env` 配置。

> 说明：目前 `list_lights`、`get_light_state`、`control_light` 都只会作用于白名单内的灯光。

---

## Home Assistant Token 是什么

Home Assistant 的 `HA_TOKEN` 指的是 **Long-Lived Access Token**。

它的用途是让后端服务代表你调用 Home Assistant API。

### 它会被用来做什么

- 获取实体状态
- 查询灯光状态
- 调用灯光服务

### 不建议做的事

- 不要把 token 写死在代码里
- 不要提交到 Git 仓库
- 不要暴露给前端页面
- 不要让 LLM 直接拿到 token

---

## 环境变量

建议配置如下：

```bash
HA_URL=http://homeassistant.local:8123
HA_TOKEN=your_long_lived_access_token
PORT=3000
LOG_LEVEL=info
ALLOWED_LIGHTS=light.smart_dimmable_light_a2,light.smart_dimmable_light_a2_2,light.xiaomi_smart_wall_switch_2_gang,light.xiaomi_smart_wall_switch_2_gang_2
ALLOWED_LIGHT_NAMES=Smart Dimmable Light A2,Smart Dimmable Light A2 2,Xiaomi Smart Wall Switch (2 Gang),Xiaomi Smart Wall Switch (2 Gang)2
```

### 变量说明

- `HA_URL`：Home Assistant 地址
- `HA_TOKEN`：长效访问令牌
- `PORT`：服务监听端口，默认 `3000`
- `LOG_LEVEL`：日志级别，默认 `info`
- `ALLOWED_LIGHTS`：允许控制的实体 ID 列表，逗号分隔
- `ALLOWED_LIGHT_NAMES`：允许控制的显示名称列表，逗号分隔

---

## 项目结构

```text
ha-mcp-lights/
  src/
    index.ts
    config.ts
    ha-client.ts
    tools.ts
    types.ts
  Dockerfile
  docker-compose.yml
  package.json
  pnpm-workspace.yaml
  tsconfig.json
  .env.example
  README.md
```

---

## 网页管理台

项目内置了一个管理页面，用于调试和临时测试。

### 地址

- 管理页：`http://localhost:3000/admin`
- 健康检查：`http://localhost:3000/health`
- MCP 入口：`http://localhost:3000/mcp`

### 管理台功能

#### 1. 日志管理

支持：

- 查看日志
- 刷新日志
- 清空日志
- 下载日志 JSON 文件

#### 2. 临时测试

支持执行一次临时测试，检查 Home Assistant 连接和灯具数量。

#### 3. 模拟 LLM 调用 MCP

测试页面可以模拟 LLM 的实际调用方式，方便排查问题：

- 先执行 `list_lights`
- 再选择 `get_light_state`
- 或执行 `control_light`

这样你可以直接看到请求参数和返回结果。

---

## Home Assistant API 调用方式

### 查询所有实体状态

```http
GET /api/states
Authorization: Bearer <HA_TOKEN>
```

### 查询某个实体状态

```http
GET /api/states/light.xxx
Authorization: Bearer <HA_TOKEN>
```

### 开灯

```http
POST /api/services/light/turn_on
Authorization: Bearer <HA_TOKEN>
Content-Type: application/json

{
  "entity_id": "light.xxx"
}
```

### 关灯

```http
POST /api/services/light/turn_off
Authorization: Bearer <HA_TOKEN>
Content-Type: application/json

{
  "entity_id": "light.xxx"
}
```

### 切换灯光

```http
POST /api/services/light/toggle
Authorization: Bearer <HA_TOKEN>
Content-Type: application/json

{
  "entity_id": "light.xxx"
}
```

---

## 部署方式

### 本地开发

```bash
pnpm install
pnpm dev
```

### 构建

```bash
pnpm build
```

### 启动构建产物

```bash
pnpm start
```

### Docker 启动

```bash
pnpm docker:dev
```

如果你需要更换 Docker 基础镜像，可以通过环境变量指定：

```bash
NODE_IMAGE=你的镜像地址 pnpm docker:dev
```

---

## 开发目标

这个项目的目标是：

1. 让 LLM 通过 MCP 安全地控制 Home Assistant 灯光
2. 只开放必要工具，减少误操作风险
3. 通过白名单限制可控制范围
4. 通过管理台方便调试、排错和临时测试

---

## 风险提示

### 1. 误操作

LLM 可能会误选实体或误执行命令，所以项目采用了白名单控制。

### 2. 实体名称不一致

Home Assistant 中显示名称和实体 ID 可能和你预期的不一样，务必以实际数据为准。

### 3. Token 安全

`HA_TOKEN` 属于敏感信息，必须妥善保存。

---

## 推荐的排查顺序

如果你遇到问题，建议按这个顺序检查：

1. `HA_URL` 是否正确
2. `HA_TOKEN` 是否有效
3. 白名单中的实体名称是否和 Home Assistant 一致
4. `/health` 是否正常
5. `/admin` 页面是否能打开
6. `list_lights` 是否能返回灯具

---

## 后续可扩展方向

后面还可以继续加：

- 参数校验
- 更细的灯具能力判断
- 更完整的日志筛选
- 日志持久化
- 管理页鉴权
- 更多设备类型工具

---

## `.env.example`

建议把配置写成：

```bash
HA_URL=http://homeassistant.local:8123
HA_TOKEN=your_long_lived_access_token
PORT=3000
LOG_LEVEL=info
ALLOWED_LIGHTS=light.smart_dimmable_light_a2,light.smart_dimmable_light_a2_2,light.xiaomi_smart_wall_switch_2_gang,light.xiaomi_smart_wall_switch_2_gang_2
ALLOWED_LIGHT_NAMES=Smart Dimmable Light A2,Smart Dimmable Light A2 2,Xiaomi Smart Wall Switch (2 Gang),Xiaomi Smart Wall Switch (2 Gang)2
```

---

## 简单总结

这是一个把 Home Assistant 灯光能力封装成 MCP 工具的服务，并带有一个可用于日志管理和 LLM 调试的网页后台。

如果你想要，我下一步可以继续帮你把 README 再整理成更适合对外发布的版本，比如：

- 更简洁的开源项目说明
- 更偏“安装部署”文档
- 更偏“开发者接口说明”文档
