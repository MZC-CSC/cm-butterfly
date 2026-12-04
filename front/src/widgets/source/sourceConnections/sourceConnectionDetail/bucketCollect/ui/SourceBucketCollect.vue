<script setup lang="ts">
import { PButton, PStatus } from '@cloudforet-test/mirinae';
import { computed, reactive, watch } from 'vue';
import {
  bucketUnreadItems,
  bucketUnreadItemsMessage,
  getBucketMeta,
  getRefinedBucket,
} from '@/entities/objectStorage/api';
import type {
  ISourceBucket,
  ISourceObjectStorage,
} from '@/entities/objectStorage/model/types';
import MetaViewer from '@/widgets/source/sourceConnections/sourceConnectionDetail/metaViewer/ui/MetaViewer.vue';
import { formatBytes } from '@/widgets/models/objectStorageBuckets/model/format';
import { showInfoMessage, toErrorMessage } from '@/shared/utils';

/**
 * Information of a bucket connection: a bucket of a cloud account, or a bucket a MinIO source
 * service reads over S3. A bucket has no host or port of its own, so this shows the bucket and
 * what was collected from it in place of the server fields.
 *
 * Buckets are collected per source service only: cm-honeybee collects them with import/bucket
 * on the group and has no bucket collect for a single connection. So this tab does not collect;
 * it reads what the last Collect Object Storage on the source service gave for this bucket
 * (bucket/refined, per connection), and Save as Source Model opens the collect viewer on it.
 */
interface IProps {
  sourceGroupId: string;
  connectionId: string;
  connectionName: string;
  description: string;
  bucketName: string;
  providerName?: string;
  regionName?: string;
  /** Set for a MinIO connection: where the bucket is read from. */
  endpoint?: string;
  prefix?: string;
}
const props = defineProps<IProps>();

const state = reactive({
  status: '' as '' | 'success' | 'none' | 'failed',
  message: '',
  saveOpen: false,
  meta: null as any,
  bucket: null as ISourceBucket | null,
  sourceCloud: undefined as ISourceObjectStorage['sourceCloud'],
  loading: false,
});

const statusView = computed(() => {
  if (state.status === 'success') return { theme: 'green', text: 'Collected' };
  if (state.status === 'failed') return { theme: 'red', text: 'Failed' };
  return { theme: 'gray', text: 'Not collected' };
});

/*
  What was collected for this bucket. cm-honeybee answers an error when nothing was collected
  for the connection yet; that is shown as not collected with its reason, not as a failure of
  the screen. Loaded again whenever another connection is shown.
*/
async function loadCollected() {
  const connId = props.connectionId;
  state.status = '';
  state.message = '';
  state.meta = null;
  state.bucket = null;
  state.loading = true;
  try {
    const refined = await getRefinedBucket(props.sourceGroupId, connId);
    const bucket = refined.sourceObjectStorages.find(
      b => b.bucketName === props.bucketName,
    );
    if (!bucket) {
      throw new Error(
        `The source service did not return bucket ${props.bucketName}.`,
      );
    }
    const meta = await getBucketMeta(props.sourceGroupId, connId);
    if (props.connectionId !== connId) return;
    state.bucket = bucket;
    state.sourceCloud = refined.sourceCloud;
    state.meta = meta.data.responseData;
    state.status = 'success';
  } catch (e) {
    if (props.connectionId !== connId) return;
    const body = (e as any)?.response?.data?.responseData;
    state.status = 'none';
    state.message =
      body?.error ||
      body?.message ||
      toErrorMessage(e, 'Nothing has been collected for this bucket yet.');
  } finally {
    if (props.connectionId === connId) state.loading = false;
  }
}
watch(() => props.connectionId, loadCollected, { immediate: true });

function openSave() {
  const unread = bucketUnreadItems(state.meta);
  if (unread.length) {
    showInfoMessage(
      'Some settings were not read',
      bucketUnreadItemsMessage(unread),
    );
  }
  state.saveOpen = true;
}

function onOff(value?: boolean) {
  return value ? 'on' : 'off';
}
</script>

<template>
  <div class="bucket-collect" data-testid="bucket-collect">
    <dl class="rows">
      <dt>Name</dt>
      <dd>{{ connectionName }}</dd>
      <dt>Description</dt>
      <dd>{{ description || '-' }}</dd>
      <dt>Resource Type</dt>
      <dd>Object Storage (bucket)</dd>
      <dt>Bucket</dt>
      <dd data-testid="bucket-collect-name">{{ bucketName }}</dd>
      <template v-if="endpoint">
        <dt>Endpoint</dt>
        <dd data-testid="bucket-collect-endpoint">{{ endpoint }}</dd>
        <dt>Prefix</dt>
        <dd data-testid="bucket-collect-prefix">{{ prefix || '-' }}</dd>
      </template>
      <dt>Source account</dt>
      <dd>{{ providerName || '-' }} / {{ regionName || '-' }}</dd>
      <dt>Collect Status</dt>
      <dd class="with-action">
        <span
          data-testid="bucket-collect-status"
          :data-status="state.loading ? 'loading' : state.status"
        >
          <p-status :theme="statusView.theme" :text="statusView.text" />
        </span>
        <span class="hint">
          Collected for the whole source service with Detail ▸ Collect Object
          Storage
        </span>
      </dd>
      <dt>Versioning</dt>
      <dd data-testid="bucket-collect-versioning">
        {{ state.bucket ? onOff(state.bucket.versioningEnabled) : '-' }}
      </dd>
      <dt>Encryption</dt>
      <dd data-testid="bucket-collect-encryption">
        {{ state.bucket ? onOff(state.bucket.encryptionEnabled) : '-' }}
      </dd>
      <dt>Size / Objects</dt>
      <dd data-testid="bucket-collect-size">
        {{
          state.bucket
            ? `${formatBytes(state.bucket.totalSizeBytes)} / ${
                state.bucket.objectCount ?? '-'
              }`
            : '-'
        }}
      </dd>
      <dt>Source Model</dt>
      <dd class="with-action">
        <p-button
          data-testid="bucket-collect-save-model"
          style-type="tertiary"
          size="sm"
          :disabled="state.status !== 'success'"
          @click="openSave"
        >
          Save as Source Model
        </p-button>
      </dd>
    </dl>
    <p
      v-if="state.message"
      class="message"
      data-testid="bucket-collect-message"
    >
      {{ state.message }}
    </p>

    <div class="relative z-70">
      <meta-viewer
        v-if="state.saveOpen"
        :collect-data="state.meta"
        :source-connection-name="connectionName"
        :sg-id="sourceGroupId"
        :conn-id="connectionId"
        data-type="objectStorage"
        @update:is-meta-viewer-opened="state.saveOpen = false"
      />
    </div>
  </div>
</template>

<style scoped lang="postcss">
.bucket-collect {
  padding: 0.5rem 0;
}
.rows {
  display: grid;
  grid-template-columns: 12rem 1fr;
  font-size: 0.875rem;
  border-top: 1px solid #e5e7eb;
}
.rows dt,
.rows dd {
  padding: 0.625rem 1rem;
  border-bottom: 1px solid #e5e7eb;
}
.rows dt {
  font-weight: 700;
  background: #f9fafb;
}
.with-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.message {
  margin-top: 0.5rem;
  font-size: 0.875rem;
  color: #6b7280;
}
.hint {
  font-size: 0.75rem;
  color: #6b7280;
}
</style>
