import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminAccessCenter from "../../src/renderer/components/AdminAccessCenter.vue";
import type { AdminSessionInfo } from "../../src/shared/privilege";
import { installOrbitApiMock } from "./helpers/orbit-api";

const session = (status: AdminSessionInfo["status"]): AdminSessionInfo => ({
  requestId: "request",
  sessionId: "request",
  connectionId: "server",
  serverName: "生产",
  username: "user",
  host: "test.local",
  port: 22,
  reason: "<script>unsafe</script>",
  source: "mcp",
  status,
  createdAt: Date.now(),
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AI 管理员授权中心", () => {
  it("显示实际目标和第三方来源，点击允许只发送申请 ID", async () => {
    vi.useFakeTimers();
    const { api } = installOrbitApiMock();
    api.admin.list.mockResolvedValue([session("pending")]);
    const wrapper = mount(AdminAccessCenter, { global: { stubs: { teleport: true } } });
    await flushPromises();
    expect(wrapper.text()).toContain("user@test.local");
    expect(wrapper.text()).toContain("第三方 MCP");
    expect(wrapper.find("script").exists()).toBe(false);
    await wrapper
      .findAll("button")
      .find(button => button.text() === "允许")!
      .trigger("click");
    await flushPromises();
    expect(api.admin.approve).toHaveBeenCalledWith("request", undefined);
    wrapper.unmount();
  });

  it("专用密码输入只走 admin IPC，提交后立即清空，取消认证仍可用", async () => {
    vi.useFakeTimers();
    const { api } = installOrbitApiMock();
    api.admin.list.mockResolvedValue([session("pending")]);
    const wrapper = mount(AdminAccessCenter, { global: { stubs: { teleport: true } } });
    await flushPromises();
    api.admin.list.mockResolvedValue([session("password_required")]);
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();
    const field = wrapper.get("input");
    expect(field.attributes("type")).toBe("password");
    await field.setValue("test-only-secret");
    const unresolved = new Promise<undefined>(() => {});
    api.admin.approve.mockReturnValue(unresolved);
    await wrapper.get("form").trigger("submit");
    expect(api.admin.approve).toHaveBeenCalledWith("request", "test-only-secret");
    expect((wrapper.get("input").element as HTMLInputElement).value).toBe("");
    expect(api.ai.chat).not.toHaveBeenCalled();
    expect(api.logger.write).not.toHaveBeenCalled();
    await wrapper
      .findAll("button")
      .find(button => button.text() === "取消")!
      .trigger("click");
    expect(api.admin.close).toHaveBeenCalledWith("request");
    wrapper.unmount();
  });
});
