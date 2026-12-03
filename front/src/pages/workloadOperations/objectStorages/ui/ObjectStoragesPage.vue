<script setup lang="ts">
import {
  PButton,
  PButtonModal,
  PRadio,
  PRadioGroup,
  PTab,
  PTextInput,
  PToolboxTable,
} from '@cloudforet-test/mirinae';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useToolboxTableModel } from '@/shared/hooks/table/toolboxTable/useToolboxTableModel';
import {
  BucketDeleteOption,
  deleteMigratedBucket,
  listBucketObjects,
  listMigratedBuckets,
} from '@/entities/objectStorage/api';
import { IMigratedBucket } from '@/entities/objectStorage/model/types';
import { DEFAULT_NAMESPACE } from '@/shared/constants/namespace';
import { showErrorMessage, showSuccessMessage } from '@/shared/utils';

/**
 * Buckets migrated into the target cloud from an object storage target model
 * (Models > Target Models > an object storage target model > Migrate Buckets). The objects inside a bucket
 * are a data migration (cm-centipede) and are not moved here. cm-beetle's own direct flow,
 * kept for testing, is under System > Develop.
 *
 * Laid out like Infra Workloads: the list with its search, sorting and paging, a row picked to see
 * its objects below. It was a plain table with per-row links, which looked unlike every other
 * workload list. mirinae is kept on purpose until its removal is decided - the screens then change
 * together (DESIGN-MIRINAE §3).
 */
const pageName = 'Object Storages';
const nsId = DEFAULT_NAMESPACE;

function errorText(e: unknown, fallback: string) {
  return (
    (e as any)?.response?.data?.responseData?.message ||
    (e as any)?.response?.data?.message ||
    (e as any)?.message ||
    fallback
  );
}

