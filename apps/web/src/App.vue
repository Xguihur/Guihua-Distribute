<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import {
  DEMO_ACTIVITY_ID,
  DEMO_ACTIVITY_TITLE,
  DEMO_USERS,
} from '@guihua/contracts';
import type { ActivityView, MyRegistrationView, PublicUser, RegistrationView } from '@guihua/contracts';
import { ApiError, ApiTimeoutError, api } from './api';
import type { Observation } from './api';

const activityId = DEMO_ACTIVITY_ID;
const users = DEMO_USERS;

const selectedUserId = ref<string>(users[0]?.id ?? '');
const currentUser = ref<PublicUser | null>(null);
const activity = ref<ActivityView | null>(null);
const registration = ref<MyRegistrationView | null>(null);
const lastRegistration = ref<RegistrationView | null>(null);
const observation = reactive<Observation>({ requestId: null, instanceId: null, cache: null });

type StatusKind = 'idle' | 'ok' | 'warn' | 'error' | 'pending';
interface StatusLine {
  kind: StatusKind;
  title: string;
  detail: string;
}

const activityStatus = ref<StatusLine>({
  kind: 'idle',
  title: '等待加载',
  detail: '页面会先读取活动详情，再读取当前身份与报名结果。',
});
const actionStatus = ref<StatusLine>({
  kind: 'idle',
  title: '尚未提交',
  detail: '报名请求的身份只来自服务端 Session，请求体不携带 userId。',
});

const loadingActivity = ref(false);
const submitting = ref(false);
const loadingMine = ref(false);
const resultUnknown = ref(false);

const remaining = computed(() => activity.value?.remaining ?? null);
const isFull = computed(() => remaining.value === 0);
const selectedUser = computed(() => users.find((user) => user.id === selectedUserId.value) ?? null);
const hasRegistration = computed(() => registration.value !== null);

function applyObservation(next: Observation): void {
  observation.requestId = next.requestId;
  observation.instanceId = next.instanceId;
  // 只有公共活动查询会返回 X-Cache；其他请求保留最近一次可观察的缓存状态。
  if (next.cache) {
    observation.cache = next.cache;
  }
}

