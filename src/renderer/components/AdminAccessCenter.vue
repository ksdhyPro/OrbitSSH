<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { AdminSessionInfo } from "../../shared/privilege";
import AppDialog from "./AppDialog.vue";

const sessions = ref<AdminSessionInfo[]>([]);
const open = ref(false);
const password = ref("");
const passwordRequestId = ref("");
const error = ref("");
const submitting = ref(false);
const active = computed(() =>
  sessions.value.filter(item =>
    ["pending", "authenticating", "password_required", "ready", "busy"].includes(item.status),
  ),
);
const pending = computed(() =>
  active.value.find(item => item.status === "pending" || item.status === "password_required"),
);
const labels: Record<AdminSessionInfo["status"], string> = {
  pending: "等待允许",
  authenticating: "正在认证",
  password_required: "需要 sudo 密码",
  ready: "管理员权限已开启",
  busy: "管理员命令执行中",
  denied: "已拒绝",
  expired: "申请已过期",
  failed: "认证失败",
  closed: "执行入口已关闭",
  disconnected: "已断开连接",
};
let timer: ReturnType<typeof setInterval> | undefined;
let disposed = false;
let refreshing = false;
const seen = new Set<string>();

async function refresh(): Promise<void> {
  if (refreshing || !window.orbitSSH?.admin) return;
  refreshing = true;
  try {
    const list = await window.orbitSSH.admin.list();
    if (disposed) return;
    sessions.value = list;
    for (const session of list) {
      if (!seen.has(session.requestId) && session.status === "pending") open.value = true;
      seen.add(session.requestId);
    }
  } catch {
    error.value = "无法读取授权状态";
  } finally {
    refreshing = false;
  }
}

watch(
  () => pending.value?.requestId,
  () => {
    password.value = "";
    passwordRequestId.value = pending.value?.requestId ?? "";
  },
);

async function approve(item: AdminSessionInfo): Promise<void> {
  if (submitting.value) return;
  submitting.value = true;
  error.value = "";
  const credential =
    item.status === "password_required" && passwordRequestId.value === item.requestId
      ? password.value
      : undefined;
  password.value = "";
  try {
    await window.orbitSSH.admin.approve(item.requestId, credential);
  } catch {
    error.value = "申请已失效或无法完成认证，请重新申请";
  } finally {
    submitting.value = false;
    await refresh();
  }
}

async function closeSession(id: string): Promise<void> {
  password.value = "";
  try {
    await window.orbitSSH.admin.close(id);
  } catch {
    error.value = "无法关闭，请检查连接状态";
  }
  await refresh();
}

function hide(): void {
  password.value = "";
  open.value = false;
}
onMounted(() => {
  void refresh();
  timer = setInterval(() => void refresh(), 1000);
});
onUnmounted(() => {
  disposed = true;
  clearInterval(timer);
  password.value = "";
});
</script>

<template>
  <button
    v-if="sessions.length"
    class="admin-access-toggle btn btn-ghost"
    type="button"
    @click="open = true"
  >
    AI 管理员权限 · {{ active.length }}
  </button>
  <AppDialog v-if="open" title="AI 管理员权限" width="medium" @close="hide">
    <p>允许后，AI 可在独立后台会话中以 root 执行命令，直到撤销或断开连接。当前终端不受占用。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <section
      v-for="item in sessions.slice().reverse()"
      :key="item.requestId"
      class="admin-access-card"
    >
      <strong>{{ item.serverName }} · {{ item.username }}@{{ item.host }}:{{ item.port }}</strong>
      <p>{{ item.source === "builtin" ? "内置 AI" : "第三方 MCP" }} · {{ labels[item.status] }}</p>
      <p class="admin-access-reason">{{ item.reason }}</p>
      <p v-if="item.error" role="alert">{{ item.error }}</p>
      <form
        v-if="item.status === 'password_required' && pending?.requestId === item.requestId"
        @submit.prevent="approve(item)"
      >
        <label :for="`sudo-password-${item.requestId}`"
          >sudo 密码（仅交给客户端，不发送给 AI，不保存）</label
        >
        <input
          :id="`sudo-password-${item.requestId}`"
          v-model="password"
          type="password"
          autocomplete="off"
          spellcheck="false"
          :disabled="submitting"
        />
        <button type="submit" class="btn btn-primary" :disabled="submitting || !password">
          确认密码
        </button>
      </form>
      <footer class="dialog-actions">
        <button
          v-if="item.status === 'pending'"
          type="button"
          class="btn btn-primary"
          :disabled="submitting"
          @click="approve(item)"
        >
          允许
        </button>
        <button
          v-if="active.some(session => session.sessionId === item.sessionId)"
          type="button"
          class="btn btn-ghost"
          @click="closeSession(item.sessionId)"
        >
          {{
            item.status === "pending"
              ? "拒绝"
              : item.status === "ready" || item.status === "busy"
                ? "撤销"
                : "取消"
          }}
        </button>
      </footer>
    </section>
  </AppDialog>
</template>

<style scoped>
.admin-access-toggle {
  position: fixed;
  right: 18px;
  bottom: 12px;
  z-index: 30;
  background: var(--bg-panel, #252830);
}
.admin-access-card {
  padding: 14px 0;
  border-bottom: 1px solid var(--border-color, #555);
}
.admin-access-reason {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
input {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 8px;
  margin: 8px 0;
}
</style>
