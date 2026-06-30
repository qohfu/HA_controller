import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { loadConfig } from './config.js';
import { HomeAssistantClient } from './ha-client.js';
import { controlLight, getLightState, listLights } from './tools.js';
import type { LightState } from './types.js';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogEntry = {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  details?: string;
};

const config = loadConfig();
const port = Number(process.env.PORT ?? 3000);
const client = new HomeAssistantClient(config.haUrl, config.haToken);
const maxLogEntries = 500;
const logEntries: LogEntry[] = [];
const levelOrder: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};
const minimumLogLevel = parseLogLevel(config.logLevel);
const allowedLightIds = config.allowedLightIds;
const allowedLightNames = config.allowedLightNames;
const allowedLightSummary = allowedLightIds.length > 0 || allowedLightNames.length > 0
  ? [...allowedLightIds, ...allowedLightNames].join(', ')
  : '未限制';

const originalConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console)
};

function parseLogLevel(value: string): LogLevel {
  const normalized = value.toLowerCase();
  if (normalized === 'debug' || normalized === 'info' || normalized === 'warn' || normalized === 'error') {
    return normalized;
  }
  return 'info';
}

function stringifyDetails(details: unknown): string | undefined {
  if (details === undefined) {
    return undefined;
  }

  if (typeof details === 'string') {
    return details;
  }

  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

function recordLog(level: LogLevel, message: string, details?: unknown): void {
  if (levelOrder[level] < levelOrder[minimumLogLevel]) {
    return;
  }

  const entry: LogEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    message,
    details: stringifyDetails(details)
  };

  logEntries.push(entry);
  if (logEntries.length > maxLogEntries) {
    logEntries.splice(0, logEntries.length - maxLogEntries);
  }
}

function log(level: LogLevel, message: string, details?: unknown): void {
  recordLog(level, message, details);

  const detailText = stringifyDetails(details);
  const output = detailText ? `[${level.toUpperCase()}] ${message} ${detailText}` : `[${level.toUpperCase()}] ${message}`;

  switch (level) {
    case 'debug':
      originalConsole.debug(output);
      break;
    case 'info':
      originalConsole.log(output);
      break;
    case 'warn':
      originalConsole.warn(output);
      break;
    case 'error':
      originalConsole.error(output);
      break;
  }
}

console.log = (...args: unknown[]) => {
  log('info', args.map((value) => String(value)).join(' '));
};
console.warn = (...args: unknown[]) => {
  log('warn', args.map((value) => String(value)).join(' '));
};
console.error = (...args: unknown[]) => {
  log('error', args.map((value) => String(value)).join(' '));
};
console.debug = (...args: unknown[]) => {
  log('debug', args.map((value) => String(value)).join(' '));
};