function formatBytes(bytes?: number) {
  if (bytes === undefined || bytes === null) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(i ? 1 : 0)} ${units[i]}`;
}

// ── Migrated buckets ─────────────────────────────────────────────────────────
const migrated = ref<IMigratedBucket[]>([]);

const listModel = useToolboxTableModel<any>();
listModel.tableOptions.multiSelect = false;
listModel.tableOptions.sortBy = 'id';
const LIST_FIELDS = [
  { name: 'id', label: 'ID' },
  { name: 'cspResourceName', label: 'Bucket in the cloud' },
  { name: 'connectionName', label: 'Connection' },
  { name: 'status', label: 'Status' },
];
listModel.tableState.fields = LIST_FIELDS as any;
listModel.querySearchState.keyItemSet = [
  { title: 'columns', items: LIST_FIELDS },
];
watch(migrated, list => {
  listModel.tableState.selectIndex = [];
  listModel.tableState.items = list.map(b => ({
    id: b.id,
    cspResourceName: b.cspResourceName || '-',
    connectionName: b.connectionName || '-',
    status: b.status || '-',
  })) as any;
});

const selectedId = computed(() => {
  const i = listModel.tableState.selectIndex[0];
  return i === undefined
    ? ''
    : ((listModel.tableState.displayItems[i] as any)?.id ?? '');
});
watch(selectedId, id => {
  if (id) handleShowObjects(id);
  else migratedState.objectsFor = '';
});

const tabState = reactive({
  activeTab: 'objects',
  tabs: [{ name: 'objects', label: 'Objects' }],
});
const migratedState = reactive({
  loading: false,
  objectsFor: '',
  objects: [] as any[],
  objectsLoading: false,
  deleteTarget: '',
  deleteConfirm: '',
  deleteOption: '' as BucketDeleteOption,
  deleting: false,
});

// cm-beetle's delete options (0.6.5). A plain delete fails on a bucket that is not empty;
// emptying keeps the bucket.
const DELETE_OPTIONS: { value: BucketDeleteOption; label: string }[] = [
  { value: '', label: 'Delete (only if the bucket is empty)' },
  { value: 'empty', label: 'Empty the bucket only (the bucket is kept)' },
  { value: 'force', label: 'Empty and delete the bucket' },
];

function openDelete(osId: string) {
  migratedState.deleteTarget = osId;
  migratedState.deleteConfirm = '';
  migratedState.deleteOption = '';
}

async function loadMigrated() {
  migratedState.loading = true;
  try {
    migrated.value = (await listMigratedBuckets(nsId)) ?? [];
  } catch (e) {
    showErrorMessage('failed', errorText(e, 'Could not list the buckets.'));
  } finally {
    migratedState.loading = false;
  }
}

async function handleShowObjects(osId: string) {
  migratedState.objectsFor = osId;
  migratedState.objects = [];
  migratedState.objectsLoading = true;
  try {
    const res = await listBucketObjects(nsId, osId);
    migratedState.objects = res?.objects ?? [];
  } catch (e) {
    showErrorMessage('failed', errorText(e, 'Could not list the objects.'));
  } finally {
    migratedState.objectsLoading = false;
  }
}

async function handleDeleteBucket() {
  migratedState.deleting = true;
  try {
    await deleteMigratedBucket(
      nsId,
      migratedState.deleteTarget,
      migratedState.deleteOption,
    );
    showSuccessMessage(
      'success',
      migratedState.deleteOption === 'empty'
        ? 'Bucket emptied'
        : 'Bucket deleted',
    );
    migratedState.deleteTarget = '';
    migratedState.deleteConfirm = '';
    await loadMigrated();
  } catch (e) {
    showErrorMessage('failed', errorText(e, 'Could not delete the bucket.'));
  } finally {
    migratedState.deleting = false;
  }
}

onMounted(loadMigrated);
</script>

<template>
  <div
    :class="`${pageName}-page page object-storages`"
    data-testid="object-storages-page"
  >
    <header :class="`${pageName}-page-header`">
      <p data-testid="object-storages-header">{{ pageName }}</p>
    </header>
    <section :class="`${pageName}-page-body`" data-testid="os-step-migrated">
      <p-toolbox-table
        data-testid="os-migrated-table"
        :items="listModel.tableState.displayItems"
        :fields="listModel.tableState.fields"
        :total-count="listModel.tableState.tableCount"
        :loading="migratedState.loading"
        :sortable="true"
        :sort-by="listModel.tableOptions.sortBy"
        :selectable="true"
        :multi-select="false"
        search-type="query"
        :key-item-sets="listModel.querySearchState.keyItemSet"
        :query-tag="listModel.querySearchState.queryTag"
        :select-index.sync="listModel.tableState.selectIndex"
        :page-size="listModel.tableOptions.pageSize"
        @change="listModel.handleChange"
        @refresh="loadMigrated"
      >
        <template #toolbox-left>
          <p-button
            style-type="negative-secondary"
            icon-left="ic_delete"
            :disabled="!selectedId"
            data-testid="os-migrated-delete"
            @click="selectedId && openDelete(selectedId)"
          >
            Delete
          </p-button>
        </template>
        <!-- Row marker, so a bucket is found by its ID rather than by its position. -->
        <template #col-id-format="{ item }">
          <span
            :data-testid="`os-migrated-${item.id}`"
            :data-status="item.status"
            >{{ item.id }}</span
          >
        </template>
      </p-toolbox-table>
      <p
        v-if="!selectedId"
        class="flex justify-center text-gray-300 text-sm font-normal"
      >
        Select an item for more details.
      </p>
      <div v-else>
        <p-tab v-model="tabState.activeTab" :tabs="tabState.tabs">
          <template #objects>
            <div class="tab-section-header">
              <p :title="selectedId">{{ selectedId }}</p>
            </div>
            <div class="objects" data-testid="os-migrated-objects">
              <p v-if="migratedState.objectsLoading" class="hint">Loading...</p>
              <p v-else-if="!migratedState.objects.length" class="hint">
                The bucket is empty.
              </p>
              <table v-else class="table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Size</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="o in migratedState.objects" :key="o.key || o.Key">
                    <td>{{ o.key || o.Key }}</td>
                    <td>{{ formatBytes(o.size ?? o.Size) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </p-tab>
      </div>
    </section>

    <p-button-modal
      v-if="migratedState.deleteTarget"
      :visible="!!migratedState.deleteTarget"
      size="sm"
      backdrop
      :header-title="`Delete ${migratedState.deleteTarget}?`"
      :disabled="migratedState.deleteConfirm !== migratedState.deleteTarget"
      :loading="migratedState.deleting"
      @confirm="handleDeleteBucket"
      @cancel="migratedState.deleteTarget = ''"
      @close="migratedState.deleteTarget = ''"
    >
      <template #body>
        <p class="hint">
          This deletes the bucket in the target cloud. Type its ID to confirm.
        </p>
        <p-radio-group
          class="delete-options"
          direction="vertical"
          data-testid="os-migrated-delete-option"
          :data-value="migratedState.deleteOption"
        >
          <p-radio
            v-for="o in DELETE_OPTIONS"
            :key="o.value || 'none'"
            v-model="migratedState.deleteOption"
            :value="o.value"
            :data-testid="`os-migrated-delete-option-${o.value || 'none'}`"
          >
            <span>{{ o.label }}</span>
          </p-radio>
        </p-radio-group>
        <p-text-input
          v-model="migratedState.deleteConfirm"
          data-testid="os-migrated-delete-confirm-input"
        />
      </template>
      <template #confirm-button>
        <span data-testid="os-migrated-delete-confirm">Delete</span>
      </template>
    </p-button-modal>
  </div>
</template>

<style scoped lang="postcss">
.object-storages {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.page-header p {
  font-size: 1.5rem;
  font-weight: 700;
}
.intro,
.hint {
  font-size: 0.875rem;
  color: #6b7280;
}
.objects {
  padding: 0 1rem 1.5rem;
}
.delete-options {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0.5rem 0;
}
.step {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
}
.subtitle {
  font-size: 1rem;
  font-weight: 700;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 1rem;
}
.row {
  display: flex;
  align-items: flex-end;
  gap: 0.75rem;
}
.table {
  width: 100%;
  font-size: 0.875rem;
  border: 1px solid #e5e7eb;
  border-collapse: collapse;
}
.table th,
.table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid #f3f4f6;
  text-align: left;
}
.table tbody tr {
  cursor: pointer;
}
.table tbody tr[data-selected='true'] {
  background: #e8f0fe;
}
.warnings {
  font-size: 0.875rem;
  color: #a16207;
  list-style: disc;
  padding-left: 1.25rem;
}
.status {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
}
.status[data-status='Success'] {
  color: #15803d;
}
.status[data-status='Error'] {
  color: #dc2626;
}
.status .req {
  font-size: 0.75rem;
  color: #9ca3af;
}
.link {
  color: #2563eb;
  font-size: 0.875rem;
  margin-right: 0.75rem;
}
.link.danger {
  color: #dc2626;
}
</style>
