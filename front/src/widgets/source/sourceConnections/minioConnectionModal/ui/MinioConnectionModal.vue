<script setup lang="ts">
import { i18n } from '@/app/i18n';
import {
  PButtonModal,
  PFieldGroup,
  PTextInput,
  PTextarea,
} from '@cloudforet-test/mirinae';
import { computed, reactive } from 'vue';
import {
  useCreateConnectionInfo,
  useUpdateConnectionInfo,
} from '@/entities/sourceConnection/api';
import { useSourceConnectionStore } from '@/entities/sourceConnection/model/stores';
import {
  MINIO_ENDPOINT_IGNORED_PROVIDERS,
  MINIO_ENDPOINT_REQUIRED_PROVIDERS,
} from '@/entities/sourceService/model/types';
import { showErrorMessage, showSuccessMessage } from '@/shared/utils';

/**
 * Adds or edits a bucket connection of a MinIO source service. Each connection reads one
 * bucket over S3 with its own endpoint and keys (cm-honeybee 0.7.1).
 *
 * The endpoint follows the provider of the source service, as cm-honeybee resolves it: required
 * for onprem and openstack, derived from the region elsewhere (an entry here overrides it), and
 * not used for azure, whose endpoint comes from the account name in the access key. SSL applies
 * to the onprem and openstack endpoints only.
 *
 * The connection is read directly from the collector (access type direct): the bucket collect
 * cm-honeybee offers does not take an SSH tunnel.
 *
 * When editing, a blank key keeps what is stored. The stored keys come back encrypted and are
 * never shown. SSL is always sent, since cm-honeybee reads a missing value as off.
 */
interface IProps {
  sourceServiceId: string;
  /** Empty to add a connection. */
  connectionId: string;
  providerName?: string;
}
const props = defineProps<IProps>();
const emit = defineEmits(['update:is-modal-opened', 'update:trigger', 'add']);

const store = useSourceConnectionStore();
const connection = computed(() =>
  props.connectionId ? store.getConnectionById(props.connectionId) : null,
);
const isEdit = computed(() => !!connection.value);

const provider = computed(() => (props.providerName ?? '').toLowerCase());
const endpointRequired = computed(() =>
  MINIO_ENDPOINT_REQUIRED_PROVIDERS.includes(provider.value),
);
const endpointShown = computed(
  () => !MINIO_ENDPOINT_IGNORED_PROVIDERS.includes(provider.value),
);

const state = reactive({
  name: connection.value?.name ?? '',
  description: connection.value?.description ?? '',
  endpoint: connection.value?.os_endpoint ?? '',
  useSsl: connection.value?.os_use_ssl ?? false,
  accessKeyId: '',
  secretAccessKey: '',
  bucket: connection.value?.os_scan_bucket ?? '',
  prefix: connection.value?.os_scan_prefix ?? '',
});

const resCreate = useCreateConnectionInfo(null, null);
const resUpdate = useUpdateConnectionInfo(null, null, null);
const isLoading = computed(
  () => resCreate.isLoading.value || resUpdate.isLoading.value,
);

const validationError = computed(() => {
  if (!state.name.trim()) return 'Enter a name.';
  if (endpointRequired.value && !state.endpoint.trim())
    return `Enter the endpoint. A ${provider.value} source needs one.`;
  if (!isEdit.value && !state.accessKeyId.trim())
    return 'Enter the access key ID.';
  if (!isEdit.value && !state.secretAccessKey) return 'Enter the secret key.';
  if (!state.bucket.trim()) return 'Enter the bucket.';
  if (state.bucket.includes('/'))
    return 'The bucket name cannot contain "/". Put the path in Prefix.';
  return '';
});
const canSave = computed(() => !validationError.value && !isLoading.value);

function requestBody() {
  const body: Record<string, any> = {
    name: state.name.trim(),
    description: state.description,
    os_access_type: 'direct',
    os_use_ssl: endpointRequired.value ? state.useSsl : false,
    os_scan_bucket: state.bucket.trim(),
  };
  if (endpointShown.value && state.endpoint.trim()) {
    body.os_endpoint = state.endpoint.trim();
  }
  if (state.accessKeyId.trim())
    body.os_access_key_id = state.accessKeyId.trim();
  if (state.secretAccessKey) body.os_secret_access_key = state.secretAccessKey;
  const prefix = state.prefix.trim();
  if (prefix) {
    body.os_scan_prefix = prefix;
  } else if (isEdit.value && connection.value?.os_scan_prefix) {
    // cm-honeybee reads an empty prefix as "no change"; "/" clears it.
    body.os_scan_prefix = '/';
  }
  return body;
}