const server = new Server(
  {
    name: 'ha-mcp-lights',
    version: '0.1.0'
  },
  {
    capabilities: {
      tools: {}
    }
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'list_lights',
      description: '列出 Home Assistant 中所有可控制的灯光实体。',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false
      }
    },
    {
      name: 'get_light_state',
      description: '获取某个灯光实体的当前状态。',
      inputSchema: {
        type: 'object',
        properties: {
          entity_id: {
            type: 'string',
            description: 'Home Assistant 灯光实体 ID，例如 light.living_room 或对应显示名称。'
          }
        },
        required: ['entity_id'],
        additionalProperties: false
      }
    },
    {
      name: 'control_light',
      description: '控制 Home Assistant 中的灯光或灯带。',
      inputSchema: {
        type: 'object',
        properties: {
          entity_id: { type: 'string', description: 'Home Assistant 灯光实体 ID，例如 light.living_room 或对应显示名称。' },
          action: {
            type: 'string',
            enum: ['on', 'off', 'toggle', 'set'],
            description: '控制动作：打开、关闭、切换或设置。'
          },
          brightness_pct: { type: 'number', description: '亮度百分比，范围通常为 1 到 100。' },
          rgb_color: {
            type: 'array',
            items: { type: 'number' },
            minItems: 3,
            maxItems: 3,
            description: 'RGB 颜色数组，例如 [255, 120, 60]。'
          },
          hs_color: {
            type: 'array',
            items: { type: 'number' },
            minItems: 2,
            maxItems: 2,
            description: 'HS 颜色数组，例如 [360, 100]。'
          },
          color_temp_kelvin: { type: 'number', description: '色温，单位开尔文。' },
          effect: { type: 'string', description: '灯光效果名称。' },
          transition: { type: 'number', description: '过渡时间，单位秒。' },
          flash: {
            type: 'string',
            enum: ['short', 'long'],
            description: '闪烁模式：短闪或长闪。'
          }
        },
        required: ['entity_id', 'action'],
        additionalProperties: false
      }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'list_lights': {
        const lights = await listLights(client, allowedLightIds, allowedLightNames);
        return {
          content: [{ type: 'text', text: JSON.stringify(lights, null, 2) }]
        };
      }
      case 'get_light_state': {
        const entityId = String(args?.entity_id ?? '');
        const state = await getLightState(client, entityId, allowedLightIds, allowedLightNames);
        return {
          content: [{ type: 'text', text: JSON.stringify(state, null, 2) }]
        };
      }
      case 'control_light': {
        const entityId = String(args?.entity_id ?? '');
        const action = String(args?.action ?? 'set') as 'on' | 'off' | 'toggle' | 'set';
        const result = await controlLight(client, {
          entity_id: entityId,
          action,
          brightness_pct: typeof args?.brightness_pct === 'number' ? args.brightness_pct : undefined,
          rgb_color: Array.isArray(args?.rgb_color) ? (args.rgb_color as [number, number, number]) : undefined,
          hs_color: Array.isArray(args?.hs_color) ? (args.hs_color as [number, number]) : undefined,
          color_temp_kelvin: typeof args?.color_temp_kelvin === 'number' ? args.color_temp_kelvin : undefined,
          effect: typeof args?.effect === 'string' ? args.effect : undefined,
          transition: typeof args?.transition === 'number' ? args.transition : undefined,
          flash: args?.flash === 'short' || args?.flash === 'long' ? args.flash : undefined
        }, allowedLightIds, allowedLightNames);
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
        };
      }
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: message }, null, 2) }],
      isError: true
    };
  }
});

const transport = new StreamableHTTPServerTransport({
  sessionIdGenerator: undefined,
  enableJsonResponse: true
});

await server.connect(transport);

