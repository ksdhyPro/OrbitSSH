<script setup lang="ts">
import { storeToRefs } from "pinia";
import { useAiStore } from "../stores/useAiStore";
import { useSidebarStore } from "../stores/useSidebarStore";

defineProps<{ workspace: boolean }>();
const { isPanelOpen } = storeToRefs(useAiStore());
const sidebarStore = useSidebarStore();
const { isResizingAiPanel } = storeToRefs(sidebarStore);

function startResize(event: MouseEvent): void {
  if (!isPanelOpen.value) return;
  // 分隔条位于内容区内，按父容器实际右边界计算宽度。
  const contentShell = (event.currentTarget as HTMLElement).parentElement!;
  sidebarStore.startAiPanelResize(event, contentShell.getBoundingClientRect().right);
}
</script>

<template>
  <div
    v-if="!workspace"
    :class="['ai-panel-resizer', { active: isResizingAiPanel, collapsed: !isPanelOpen }]"
    role="separator"
    aria-orientation="vertical"
    aria-label="调整 AI 面板宽度"
    @mousedown="startResize"
  ></div>
  <!-- 固定保留挂载点，让同一个 AI 面板在两种布局间移动。 -->
  <div id="ai-sidebar-host" class="ai-sidebar-host"></div>
</template>