async function handleSave() {
  if (!canSave.value) return;
  try {
    if (isEdit.value) {
      await resUpdate.execute({
        pathParams: { sgId: props.sourceServiceId, connId: props.connectionId },
        request: requestBody(),
      } as any);
      showSuccessMessage('success', 'Connection updated');
    } else {
      await resCreate.execute({
        pathParams: { sgId: props.sourceServiceId },
        request: requestBody(),
      } as any);
      showSuccessMessage('success', 'Connection added');
    }
    emit('update:trigger');
    emit('update:is-modal-opened', false);
  } catch (e) {
    showErrorMessage(
      'failed',
      (e as any)?.errorMsg?.value ||
        (isEdit.value
          ? 'Could not update the connection.'
          : 'Could not add the connection.'),
    );
  }
}
</script>

<template>
  <p-button-modal
    :visible="true"
    :header-title="isEdit ? 'Edit MinIO Connection' : 'Add MinIO Connection'"
    size="md"
    :disabled="!canSave"
    :loading="isLoading"
    @confirm="handleSave"
    @cancel="emit('update:is-modal-opened', false)"
    @close="emit('update:is-modal-opened', false)"
  >
    <template #body>
      <div
        class="minio-connection"
        data-testid="minio-connection-body"
        :data-mode="isEdit ? 'edit' : 'add'"
      >
        <p class="note">
          Each connection reads one bucket over S3. Its buckets are collected as
          object storage with Collect Object Storage on the source service.
          <template v-if="isEdit">
            To read another bucket,
            <button
              type="button"
              class="link"
              data-testid="minio-connection-go-add"
              @click="emit('add')"
            >
              add a connection
            </button>
            instead.
          </template>
        </p>
        <p-field-group label="Name" required>
          <p-text-input
            v-model="state.name"
            data-testid="minio-connection-name"
          />
        </p-field-group>
        <p-field-group label="Description">
          <p-textarea
            v-model="state.description"
            data-testid="minio-connection-description"
          />
        </p-field-group>
        <p-field-group
          v-if="endpointShown"
          label="Endpoint"
          :required="endpointRequired"
        >
          <p-text-input
            v-model="state.endpoint"
            :placeholder="
              endpointRequired
                ? 'minio.example.com:9000'
                : 'Leave blank to use the provider endpoint'
            "
            data-testid="minio-connection-endpoint"
          />
        </p-field-group>
        <label v-if="endpointRequired" class="check">
          <input
            v-model="state.useSsl"
            type="checkbox"
            data-testid="minio-connection-use-ssl"
          />
          <span>Use HTTPS (a scheme in the endpoint takes precedence)</span>
        </label>
        <p-field-group label="Access Key ID" :required="!isEdit">
          <p-text-input
            v-model="state.accessKeyId"
            :placeholder="isEdit ? 'Leave blank to keep the stored key' : ''"
            autocomplete="off"
            data-testid="minio-connection-access-key"
          />
        </p-field-group>
        <p-field-group label="Secret Key" :required="!isEdit">
          <p-text-input
            v-model="state.secretAccessKey"
            type="password"
            :placeholder="isEdit ? 'Leave blank to keep the stored key' : ''"
            autocomplete="new-password"
            data-testid="minio-connection-secret-key"
          />
        </p-field-group>
        <p-field-group label="Bucket" required>
          <p-text-input
            v-model="state.bucket"
            data-testid="minio-connection-bucket"
          />
        </p-field-group>
        <p-field-group label="Prefix">
          <p-text-input
            v-model="state.prefix"
            placeholder="Leave blank to read the whole bucket"
            data-testid="minio-connection-prefix"
          />
        </p-field-group>
        <p
          v-if="validationError"
          class="note hint"
          data-testid="minio-connection-error"
        >
          {{ validationError }}
        </p>
      </div>
    </template>
    <template #close-button>
      <span>{{ i18n.t('COMPONENT.BUTTON_MODAL.CANCEL') }}</span>
    </template>
    <template #confirm-button>
      <span data-testid="minio-connection-save">{{
        i18n.t('COMPONENT.BUTTON_MODAL.SAVE')
      }}</span>
    </template>
  </p-button-modal>
</template>

<style scoped lang="postcss">
.minio-connection {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.note {
  font-size: 0.8125rem;
  color: #6b7280;
  margin-bottom: 0.75rem;
}
.note.hint {
  margin: 0.25rem 0 0;
  color: #b45309;
}
.link {
  color: #2563eb;
  text-decoration: underline;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  margin: -0.25rem 0 1rem;
}
</style>