function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.message}（${error.code}${error.requestId ? ` · ${error.requestId}` : ''}）`;
  }
  if (error instanceof ApiTimeoutError) {
    return '请求超时，结果待查询';
  }
  return error instanceof Error ? error.message : String(error);
}

async function loadActivity(): Promise<void> {
  loadingActivity.value = true;
  activityStatus.value = { kind: 'pending', title: '正在读取活动', detail: '公共查询不依赖登录身份。' };
  try {
    const result = await api.activity(activityId);
    applyObservation(result.observation);
    activity.value = result.data;
    activityStatus.value = {
      kind: 'ok',
      title: '活动已加载',
      detail: `剩余 ${result.data.remaining} / ${result.data.capacity} 个名额`,
    };
  } catch (error) {
    activityStatus.value = {
      kind: 'error',
      title: '活动加载失败',
      detail: `${messageOf(error)}；可以点击刷新重试。`,
    };
  } finally {
    loadingActivity.value = false;
  }
}

async function loadMine(): Promise<void> {
  if (!currentUser.value) {
    registration.value = null;
    return;
  }
  loadingMine.value = true;
  try {
    const result = await api.mine(activityId);
    applyObservation(result.observation);
    registration.value = result.data;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
      currentUser.value = null;
      registration.value = null;
      ElMessage({ message: 'Session 已失效，请重新选择演示身份', type: 'warning' });
    } else {
      ElMessage({ message: `报名结果读取失败：${messageOf(error)}`, type: 'error' });
    }
  } finally {
    loadingMine.value = false;
  }
}

async function restoreSession(): Promise<void> {
  try {
    const result = await api.me();
    applyObservation(result.observation);
    currentUser.value = result.data;
    const matching = users.find((user) => user.id === result.data.id);
    if (matching) {
      selectedUserId.value = matching.id;
    }
    await loadMine();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
      currentUser.value = null;
      return;
    }
    ElMessage({ message: `身份读取失败：${messageOf(error)}`, type: 'error' });
  }
}

async function login(): Promise<void> {
  if (!selectedUser.value) {
    return;
  }
  currentUser.value = null;
  registration.value = null;
  lastRegistration.value = null;
  resultUnknown.value = false;
  actionStatus.value = { kind: 'pending', title: '正在登录', detail: '登录只建立服务端 Session。' };
  try {
    const result = await api.login(selectedUser.value.id);
    applyObservation(result.observation);
    currentUser.value = result.data;
    actionStatus.value = {
      kind: 'ok',
      title: '登录成功',
      detail: `当前身份：${result.data.name}`,
    };
    await loadMine();
  } catch (error) {
    actionStatus.value = {
      kind: 'error',
      title: '登录失败',
      detail: messageOf(error),
    };
  }
}

async function register(): Promise<void> {
  if (!currentUser.value) {
    ElMessage({ message: '请先选择演示身份并登录', type: 'warning' });
    return;
  }
  submitting.value = true;
  resultUnknown.value = false;
  actionStatus.value = { kind: 'pending', title: '正在提交报名', detail: '服务端在同一个事务中扣减名额并创建报名。' };
  try {
    const result = await api.register(activityId);
    applyObservation(result.observation);
    lastRegistration.value = result.data;
    actionStatus.value = result.data.created
      ? { kind: 'ok', title: '报名成功', detail: `报名标识 ${result.data.id}` }
      : { kind: 'warn', title: '已报名，返回原记录', detail: `报名标识 ${result.data.id}` };
    await Promise.all([loadActivity(), loadMine()]);
  } catch (error) {
    if (error instanceof ApiTimeoutError) {
      resultUnknown.value = true;
      actionStatus.value = {
        kind: 'warn',
        title: '结果待查询',
        detail: '客户端超时，服务端可能已经提交。请查询我的报名或重试，不要直接推断失败。',
      };
    } else if (error instanceof ApiError && error.code === 'ACTIVITY_FULL') {
      actionStatus.value = {
        kind: 'warn',
        title: '名额已满',
        detail: '未取得名额；已报名用户仍然可以查看原记录。',
      };
      await loadMine();
    } else if (error instanceof ApiError && error.status === 401) {
      currentUser.value = null;
      registration.value = null;
      actionStatus.value = {
        kind: 'error',
        title: '身份已失效',
        detail: '请重新选择演示身份并登录。',
      };
    } else {
      actionStatus.value = {
        kind: 'error',
        title: '报名失败',
        detail: messageOf(error),
      };
    }
  } finally {
    submitting.value = false;
  }
}

async function queryMine(): Promise<void> {
  await Promise.all([loadActivity(), loadMine()]);
  resultUnknown.value = false;
  ElMessage({ message: '已重新查询活动与我的报名', type: 'success' });
}

onMounted(async () => {
  await loadActivity();
  await restoreSession();
});

const notificationState = computed(() => {
  if (!registration.value) {
    return '尚未报名';
  }
  return registration.value.notification
    ? `模拟通知已送达：${formatTime(registration.value.notification.deliveredAt)}`
    : '暂无送达记录';
});

function formatTime(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString('zh-CN', { hour12: false });
}

const exportObservation = computed(() => ({
  请求标识: observation.requestId ?? '—',
  处理实例: observation.instanceId ?? '—',
  缓存状态: observation.cache ?? '—',
  报名标识: registration.value?.id ?? lastRegistration.value?.id ?? '—',
  通知: registration.value?.notification?.deliveredAt ?? null,
}));
</script>

<template>
  <div class="min-h-screen bg-paper text-ink">
    <main class="mx-auto max-w-content px-6 py-16 sm:px-10 sm:py-24">
      <header class="mb-16 sm:mb-24">
        <p class="text-xs font-semibold uppercase tracking-[0.24em] text-muted">Guihua Distribute</p>
        <h1 class="mt-6 text-4xl font-bold leading-tight sm:text-5xl">报名实验室</h1>
        <p class="mt-6 max-w-2xl text-base leading-7 text-muted">
          一场 50 名额的活动。默认运行完整版本：两个相同 API、共享 Session、Redis 读缓存与 RabbitMQ 异步通知。
          先体验报名，再按折叠区的实验指南观察数据库、多实例与消息的边界。
        </p>
      </header>

      <section class="mb-16 grid grid-cols-1 gap-8 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted">01 · 演示身份</p>
          <h2 class="mt-3 text-2xl font-bold">当前用户</h2>
          <p class="mt-3 text-sm text-muted">
            演示登录只接受预置身份。Cookie 为 HttpOnly Session，报名身份只来自服务端。
          </p>
          <p v-if="currentUser" class="mt-6 text-lg font-semibold">
            {{ currentUser.name }}
            <span class="mono break-value ml-2 text-xs font-normal text-muted">{{ currentUser.id }}</span>
          </p>
          <p v-else class="mt-6 text-lg text-muted">未登录</p>
        </div>

        <div class="flex w-full flex-col gap-3 sm:w-80">
          <el-select v-model="selectedUserId" placeholder="选择预置用户" class="w-full">
            <el-option v-for="user in users" :key="user.id" :label="user.name" :value="user.id" />
          </el-select>
          <el-button type="primary" class="w-full" @click="login">演示登录</el-button>
        </div>
      </section>

      <section class="mb-16 border-t border-line pt-10">
        <div class="grid grid-cols-1 gap-8 sm:grid-cols-[1fr_auto] sm:items-start">
          <div>
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted">02 · 活动</p>
            <h2 class="mt-3 text-2xl font-bold">{{ activity?.title ?? DEMO_ACTIVITY_TITLE }}</h2>
            <div class="mt-8 flex items-end gap-10">
              <div>
                <p class="text-xs font-medium uppercase tracking-[0.16em] text-muted">剩余名额</p>
                <p class="mt-1 text-5xl font-bold leading-none">
                  {{ remaining ?? '—' }}
                  <span class="text-base font-normal text-muted">/ {{ activity?.capacity ?? 50 }}</span>
                </p>
              </div>
              <div>
                <p class="text-xs font-medium uppercase tracking-[0.16em] text-muted">读取状态</p>
                <p class="mt-2 font-semibold">{{ activityStatus.title }}</p>
                <p class="mt-1 text-sm text-muted">{{ activityStatus.detail }}</p>
              </div>
            </div>
          </div>

          <div class="flex w-full flex-col gap-3 sm:w-64">
            <el-button
              type="primary"
              size="large"
              :loading="submitting"
              :disabled="!currentUser || submitting || isFull"
              @click="register"
            >
              {{ isFull ? '名额已满' : submitting ? '正在提交' : '报名参加' }}
            </el-button>
            <p class="text-xs text-muted">
              满员时按钮禁用只是体验保护；重复请求与并发仍由数据库保证。
            </p>
            <el-button :loading="loadingActivity" @click="loadActivity">刷新活动</el-button>
          </div>
        </div>

        <div
          class="mt-8 border-l-2 pl-4"
          :class="{
            'border-ink': actionStatus.kind === 'ok',
            'border-muted': actionStatus.kind === 'warn' || actionStatus.kind === 'pending',
            'border-line': actionStatus.kind === 'idle' || actionStatus.kind === 'error',
          }"
        >
          <p class="font-semibold">{{ actionStatus.title }}</p>
          <p class="mt-1 text-sm text-muted">{{ actionStatus.detail }}</p>
          <div v-if="resultUnknown" class="mt-3 flex gap-3">
            <el-button size="small" @click="queryMine">查询我的报名</el-button>
            <el-button size="small" type="primary" @click="register">重试提交</el-button>
          </div>
        </div>
      </section>

      <section class="mb-16 border-t border-line pt-10">
        <div class="grid grid-cols-1 gap-8 sm:grid-cols-2">
          <div>
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted">03 · 我的报名</p>
            <h2 class="mt-3 text-2xl font-bold">报名结果</h2>

            <div v-if="loadingMine" class="mt-6 text-sm text-muted">正在查询……</div>
            <div v-else-if="!currentUser" class="mt-6 text-sm text-muted">登录后显示当前身份的报名。</div>
            <div v-else-if="!hasRegistration" class="mt-6 text-sm text-muted">
              当前身份尚未报名。名额是查询快照，最终结果以提交时数据库为准。
            </div>
            <dl v-else class="mt-6 space-y-4 text-sm">
              <div>
                <dt class="text-muted">报名标识</dt>
                <dd class="mono break-value mt-1 font-medium">{{ registration?.id }}</dd>
              </div>
              <div>
                <dt class="text-muted">报名时间</dt>
                <dd class="mt-1 font-medium">{{ formatTime(registration?.createdAt) }}</dd>
              </div>
              <div>
                <dt class="text-muted">通知状态</dt>
                <dd class="mt-1 font-semibold">{{ notificationState }}</dd>
                <dd class="mt-1 text-xs text-muted">
                  没有送达记录只表示当前查不到通知，可能等待消费或发生发布失败；不能据此宣称消息已入队。
                </dd>
              </div>
            </dl>
          </div>

          <div class="sm:pl-10 sm:border-l sm:border-line">
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted">刷新</p>
            <h2 class="mt-3 text-2xl font-bold">重新查询</h2>
            <p class="mt-6 text-sm leading-6 text-muted">
              通知状态由用户主动刷新查询，不引入 WebSocket、SSE 或轮询框架。
              报名后刷新一次活动与我的报名即可看到最新结果。
            </p>
            <el-button class="mt-6" :loading="loadingMine" @click="queryMine">刷新活动与我的报名</el-button>
          </div>
        </div>
      </section>

      <section class="mb-16 border-t border-line pt-10">
        <p class="text-xs font-semibold uppercase tracking-[0.2em] text-muted">04 · 实验观察（折叠）</p>
        <h2 class="mt-3 text-2xl font-bold">请求与状态</h2>

        <el-collapse class="mt-6">
          <el-collapse-item title="最近一次请求的观察信息" name="observation">
            <dl class="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div v-for="(value, key) in exportObservation" :key="key">
                <dt class="text-muted">{{ key }}</dt>
                <dd class="mono break-value mt-1">{{ value ?? '—' }}</dd>
              </div>
            </dl>
            <p class="mt-4 text-xs text-muted">
              请求标识与处理实例来自响应头 X-Request-Id、X-Instance-Id；缓存状态来自 X-Cache。
              数据库写入、消息发布与重投递证据在实验日志、RabbitMQ 管理界面与集成测试输出中查询。
            </p>
          </el-collapse-item>

          <el-collapse-item title="实验指南：看到的现象、步骤、预期与恢复" name="experiments">
            <div class="space-y-6 text-sm leading-6">
              <div>
                <p class="font-semibold">E1 并发与幂等</p>
                <p class="text-muted">
                  运行 <span class="mono">pnpm experiment:concurrency</span>（或对应的集成用例），观察同一用户重复提交与
                  100 人抢 50 名额后的数据库不变量：报名数 + remaining 始终等于 capacity。
                </p>
              </div>
              <div>
                <p class="font-semibold">E2 实例与身份</p>
                <p class="text-muted">
                  连续刷新活动观察 X-Instance-Id 在 A/B 之间轮换。内存 Session 模式下在 A 登录后由 B 处理会返回 401；
                  恢复默认 Redis 模式后，同一 Cookie 在 A/B 都有效。对应 S03/S04 用例。
                </p>
              </div>
              <div>
                <p class="font-semibold">E3 缓存</p>
                <p class="text-muted">
                  连续两次查询活动：第一次 X-Cache=MISS，第二次 HIT；报名成功后缓存被删除并回源。
                  注入删除失败时可观察旧快照在 5 秒 TTL 内保留，但报名仍以数据库为准。对应 S05。
                </p>
              </div>
              <div>
                <p class="font-semibold">E4 通知</p>
                <p class="text-muted">
                  暂停 Worker 后报名，消息在 RabbitMQ 积压；恢复 Worker 后生成通知。重复投递与同一报名的不同 eventId
                  由两个唯一约束去重，只保留一条通知。对应 S06-C01/C02/F01/F02。
                </p>
              </div>
              <div>
                <p class="font-semibold">E5 漏发窗口（已知教学限制）</p>
                <p class="text-muted">
                  在发布前停止 RabbitMQ 后报名：报名 201 并已落库，发布失败写入日志，notification 保持 null。
                  恢复队列只服务后续事件，不保证补发历史失败事件；阶段 07 才用 Outbox 消除该窗口。
                </p>
              </div>
              <div>
                <p class="font-semibold">恢复方式</p>
                <p class="text-muted">
                  故障实验只操作本项目的 Compose project 或本机服务，并在 finally 中恢复。
                  数据重置脚本要求显式实验标识，只清理独立实验库与测试命名空间。
                </p>
              </div>
            </div>
          </el-collapse-item>

          <el-collapse-item title="技术职责说明" name="responsibilities">
            <ul class="space-y-3 text-sm leading-6 text-muted">
              <li>
                <span class="font-semibold text-ink">PostgreSQL</span>：条件扣减与报名插入位于同一事务，
                (activity_id, user_id) 唯一约束和名额 CHECK 保证并发与幂等。
              </li>
              <li>
                <span class="font-semibold text-ink">Nginx + API A/B</span>：同一份代码运行两个实例，轮询分发，
                响应头暴露实例标识；不使用粘性会话。
              </li>
              <li>
                <span class="font-semibold text-ink">Redis Session</span>：两个实例共享签名密钥与键前缀；
                存储不可用时返回 503，不退化为内存身份。
              </li>
              <li>
                <span class="font-semibold text-ink">Redis 缓存</span>：Cache Aside，只缓存公共活动详情；
                报名提交后失效，失效失败不撤销报名。
              </li>
              <li>
                <span class="font-semibold text-ink">RabbitMQ + Worker</span>：持久队列与发布确认；Worker 写通知事务提交后
                才 ACK，固定延迟重试最多三次，持续失败进失败队列。
              </li>
            </ul>
          </el-collapse-item>
        </el-collapse>
      </section>

      <footer class="border-t border-line pt-8 text-xs text-muted">
        <p>
          阶段 01-06 合并交付：报名闭环、并发幂等、双实例、共享 Session、缓存与异步通知。
          阶段 07 的可靠投递不在此版本内；漏发窗口与内存 Session 限制是明确保留的教学边界。
        </p>
        <p class="mt-2">
          活动标识 <span class="mono">{{ activityId }}</span> ·
          验证状态与运行命令见仓库 <span class="mono">spec/</span> 与 <span class="mono">docs/</span>。
        </p>
      </footer>
    </main>
  </div>
</template>
