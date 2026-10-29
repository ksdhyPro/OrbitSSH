import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { defaultAppSettings } from "../../dist-electron/shared/settings.js";

// 仅替换系统存储，验证真实设置归一化与旧版布局迁移，不读写用户配置。
mock.module("electron", { namedExports: { safeStorage: {} } });
mock.module("electron-store", { defaultExport: class {} });
mock.module(new URL("../../dist-electron/main/storage/cached-store.js", import.meta.url).href, {
  namedExports: {
    CachedStore: class {
      data = { settings: structuredClone(defaultAppSettings), aiApiKeys: {} };
      get(key) {
        return structuredClone(this.data[key]);
      }
      set(key, value) {
        this.data[key] = structuredClone(value);
      }
    },
  },
});

const { saveSettings, getSettings } =
  await import("../../dist-electron/main/storage/settings-store.js");

test("旧版普通和 AI 模式分别迁移到侧栏和主工作区，两种模式都可使用 AI", () => {
  for (const enabled of [false, true]) {
    const settings = structuredClone(defaultAppSettings);
    delete settings.ai.workspace;
    settings.ai.enabled = enabled;
    const saved = saveSettings(settings);
    assert.equal(saved.ai.workspace, enabled);
    assert.equal(saved.ai.enabled, true);
    assert.deepEqual(getSettings().ai, saved.ai);
  }
});

test("新版布局选择独立保存，不影响 AI 模型和权限", () => {
  const settings = structuredClone(defaultAppSettings);
  settings.ai.workspace = true;
  settings.ai.allowCrossServerOperations = true;
  saveSettings(settings);
  const next = getSettings();
  next.ai.workspace = false;
  const saved = saveSettings(next);
  assert.equal(saved.ai.workspace, false);
  assert.equal(saved.ai.enabled, true);
  assert.equal(saved.ai.allowCrossServerOperations, true);
  assert.equal(saved.ai.allowMcpAccess, false);
});