function renderAdminPage(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>HA MCP Lights 管理台</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b1020;
      --panel: #121a2e;
      --panel-2: #0f1728;
      --text: #e5eefb;
      --muted: #8fa3bf;
      --border: rgba(255, 255, 255, 0.08);
      --accent: #5b8cff;
      --accent-2: #7cf0c8;
      --danger: #ff6b6b;
      --shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(circle at top left, rgba(91, 140, 255, 0.18), transparent 30%),
        radial-gradient(circle at top right, rgba(124, 240, 200, 0.14), transparent 28%),
        var(--bg);
      color: var(--text);
    }
    .wrap {
      max-width: 1280px;
      margin: 0 auto;
      padding: 32px 20px 40px;
    }
    .hero {
      display: flex;
      justify-content: space-between;
      gap: 20px;
      align-items: flex-start;
      margin-bottom: 24px;
    }
    .card {
      background: linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.03));
      border: 1px solid var(--border);
      border-radius: 20px;
      box-shadow: var(--shadow);
      backdrop-filter: blur(8px);
    }
    .hero-main {
      padding: 24px;
      flex: 1;
    }
    .title {
      margin: 0 0 10px;
      font-size: 30px;
      letter-spacing: 0.4px;
    }
    .subtitle {
      margin: 0;
      color: var(--muted);
      line-height: 1.7;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin-top: 16px;
    }
    .stat {
      padding: 14px 16px;
      background: rgba(0, 0, 0, 0.18);
      border: 1px solid var(--border);
      border-radius: 16px;
    }
    .stat .label { color: var(--muted); font-size: 12px; margin-bottom: 8px; }
    .stat .value { font-size: 18px; font-weight: 700; }
    .panel-grid {
      display: grid;
      grid-template-columns: 1.3fr 1fr;
      gap: 18px;
      align-items: start;
    }
    .panel {
      padding: 18px;
    }
    .panel h2 {
      margin: 0 0 12px;
      font-size: 18px;
    }
    .panel p.helper {
      margin: 0 0 14px;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.6;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 14px;
    }
    button {
      appearance: none;
      border: 0;
      border-radius: 12px;
      padding: 10px 14px;
      color: white;
      background: linear-gradient(135deg, var(--accent), #7a5cff);
      cursor: pointer;
      font-weight: 600;
      transition: transform 0.16s ease, opacity 0.16s ease;
    }
    button.secondary {
      background: linear-gradient(135deg, rgba(255,255,255,0.12), rgba(255,255,255,0.06));
      border: 1px solid var(--border);
    }
    button.danger {
      background: linear-gradient(135deg, #ff6b6b, #ff8f6b);
    }
    button:hover { transform: translateY(-1px); }
    button:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }
    pre {
      margin: 0;
      padding: 16px;
      min-height: 520px;
      max-height: 680px;
      overflow: auto;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: #08101f;
      color: #d5e5ff;
      font-size: 12px;
      line-height: 1.6;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 14px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .field label {
      font-size: 12px;
      color: var(--muted);
    }
    .field input, .field select {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: rgba(0, 0, 0, 0.18);
      color: var(--text);
      padding: 10px 12px;
      outline: none;
    }
    .log-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 680px;
      overflow: auto;
      padding-right: 2px;
    }
    .log-item {
      padding: 12px 14px;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: rgba(0, 0, 0, 0.16);
    }
    .log-top {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      align-items: center;
      margin-bottom: 8px;
      font-size: 12px;
    }
    .badge {
      border-radius: 999px;
      padding: 3px 9px;
      font-weight: 700;
      letter-spacing: 0.4px;
    }
    .info { background: rgba(91, 140, 255, 0.18); color: #cfe0ff; }
    .warn { background: rgba(255, 198, 87, 0.16); color: #ffe0a4; }
    .error { background: rgba(255, 107, 107, 0.16); color: #ffb0b0; }
    .debug { background: rgba(124, 240, 200, 0.14); color: #a6f5db; }
    .log-message { margin: 0; white-space: pre-wrap; word-break: break-word; }
    .log-details { margin-top: 8px; color: var(--muted); font-size: 12px; white-space: pre-wrap; word-break: break-word; }
    @media (max-width: 960px) {
      .hero, .panel-grid, .stats, .split { grid-template-columns: 1fr; display: grid; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="hero card">
      <div class="hero-main">
        <h1 class="title">HA MCP Lights 管理台</h1>
        <p class="subtitle">这里可以查看运行日志、清空日志、下载日志，并执行临时测试。测试区支持模拟 LLM 调用 MCP 的真实流程，方便你检查工具调用效果和受限灯光白名单。</p>
        <div class="stats">
          <div class="stat"><div class="label">当前日志数量</div><div class="value" id="logCount">0</div></div>
          <div class="stat"><div class="label">允许控制灯光</div><div class="value" id="allowedCount">0</div></div>
          <div class="stat"><div class="label">最近一次测试</div><div class="value" id="lastTest">未执行</div></div>
          <div class="stat"><div class="label">服务状态</div><div class="value">在线</div></div>
        </div>
      </div>
    </section>

    <section class="panel-grid">
      <div class="panel card">
        <h2>日志管理</h2>
        <p class="helper">支持刷新日志、清空日志和下载日志 JSON 文件。</p>
        <div class="toolbar">
          <button type="button" id="refreshBtn">刷新日志</button>
          <button type="button" class="secondary" id="downloadBtn">下载日志</button>
          <button type="button" class="danger" id="clearBtn">清空日志</button>
        </div>
        <div class="log-list" id="logList"></div>
      </div>

      <div class="panel card">
        <h2>临时测试 / LLM 模拟</h2>
        <p class="helper">你可以在这里模拟 LLM 的 MCP 调用流程：先列出工具，再选择一个工具执行，观察返回结果。</p>

        <div class="split">
          <div class="field">
            <label for="toolSelect">工具</label>
            <select id="toolSelect">
              <option value="list_lights">list_lights</option>
              <option value="get_light_state">get_light_state</option>
              <option value="control_light">control_light</option>
            </select>
          </div>
          <div class="field">
            <label for="entitySelect">灯光实体</label>
            <select id="entitySelect"></select>
          </div>
        </div>

        <div class="split">
          <div class="field">
            <label for="actionSelect">动作</label>
            <select id="actionSelect">
              <option value="on">on</option>
              <option value="off">off</option>
              <option value="toggle">toggle</option>
              <option value="set">set</option>
            </select>
          </div>
          <div class="field">
            <label for="brightnessInput">亮度百分比</label>
            <input id="brightnessInput" type="number" min="1" max="100" placeholder="例如 50" />
          </div>
        </div>

        <div class="split">
          <div class="field">
            <label for="rgbInput">RGB</label>
            <input id="rgbInput" type="text" placeholder="例如 255,120,60" />
          </div>
          <div class="field">
            <label for="hsInput">HS</label>
            <input id="hsInput" type="text" placeholder="例如 360,100" />
          </div>
        </div>

        <div class="split">
          <div class="field">
            <label for="colorTempInput">色温(K)</label>
            <input id="colorTempInput" type="number" placeholder="例如 2700" />
          </div>
          <div class="field">
            <label for="transitionInput">过渡时间(秒)</label>
            <input id="transitionInput" type="number" step="0.1" placeholder="例如 1.5" />
          </div>
        </div>

        <div class="split">
          <div class="field">
            <label for="effectInput">效果</label>
            <input id="effectInput" type="text" placeholder="例如 rainbow" />
          </div>
          <div class="field">
            <label for="flashSelect">闪烁</label>
            <select id="flashSelect">
              <option value="">不使用</option>
              <option value="short">short</option>
              <option value="long">long</option>
            </select>
          </div>
        </div>

        <div class="toolbar">
          <button type="button" id="simulateBtn" onclick="window.runSelectedSimulation && window.runSelectedSimulation()">模拟 LLM 调用</button>
          <button type="button" class="secondary" id="loadToolsBtn" onclick="window.runListLightsTest && window.runListLightsTest()">先执行 list_lights</button>
        </div>

        <pre id="testOutput">等待测试结果…</pre>
      </div>
    </section>
  </div>

  <script>
    var logList = document.getElementById('logList');
    var logCount = document.getElementById('logCount');
    var allowedCount = document.getElementById('allowedCount');
    var lastTest = document.getElementById('lastTest');
    var testOutput = document.getElementById('testOutput');
    var refreshBtn = document.getElementById('refreshBtn');
    var downloadBtn = document.getElementById('downloadBtn');
    var clearBtn = document.getElementById('clearBtn');
    var simulateBtn = document.getElementById('simulateBtn');
    var loadToolsBtn = document.getElementById('loadToolsBtn');
    var toolSelect = document.getElementById('toolSelect');
    var entitySelect = document.getElementById('entitySelect');
    var actionSelect = document.getElementById('actionSelect');
    var brightnessInput = document.getElementById('brightnessInput');
    var rgbInput = document.getElementById('rgbInput');
    var hsInput = document.getElementById('hsInput');
    var colorTempInput = document.getElementById('colorTempInput');
    var transitionInput = document.getElementById('transitionInput');
    var effectInput = document.getElementById('effectInput');
    var flashSelect = document.getElementById('flashSelect');

    var lastLights = [];

    window.onerror = function(message, source, line, column, error) {
      if (testOutput) {
        testOutput.textContent = '页面脚本错误：' + message + '\\n位置：' + source + ':' + line + ':' + column + '\\n' + (error && error.stack ? error.stack : '');
      }
    };

    function escapeHtml(text) {
      return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function renderLogs(logs) {
      logCount.textContent = String(logs.length);
      logList.innerHTML = logs.length
        ? logs.map(function(entry) {
            var details = entry.details ? '<div class="log-details">' + escapeHtml(entry.details) + '</div>' : '';
            return '<article class="log-item">' +
              '<div class="log-top">' +
                '<span class="badge ' + entry.level + '">' + entry.level.toUpperCase() + '</span>' +
                '<span>' + escapeHtml(entry.timestamp) + '</span>' +
              '</div>' +
              '<p class="log-message">' + escapeHtml(entry.message) + '</p>' +
              details +
            '</article>';
          }).join('')
        : '<div class="log-item">暂无日志</div>';
    }

    function renderLights(lights) {
      lastLights = lights || [];
      allowedCount.textContent = String(lastLights.length);
      entitySelect.innerHTML = lastLights.length
        ? lastLights.map(function(light) { return '<option value="' + escapeHtml(light.entity_id) + '">' + escapeHtml(light.friendly_name || light.entity_id) + ' · ' + escapeHtml(light.entity_id) + '</option>'; }).join('')
        : '<option value="">暂无可用灯光</option>';
    }

    function selectEntityByNameOrId(query) {
      var normalized = String(query || '').trim().toLowerCase();
      if (!normalized) {
        return;
      }
      var match = lastLights.find(function(light) { return String(light.entity_id).toLowerCase() === normalized || String(light.friendly_name || '').toLowerCase() === normalized; });
      if (match) {
        entitySelect.value = match.entity_id;
      }
    }

    function parseCsvNumbers(text, expectedLength) {
      if (!text.trim()) {
        return undefined;
      }
      var values = text.split(',').map(function(part) { return Number(part.trim()); }).filter(function(value) { return !Number.isNaN(value); });
      if (expectedLength && values.length !== expectedLength) {
        throw new Error('输入格式不正确');
      }
      return values;
    }

    function buildToolArgs() {
      var entityId = entitySelect.value || '';
      var action = actionSelect.value;
      var brightness = brightnessInput.value ? Number(brightnessInput.value) : undefined;
      var rgb = parseCsvNumbers(rgbInput.value, 3);
      var hs = parseCsvNumbers(hsInput.value, 2);
      var colorTemp = colorTempInput.value ? Number(colorTempInput.value) : undefined;
      var transition = transitionInput.value ? Number(transitionInput.value) : undefined;
      var effect = effectInput.value.trim() || undefined;
      var flash = flashSelect.value || undefined;

      var args = { entity_id: entityId };
      if (toolSelect.value === 'control_light') {
        args.action = action;
        if (brightness !== undefined) args.brightness_pct = brightness;
        if (rgb) args.rgb_color = rgb;
        if (hs) args.hs_color = hs;
        if (colorTemp !== undefined) args.color_temp_kelvin = colorTemp;
        if (effect) args.effect = effect;
        if (transition !== undefined) args.transition = transition;
        if (flash) args.flash = flash;
      }
      return args;
    }

    function buildSimulationInput(toolName) {
      return {
        tool: toolName,
        arguments: buildToolArgs()
      };
    }

    async function loadLogs() {
      var response = await fetch('/admin/api/logs');
      var data = await response.json();
      renderLogs(data.logs || []);
    }

    async function loadLights() {
      testOutput.textContent = '按钮已点击，正在请求 /admin/api/llm-sim ...';
      var response = await fetch('/admin/api/llm-sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: 'list_lights', arguments: {} })
      });
      var data = await response.json();
      if (data.ok && Array.isArray(data.result)) {
        renderLights(data.result);
      } else {
        renderLights([]);
      }
      testOutput.textContent = JSON.stringify(data, null, 2);
      lastTest.textContent = new Date().toLocaleString();
      await loadLogs();
    }

    async function runSimulation(toolName, overrideArgs) {
      var payload = {
        tool: toolName,
        arguments: overrideArgs || buildToolArgs()
      };
      testOutput.textContent = '按钮已点击，正在请求 /admin/api/llm-sim ...\\n\\n' + JSON.stringify(payload, null, 2);
      var response = await fetch('/admin/api/llm-sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      var data = await response.json();
      if (toolName === 'list_lights' && Array.isArray(data.result)) {
        renderLights(data.result);
      }
      if (toolName === 'get_light_state' && payload.arguments && payload.arguments.entity_id) {
        selectEntityByNameOrId(payload.arguments.entity_id);
      }
      lastTest.textContent = new Date().toLocaleString();
      testOutput.textContent = JSON.stringify({ payload, response: data }, null, 2);
      await loadLogs();
    }

    refreshBtn.addEventListener('click', async function() {
      refreshBtn.disabled = true;
      try {
        await loadLogs();
      } finally {
        refreshBtn.disabled = false;
      }
    });

    downloadBtn.addEventListener('click', async function() {
      var response = await fetch('/admin/api/logs');
      var data = await response.json();
      var blob = new Blob([JSON.stringify(data.logs || [], null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'ha-mcp-lights-logs.json';
      a.click();
      URL.revokeObjectURL(url);
    });

    clearBtn.addEventListener('click', async function() {
      clearBtn.disabled = true;
      try {
        await fetch('/admin/api/logs', { method: 'DELETE' });
        await loadLogs();
      } finally {
        clearBtn.disabled = false;
      }
    });

    window.runListLightsTest = async function() {
      loadToolsBtn.disabled = true;
      testOutput.textContent = '按钮已点击：正在模拟 list_lights...';
      try {
        await runSimulation('list_lights', {});
      } catch (error) {
        testOutput.textContent = 'list_lights 执行失败：' + String(error && error.stack ? error.stack : error);
      } finally {
        loadToolsBtn.disabled = false;
      }
    };

    window.runSelectedSimulation = async function() {
      simulateBtn.disabled = true;
      try {
        var toolName = toolSelect.value;
        var payload = buildSimulationInput(toolName);
        testOutput.textContent = '按钮已点击：正在模拟 LLM 调用...\\n\\n' + JSON.stringify(payload, null, 2);
        await runSimulation(toolName, payload.arguments);
      } catch (error) {
        testOutput.textContent = '模拟 LLM 调用失败：' + String(error && error.stack ? error.stack : error);
      } finally {
        simulateBtn.disabled = false;
      }
    };

    loadToolsBtn.addEventListener('click', window.runListLightsTest);
    simulateBtn.addEventListener('click', window.runSelectedSimulation);

    entitySelect.addEventListener('change', function() {
      var selected = lastLights.find(function(light) { return light.entity_id === entitySelect.value; });
      if (selected) {
        testOutput.textContent = JSON.stringify({
          selectedLight: selected,
          tip: '你可以继续选择工具并模拟 LLM 调用。'
        }, null, 2);
      }
    });

    loadLogs().catch(function(error) {
      testOutput.textContent = String(error);
    });
  </script>
</body>
</html>`;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload, null, 2));
}

async function handleAdminTest(): Promise<Record<string, unknown>> {
  const states = await client.getStates();
  const lightCount = states.filter((state) => state.entity_id.startsWith('light.')).length;

  log('info', '临时测试完成', { entityCount: states.length, lightCount });

  return {
    ok: true,
    message: '临时测试执行成功',
    entityCount: states.length,
    lightCount,
    timestamp: new Date().toISOString()
  };
}

function normalizeToolName(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeEntityIdOrName(value: unknown): string {
  return String(value ?? '').trim();
}

async function handleLlmSimulation(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tool = normalizeToolName(body.tool);
  const args = (body.arguments && typeof body.arguments === 'object' ? body.arguments : {}) as Record<string, unknown>;

  log('info', '收到 LLM 模拟调用', { tool, args });

  if (tool === 'list_lights') {
    const lights = await listLights(client, allowedLightIds, allowedLightNames);
    return {
      ok: true,
      tool,
      result: lights,
      context: {
        allowedLightSummary,
        lights
      }
    };
  }

  if (tool === 'get_light_state') {
    const entityId = normalizeEntityIdOrName(args.entity_id);
    const state = await getLightState(client, entityId, allowedLightIds, allowedLightNames);
    return {
      ok: true,
      tool,
      result: state,
      context: {
        allowedLightSummary
      }
    };
  }

  if (tool === 'control_light') {
    const entityId = normalizeEntityIdOrName(args.entity_id);
    const action = String(args.action ?? 'set') as 'on' | 'off' | 'toggle' | 'set';
    const result = await controlLight(client, {
      entity_id: entityId,
      action,
      brightness_pct: typeof args.brightness_pct === 'number' ? args.brightness_pct : undefined,
      rgb_color: Array.isArray(args.rgb_color) ? (args.rgb_color as [number, number, number]) : undefined,
      hs_color: Array.isArray(args.hs_color) ? (args.hs_color as [number, number]) : undefined,
      color_temp_kelvin: typeof args.color_temp_kelvin === 'number' ? args.color_temp_kelvin : undefined,
      effect: typeof args.effect === 'string' ? args.effect : undefined,
      transition: typeof args.transition === 'number' ? args.transition : undefined,
      flash: args.flash === 'short' || args.flash === 'long' ? args.flash : undefined
    }, allowedLightIds, allowedLightNames);
    return {
      ok: true,
      tool,
      result,
      context: {
        allowedLightSummary
      }
    };
  }

  throw new Error(`不支持的模拟工具：${tool}`);
}

const httpServer = createServer(async (req, res) => {
  const url = req.url ? new URL(req.url, `http://${req.headers.host ?? 'localhost'}`) : undefined;

  if (!url) {
    sendJson(res, 400, { error: 'Missing request URL' });
    return;
  }

  log('info', '收到 HTTP 请求', { method: req.method, path: url.pathname });

  if (url.pathname === '/health') {
    sendJson(res, 200, { status: 'ok' });
    return;
  }

  if (url.pathname === '/admin') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(renderAdminPage());
    return;
  }

  if (url.pathname === '/admin/api/logs') {
    if (req.method === 'GET') {
      sendJson(res, 200, { logs: logEntries, allowedLightSummary });
      return;
    }

    if (req.method === 'DELETE') {
      logEntries.length = 0;
      log('info', '日志已清空');
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  if (url.pathname === '/admin/api/llm-sim') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }

    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const body = rawBody ? JSON.parse(rawBody) as Record<string, unknown> : {};
      const result = await handleLlmSimulation(body);
      sendJson(res, 200, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      log('error', 'LLM 模拟失败', message);
      sendJson(res, 500, { ok: false, error: message });
    }
    return;
  }

  if (url.pathname !== '/mcp') {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  try {
    await transport.handleRequest(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    log('error', 'MCP 请求处理失败', message);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
    }
    res.end(JSON.stringify({ error: message }));
  }
});

httpServer.listen(port, '0.0.0.0', () => {
  log('info', 'ha-mcp-lights Streamable HTTP server listening', { port, adminUrl: `http://localhost:${port}/admin`, allowedLights: allowedLightSummary });
});
